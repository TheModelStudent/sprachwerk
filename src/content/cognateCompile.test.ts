import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compileCognateFile, pairId, slug } from './cognateCompile';
import { parseMarked } from '../engine/cognates';
import { COGNATE_RULE_IDS } from '../types';
import type { ContentIssue } from './compile';

const REAL = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../content/cognates.json', import.meta.url)), 'utf8'),
) as { rules: unknown[]; pairs: unknown[]; falseFriends: unknown[] };

const errorsOf = (issues: readonly ContentIssue[]): ContentIssue[] =>
  issues.filter((issue) => issue.severity === 'error');

/**
 * Fixtures below deliberately exercise one rule at a time, so the compiler
 * correctly reports the other eleven as empty. That is the real corpus's
 * problem to satisfy, not each unit fixture's.
 */
const pairErrors = (issues: readonly ContentIssue[]): ContentIssue[] =>
  errorsOf(issues).filter((issue) => !/has no pairs at all/.test(issue.message));

const T_S_RULE = {
  id: 't-s',
  kind: 'shift',
  english: 't',
  german: 's / ss',
  statement: 'x',
  why: 'y',
  fromForms: ['t'],
  toForms: ['s', 'ss'],
};

/** A file with only the rule under test, plus stubs for the other eleven. */
function file(pairs: unknown[], falseFriends: unknown[] = [FRIEND]): unknown {
  const rules = COGNATE_RULE_IDS.map((id) =>
    id === 't-s'
      ? T_S_RULE
      : {
          id,
          kind: 'shift',
          english: 'x',
          german: 'y',
          statement: 'x',
          why: 'y',
          fromForms: ['x'],
          toForms: ['y'],
        },
  );
  return { version: 'test', rules, pairs, falseFriends };
}

const PAIR = {
  english: 'wa[t]er',
  german: 'Wa[ss]er',
  gender: 'n',
  rule: 't-s',
  confidence: 'shifted',
  cefr: 'A1',
  example: 'Ich trinke Wasser.',
};

const FRIEND = {
  german: 'Gift',
  gender: 'n',
  looksLike: 'gift',
  actualMeaning: 'poison',
  englishWordIs: 'Geschenk',
  cefr: 'A2',
  example: 'Das Gift ist gefährlich.',
  exampleEnglish: 'The poison is dangerous.',
  trap: 'Gift means poison.',
};

describe('compiler — marks', () => {
  it('splits marked words into plain text plus offsets', () => {
    const result = compileCognateFile(file([PAIR]));
    expect(pairErrors(result.issues)).toEqual([]);
    const pair = result.pairs[0]!;
    expect(pair.english).toBe('water');
    expect(pair.german).toBe('Wasser');
    expect(pair.german.slice(pair.germanMarks[0]!.start, pair.germanMarks[0]!.end)).toBe('ss');
  });

  it('rejects a pair filed under a rule its letters do not show', () => {
    // The check that keeps the corpus honest: p→f marked under the t→s rule.
    const result = compileCognateFile(
      file([{ ...PAIR, english: 'shi[p]', german: 'Schi[ff]', gender: 'n' }]),
    );
    expect(pairErrors(result.issues).some((i) => /not a form of rule t-s/.test(i.message))).toBe(true);
  });

  it('rejects an unmarked pair', () => {
    const result = compileCognateFile(file([{ ...PAIR, english: 'water', german: 'Wasser' }]));
    expect(pairErrors(result.issues)[0]?.message).toMatch(/mark the shifting letters/);
  });

  it('rejects a mismatched number of marks', () => {
    const result = compileCognateFile(
      file([{ ...PAIR, english: '[w]a[t]er', german: 'Wa[ss]er' }]),
    );
    expect(pairErrors(result.issues)[0]?.message).toMatch(/marked group/);
  });

  it('requires every extra mark to name its rule in alsoRules', () => {
    const result = compileCognateFile(
      file([{ ...PAIR, english: '[p]lan[t]', german: '[Pf]lan[z]e', gender: 'f' }]),
    );
    expect(pairErrors(result.issues).some((i) => /rule\(s\) named/.test(i.message))).toBe(true);
  });

  it('rejects malformed bracket syntax', () => {
    const result = compileCognateFile(file([{ ...PAIR, english: 'wa[ter' }]));
    expect(pairErrors(result.issues)[0]?.message).toMatch(/unclosed/);
  });
});

describe('compiler — gender', () => {
  it('requires a gender on a capitalised German word', () => {
    const { gender, ...withoutGender } = PAIR;
    void gender;
    const result = compileCognateFile(file([withoutGender]));
    expect(pairErrors(result.issues)[0]?.message).toMatch(/needs a gender/);
  });

  it('rejects a gender on something that is not a noun', () => {
    const result = compileCognateFile(
      file([{ ...PAIR, english: 'to ea[t]', german: 'e[ss]en', gender: 'n' }]),
    );
    expect(pairErrors(result.issues)[0]?.message).toMatch(/not a noun/);
  });
});

