import { useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AnswerInput, type AnswerInputHandle } from '../../components/AnswerInput';
import { DiffView } from '../../components/DiffView';
import { useHotkeys } from '../../lib/hotkeys';
import { useSession } from '../../store/session';
import { useSettings } from '../../store/settings';
import { GRADE_LABELS, GRADES, type Grade } from '../../srs/fsrs';
import { speak } from '../../audio/tts';
import { isMined } from '../../db/seed';
import { CardPrompt, isAudioFirst, KIND_LABEL, KIND_PLACEHOLDER, usesTiles } from './CardPrompt';
import { flushBackup } from '../../db/backupAuto';

const GRADE_STYLES: Record<Grade, string> = {
  1: 'border-bad/40 text-bad hover:bg-bad/10',
  2: 'border-almost/40 text-almost hover:bg-almost/10',
  3: 'border-ok/40 text-ok hover:bg-ok/10',
  4: 'border-ink-500 text-ink-200 hover:bg-ink-700',
};


export function SessionRunner() {
  const navigate = useNavigate();
  const inputRef = useRef<AnswerInputHandle>(null);
  const settings = useSettings((state) => state.settings);

  const phase = useSession((state) => state.phase);
  const items = useSession((state) => state.items);
  const index = useSession((state) => state.index);
  const answer = useSession((state) => state.answer);
  const result = useSession((state) => state.result);
  const previews = useSession((state) => state.previews);
  const revealedAt = useSession((state) => state.revealedAt);
  const stats = useSession((state) => state.stats);
  const start = useSession((state) => state.start);
  const startGauntlet = useSession((state) => state.startGauntlet);
  const gauntletTags = useSession((state) => state.gauntletTags);
  const [params] = useSearchParams();
  const isGauntlet = params.get('gauntlet') === '1';
  const setAnswer = useSession((state) => state.setAnswer);
  const submit = useSession((state) => state.submit);
  const applyGrade = useSession((state) => state.applyGrade);
  const reset = useSession((state) => state.reset);

  const item = items[index];

  useEffect(() => {
    if (phase !== 'idle') return;
    void (isGauntlet ? startGauntlet() : start());
  }, [phase, start, startGauntlet, isGauntlet]);

  // The end of a session is the moment worth backing up, and it is also the
  // moment someone is most likely to quit. The quiet-period timer would lose
  // that write; this does not wait for it.
  useEffect(() => {
    if (phase === 'done') flushBackup();
  }, [phase]);

  // Focus follows the phase: typing while answering, keyboard-global while
  // grading, so 1-4 and Space are not swallowed by the input.
  useEffect(() => {
    if (phase === 'answering') inputRef.current?.focus();
    else inputRef.current?.blur();
  }, [phase, index]);

  const replay = (): void => {
    if (!item) return;
    speak(item.sentence.de, { voiceURI: settings.ttsVoiceURI, rate: settings.ttsRate });
  };

  /**
   * A dictation card shows nothing until it is answered, so it has to speak on
   * arrival — otherwise the learner is looking at a blank box wondering what to
   * do. Every other kind stays silent until Space is pressed.
   */
  useEffect(() => {
    if (phase !== 'answering' || !item || !isAudioFirst(item.card.kind)) return;
    const timer = setTimeout(replay, 260);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, index]);

  const exit = (): void => {
    reset();
    navigate('/');
  };

  /**
   * The reveal is the pedagogical payload of the whole card, so a grade keypress
   * landing in the first fraction of a second after it appears is treated as the
   * tail of the submit press, not as a decision.
   */
  const REVEAL_GUARD_MS = 250;
  const gradeByKey = (value: Grade): void => {
    if (phase !== 'revealed') return;
    if (Date.now() - revealedAt < REVEAL_GUARD_MS) return;
    void applyGrade(value);
  };

  // Enter is owned here and ONLY here. Handling it in AnswerInput as well makes a
  // single press submit and then immediately grade, because React flushes the
  // submit synchronously before the event finishes bubbling to window.
  useHotkeys(
    {
      Escape: { allowInInput: true, run: exit },
      ' ': { run: replay },
      Enter: {
        allowInInput: true,
        run: () => {
          if (phase === 'answering') submit();
          // Enter on the reveal screen is the fast path for "Good".
          else if (phase === 'revealed') gradeByKey(3);
          else if (phase === 'done') exit();
        },
      },
      1: { run: () => gradeByKey(1) },
      2: { run: () => gradeByKey(2) },
      3: { run: () => gradeByKey(3) },
      4: { run: () => gradeByKey(4) },
    },
    phase !== 'loading',
  );

  if (phase === 'loading' || phase === 'idle') {
    return <p className="py-24 text-center text-sm text-ink-500">Building the queue…</p>;
  }

  if (phase === 'done') {
    const minutes = Math.max(1, Math.round((Date.now() - stats.startedAt) / 60000));
    return (
      <div className="mx-auto max-w-md py-24 text-center">
        <h1 className="text-lg font-medium text-ink-50">
          {stats.reviewed === 0 ? 'Nothing due.' : 'Session finished.'}
        </h1>
        {stats.reviewed > 0 && (
          <>
            <p className="mt-2 text-sm text-ink-400">
              {stats.reviewed} cards in ~{minutes} min
            </p>
            <div className="mt-6 flex justify-center gap-6 font-mono text-sm">
              <span className="text-ok">{stats.correct} correct</span>
              <span className="text-almost">{stats.nearMiss} almost</span>
              <span className="text-bad">{stats.incorrect} missed</span>
            </div>
          </>
        )}
        <button type="button" onClick={exit} className="btn-primary mt-8">
          Back to Heute <span className="kbd">↵</span>
        </button>
      </div>
    );
  }

  if (!item) return null;

  const progress = items.length > 0 ? (index / items.length) * 100 : 0;

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-8">
        <div className="h-0.5 w-full overflow-hidden rounded bg-ink-800">
          <div className="h-full bg-ink-500 transition-[width]" style={{ width: `${progress}%` }} />
        </div>
        <div className="mt-2 flex items-center justify-between font-mono text-2xs text-ink-500">
          <span>
            {index + 1} / {items.length}
          </span>
          <span className="flex items-center gap-3">
            {gauntletTags && (
              <span className="rounded bg-bad/20 px-1.5 text-bad">gauntlet</span>
            )}
            <span className="rounded bg-ink-800 px-1.5 text-ink-300">
              {KIND_LABEL[item.card.kind]}
            </span>
            {item.card.skillTags.map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
            <span className="flex items-center gap-1">
              <span className="kbd">esc</span> exit
            </span>
          </span>
        </div>
      </div>

      {/* A mined sentence has no translation — nobody wrote one at mining speed.
          Showing where it came from beats showing an empty line. */}
      {item.sentence.en.trim().length > 0 ? (
        <p className="mb-3 text-sm text-ink-400">{item.sentence.en}</p>
      ) : (
        <p className="mb-3 font-mono text-2xs text-ink-600">
          {isMined(item.sentence) ? `mined from ${item.sentence.source?.split(':')[1] ?? 'a text'}` : ''}
        </p>
      )}
      <CardPrompt
        kind={item.card.kind}
        sentence={item.sentence}
        {...(item.target ? { target: item.target } : {})}
        reveal={phase === 'revealed'}
        answer={answer}
        onAnswerChange={setAnswer}
      />

      <div className={usesTiles(item.card.kind) ? 'hidden' : 'mt-8'}>
        <AnswerInput
          ref={inputRef}
          value={answer}
          onChange={setAnswer}
          disabled={phase !== 'answering'}
          autoConvert={settings.umlautAutoConvert}
          autoConvertSS={settings.umlautAutoConvertSS}
          placeholder={KIND_PLACEHOLDER[item.card.kind]}
          aria-label="Your answer"
        />
        <div className="mt-2 flex items-center justify-between font-mono text-2xs text-ink-500">
          <span>
            <span className="kbd">ae</span> → ä · <span className="kbd">⌫</span> undoes it
          </span>
          <span>
            <span className="kbd">space</span> hear it
          </span>
        </div>
      </div>

      {/* Screen readers are told the verdict without having to hunt for it. */}
      <p role="status" aria-live="polite" className="sr-only">
        {phase === 'revealed' && result
          ? result.verdict === 'correct'
            ? 'Correct'
            : result.verdict === 'near-miss'
              ? `Almost. The answer is ${result.expected}`
              : `Not yet. The answer is ${result.expected}`
          : ''}
      </p>

      {phase === 'revealed' && result && (
        <div className="mt-6 space-y-4">
          <DiffView result={result} />
          <div className="grid grid-cols-4 gap-2">
            {GRADES.map((value) => {
              const preview = previews.find((entry) => entry.grade === value);
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => void applyGrade(value)}
                  className={`flex flex-col items-center gap-0.5 rounded-md border bg-ink-900 py-2 transition-colors ${GRADE_STYLES[value]}`}
                >
                  <span className="text-sm font-medium">{GRADE_LABELS[value]}</span>
                  <span className="font-mono text-2xs text-ink-500">
                    {value} · {preview?.intervalLabel ?? '—'}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-center font-mono text-2xs text-ink-600">
            <span className="kbd">↵</span> is Good
          </p>
        </div>
      )}
    </div>
  );
}
