/**
 * Free Write and Speak-a-Minute (SPEC §3.7).
 *
 * There is no LLM in this app, so neither of these is graded by the machine.
 * What they do instead is put a native-quality model next to your own work and
 * make you tag your own errors — which is a well-supported technique and, more
 * to the point, the only honest one available offline. A fabricated score would
 * be worse than no score.
 *
 * Everything written is kept forever. SPEC §3.7 asks for month 1 to be
 * rereadable in month 4, and that only works if nothing is thrown away.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadSpeakingPrompts, loadWritingPrompts } from '../../content/load';
import { db } from '../../db/schema';
import { recordDrillAttempt } from '../../srs/drillLog';
import { countWords } from '../../engine/text';
import { useHotkeys } from '../../lib/hotkeys';
import { isRecordingSupported, resamplePeaks, startRecording, type RecorderHandle } from '../../audio/recorder';
import { SENTENCE_TAGS, type SkillTag, type SpeakingTake, type Writing, type WritingPrompt } from '../../types';

/** The self-tag checklist. Kept to the things a learner can spot unaided. */
const SELF_TAG_CANDIDATES = [
  { tag: 'gender.assignment', label: 'Wrong gender / article' },
  { tag: 'case.acc.after-verb', label: 'Accusative where it should not be' },
  { tag: 'case.dat.after-verb', label: 'Missed a dative verb' },
  { tag: 'case.gen', label: 'Genitive slip' },
  { tag: 'adj.weak', label: 'Adjective ending' },
  { tag: 'plural.formation', label: 'Wrong plural' },
  { tag: 'order.v2', label: 'Verb not second' },
  { tag: 'order.verb-final', label: 'Verb not final after a conjunction' },
  { tag: 'order.tekamolo', label: 'Adverbial order' },
  { tag: 'order.separable-prefix', label: 'Separable prefix in the wrong place' },
  { tag: 'verb.perfekt-aux', label: 'haben / sein mix-up' },
  { tag: 'verb.strong-ablaut', label: 'Strong verb form' },
  { tag: 'verb.valency-prep', label: 'Wrong preposition after a verb' },
  { tag: 'connector.subordinating', label: 'Connector used wrongly' },
] as const satisfies readonly { tag: SkillTag; label: string }[];

/** Only tags the shipped content actually covers, so nothing dead is offered. */
const SELF_TAGS: { tag: SkillTag; label: string }[] = SELF_TAG_CANDIDATES.filter((entry) =>
  SENTENCE_TAGS.includes(entry.tag),
);

function todaysPrompt(prompts: readonly WritingPrompt[], now: Date): WritingPrompt {
  // Stable for the whole day: a prompt that changes when you reload is a prompt
  // you never commit to.
  const day = Math.floor(now.getTime() / 86_400_000);
  return prompts[day % prompts.length]!;
}

