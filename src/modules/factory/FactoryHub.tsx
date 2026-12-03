import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadGenderRules, loadMorphology } from '../../content/load';
import { factoryStats, type FactoryStats, type ItemStat } from '../../srs/drillLog';
import { useFactoryDrill } from '../../store/factoryDrill';
import { useHotkeys } from '../../lib/hotkeys';
import { GenderChip } from '../../components/GenderChip';
import { CompoundLab } from './CompoundSplitter';
import type { GenderRule } from '../../types';

type Tab = 'gender' | 'compounds' | 'prefixes';

function Bar({ stat }: { stat: ItemStat | undefined }) {
  if (!stat || stat.attempts === 0) {
    return <div className="h-1 w-14 rounded-full bg-ink-800" />;
  }
  const pct = Math.round(stat.accuracy * 100);
  const tone = pct >= 80 ? 'bg-ok' : pct >= 50 ? 'bg-almost' : 'bg-bad';
  return (
    <div className="h-1 w-14 overflow-hidden rounded-full bg-ink-800">
      <div className={`h-full ${tone}`} style={{ width: `${Math.max(3, pct)}%` }} />
    </div>
  );
}

function Score({ stat }: { stat: ItemStat | undefined }) {
  return (
    <span className="w-16 shrink-0 text-right font-mono text-2xs tabular-nums text-ink-500">
      {stat && stat.attempts > 0 ? `${Math.round(stat.accuracy * 100)}% · ${stat.attempts}` : 'untested'}
    </span>
  );
}

/**
 * The rule mastery grid (SPEC §3.3c). Per-RULE accuracy, deliberately not per
 * word: the drill exists to train the rule, so this is the number that says
 * whether it worked.
 */
