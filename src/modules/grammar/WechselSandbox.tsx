/**
 * The Wechselpräposition sandbox (SPEC §3.4a).
 *
 * Drag a thing into a container and the accusative sentence writes itself.
 * Click a thing that is already resting somewhere and the dative sentence
 * writes itself. The two sentences differ in ONE word — the article — and the
 * UI puts them side by side so that difference is the only thing to look at.
 *
 * Then it reverses: a sentence appears and the learner has to place the object
 * to match it. Watching is not understanding; the reverse mode is the check.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadWechsel } from '../../content/load';
import {
  buildChallenge,
  relationFor,
  renderMotion,
  renderRest,
  type PlacementChallenge,
  type Rect,
  type RenderedSentence,
} from '../../engine/wechsel';
import { recordDrillAttempt } from '../../srs/drillLog';
import { useHotkeys } from '../../lib/hotkeys';
import { GenderChip } from '../../components/GenderChip';
import type { SandboxContainer, SandboxObject } from '../../types';

const ROOM = { width: 660, height: 400 };

/** Where each container sits in the room. Hand-placed so the geometry reads. */
const LAYOUT: Record<string, { x: number; y: number; width: number; height: number }> = {
  wand: { x: 0, y: 0, width: 660, height: 46 },
  regal: { x: 30, y: 70, width: 150, height: 96 },
  schrank: { x: 500, y: 62, width: 130, height: 140 },
  fenster: { x: 250, y: 62, width: 150, height: 84 },
  tisch: { x: 210, y: 240, width: 210, height: 62 },
  stuhl: { x: 90, y: 262, width: 76, height: 76 },
  schachtel: { x: 470, y: 262, width: 96, height: 62 },
  tasche: { x: 590, y: 274, width: 56, height: 62 },
};

interface Placement {
  containerId: string;
  prepositionId: string;
}

interface Positioned {
  object: SandboxObject;
  x: number;
  y: number;
  placement: Placement | null;
}

const OBJECT_SIZE = 44;

function ContainerBox({
  container,
  rect,
  highlighted,
}: {
  container: SandboxContainer;
  rect: Rect;
  highlighted: boolean;
}) {
  return (
    <div
      className={`absolute rounded-md border-2 transition-colors ${
        highlighted ? 'border-almost bg-almost/10' : 'border-ink-700 bg-ink-850/60'
      }`}
      style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
    >
      <span className="absolute bottom-1 right-2 select-none font-mono text-2xs text-ink-500">
        {container.noun}
      </span>
    </div>
  );
}

