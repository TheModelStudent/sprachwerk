/**
 * The reading surface (SPEC §3.5 requirements 1, 2, 3, 5).
 *
 * Three things share one keyboard here, so ownership is spelled out:
 *   click / Enter on a word → gloss card
 *   m                        → mine the sentence the cursor is in
 *   Space                    → play the current paragraph
 * The gloss card owns nothing; it closes on Escape and never swallows a key.
 *
 * Unknown words are underlined rather than highlighted. A block of colour tells
 * you where the hard words are before you have tried to read the sentence, which
 * is the opposite of what reading practice is for.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { loadReaderTexts, readerSources } from '../../content/load';
import { analyseTokens, coverageOf, verdictOf, type TokenAnalysis } from '../../engine/coverage';
import { splitSentences } from '../../engine/text';
import { lexemeStateMap, mineSentence, setLexemeState } from '../../db/lexemes';
import { db } from '../../db/schema';
import { useHotkeys } from '../../lib/hotkeys';
import { useSettings } from '../../store/settings';
import { cancel as cancelSpeech, isSupported as ttsSupported, speak } from '../../audio/tts';
import { GlossPanel } from './GlossPanel';
import { MineDialog, type MinePayload } from './MineDialog';
import { CoverageMeter } from './CoverageMeter';
import type { GlossCard } from '../../engine/gloss';
import type { KnownState, ReaderText } from '../../types';

export type ReadMode = 'read' | 'gist' | 'audio-first' | 'audio-sync';

const MODES: { id: ReadMode; label: string; hint: string }[] = [
  { id: 'read', label: 'Read', hint: 'Click any word for a gloss.' },
  { id: 'gist', label: 'Gist', hint: 'Glosses are off. Read for the thread, then reveal.' },
  { id: 'audio-first', label: 'Audio first', hint: 'Hear the paragraph before you see it.' },
  { id: 'audio-sync', label: 'Audio + text', hint: 'Words highlight as they are spoken.' },
];

interface Paragraph {
  index: number;
  text: string;
  tokens: TokenAnalysis[];
  /** Sentence spans, offsets relative to this paragraph. */
  sentences: { index: number; text: string; start: number; end: number }[];
}

