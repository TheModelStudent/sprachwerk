import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadCognates } from '../../content/load';
import {
  cognateEstimate,
  MASTERY_MIN_ATTEMPTS,
  ruleMastery,
  type CognateEstimate,
  type RuleMastery,
} from '../../srs/drillLog';
import { useCognateDrill } from '../../store/cognateDrill';
import { useHotkeys } from '../../lib/hotkeys';
import { ShiftWord } from './ShiftWord';

function MasteryBar({ mastery }: { mastery: RuleMastery }) {
  const pct = Math.round(mastery.meanScore * 100);
  const tone = mastery.mastered
    ? 'bg-ok'
    : mastery.attempts === 0
      ? 'bg-ink-700'
      : 'bg-almost';
  return (
    <div className="h-1 w-16 overflow-hidden rounded-full bg-ink-800">
      <div className={`h-full ${tone}`} style={{ width: `${Math.max(2, pct)}%` }} />
    </div>
  );
}

/**
 * The Cognate Estimator (SPEC §3.2).
 *
 * The number shown is a count of real entries, not a projection: B1/B2 words
 * whose rule the learner has mastered and which they have never been shown.
 * The limitation is printed on the card rather than hidden, because an
 * impressive fake number here would be worse than no number.
 */
function Estimator({ estimate }: { estimate: CognateEstimate }) {
  const noData = estimate.attempts < MASTERY_MIN_ATTEMPTS;

  return (
    <section className="panel p-5">
      <div className="label">Cognate estimator</div>

      {noData ? (
        <p className="mt-3 text-sm leading-relaxed text-ink-400">
          Nothing measured yet. Answer at least {MASTERY_MIN_ATTEMPTS} items on a rule and this will
          count how many words that rule unlocks for you.
        </p>
      ) : (
        <>
          <div className="mt-3 flex items-end gap-3">
            <span className="font-mono text-5xl tabular-nums text-ink-50">
              {estimate.decodableUpper}
            </span>
            <span className="pb-1.5 text-sm leading-tight text-ink-300">
              B1/B2 words you can
              <br />
              decode without study
            </span>
          </div>

          <p className="mt-3 text-sm leading-relaxed text-ink-400">
            Words in this deck at B1/B2 whose rule you have mastered and which you have{' '}
            <em className="not-italic text-ink-200">never been drilled on</em>. Plus{' '}
            {estimate.decodableTotal - estimate.decodableUpper} more at A1/A2.
          </p>

          <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-ink-800 pt-4 font-mono text-2xs">
            <div>
              <dt className="text-ink-500">Rules mastered</dt>
              <dd className="mt-1 text-base tabular-nums text-ink-100">
                {estimate.masteredRules}/{estimate.totalRules}
              </dd>
            </div>
            <div>
              <dt className="text-ink-500">B1/B2 in deck</dt>
              <dd className="mt-1 text-base tabular-nums text-ink-100">{estimate.corpusUpper}</dd>
            </div>
            <div>
              <dt className="text-ink-500">Answers logged</dt>
              <dd className="mt-1 text-base tabular-nums text-ink-100">{estimate.attempts}</dd>
            </div>
          </dl>
        </>
      )}

      <p className="mt-4 border-t border-ink-800 pt-3 text-2xs leading-relaxed text-ink-600">
        Counted from the {estimate.corpusTotal} pairs in this deck, not from German as a whole — a
        figure for the whole language needs content/lexicon.json, which does not exist yet. Every
        number here is a count of real entries, never an extrapolation.
      </p>
    </section>
  );
}

export function CognateHub() {
  const navigate = useNavigate();
  const { rules, pairs, falseFriends } = useMemo(() => loadCognates(), []);
  const reset = useCognateDrill((state) => state.reset);
  const [mastery, setMastery] = useState<RuleMastery[] | null>(null);
  const [estimate, setEstimate] = useState<CognateEstimate | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [rows, computed] = await Promise.all([ruleMastery(), cognateEstimate(pairs)]);
      if (cancelled) return;
      setMastery(rows);
      setEstimate(computed);
    })();
    return () => {
      cancelled = true;
    };
  }, [pairs]);

  const go = (path: string): void => {
    reset();
    navigate(path);
  };

  useHotkeys({ Enter: () => go('/cognates/drill/guess-de') });

  const masteryById = new Map((mastery ?? []).map((row) => [row.rule, row]));
  const shiftRules = rules.filter((rule) => rule.kind === 'shift');
  const suffixRules = rules.filter((rule) => rule.kind === 'suffix');

  const ruleRow = (ruleId: string): JSX.Element | null => {
    const rule = rules.find((candidate) => candidate.id === ruleId);
    if (!rule) return null;
    const row = masteryById.get(rule.id);
    const sample = pairs.find((pair) => pair.rule === rule.id);
    return (
      <li key={rule.id}>
        <button
          type="button"
          onClick={() => navigate(`/cognates/rule/${rule.id}`)}
          className="flex w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-ink-850"
        >
          <span className="w-28 shrink-0 font-mono text-sm">
            <span className="text-ink-300">{rule.english}</span>
            <span className="mx-1.5 text-ink-600">→</span>
            <span className="text-almost">{rule.german}</span>
          </span>
          {sample && (
            <span className="hidden min-w-0 flex-1 truncate font-mono text-2xs sm:block">
              <ShiftWord word={sample.english} marks={sample.englishMarks} tone="en" />
              <span className="mx-1 text-ink-700">→</span>
              <ShiftWord word={sample.german} marks={sample.germanMarks} />
            </span>
          )}
          <span className="ml-auto flex shrink-0 items-center gap-3">
            {row && <MasteryBar mastery={row} />}
            <span className="w-14 text-right font-mono text-2xs tabular-nums text-ink-500">
              {row && row.attempts > 0
                ? row.mastered
                  ? 'mastered'
                  : `${Math.round(row.accuracy * 100)}%`
                : 'untested'}
            </span>
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="mx-auto max-w-2xl">
      <header className="mb-8">
        <h1 className="text-lg font-medium text-ink-50">Cognate Bridge</h1>
        <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink-400">
          English and German split about 1,500 years ago along regular sound shifts. Learn the
          shifts and you can derive words you have never studied — {pairs.length} of them are in
          here, plus {falseFriends.length} traps where the resemblance lies.
        </p>
      </header>

      <div className="grid gap-2 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => go('/cognates/drill/guess-de')}
          className="btn-primary justify-center"
        >
          Guess the German <span className="kbd">↵</span>
        </button>
        <button type="button" onClick={() => go('/cognates/drill/guess-en')} className="btn justify-center">
          Reverse
        </button>
        <button
          type="button"
          onClick={() => go('/cognates/drill/false-friend')}
          className="btn justify-center"
        >
          False friends
        </button>
      </div>

      <section className="mt-6">
        <div className="label mb-2">Sound shifts</div>
        <ul className="divide-y divide-ink-800 overflow-hidden rounded-lg border border-ink-700 bg-ink-900">
          {shiftRules.map((rule) => ruleRow(rule.id))}
        </ul>
      </section>

      <section className="mt-4">
        <div className="label mb-2">Suffix maps</div>
        <ul className="divide-y divide-ink-800 overflow-hidden rounded-lg border border-ink-700 bg-ink-900">
          {suffixRules.map((rule) => ruleRow(rule.id))}
        </ul>
      </section>

      <div className="mt-6">
        {estimate ? (
          <Estimator estimate={estimate} />
        ) : (
          <div className="panel p-5 text-sm text-ink-600">…</div>
        )}
      </div>
    </div>
  );
}
