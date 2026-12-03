import { create } from 'zustand';
import { db } from '../db/schema';
import { buildQueue } from '../srs/queue';
import {
  createScheduler,
  daysBetween,
  type Grade,
  type SchedulePreview,
} from '../srs/fsrs';
import { countIntroducedToday, recordReview } from '../srs/errorLog';
import { buildGauntlet } from '../srs/gauntlet';
import { grade as gradeAnswer, type GradeResult } from '../engine/grader';
import type { ClozeTarget, ReviewCard, Sentence, SkillTag } from '../types';
import { getSettings } from '../db/schema';
import { useSettings } from './settings';

export type SessionPhase = 'idle' | 'loading' | 'answering' | 'revealed' | 'done';

export interface SessionItem {
  card: ReviewCard;
  sentence: Sentence;
  /** Only cloze cards have a gap; the other kinds test the whole sentence. */
  target?: ClozeTarget;
}

/** What the learner has to type for this card to count as right. */
export function expectedAnswer(item: SessionItem): string {
  return item.card.kind === 'cloze' && item.target ? item.target.text : item.sentence.de;
}

export interface SessionStats {
  reviewed: number;
  correct: number;
  nearMiss: number;
  incorrect: number;
  startedAt: number;
}

interface SessionState {
  phase: SessionPhase;
  items: SessionItem[];
  index: number;
  answer: string;
  result: GradeResult | null;
  previews: SchedulePreview[];
  stats: SessionStats;
  error: string | null;
  /** Wall-clock at which the current card was shown, for latency tracking. */
  shownAt: number;
  /** Wall-clock of the reveal. Guards against an accidental double-Enter. */
  revealedAt: number;

  /** Non-null when the session was started as a Weak Spot Gauntlet. */
  gauntletTags: SkillTag[] | null;

  current: () => SessionItem | undefined;
  start: () => Promise<void>;
  startGauntlet: () => Promise<void>;
  /** Runs a pre-built queue — used by the session plan. */
  startWith: (cards: readonly ReviewCard[]) => Promise<void>;
  setAnswer: (answer: string) => void;
  submit: () => void;
  applyGrade: (value: Grade) => Promise<void>;
  reset: () => void;
}

/**
 * Turns a queue into renderable items. A cloze card needs its gap; every other
 * kind needs only the sentence. A card whose content vanished is skipped rather
 * than crashing the session — seeding suspends those on the next boot.
 */
function buildItems(
  queue: readonly ReviewCard[],
  sentences: Map<string, Sentence>,
): SessionItem[] {
  const items: SessionItem[] = [];
  for (const card of queue) {
    const sentence = sentences.get(card.refId);
    if (!sentence) continue;
    if (card.kind === 'cloze') {
      const target = sentence.clozeTargets[card.targetIndex ?? 0];
      if (!target) continue;
      items.push({ card, sentence, target });
    } else {
      items.push({ card, sentence });
    }
  }
  return items;
}

const emptyStats = (): SessionStats => ({
  reviewed: 0,
  correct: 0,
  nearMiss: 0,
  incorrect: 0,
  startedAt: Date.now(),
});

