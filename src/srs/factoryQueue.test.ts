import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildFactoryTasks, COMPOUND_TIMER_MS, GENDER_TIMER_MS } from './factoryQueue';
import { computeFactoryStats, weakRuleIds } from './drillLog';
import { compileGenderRuleFile, compileMorphologyFile } from '../content/factoryCompile';
import { buildDecomposer, buildHeadGenderIndex, stripFinalPrefix } from '../engine/morphology';
import type { DrillAttempt, DrillKind } from '../types';

const read = (name: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../content/${name}`, import.meta.url)), 'utf8'));

const RULES = compileGenderRuleFile(read('genderRules.json')).rules;
const M = compileMorphologyFile(read('morphology.json'), RULES);
const decompose = buildDecomposer(M.compounds);
const headGenders = buildHeadGenderIndex(M.compounds);

const predictOptions = {
  compoundHead: (noun: string) => {
    const compound = decompose(noun);
    const head = compound?.parts[compound.headIndex];
    return head?.type === 'stem' ? head.text.replace(/^-|-$/g, '') : undefined;
  },
  knownGender: (noun: string) => headGenders.get(noun.toLowerCase()),
};

function build(kind: DrillKind, overrides: Record<string, unknown> = {}) {
  return buildFactoryTasks({
    kind,
    count: 10,
    seed: 7,
    seen: new Set<string>(),
    genderRules: RULES,
    predictOptions,
    compounds: M.compounds,
    prefixes: M.prefixes,
    prefixVerbs: M.prefixVerbs,
    ...overrides,
  });
}

function attempt(ruleId: string, correct: boolean, index: number): DrillAttempt {
  return {
    ts: 1_700_000_000_000 + index * 1000,
    module: 'gender',
    drill: 'gender-reflex',
    itemId: `gr:${ruleId}:x${index}`,
    ruleId,
    skillTags: ['gender.assignment'],
    correct,
    score: correct ? 1 : 0,
    answer: 'f',
    expected: 'f',
  };
}

describe('gender reflex', () => {
  const tasks = build('gender-reflex');

  it('produces one task per rule, not one per word', () => {
    // SPEC §3.3c: the rule is the thing being trained.
    expect(tasks).toHaveLength(10);
    expect(new Set(tasks.map((task) => task.ruleId)).size).toBe(10);
  });

  it('carries a two-second timer', () => {
    for (const task of tasks) expect(task.timerMs).toBe(GENDER_TIMER_MS);
  });

  it('knows the answer and can name the rule behind it', () => {
    for (const task of tasks) {
      expect(task.input).toBe('gender');
      if (task.input !== 'gender') continue;
      expect(['m', 'f', 'n']).toContain(task.answer);
      expect(task.explanation.length).toBeGreaterThan(10);
      const rule = RULES.find((candidate) => candidate.id === task.ruleId)!;
      expect(task.answer).toBe(rule.gender);
    }
  });

  it('draws weak rules first', () => {
    const history = [
      ...Array.from({ length: 5 }, (_, i) => attempt('suf-nis', false, i)),
      ...Array.from({ length: 5 }, (_, i) => attempt('suf-ung', true, 100 + i)),
    ];
    const weak = weakRuleIds(computeFactoryStats(history));
    expect(weak).toContain('suf-nis');
    const drawn = build('gender-reflex', { count: 3, weakRuleIds: weak });
    expect(drawn.map((task) => task.ruleId)).toContain('suf-nis');
  });

  it('can be restricted to one rule', () => {
    const only = build('gender-reflex', { onlyRule: 'dim-chen', count: 5 });
    expect(only.every((task) => task.ruleId === 'dim-chen')).toBe(true);
  });
});

describe('compound gender', () => {
  const tasks = build('compound-gender');

  it('carries a three-second timer and the compound-head rule id', () => {
    for (const task of tasks) {
      expect(task.timerMs).toBe(COMPOUND_TIMER_MS);
      expect(task.ruleId).toBe('compound-head');
      expect(task.skillTags).toContain('morph.compound-head');
    }
  });

  it('always answers with the compound’s real gender and explains via the head', () => {
    for (const task of tasks) {
      if (task.input !== 'gender') continue;
      const compound = decompose(task.noun)!;
      expect(task.answer).toBe(compound.gender);
      expect(task.explanation).toMatch(/head is/i);
    }
  });
});

describe('compound build — the Fugen drill', () => {
  const tasks = build('compound-build');

  it('only uses compounds that actually take a linker', () => {
    expect(tasks.length).toBeGreaterThan(0);
    for (const task of tasks) {
      if (task.kind !== 'compound-build') continue;
      const linkers = task.compound.parts.filter((part) => part.type === 'linker');
      expect(linkers.length, task.compound.word).toBeGreaterThan(0);
    }
  });

  it('shows the parts without the linker and expects the joined word', () => {
    for (const task of tasks) {
      if (task.kind !== 'compound-build') continue;
      expect(task.answer).toBe(task.compound.word);
      expect(task.prompt).toContain('+');
      // The linker must not be given away in the prompt.
      const linker = task.compound.parts.find((part) => part.type === 'linker')!;
      expect(task.prompt.split(' + ')).not.toContain(linker.text);
      expect(task.explanation).toMatch(/glue|linking/i);
    }
  });

  it('tags it as the Fugen skill', () => {
    for (const task of tasks) expect(task.skillTags).toContain('morph.fugen');
  });
});

describe('compound gloss', () => {
  it('prompts with the literal English and expects the German', () => {
    for (const task of build('compound-gloss')) {
      if (task.kind !== 'compound-gloss') continue;
      expect(task.prompt).toBe(task.compound.literal);
      expect(task.answer).toBe(task.compound.word);
      expect(task.hint).toBe(task.compound.meaning);
    }
  });

  it('skips opaque compounds, where the literal gloss is no help', () => {
    for (const task of build('compound-gloss', { count: 40 })) {
      if (task.kind !== 'compound-gloss') continue;
      expect(task.compound.transparency).not.toBe('opaque');
    }
  });
});

describe('prefix meaning', () => {
  const tasks = build('prefix-meaning');

  it('asks for the meaning and the separability together', () => {
    for (const task of tasks) {
      if (task.kind !== 'prefix-meaning') continue;
      expect(task.input).toBe('meaning-and-separable');
      expect(task.answer).toBe(task.verb.meaning);
      expect(task.answerSeparable).toBe(task.verb.separable);
      expect(task.prompt).toContain('+');
      expect(task.explanation).toContain(task.prefixEntry.operator);
    }
  });

  it('uses the prefix as the rule id, so mastery is per prefix', () => {
    for (const task of tasks) {
      expect(M.prefixes.map((prefix) => prefix.id)).toContain(task.ruleId);
    }
  });
});

describe('prefix separation', () => {
  const tasks = build('prefix-separate');

  it('blanks the prefix at the end of the clause', () => {
    for (const task of tasks) {
      if (task.kind !== 'prefix-separate') continue;
      expect(task.answer).toBe(task.verb.prefix);
      expect(task.prompt).toMatch(/___/);
      expect(task.prompt).not.toContain(` ${task.verb.prefix}.`);
      expect(task.skillTags).toContain('order.separable-prefix');
    }
  });

  it('only ever uses separable verbs', () => {
    for (const task of build('prefix-separate', { count: 40 })) {
      if (task.kind !== 'prefix-separate') continue;
      expect(task.verb.separable, task.verb.verb).toBe(true);
    }
  });
});

describe('hold-the-stem listening drill', () => {
  const tasks = build('prefix-hold');

  it('gives the whole sentence for TTS and asks for the meaning', () => {
    for (const task of tasks) {
      if (task.kind !== 'prefix-hold') continue;
      expect(task.sentence).toBe(task.verb.example);
      expect(task.answer).toBe(task.verb.meaning);
      expect(task.sentenceEnglish).toBe(task.verb.exampleEnglish);
    }
  });

  it('only uses sentences where the prefix really does arrive last', () => {
    // The whole exercise is that you cannot know the verb until the sentence
    // ends, so a sentence that reveals the verb early would defeat it.
    for (const task of build('prefix-hold', { count: 40 })) {
      if (task.kind !== 'prefix-hold') continue;
      expect(stripFinalPrefix(task.sentence, task.verb.prefix), task.sentence).toBeTruthy();
    }
  });
});

describe('selection behaviour shared by all seven drills', () => {
  const kinds: DrillKind[] = [
    'gender-reflex',
    'compound-gender',
    'compound-build',
    'compound-gloss',
    'prefix-meaning',
    'prefix-separate',
    'prefix-hold',
  ];

  it('never repeats an item within one run', () => {
    for (const kind of kinds) {
      const ids = build(kind).map((task) => task.itemId);
      expect(new Set(ids).size, kind).toBe(ids.length);
    }
  });

  it('is deterministic for a given seed', () => {
    for (const kind of kinds) {
      const a = build(kind).map((task) => task.itemId).join(',');
      const b = build(kind).map((task) => task.itemId).join(',');
      expect(a, kind).toBe(b);
    }
  });

  it('prefers items the learner has not seen', () => {
    const first = build('compound-gender', { count: 5 });
    const seen = new Set(first.map((task) => task.itemId));
    const second = build('compound-gender', { count: 5, seen });
    expect(second.every((task) => !seen.has(task.itemId))).toBe(true);
  });

  it('always tags every task, so nothing lands in the log untagged', () => {
    for (const kind of kinds) {
      for (const task of build(kind)) {
        expect(task.skillTags.length, kind).toBeGreaterThan(0);
        expect(task.ruleId.length, kind).toBeGreaterThan(0);
        expect(task.itemId.length, kind).toBeGreaterThan(0);
      }
    }
  });
});
