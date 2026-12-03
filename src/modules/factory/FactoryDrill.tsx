import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AnswerInput, type AnswerInputHandle } from '../../components/AnswerInput';
import { GenderChip } from '../../components/GenderChip';
import { GenderButtons } from './GenderButtons';
import { StressedVerb } from './PrefixMatrix';
import { CompoundSplitter } from './CompoundSplitter';
import { useHotkeys } from '../../lib/hotkeys';
import { useSettings } from '../../store/settings';
import { useFactoryDrill } from '../../store/factoryDrill';
import { speak } from '../../audio/tts';
import { DRILL_KINDS, type DrillKind, type Gender } from '../../types';

const META: Partial<Record<DrillKind, { title: string; prompt: string; placeholder?: string }>> = {
  'gender-reflex': {
    title: 'Gender Reflex',
    prompt: 'der, die or das? Two seconds — go with the rule, not the word.',
  },
  'compound-gender': {
    title: 'Compound gender',
    prompt: 'Find the head, then answer. Three seconds.',
  },
  'compound-build': {
    title: 'Build the compound',
    prompt: 'Join the parts. The linking element is the part people get wrong.',
    placeholder: 'The whole compound…',
  },
  'compound-gloss': {
    title: 'From the literal gloss',
    prompt: 'This is the word-for-word English. Build the German, head last.',
    placeholder: 'The German compound…',
  },
  'prefix-meaning': {
    title: 'Prefix meaning',
    prompt: 'What does this combination mean, and does the prefix separate?',
    placeholder: 'The meaning in English…',
  },
  'prefix-separate': {
    title: 'Separate the prefix',
    prompt: 'The prefix has left the verb. Put it where it belongs.',
    placeholder: 'The prefix…',
  },
  'prefix-hold': {
    title: 'Hold the stem',
    prompt:
      'Listen to the whole sentence. You cannot know the verb until the last word — that is the exercise.',
    placeholder: 'What does the verb mean?',
  },
};

const FACTORY_KINDS = DRILL_KINDS.filter((kind) => kind in META);

function isFactoryKind(value: string | undefined): value is DrillKind {
  return typeof value === 'string' && (FACTORY_KINDS as string[]).includes(value);
}

