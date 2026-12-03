/**
 * The weekly report (SPEC §3.9).
 *
 * Every figure is measured. Where one rests on an assumption — the CEFR estimate
 * does — the caveat is on the card, not in a footnote, because a flattering
 * estimate is worse than none: you will plan around it.
 *
 * Exactly one recommendation. A list of five things to work on is a list of five
 * things not done.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { buildWeeklyReport, MASTERY_ACCURACY, type HeatCell, type WeeklyReport } from '../../srs/report';
import { useHotkeys } from '../../lib/hotkeys';

/** Green→red, with grey for untested. Never colour an unknown as good. */
function heatColour(cell: HeatCell): string {
  if (cell.accuracy === null) return 'bg-ink-850';
  if (cell.accuracy >= 0.9) return 'bg-ok';
  if (cell.accuracy >= MASTERY_ACCURACY) return 'bg-ok/60';
  if (cell.accuracy >= 0.6) return 'bg-almost/70';
  if (cell.accuracy >= 0.4) return 'bg-almost';
  return 'bg-bad';
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <div className="label">{label}</div>
      <div className="mt-1 font-mono text-2xl tabular-nums text-ink-50">{value}</div>
      {hint && <div className="mt-0.5 text-2xs text-ink-600">{hint}</div>}
    </div>
  );
}

export function WeeklyReportPage() {
  const navigate = useNavigate();
  const [report, setReport] = useState<WeeklyReport | null>(null);

  useEffect(() => {
    let cancelled = false;
    void buildWeeklyReport().then((value) => {
      if (!cancelled) setReport(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useHotkeys({ Escape: () => navigate('/') });

  if (!report) {
    return <p className="py-24 text-center text-2xs text-ink-600">measuring…</p>;
  }

  const { cefr, recommendation, retention } = report;
  const tested = report.heat.filter((cell) => cell.accuracy !== null);

  return (
    <div className="mx-auto max-w-2xl">
      <header className="mb-6">
        <h1 className="text-lg font-medium text-ink-50">This week</h1>
        <p className="mt-1 font-mono text-2xs text-ink-600">
          {new Date(report.from).toLocaleDateString()} — {new Date(report.to).toLocaleDateString()}
        </p>
      </header>

      {report.thin && (
        <p className="mb-5 rounded-lg border border-almost/40 bg-almost/10 p-4 text-2xs leading-relaxed text-almost">
          Only {report.reviewsThisWeek} reviews this week. Everything below is measured rather than
          assumed, which means a thin week produces a thin report — read the numbers as provisional.
        </p>
      )}

      <section className="panel grid grid-cols-2 gap-5 p-5 sm:grid-cols-4">
        <Stat
          label="Retention"
          value={retention ? `${Math.round(retention.rate * 100)}%` : '—'}
          hint={retention ? `${retention.reviews} reviews · 30d` : 'needs mature cards'}
        />
        <Stat label="Reviews" value={String(report.reviewsThisWeek)} hint={`~${report.minutesThisWeek} min`} />
        <Stat
          label="New words"
          value={String(report.newLexemes)}
          hint={`${report.totalKnownLexemes} known`}
        />
        <Stat
          label="Produced"
          value={String(report.writtenWords)}
          hint={`words · ${report.speakingTakes} takes`}
        />
      </section>

      {/* --- the one recommendation ------------------------------------- */}
      <section className="mt-4 rounded-lg border border-ink-500 bg-ink-850 p-5">
        <div className="label">Do this next</div>
        <h2 className="mt-1.5 text-base text-ink-50">{recommendation.headline}</h2>
        <p className="mt-2 text-2xs leading-relaxed text-ink-300">{recommendation.detail}</p>
        <button
          type="button"
          onClick={() => navigate(recommendation.route)}
          className="btn-primary mt-4 text-2xs"
        >
          {recommendation.cta}
        </button>
        <p className="mt-3 text-2xs text-ink-600">
          One recommendation, not five. A list of five things to work on is a list of five things
          not done.
        </p>
      </section>

      {/* --- CEFR estimate ------------------------------------------------ */}
      <section className="panel mt-4 p-5">
        <div className="flex items-baseline justify-between">
          <span className="label">CEFR estimate</span>
          <span className="font-mono text-2xs text-ink-600">
            {Math.round(cefr.skillMastery * 100)}% of tested skills above{' '}
            {Math.round(MASTERY_ACCURACY * 100)}%
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-3">
          <span className="font-mono text-4xl text-ink-50">{cefr.level}</span>
          <span className="font-mono text-sm text-ink-500">
            {cefr.progress < 0.34 ? 'early' : cefr.progress < 0.67 ? 'mid' : 'late'}
          </span>
          <span className="ml-auto font-mono text-2xs text-ink-600">
            {cefr.knownLexemes} lexemes
          </span>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ink-800">
          <div className="h-full bg-ink-400" style={{ width: `${cefr.progress * 100}%` }} />
        </div>
        <p className="mt-3 text-2xs leading-relaxed text-ink-600">{cefr.caveat}</p>
      </section>

      {/* --- heatmap ------------------------------------------------------ */}
      <section className="panel mt-4 p-5">
        <div className="flex items-baseline justify-between">
          <span className="label">Skill heatmap · 7 days</span>
          <span className="font-mono text-2xs text-ink-600">
            {tested.length}/{report.heat.length} tested
          </span>
        </div>

        <ul className="mt-3 space-y-1">
          {report.heat.map((cell) => (
            <li key={cell.skillTag} className="flex items-center gap-3">
              <span
                className={`h-3 w-3 shrink-0 rounded-sm ${heatColour(cell)}`}
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate font-mono text-2xs text-ink-400">
                {cell.skillTag}
              </span>
              <span className="shrink-0 font-mono text-2xs tabular-nums text-ink-600">
                {cell.accuracy === null
                  ? 'untested'
                  : `${Math.round(cell.accuracy * 100)}% · ${cell.attempts}`}
              </span>
            </li>
          ))}
        </ul>

        <p className="mt-3 text-2xs leading-relaxed text-ink-600">
          Grey means untested, not good. Below four attempts a percentage is noise, so the cell
          stays grey rather than being coloured on one lucky answer.
        </p>
      </section>

      <button
        type="button"
        onClick={() => navigate('/report/exam')}
        className="btn mt-4 w-full justify-center text-2xs"
      >
        Take a mock exam
      </button>
    </div>
  );
}
