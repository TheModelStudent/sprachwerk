import { create } from 'zustand';
import { db } from '../db/schema';
import { genderPredictOptions, loadGenderRules, loadMorphology } from '../content/load';
import { buildFactoryTasks, type FactoryTask } from '../srs/factoryQueue';
import {
  computeFactoryStats,
  recordDrillAttempt,
  weakRuleIds,
} from '../srs/drillLog';
import { scoreEnglishGuess, scoreGuess, type GuessScore } from '../engine/cognates';
import type { DrillKind, DrillModule, Gender } from '../types';

export type FactoryPhase = 'idle' | 'loading' | 'answering' | 'revealed' | 'done';

export interface FactoryAnswer {
  correct: boolean;
  score: number;
  /** True when the 2-second reflex timer ran out before an answer arrived. */
  timedOut: boolean;
  given: string;
  expected: string;
  /** Only for the prefix-meaning drill, which asks two things at once. */
  separableCorrect?: boolean;
}

export interface FactoryStatsSnapshot {
  answered: number;
  correct: number;
  timedOut: number;
  startedAt: number;
}

const MODULE_OF: Record<DrillKind, DrillModule> = {
  'guess-de': 'cognate',
  'guess-en': 'cognate',
  'false-friend': 'cognate',
  'gender-reflex': 'gender',
  'compound-gender': 'compound',
  'compound-build': 'compound',
  'compound-gloss': 'compound',
  'prefix-meaning': 'prefix',
  'prefix-separate': 'prefix',
  'prefix-hold': 'prefix',
  // The audio drills run their own screens rather than this store's runner, but
  // the map is exhaustive over DrillKind so that adding a kind cannot silently
  // leave it unclassified.
  dictation: 'audio',
  'minimal-pair': 'audio',
  shadow: 'audio',
  pronounce: 'audio',
  'wechsel-place': 'grammar',
  'adj-ending': 'grammar',
  'case-machine': 'grammar',
  'word-order': 'grammar',
  ablaut: 'grammar',
  'aux-choice': 'grammar',
  konjunktiv2: 'grammar',
  passive: 'grammar',
  particle: 'grammar',
  connector: 'grammar',
  nominalise: 'grammar',
  transform: 'produce',
  chunk: 'produce',
  'free-write': 'produce',
  'speak-minute': 'produce',
};

interface FactoryDrillState {
  phase: FactoryPhase;
  kind: DrillKind;
  tasks: FactoryTask[];
  index: number;
  answer: string;
  separableAnswer: boolean | null;
  result: FactoryAnswer | null;
  stats: FactoryStatsSnapshot;
  error: string | null;
  shownAt: number;

  start: (kind: DrillKind, options?: { count?: number; onlyRule?: string }) => Promise<void>;
  setAnswer: (answer: string) => void;
  setSeparable: (value: boolean) => void;
  submitGender: (gender: Gender) => Promise<void>;
  submitText: () => Promise<void>;
  timeout: () => Promise<void>;
  next: () => void;
  reset: () => void;
}

const emptyStats = (): FactoryStatsSnapshot => ({
  answered: 0,
  correct: 0,
  timedOut: 0,
  startedAt: Date.now(),
});

export const DEFAULT_FACTORY_LENGTH = 12;