export const useSession = create<SessionState>((set, get) => ({
  phase: 'idle',
  items: [],
  index: 0,
  answer: '',
  result: null,
  previews: [],
  stats: emptyStats(),
  error: null,
  shownAt: 0,
  revealedAt: 0,
  gauntletTags: null,

  current() {
    const { items, index } = get();
    return items[index];
  },

  async start() {
    set({ phase: 'loading', error: null });
    try {
      const settings = await getSettings();
      const now = new Date();
      const [cards, introducedToday] = await Promise.all([
        db.cards.toArray(),
        countIntroducedToday(),
      ]);

      const queue = buildQueue(cards, {
        now,
        dailyNewLimit: settings.dailyNewLimit,
        dailyReviewLimit: settings.dailyReviewLimit,
        introducedToday,
      });

      const sentenceIds = [...new Set(queue.map((card) => card.refId))];
      const sentences = new Map(
        (await db.sentences.bulkGet(sentenceIds))
          .filter((sentence): sentence is Sentence => Boolean(sentence))
          .map((sentence) => [sentence.id, sentence]),
      );

      const items: SessionItem[] = buildItems(queue, sentences);

      set({
        phase: items.length > 0 ? 'answering' : 'done',
        items,
        index: 0,
        answer: '',
        result: null,
        previews: [],
        stats: emptyStats(),
        shownAt: Date.now(),
        revealedAt: 0,
      });
    } catch (error) {
      set({
        phase: 'idle',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  },

  async startWith(cards) {
    set({ phase: 'loading', error: null });
    try {
      const sentenceIds = [...new Set(cards.map((card) => card.refId))];
      const sentences = new Map(
        (await db.sentences.bulkGet(sentenceIds))
          .filter((sentence): sentence is Sentence => Boolean(sentence))
          .map((sentence) => [sentence.id, sentence]),
      );
      const items = buildItems(cards, sentences);
      set({
        phase: items.length > 0 ? 'answering' : 'done',
        items,
        index: 0,
        answer: '',
        result: null,
        previews: [],
        stats: emptyStats(),
        shownAt: Date.now(),
        revealedAt: 0,
      });
    } catch (error) {
      set({ phase: 'idle', error: error instanceof Error ? error.message : String(error) });
    }
  },

  async startGauntlet() {
    const gauntlet = await buildGauntlet();
    set({ gauntletTags: gauntlet.tags.map((stat) => stat.skillTag) });
    await get().startWith(gauntlet.cards);
  },

  setAnswer(answer) {
    set({ answer });
  },

  submit() {
    const state = get();
    if (state.phase !== 'answering') return;
    const item = state.items[state.index];
    if (!item) return;

    const result = gradeAnswer({
      expected: expectedAnswer(item),
      actual: state.answer,
      skillTags: item.card.skillTags,
      ...(item.target?.why ? { why: item.target.why } : {}),
    });

    // `submit` stays synchronous on purpose: the learner pressed Enter and the
    // reveal has to land in the same frame, so this reads the already-loaded
    // settings snapshot rather than awaiting IndexedDB.
    const settings = useSettings.getState().settings;
    const scheduler = createScheduler({
      retention: settings.retention,
      maximumInterval: settings.maximumInterval,
      enableFuzz: settings.enableFuzz,
    });

    set({
      phase: 'revealed',
      revealedAt: Date.now(),
      result,
      previews: scheduler.preview(item.card.fsrs),
    });
  },

  async applyGrade(value) {
    const state = get();
    if (state.phase !== 'revealed') return;
    const item = state.items[state.index];
    const result = state.result;
    if (!item || !result) return;

    const settings = await getSettings();
    const scheduler = createScheduler({
      retention: settings.retention,
      maximumInterval: settings.maximumInterval,
      enableFuzz: settings.enableFuzz,
    });

    const now = new Date();
    const { card: nextFsrs } = scheduler.apply(item.card.fsrs, value, now);
    const elapsedDays = item.card.fsrs.last_review
      ? daysBetween(item.card.fsrs.last_review, now)
      : 0;

    await recordReview({
      card: item.card,
      nextFsrs,
      previousState: item.card.fsrs.state,
      grade: value,
      result,
      scheduledDays: nextFsrs.scheduled_days,
      elapsedDays,
      latencyMs: Math.max(0, Date.now() - state.shownAt),
      leechThreshold: settings.leechThreshold,
      now,
    });

    const stats: SessionStats = {
      ...state.stats,
      reviewed: state.stats.reviewed + 1,
      correct: state.stats.correct + (result.verdict === 'correct' ? 1 : 0),
      nearMiss: state.stats.nearMiss + (result.verdict === 'near-miss' ? 1 : 0),
      incorrect: state.stats.incorrect + (result.verdict === 'incorrect' ? 1 : 0),
    };

    const nextIndex = state.index + 1;
    set({
      index: nextIndex,
      answer: '',
      result: null,
      previews: [],
      stats,
      shownAt: Date.now(),
      revealedAt: 0,
      phase: nextIndex >= state.items.length ? 'done' : 'answering',
    });
  },

  reset() {
    set({
      phase: 'idle',
      items: [],
      index: 0,
      answer: '',
      result: null,
      previews: [],
      stats: emptyStats(),
      error: null,
      shownAt: 0,
      revealedAt: 0,
      gauntletTags: null,
    });
  },
}));
