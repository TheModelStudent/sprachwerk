/**
 * Minimal pairs (SPEC §3.6.4) — the ONE multiple-choice drill in the app.
 *
 * It is multiple choice because the skill being tested is discrimination: can
 * the ear tell these two apart? Asking the learner to type what they heard would
 * test spelling instead, and would fail everyone on Rad/Rat, which are genuinely
 * identical in speech.
 *
 * Which brings up the honest part: some pairs ARE homophones. The drill says so
 * rather than pretending there is a difference to hear, because a learner who
 * spends a week trying to hear the d in Rad is being taught something false.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { loadMinimalPairs } from '../../content/load';
import { recordDrillAttempt } from '../../srs/drillLog';
import { useHotkeys } from '../../lib/hotkeys';
import { useSettings } from '../../store/settings';
import { cancel as cancelSpeech, speak, speakSlowly } from '../../audio/tts';
import { GenderChip } from '../../components/GenderChip';
import { VoiceWarning } from '../../components/VoiceWarning';
import type { MinimalPair, PairContrast } from '../../types';

interface Question {
  pair: MinimalPair;
  contrast: PairContrast;
  /** Which of the two is actually spoken. */
  spoken: 'a' | 'b';
}

function buildQuestions(
  pairs: readonly MinimalPair[],
  contrasts: readonly PairContrast[],
  filter: string | null,
  count = 12,
): Question[] {
  const byId = new Map(contrasts.map((contrast) => [contrast.id, contrast]));
  const pool = pairs.filter((pair) => !filter || pair.contrast === filter);
  return [...pool]
    .sort(() => Math.random() - 0.5)
    .slice(0, count)
    .flatMap((pair) => {
      const contrast = byId.get(pair.contrast);
      if (!contrast) return [];
      return [{ pair, contrast, spoken: Math.random() < 0.5 ? 'a' : ('b' as const) }] as Question[];
    });
}

function Option({
  word,
  gloss,
  gender,
  state,
  hotkey,
  onPick,
}: {
  word: string;
  gloss: string;
  gender?: 'm' | 'f' | 'n';
  state: 'idle' | 'right' | 'wrong' | 'dimmed';
  hotkey: string;
  onPick: () => void;
}) {
  const tone =
    state === 'right'
      ? 'border-ok bg-ok/10'
      : state === 'wrong'
        ? 'border-bad bg-bad/10'
        : state === 'dimmed'
          ? 'border-ink-800 opacity-50'
          : 'border-ink-600 hover:border-ink-400 hover:bg-ink-850';

  return (
    <button
      type="button"
      onClick={onPick}
      className={`flex flex-1 flex-col items-center gap-1.5 rounded-lg border px-4 py-6 transition-colors ${tone}`}
    >
      <span className="flex items-center gap-2">
        {gender && <GenderChip gender={gender} />}
        <span className="text-xl text-ink-50">{word}</span>
      </span>
      <span className="text-2xs text-ink-500">{gloss}</span>
      <span className="kbd mt-1">{hotkey}</span>
    </button>
  );
}