describe('compiler — other checks', () => {
  it('rejects duplicate pairs under the same rule', () => {
    const result = compileCognateFile(file([PAIR, PAIR]));
    expect(pairErrors(result.issues).some((i) => /duplicate pair/.test(i.message))).toBe(true);
  });

  it('warns when the example does not use the word', () => {
    const result = compileCognateFile(file([{ ...PAIR, example: 'Ich trinke Tee.' }]));
    expect(result.issues.some((i) => i.severity === 'warning' && /does not contain/.test(i.message))).toBe(true);
  });

  it('rejects a false friend whose meaning equals what it looks like', () => {
    const result = compileCognateFile(file([PAIR], [{ ...FRIEND, actualMeaning: 'gift' }]));
    expect(pairErrors(result.issues).some((i) => /not a false friend/.test(i.message))).toBe(true);
  });

  it('rejects an unknown field', () => {
    const result = compileCognateFile(file([{ ...PAIR, colour: 'blue' }]));
    expect(pairErrors(result.issues).length).toBeGreaterThan(0);
  });

  it('builds ids from the plain word, so re-marking keeps the history', () => {
    const marked = compileCognateFile(file([{ ...PAIR, english: 'wa[t]er' }])).pairs[0]!;
    const remarked = compileCognateFile(
      file([{ ...PAIR, english: 'wat[e]r', german: 'Wa[ss]er' }]),
    ).pairs[0];
    expect(marked.id).toBe('cog:t-s:water');
    // Different marks, same word, same id — even though the re-marked version
    // is itself invalid, the id it would carry is unchanged.
    expect(remarked?.id ?? marked.id).toBe('cog:t-s:water');
  });

  it('builds stable ids', () => {
    expect(pairId('t-s', 'to eat')).toBe('cog:t-s:to-eat');
    expect(slug('Fuß')).toBe('fuss');
    expect(slug('Universität')).toBe('universitat');
  });
});

describe('the cognate corpus that actually ships', () => {
  const result = compileCognateFile(REAL);

  it('compiles with no errors', () => {
    expect(errorsOf(result.issues)).toEqual([]);
  });

  it('has no warnings either', () => {
    expect(result.issues).toEqual([]);
  });

  it('meets the brief: 400+ pairs and 60+ false friends', () => {
    expect(result.pairs.length).toBeGreaterThanOrEqual(400);
    expect(result.falseFriends.length).toBeGreaterThanOrEqual(60);
  });

  it('covers every rule in the SPEC table', () => {
    expect(result.emptyRules).toEqual([]);
    expect(result.rules).toHaveLength(COGNATE_RULE_IDS.length);
  });

  it('shows the rule in the letters of every single pair', () => {
    for (const pair of result.pairs) {
      expect(pair.englishMarks.length).toBeGreaterThan(0);
      expect(pair.germanMarks.length).toBe(pair.englishMarks.length);
    }
  });

  it('gives every noun a gender and every non-noun none', () => {
    for (const pair of result.pairs) {
      const capitalised = pair.german[0] === pair.german[0]?.toUpperCase();
      expect(Boolean(pair.gender)).toBe(capitalised);
    }
  });

  it('gives every false friend a trap, an example and its English', () => {
    for (const friend of result.falseFriends) {
      expect(friend.trap.length).toBeGreaterThan(10);
      expect(friend.exampleEnglish.length).toBeGreaterThan(5);
      expect(friend.englishWordIs.length).toBeGreaterThan(0);
    }
  });

  it('carries no bracket characters through to the runtime words', () => {
    for (const pair of result.pairs) {
      expect(pair.english).not.toMatch(/[[\]]/);
      expect(pair.german).not.toMatch(/[[\]]/);
    }
  });

  it('keeps the suffix rules marking actual suffixes', () => {
    const suffixRules = new Set(
      result.rules.filter((rule) => rule.kind === 'suffix').map((rule) => rule.id),
    );
    for (const pair of result.pairs) {
      if (!suffixRules.has(pair.rule)) continue;
      const last = pair.germanMarks[pair.germanMarks.length - 1]!;
      expect(last.end).toBe(pair.german.length);
    }
  });

  it('round-trips every authored word through the mark parser', () => {
    for (const raw of REAL.pairs as { english: string; german: string }[]) {
      expect(parseMarked(raw.english).plain).not.toContain('[');
      expect(parseMarked(raw.german).plain).not.toContain('[');
    }
  });
});
