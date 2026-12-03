/**
 * The Sentence Transform Gym and the Chunk Builder (SPEC §3.7).
 *
 * Transformations are the exam-shaped drill because they hold the content fixed
 * and vary exactly one structure — you cannot pass by knowing the vocabulary.
 * Chunks are the opposite: whole units retrieved without assembly, because
 * building "Es kommt darauf an, ob" from ankommen + auf + Akkusativ costs a
 * clause of thinking time that a speaking exam does not give you.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { allTransformItems, loadChunks } from '../../content/load';
import { recordDrillAttempt } from '../../srs/drillLog';
import { scoreFreeAnswer } from '../../engine/freeAnswer';
import { strictKey } from '../../engine/normalize';
import { charSpans } from '../../engine/diff';
import { useHotkeys } from '../../lib/hotkeys';
import { useSettings } from '../../store/settings';
import { speak } from '../../audio/tts';
import { AnswerInput, type AnswerInputHandle } from '../../components/AnswerInput';
import type { DiscourseChunk, TransformItem, TransformOperation } from '../../types';

function pick<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length)]!;
}

/** Character diff, so a near-miss is visible rather than just "not quite". */
function Diff({ expected, actual }: { expected: string; actual: string }) {
  const spans = useMemo(() => charSpans(expected, actual), [expected, actual]);
  return (
    <p className="font-mono text-sm leading-relaxed">
      {spans.map((span, index) => {
        if (span.type === 'equal') {
          return (
            <span key={index} className="text-ink-300">
              {span.expected}
            </span>
          );
        }
        if (span.type === 'delete') {
          return (
            <span key={index} className="rounded-sm bg-bad/25 text-bad">
              {span.expected}
            </span>
          );
        }
        if (span.type === 'insert') {
          return (
            <span key={index} className="rounded-sm bg-almost/20 text-almost line-through">
              {span.actual}
            </span>
          );
        }
        return (
          <span key={index}>
            <span className="rounded-sm bg-bad/25 text-bad">{span.expected}</span>
            <span className="rounded-sm bg-almost/15 text-almost line-through">{span.actual}</span>
          </span>
        );
      })}
    </p>
  );
}