export function ReaderView() {
  const { textId } = useParams<{ textId: string }>();
  const navigate = useNavigate();
  const settings = useSettings((state) => state.settings);

  const [text, setText] = useState<ReaderText | null>(null);
  const [paragraphs, setParagraphs] = useState<Paragraph[]>([]);
  const [states, setStates] = useState<Map<string, KnownState>>(new Map());
  const [mode, setMode] = useState<ReadMode>('read');
  const [revealed, setRevealed] = useState(false);
  const [gloss, setGloss] = useState<{ card: GlossCard; token: TokenAnalysis } | null>(null);
  const [mining, setMining] = useState<{ sentence: string; preferred?: number } | null>(null);
  const [minedCount, setMinedCount] = useState(0);
  const [cursor, setCursor] = useState<{ paragraph: number; offset: number }>({
    paragraph: 0,
    offset: 0,
  });
  const [spoken, setSpoken] = useState<{ paragraph: number; charIndex: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const sources = useMemo(() => (text ? readerSources(text) : null), [text]);

  // --- load ---------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const all = [...loadReaderTexts(), ...(await db.importedTexts.toArray())];
      const found = all.find((candidate) => candidate.id === textId) ?? null;
      const stateMap = await lexemeStateMap();
      if (cancelled) return;
      setText(found);
      setStates(stateMap);
    })();
    return () => {
      cancelled = true;
    };
  }, [textId]);

  // --- analyse ------------------------------------------------------------
  const analyse = useCallback(
    (target: ReaderText, stateMap: Map<string, KnownState>): Paragraph[] => {
      const localSources = readerSources(target);
      const stateOf = (lemma: string): KnownState => stateMap.get(lemma) ?? 'unknown';
      return target.paragraphs.map((paragraph, index) => ({
        index,
        text: paragraph,
        tokens: analyseTokens(paragraph, { ...localSources.lemmatise, stateOf }),
        sentences: splitSentences(paragraph),
      }));
    },
    [],
  );

  useEffect(() => {
    if (text) setParagraphs(analyse(text, states));
  }, [text, states, analyse]);

  const coverage = useMemo(
    () => coverageOf(paragraphs.flatMap((paragraph) => paragraph.tokens)),
    [paragraphs],
  );

  // --- audio --------------------------------------------------------------
  const speakParagraph = useCallback(
    (index: number) => {
      const paragraph = paragraphs[index];
      if (!paragraph || !ttsSupported()) return;
      setSpoken({ paragraph: index, charIndex: 0 });
      speak(paragraph.text, {
        voiceURI: settings.ttsVoiceURI,
        rate: settings.ttsRate,
        onBoundary: (charIndex) => setSpoken({ paragraph: index, charIndex }),
        onEnd: () => setSpoken(null),
      });
    },
    [paragraphs, settings.ttsVoiceURI, settings.ttsRate],
  );

  useEffect(() => () => cancelSpeech(), []);

  // In audio-first the text is hidden until the paragraph has been heard once.
  const [heard, setHeard] = useState<Set<number>>(new Set());
  useEffect(() => {
    setHeard(new Set());
    setRevealed(false);
    cancelSpeech();
    setSpoken(null);
  }, [mode, textId]);

  const markHeard = (index: number): void => {
    setHeard((current) => new Set(current).add(index));
    speakParagraph(index);
  };

  // --- interactions -------------------------------------------------------
  const openGloss = (token: TokenAnalysis): void => {
    if (!sources) return;
    if (mode === 'gist' && !revealed) return;
    setGloss({ card: sources.gloss(token.text), token });
  };

  const changeState = async (lemma: string, next: KnownState): Promise<void> => {
    await setLexemeState(lemma, next);
    setStates((current) => new Map(current).set(lemma, next));
  };

  const sentenceAt = (paragraphIndex: number, offset: number): string | null => {
    const paragraph = paragraphs[paragraphIndex];
    if (!paragraph) return null;
    const hit = paragraph.sentences.find(
      (sentence) => offset >= sentence.start && offset < sentence.end,
    );
    return hit?.text ?? paragraph.sentences[0]?.text ?? null;
  };

  const startMining = (paragraphIndex: number, offset: number, preferred?: number): void => {
    const sentence = sentenceAt(paragraphIndex, offset);
    if (!sentence) return;
    const paragraph = paragraphs[paragraphIndex];
    const span = paragraph?.sentences.find(
      (candidate) => offset >= candidate.start && offset < candidate.end,
    );
    setMining({
      sentence,
      // Offsets handed to the dialog are relative to the sentence, not the
      // paragraph, because that is the string the dialog tokenises.
      ...(preferred !== undefined && span ? { preferred: preferred - span.start } : {}),
    });
  };

  const commitMine = async (payload: MinePayload): Promise<void> => {
    if (!mining || !text) return;
    await mineSentence({
      de: mining.sentence,
      gap: payload.gap,
      start: payload.start,
      end: payload.end,
      skillTags: payload.skillTags,
      origin: text.id,
    });
    setMining(null);
    setMinedCount((count) => count + 1);
  };

  useHotkeys(
    {
      Escape: () => {
        if (gloss) setGloss(null);
        else if (mining) setMining(null);
        else navigate('/read');
      },
      m: () => {
        if (mining) return;
        if (gloss) startMining(cursor.paragraph, gloss.token.start, gloss.token.start);
        else startMining(cursor.paragraph, cursor.offset);
      },
      ' ': () => speakParagraph(cursor.paragraph),
      r: () => setRevealed(true),
    },
    mining === null,
  );

  if (!text) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center text-2xs text-ink-600">
        No such text. <button onClick={() => navigate('/read')} className="underline">Back</button>
      </div>
    );
  }

  const hideGlosses = mode === 'gist' && !revealed;
  const activeMode = MODES.find((entry) => entry.id === mode);

  return (
    <div className="mx-auto max-w-2xl pb-40">
      <header className="mb-5">
        <button
          type="button"
          onClick={() => navigate('/read')}
          className="mb-3 text-2xs text-ink-500 transition-colors hover:text-ink-300"
        >
          ← All texts <span className="kbd">esc</span>
        </button>
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-medium text-ink-50">{text.title}</h1>
            <p className="mt-0.5 text-2xs text-ink-500">
              {text.subtitle} · {text.cefr} · {text.wordCount} words
            </p>
          </div>
          <div className="w-40 shrink-0">
            <CoverageMeter coverage={coverage} verdict={verdictOf(coverage)} compact />
          </div>
        </div>
      </header>

      <nav className="mb-1 flex gap-1 rounded-lg border border-ink-700 bg-ink-900 p-1">
        {MODES.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => setMode(entry.id)}
            className={`flex-1 rounded-md px-2 py-1.5 text-2xs transition-colors ${
              mode === entry.id ? 'bg-ink-800 text-ink-50' : 'text-ink-400 hover:text-ink-200'
            }`}
          >
            {entry.label}
          </button>
        ))}
      </nav>
      <p className="mb-5 px-1 text-2xs text-ink-600">
        {activeMode?.hint}
        {hideGlosses && (
          <button
            type="button"
            onClick={() => setRevealed(true)}
            className="ml-2 text-ink-300 underline"
          >
            Reveal <span className="kbd">r</span>
          </button>
        )}
      </p>

      <div ref={containerRef} className="space-y-5">
        {paragraphs.map((paragraph) => {
          const needsAudio = mode === 'audio-first' && !heard.has(paragraph.index);
          const isSpeaking = spoken?.paragraph === paragraph.index;

          if (needsAudio) {
            return (
              <div
                key={paragraph.index}
                className="rounded-lg border border-dashed border-ink-700 px-4 py-6 text-center"
              >
                <button
                  type="button"
                  onClick={() => markHeard(paragraph.index)}
                  className="btn text-2xs"
                >
                  ▶ Play paragraph {paragraph.index + 1}
                </button>
                <p className="mt-2 text-2xs text-ink-600">
                  Listen first, then the text appears.
                </p>
              </div>
            );
          }

          return (
            <p
              key={paragraph.index}
              onMouseDown={() => setCursor({ paragraph: paragraph.index, offset: 0 })}
              className="text-base leading-loose text-ink-200"
            >
              {renderParagraph({
                paragraph,
                hideGlosses,
                spokenChar: isSpeaking ? spoken.charIndex : null,
                onWord: (token) => {
                  setCursor({ paragraph: paragraph.index, offset: token.start });
                  openGloss(token);
                },
              })}
            </p>
          );
        })}
      </div>

      <div className="mt-8 flex items-center gap-2 border-t border-ink-800 pt-4">
        <button
          type="button"
          onClick={() => navigate(`/read/${text.id}/questions`)}
          className="btn-primary text-2xs"
        >
          Comprehension — {text.questions.length} questions
        </button>
        <button
          type="button"
          onClick={() => startMining(cursor.paragraph, cursor.offset)}
          className="btn text-2xs"
        >
          Mine a sentence <span className="kbd">m</span>
        </button>
        {minedCount > 0 && (
          <span className="ml-auto font-mono text-2xs text-ok">
            {minedCount} card{minedCount === 1 ? '' : 's'} mined
          </span>
        )}
      </div>

      {gloss && (
        <div className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-2xl p-4">
          <GlossPanel
            card={gloss.card}
            state={states.get(gloss.card.lemma) ?? 'unknown'}
            onSetState={(next) => void changeState(gloss.card.lemma, next)}
            onClose={() => setGloss(null)}
            onMine={() => startMining(cursor.paragraph, gloss.token.start, gloss.token.start)}
          />
        </div>
      )}

      {mining && (
        <MineDialog
          sentence={mining.sentence}
          analysis={paragraphs.flatMap((paragraph) => paragraph.tokens)}
          {...(mining.preferred !== undefined ? { preferred: mining.preferred } : {})}
          onCancel={() => setMining(null)}
          onMine={(payload) => void commitMine(payload)}
        />
      )}
    </div>
  );
}