export const useFactoryDrill = create<FactoryDrillState>((set, get) => ({
  phase: 'idle',
  kind: 'gender-reflex',
  tasks: [],
  index: 0,
  answer: '',
  separableAnswer: null,
  result: null,
  stats: emptyStats(),
  error: null,
  shownAt: 0,

  async start(kind, options = {}) {
    set({ phase: 'loading', kind, error: null });
    try {
      const genderRules = loadGenderRules();
      const { compounds, prefixes, prefixVerbs } = loadMorphology();
      const history = await db.drillLog
        .where('module')
        .anyOf(['gender', 'compound', 'prefix'])
        .toArray();
      const stats = computeFactoryStats(history);

      const tasks = buildFactoryTasks({
        kind,
        count: options.count ?? DEFAULT_FACTORY_LENGTH,
        seen: new Set(history.map((row) => row.itemId)),
        weakRuleIds: weakRuleIds(stats),
        genderRules,
        predictOptions: genderPredictOptions(),
        compounds,
        prefixes,
        prefixVerbs,
        ...(options.onlyRule ? { onlyRule: options.onlyRule } : {}),
      });

      set({
        phase: tasks.length > 0 ? 'answering' : 'done',
        tasks,
        index: 0,
        answer: '',
        separableAnswer: null,
        result: null,
        stats: emptyStats(),
        shownAt: Date.now(),
      });
    } catch (error) {
      set({ phase: 'idle', error: error instanceof Error ? error.message : String(error) });
    }
  },

  setAnswer(answer) {
    set({ answer });
  },

  setSeparable(value) {
    set({ separableAnswer: value });
  },

  async submitGender(gender) {
    const state = get();
    const task = state.tasks[state.index];
    if (state.phase !== 'answering' || !task || task.input !== 'gender') return;
    const correct = gender === task.answer;
    await finish(set, get, {
      correct,
      score: correct ? 1 : 0,
      timedOut: false,
      given: gender,
      expected: task.answer,
    });
  },

  async submitText() {
    const state = get();
    const task = state.tasks[state.index];
    if (state.phase !== 'answering' || !task) return;

    if (task.input === 'meaning-and-separable') {
      // Two questions, and both have to be right. The separability half is
      // the one learners get wrong, so it is scored explicitly rather than
      // folded into the text match.
      const meaning = scoreEnglishGuess(splitMeanings(task.answer), state.answer);
      const separableCorrect = state.separableAnswer === task.answerSeparable;
      const correct = meaning.verdict === 'correct' && separableCorrect;
      await finish(set, get, {
        correct,
        score: (meaning.score + (separableCorrect ? 1 : 0)) / 2,
        timedOut: false,
        given: state.answer,
        expected: task.answer,
        separableCorrect,
      });
      return;
    }

    if (task.input !== 'text') return;
    // German answers are graded on the German key (umlauts folded); English
    // meanings accept any of the supplied alternatives.
    const isGerman = task.kind === 'compound-build' || task.kind === 'compound-gloss' || task.kind === 'prefix-separate';
    const score: GuessScore = isGerman
      ? scoreGuess(task.answer, state.answer)
      : scoreEnglishGuess(splitMeanings(task.answer), state.answer);
    await finish(set, get, {
      correct: score.verdict === 'correct',
      score: score.score,
      timedOut: false,
      given: state.answer,
      expected: task.answer,
    });
  },

  async timeout() {
    const state = get();
    const task = state.tasks[state.index];
    if (state.phase !== 'answering' || !task) return;
    await finish(set, get, {
      correct: false,
      score: 0,
      timedOut: true,
      given: '',
      expected: String((task as { answer: unknown }).answer),
    });
  },

  next() {
    const state = get();
    if (state.phase !== 'revealed') return;
    const nextIndex = state.index + 1;
    set({
      index: nextIndex,
      answer: '',
      separableAnswer: null,
      result: null,
      shownAt: Date.now(),
      phase: nextIndex >= state.tasks.length ? 'done' : 'answering',
    });
  },

  reset() {
    set({
      phase: 'idle',
      tasks: [],
      index: 0,
      answer: '',
      separableAnswer: null,
      result: null,
      stats: emptyStats(),
      error: null,
      shownAt: 0,
    });
  },
}));

function splitMeanings(value: string): string[] {
  return value
    .split(/[,;]|\bor\b/)
    .map((part) => part.replace(/\([^)]*\)/g, '').trim())
    .filter(Boolean);
}

type Setter = (partial: Partial<FactoryDrillState>) => void;
type Getter = () => FactoryDrillState;

async function finish(set: Setter, get: Getter, result: FactoryAnswer): Promise<void> {
  const state = get();
  const task = state.tasks[state.index];
  if (!task) return;

  set({
    phase: 'revealed',
    result,
    stats: {
      ...state.stats,
      answered: state.stats.answered + 1,
      correct: state.stats.correct + (result.correct ? 1 : 0),
      timedOut: state.stats.timedOut + (result.timedOut ? 1 : 0),
    },
  });

  await recordDrillAttempt({
    ts: Date.now(),
    module: MODULE_OF[task.kind],
    drill: task.kind,
    itemId: task.itemId,
    ruleId: task.ruleId,
    skillTags: task.skillTags,
    correct: result.correct,
    score: result.score,
    answer: result.given,
    expected: result.expected,
    latencyMs: Math.max(0, Date.now() - state.shownAt),
  });
}
