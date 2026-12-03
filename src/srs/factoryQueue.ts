/**
 * Task construction for the seven Word Factory drills.
 *
 * Everything here is a pure function of the corpus plus the learner's history,
 * so the drills are testable without a DOM. Selection follows the same principle
 * as the Cognate Bridge: weakest rule first, never-seen items first, and a
 * deterministic order for a given seed.
 */
import type {
  Compound,
  DrillKind,
  Gender,
  GenderRule,
  PrefixEntry,
  PrefixVerb,
  SkillTag,
} from '../types';
import { predictGender, type PredictOptions } from '../engine/gender';
import { headWord, linkersOf, meaningfulParts, stripFinalPrefix } from '../engine/morphology';
import { mulberry32 } from './queue';

export interface FactoryTaskBase {
  kind: DrillKind;
  itemId: string;
  /** Gender rule id, prefix id, or 'compound-head'. Drives per-rule mastery. */
  ruleId: string;
  skillTags: SkillTag[];
  /** Milliseconds allowed before the answer counts as too slow. */
  timerMs?: number;
}

export type FactoryTask =
  | (FactoryTaskBase & {
      kind: 'gender-reflex' | 'compound-gender';
      input: 'gender';
      noun: string;
      answer: Gender;
      /** Populated after the answer; the rule the learner should have used. */
      rule: GenderRule | null;
      explanation: string;
      compound?: Compound;
    })
  | (FactoryTaskBase & {
      kind: 'compound-build' | 'compound-gloss';
      input: 'text';
      prompt: string;
      hint?: string;
      answer: string;
      explanation: string;
      compound: Compound;
    })
  | (FactoryTaskBase & {
      kind: 'prefix-meaning';
      input: 'meaning-and-separable';
      prompt: string;
      answer: string;
      answerSeparable: boolean;
      explanation: string;
      verb: PrefixVerb;
      prefixEntry: PrefixEntry;
    })
  | (FactoryTaskBase & {
      kind: 'prefix-separate' | 'prefix-hold';
      input: 'text';
      prompt: string;
      answer: string;
      explanation: string;
      verb: PrefixVerb;
      /** Full sentence, for TTS in the hold-the-stem drill. */
      sentence: string;
      sentenceEnglish: string;
    });

export const GENDER_TIMER_MS = 2000;
export const COMPOUND_TIMER_MS = 3000;

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const a = out[i];
    const b = out[j];
    if (a === undefined || b === undefined) continue;
    out[i] = b;
    out[j] = a;
  }
  return out;
}

/** Unseen items first, then seen ones — both shuffled. */
function preferUnseen<T>(
  items: readonly T[],
  id: (item: T) => string,
  seen: ReadonlySet<string>,
  random: () => number,
): T[] {
  return [
    ...shuffle(items.filter((item) => !seen.has(id(item))), random),
    ...shuffle(items.filter((item) => seen.has(id(item))), random),
  ];
}

export interface BuildFactoryOptions {
  kind: DrillKind;
  count: number;
  seed?: number;
  seen: ReadonlySet<string>;
  /** Rule ids the learner is weakest on; these get drawn first. */
  weakRuleIds?: readonly string[];
  genderRules: readonly GenderRule[];
  predictOptions: PredictOptions;
  compounds: readonly Compound[];
  prefixes: readonly PrefixEntry[];
  prefixVerbs: readonly PrefixVerb[];
  /** Restrict to one rule or prefix, for the drill button on a card. */
  onlyRule?: string;
}

export function buildFactoryTasks(options: BuildFactoryOptions): FactoryTask[] {
  const random = mulberry32(options.seed ?? Date.now());
  switch (options.kind) {
    case 'gender-reflex':
      return genderReflexTasks(options, random);
    case 'compound-gender':
      return compoundGenderTasks(options, random);
    case 'compound-build':
      return compoundBuildTasks(options, random);
    case 'compound-gloss':
      return compoundGlossTasks(options, random);
    case 'prefix-meaning':
      return prefixMeaningTasks(options, random);
    case 'prefix-separate':
    case 'prefix-hold':
      return prefixSentenceTasks(options, random);
    default:
      return [];
  }
}

