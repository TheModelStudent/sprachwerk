import type { GradeResult } from '../engine/grader';
import { unambiguousGender } from '../engine/determiners';
import { GenderChip } from './GenderChip';

const VERDICT = {
  correct: { glyph: '✓', word: 'Correct', className: 'text-ok', border: 'border-ok/30 bg-ok/5' },
  'near-miss': { glyph: '≈', word: 'Almost', className: 'text-almost', border: 'border-almost/30 bg-almost/5' },
  incorrect: { glyph: '✕', word: 'Not yet', className: 'text-bad', border: 'border-bad/30 bg-bad/5' },
} as const;

/**
 * Character-level highlight of what the learner actually typed versus the
 * answer. Deletions and insertions are both shown — seeing the exact character
 * you dropped is worth more than being told the word was wrong.
 */
function CharDiff({ result }: { result: GradeResult }) {
  return (
    <div className="space-y-1 font-mono text-sm">
      <div className="flex gap-2">
        <span className="w-14 shrink-0 text-2xs uppercase tracking-wider text-ink-500">you</span>
        <span className="break-words">
          {result.charDiff.map((span, index) => {
            if (span.type === 'equal') return <span key={index}>{span.actual}</span>;
            if (span.type === 'delete') return null;
            return (
              <span key={index} className="rounded-sm bg-bad/20 text-bad underline decoration-bad/60">
                {span.actual}
              </span>
            );
          })}
        </span>
      </div>
      <div className="flex gap-2">
        <span className="w-14 shrink-0 text-2xs uppercase tracking-wider text-ink-500">answer</span>
        <span className="break-words">
          {result.charDiff.map((span, index) => {
            if (span.type === 'equal') return <span key={index}>{span.expected}</span>;
            if (span.type === 'insert') return null;
            return (
              <span key={index} className="rounded-sm bg-ok/20 text-ok">
                {span.expected}
              </span>
            );
          })}
        </span>
      </div>
    </div>
  );
}

export function DiffView({ result }: { result: GradeResult }) {
  const verdict = VERDICT[result.verdict];
  const gender = unambiguousGender(result.expected);

  return (
    <div className={`rounded-lg border px-4 py-3 ${verdict.border}`}>
      <div className="flex items-baseline gap-2">
        <span className={`font-mono text-sm ${verdict.className}`} aria-hidden="true">
          {verdict.glyph}
        </span>
        <span className={`text-sm font-medium ${verdict.className}`}>{verdict.word}</span>
        {result.diffKind && (
          <span className="rounded border border-ink-700 px-1.5 py-0.5 font-mono text-2xs text-ink-400">
            {result.diffKind}
          </span>
        )}
        {gender && <GenderChip gender={gender} />}
      </div>

      <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-200">{result.message}</p>
      {result.note && <p className="mt-1 text-sm text-ink-400">{result.note}</p>}

      {result.verdict !== 'correct' && (
        <div className="mt-3 border-t border-ink-700/60 pt-3">
          <CharDiff result={result} />
        </div>
      )}
    </div>
  );
}
