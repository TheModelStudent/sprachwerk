/**
 * The production hub (SPEC §3.7) and the leech clinic (SPEC §3.8).
 *
 * The leech clinic is on this screen rather than buried in Settings because a
 * suspended card is a decision waiting to be made, and leaving it invisible is
 * how a deck silently rots.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { allTransformItems, loadChunks, loadSpeakingPrompts, loadWritingPrompts } from '../../content/load';
import { acceptReformulation, findReformulation, pendingLeeches, reviveLeech, type Reformulation } from '../../srs/gauntlet';
import { db } from '../../db/schema';
import { useHotkeys } from '../../lib/hotkeys';

export function ProduceHub() {
  const navigate = useNavigate();
  const transforms = useMemo(() => allTransformItems(), []);
  const chunks = useMemo(() => loadChunks(), []);
  const prompts = useMemo(() => loadWritingPrompts(), []);
  const speaking = useMemo(() => loadSpeakingPrompts(), []);
  const [counts, setCounts] = useState({ writings: 0, takes: 0 });

  useEffect(() => {
    let cancelled = false;
    void Promise.all([db.writings.count(), db.speakingTakes.count()]).then(([writings, takes]) => {
      if (!cancelled) setCounts({ writings, takes });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useHotkeys({ Enter: () => navigate('/produce/write') });

  const entries = [
    {
      to: '/produce/write',
      title: 'Free write',
      mechanism:
        'The day’s prompt, then a native-quality model answer with its structures named. You tag your own errors, and those tags feed the same error log as everything else.',
      count: `${prompts.prompts.length} prompts · ${counts.writings} pieces kept`,
    },
    {
      to: '/produce/speak',
      title: 'Speak-a-Minute',
      mechanism:
        'Sixty seconds, no preparation. Score yourself against the four Goethe descriptors and watch the weekly average move.',
      count: `${speaking.prompts.length} prompts · ${counts.takes} takes`,
    },
    {
      to: '/produce/transform',
      title: 'Transform Gym',
      mechanism:
        'One sentence, one operation. Content held fixed so a single structure is the only thing being tested — the exam-shaped drill.',
      count: `${transforms.items.length} items · ${transforms.operations.length} operations`,
    },
    {
      to: '/produce/chunks',
      title: 'Chunk Builder',
      mechanism:
        'B2 discourse phrases as whole units. Retrieving “Es kommt darauf an, ob” costs nothing; building it from scratch costs a clause of thinking time.',
      count: `${chunks.chunks.length} chunks · ${chunks.groups.length} groups`,
    },
  ];

  return (
    <div className="mx-auto max-w-2xl">
      <header className="mb-6">
        <h1 className="text-lg font-medium text-ink-50">Production</h1>
        <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink-400">
          Nothing here is machine-graded, because there is no model in this app to grade it. What
          you get instead is a native-quality answer to compare against and a rubric to score
          yourself with — which is honest, and works.
        </p>
      </header>

      <ul className="divide-y divide-ink-800 overflow-hidden rounded-lg border border-ink-700 bg-ink-900">
        {entries.map((entry) => (
          <li key={entry.to}>
            <button
              type="button"
              onClick={() => navigate(entry.to)}
              className="w-full px-4 py-3.5 text-left transition-colors hover:bg-ink-850"
            >
              <span className="block text-sm text-ink-100">{entry.title}</span>
              <span className="mt-1 block text-2xs leading-relaxed text-ink-500">
                {entry.mechanism}
              </span>
              <span className="mt-1 block font-mono text-2xs text-ink-700">{entry.count}</span>
            </button>
          </li>
        ))}
      </ul>

      <LeechClinic />
    </div>
  );
}

/**
 * SPEC §3.8: "fighting a broken card is wasted time." A leech is retired and a
 * different sentence testing the same skill is offered in its place.
 */
export function LeechClinic() {
  const [offers, setOffers] = useState<Reformulation[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    const leeches = await pendingLeeches();
    const found = await Promise.all(leeches.slice(0, 8).map((leech) => findReformulation(leech)));
    setOffers(found);
  }, []);

  useEffect(() => void load(), [load]);

  if (offers.length === 0) return null;

  const accept = async (offer: Reformulation): Promise<void> => {
    setBusy(true);
    await acceptReformulation(offer.leech.id, offer.replacement?.id ?? null);
    await load();
    setBusy(false);
  };

  const revive = async (offer: Reformulation): Promise<void> => {
    setBusy(true);
    await reviveLeech(offer.leech.id);
    await load();
    setBusy(false);
  };

  return (
    <section className="mt-8">
      <h2 className="text-sm text-ink-100">
        {offers.length} card{offers.length === 1 ? '' : 's'} you keep failing
      </h2>
      <p className="mt-1 mb-3 text-2xs leading-relaxed text-ink-500">
        These hit the lapse threshold and were suspended automatically. Grinding a card that will
        not stick is wasted time — swap it for a different sentence testing the same thing, or put
        it back if you disagree.
      </p>

      <ul className="space-y-3">
        {offers.map((offer) => (
          <li key={offer.leech.id} className="rounded-lg border border-almost/40 bg-almost/5 p-4">
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-2xs text-almost">
                {offer.leech.fsrs.lapses} lapses
              </span>
              {offer.tag && (
                <span className="rounded bg-ink-850 px-1.5 font-mono text-2xs text-ink-400">
                  {offer.tag}
                </span>
              )}
            </div>
            <p className="mt-2 text-sm text-ink-300 line-through decoration-ink-600">
              {offer.leechSentence?.de ?? offer.leech.refId}
            </p>

            {offer.replacement ? (
              <>
                <p className="mt-3 text-2xs uppercase tracking-wider text-ink-600">Instead, try</p>
                <p className="mt-1 text-base text-ink-100">{offer.replacementSentence?.de}</p>
                <p className="mt-0.5 text-2xs text-ink-500">{offer.replacementSentence?.en}</p>
              </>
            ) : (
              <p className="mt-3 text-2xs text-ink-500">
                Nothing else in the deck tests {offer.tag ?? 'this skill'} yet, so there is no
                replacement to offer. Retiring it still stops it coming back.
              </p>
            )}

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void accept(offer)}
                className="btn-primary text-2xs disabled:opacity-40"
              >
                {offer.replacement ? 'Swap it' : 'Retire it'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void revive(offer)}
                className="btn text-2xs disabled:opacity-40"
              >
                Put it back
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