/** Counts down the reflex timer and fires once when it runs out. */
function Countdown({ ms, onExpire }: { ms: number; onExpire: () => void }) {
  const [left, setLeft] = useState(ms);
  const expired = useRef(false);

  useEffect(() => {
    expired.current = false;
    setLeft(ms);
    const started = Date.now();
    const id = window.setInterval(() => {
      const remaining = Math.max(0, ms - (Date.now() - started));
      setLeft(remaining);
      if (remaining === 0 && !expired.current) {
        expired.current = true;
        window.clearInterval(id);
        onExpire();
      }
    }, 50);
    return () => window.clearInterval(id);
    // A new timer per mount; the parent remounts this on every card.
  }, [ms, onExpire]);

  const pct = (left / ms) * 100;
  return (
    <div className="h-1 w-full overflow-hidden rounded bg-ink-800">
      <div
        className={`h-full transition-none ${pct > 40 ? 'bg-ink-400' : 'bg-bad'}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function FactoryDrillPage() {
  const { kind } = useParams<{ kind: string }>();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const inputRef = useRef<AnswerInputHandle>(null);
  const settings = useSettings((state) => state.settings);

  const phase = useFactoryDrill((state) => state.phase);
  const tasks = useFactoryDrill((state) => state.tasks);
  const index = useFactoryDrill((state) => state.index);
  const answer = useFactoryDrill((state) => state.answer);
  const separableAnswer = useFactoryDrill((state) => state.separableAnswer);
  const result = useFactoryDrill((state) => state.result);
  const stats = useFactoryDrill((state) => state.stats);
  const activeKind = useFactoryDrill((state) => state.kind);
  const start = useFactoryDrill((state) => state.start);
  const setAnswer = useFactoryDrill((state) => state.setAnswer);
  const setSeparable = useFactoryDrill((state) => state.setSeparable);
  const submitGender = useFactoryDrill((state) => state.submitGender);
  const submitText = useFactoryDrill((state) => state.submitText);
  const timeout = useFactoryDrill((state) => state.timeout);
  const next = useFactoryDrill((state) => state.next);
  const reset = useFactoryDrill((state) => state.reset);

  const task = tasks[index];
  const onlyRule = params.get('rule');
  const meta = META[activeKind];

  const startedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!isFactoryKind(kind)) {
      navigate('/factory');
      return;
    }
    const signature = `${kind}:${onlyRule ?? ''}`;
    if (startedFor.current === signature && phase !== 'idle') return;
    startedFor.current = signature;
    void start(kind, onlyRule ? { onlyRule } : {});
  }, [kind, phase, start, navigate, onlyRule]);

  useEffect(() => {
    if (phase === 'answering' && task?.input !== 'gender') inputRef.current?.focus();
    else inputRef.current?.blur();
  }, [phase, index, task?.input]);

  // The hold-the-stem drill is a listening exercise: play it as soon as it
  // appears, and let Space replay.
  useEffect(() => {
    if (phase !== 'answering' || !task || task.kind !== 'prefix-hold') return;
    speak(task.sentence, { voiceURI: settings.ttsVoiceURI, rate: settings.ttsRate });
  }, [phase, index, task, settings.ttsVoiceURI, settings.ttsRate]);

  const exit = (): void => {
    reset();
    navigate('/factory');
  };

  const replay = (): void => {
    if (!task) return;
    const text =
      task.kind === 'prefix-hold' || task.kind === 'prefix-separate'
        ? task.sentence
        : task.input === 'gender'
          ? task.noun
          : '';
    if (text) speak(text, { voiceURI: settings.ttsVoiceURI, rate: settings.ttsRate });
  };

  useHotkeys(
    {
      Escape: { allowInInput: true, run: exit },
      ' ': { run: replay },
      Enter: {
        allowInInput: true,
        run: () => {
          if (phase === 'answering' && task?.input !== 'gender') void submitText();
          else if (phase === 'revealed') next();
          else if (phase === 'done') exit();
        },
      },
      1: { run: () => phase === 'answering' && task?.input === 'gender' && void submitGender('m') },
      2: { run: () => phase === 'answering' && task?.input === 'gender' && void submitGender('f') },
      3: { run: () => phase === 'answering' && task?.input === 'gender' && void submitGender('n') },
    },
    phase !== 'loading',
  );

  const timerExpired = useMemo(() => () => void timeout(), [timeout]);

  if (!isFactoryKind(kind) || !meta) return null;

  if (phase === 'loading' || phase === 'idle') {
    return <p className="py-24 text-center text-sm text-ink-500">Preparing…</p>;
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
              <span className="text-ok">{stats.correct} right</span>
              <span className="text-bad">{stats.answered - stats.correct} wrong</span>
              {stats.timedOut > 0 && <span className="text-almost">{stats.timedOut} too slow</span>}
            </div>
          </>
        )}
        <button type="button" onClick={exit} className="btn-primary mt-8">
          Back <span className="kbd">↵</span>
        </button>
      </div>
    );
  }

  if (!task) return null;
  const reveal = phase === 'revealed';
  const progress = tasks.length > 0 ? (index / tasks.length) * 100 : 0;

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6">
        <div className="h-0.5 w-full overflow-hidden rounded bg-ink-800">
          <div className="h-full bg-ink-500 transition-[width]" style={{ width: `${progress}%` }} />
        </div>
        <div className="mt-2 flex items-center justify-between font-mono text-2xs text-ink-500">
          <span>
            {index + 1} / {tasks.length} · {meta.title}
          </span>
          <span className="flex items-center gap-3">
            {reveal && <span className="text-almost">{task.ruleId}</span>}
            <span>
              <span className="kbd">esc</span> exit
            </span>
          </span>
        </div>
      </div>

      <p className="mb-4 text-sm text-ink-400">{meta.prompt}</p>

      {/* --- prompt ------------------------------------------------------- */}
      {task.input === 'gender' && (
        <div>
          <p className="font-mono text-4xl tracking-tight text-ink-50">{task.noun}</p>
          {reveal && task.compound && (
            <div className="mt-6 rounded-lg border border-ink-700 bg-ink-900 p-4">
              <CompoundSplitter compound={task.compound} />
            </div>
          )}
        </div>
      )}

      {(task.kind === 'compound-build' || task.kind === 'compound-gloss') && (
        <div>
          <p className="font-mono text-3xl tracking-tight text-ink-50">{task.prompt}</p>
          {task.hint && <p className="mt-2 text-sm text-ink-400">= {task.hint}</p>}
        </div>
      )}

      {task.kind === 'prefix-meaning' && (
        <div>
          <p className="font-mono text-3xl tracking-tight text-ink-50">{task.prompt}</p>
          <p className="mt-1 font-mono text-sm text-ink-500">
            {task.prefixEntry.separable === 'both'
              ? 'this prefix goes both ways — the stress decides'
              : ''}
          </p>
        </div>
      )}

      {task.kind === 'prefix-separate' && (
        <p className="text-2xl leading-snug text-ink-50">
          {task.prompt.split('___')[0]}
          <span className="mx-1 inline-block min-w-[4ch] border-b-2 border-ink-500" />
          {task.prompt.split('___')[1]}
        </p>
      )}

      {task.kind === 'prefix-hold' && (
        <div>
          <button
            type="button"
            onClick={replay}
            className="btn"
            aria-label="Replay the sentence"
          >
            ▸ Play again <span className="kbd">space</span>
          </button>
          {reveal && <p className="mt-4 text-2xl leading-snug text-ink-50">{task.sentence}</p>}
          {reveal && <p className="mt-1 text-sm text-ink-400">{task.sentenceEnglish}</p>}
        </div>
      )}

      {/* --- input -------------------------------------------------------- */}
      <div className="mt-8">
        {task.input === 'gender' ? (
          <div className="space-y-3">
            {!reveal && task.timerMs && (
              <Countdown key={`${task.itemId}-${index}`} ms={task.timerMs} onExpire={timerExpired} />
            )}
            <GenderButtons
              onPick={(gender: Gender) => void submitGender(gender)}
              disabled={reveal}
              correct={reveal ? task.answer : undefined}
              picked={reveal && result?.given ? (result.given as Gender) : undefined}
            />
          </div>
        ) : (
          <div className="space-y-3">
            <AnswerInput
              ref={inputRef}
              value={answer}
              onChange={setAnswer}
              disabled={reveal}
              autoConvert={settings.umlautAutoConvert}
              autoConvertSS={settings.umlautAutoConvertSS}
              placeholder={meta.placeholder ?? 'Your answer…'}
              aria-label="Your answer"
            />
            {task.kind === 'prefix-meaning' && (
              <div className="flex items-center gap-2">
                <span className="text-2xs uppercase tracking-wider text-ink-500">separates?</span>
                {[true, false].map((value) => (
                  <button
                    key={String(value)}
                    type="button"
                    disabled={reveal}
                    onClick={() => setSeparable(value)}
                    className={`rounded-md border px-3 py-1 text-sm transition-colors ${
                      separableAnswer === value
                        ? 'border-ink-400 bg-ink-800 text-ink-50'
                        : 'border-ink-700 text-ink-400 hover:bg-ink-850'
                    } ${
                      reveal && task.answerSeparable === value ? 'border-ok text-ok' : ''
                    }`}
                  >
                    {value ? 'yes' : 'no'}
                  </button>
                ))}
              </div>
            )}
            {!reveal && (
              <button
                type="button"
                onClick={() => void submitText()}
                className="btn-primary w-full justify-center"
              >
                Check <span className="kbd">↵</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* --- reveal ------------------------------------------------------- */}
      {reveal && result && (
        <div className="mt-6 space-y-4">
          <div
            className={`rounded-lg border px-4 py-3 ${
              result.correct ? 'border-ok/30 bg-ok/5' : 'border-bad/30 bg-bad/5'
            }`}
          >
            <div className="flex items-baseline gap-2">
              <span
                className={`font-mono text-sm ${result.correct ? 'text-ok' : 'text-bad'}`}
                aria-hidden="true"
              >
                {result.correct ? '✓' : '✕'}
              </span>
              <span className={`text-sm font-medium ${result.correct ? 'text-ok' : 'text-bad'}`}>
                {result.correct ? 'Correct' : result.timedOut ? 'Too slow' : 'Not this time'}
              </span>
              {task.input === 'gender' && (
                <GenderChip gender={task.answer} />
              )}
            </div>

            {!result.correct && task.input !== 'gender' && (
              <p className="mt-2 font-mono text-sm text-ink-300">
                you wrote <span className="text-bad">{result.given || '—'}</span> · answer{' '}
                <span className="text-ok">{result.expected}</span>
              </p>
            )}
            {task.kind === 'prefix-meaning' && result.separableCorrect === false && (
              <p className="mt-2 text-sm text-bad">
                {task.verb.verb} {task.answerSeparable ? 'does' : 'does not'} separate.
              </p>
            )}

            {/* The rule that applied — the reason this drill exists. */}
            <p className="mt-3 text-[0.9375rem] leading-relaxed text-ink-200">
              <span className="text-ink-400">Rule: </span>
              {task.explanation}
            </p>
          </div>

          {task.kind === 'prefix-meaning' && (
            <div className="rounded-lg border border-ink-700 bg-ink-900 px-4 py-3">
              <StressedVerb verb={task.verb} className="text-lg" />
              <p className="mt-1 text-sm text-ink-300">{task.verb.meaning}</p>
              <p className="mt-2 text-sm text-ink-400">{task.verb.example}</p>
              <p className="text-2xs text-ink-600">{task.verb.exampleEnglish}</p>
            </div>
          )}

          {(task.kind === 'prefix-separate' || task.kind === 'prefix-hold') && (
            <div className="rounded-lg border border-ink-700 bg-ink-900 px-4 py-3">
              <StressedVerb verb={task.verb} className="text-lg" />
              <p className="mt-1 text-sm text-ink-300">{task.verb.meaning}</p>
              <p className="mt-2 text-sm text-ink-400">{task.sentence}</p>
            </div>
          )}

          <button type="button" onClick={next} className="btn-primary w-full justify-center">
            {index + 1 >= tasks.length ? 'Finish' : 'Next'} <span className="kbd">↵</span>
          </button>
        </div>
      )}
    </div>
  );
}
