/**
 * The Grammar Lab hub (SPEC §3.4).
 *
 * Every entry here leads to a mechanism or a manipulation. There is no
 * "declension tables" tile, and the two reference grids that exist live behind
 * a disclosure inside their own drill — a table you open on purpose is a
 * lookup, a table you are shown first is a teaching method, and only the first
 * one is allowed.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadConnectors, loadNominalisations, loadParticles, loadVerbs } from '../../content/load';
import { factoryStats, type FactoryStats, type ItemStat } from '../../srs/drillLog';
import { useHotkeys } from '../../lib/hotkeys';
import { WechselReference } from './WechselSandbox';

function Bar({ stat }: { stat: ItemStat | undefined }) {
  if (!stat || stat.attempts === 0) return <div className="h-1 w-12 rounded-full bg-ink-800" />;
  const pct = Math.round(stat.accuracy * 100);
  const tone = pct >= 80 ? 'bg-ok' : pct >= 50 ? 'bg-almost' : 'bg-bad';
  return (
    <div className="h-1 w-12 overflow-hidden rounded-full bg-ink-800">
      <div className={`h-full ${tone}`} style={{ width: `${Math.max(3, pct)}%` }} />
    </div>
  );
}

interface Entry {
  to: string;
  title: string;
  mechanism: string;
  ruleIds?: string[];
  count?: string;
}

export function GrammarHub() {
  const navigate = useNavigate();
  const verbs = useMemo(() => loadVerbs(), []);
  const particles = useMemo(() => loadParticles(), []);
  const connectors = useMemo(() => loadConnectors(), []);
  const nominal = useMemo(() => loadNominalisations(), []);
  const [stats, setStats] = useState<FactoryStats | null>(null);
  const [showReference, setShowReference] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void factoryStats().then((value) => {
      if (!cancelled) setStats(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useHotkeys({ Enter: () => navigate('/grammar/wechsel') });

  const byRule = new Map((stats?.byRule ?? []).map((row) => [row.id, row]));
  const bestOf = (ids: string[] | undefined): ItemStat | undefined => {
    if (!ids) return undefined;
    const rows = ids.map((id) => byRule.get(id)).filter(Boolean) as ItemStat[];
    if (rows.length === 0) return undefined;
    const attempts = rows.reduce((sum, row) => sum + row.attempts, 0);
    const correct = rows.reduce((sum, row) => sum + row.correct, 0);
    return { id: ids[0]!, attempts, correct, accuracy: attempts > 0 ? correct / attempts : 0 };
  };

  const entries: Entry[] = [
    {
      to: '/grammar/wechsel',
      title: 'Wohin or wo?',
      mechanism:
        'Drag a thing into a box and the accusative sentence writes itself. Click it where it rests and the dative one does. One difference: the article.',
      ruleIds: ['in', 'auf', 'an', 'unter', 'über', 'vor', 'hinter', 'neben', 'zwischen'],
      count: '9 prepositions · 5 verb pairs',
    },
    {
      to: '/grammar/adjectives',
      title: 'The one-signal rule',
      mechanism:
        'A noun phrase shows gender and case exactly once. Three slots, one glowing signal — pick an ending that duplicates it and you see two.',
      ruleIds: ['der:weak', 'ein:strong', 'none:strong'],
      count: 'infinite generator',
    },
    {
      to: '/grammar/case',
      title: 'The Case Machine',
      mechanism:
        'Case is a question asked by a verb or a preposition. Never a verb without its preposition and case as one unit.',
      ruleIds: ['fixed-acc', 'fixed-dat', 'dative-verb', 'da-wo'],
      count: `${verbs.valency.length} valency pairs · ${verbs.dativeVerbs.length} dative verbs`,
    },
    {
      to: '/grammar/order',
      title: 'Word order builder',
      mechanism:
        'Build the sentence from tiles. An illegal arrangement shakes and names the rule; the Satzklammer is drawn underneath as a real bracket.',
      ruleIds: ['main', 'subordinate'],
      count: 'V2 · verb-final · TeKaMoLo · pronouns',
    },
    {
      to: '/grammar/verbs',
      title: 'Verb systems',
      mechanism:
        'Strong verbs by ablaut class, never alphabetically — then predict a sibling you have never met. Plus haben/sein by meaning, Konjunktiv II and the passive.',
      ruleIds: verbs.classes.map((cls) => cls.id),
      count: `${verbs.totalVerbs} strong verbs · ${verbs.classes.length} classes`,
    },
    {
      to: '/grammar/particles',
      title: 'Modal particles',
      mechanism:
        'The same sentence with and without the particle, and the question is which social situation fits. The content never changes; the speaker does.',
      ruleIds: particles.particles.map((particle) => particle.id),
      count: `${particles.particles.length} particles · ${particles.totalPairs} pairs`,
    },
    {
      to: '/grammar/connectors',
      title: 'Connectors ladder',
      mechanism:
        'Grouped by what they do to the following clause — verb-final, position-0, inversion-triggering, two-part. That effect is the only thing worth knowing about a connector.',
      ruleIds: connectors.groups.map((group) => group.id),
      count: `${connectors.total} connectors`,
    },
    {
      to: '/grammar/nominalisation',
      title: 'Nominalstil ↔ Verbalstil',
      mechanism:
        'Unpack German officialese into clauses, and compress clauses back into it. This is the B2 writing skill.',
      ruleIds: ['to-verbal', 'to-nominal'],
      count: `${nominal.pairs.length} pairs`,
    },
  ];

  return (
    <div className="mx-auto max-w-2xl">
      <header className="mb-6">
        <h1 className="text-lg font-medium text-ink-50">Grammar Lab</h1>
        <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink-400">
          Every screen here is a mechanism or something you manipulate. German grammar is mostly
          machinery, and machinery is easier to operate than it is to memorise — so nothing in this
          section opens with a table.
        </p>
      </header>

      <ul className="divide-y divide-ink-800 overflow-hidden rounded-lg border border-ink-700 bg-ink-900">
        {entries.map((entry) => (
          <li key={entry.to}>
            <button
              type="button"
              onClick={() => navigate(entry.to)}
              className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-ink-850"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-ink-100">{entry.title}</span>
                <span className="mt-1 block text-2xs leading-relaxed text-ink-500">
                  {entry.mechanism}
                </span>
                {entry.count && (
                  <span className="mt-1 block font-mono text-2xs text-ink-700">{entry.count}</span>
                )}
              </span>
              <Bar stat={bestOf(entry.ruleIds)} />
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-6 border-t border-ink-800 pt-4">
        <button
          type="button"
          onClick={() => setShowReference((value) => !value)}
          className="text-2xs text-ink-500 transition-colors hover:text-ink-300"
        >
          {showReference ? '▾' : '▸'} Preposition reference
        </button>
        {showReference && (
          <div className="mt-3">
            <p className="mb-3 text-2xs leading-relaxed text-ink-600">
              The fixed-case lists, for looking up. They are here rather than in a drill because
              there is genuinely nothing to derive: these prepositions never ask wohin or wo, so
              their case is a fact rather than a decision.
            </p>
            <WechselReference />
          </div>
        )}
      </div>
    </div>
  );
}
