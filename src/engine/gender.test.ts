import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { bareNoun, matchingRules, predictGender, withArticle } from './gender';
import { compileGenderRuleFile } from '../content/factoryCompile';
import type { GenderRule } from '../types';

const RULES: GenderRule[] = compileGenderRuleFile(
  JSON.parse(
    readFileSync(fileURLToPath(new URL('../../content/genderRules.json', import.meta.url)), 'utf8'),
  ),
).rules;

const g = (noun: string, options = {}) => predictGender(noun, RULES, options);

describe('bareNoun', () => {
  it('strips a leading article', () => {
    expect(bareNoun('die Wohnung')).toBe('Wohnung');
    expect(bareNoun('  das Mädchen ')).toBe('Mädchen');
    expect(bareNoun('Wohnung')).toBe('Wohnung');
  });

  it('does not strip a word that merely starts with those letters', () => {
    expect(bareNoun('Dienstag')).toBe('Dienstag');
  });
});

describe('suffix rules', () => {
  it('gets the reliable feminine suffixes right', () => {
    for (const noun of ['Wohnung', 'Freiheit', 'Möglichkeit', 'Freundschaft', 'Nation', 'Qualität']) {
      expect(g(noun).gender, noun).toBe('f');
    }
  });

  it('gets the reliable neuter suffixes right', () => {
    for (const noun of ['Dokument', 'Studium', 'Viertel', 'Museum']) {
      expect(g(noun).gender, noun).toBe('n');
    }
  });

  it('gets the reliable masculine suffixes right', () => {
    for (const noun of ['Kapitalismus', 'Journalist', 'Frühling', 'Ingenieur', 'Motor']) {
      expect(g(noun).gender, noun).toBe('m');
    }
  });

  it('names the rule it used, not just the answer', () => {
    const verdict = g('Wohnung');
    expect(verdict.via).toBe('rule');
    expect(verdict.rule?.pattern).toBe('-ung');
    expect(verdict.reason).toMatch(/-ung/);
    expect(verdict.confidence).toBeCloseTo(0.99);
  });

  it('prefers the more specific suffix', () => {
    // -keit and -heit both end in a rule that -e would also match.
    expect(g('Möglichkeit').rule?.pattern).toBe('-keit');
    expect(g('Garage').rule?.pattern).toBe('-age');
    expect(g('Studium').rule?.pattern).toBe('-ium');
  });
});

describe('the override hierarchy', () => {
  it('makes -chen neuter even when the meaning says otherwise', () => {
    const verdict = g('Mädchen');
    expect(verdict.gender).toBe('n');
    expect(verdict.via).toBe('diminutive');
  });

  it('lets a diminutive beat the compound head', () => {
    // Häuschen is a Haus, and Haus is neuter anyway — but Mädchen is the real
    // test: -chen wins over everything, which is the whole point of the rule.
    const verdict = predictGender('Mädchen', RULES, {
      compoundHead: () => 'Made',
      knownGender: () => 'f',
    });
    expect(verdict.gender).toBe('n');
    expect(verdict.via).toBe('diminutive');
  });

  it('takes the compound head when there is one', () => {
    const verdict = predictGender('Krankenhaus', RULES, {
      compoundHead: (noun) => (noun === 'Krankenhaus' ? 'Haus' : undefined),
      knownGender: (noun) => (noun === 'Haus' ? 'n' : undefined),
    });
    expect(verdict.gender).toBe('n');
    expect(verdict.via).toBe('compound-head');
    expect(verdict.head).toBe('Haus');
    expect(verdict.reason).toMatch(/head is Haus/);
  });

  it('recurses so a compound head explained by a suffix still gets a rule', () => {
    const verdict = predictGender('Geschwindigkeitsbegrenzung', RULES, {
      compoundHead: (noun) =>
        noun === 'Geschwindigkeitsbegrenzung' ? 'Begrenzung' : undefined,
    });
    expect(verdict.gender).toBe('f');
    expect(verdict.via).toBe('compound-head');
    expect(verdict.reason).toMatch(/-ung/);
  });

  it('puts a listed exception above its own rule', () => {
    for (const [noun, gender] of [
      ['Mutter', 'f'],
      ['Wasser', 'n'],
      ['Fenster', 'n'],
      ['Name', 'm'],
      ['Auge', 'n'],
      ['Bier', 'n'],
      ['Erlaubnis', 'f'],
    ] as const) {
      const verdict = g(noun);
      expect(verdict.gender, noun).toBe(gender);
      expect(verdict.via, noun).toBe('exception');
      expect(verdict.confidence, noun).toBe(1);
    }
  });
});