export function MinimalPairsPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const filter = params.get('contrast');
  const settings = useSettings((state) => state.settings);
  const { pairs, contrasts } = useMemo(() => loadMinimalPairs(), []);

  const [questions, setQuestions] = useState<Question[]>(() =>
    buildQuestions(pairs, contrasts, filter),
  );
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<'a' | 'b' | null>(null);
  const [right, setRight] = useState(0);
  const [done, setDone] = useState(0);
  const startedAt = useRef(Date.now());

  // Rebuild when the contrast filter changes, or the previous drill's items
  // linger after a URL-level navigation.
  const signature = `${filter ?? 'all'}`;
  const startedFor = useRef(signature);
  useEffect(() => {
    if (startedFor.current !== signature) {
      startedFor.current = signature;
      setQuestions(buildQuestions(pairs, contrasts, filter));
      setIndex(0);
      setPicked(null);
    }
  }, [signature, filter, pairs, contrasts]);

  const question = questions[index];
  const spokenWord = question ? (question.spoken === 'a' ? question.pair.a : question.pair.b) : '';

  const play = useCallback(
    (slow = false) => {
      if (!spokenWord) return;
      const options = { voiceURI: settings.ttsVoiceURI, rate: settings.ttsRate };
      if (slow) speakSlowly(spokenWord, options);
      else speak(spokenWord, options);
    },
    [spokenWord, settings.ttsVoiceURI, settings.ttsRate],
  );

  useEffect(() => {
    setPicked(null);
    startedAt.current = Date.now();
    const timer = setTimeout(() => play(), 250);
    return () => clearTimeout(timer);
  }, [index, play]);

  useEffect(() => () => cancelSpeech(), []);

  const pick = useCallback(
    (choice: 'a' | 'b'): void => {
      if (!question || picked) return;
      setPicked(choice);
      setDone((value) => value + 1);
      const correct = choice === question.spoken;
      if (correct) setRight((value) => value + 1);

      void recordDrillAttempt({
        ts: Date.now(),
        module: 'audio',
        drill: 'minimal-pair',
        itemId: question.pair.id,
        // Per-CONTRAST accuracy is the number that matters — the pair is a
        // vehicle for the sound, exactly as in the Gender Reflex drill.
        ruleId: question.contrast.id,
        skillTags: [question.contrast.tag],
        correct,
        score: correct ? 1 : 0,
        answer: choice === 'a' ? question.pair.a : question.pair.b,
        expected: spokenWord,
        latencyMs: Date.now() - startedAt.current,
      });
    },
    [question, picked, spokenWord],
  );

  const next = useCallback((): void => {
    if (index + 1 >= questions.length) {
      setQuestions(buildQuestions(pairs, contrasts, filter));
      setIndex(0);
    } else {
      setIndex((value) => value + 1);
    }
  }, [index, questions.length, pairs, contrasts, filter]);

  useHotkeys({
    '1': () => pick('a'),
    '2': () => pick('b'),
    ' ': () => play(false),
    'shift+ ': () => play(true),
    Enter: () => (picked ? next() : play(false)),
    Escape: () => navigate('/audio'),
  });

  if (!question) return null;

  const correct = picked === question.spoken;
  const stateOf = (side: 'a' | 'b'): 'idle' | 'right' | 'wrong' | 'dimmed' => {
    if (!picked) return 'idle';
    if (side === question.spoken) return 'right';
    if (side === picked) return 'wrong';
    return 'dimmed';
  };

  return (
    <div className="mx-auto max-w-xl">
      <div className="mb-6 flex items-center gap-3 text-2xs text-ink-600">
        <button type="button" onClick={() => navigate('/audio')} className="hover:text-ink-300">
          ← Audio <span className="kbd">esc</span>
        </button>
        <span className="ml-auto font-mono">
          {right}/{done}
        </span>
      </div>

      <VoiceWarning />

      <p className="mb-1 text-2xs uppercase tracking-wider text-ink-600">
        {question.contrast.label}
      </p>
      <h1 className="mb-6 text-sm text-ink-300">Which word did you hear?</h1>

      <div className="mb-6 flex justify-center">
        <button
          type="button"
          onClick={() => play(false)}
          className="flex h-14 w-14 items-center justify-center rounded-full border border-ink-600 text-xl text-ink-200 transition-colors hover:border-ink-400 hover:text-ink-50"
          aria-label="Replay"
        >
          ▶
        </button>
      </div>

      <div className="flex gap-3">
        <Option
          word={question.pair.a}
          gloss={question.pair.aGloss}
          {...(question.pair.aGender ? { gender: question.pair.aGender } : {})}
          state={stateOf('a')}
          hotkey="1"
          onPick={() => pick('a')}
        />
        <Option
          word={question.pair.b}
          gloss={question.pair.bGloss}
          {...(question.pair.bGender ? { gender: question.pair.bGender } : {})}
          state={stateOf('b')}
          hotkey="2"
          onPick={() => pick('b')}
        />
      </div>

      <div className="mt-3 flex justify-center gap-4 text-2xs text-ink-600">
        <span>
          <span className="kbd">space</span> replay
        </span>
        <span>
          <span className="kbd">⇧space</span> slower
        </span>
      </div>

      {picked && (
        <div className="mt-5 space-y-3">
          <div className="rounded-lg border border-ink-700 bg-ink-900 p-4">
            <p className={`text-sm ${correct ? 'text-ok' : 'text-bad'}`}>
              {correct ? '✓ Correct' : '✕ Not that one'} — it was{' '}
              <span className="text-ink-50">{spokenWord}</span>
            </p>

            {question.pair.homophone && (
              <p className="mt-2 rounded bg-almost/10 px-3 py-2 text-2xs leading-relaxed text-almost">
                These two are genuinely identical in speech. There is nothing to hear — only
                context separates them, and nobody can do better than chance on this one by ear.
              </p>
            )}

            <p className="mt-2 text-2xs leading-relaxed text-ink-400">
              {question.contrast.statement}
            </p>
            {question.pair.note && (
              <p className="mt-1.5 text-2xs leading-relaxed text-ink-500">{question.pair.note}</p>
            )}
          </div>
          <button type="button" onClick={next} className="btn-primary w-full justify-center">
            Next <span className="kbd">↵</span>
          </button>
        </div>
      )}
    </div>
  );
}
