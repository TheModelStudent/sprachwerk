import { useEffect, useMemo, useRef } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AnswerInput, type AnswerInputHandle } from '../../components/AnswerInput';
import { GenderChip } from '../../components/GenderChip';
import { ShiftWord } from './ShiftWord';
import { useHotkeys } from '../../lib/hotkeys';
import { useSettings } from '../../store/settings';
import { useCognateDrill, expectedFor } from '../../store/cognateDrill';
import { loadCognates } from '../../content/load';
import { speak } from '../../audio/tts';
import type { CognateDrillKind, DrillItem } from '../../srs/cognateQueue';
import type { CognateRuleId } from '../../types';

const KINDS: Record<CognateDrillKind, { title: string; prompt: string; placeholder: string }> = {
  'guess-de': {
    title: 'Guess the German',
    prompt: 'Apply the rule. Do not look it up — the guess is the exercise.',
    placeholder: 'Your guess in German…',
  },
  'guess-en': {
    title: 'Reverse',
    prompt: 'An unfamiliar German word. What is the English cognate?',
    placeholder: 'The English word…',
  },
  'false-friend': {
    title: 'False Friend Minefield',
    prompt: 'This sentence contains a trap. What does the marked word actually mean?',
    placeholder: 'The real English meaning…',
  },
};

const VERDICT = {
  correct: { glyph: '✓', word: 'Correct', className: 'text-ok', border: 'border-ok/30 bg-ok/5' },
  close: { glyph: '≈', word: 'Very close', className: 'text-almost', border: 'border-almost/30 bg-almost/5' },
  warm: { glyph: '≈', word: 'On the right track', className: 'text-almost', border: 'border-almost/30 bg-almost/5' },
  miss: { glyph: '✕', word: 'Not this time', className: 'text-bad', border: 'border-bad/30 bg-bad/5' },
} as const;

function isDrillKind(value: string | undefined): value is CognateDrillKind {
  return value === 'guess-de' || value === 'guess-en' || value === 'false-friend';
}

/** Highlights the false friend inside the sentence without giving it away. */
function TrapSentence({ sentence, word }: { sentence: string; word: string }) {
  const index = sentence.toLowerCase().indexOf(word.toLowerCase());
  if (index === -1) return <>{sentence}</>;
  return (
    <>
      {sentence.slice(0, index)}
      <span className="rounded-sm bg-bad/15 px-1 font-semibold text-bad">
        {sentence.slice(index, index + word.length)}
      </span>
      {sentence.slice(index + word.length)}
    </>
  );
}

function Prompt({ item, reveal }: { item: DrillItem; reveal: boolean }) {
  if (item.kind === 'guess-de') {
    return (
      <div>
        <p className="font-mono text-3xl tracking-tight text-ink-50">{item.pair.english}</p>
        {reveal && (
          <div className="mt-4 flex flex-wrap items-baseline gap-3 font-mono text-3xl">
            <ShiftWord word={item.pair.english} marks={item.pair.englishMarks} tone="en" />
            <span className="text-ink-600">→</span>
            <ShiftWord word={item.pair.german} marks={item.pair.germanMarks} />
            {item.pair.gender && <GenderChip gender={item.pair.gender} />}
          </div>
        )}
      </div>
    );
  }

  if (item.kind === 'guess-en') {
    return (
      <div>
        <div className="flex flex-wrap items-baseline gap-3">
          <p className="font-mono text-3xl tracking-tight text-ink-50">{item.pair.german}</p>
          {item.pair.gender && <GenderChip gender={item.pair.gender} />}
        </div>
        {reveal && (
          <div className="mt-4 flex flex-wrap items-baseline gap-3 font-mono text-2xl">
            <ShiftWord word={item.pair.german} marks={item.pair.germanMarks} />
            <span className="text-ink-600">→</span>
            <ShiftWord word={item.pair.english} marks={item.pair.englishMarks} tone="en" />
          </div>
        )}
      </div>
    );
  }

  return (
    <div>
      <p className="text-2xl leading-snug text-ink-50">
        <TrapSentence sentence={item.friend.example} word={item.friend.german} />
      </p>
      {reveal && <p className="mt-3 text-sm text-ink-400">{item.friend.exampleEnglish}</p>}
    </div>
  );
}

