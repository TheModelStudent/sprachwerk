/**
 * Per-text comprehension (SPEC §3.5 requirement 7).
 *
 * Five questions in German, typed answers, then a three-sentence summary held up
 * against a model. The summary is NOT scored — see engine/freeAnswer.ts for why
 * — it is diffed, so what you get back is "the model also mentions X", which is
 * a thing you can act on, rather than a number that means nothing.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { loadReaderTexts } from '../../content/load';
import { db } from '../../db/schema';
import { compareSummaries, scoreFreeAnswer, type AnswerScore } from '../../engine/freeAnswer';
import { AnswerInput, type AnswerInputHandle } from '../../components/AnswerInput';
import { useHotkeys } from '../../lib/hotkeys';
import { useSettings } from '../../store/settings';
import type { ReaderText } from '../../types';

const VERDICT_STYLE = {
  correct: { tone: 'text-ok', glyph: '✓', label: 'Correct' },
  partial: { tone: 'text-almost', glyph: '≈', label: 'Partly' },
  incorrect: { tone: 'text-bad', glyph: '✕', label: 'Not yet' },
} as const;

function QuestionCard({
  index,
  total,
  question,
  accepted,
  onNext,
}: {
  index: number;
  total: number;
  question: string;
  accepted: readonly string[];
  onNext: (score: AnswerScore) => void;
}) {
  const settings = useSettings((state) => state.settings);
  const [value, setValue] = useState('');
  const [score, setScore] = useState<AnswerScore | null>(null);
  const inputRef = useRef<AnswerInputHandle>(null);

  useEffect(() => {
    setValue('');
    setScore(null);
    inputRef.current?.focus();
  }, [index]);

  const submit = (): void => {
    if (score) {
      onNext(score);
      return;
    }
    if (value.trim().length === 0) return;
    setScore(scoreFreeAnswer(accepted, value));
  };

  useHotkeys({ Enter: { allowInInput: true, run: submit } });

  const style = score ? VERDICT_STYLE[score.verdict] : null;

  return (
    <div>
      <div className="mb-1 font-mono text-2xs text-ink-600">
        {index + 1} / {total}
      </div>
      <h2 className="mb-4 text-lg leading-snug text-ink-50">{question}</h2>

      <AnswerInput
        ref={inputRef}
        value={value}
        onChange={setValue}
        disabled={score !== null}
        autoConvert={settings.umlautAutoConvert}
        autoConvertSS={settings.umlautAutoConvertSS}
        placeholder="Antworte auf Deutsch…"
        aria-label="Your answer in German"
      />

      {score && style && (
        <div className="mt-4 rounded-lg border border-ink-700 bg-ink-900 p-4">
          <div className={`flex items-baseline gap-2 text-sm ${style.tone}`}>
            <span aria-hidden>{style.glyph}</span>
            <span>{style.label}</span>
            <span className="font-mono text-2xs text-ink-600">
              {Math.round(score.recall * 100)}% of the key words
            </span>
          </div>
          <p className="mt-2 text-2xs uppercase tracking-wider text-ink-600">Model answer</p>
          <p className="mt-1 text-sm text-ink-200">{score.matched}</p>
          {score.missing.length > 0 && (
            <p className="mt-2 text-2xs text-ink-500">
              Not in your answer:{' '}
              <span className="font-mono text-ink-400">{score.missing.join(', ')}</span>
            </p>
          )}
          <p className="mt-3 text-2xs text-ink-600">
            Graded on content words, so word order and endings are not counted here — those have
            their own cards.
          </p>
        </div>
      )}

      <button type="button" onClick={submit} className="btn-primary mt-4 w-full justify-center">
        {score ? 'Next' : 'Check'} <span className="kbd">↵</span>
      </button>
    </div>
  );
}

function SummaryStage({ text, onDone }: { text: ReaderText; onDone: () => void }) {
  const [value, setValue] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const comparison = useMemo(
    () => (submitted ? compareSummaries(text.summary, value) : null),
    [submitted, value, text.summary],
  );

  useHotkeys({
    'mod+Enter': {
      allowInInput: true,
      run: () => (submitted ? onDone() : setSubmitted(value.trim().length > 0)),
    },
  });

  return (
    <div>
      <h2 className="mb-1 text-lg text-ink-50">Fasse den Text zusammen</h2>
      <p className="mb-4 text-2xs text-ink-500">
        Drei Sätze auf Deutsch. <span className="kbd">⌘</span>
        <span className="kbd">↵</span> to compare.
      </p>

      <textarea
        value={value}
        onChange={(event) => setValue(event.target.value)}
        disabled={submitted}
        rows={5}
        spellCheck={false}
        aria-label="Your summary in German"
        className="w-full rounded-md border border-ink-600 bg-ink-850 px-4 py-3 text-base leading-relaxed text-ink-50 placeholder:text-ink-500 focus:border-ink-400 focus:outline-none disabled:opacity-60"
        placeholder="In drei Sätzen…"
      />

      {comparison && (
        <div className="mt-4 space-y-3 rounded-lg border border-ink-700 bg-ink-900 p-4">
          <div>
            <p className="text-2xs uppercase tracking-wider text-ink-600">Model summary</p>
            <p className="mt-1 text-sm leading-relaxed text-ink-200">{text.summary}</p>
          </div>

          <div className="flex gap-6 border-t border-ink-800 pt-3">
            <div className="min-w-0 flex-1">
              <p className="text-2xs uppercase tracking-wider text-ink-600">You both mention</p>
              <p className="mt-1 font-mono text-2xs leading-relaxed text-ok">
                {comparison.shared.length > 0 ? comparison.shared.join(', ') : '—'}
              </p>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-2xs uppercase tracking-wider text-ink-600">
                The model also mentions
              </p>
              <p className="mt-1 font-mono text-2xs leading-relaxed text-almost">
                {comparison.missed.length > 0 ? comparison.missed.join(', ') : '—'}
              </p>
            </div>
          </div>

          <p className="border-t border-ink-800 pt-3 text-2xs leading-relaxed text-ink-600">
            You wrote {comparison.learnerSentences} sentence
            {comparison.learnerSentences === 1 ? '' : 's'}; the model has{' '}
            {comparison.modelSentences}. There is no score here on purpose — a summary is not
            markable by string comparison, and a number would be invented rather than measured.
          </p>
        </div>
      )}

      <button
        type="button"
        onClick={() => (submitted ? onDone() : setSubmitted(value.trim().length > 0))}
        className="btn-primary mt-4 w-full justify-center"
      >
        {submitted ? 'Finish' : 'Compare'} <span className="kbd">⌘↵</span>
      </button>
    </div>
  );
}

export function Comprehension() {
  const { textId } = useParams<{ textId: string }>();
  const navigate = useNavigate();
  const [text, setText] = useState<ReaderText | null>(null);
  const [index, setIndex] = useState(0);
  const [scores, setScores] = useState<AnswerScore[]>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const all = [...loadReaderTexts(), ...(await db.importedTexts.toArray())];
      if (!cancelled) setText(all.find((candidate) => candidate.id === textId) ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [textId]);

  useHotkeys({ Escape: () => navigate(`/read/${textId ?? ''}`) });

  if (!text) return null;

  const total = text.questions.length;
  const done = index >= total;
  const question = text.questions[index];

  return (
    <div className="mx-auto max-w-xl">
      <button
        type="button"
        onClick={() => navigate(`/read/${text.id}`)}
        className="mb-5 text-2xs text-ink-500 transition-colors hover:text-ink-300"
      >
        ← {text.title} <span className="kbd">esc</span>
      </button>

      {!done && question && (
        <QuestionCard
          index={index}
          total={total}
          question={question.question}
          accepted={question.answers}
          onNext={(score) => {
            setScores((current) => [...current, score]);
            setIndex((current) => current + 1);
          }}
        />
      )}

      {done && (
        <div className="space-y-6">
          <div className="rounded-lg border border-ink-700 bg-ink-900 px-4 py-3">
            <p className="text-2xs uppercase tracking-wider text-ink-600">Questions</p>
            <p className="mt-1 text-sm text-ink-200">
              {scores.filter((score) => score.verdict === 'correct').length} of {total} answered,{' '}
              {scores.filter((score) => score.verdict === 'partial').length} partly
            </p>
          </div>
          <SummaryStage text={text} onDone={() => navigate('/read')} />
        </div>
      )}
    </div>
  );
}