function GenderRules({ rules, stats }: { rules: GenderRule[]; stats: FactoryStats | null }) {
  const navigate = useNavigate();
  const byRule = new Map((stats?.byRule ?? []).map((row) => [row.id, row]));
  const groups: { gender: 'm' | 'f' | 'n'; label: string }[] = [
    { gender: 'm', label: 'der' },
    { gender: 'f', label: 'die' },
    { gender: 'n', label: 'das' },
  ];

  return (
    <div className="space-y-5">
      {groups.map((group) => (
        <section key={group.gender}>
          <div className="mb-2 flex items-center gap-2">
            <GenderChip gender={group.gender} />
            <span className="text-2xs uppercase tracking-wider text-ink-500">
              {rules.filter((rule) => rule.gender === group.gender).length} rules
            </span>
          </div>
          <ul className="divide-y divide-ink-800 overflow-hidden rounded-lg border border-ink-700 bg-ink-900">
            {rules
              .filter((rule) => rule.gender === group.gender)
              .sort((a, b) => b.priority - a.priority || a.pattern.localeCompare(b.pattern))
              .map((rule) => {
                const stat = byRule.get(rule.id);
                return (
                  <li key={rule.id}>
                    <button
                      type="button"
                      onClick={() => navigate(`/factory/drill/gender-reflex?rule=${rule.id}`)}
                      className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-ink-850"
                    >
                      <span className="w-24 shrink-0 font-mono text-sm text-ink-100">
                        {rule.pattern}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-2xs text-ink-400">
                        {rule.statement}
                      </span>
                      <span
                        className="w-10 shrink-0 text-right font-mono text-2xs text-ink-600"
                        title="how reliable this rule is"
                      >
                        {rule.reliability}%
                      </span>
                      <Bar stat={stat} />
                      <Score stat={stat} />
                    </button>
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
      <p className="text-2xs leading-relaxed text-ink-600">
        The percentage on the left is how reliable the rule is in German. The bar on the right is
        how reliable <em className="not-italic text-ink-400">you</em> are on it — measured per rule,
        not per word, because the rule is the thing being trained.
      </p>
    </div>
  );
}

export function FactoryHub() {
  const navigate = useNavigate();
  const rules = useMemo(() => loadGenderRules(), []);
  const { compounds, prefixes, prefixVerbs } = useMemo(() => loadMorphology(), []);
  const reset = useFactoryDrill((state) => state.reset);
  const [tab, setTab] = useState<Tab>('gender');
  const [stats, setStats] = useState<FactoryStats | null>(null);

  useEffect(() => {
    let cancelled = false;
    void factoryStats().then((value) => {
      if (!cancelled) setStats(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const go = (path: string): void => {
    reset();
    navigate(path);
  };

  useHotkeys({ Enter: () => go('/factory/drill/gender-reflex') });

  const byRule = new Map((stats?.byRule ?? []).map((row) => [row.id, row]));
  const tabs: { id: Tab; label: string }[] = [
    { id: 'gender', label: 'Gender Reflex' },
    { id: 'compounds', label: 'Compounds' },
    { id: 'prefixes', label: 'Prefixes' },
  ];

  return (
    <div className="mx-auto max-w-2xl">
      <header className="mb-6">
        <h1 className="text-lg font-medium text-ink-50">Word Factory</h1>
        <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink-400">
          Three generative systems. {rules.length} gender rules cover about four nouns in five,{' '}
          {compounds.length} compounds show that the head decides everything, and{' '}
          {prefixVerbs.length} prefix verbs over {prefixes.length} prefixes turn one stem into a
          dozen words.
        </p>
      </header>

      <nav className="mb-5 flex gap-1 rounded-lg border border-ink-700 bg-ink-900 p-1">
        {tabs.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => setTab(entry.id)}
            className={`flex-1 rounded-md px-3 py-1.5 text-sm transition-colors ${
              tab === entry.id ? 'bg-ink-800 text-ink-50' : 'text-ink-400 hover:text-ink-200'
            }`}
          >
            {entry.label}
          </button>
        ))}
      </nav>

      {tab === 'gender' && (
        <div className="space-y-5">
          <button
            type="button"
            onClick={() => go('/factory/drill/gender-reflex')}
            className="btn-primary w-full justify-center"
          >
            Start Gender Reflex — 2 seconds a word <span className="kbd">↵</span>
          </button>
          <GenderRules rules={rules} stats={stats} />
        </div>
      )}

      {tab === 'compounds' && (
        <div className="space-y-5">
          <div className="grid gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => go('/factory/drill/compound-gender')}
              className="btn justify-center"
            >
              Gender in 3s
            </button>
            <button
              type="button"
              onClick={() => go('/factory/drill/compound-build')}
              className="btn justify-center"
            >
              Build it (Fugen-s)
            </button>
            <button
              type="button"
              onClick={() => go('/factory/drill/compound-gloss')}
              className="btn justify-center"
            >
              From the gloss
            </button>
          </div>

          <div className="flex items-center gap-4 rounded-lg border border-ink-700 bg-ink-900 px-4 py-3">
            <div className="flex-1">
              <div className="label">Head rule</div>
              <p className="mt-1 text-sm text-ink-300">
                Compound gender is never learned — it is read off the last element.
              </p>
            </div>
            <Bar stat={byRule.get('compound-head')} />
            <Score stat={byRule.get('compound-head')} />
          </div>
          <div className="flex items-center gap-4 rounded-lg border border-ink-700 bg-ink-900 px-4 py-3">
            <div className="flex-1">
              <div className="label">Fugen linker</div>
              <p className="mt-1 text-sm text-ink-300">
                The glue between the parts. It carries no meaning and has no rule — it belongs to
                the first element.
              </p>
            </div>
            <Bar stat={byRule.get('fugen')} />
            <Score stat={byRule.get('fugen')} />
          </div>

          <section>
            <div className="label mb-2">Splitter</div>
            <CompoundLab />
          </section>
        </div>
      )}

      {tab === 'prefixes' && (
        <div className="space-y-5">
          <div className="grid gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => go('/factory/drill/prefix-meaning')}
              className="btn justify-center"
            >
              Meaning + splits?
            </button>
            <button
              type="button"
              onClick={() => go('/factory/drill/prefix-separate')}
              className="btn justify-center"
            >
              Separation
            </button>
            <button
              type="button"
              onClick={() => go('/factory/drill/prefix-hold')}
              className="btn justify-center"
            >
              Hold the stem
            </button>
          </div>

          <button
            type="button"
            onClick={() => navigate('/factory/prefixes')}
            className="btn-primary w-full justify-center"
          >
            Open the prefix map
          </button>

          <ul className="divide-y divide-ink-800 overflow-hidden rounded-lg border border-ink-700 bg-ink-900">
            {prefixes.map((prefix) => {
              const stat = byRule.get(prefix.id);
              return (
                <li key={prefix.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/factory/drill/prefix-meaning?rule=${prefix.id}`)}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-ink-850"
                  >
                    <span className="w-16 shrink-0 font-mono text-sm text-almost">
                      {prefix.prefix}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-2xs text-ink-400">
                      {prefix.operator}
                    </span>
                    <span
                      className={`w-16 shrink-0 text-right font-mono text-2xs ${
                        prefix.separable === 'yes'
                          ? 'text-ok'
                          : prefix.separable === 'both'
                            ? 'text-almost'
                            : 'text-ink-600'
                      }`}
                    >
                      {prefix.separable === 'both' ? 'both' : prefix.separable === 'yes' ? 'splits' : 'fixed'}
                    </span>
                    <Bar stat={stat} />
                    <Score stat={stat} />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
