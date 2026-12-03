/**
 * The audio hub (SPEC §3.6).
 *
 * Dictation is given the top slot deliberately: it is the only drill in the app
 * that exercises listening, spelling, gender, case and word order in one pass,
 * and the brief asks for it to be treated as first-class rather than as a
 * novelty tucked behind the others.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadMinimalPairs } from '../../content/load';
import { factoryStats, type FactoryStats, type ItemStat } from '../../srs/drillLog';
import { db } from '../../db/schema';
import { useHotkeys } from '../../lib/hotkeys';
import { VoiceWarning } from '../../components/VoiceWarning';

function Bar({ stat }: { stat: ItemStat | undefined }) {
  if (!stat || stat.attempts === 0) return <div className="h-1 w-14 rounded-full bg-ink-800" />;
  const pct = Math.round(stat.accuracy * 100);
  const tone = pct >= 80 ? 'bg-ok' : pct >= 50 ? 'bg-almost' : 'bg-bad';
  return (
    <div className="h-1 w-14 overflow-hidden rounded-full bg-ink-800">
      <div className={`h-full ${tone}`} style={{ width: `${Math.max(3, pct)}%` }} />
    </div>
  );
}

export function AudioHub() {
  const navigate = useNavigate();
  const { contrasts, pairs, countsByContrast } = useMemo(() => loadMinimalPairs(), []);
  const [stats, setStats] = useState<FactoryStats | null>(null);
  const [takeCount, setTakeCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void factoryStats().then((value) => {
      if (!cancelled) setStats(value);
    });
    void db.recordings.count().then((value) => {
      if (!cancelled) setTakeCount(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useHotkeys({ Enter: () => navigate('/audio/dictation') });

  const byRule = new Map((stats?.byRule ?? []).map((row) => [row.id, row]));

  return (
    <div className="mx-auto max-w-2xl">
      <header className="mb-6">
        <h1 className="text-lg font-medium text-ink-50">Ear and mouth</h1>
        <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink-400">
          Everything here runs on your operating system's own voice — no network, no keys. Dictation
          is the densest drill in the app: one sentence tests listening, spelling, gender, case and
          word order at once.
        </p>
      </header>

      <VoiceWarning />

      <button
        type="button"
        onClick={() => navigate('/audio/dictation')}
        className="btn-primary mb-3 w-full justify-center"
      >
        Start Diktat <span className="kbd">↵</span>
      </button>

      <div className="mb-6 grid gap-2 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => navigate('/audio/pairs')}
          className="btn justify-center text-2xs"
        >
          Minimal pairs
        </button>
        <button
          type="button"
          onClick={() => navigate('/audio/shadow')}
          className="btn justify-center text-2xs"
        >
          Shadowing{takeCount > 0 ? ` (${takeCount})` : ''}
        </button>
        <button
          type="button"
          onClick={() => navigate('/audio/pronounce')}
          className="btn justify-center text-2xs"
        >
          Read aloud
        </button>
      </div>

      <section>
        <div className="mb-2 flex items-baseline gap-2">
          <h2 className="text-sm text-ink-100">Sound contrasts</h2>
          <span className="text-2xs text-ink-600">
            {pairs.length} pairs · accuracy measured per contrast, not per word
          </span>
        </div>
        <ul className="divide-y divide-ink-800 overflow-hidden rounded-lg border border-ink-700 bg-ink-900">
          {contrasts.map((contrast) => {
            const stat = byRule.get(contrast.id);
            return (
              <li key={contrast.id}>
                <button
                  type="button"
                  onClick={() => navigate(`/audio/pairs?contrast=${contrast.id}`)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-ink-850"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-ink-100">{contrast.label}</span>
                    <span className="mt-0.5 block truncate text-2xs text-ink-500">
                      {contrast.statement}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-2xs text-ink-600">
                    {countsByContrast[contrast.id] ?? 0}
                  </span>
                  <Bar stat={stat} />
                  <span className="w-16 shrink-0 text-right font-mono text-2xs text-ink-500">
                    {stat && stat.attempts > 0
                      ? `${Math.round(stat.accuracy * 100)}% · ${stat.attempts}`
                      : 'untested'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-2xs leading-relaxed text-ink-600">
          Some pairs are genuinely identical in speech — Rad and Rat, seid and seit. Those are
          marked when they come up, because a learner trying to hear a difference that is not there
          is being taught something false.
        </p>
      </section>
    </div>
  );
}
