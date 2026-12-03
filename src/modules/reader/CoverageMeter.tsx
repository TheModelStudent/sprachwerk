import { IDEAL_MAX, IDEAL_MIN, type Coverage, type CoverageVerdict } from '../../engine/coverage';

const VERDICT_LABEL: Record<CoverageVerdict, string> = {
  'too-hard': 'Too hard',
  'just-right': 'Just right',
  'too-easy': 'Too easy',
};

const VERDICT_TONE: Record<CoverageVerdict, string> = {
  'too-hard': 'text-bad',
  'just-right': 'text-ok',
  'too-easy': 'text-ink-500',
};

/**
 * The i+1 band, drawn to scale. The bar runs 80-100% rather than 0-100% because
 * every readable text lives in the top fifth, and a 0-100 bar puts every text in
 * the same pixel.
 */
const FLOOR = 0.8;

function position(ratio: number): number {
  return Math.max(0, Math.min(100, ((ratio - FLOOR) / (1 - FLOOR)) * 100));
}

export function CoverageBar({ coverage, verdict }: { coverage: Coverage; verdict: CoverageVerdict }) {
  const left = position(IDEAL_MIN);
  const right = position(IDEAL_MAX);

  return (
    <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-ink-800">
      {/* the 95-98% band */}
      <div
        className="absolute inset-y-0 bg-ink-700"
        style={{ left: `${left}%`, width: `${right - left}%` }}
      />
      <div
        className={`absolute inset-y-0 left-0 rounded-full ${
          verdict === 'just-right' ? 'bg-ok' : verdict === 'too-hard' ? 'bg-bad' : 'bg-ink-500'
        }`}
        style={{ width: `${position(coverage.ratio)}%` }}
      />
    </div>
  );
}

export function CoverageMeter({
  coverage,
  verdict,
  compact = false,
}: {
  coverage: Coverage;
  verdict: CoverageVerdict;
  compact?: boolean;
}) {
  const pct = (coverage.ratio * 100).toFixed(1);

  return (
    <div className={compact ? 'w-40 shrink-0' : 'w-full'}>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="font-mono text-2xs tabular-nums text-ink-300">{pct}%</span>
        <span className={`text-2xs ${VERDICT_TONE[verdict]}`}>{VERDICT_LABEL[verdict]}</span>
      </div>
      <CoverageBar coverage={coverage} verdict={verdict} />
      {!compact && (
        <p className="mt-1.5 font-mono text-2xs text-ink-600">
          {coverage.unknown} unknown of {coverage.tokens} words
          {coverage.learning > 0 ? ` · ${coverage.learning} still learning` : ''}
        </p>
      )}
    </div>
  );
}
