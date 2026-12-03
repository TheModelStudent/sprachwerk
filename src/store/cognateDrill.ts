import { create } from 'zustand';
import { db } from '../db/schema';
import { loadCognates } from '../content/load';
import { buildCognateDrill, acceptedEnglish, acceptedMeanings, type CognateDrillKind, type DrillItem } from '../srs/cognateQueue';
import { computeMastery, FALSE_FRIEND_TAG, recordDrillAttempt, ruleTag } from '../srs/drillLog';
import { scoreEnglishGuess, scoreGuess, type GuessScore } from '../engine/cognates';
import type { CognateRuleId, SkillTag } from '../types';

export type DrillPhase = 'idle' | 'loading' | 'answering' | 'revealed' | 'done';

export interface DrillStats {
  answered: number;
  correct: number;
  close: number;
  missed: number;
  startedAt: number;
}

interface CognateDrillState {
  phase: DrillPhase;
  kind: CognateDrillKind;
  items: DrillItem[];
  index: number;
  answer: string;
  score: GuessScore | null;
  stats: DrillStats;
  error: string | null;
  shownAt: number;
  revealedAt: number;

  start: (kind: CognateDrillKind, options?: { count?: number; onlyRule?: CognateRuleId }) => Promise<void>;
  setAnswer: (answer: string) => void;
  submit: () => Promise<void>;
  next: () => void;
  reset: () => void;
}

const emptyStats = (): DrillStats => ({
  answered: 0,
  correct: 0,
  close: 0,
  missed: 0,
  startedAt: Date.now(),
});

export const DEFAULT_DRILL_LENGTH = 12;

function itemId(item: DrillItem): string {
  return item.kind === 'false-friend' ? item.friend.id : item.pair.id;
}

function tagsFor(item: DrillItem): SkillTag[] {
  if (item.kind === 'false-friend') return [FALSE_FRIEND_TAG];
  return [ruleTag(item.pair.rule), ...(item.pair.alsoRules ?? []).map(ruleTag)];
}

export function expectedFor(item: DrillItem): string {
  if (item.kind === 'false-friend') return item.friend.actualMeaning;
  return item.kind === 'guess-de' ? item.pair.german : item.pair.english;
}

export const useCognateDrill = create<CognateDrillState>((set, get) => ({
  phase: 'idle',
  kind: 'guess-de',
  items: [],
  index: 0,
  answer: '',
  score: null,
  stats: emptyStats(),
  error: null,
  shownAt: 0,
  revealedAt: 0,

  async start(kind, options = {}) {
    set({ phase: 'loading', kind, error: null });
    try {
      const { pairs, falseFriends } = loadCognates();
      const attempts = await db.drillLog.where('module').equals('cognate').toArray();
      const items = buildCognateDrill({
        kind,
        pairs,
        falseFriends,
        mastery: computeMastery(attempts),
        seen: new Set(attempts.map((attempt) => attempt.itemId)),
        count: options.count ?? DEFAULT_DRILL_LENGTH,
        ...(options.onlyRule ? { onlyRule: options.onlyRule } : {}),
      });

      set({
        phase: items.length > 0 ? 'answering' : 'done',
        items,
        index: 0,
        answer: '',
        score: null,
        stats: emptyStats(),
        shownAt: Date.now(),
        revealedAt: 0,
      });
    } catch (error) {
      set({ phase: 'idle', error: error instanceof Error ? error.message : String(error) });
    }
  },

  setAnswer(answer) {
    set({ answer });
  },

  async submit() {
    const state = get();
    if (state.phase !== 'answering') return;
    const item = state.items[state.index];
    if (!item) return;

    const score =
      item.kind === 'guess-de'
        ? scoreGuess(item.pair.german, state.answer)
        : item.kind === 'guess-en'
          ? scoreEnglishGuess(acceptedEnglish(item.pair), state.answer)
          : scoreEnglishGuess(acceptedMeanings(item.friend), state.answer);

    set({
      phase: 'revealed',
      score,
      revealedAt: Date.now(),
      stats: {
        ...state.stats,
        answered: state.stats.answered + 1,
        correct: state.stats.correct + (score.verdict === 'correct' ? 1 : 0),
        close: state.stats.close + (score.verdict === 'close' || score.verdict === 'warm' ? 1 : 0),
        missed: state.stats.missed + (score.verdict === 'miss' ? 1 : 0),
      },
    });

    // Anything short of full marks is an error event, so partial credit still
    // moves the weak-spot ranking. The score is kept alongside so the estimator
    // can tell "nearly right" from "no idea".
    await recordDrillAttempt({
      ts: Date.now(),
      module: 'cognate',
      drill: item.kind,
      itemId: itemId(item),
      skillTags: tagsFor(item),
      correct: score.verdict === 'correct',
      score: score.score,
      answer: score.answer,
      expected: expectedFor(item),
      latencyMs: Math.max(0, Date.now() - state.shownAt),
    });
  },

  next() {
    const state = get();
    if (state.phase !== 'revealed') return;
    const nextIndex = state.index + 1;
    set({
      index: nextIndex,
      answer: '',
      score: null,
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
      score: null,
      stats: emptyStats(),
      error: null,
      shownAt: 0,
      revealedAt: 0,
    });
  },
}));
