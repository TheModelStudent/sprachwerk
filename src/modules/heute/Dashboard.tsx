import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db } from '../../db/schema';
import { countQueue, type QueueCounts } from '../../srs/queue';
import {
  countIntroducedToday,
  measuredRetention,
  skillStats,
  type SkillStat,
} from '../../srs/errorLog';
import { useSettings } from '../../store/settings';
import { useSession } from '../../store/session';
import { useHotkeys } from '../../lib/hotkeys';
import { PlanCard } from '../produce/PlanRunner';
import { exportReminder } from '../../srs/report';
import { exportProgress, suggestedFilename } from '../../db/transfer';
import { saveJson } from '../../lib/download';
import { sinceLabel, useBackup } from '../../lib/useBackup';

interface Snapshot {
  counts: QueueCounts;
  total: number;
  introducedToday: number;
  weak: SkillStat[];
  retention: { reviews: number; retained: number; rate: number } | null;
}

/** One banner shape, because two stacked warnings get read as wallpaper. */
function Warning({
  tone,
  text,
  action,
  onDismiss,
}: {
  tone: 'almost' | 'bad';
  text: string;
  action?: { label: string; run: () => void };
  onDismiss?: () => void;
}) {
  const colour = tone === 'bad' ? 'border-bad/40 bg-bad/10 text-bad' : 'border-almost/40 bg-almost/10 text-almost';
  return (
    <div className={`mb-5 flex flex-wrap items-center gap-3 rounded-lg border p-4 ${colour}`}>
      <p className="min-w-0 flex-1 text-2xs leading-relaxed">{text}</p>
      {action && (
        <button type="button" onClick={action.run} className="btn shrink-0 text-2xs">
          {action.label}
        </button>
      )}
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="shrink-0 text-2xs text-ink-600 hover:text-ink-300"
        >
          Later
        </button>
      )}
    </div>
  );
}

/**
 * The one banner about losing everything.
 *
 * Order matters. A backup that has stopped is worse than never having set one
 * up, because the learner believes they are covered; it is shown in red and
 * cannot be dismissed into silence by having once pressed Export. A backup that
 * is working is the one case where nothing is shown at all: a copy does exist
 * somewhere else, which is exactly what the old nudge was asking for.
 */
function DataSafetyBanner() {
  const navigate = useNavigate();
  const settings = useSettings((state) => state.settings);
  const [dismissed, setDismissed] = useState(false);
  const backup = useBackup();
  const reminder = exportReminder(settings.lastExportAt);

  const toSettings = { label: 'Fix in Settings', run: () => navigate('/settings') };

  if (backup.conflict) {
    return (
      <Warning
        tone="bad"
        text={`Backups are paused. The folder holds ${backup.conflict.file.reviews} reviews and this machine has ${backup.conflict.local.reviews}, so writing would overwrite the better copy.`}
        action={toSettings}
      />
    );
  }

  if (backup.readiness === 'needs-permission') {
    return (
      <Warning
        tone="bad"
        text="Backups are paused — the browser forgot its permission for your backup folder when it restarted. One click restores it."
        action={toSettings}
      />
    );
  }

  if (backup.journal.lastError) {
    return (
      <Warning
        tone="bad"
        text={`The last backup failed: ${backup.journal.lastError}`}
        action={toSettings}
      />
    );
  }

  // Working, and recent enough that nothing needs saying.
  if (backup.readiness === 'ready' && backup.journal.lastOkAt !== null) {
    const stale = Date.now() - backup.journal.lastOkAt > 7 * 86_400_000;
    if (!stale) return null;
    return (
      <Warning
        tone="almost"
        text={`Your backup folder was last written ${sinceLabel(backup.journal.lastOkAt)}. Nothing has been copied out of this machine since.`}
        action={toSettings}
      />
    );
  }

  if (!reminder.due || dismissed) return null;

  const download = async (): Promise<void> => {
    saveJson(await exportProgress(), suggestedFilename());
    setDismissed(true);
  };

  return (
    <Warning
      tone="almost"
      text={
        reminder.daysSince === null
          ? 'You have never exported your progress. It lives only on this device — nothing anywhere else has a copy.'
          : `Last export was ${reminder.daysSince} days ago. Everything lives only on this device.`
      }
      action={
        backup.available
          ? { label: 'Set up a backup folder', run: () => navigate('/settings') }
          : { label: 'Export now', run: () => void download() }
      }
      onDismiss={() => setDismissed(true)}
    />
  );
}

/** Roughly 8 seconds a card, which is what a one-second-answer drill costs in practice. */
function estimateMinutes(cards: number): number {
  return Math.max(1, Math.round((cards * 8) / 60));
}