export function TransformGym() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const settings = useSettings((state) => state.settings);
  const { operations, items } = useMemo(() => allTransformItems(), []);

  const filter = params.get('op');
  const pool = useMemo(
    () => (filter ? items.filter((item) => item.operation === filter) : items),
    [items, filter],
  );
  const opById = useMemo(
    () => new Map(operations.map((operation) => [operation.id, operation])),
    [operations],
  );

  const [item, setItem] = useState<TransformItem>(() => pick(pool));
  const [answer, setAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const inputRef = useRef<AnswerInputHandle>(null);
  const startedAt = useRef(Date.now());

  const operation: TransformOperation | undefined = opById.get(item.operation);

  const next = useCallback((): void => {
    setItem(pick(pool));
    setAnswer('');
    setRevealed(false);
    startedAt.current = Date.now();
    inputRef.current?.focus();
  }, [pool]);

  useEffect(() => {
    setItem(pick(pool));
    setAnswer('');
    setRevealed(false);
  }, [pool]);

  const exact = strictKey(answer) === strictKey(item.to);
  // Several wordings can be right, so an exact match is not the only pass.
  const graded = revealed ? scoreFreeAnswer([item.to], answer) : null;
  const correct = exact || graded?.verdict === 'correct';

  const submit = (): void => {
    if (revealed) {
      next();
      return;
    }
    if (answer.trim().length === 0) return;
    setRevealed(true);
    const result = scoreFreeAnswer([item.to], answer);
    const ok = strictKey(answer) === strictKey(item.to) || result.verdict === 'correct';
    setScore((s) => ({ right: s.right + (ok ? 1 : 0), total: s.total + 1 }));
    void recordDrillAttempt({
      ts: Date.now(),
      module: 'produce',
      drill: 'transform',
      itemId: `tf:${item.id}`,
      // Per-OPERATION accuracy: the operation is the skill, the sentence is the
      // vehicle. Same reasoning as per-rule accuracy in the Gender Reflex drill.
      ruleId: item.operation,
      skillTags: operation ? [operation.tag] : [],
      correct: ok,
      score: result.recall,
      answer,
      expected: item.to,
      latencyMs: Date.now() - startedAt.current,
    });
  };

  useHotkeys({
    Enter: { allowInInput: true, run: submit },
    Escape: { allowInInput: true, run: () => navigate('/produce') },
  });

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center gap-3 text-2xs text-ink-600">
        <button type="button" onClick={() => navigate('/produce')} className="hover:text-ink-300">
          ← Production <span className="kbd">esc</span>
        </button>
        <span className="ml-auto font-mono">
          {score.right}/{score.total} · {pool.length} items
        </span>
      </div>

      <nav className="mb-5 flex flex-wrap gap-1 rounded-lg border border-ink-700 bg-ink-900 p-1">
        <button
          type="button"
          onClick={() => navigate('/produce/transform')}
          className={`rounded-md px-2 py-1 text-2xs transition-colors ${
            !filter ? 'bg-ink-800 text-ink-50' : 'text-ink-400 hover:text-ink-200'
          }`}
        >
          All
        </button>
        {operations.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => navigate(`/produce/transform?op=${entry.id}`)}
            className={`rounded-md px-2 py-1 text-2xs transition-colors ${
              filter === entry.id ? 'bg-ink-800 text-ink-50' : 'text-ink-400 hover:text-ink-200'
            }`}
          >
            {entry.label}
          </button>
        ))}
      </nav>

      {operation && (
        <div className="mb-4">
          <p className="font-mono text-2xs uppercase tracking-wider text-almost">
            {operation.label}
          </p>
          <p className="mt-0.5 text-2xs text-ink-500">{operation.instruction}</p>
        </div>
      )}

      <p className="mb-5 text-xl leading-relaxed text-ink-50">{item.from}</p>

      <AnswerInput
        ref={inputRef}
        value={answer}
        onChange={setAnswer}
        disabled={revealed}
        autoConvert={settings.umlautAutoConvert}
        autoConvertSS={settings.umlautAutoConvertSS}
        placeholder="Der umgeformte Satz…"
        aria-label="Transformed sentence"
      />

      {revealed && (
        <div className="mt-4 space-y-3">
          <div
            className={`rounded-lg border p-4 ${
              correct ? 'border-ok/50 bg-ok/5' : 'border-almost/50 bg-almost/5'
            }`}
          >
            <p className={`text-sm ${correct ? 'text-ok' : 'text-almost'}`}>
              {exact ? '✓ Exactly' : correct ? '✓ That works' : '≈ Compare'}
            </p>
            <p className="mt-2 text-base text-ink-100">{item.to}</p>
            {!exact && (
              <div className="mt-3 border-t border-ink-800 pt-3">
                <Diff expected={item.to} actual={answer} />
              </div>
            )}
          </div>
          {operation && (
            <div className="rounded-lg border border-ink-700 bg-ink-900 p-4">
              <p className="text-2xs leading-relaxed text-ink-400">{operation.why}</p>
            </div>
          )}
        </div>
      )}

      <button type="button" onClick={submit} className="btn-primary mt-4 w-full justify-center">
        {revealed ? 'Next' : 'Check'} <span className="kbd">↵</span>
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Chunk Builder
// ---------------------------------------------------------------------------

type ChunkMode = 'recall' | 'produce';