/**
 * Gender Reflex draws from the RULES, not from a word list: one noun per rule,
 * weighted toward rules the learner is weak on. The word is a vehicle; the rule
 * is the thing being trained (SPEC §3.3c).
 */
function genderReflexTasks(options: BuildFactoryOptions, random: () => number): FactoryTask[] {
  const weak = new Set(options.weakRuleIds ?? []);
  const pool = options.genderRules.filter(
    (rule) => !options.onlyRule || rule.id === options.onlyRule,
  );
  const ordered = [
    ...shuffle(pool.filter((rule) => weak.has(rule.id)), random),
    ...shuffle(pool.filter((rule) => !weak.has(rule.id)), random),
  ];

  const tasks: FactoryTask[] = [];
  for (const rule of ordered) {
    if (tasks.length >= options.count) break;
    const words = preferUnseen(
      rule.examples,
      (example) => `gr:${rule.id}:${example}`,
      options.seen,
      random,
    );
    const example = words[0];
    if (!example) continue;
    const noun = example.replace(/^(der|die|das)\s+/i, '').trim();
    const verdict = predictGender(noun, options.genderRules, options.predictOptions);
    tasks.push({
      kind: 'gender-reflex',
      input: 'gender',
      itemId: `gr:${rule.id}:${example}`,
      ruleId: rule.id,
      skillTags: ['gender.assignment'],
      timerMs: GENDER_TIMER_MS,
      noun,
      answer: rule.gender,
      rule,
      explanation: rule.statement,
      ...(verdict.head ? {} : {}),
    });
  }
  return tasks;
}

/** Compound → gender in under three seconds, decided by the head. */
function compoundGenderTasks(options: BuildFactoryOptions, random: () => number): FactoryTask[] {
  const pool = preferUnseen(
    options.compounds.filter((compound) => meaningfulParts(compound).length >= 2),
    (compound) => `cg:${compound.id}`,
    options.seen,
    random,
  );
  return pool.slice(0, options.count).map((compound) => {
    const head = headWord(compound);
    const verdict = predictGender(compound.word, options.genderRules, options.predictOptions);
    return {
      kind: 'compound-gender',
      input: 'gender',
      itemId: `cg:${compound.id}`,
      ruleId: 'compound-head',
      skillTags: ['morph.compound-head', 'gender.assignment'],
      timerMs: COMPOUND_TIMER_MS,
      noun: compound.word,
      answer: compound.gender,
      rule: verdict.rule,
      compound,
      explanation: `The head is ${head}, and the head always decides.${
        verdict.rule ? ` ${verdict.rule.statement}` : ''
      }`,
    } satisfies FactoryTask;
  });
}

/** Given the parts, rebuild the compound — the Fugen linker is the whole test. */
function compoundBuildTasks(options: BuildFactoryOptions, random: () => number): FactoryTask[] {
  // Only compounds that actually take a linker: without one there is nothing
  // to get wrong, and the drill would be free marks.
  const withLinker = options.compounds.filter((compound) => linkersOf(compound).length > 0);
  const pool = preferUnseen(withLinker, (compound) => `cb:${compound.id}`, options.seen, random);

  return pool.slice(0, options.count).map((compound) => {
    const parts = meaningfulParts(compound).map((part) => part.text.replace(/^-|-$/g, ''));
    const linkers = linkersOf(compound);
    return {
      kind: 'compound-build',
      input: 'text',
      itemId: `cb:${compound.id}`,
      ruleId: 'fugen',
      skillTags: ['morph.fugen'],
      prompt: parts.join(' + '),
      hint: compound.meaning,
      answer: compound.word,
      compound,
      explanation: `The linking element is -${linkers.join('-, -')}-. It is glue: it carries no meaning of its own and you cannot hear a rule for it — it belongs to the first element, so learn it with that word.`,
    } satisfies FactoryTask;
  });
}

/** Literal English gloss → the German compound. */
function compoundGlossTasks(options: BuildFactoryOptions, random: () => number): FactoryTask[] {
  const pool = preferUnseen(
    options.compounds.filter((compound) => compound.transparency !== 'opaque'),
    (compound) => `cx:${compound.id}`,
    options.seen,
    random,
  );
  return pool.slice(0, options.count).map((compound) => ({
    kind: 'compound-gloss',
    input: 'text',
    itemId: `cx:${compound.id}`,
    ruleId: 'compound-head',
    skillTags: ['morph.compound-head'],
    prompt: compound.literal,
    hint: compound.meaning,
    answer: compound.word,
    compound,
    explanation: `${compound.literal} = ${compound.meaning}. Build it head-last: the final element is ${headWord(compound)}.`,
  }));
}