export function Dashboard() {
  const navigate = useNavigate();
  const settings = useSettings((state) => state.settings);
  const reset = useSession((state) => state.reset);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const cards = await db.cards.toArray();
      const [weak, retention, introducedToday] = await Promise.all([
        skillStats(14),
        measuredRetention(30),
        countIntroducedToday(),
      ]);
      if (cancelled) return;
      setSnapshot({
        counts: countQueue(cards, new Date()),
        total: cards.length,
        introducedToday,
        weak: weak.filter((stat) => stat.errors > 0).slice(0, 3),
        retention,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const startSession = (): void => {
    reset();
    navigate('/review');
  };

  const startGauntletSession = (): void => {
    reset();
    navigate('/review?gauntlet=1');
  };

  useHotkeys({ Enter: startSession });

  const counts = snapshot?.counts;
  // Mirrors buildQueue exactly, so the Start button never promises cards the
  // session will not hand out.
  const newToday = snapshot
    ? Math.min(
        snapshot.counts.newAvailable,
        Math.max(0, settings.dailyNewLimit - snapshot.introducedToday),
      )
    : 0;
  const planned = counts ? counts.due + newToday : 0;

  return (
    <div className="mx-auto max-w-2xl">
      <DataSafetyBanner />

      <header className="mb-8">
        <h1 className="text-lg font-medium text-ink-50">Heute</h1>
        <p className="mt-1 text-sm text-ink-400">
          {new Date().toLocaleDateString(undefined, {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
          })}
        </p>
      </header>

      <section className="panel p-5">
        <div className="flex items-end gap-8">
          <div>
            <div className="label">Due</div>
            <div className="mt-1 font-mono text-4xl tabular-nums text-ink-50">
              {counts?.due ?? '—'}
            </div>
          </div>
          <div>
            <div className="label">New</div>
            <div className="mt-1 font-mono text-4xl tabular-nums text-ink-300">
              {counts ? newToday : '—'}
            </div>
          </div>
          <div className="ml-auto text-right">
            <div className="label">Estimate</div>
            <div className="mt-1 font-mono text-sm text-ink-400">
              ~{estimateMinutes(planned)} min
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={startSession}
          disabled={planned === 0}
          className="btn-primary mt-5 w-full justify-center"
        >
          {planned === 0 ? 'Nothing due' : `Start — ${planned} cards`}
          <span className="kbd">↵</span>
        </button>

        {/* SPEC §3.8: fifteen cards drawn only from the top-3 failing tags. It
            lives beside the ordinary Start button because on a day when nothing
            is due it is the more useful of the two. */}
        {(snapshot?.weak.length ?? 0) > 0 && (
          <button
            type="button"
            onClick={startGauntletSession}
            className="btn mt-2 w-full justify-center text-2xs"
          >
            Weak Spot Gauntlet — 15 cards from your worst 3
          </button>
        )}
      </section>

      <div className="mt-4">
        <PlanCard />
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <section className="panel p-4">
          <div className="label">Weak spots · 14 days</div>
          {!snapshot && <p className="mt-2 text-sm text-ink-500">…</p>}
          {snapshot && snapshot.weak.length === 0 && (
            <p className="mt-2 text-sm text-ink-500">
              No errors logged yet. The log fills as you review.
            </p>
          )}
          <ul className="mt-2 space-y-1.5">
            {snapshot?.weak.map((stat) => (
              <li key={stat.skillTag} className="flex items-center justify-between gap-3">
                <span className="truncate font-mono text-2xs text-ink-300">{stat.skillTag}</span>
                <span className="shrink-0 font-mono text-2xs tabular-nums text-ink-500">
                  {stat.errors}/{stat.attempts}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel p-4">
          <div className="label">Measured retention · 30 days</div>
          {snapshot?.retention ? (
            <>
              <div className="mt-1 font-mono text-2xl tabular-nums text-ink-100">
                {Math.round(snapshot.retention.rate * 100)}%
              </div>
              <p className="mt-1 text-2xs text-ink-500">
                {snapshot.retention.retained}/{snapshot.retention.reviews} recalled · target{' '}
                {Math.round(settings.retention * 100)}%
              </p>
            </>
          ) : (
            <p className="mt-2 text-sm text-ink-500">
              Nothing to measure yet — needs cards that have left the learning steps.
            </p>
          )}
        </section>
      </div>

      <p className="mt-6 font-mono text-2xs text-ink-600">
        {snapshot ? `${snapshot.total} cards in the deck` : ''}
        {snapshot && snapshot.counts.suspended > 0
          ? ` · ${snapshot.counts.suspended} suspended`
          : ''}
      </p>
    </div>
  );
}