describe('semantic rules', () => {
  it('knows days, months, seasons and compass points are masculine', () => {
    for (const noun of ['Montag', 'Januar', 'Sommer', 'Norden']) {
      expect(g(noun).gender, noun).toBe('m');
    }
  });

  it('knows a nominalised infinitive is neuter', () => {
    expect(g('Essen').gender).toBe('n');
    expect(g('Schwimmen').gender).toBe('n');
  });

  it('knows the weather is masculine, but not the exceptions to it', () => {
    expect(g('Regen').gender).toBe('m');
    expect(g('Schnee').gender).toBe('m');
    expect(g('Gewitter').gender).toBe('n');
    expect(g('Gewitter').via).toBe('exception');
  });

  it('knows alcohol is masculine except beer', () => {
    expect(g('Wein').gender).toBe('m');
    expect(g('Bier').gender).toBe('n');
  });
});

describe('anti-patterns', () => {
  it('does not let the agent -in claim words merely ending in -ein', () => {
    // Without blockedBy this returns feminine, and every -schein compound in
    // the corpus inherits the mistake.
    expect(g('Schein').gender).not.toBe('f');
    expect(g('Wein').gender).toBe('m');
  });

  it('does not let the Latin -um claim der Raum', () => {
    expect(g('Raum').gender).not.toBe('n');
  });
});

describe('when nothing applies', () => {
  it('says so instead of guessing', () => {
    const verdict = g('Schuh');
    expect(verdict.gender).toBeNull();
    expect(verdict.via).toBe('unknown');
    expect(verdict.reason).toMatch(/learned with its article/);
  });

  it('falls back to a gender the corpus already knows', () => {
    const verdict = predictGender('Schuh', RULES, { knownGender: () => 'm' });
    expect(verdict.gender).toBe('m');
    expect(verdict.via).toBe('known');
  });

  it('handles empty input', () => {
    expect(g('').gender).toBeNull();
  });

  it('never loops on a self-referential compound', () => {
    const verdict = predictGender('Ding', RULES, { compoundHead: () => 'Ding' });
    expect(verdict).toBeTruthy();
  });
});

describe('helpers', () => {
  it('lists every matching rule, most specific first', () => {
    // Garage matches both -age and the generic -e; the specific one must lead.
    const rules = matchingRules('Garage', RULES);
    expect(rules[0]?.pattern).toBe('-age');
    expect(rules.map((rule) => rule.pattern)).toContain('-e');
  });

  it('writes a noun with its article', () => {
    expect(withArticle('Wohnung', 'f')).toBe('die Wohnung');
    expect(withArticle('die Wohnung', 'f')).toBe('die Wohnung');
  });
});

describe('the rule set that actually ships', () => {
  it('predicts every one of its own examples correctly', () => {
    // If a rule cannot get its own examples right, the drill will teach a lie.
    for (const rule of RULES) {
      for (const example of rule.examples) {
        const verdict = g(example);
        expect(verdict.gender, `${rule.id}: ${example}`).toBe(rule.gender);
      }
    }
  });

  it('predicts every listed exception correctly', () => {
    for (const rule of RULES) {
      for (const exception of rule.exceptions) {
        expect(g(exception.word).gender, exception.word).toBe(exception.gender);
      }
    }
  });

  it('covers all three genders', () => {
    const genders = new Set(RULES.map((rule) => rule.gender));
    expect(genders).toEqual(new Set(['m', 'f', 'n']));
  });

  it('keeps diminutives at the top of the priority order', () => {
    const top = Math.max(...RULES.map((rule) => rule.priority));
    const diminutives = RULES.filter((rule) => rule.id.startsWith('dim-'));
    expect(diminutives).toHaveLength(2);
    for (const rule of diminutives) expect(rule.priority).toBe(top);
  });
});