export function FreeWrite() {
  const navigate = useNavigate();
  const { prompts } = useMemo(() => loadWritingPrompts(), []);
  const [prompt, setPrompt] = useState<WritingPrompt>(() => todaysPrompt(prompts, new Date()));
  const [text, setText] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [selfTags, setSelfTags] = useState<SkillTag[]>([]);
  const [selfScore, setSelfScore] = useState<number | null>(null);
  const [saved, setSaved] = useState(false);
  const [history, setHistory] = useState<Writing[]>([]);
  const [reading, setReading] = useState<Writing | null>(null);

  const words = countWords(text);
  const enough = words >= prompt.minWords;

  const loadHistory = useCallback(async (): Promise<void> => {
    setHistory((await db.writings.orderBy('ts').reverse().toArray()).slice(0, 40));
  }, []);
  useEffect(() => void loadHistory(), [loadHistory]);

  const submit = (): void => {
    if (submitted || words === 0) return;
    setSubmitted(true);
  };

  /** Saving happens after self-tagging, so the tags travel with the writing. */
  const save = async (): Promise<void> => {
    const writing: Omit<Writing, 'id'> = {
      promptId: prompt.id,
      ts: Date.now(),
      text,
      wordCount: words,
      selfTags,
      ...(selfScore !== null ? { selfScore } : {}),
    };
    await db.writings.add(writing as Writing);

    // The self-tags are the point of the exercise: they are the learner's own
    // diagnosis, and they feed the same error log everything else writes to.
    if (selfTags.length > 0) {
      await db.errors.bulkAdd(
        selfTags.map((skillTag) => ({
          ts: Date.now(),
          skillTag,
          cardId: `write:${prompt.id}`,
          userAnswer: '(self-tagged in free writing)',
          correct: '',
          diffKind: 'lexical' as const,
        })),
      );
    }
    void recordDrillAttempt({
      ts: Date.now(),
      module: 'produce',
      drill: 'free-write',
      itemId: `write:${prompt.id}`,
      ruleId: prompt.cefr,
      skillTags: [],
      // Writing is not pass/fail. The attempt is recorded so the count is real;
      // the judgement stays with the learner.
      correct: true,
      score: selfScore !== null ? selfScore / 5 : 1,
      answer: `${words} words`,
      expected: `${prompt.minWords}-${prompt.maxWords} words`,
    });

    setSaved(true);
    await loadHistory();
  };

  useHotkeys({
    Escape: { allowInInput: true, run: () => navigate('/produce') },
    'mod+Enter': { allowInInput: true, run: () => (submitted ? void save() : submit()) },
  });

  if (reading) {
    const source = prompts.find((entry) => entry.id === reading.promptId);
    return (
      <div className="mx-auto max-w-2xl">
        <button
          type="button"
          onClick={() => setReading(null)}
          className="mb-5 text-2xs text-ink-500 hover:text-ink-300"
        >
          ← Back
        </button>
        <p className="text-2xs uppercase tracking-wider text-ink-600">
          {new Date(reading.ts).toLocaleDateString()} · {reading.wordCount} words
        </p>
        <h1 className="mt-1 text-lg text-ink-50">{source?.title ?? reading.promptId}</h1>
        <p className="mt-4 whitespace-pre-wrap text-base leading-relaxed text-ink-200">
          {reading.text}
        </p>
        {reading.selfTags.length > 0 && (
          <div className="mt-5 border-t border-ink-800 pt-4">
            <p className="label mb-2">What you flagged at the time</p>
            <div className="flex flex-wrap gap-1">
              {reading.selfTags.map((tag) => (
                <span key={tag} className="rounded bg-ink-850 px-2 py-0.5 font-mono text-2xs text-ink-400">
                  {tag}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center gap-3 text-2xs text-ink-600">
        <button type="button" onClick={() => navigate('/produce')} className="hover:text-ink-300">
          ← Production <span className="kbd">esc</span>
        </button>
        <span className="ml-auto font-mono">{history.length} pieces kept</span>
      </div>

      <header className="mb-4">
        <p className="font-mono text-2xs uppercase tracking-wider text-almost">
          {prompt.cefr} · {prompt.minWords}–{prompt.maxWords} words
        </p>
        <h1 className="mt-1 text-lg font-medium text-ink-50">{prompt.title}</h1>
        <p className="mt-1.5 text-sm leading-relaxed text-ink-300">{prompt.prompt}</p>
      </header>

      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        disabled={submitted}
        rows={14}
        spellCheck={false}
        aria-label="Your writing"
        placeholder="Schreib auf Deutsch…"
        className="w-full rounded-md border border-ink-600 bg-ink-850 px-4 py-3 text-base leading-relaxed text-ink-50 placeholder:text-ink-500 focus:border-ink-400 focus:outline-none disabled:opacity-70"
      />
      <div className="mt-2 flex items-center justify-between font-mono text-2xs">
        <span className={enough ? 'text-ok' : 'text-ink-600'}>
          {words} / {prompt.minWords} words
        </span>
        <span className="text-ink-600">
          <span className="kbd">⌘</span>
          <span className="kbd">↵</span> submit
        </span>
      </div>

      {!submitted && (
        <button
          type="button"
          onClick={submit}
          disabled={words === 0}
          className="btn-primary mt-4 w-full justify-center disabled:opacity-40"
        >
          Submit and see the model
        </button>
      )}

      {submitted && (
        <div className="mt-6 space-y-5">
          <section className="rounded-lg border border-ink-700 bg-ink-900 p-4">
            <p className="text-2xs uppercase tracking-wider text-ink-600">Model answer</p>
            <p className="mt-2 whitespace-pre-wrap text-base leading-relaxed text-ink-100">
              {prompt.model}
            </p>
            <div className="mt-4 border-t border-ink-800 pt-3">
              <p className="label mb-2">What it is demonstrating</p>
              <ul className="space-y-1.5">
                {prompt.structures.map((structure, index) => (
                  <li key={index} className="flex gap-2 text-2xs leading-relaxed text-ink-400">
                    <span className="text-almost">→</span>
                    <span>{structure}</span>
                  </li>
                ))}
              </ul>
            </div>
            <p className="mt-3 border-t border-ink-800 pt-3 text-2xs leading-relaxed text-ink-600">
              This is a demonstration, not a correct answer — several good answers exist. Compare
              the structures, not the content.
            </p>
          </section>

          <section className="rounded-lg border border-ink-700 bg-ink-900 p-4">
            <p className="label mb-1">Tag your own errors</p>
            <p className="mb-3 text-2xs leading-relaxed text-ink-500">
              Reread your text against the model and mark what you got wrong. These go into the
              same error log as everything else, so what you flag here changes what you get
              drilled on.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {SELF_TAGS.map((entry) => (
                <button
                  key={entry.tag}
                  type="button"
                  onClick={() =>
                    setSelfTags((current) =>
                      current.includes(entry.tag)
                        ? current.filter((tag) => tag !== entry.tag)
                        : [...current, entry.tag],
                    )
                  }
                  className={`rounded px-2 py-1 text-2xs transition-colors ${
                    selfTags.includes(entry.tag)
                      ? 'bg-bad/20 text-bad'
                      : 'bg-ink-850 text-ink-400 hover:text-ink-200'
                  }`}
                >
                  {entry.label}
                </button>
              ))}
            </div>

            <div className="mt-4 border-t border-ink-800 pt-3">
              <p className="label mb-2">How did it go?</p>
              <div className="flex gap-2">
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setSelfScore(value)}
                    className={`h-9 flex-1 rounded-md border text-sm transition-colors ${
                      selfScore === value
                        ? 'border-ink-400 bg-ink-800 text-ink-50'
                        : 'border-ink-700 text-ink-500 hover:text-ink-200'
                    }`}
                  >
                    {value}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {saved ? (
            <p className="rounded-lg border border-ok/40 bg-ok/5 p-4 text-2xs text-ok">
              Saved. It will still be here in month four.
            </p>
          ) : (
            <button type="button" onClick={() => void save()} className="btn-primary w-full justify-center">
              Save this piece <span className="kbd">⌘↵</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              const index = prompts.indexOf(prompt);
              setPrompt(prompts[(index + 1) % prompts.length]!);
              setText('');
              setSubmitted(false);
              setSelfTags([]);
              setSelfScore(null);
              setSaved(false);
            }}
            className="btn w-full justify-center text-2xs"
          >
            Another prompt
          </button>
        </div>
      )}

      {history.length > 0 && !submitted && (
        <section className="mt-8 border-t border-ink-800 pt-4">
          <p className="label mb-2">Everything you have written</p>
          <ul className="divide-y divide-ink-800 overflow-hidden rounded-lg border border-ink-700 bg-ink-900">
            {history.map((entry) => {
              const source = prompts.find((row) => row.id === entry.promptId);
              return (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => setReading(entry)}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-ink-850"
                  >
                    <span className="w-20 shrink-0 font-mono text-2xs text-ink-600">
                      {new Date(entry.ts).toLocaleDateString()}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-2xs text-ink-300">
                      {source?.title ?? entry.promptId}
                    </span>
                    <span className="shrink-0 font-mono text-2xs text-ink-600">
                      {entry.wordCount}w
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Speak-a-Minute
// ---------------------------------------------------------------------------

const SECONDS = 60;

export function SpeakAMinute() {
  const navigate = useNavigate();
  const { prompts, rubric } = useMemo(() => loadSpeakingPrompts(), []);
  const [prompt, setPrompt] = useState(() => prompts[Math.floor(Math.random() * prompts.length)]!);
  const [recorder, setRecorder] = useState<RecorderHandle | null>(null);
  const [remaining, setRemaining] = useState(SECONDS);
  const [latest, setLatest] = useState<{ url: string; durationMs: number; recordingId?: number } | null>(null);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [saved, setSaved] = useState(false);
  const [takes, setTakes] = useState<SpeakingTake[]>([]);
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<RecorderHandle | null>(null);

  const loadTakes = useCallback(async (): Promise<void> => {
    setTakes((await db.speakingTakes.orderBy('ts').reverse().toArray()).slice(0, 60));
  }, []);
  useEffect(() => void loadTakes(), [loadTakes]);

  useEffect(
    () => () => {
      recorderRef.current?.cancel();
      if (latest) URL.revokeObjectURL(latest.url);
    },
    [latest],
  );

  const stop = useCallback(async (): Promise<void> => {
    const handle = recorderRef.current;
    if (!handle) return;
    recorderRef.current = null;
    setRecorder(null);
    const result = await handle.stop();
    const recording = await db.recordings.add({
      refId: `speak:${prompt.id}`,
      ts: Date.now(),
      blob: result.blob,
      mimeType: result.mimeType,
      durationMs: result.durationMs,
      peaks: resamplePeaks(result.peaks, 64),
    } as never);
    setLatest({
      url: URL.createObjectURL(result.blob),
      durationMs: result.durationMs,
      recordingId: recording as number,
    });
  }, [prompt.id]);

  // The countdown IS the exercise — sixty seconds, then it stops whether you
  // are finished or not.
  useEffect(() => {
    if (!recorder) return;
    setRemaining(SECONDS);
    const started = Date.now();
    const timer = setInterval(() => {
      const left = SECONDS - Math.floor((Date.now() - started) / 1000);
      setRemaining(Math.max(0, left));
      if (left <= 0) void stop();
    }, 200);
    return () => clearInterval(timer);
  }, [recorder, stop]);

  const start = async (): Promise<void> => {
    setError(null);
    setSaved(false);
    setScores({});
    if (latest) URL.revokeObjectURL(latest.url);
    setLatest(null);
    try {
      const handle = await startRecording();
      recorderRef.current = handle;
      setRecorder(handle);
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name === 'NotAllowedError'
          ? 'Microphone access was denied. Allow it in the browser’s site settings.'
          : 'Could not start recording.',
      );
    }
  };

  const save = async (): Promise<void> => {
    if (!latest) return;
    await db.speakingTakes.add({
      promptId: prompt.id,
      ts: Date.now(),
      durationMs: latest.durationMs,
      scores,
      ...(latest.recordingId !== undefined ? { recordingId: latest.recordingId } : {}),
    } as SpeakingTake);
    void recordDrillAttempt({
      ts: Date.now(),
      module: 'produce',
      drill: 'speak-minute',
      itemId: `speak:${prompt.id}`,
      ruleId: prompt.cefr,
      skillTags: [],
      correct: true,
      score:
        Object.values(scores).length > 0
          ? Object.values(scores).reduce((sum, value) => sum + value, 0) / (5 * Object.values(scores).length)
          : 0,
      answer: `${Math.round(latest.durationMs / 1000)}s`,
      expected: '60s',
    });
    setSaved(true);
    await loadTakes();
  };

  useHotkeys({
    Escape: () => navigate('/produce'),
    r: () => (recorder ? void stop() : void start()),
  });

  /** Weekly averages, so progress is visible over months rather than takes. */
  const weekly = useMemo(() => {
    const byWeek = new Map<string, { total: number; count: number; n: number }>();
    for (const take of takes) {
      const date = new Date(take.ts);
      const week = `${date.getFullYear()}-W${String(
        Math.ceil(((date.getTime() - new Date(date.getFullYear(), 0, 1).getTime()) / 86_400_000 + 1) / 7),
      ).padStart(2, '0')}`;
      const values = Object.values(take.scores);
      if (values.length === 0) continue;
      const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
      const row = byWeek.get(week) ?? { total: 0, count: 0, n: 0 };
      byWeek.set(week, { total: row.total + mean, count: row.count + 1, n: row.n + 1 });
    }
    return [...byWeek.entries()]
      .map(([week, row]) => ({ week, mean: row.total / row.count, takes: row.count }))
      .sort((a, b) => a.week.localeCompare(b.week));
  }, [takes]);

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center gap-3 text-2xs text-ink-600">
        <button type="button" onClick={() => navigate('/produce')} className="hover:text-ink-300">
          ← Production <span className="kbd">esc</span>
        </button>
        <span className="ml-auto font-mono">{takes.length} takes</span>
      </div>

      <header className="mb-5">
        <p className="font-mono text-2xs uppercase tracking-wider text-almost">
          {prompt.cefr} · 60 Sekunden
        </p>
        <h1 className="mt-1 text-lg leading-snug text-ink-50">{prompt.prompt}</h1>
      </header>

      {!isRecordingSupported() && (
        <p className="mb-4 rounded-lg border border-almost/40 bg-almost/10 p-4 text-2xs text-almost">
          This browser cannot record audio. The prompts and the rubric still work.
        </p>
      )}
      {error && (
        <p className="mb-4 rounded-lg border border-bad/40 bg-bad/10 p-4 text-2xs text-bad">{error}</p>
      )}

      <div className="mb-5 flex flex-col items-center gap-4 rounded-lg border border-ink-700 bg-ink-900 py-10">
        <div
          className={`font-mono text-5xl tabular-nums ${
            recorder ? (remaining <= 10 ? 'text-bad' : 'text-almost') : 'text-ink-700'
          }`}
        >
          0:{String(recorder ? remaining : SECONDS).padStart(2, '0')}
        </div>
        <button
          type="button"
          onClick={() => (recorder ? void stop() : void start())}
          disabled={!isRecordingSupported()}
          className={`justify-center disabled:opacity-40 ${recorder ? 'btn border-bad text-bad' : 'btn-primary'}`}
        >
          {recorder ? '■ Stop' : '● Start speaking'} <span className="kbd">r</span>
        </button>
      </div>

      {latest && (
        <div className="space-y-4">
          <audio src={latest.url} controls className="w-full" />

          <section className="rounded-lg border border-ink-700 bg-ink-900 p-4">
            <p className="label mb-1">Score yourself</p>
            <p className="mb-3 text-2xs leading-relaxed text-ink-500">
              Listen back before you score. The descriptors are the Goethe speaking criteria — the
              app cannot judge these, and pretending otherwise would give you a number that means
              nothing.
            </p>
            <ul className="space-y-4">
              {rubric.map((row) => (
                <li key={row.id}>
                  <div className="flex items-baseline justify-between">
                    <span className="text-sm text-ink-100">{row.label}</span>
                    <span className="font-mono text-2xs text-ink-600">{scores[row.id] ?? '—'}</span>
                  </div>
                  <p className="mt-0.5 text-2xs text-ink-500">{row.descriptor}</p>
                  <div className="mt-2 flex gap-1.5">
                    {[1, 2, 3, 4, 5].map((value) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setScores((current) => ({ ...current, [row.id]: value }))}
                        className={`h-8 flex-1 rounded border text-2xs transition-colors ${
                          scores[row.id] === value
                            ? 'border-ink-400 bg-ink-800 text-ink-50'
                            : 'border-ink-700 text-ink-600 hover:text-ink-300'
                        }`}
                      >
                        {value}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1.5 flex justify-between font-mono text-2xs text-ink-700">
                    <span>1 · {row.band1}</span>
                  </p>
                  <p className="font-mono text-2xs text-ink-700">5 · {row.band5}</p>
                </li>
              ))}
            </ul>
          </section>

          {saved ? (
            <p className="rounded-lg border border-ok/40 bg-ok/5 p-4 text-2xs text-ok">Take saved.</p>
          ) : (
            <button
              type="button"
              onClick={() => void save()}
              disabled={Object.keys(scores).length < rubric.length}
              className="btn-primary w-full justify-center disabled:opacity-40"
            >
              Save this take
            </button>
          )}
        </div>
      )}

      <div className="mt-6 flex gap-2">
        <button
          type="button"
          onClick={() => {
            setPrompt(prompts[Math.floor(Math.random() * prompts.length)]!);
            setLatest(null);
            setScores({});
            setSaved(false);
          }}
          className="btn flex-1 justify-center text-2xs"
        >
          Another prompt
        </button>
      </div>

      {weekly.length > 1 && (
        <section className="mt-8 border-t border-ink-800 pt-4">
          <p className="label mb-1">Week by week</p>
          <p className="mb-3 text-2xs text-ink-600">
            Your own average across the four descriptors. It moves slowly — that is what
            improvement in speaking looks like.
          </p>
          <ul className="space-y-1.5">
            {weekly.map((row) => (
              <li key={row.week} className="flex items-center gap-3">
                <span className="w-20 shrink-0 font-mono text-2xs text-ink-600">{row.week}</span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-800">
                  <div className="h-full bg-ink-400" style={{ width: `${(row.mean / 5) * 100}%` }} />
                </div>
                <span className="w-16 shrink-0 text-right font-mono text-2xs text-ink-400">
                  {row.mean.toFixed(1)} · {row.takes}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