/**
 * Renders one paragraph with the gaps between tokens preserved. Slicing the
 * original string rather than joining tokens is what keeps punctuation, quotes
 * and spacing exactly as authored.
 */
function renderParagraph({
  paragraph,
  hideGlosses,
  spokenChar,
  onWord,
}: {
  paragraph: Paragraph;
  hideGlosses: boolean;
  spokenChar: number | null;
  onWord: (token: TokenAnalysis) => void;
}): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let position = 0;

  paragraph.tokens.forEach((token, index) => {
    if (token.start > position) {
      out.push(<span key={`gap-${index}`}>{paragraph.text.slice(position, token.start)}</span>);
    }

    const isSpoken =
      spokenChar !== null && spokenChar >= token.start && spokenChar < token.end;
    const unknown = token.state === 'unknown';
    const learning = token.state === 'learning';

    out.push(
      <button
        key={`token-${token.start}`}
        type="button"
        onClick={() => onWord(token)}
        className={[
          'rounded-sm transition-colors',
          hideGlosses ? 'cursor-default' : 'hover:bg-ink-800',
          isSpoken ? 'bg-almost/30 text-ink-50' : '',
          !hideGlosses && unknown
            ? 'underline decoration-ink-500 decoration-dotted underline-offset-4'
            : '',
          !hideGlosses && learning ? 'text-ink-100' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {token.text}
      </button>,
    );
    position = token.end;
  });

  if (position < paragraph.text.length) {
    out.push(<span key="tail">{paragraph.text.slice(position)}</span>);
  }
  return out;
}