export function ChunkBuilder() {
  const navigate = useNavigate();
  const settings = useSettings((state) => state.settings);
  const { chunks, groups } = useMemo(() => loadChunks(), []);
  const groupById = useMemo(() => new Map(groups.map((group) => [group.id, group])), [groups]);

  const [mode, setMode] = useState<ChunkMode>('recall');
  const [chunk, setChunk] = useState<DiscourseChunk>(() => pick(chunks));
  const [answer, setAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const [showAll, setShowAll] = useState(false);
  const inputRef = useRef<AnswerInputHandle>(null);

  const next = useCallback((): void => {
    setChunk(pick(chunks));
    setAnswer('');
    setRevealed(false);
    inputRef.current?.focus();
  }, [chunks]);

  // In recall mode the target is the phrase; in produce mode the whole example
  // sentence, which forces the chunk to be used IN CONTEXT rather than recited.
  const target = mode === 'recall' ? chunk.phrase : chunk.example;
  const head = chunk.phrase.split(/…|\.\.\./)[0]?.trim() ?? chunk.phrase;
  const usesChunk = strictKey(answer).includes(strictKey(head).slice(0, 8));
  const graded = revealed ? scoreFreeAnswer([target], answer) : null;
  const correct = revealed && usesChunk && (graded?.recall ?? 0) >= 0.5;

  const submit = (): void => {
    if (revealed) {
      next();
      return;
    }
    if (answer.trim().length === 0) return;
    setRevealed(true);
    const result = scoreFreeAnswer([target], answer);
    const ok = strictKey(answer).includes(strictKey(head).slice(0, 8)) && result.recall >= 0.5;
    setScore((s) => ({ right: s.right + (ok ? 1 : 0), total: s.total + 1 }));
    void recordDrillAttempt({
      ts: Date.now(),
      module: 'produce',
      drill: 'chunk',
      itemId: `chunk:${chunk.id}`,
      ruleId: chunk.group,
      skillTags: [],
      correct: ok,
      score: result.recall,
      answer,
      expected: target,
    });
  };

  useHotkeys({
    Enter: { allowInInput: true, run: submit },
    Escape: { allowInInput: true, run: () => navigate('/produce') },
    ' ': { run: () => speak(chunk.example, { voiceURI: settings.ttsVoiceURI, rate: settings.ttsRate }) },
  });

  const group = groupById.get(chunk.group);

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center gap-3 text-2xs text-ink-600">
        <button type="button" onClick={() => navigate('/produce')} className="hover:text-ink-300">
          ← Production <span className="kbd">esc</span>
        </button>
        <span className="ml-auto font-mono">
          {score.right}/{score.total} · {chunks.length} chunks
        </span>
      </div>

      <nav className="mb-5 flex gap-1 rounded-lg border border-ink-700 bg-ink-900 p-1">
        {(['recall', 'produce'] as const).map((entry) => (
          <button
            key={entry}
            type="button"
            onClick={() => {
              setMode(entry);
              setAnswer('');
              setRevealed(false);
            }}
            className={`flex-1 rounded-md px-3 py-1.5 text-sm transition-colors ${
              mode === entry ? 'bg-ink-800 text-ink-50' : 'text-ink-400 hover:text-ink-200'
            }`}
          >
            {entry === 'recall' ? 'Recall the phrase' : 'Use it in a sentence'}
          </button>
        ))}
      </nav>

      {group && (
        <p className="mb-3 font-mono text-2xs uppercase tracking-wider text-almost">{group.label}</p>
      )}

      <div className="mb-5">
        <p className="text-2xs uppercase tracking-wider text-ink-600">
          {mode === 'recall' ? 'The German for' : 'Write a sentence using'}
        </p>
        <p className="mt-1 text-xl text-ink-50">
          {mode === 'recall' ? chunk.gloss : chunk.phrase}
        </p>
      </div>

      <AnswerInput
        ref={inputRef}
        value={answer}
        onChange={setAnswer}
        disabled={revealed}
        autoConvert={settings.umlautAutoConvert}
        autoConvertSS={settings.umlautAutoConvertSS}
        placeholder={mode === 'recall' ? 'Die Wendung…' : 'Ein ganzer Satz…'}
        aria-label="Your answer"
      />

      {revealed && (
        <div className="mt-4 space-y-3">
          <div className={`rounded-lg border p-4 ${correct ? 'border-ok/50 bg-ok/5' : 'border-almost/50 bg-almost/5'}`}>
            <p className={`text-sm ${correct ? 'text-ok' : 'text-almost'}`}>
              {correct ? '✓ That works' : usesChunk ? '≈ Right phrase, compare the rest' : '✕ The phrase is missing'}
            </p>
            <p className="mt-2 font-mono text-base text-ink-100">{chunk.phrase}</p>
            <p className="mt-1 text-2xs text-ink-500">{chunk.gloss}</p>
          </div>
          <div className="rounded-lg border border-ink-700 bg-ink-900 p-4">
            <p className="text-2xs uppercase tracking-wider text-ink-600">In context</p>
            <p className="mt-1 text-base text-ink-100">{chunk.example}</p>
            {chunk.note && <p className="mt-2 text-2xs leading-relaxed text-almost">{chunk.note}</p>}
          </div>
        </div>
      )}

      <button type="button" onClick={submit} className="btn-primary mt-4 w-full justify-center">
        {revealed ? 'Next' : 'Check'} <span className="kbd">↵</span>
      </button>

      <div className="mt-8 border-t border-ink-800 pt-4">
        <button
          type="button"
          onClick={() => setShowAll((value) => !value)}
          className="text-2xs text-ink-500 transition-colors hover:text-ink-300"
        >
          {showAll ? '▾' : '▸'} All {chunks.length} chunks
        </button>
        {showAll && (
          <div className="mt-3 space-y-4">
            {groups.map((entry) => (
              <section key={entry.id}>
                <h3 className="text-sm text-ink-100">{entry.label}</h3>
                <p className="mt-0.5 text-2xs text-ink-600">{entry.why}</p>
                <ul className="mt-2 space-y-1">
                  {chunks
                    .filter((row) => row.group === entry.id)
                    .map((row) => (
                      <li key={row.id} className="flex gap-3 text-2xs">
                        <span className="w-56 shrink-0 font-mono text-ink-200">{row.phrase}</span>
                        <span className="min-w-0 flex-1 text-ink-500">{row.gloss}</span>
                      </li>
                    ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
