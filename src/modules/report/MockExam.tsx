/**
 * Mock exam mode (SPEC §3.9).
 *
 * Four sections in the real order and at the real timings. Reading and listening
 * are multiple choice because that is what the actual exam does — this is the
 * one screen in the app where recognition is the honest format, since the skill
 * being rehearsed is comprehension under time pressure rather than production.
 *
 * Writing and speaking are not machine-graded, for the same reason nothing else
 * in the app is: there is no model here to grade them. What they get instead is
 * a model answer with its structures named, and the band descriptors to score
 * against.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { loadMockExams } from '../../content/load';
import { db } from '../../db/schema';
import { countWords } from '../../engine/text';
import { useHotkeys } from '../../lib/hotkeys';
import { useSettings } from '../../store/settings';
import { cancel as cancelSpeech, speak } from '../../audio/tts';
import { VoiceWarning } from '../../components/VoiceWarning';
import type { ExamAttempt, ExamSection } from '../../types';

const SECTION_LABEL: Record<ExamSection, string> = {
  lesen: 'Leseverstehen',
  hoeren: 'Hörverstehen',
  schreiben: 'Schreiben',
  sprechen: 'Sprechen',
};
const SECTIONS: ExamSection[] = ['lesen', 'hoeren', 'schreiben', 'sprechen'];

function Timer({ minutes, onExpire }: { minutes: number; onExpire: () => void }) {
  const [left, setLeft] = useState(minutes * 60);
  const expired = useRef(false);

  useEffect(() => {
    setLeft(minutes * 60);
    expired.current = false;
    const started = Date.now();
    const timer = setInterval(() => {
      const remaining = minutes * 60 - Math.floor((Date.now() - started) / 1000);
      setLeft(Math.max(0, remaining));
      if (remaining <= 0 && !expired.current) {
        expired.current = true;
        onExpire();
      }
    }, 500);
    return () => clearInterval(timer);
  }, [minutes, onExpire]);

  const mm = Math.floor(left / 60);
  const ss = left % 60;
  return (
    <span
      className={`font-mono text-2xs tabular-nums ${left <= 60 ? 'text-bad' : 'text-ink-500'}`}
      aria-label={`${mm} minutes ${ss} seconds remaining`}
    >
      {mm}:{String(ss).padStart(2, '0')}
    </span>
  );
}

export function MockExamPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const settings = useSettings((state) => state.settings);
  const { sets } = useMemo(() => loadMockExams(), []);

  const setId = params.get('set');
  const set = sets.find((entry) => entry.id === setId);

  const [section, setSection] = useState<ExamSection>('lesen');
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [revealed, setRevealed] = useState(false);
  const [written, setWritten] = useState('');
  const [showModel, setShowModel] = useState(false);
  const [selfWrite, setSelfWrite] = useState<number | null>(null);
  const [selfSpeak, setSelfSpeak] = useState<number | null>(null);
  const [startedAt] = useState(() => Date.now());
  const [saved, setSaved] = useState(false);
  const [history, setHistory] = useState<ExamAttempt[]>([]);

  useEffect(() => {
    void db.examAttempts.orderBy('ts').reverse().toArray().then(setHistory);
  }, [saved]);

  useEffect(() => () => cancelSpeech(), []);
  useHotkeys({ Escape: () => navigate('/report') });

  const score = useCallback(
    (which: 'lesen' | 'hoeren'): { correct: number; total: number } => {
      if (!set) return { correct: 0, total: 0 };
      let correct = 0;
      let total = 0;
      for (const passage of set[which]) {
        for (const [index, question] of passage.questions.entries()) {
          total++;
          if (answers[`${passage.id}:${index}`] === question.answer) correct++;
        }
      }
      return { correct, total };
    },
    [set, answers],
  );

  const finish = async (): Promise<void> => {
    if (!set) return;
    const attempt: Omit<ExamAttempt, 'id'> = {
      setId: set.id,
      ts: Date.now(),
      lesen: score('lesen'),
      hoeren: score('hoeren'),
      schreibenWords: countWords(written),
      ...(selfWrite !== null ? { schreibenSelf: selfWrite } : {}),
      ...(selfSpeak !== null ? { sprechenSelf: selfSpeak } : {}),
      minutesTaken: Math.round((Date.now() - startedAt) / 60_000),
    };
    await db.examAttempts.add(attempt as ExamAttempt);
    setSaved(true);
  };

  // --- set picker ---------------------------------------------------------
  if (!set) {
    return (
      <div className="mx-auto max-w-2xl">
        <button
          type="button"
          onClick={() => navigate('/report')}
          className="mb-5 text-2xs text-ink-500 hover:text-ink-300"
        >
          ← Report <span className="kbd">esc</span>
        </button>
        <h1 className="text-lg font-medium text-ink-50">Mock exam</h1>
        <p className="mt-1 mb-5 max-w-xl text-sm leading-relaxed text-ink-400">
          Four sections at the real timings, shaped like Goethe/telc. These are original items
          written to the same task types — not reproductions of any published paper.
        </p>

        <ul className="divide-y divide-ink-800 overflow-hidden rounded-lg border border-ink-700 bg-ink-900">
          {sets.map((entry) => {
            const taken = history.filter((row) => row.setId === entry.id);
            const total = Object.values(entry.minutes).reduce((sum, value) => sum + value, 0);
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  onClick={() => {
                    setParams({ set: entry.id });
                    setSection('lesen');
                    setAnswers({});
                    setRevealed(false);
                    setSaved(false);
                  }}
                  className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-ink-850"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-ink-100">{entry.title}</span>
                    <span className="mt-0.5 block font-mono text-2xs text-ink-600">
                      {entry.level} · {total} min ·{' '}
                      {entry.lesen.reduce((n, p) => n + p.questions.length, 0)} lesen ·{' '}
                      {entry.hoeren.reduce((n, p) => n + p.questions.length, 0)} hören
                    </span>
                  </span>
                  {taken.length > 0 && (
                    <span className="shrink-0 font-mono text-2xs text-ok">
                      {taken.length}× taken
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>

        {history.length > 0 && (
          <section className="mt-6">
            <p className="label mb-2">Previous sittings</p>
            <ul className="space-y-1.5">
              {history.slice(0, 10).map((attempt) => (
                <li key={attempt.id} className="flex items-center gap-3 font-mono text-2xs">
                  <span className="w-20 shrink-0 text-ink-600">
                    {new Date(attempt.ts).toLocaleDateString()}
                  </span>
                  <span className="w-16 shrink-0 text-ink-400">{attempt.setId}</span>
                  <span className="text-ink-300">
                    L {attempt.lesen.correct}/{attempt.lesen.total} · H {attempt.hoeren.correct}/
                    {attempt.hoeren.total}
                  </span>
                  <span className="ml-auto text-ink-600">{attempt.minutesTaken} min</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    );
  }

  const lesenScore = score('lesen');
  const hoerenScore = score('hoeren');

  return (
    <div className="mx-auto max-w-2xl pb-16">
      <div className="mb-4 flex items-center gap-3 text-2xs text-ink-600">
        <button
          type="button"
          onClick={() => setParams({})}
          className="hover:text-ink-300"
        >
          ← All sets <span className="kbd">esc</span>
        </button>
        <span className="ml-auto flex items-center gap-3">
          <span className="font-mono">{set.title}</span>
          <Timer minutes={set.minutes[section]} onExpire={() => setRevealed(true)} />
        </span>
      </div>

      <nav
        className="mb-5 grid grid-cols-4 gap-1 rounded-lg border border-ink-700 bg-ink-900 p-1"
        role="tablist"
        aria-label="Exam sections"
      >
        {SECTIONS.map((entry) => (
          <button
            key={entry}
            type="button"
            role="tab"
            aria-selected={section === entry}
            onClick={() => setSection(entry)}
            className={`rounded-md px-2 py-1.5 text-2xs transition-colors ${
              section === entry ? 'bg-ink-800 text-ink-50' : 'text-ink-400 hover:text-ink-200'
            }`}
          >
            {SECTION_LABEL[entry]}
            <span className="ml-1 text-ink-600">{set.minutes[entry]}′</span>
          </button>
        ))}
      </nav>

      {section === 'lesen' && (
        <div className="space-y-6">
          {set.lesen.map((passage) => (
            <article key={passage.id}>
              <h2 className="mb-2 text-sm text-ink-100">{passage.title}</h2>
              <p className="mb-4 whitespace-pre-wrap rounded-lg border border-ink-700 bg-ink-900 p-4 text-sm leading-relaxed text-ink-200">
                {passage.text}
              </p>
              {passage.questions.map((question, index) => (
                <Question
                  key={index}
                  id={`${passage.id}:${index}`}
                  question={question}
                  chosen={answers[`${passage.id}:${index}`]}
                  revealed={revealed}
                  onChoose={(value) =>
                    setAnswers((current) => ({ ...current, [`${passage.id}:${index}`]: value }))
                  }
                />
              ))}
            </article>
          ))}
        </div>
      )}

      {section === 'hoeren' && (
        <div className="space-y-6">
          <VoiceWarning />
          {set.hoeren.map((passage) => (
            <article key={passage.id}>
              <div className="mb-2 flex items-center gap-3">
                <h2 className="text-sm text-ink-100">{passage.title}</h2>
                <button
                  type="button"
                  onClick={() =>
                    speak(passage.transcript, {
                      voiceURI: settings.ttsVoiceURI,
                      rate: settings.ttsRate,
                    })
                  }
                  className="btn text-2xs"
                >
                  ▶ Play
                </button>
              </div>
              {/* The transcript stays hidden until the answers are revealed —
                  otherwise it is a reading exercise wearing a listening label. */}
              {revealed && (
                <p className="mb-4 whitespace-pre-wrap rounded-lg border border-ink-700 bg-ink-900 p-4 text-2xs leading-relaxed text-ink-400">
                  {passage.transcript}
                </p>
              )}
              {passage.questions.map((question, index) => (
                <Question
                  key={index}
                  id={`${passage.id}:${index}`}
                  question={question}
                  chosen={answers[`${passage.id}:${index}`]}
                  revealed={revealed}
                  onChoose={(value) =>
                    setAnswers((current) => ({ ...current, [`${passage.id}:${index}`]: value }))
                  }
                />
              ))}
            </article>
          ))}
        </div>
      )}

      {section === 'schreiben' && set.schreiben[0] && (
        <div>
          <p className="mb-4 rounded-lg border border-ink-700 bg-ink-900 p-4 text-sm leading-relaxed text-ink-200">
            {set.schreiben[0].task}
          </p>
          <textarea
            value={written}
            onChange={(event) => setWritten(event.target.value)}
            rows={14}
            spellCheck={false}
            aria-label="Your exam answer"
            placeholder="Schreib auf Deutsch…"
            className="w-full rounded-md border border-ink-600 bg-ink-850 px-4 py-3 text-base leading-relaxed text-ink-50 placeholder:text-ink-500 focus:border-ink-400 focus:outline-none"
          />
          <p className="mt-2 font-mono text-2xs text-ink-600">
            {countWords(written)} / {set.schreiben[0].minWords} words
          </p>

          {!showModel ? (
            <button
              type="button"
              onClick={() => setShowModel(true)}
              className="btn-primary mt-4 w-full justify-center"
            >
              Compare with the model answer
            </button>
          ) : (
            <div className="mt-4 space-y-4">
              <section className="rounded-lg border border-ink-700 bg-ink-900 p-4">
                <p className="label mb-2">Model answer</p>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-100">
                  {set.schreiben[0].model}
                </p>
                <div className="mt-4 border-t border-ink-800 pt-3">
                  <p className="label mb-2">Band descriptors it satisfies</p>
                  <ul className="space-y-1.5">
                    {set.schreiben[0].structures.map((structure, index) => (
                      <li key={index} className="flex gap-2 text-2xs leading-relaxed text-ink-400">
                        <span className="text-almost">→</span>
                        <span>{structure}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
              <SelfScore label="Score your writing" value={selfWrite} onChange={setSelfWrite} />
            </div>
          )}
        </div>
      )}

      {section === 'sprechen' && (
        <div className="space-y-4">
          {set.sprechen.map((task) => (
            <article key={task.id} className="rounded-lg border border-ink-700 bg-ink-900 p-4">
              <p className="font-mono text-2xs text-almost">{task.minutes} Minuten</p>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-200">{task.task}</p>
            </article>
          ))}
          <p className="rounded-lg border border-ink-700 bg-ink-900 p-4 text-2xs leading-relaxed text-ink-500">
            Record yourself in Speak-a-Minute with these prompts, then come back and score. The app
            cannot judge speaking, and a number it invented would be worth nothing.
          </p>
          <button
            type="button"
            onClick={() => navigate('/produce/speak')}
            className="btn w-full justify-center text-2xs"
          >
            Open Speak-a-Minute
          </button>
          <SelfScore label="Score your speaking" value={selfSpeak} onChange={setSelfSpeak} />
        </div>
      )}

      {/* --- scoring bar -------------------------------------------------- */}
      <div className="mt-8 border-t border-ink-800 pt-4">
        {!revealed ? (
          <button
            type="button"
            onClick={() => setRevealed(true)}
            className="btn-primary w-full justify-center"
          >
            Finish and mark the answers
          </button>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="panel p-4">
                <div className="label">Leseverstehen</div>
                <div className="mt-1 font-mono text-2xl text-ink-50">
                  {lesenScore.correct}/{lesenScore.total}
                </div>
              </div>
              <div className="panel p-4">
                <div className="label">Hörverstehen</div>
                <div className="mt-1 font-mono text-2xl text-ink-50">
                  {hoerenScore.correct}/{hoerenScore.total}
                </div>
              </div>
            </div>
            <p className="text-2xs leading-relaxed text-ink-600">
              Only the two comprehension sections are auto-marked, because only they have single
              right answers. Writing and speaking are yours to judge against the descriptors — the
              real exam uses a human examiner for exactly the same reason.
            </p>
            {saved ? (
              <p className="rounded-lg border border-ok/40 bg-ok/5 p-4 text-2xs text-ok">
                Sitting saved. Take the same set again in a month and the two are comparable.
              </p>
            ) : (
              <button
                type="button"
                onClick={() => void finish()}
                className="btn-primary w-full justify-center"
              >
                Save this sitting
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function SelfScore({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (value: number) => void;
}) {
  return (
    <fieldset className="rounded-lg border border-ink-700 bg-ink-900 p-4">
      <legend className="label px-1">{label}</legend>
      <div className="mt-1 flex gap-2">
        {[1, 2, 3, 4, 5].map((score) => (
          <button
            key={score}
            type="button"
            aria-pressed={value === score}
            onClick={() => onChange(score)}
            className={`h-9 flex-1 rounded-md border text-sm transition-colors ${
              value === score
                ? 'border-ink-400 bg-ink-800 text-ink-50'
                : 'border-ink-700 text-ink-500 hover:text-ink-200'
            }`}
          >
            {score}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Question({
  id,
  question,
  chosen,
  revealed,
  onChoose,
}: {
  id: string;
  question: { prompt: string; options: string[]; answer: number; why: string };
  chosen: number | undefined;
  revealed: boolean;
  onChoose: (value: number) => void;
}) {
  return (
    <fieldset className="mb-4 rounded-lg border border-ink-800 p-3">
      <legend className="px-1 text-2xs leading-relaxed text-ink-200">{question.prompt}</legend>
      <div className="mt-1 space-y-1">
        {question.options.map((option, index) => {
          const isAnswer = index === question.answer;
          const isChosen = chosen === index;
          const tone = revealed
            ? isAnswer
              ? 'border-ok bg-ok/10 text-ink-50'
              : isChosen
                ? 'border-bad bg-bad/10 text-bad'
                : 'border-ink-800 text-ink-600'
            : isChosen
              ? 'border-ink-400 bg-ink-800 text-ink-50'
              : 'border-ink-700 text-ink-300 hover:border-ink-500';
          return (
            <button
              key={index}
              type="button"
              role="radio"
              aria-checked={isChosen}
              aria-label={option}
              disabled={revealed}
              onClick={() => onChoose(index)}
              className={`w-full rounded border px-3 py-1.5 text-left text-2xs transition-colors ${tone}`}
            >
              <span className="mr-2 font-mono text-ink-600">
                {String.fromCharCode(65 + index)}
              </span>
              {option}
            </button>
          );
        })}
      </div>
      {revealed && (
        <p className="mt-2 px-1 text-2xs leading-relaxed text-ink-500">{question.why}</p>
      )}
      <input type="hidden" name={id} value={chosen ?? ''} readOnly />
    </fieldset>
  );
}