/** prefix + stem → meaning, and does it separate? */
function prefixMeaningTasks(options: BuildFactoryOptions, random: () => number): FactoryTask[] {
  const weak = new Set(options.weakRuleIds ?? []);
  const byId = new Map(options.prefixes.map((entry) => [entry.id, entry]));
  const eligible = options.prefixVerbs.filter(
    (verb) => !options.onlyRule || verb.prefix === options.onlyRule,
  );
  const ordered = [
    ...shuffle(eligible.filter((verb) => weak.has(verb.prefix)), random),
    ...shuffle(eligible.filter((verb) => !weak.has(verb.prefix)), random),
  ];
  const pool = preferUnseen(ordered, (verb) => `pm:${verb.id}`, options.seen, random);

  return pool.slice(0, options.count).flatMap((verb) => {
    const prefixEntry = byId.get(verb.prefix);
    if (!prefixEntry) return [];
    return [
      {
        kind: 'prefix-meaning',
        input: 'meaning-and-separable',
        itemId: `pm:${verb.id}`,
        ruleId: verb.prefix,
        skillTags: ['morph.prefix-semantics', 'morph.prefix-separability'],
        prompt: `${prefixEntry.prefix} + ${verb.stem}`,
        answer: verb.meaning,
        answerSeparable: verb.separable,
        verb,
        prefixEntry,
        explanation: `${prefixEntry.prefix} means ${prefixEntry.operator}.`,
      } satisfies FactoryTask,
    ];
  });
}

/**
 * Two drills off the same data: put the prefix at the clause end, and the
 * hold-the-stem listening drill where the prefix only arrives at the very end
 * of the sentence (SPEC §3.3b).
 */
function prefixSentenceTasks(options: BuildFactoryOptions, random: () => number): FactoryTask[] {
  const weak = new Set(options.weakRuleIds ?? []);
  const separable = options.prefixVerbs.filter(
    (verb) => verb.separable && (!options.onlyRule || verb.prefix === options.onlyRule),
  );
  const ordered = [
    ...shuffle(separable.filter((verb) => weak.has(verb.prefix)), random),
    ...shuffle(separable.filter((verb) => !weak.has(verb.prefix)), random),
  ];
  const prefixKey = options.kind === 'prefix-hold' ? 'ph' : 'ps';
  const pool = preferUnseen(ordered, (verb) => `${prefixKey}:${verb.id}`, options.seen, random);

  return pool.slice(0, options.count).flatMap((verb): FactoryTask[] => {
    const split = stripFinalPrefix(verb.example, verb.prefix);
    if (!split) return [];

    if (options.kind === 'prefix-hold') {
      return [
        {
          kind: 'prefix-hold',
          input: 'text',
          itemId: `ph:${verb.id}`,
          ruleId: verb.prefix,
          skillTags: ['morph.prefix-semantics', 'order.separable-prefix'],
          prompt: verb.example,
          answer: verb.meaning,
          verb,
          sentence: verb.example,
          sentenceEnglish: verb.exampleEnglish,
          explanation: `You could not know the verb until the last word: ${split.stem.split(/\s+/)[1] ?? ''}… ${verb.prefix} → ${verb.verb}, ${verb.meaning}.`,
        } satisfies FactoryTask,
      ];
    }

    return [
      {
        kind: 'prefix-separate',
        input: 'text',
        itemId: `ps:${verb.id}`,
        ruleId: verb.prefix,
        skillTags: ['order.separable-prefix', 'morph.prefix-separability'],
        prompt: `${split.stem} ___${split.punctuation}`,
        answer: verb.prefix,
        verb,
        sentence: verb.example,
        sentenceEnglish: verb.exampleEnglish,
        explanation: `${verb.verb} is separable, so ${verb.prefix} leaves the verb and waits at the end of the main clause.`,
      } satisfies FactoryTask,
    ];
  });
}
