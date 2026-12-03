/**
 * Runs the session plan end to end (SPEC §3.7, and the brief: "runnable
 * end-to-end with no menu navigation between segments").
 *
 * The plan is held in a store rather than in the URL so that navigating INTO a
 * segment and back does not lose it. A thin bar sits above whatever module is
 * running, showing where you are and offering exactly one action: next.
 */
import { create } from 'zustand';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { buildSessionPlan, TARGET_MINUTES, type PlanSegment, type SessionPlan } from './SessionPlan';
import { useHotkeys } from '../../lib/hotkeys';

interface PlanState {
  plan: SessionPlan | null;
  index: number;
  running: boolean;
  build: () => Promise<SessionPlan>;
  startRun: () => void;
  advance: () => PlanSegment | null;
  stop: () => void;
  current: () => PlanSegment | undefined;
}

export const usePlan = create<PlanState>((set, get) => ({
  plan: null,
  index: 0,
  running: false,

  async build() {
    const plan = await buildSessionPlan();
    set({ plan, index: 0 });
    return plan;
  },

  startRun() {
    set({ running: true, index: 0 });
  },

  advance() {
    const { plan, index } = get();
    if (!plan) return null;
    const next = index + 1;
    if (next >= plan.segments.length) {
      set({ running: false, index: 0 });
      return null;
    }
    set({ index: next });
    return plan.segments[next] ?? null;
  },

  stop() {
    set({ running: false, index: 0 });
  },

  current() {
    const { plan, index } = get();
    return plan?.segments[index];
  },
}));

/**
 * The bar that makes the plan runnable without a menu. Rendered by the Shell
 * above every route, so moving between segments never means going "back".
 */
export function PlanBar() {
  const navigate = useNavigate();
  const plan = usePlan((state) => state.plan);
  const index = usePlan((state) => state.index);
  const running = usePlan((state) => state.running);
  const advance = usePlan((state) => state.advance);
  const stop = usePlan((state) => state.stop);

  const segment = plan?.segments[index];

  const next = (): void => {
    const following = advance();
    if (following) navigate(following.route);
    else navigate('/');
  };

  useHotkeys(
    { 'mod+ArrowRight': { allowInInput: true, run: next } },
    running,
  );

  if (!running || !plan || !segment) return null;

  const done = plan.segments.slice(0, index).reduce((sum, entry) => sum + entry.minutes, 0);

  return (
    <div className="sticky top-0 z-30 border-b border-ink-700 bg-ink-900/95 backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center gap-3 px-6 py-2">
        <span className="font-mono text-2xs text-ink-600">
          {index + 1}/{plan.segments.length}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-2xs text-ink-100">{segment.label}</span>
          <span className="block truncate text-2xs text-ink-600">{segment.because}</span>
        </span>
        <span className="hidden shrink-0 font-mono text-2xs text-ink-600 sm:block">
          ~{done}/{plan.totalMinutes} min
        </span>
        <button type="button" onClick={next} className="btn shrink-0 text-2xs">
          Next <span className="kbd">⌘→</span>
        </button>
        <button
          type="button"
          onClick={() => {
            stop();
            navigate('/');
          }}
          className="shrink-0 text-2xs text-ink-600 transition-colors hover:text-ink-300"
        >
          End
        </button>
      </div>
      <div className="h-0.5 w-full bg-ink-800">
        <div
          className="h-full bg-ink-500 transition-[width]"
          style={{ width: `${(done / Math.max(1, plan.totalMinutes)) * 100}%` }}
        />
      </div>
    </div>
  );
}

/** The plan preview on the dashboard, and the one button that starts it. */
export function PlanCard() {
  const navigate = useNavigate();
  const plan = usePlan((state) => state.plan);
  const build = usePlan((state) => state.build);
  const startRun = usePlan((state) => state.startRun);

  useEffect(() => {
    if (!plan) void build();
  }, [plan, build]);

  if (!plan) {
    return (
      <div className="panel px-5 py-4">
        <p className="text-2xs text-ink-600">building today’s plan…</p>
      </div>
    );
  }

  const start = (): void => {
    startRun();
    const first = plan.segments[0];
    if (first) navigate(first.route);
  };

  return (
    <div className="panel px-5 py-4">
      <div className="flex items-baseline justify-between">
        <span className="label">Today’s block</span>
        <span className="font-mono text-2xs text-ink-500">
          ~{plan.totalMinutes} min · target {TARGET_MINUTES}
        </span>
      </div>

      <ol className="mt-3 space-y-1.5">
        {plan.segments.map((segment, position) => (
          <li key={`${segment.kind}-${position}`} className="flex gap-3 text-2xs">
            <span className="w-8 shrink-0 font-mono text-ink-700">{segment.minutes}′</span>
            <span className="min-w-0 flex-1">
              <span className="block text-ink-200">{segment.label}</span>
              <span className="block text-ink-600">{segment.because}</span>
            </span>
          </li>
        ))}
      </ol>

      <button type="button" onClick={start} className="btn-primary mt-4 w-full justify-center">
        Start the block <span className="kbd">⇧↵</span>
      </button>
      <p className="mt-2 text-2xs leading-relaxed text-ink-600">
        Built from what is actually due, what you are measurably worst at, and which text is at the
        right coverage. One button — no decisions between segments.
      </p>
    </div>
  );
}
