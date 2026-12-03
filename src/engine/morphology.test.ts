import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildDecomposer,
  buildHeadGenderIndex,
  buildMatrix,
  headWord,
  joinParts,
  linkersOf,
  meaningfulParts,
  stressedForm,
  stressPairs,
  stripFinalPrefix,
} from './morphology';
import { compileGenderRuleFile, compileMorphologyFile } from '../content/factoryCompile';
import { predictGender } from './gender';

const read = (name: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../content/${name}`, import.meta.url)), 'utf8'));

const RULES = compileGenderRuleFile(read('genderRules.json')).rules;
const M = compileMorphologyFile(read('morphology.json'), RULES);
const decompose = buildDecomposer(M.compounds);

describe('decomposition', () => {
  it('splits a compound into its parts and finds the head last', () => {
    const compound = decompose('Handschuh')!;
    expect(compound.parts.map((part) => part.text)).toEqual(['Hand', 'Schuh']);
    expect(headWord(compound)).toBe('Schuh');
    expect(compound.headIndex).toBe(compound.parts.length - 1);
  });

  it('keeps the Fugen linker as its own meaningless part', () => {
    const compound = decompose('Arbeitsplatz')!;
    expect(compound.parts.map((part) => part.type)).toEqual(['stem', 'linker', 'stem']);
    expect(linkersOf(compound)).toEqual(['s']);
    // The linker carries no gloss, because it carries no meaning.
    expect(compound.parts[1]?.gloss).toBeUndefined();
    expect(meaningfulParts(compound)).toHaveLength(2);
  });

  it('builds the literal gloss from the parts, head last', () => {
    const compound = decompose('Geschwindigkeitsbegrenzung')!;
    expect(compound.literal).toBe('speed-limitation');
    expect(compound.meaning).toBe('speed limit');
    expect(headWord(compound)).toBe('Begrenzung');
    expect(compound.gender).toBe('f');
  });

  it('treats a derivation suffix as the head', () => {
    const compound = decompose('Geschwindigkeit')!;
    const head = compound.parts[compound.headIndex]!;
    expect(head.type).toBe('suffix');
    expect(head.text).toBe('-keit');
  });

  it('is case-insensitive on lookup and returns nothing for an unknown word', () => {
    expect(decompose('handschuh')).toBeTruthy();
    expect(decompose('Quatschwort')).toBeUndefined();
  });

  it('reassembles every compound from its own parts', () => {
    for (const compound of M.compounds) {
      expect(joinParts(compound.parts), compound.word).toBe(compound.word);
    }
  });
});

describe('head gender index', () => {
  const index = buildHeadGenderIndex(M.compounds);

  it('learns a head gender from the compounds that use it', () => {
    // Nothing states das Haus anywhere; the corpus infers it from every
    // -haus compound agreeing.
    expect(index.get('haus')).toBe('n');
    expect(index.get('zimmer')).toBe('n');
    expect(index.get('platz')).toBe('m');
    expect(index.get('karte')).toBe('f');
  });

  it('lets the gender engine explain a compound end to end', () => {
    const verdict = predictGender('Krankenhaus', RULES, {
      compoundHead: (noun) => {
        const compound = decompose(noun);
        const head = compound?.parts[compound.headIndex];
        return head?.type === 'stem' ? head.text : undefined;
      },
      knownGender: (noun) => index.get(noun.toLowerCase()),
    });
    expect(verdict.gender).toBe('n');
    expect(verdict.via).toBe('compound-head');
  });

  it('refuses to guess when the compounds disagree', () => {
    const disagreeing = buildHeadGenderIndex([
      { ...M.compounds[0]!, word: 'Aaa', gender: 'm' },
      { ...M.compounds[0]!, word: 'Bbb', gender: 'f' },
    ]);
    expect(disagreeing.size).toBe(0);
  });
});

describe('the prefix matrix', () => {
  const axis = M.stems.filter((stem) => stem.axis);
  const matrix = buildMatrix(M.prefixes, axis, M.prefixVerbs);

  it('has one row per prefix and one column per axis stem', () => {
    expect(matrix).toHaveLength(M.prefixes.length);
    for (const row of matrix) expect(row).toHaveLength(axis.length);
  });

  it('leaves impossible combinations empty rather than inventing them', () => {
    const empty = matrix.flat().filter((cell) => cell.verbs.length === 0);
    expect(empty.length).toBeGreaterThan(0);
    // zer- + hören is not a German verb.
    const cell = matrix
      .flat()
      .find((entry) => entry.prefix === 'zer' && entry.stem === 'hören');
    expect(cell?.verbs).toEqual([]);
  });

  it('fills the cells it does have with real verbs', () => {
    const cell = matrix.flat().find((entry) => entry.prefix === 'ver' && entry.stem === 'stehen');
    expect(cell?.verbs[0]?.verb).toBe('verstehen');
    expect(cell?.verbs[0]?.separable).toBe(false);
  });
});

describe('stress pairs — the both-way prefixes', () => {
  const pairs = stressPairs(M.prefixVerbs);

  it('finds the minimal pairs where only the stress differs', () => {
    expect(pairs.length).toBeGreaterThanOrEqual(6);
    for (const pair of pairs) {
      expect(new Set(pair.map((verb) => verb.verb)).size).toBe(1);
      expect(new Set(pair.map((verb) => verb.separable)).size).toBe(2);
    }
  });

  it('includes the canonical übersetzen pair from the spec', () => {
    const pair = pairs.find((group) => group[0]?.verb === 'übersetzen');
    expect(pair).toBeTruthy();
    const separable = pair!.find((verb) => verb.separable)!;
    const inseparable = pair!.find((verb) => !verb.separable)!;
    expect(separable.meaning).toMatch(/ferry/);
    expect(inseparable.meaning).toMatch(/translate/);
    expect(separable.stress).toBe('prefix');
    expect(inseparable.stress).toBe('stem');
  });

  it('splits a verb for stress rendering', () => {
    const ferry = M.prefixVerbs.find((verb) => verb.verb === 'übersetzen' && verb.separable)!;
    const translate = M.prefixVerbs.find((verb) => verb.verb === 'übersetzen' && !verb.separable)!;
    expect(stressedForm(ferry)).toEqual({ prefix: 'über', rest: 'setzen', stressed: 'prefix' });
    expect(stressedForm(translate)).toEqual({ prefix: 'über', rest: 'setzen', stressed: 'stem' });
  });

  it('defaults the stress from separability when it is not stated', () => {
    const plain = M.prefixVerbs.find((verb) => verb.prefix === 'ver')!;
    expect(stressedForm(plain).stressed).toBe('stem');
  });
});

describe('stripFinalPrefix', () => {
  it('removes the separated prefix and keeps the punctuation', () => {
    expect(stripFinalPrefix('Der Zug fährt in zehn Minuten ab.', 'ab')).toEqual({
      stem: 'Der Zug fährt in zehn Minuten',
      punctuation: '.',
    });
    expect(stripFinalPrefix('Kommst du heute Abend mit?', 'mit')?.punctuation).toBe('?');
  });

  it('returns nothing when the prefix is not actually separated', () => {
    expect(stripFinalPrefix('Ich will dich morgen anrufen.', 'an')).toBeUndefined();
  });
});

describe('the morphology corpus that ships', () => {
  it('compiles with no errors', () => {
    expect(M.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
  });

  it('has no warnings either', () => {
    expect(M.issues).toEqual([]);
  });

  it('meets the brief: 300+ compounds', () => {
    expect(M.compounds.length).toBeGreaterThanOrEqual(300);
  });

  it('covers every prefix named in the spec with 6+ verbs each', () => {
    const wanted = ['ver','be','er','ent','zer','miss','auf','an','aus','mit','nach','vor','zu','ab','über','um','durch'];
    for (const id of wanted) {
      expect(M.prefixes.map((p) => p.id), id).toContain(id);
      expect(M.verbsByPrefix[id] ?? 0, id).toBeGreaterThanOrEqual(6);
    }
  });

  it('gives every separable verb an example with the prefix at the clause end', () => {
    for (const verb of M.prefixVerbs) {
      if (!verb.separable) continue;
      expect(stripFinalPrefix(verb.example, verb.prefix), verb.verb).toBeTruthy();
    }
  });

  it('agrees with the gender engine wherever the rules can decide', () => {
    expect(M.genderCheck.agreed).toBe(M.genderCheck.derivable);
    expect(M.genderCheck.derivable).toBeGreaterThan(100);
  });

  it('is weighted toward B1/B2 as the brief asks', () => {
    const upper = M.compounds.filter((c) => c.cefr === 'B1' || c.cefr === 'B2').length;
    expect(upper / M.compounds.length).toBeGreaterThan(0.5);
  });
});