export function WechselSandbox() {
  const navigate = useNavigate();
  const config = useMemo(() => loadWechsel(), []);
  const roomRef = useRef<HTMLDivElement>(null);

  const prepById = useMemo(
    () => new Map(config.prepositions.map((prep) => [prep.id, prep])),
    [config],
  );
  const pairById = useMemo(
    () => new Map(config.verbPairs.map((pair) => [pair.id, pair])),
    [config],
  );
  const containerById = useMemo(
    () => new Map(config.containers.map((container) => [container.id, container])),
    [config],
  );

  const [items, setItems] = useState<Positioned[]>(() =>
    config.objects.slice(0, 6).map((object, index) => ({
      object,
      x: 20 + index * 56,
      y: ROOM.height - 56,
      placement: null,
    })),
  );
  const [dragging, setDragging] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [motionSentence, setMotionSentence] = useState<RenderedSentence | null>(null);
  const [restSentence, setRestSentence] = useState<RenderedSentence | null>(null);
  const [mode, setMode] = useState<'explore' | 'reverse'>('explore');
  const [challenge, setChallenge] = useState<PlacementChallenge | null>(null);
  const [verdict, setVerdict] = useState<'right' | 'wrong' | null>(null);
  const [score, setScore] = useState({ right: 0, total: 0 });

  const containerRects = useMemo((): { container: SandboxContainer; rect: Rect }[] => {
    const out: { container: SandboxContainer; rect: Rect }[] = [];
    for (const container of config.containers) {
      const rect = LAYOUT[container.id];
      if (rect) out.push({ container, rect });
    }
    return out;
  }, [config]);

  /** Which container is under this point, and via which preposition. */
  const resolvePlacement = useCallback(
    (x: number, y: number): { container: SandboxContainer; prepositionId: string } | null => {
      const objectRect = { x, y, width: OBJECT_SIZE, height: OBJECT_SIZE };
      let best: { container: SandboxContainer; prepositionId: string; distance: number } | null = null;

      for (const { container, rect } of containerRects) {
        const cx = rect.x + rect.width / 2;
        const cy = rect.y + rect.height / 2;
        const distance = Math.hypot(x + OBJECT_SIZE / 2 - cx, y + OBJECT_SIZE / 2 - cy);
        // Only containers whose neighbourhood we are actually in.
        if (distance > Math.max(rect.width, rect.height) * 0.95 + 60) continue;
        const prepositionId = relationFor(objectRect, rect, container.prepositions);
        if (!prepositionId) continue;
        if (!best || distance < best.distance) best = { container, prepositionId, distance };
      }
      return best ? { container: best.container, prepositionId: best.prepositionId } : null;
    },
    [containerRects],
  );

  const describe = useCallback(
    (item: Positioned, placement: Placement, moved: boolean): void => {
      const container = containerById.get(placement.containerId);
      const prep = prepById.get(placement.prepositionId);
      const pair = pairById.get(item.object.verbPair);
      if (!container || !prep || !pair) return;

      if (moved) {
        setMotionSentence(renderMotion(item.object, container, prep, pair));
        setRestSentence(renderRest(item.object, container, prep, pair));
      } else {
        setRestSentence(renderRest(item.object, container, prep, pair));
      }
    },
    [containerById, prepById, pairById],
  );

  // --- dragging -----------------------------------------------------------
  /**
   * Listeners live on the window rather than on the tile, and there is no
   * `setPointerCapture`. Capture ties the drag to one element, which breaks the
   * moment the pointer leaves it — and it is exactly what stops a synthetic
   * pointer sequence from working at all.
   */
  const dragRef = useRef<string | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const finishDrag = useCallback((): void => {
    const id = dragRef.current;
    if (!id) return;
    dragRef.current = null;
    setDragging(null);
    setHover(null);

    const item = itemsRef.current.find((entry) => entry.object.id === id);
    if (!item) return;

    const resolved = resolvePlacement(item.x, item.y);
    const placement = resolved
      ? { containerId: resolved.container.id, prepositionId: resolved.prepositionId }
      : null;

    setItems((current) =>
      current.map((entry) => (entry.object.id === id ? { ...entry, placement } : entry)),
    );

    if (!placement) {
      setMotionSentence(null);
      setRestSentence(null);
      return;
    }

    if (mode === 'reverse' && challenge) {
      grade(id, placement);
      return;
    }
    describe({ ...item, placement }, placement, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvePlacement, mode, challenge, describe]);

  useEffect(() => {
    if (!dragging) return;

    const move = (event: PointerEvent): void => {
      const room = roomRef.current?.getBoundingClientRect();
      if (!room || !dragRef.current) return;
      const x = Math.max(
        0,
        Math.min(ROOM.width - OBJECT_SIZE, event.clientX - room.left - OBJECT_SIZE / 2),
      );
      const y = Math.max(
        0,
        Math.min(ROOM.height - OBJECT_SIZE, event.clientY - room.top - OBJECT_SIZE / 2),
      );
      setItems((current) =>
        current.map((item) => (item.object.id === dragRef.current ? { ...item, x, y } : item)),
      );
      setHover(resolvePlacement(x, y)?.container.id ?? null);
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [dragging, resolvePlacement, finishDrag]);

  const onPointerDown = (id: string) => (event: React.PointerEvent) => {
    event.preventDefault();
    dragRef.current = id;
    setDragging(id);
    setVerdict(null);
  };

  // --- reverse mode -------------------------------------------------------
  const nextChallenge = useCallback((): void => {
    const object = config.objects[Math.floor(Math.random() * config.objects.length)];
    if (!object) return;
    const placeable = containerRects.filter((entry) => entry.container.prepositions.length > 0);
    const pick = placeable[Math.floor(Math.random() * placeable.length)];
    if (!pick) return;
    const prepId =
      pick.container.prepositions[Math.floor(Math.random() * pick.container.prepositions.length)];
    const prep = prepId ? prepById.get(prepId) : undefined;
    const pair = pairById.get(object.verbPair);
    if (!prep || !pair) return;

    setChallenge(buildChallenge(object, pick.container, prep, pair, Math.random() < 0.5));
    setVerdict(null);
    setMotionSentence(null);
    setRestSentence(null);
    // Return every object to the floor so the previous placement is not a hint.
    setItems((current) =>
      current.map((item, index) => ({
        ...item,
        x: 20 + index * 56,
        y: ROOM.height - 56,
        placement: null,
      })),
    );
  }, [config.objects, containerRects, prepById, pairById]);

  const grade = (objectId: string, placement: Placement): void => {
    if (!challenge) return;
    const correct =
      objectId === challenge.objectId &&
      placement.containerId === challenge.containerId &&
      placement.prepositionId === challenge.prepositionId;

    setVerdict(correct ? 'right' : 'wrong');
    setScore((current) => ({ right: current.right + (correct ? 1 : 0), total: current.total + 1 }));

    void recordDrillAttempt({
      ts: Date.now(),
      module: 'grammar',
      drill: 'wechsel-place',
      itemId: `wechsel:${challenge.prepositionId}:${challenge.motion ? 'acc' : 'dat'}`,
      ruleId: challenge.prepositionId,
      skillTags: [challenge.motion ? 'case.wechselprep.wohin' : 'case.wechselprep.wo'],
      correct,
      score: correct ? 1 : 0,
      answer: `${objectId} ${placement.prepositionId} ${placement.containerId}`,
      expected: `${challenge.objectId} ${challenge.prepositionId} ${challenge.containerId}`,
    });
  };

  useEffect(() => {
    if (mode === 'reverse' && !challenge) nextChallenge();
  }, [mode, challenge, nextChallenge]);

  useHotkeys({
    Escape: () => navigate('/grammar'),
    n: () => {
      if (mode === 'reverse') nextChallenge();
    },
  });

  const visibleObjects = items;

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex items-center gap-3 text-2xs text-ink-600">
        <button type="button" onClick={() => navigate('/grammar')} className="hover:text-ink-300">
          ← Grammar <span className="kbd">esc</span>
        </button>
        {mode === 'reverse' && (
          <span className="ml-auto font-mono">
            {score.right}/{score.total}
          </span>
        )}
      </div>

      <header className="mb-4">
        <h1 className="text-lg font-medium text-ink-50">Wohin oder wo?</h1>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-400">
          {config.rule.why}
        </p>
      </header>

      <nav className="mb-4 flex gap-1 rounded-lg border border-ink-700 bg-ink-900 p-1">
        {(['explore', 'reverse'] as const).map((entry) => (
          <button
            key={entry}
            type="button"
            onClick={() => {
              setMode(entry);
              setChallenge(null);
              setVerdict(null);
            }}
            className={`flex-1 rounded-md px-3 py-1.5 text-sm transition-colors ${
              mode === entry ? 'bg-ink-800 text-ink-50' : 'text-ink-400 hover:text-ink-200'
            }`}
          >
            {entry === 'explore' ? 'Move things' : 'Read and place'}
          </button>
        ))}
      </nav>

      {mode === 'reverse' && challenge && (
        <div className="mb-4 rounded-lg border border-ink-600 bg-ink-900 p-4">
          <p className="text-2xs uppercase tracking-wider text-ink-600">Make this true</p>
          <p className="mt-1 text-lg text-ink-50">{challenge.sentence.text}</p>
          {verdict && (
            <div className="mt-3 border-t border-ink-800 pt-3">
              <p className={`text-sm ${verdict === 'right' ? 'text-ok' : 'text-bad'}`}>
                {verdict === 'right' ? '✓ That is where it goes' : '✕ Not quite'}
              </p>
              <p className="mt-1 text-2xs leading-relaxed text-ink-400">
                {challenge.sentence.why}
              </p>
              <button type="button" onClick={nextChallenge} className="btn-primary mt-3 text-2xs">
                Next <span className="kbd">n</span>
              </button>
            </div>
          )}
        </div>
      )}

      <div
        ref={roomRef}
        className="relative overflow-hidden rounded-lg border border-ink-700 bg-ink-950 touch-none"
        style={{ width: ROOM.width, height: ROOM.height, maxWidth: '100%' }}
      >
        {containerRects.map(({ container, rect }) => (
          <ContainerBox
            key={container.id}
            container={container}
            rect={rect}
            highlighted={hover === container.id}
          />
        ))}

        {visibleObjects.map((item) => (
          <button
            key={item.object.id}
            type="button"
            onPointerDown={onPointerDown(item.object.id)}
            onClick={() => {
              if (mode !== 'explore') return;
              // Clicking a RESTING object asks the wo? question.
              if (item.placement) describe(item, item.placement, false);
            }}
            className={`absolute flex select-none flex-col items-center justify-center rounded-md border text-2xs transition-shadow ${
              dragging === item.object.id
                ? 'z-20 border-almost bg-ink-800 shadow-lg'
                : 'border-ink-600 bg-ink-850 hover:border-ink-400'
            }`}
            style={{ left: item.x, top: item.y, width: OBJECT_SIZE, height: OBJECT_SIZE }}
            title={item.object.gloss}
          >
            <span className="text-ink-100">{item.object.noun.slice(0, 5)}</span>
          </button>
        ))}

        <p className="pointer-events-none absolute bottom-1 left-2 select-none font-mono text-2xs text-ink-700">
          drag a thing · click a resting thing
        </p>
      </div>

      {(motionSentence || restSentence) && mode === 'explore' && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {motionSentence && <SentenceCard sentence={motionSentence} tone="acc" />}
          {restSentence && <SentenceCard sentence={restSentence} tone="dat" />}
        </div>
      )}

      {motionSentence && restSentence && mode === 'explore' && (
        <p className="mt-3 rounded-lg border border-ink-700 bg-ink-900 px-4 py-3 text-2xs leading-relaxed text-ink-400">
          Two sentences, one difference:{' '}
          <span className="font-mono text-almost">{motionSentence.article}</span> against{' '}
          <span className="font-mono text-ok">{restSentence.article}</span>. Same preposition, same
          objects — the case changed because something moved.
        </p>
      )}
    </div>
  );
}

function SentenceCard({ sentence, tone }: { sentence: RenderedSentence; tone: 'acc' | 'dat' }) {
  const accent = tone === 'acc' ? 'border-almost/50' : 'border-ok/50';
  const label = tone === 'acc' ? 'text-almost' : 'text-ok';
  const parts = sentence.text.split(sentence.phrase);

  return (
    <div className={`rounded-lg border bg-ink-900 p-4 ${accent}`}>
      <p className={`text-2xs uppercase tracking-wider ${label}`}>
        {sentence.question} · {sentence.case === 'acc' ? 'Akkusativ' : 'Dativ'}
      </p>
      <p className="mt-1.5 text-base leading-relaxed text-ink-100">
        {parts[0]}
        <span className={`rounded px-1 ${tone === 'acc' ? 'bg-almost/20' : 'bg-ok/20'}`}>
          {sentence.phrase}
        </span>
        {parts[1]}
      </p>
      <p className="mt-2 text-2xs leading-relaxed text-ink-500">{sentence.why}</p>
    </div>
  );
}

export function WechselReference() {
  const config = useMemo(() => loadWechsel(), []);
  return (
    <div className="space-y-4">
      {[config.fixedAccusative, config.fixedDative].map((group) => (
        <section key={group.label} className="rounded-lg border border-ink-700 bg-ink-900 p-4">
          <h3 className="text-sm text-ink-100">{group.label}</h3>
          <p className="mt-0.5 font-mono text-2xs text-almost">{group.mnemonic}</p>
          <p className="mt-1.5 text-2xs leading-relaxed text-ink-500">{group.why}</p>
          <ul className="mt-3 space-y-1.5">
            {group.prepositions.map((prep) => (
              <li key={prep.prep} className="flex gap-3 text-2xs">
                <span className="w-20 shrink-0 font-mono text-ink-200">{prep.prep}</span>
                <span className="w-32 shrink-0 text-ink-500">{prep.gloss}</span>
                <span className="min-w-0 flex-1 text-ink-400">{prep.example}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section className="rounded-lg border border-ink-700 bg-ink-900 p-4">
        <h3 className="text-sm text-ink-100">The five verb pairs</h3>
        <ul className="mt-3 space-y-2">
          {config.verbPairs.map((pair) => (
            <li key={pair.id} className="text-2xs">
              <span className="font-mono text-almost">{pair.motion}</span>
              <span className="mx-1 text-ink-600">(wohin, + Akk)</span>
              <span className="mx-1 text-ink-700">/</span>
              <span className="font-mono text-ok">{pair.rest}</span>
              <span className="mx-1 text-ink-600">(wo, + Dat)</span>
              <p className="mt-0.5 text-ink-500">
                {pair.use}. {pair.why ?? ''}
              </p>
            </li>
          ))}
        </ul>
      </section>
      <section className="rounded-lg border border-ink-700 bg-ink-900 p-4">
        <h3 className="mb-2 text-sm text-ink-100">The nine two-way prepositions</h3>
        <div className="flex flex-wrap gap-1.5">
          {config.prepositions.map((prep) => (
            <span
              key={prep.id}
              className="rounded bg-ink-850 px-2 py-1 font-mono text-2xs text-ink-200"
              title={prep.gloss}
            >
              {prep.prep}
            </span>
          ))}
        </div>
      </section>
    </div>
  );
}

export { GenderChip };