export function CognateDrillPage() {
  const { kind } = useParams<{ kind: string }>();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const inputRef = useRef<AnswerInputHandle>(null);
  const settings = useSettings((state) => state.settings);
  const rules = useMemo(() => loadCognates().rules, []);

  const phase = useCognateDrill((state) => state.phase);
  const items = useCognateDrill((state) => state.items);
  const index = useCognateDrill((state) => state.index);
  const answer = useCognateDrill((state) => state.answer);
  const score = useCognateDrill((state) => state.score);
  const stats = useCognateDrill((state) => state.stats);
  const activeKind = useCognateDrill((state) => state.kind);
  const start = useCognateDrill((state) => state.start);
  const setAnswer = useCognateDrill((state) => state.setAnswer);
  const submit = useCognateDrill((state) => state.submit);
  const next = useCognateDrill((state) => state.next);
  const reset = useCognateDrill((state) => state.reset);

  const item = items[index];
  const onlyRule = params.get('rule') as CognateRuleId | null;

  /**
   * Restart whenever the route changes, not just when the store happens to be
   * idle. Going straight from one drill to another — via the command palette or
   * a pasted URL — otherwise leaves the previous drill's items and phase on
   * screen under the new drill's title.
   */
  const startedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!isDrillKind(kind)) {
      navigate('/cognates');
      return;
    }
    const signature = `${kind}:${onlyRule ?? ''}`;
    if (startedFor.current === signature && phase !== 'idle') return;
    startedFor.current = signature;
    void start(kind, onlyRule ? { onlyRule } : {});
  }, [kind, phase, start, navigate, onlyRule]);

  useEffect(() => {
    if (phase === 'answering') inputRef.current?.focus();
    else inputRef.current?.blur();
  }, [phase, index]);

  const exit = (): void => {
    reset();
    navigate('/cognates');
  };

  // Enter is owned here and nowhere else — see ARCHITECTURE.md on why AnswerInput
  // must not also handle it.
  useHotkeys(
    {
      Escape: { allowInInput: true, run: exit },
      Enter: {
        allowInInput: true,
        run: () => {
          if (phase === 'answering') void submit();
          else if (phase === 'revealed') next();
          else if (phase === 'done') exit();
        },
      },
      ' ': {
        run: () => {
          if (!item || item.kind === 'guess-de') return;
          const text = item.kind === 'false-friend' ? item.friend.example : item.pair.example;
          speak(text, { voiceURI: settings.ttsVoiceURI, rate: settings.ttsRate });
        },
      },
    },
    phase !== 'loading',
  );

  if (!isDrillKind(kind)) return null;
  const meta = KINDS[activeKind];

  if (phase === 'loading' || phase === 'idle') {
    return <p className="py-24 text-center text-sm text-ink-500">Choosing words…</p>;
  }

  if (phase === 'done') {
    const accuracy = stats.answered > 0 ? Math.round((stats.correct / stats.answered) * 100) : 0;
    return (
      <div className="mx-auto max-w-md py-24 text-center">
        <h1 className="text-lg font-medium text-ink-50">
          {stats.answered === 0 ? 'Nothing to drill.' : 'Drill finished.'}
        </h1>
        {stats.answered > 0 && (
          <>
            <p className="mt-2 font-mono text-4xl tabular-nums text-ink-100">{accuracy}%</p>
            <div className="mt-4 flex justify-center gap-6 font-mono text-sm">
              <span className="text-ok">{stats.correct} exact</span>
              <span className="text-almost">{stats.close} close</span>
              <span className="text-bad">{stats.missed} missed</span>
            </div>
          </>
        )}
        <button type="button" onClick={exit} className="btn-primary mt-8">
          Back <span className="kbd">↵</span>
        </button>
      </div>
    );
  }

  if (!item) return null;

  const reveal = phase === 'revealed';
  const verdict = score ? VERDICT[score.verdict] : null;
  const rule = item.kind === 'false-friend' ? undefined : rules.find((r) => r.id === item.pair.rule);
  const progress = items.length > 0 ? (index / items.length) * 100 : 0;

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-8">
        <div className="h-0.5 w-full overflow-hidden rounded bg-ink-800">
          <div className="h-full bg-ink-500 transition-[width]" style={{ width: `${progress}%` }} />
        </div>
        <div className="mt-2 flex items-center justify-between font-mono text-2xs text-ink-500">
          <span>
            {index + 1} / {items.length} · {meta.title}
          </span>
          <span className="flex items-center gap-3">
            {/* The rule is hidden until the reveal: naming it would give the
                answer away and turn derivation into a lookup. */}
            {reveal && rule && <span className="text-almost">{rule.english} → {rule.german}</span>}
            <span>
              <span className="kbd">esc</span> exit
            </span>
          </span>
        </div>
      </div>

      <p className="mb-4 text-sm text-ink-400">{meta.prompt}</p>
      <Prompt item={item} reveal={reveal} />

      <div className="mt-8">
        <AnswerInput
          ref={inputRef}
          value={answer}
          onChange={setAnswer}
          disabled={phase !== 'answering'}
          autoConvert={settings.umlautAutoConvert}
          autoConvertSS={settings.umlautAutoConvertSS}
          placeholder={meta.placeholder}
          aria-label="Your answer"
        />
        {activeKind === 'guess-de' && (
          <div className="mt-2 font-mono text-2xs text-ink-500">
            <span className="kbd">ae</span> → ä · <span className="kbd">⌫</span> undoes it
          </div>
        )}
      </div>

      {reveal && score && verdict && (
        <div className="mt-6 space-y-4">
          <div className={`rounded-lg border px-4 py-3 ${verdict.border}`}>
            <div className="flex items-baseline gap-2">
              <span className={`font-mono text-sm ${verdict.className}`} aria-hidden="true">
                {verdict.glyph}
              </span>
              <span className={`text-sm font-medium ${verdict.className}`}>{verdict.word}</span>
              <span className="ml-auto font-mono text-2xs text-ink-500">
                {Math.round(score.score * 100)}% match
              </span>
            </div>

            {score.verdict !== 'correct' && (
              <p className="mt-2 font-mono text-sm text-ink-300">
                you wrote <span className="text-bad">{score.answer || '—'}</span> · answer{' '}
                <span className="text-ok">{expectedFor(item)}</span>
              </p>
            )}
            {score.capitalisationOnly && (
              <p className="mt-2 text-sm text-ink-300">
                Counted correct. German capitalises every noun, so it is written{' '}
                <span className="text-ink-100">{expectedFor(item)}</span>.
              </p>
            )}
            {score.umlautOnly && (
              <p className="mt-2 text-sm text-ink-300">Only the umlaut was missing.</p>
            )}

            {item.kind !== 'false-friend' && rule && (
              <p className="mt-3 text-[0.9375rem] leading-relaxed text-ink-200">
                <span className="text-ink-400">Rule to apply: </span>
                {rule.statement}
              </p>
            )}
            {item.kind !== 'false-friend' && item.pair.note && (
              <p className="mt-1 text-sm text-ink-400">{item.pair.note}</p>
            )}

            {item.kind === 'false-friend' && (
              <div className="mt-3 space-y-2 text-[0.9375rem] leading-relaxed">
                <p className="text-ink-200">{item.friend.trap}</p>
                <p className="font-mono text-sm text-ink-400">
                  <span className="text-bad">{item.friend.german}</span> ≠{' '}
                  <span className="text-ink-300">{item.friend.looksLike}</span> · “{item.friend.looksLike}”
                  is <span className="text-ok">{item.friend.englishWordIs}</span>
                </p>
              </div>
            )}
          </div>

          {item.kind !== 'false-friend' && (
            <p className="text-sm text-ink-400">{item.pair.example}</p>
          )}

          <button type="button" onClick={next} className="btn-primary w-full justify-center">
            {index + 1 >= items.length ? 'Finish' : 'Next'} <span className="kbd">↵</span>
          </button>
        </div>
      )}
    </div>
  );
}
