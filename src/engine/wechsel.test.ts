import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { firstPerson, relationFor, renderMotion, renderRest, thirdPerson } from './wechsel';
import { compileWechselFile, parsePattern, stemVowel, compileVerbFile } from '../content/grammarCompile';
import type { SandboxContainer, SandboxObject, WechselPreposition, WechselVerbPair } from '../types';

const read = (path: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8'));

const WECHSEL = compileWechselFile(read('content/grammar/wechsel.json'));
const VERBS = compileVerbFile(read('content/verbs.json'));

const box = { x: 100, y: 100, width: 100, height: 60 };
const ALL = ['in', 'auf', 'an', 'unter', 'über', 'vor', 'hinter', 'neben', 'zwischen'];

describe('relationFor — reading a preposition off the geometry', () => {
  it('says in when the thing is inside the footprint', () => {
    expect(relationFor({ x: 120, y: 115, width: 30, height: 30 }, box, ALL)).toBe('in');
  });

  it('says auf when the container is a surface rather than a hollow', () => {
    // A table can be sat on but not got into.
    expect(relationFor({ x: 120, y: 115, width: 30, height: 30 }, box, ['auf', 'unter', 'neben'])).toBe('auf');
  });

  it('says unter when the thing is below', () => {
    expect(relationFor({ x: 120, y: 200, width: 30, height: 30 }, box, ALL)).toBe('unter');
  });

  it('says neben when the thing is to the side', () => {
    expect(relationFor({ x: 240, y: 115, width: 30, height: 30 }, box, ALL)).toBe('neben');
    expect(relationFor({ x: 20, y: 115, width: 30, height: 30 }, box, ALL)).toBe('neben');
  });

  it('prefers auf just above a surface and über well above it', () => {
    const justAbove = { x: 120, y: 80, width: 30, height: 30 }; // bottom at 110, gap < 14
    expect(relationFor(justAbove, box, ['auf', 'über'])).toBe('auf');
    const wellAbove = { x: 120, y: 10, width: 30, height: 30 };
    expect(relationFor(wellAbove, box, ['auf', 'über'])).toBe('über');
  });

  it('never returns a preposition the container does not support', () => {
    for (const point of [
      { x: 120, y: 115 },
      { x: 120, y: 200 },
      { x: 240, y: 115 },
      { x: 120, y: 10 },
    ]) {
      const result = relationFor({ ...point, width: 30, height: 30 }, box, ['an', 'vor']);
      expect(['an', 'vor']).toContain(result);
    }
  });
});

describe('verb forms', () => {
  it('builds the ich-form of the motion verb', () => {
    expect(firstPerson('legen')).toBe('lege');
    expect(firstPerson('stellen')).toBe('stelle');
    expect(firstPerson('setzen')).toBe('setze');
    expect(firstPerson('hängen')).toBe('hänge');
  });

  it('builds the er-form of the resting verb, with the -et buffer', () => {
    expect(thirdPerson('liegen')).toBe('liegt');
    expect(thirdPerson('stehen')).toBe('steht');
    expect(thirdPerson('sitzen')).toBe('sitzt');
    expect(thirdPerson('hängen')).toBe('hängt');
    // A stem ending in d or t needs the buffer vowel.
    expect(thirdPerson('reden')).toBe('redet');
  });
});

describe('the two sentences differ in exactly one word', () => {
  const buch: SandboxObject = {
    id: 'buch', noun: 'Buch', gender: 'n', plural: 'Bücher', gloss: 'book',
    verbPair: 'legen-liegen', icon: 'book',
  };
  const schachtel: SandboxContainer = {
    id: 'schachtel', noun: 'Schachtel', gender: 'f', plural: 'Schachteln', gloss: 'box',
    prepositions: ['in'], icon: 'box',
  };
  const inPrep: WechselPreposition = { id: 'in', prep: 'in', gloss: 'in', relation: 'inside' };
  const legen: WechselVerbPair = {
    id: 'legen-liegen', motion: 'legen', rest: 'liegen',
    motionParts: 'legte / gelegt', restParts: 'lag / gelegen',
    gloss: 'to lay / to lie', use: 'flat things',
  };

  it('renders the accusative when something moves', () => {
    const sentence = renderMotion(buch, schachtel, inPrep, legen);
    expect(sentence.text).toBe('Ich lege das Buch in die Schachtel.');
    expect(sentence.case).toBe('acc');
    expect(sentence.question).toBe('wohin?');
    expect(sentence.article).toBe('die');
  });

  it('renders the dative when nothing moves', () => {
    const sentence = renderRest(buch, schachtel, inPrep, legen);
    expect(sentence.text).toBe('Das Buch liegt in der Schachtel.');
    expect(sentence.case).toBe('dat');
    expect(sentence.question).toBe('wo?');
    expect(sentence.article).toBe('der');
  });

  it('capitalises the article that opens the resting sentence', () => {
    // "das Buch liegt…" is a real bug the browser check caught.
    expect(renderRest(buch, schachtel, inPrep, legen).text.startsWith('Das')).toBe(true);
  });

  it('contracts in + das and in + dem', () => {
    const regal: SandboxContainer = { ...schachtel, id: 'regal', noun: 'Regal', gender: 'n' };
    expect(renderMotion(buch, regal, inPrep, legen).text).toContain('ins Regal');
    expect(renderRest(buch, regal, inPrep, legen).text).toContain('im Regal');
  });

  it('uses the motion verb for wohin and the resting verb for wo', () => {
    expect(renderMotion(buch, schachtel, inPrep, legen).verb).toBe('lege');
    expect(renderRest(buch, schachtel, inPrep, legen).verb).toBe('liegt');
  });
});

describe('the sandbox content that ships', () => {
  it('compiles with no errors or warnings', () => {
    expect(WECHSEL.issues).toEqual([]);
  });

  it('covers all nine two-way prepositions', () => {
    expect(WECHSEL.config?.prepositions).toHaveLength(9);
    const ids = WECHSEL.config?.prepositions.map((prep) => prep.id) ?? [];
    for (const required of ALL) expect(ids).toContain(required);
  });

  it('covers all five verb pairs', () => {
    const ids = WECHSEL.config?.verbPairs.map((pair) => pair.id) ?? [];
    for (const required of [
      'legen-liegen', 'stellen-stehen', 'setzen-sitzen', 'hängen-hängen', 'stecken-stecken',
    ]) {
      expect(ids).toContain(required);
    }
  });

  it('makes every preposition reachable from some container', () => {
    const reachable = new Set(WECHSEL.config?.containers.flatMap((c) => c.prepositions) ?? []);
    for (const prep of WECHSEL.config?.prepositions ?? []) {
      expect([...reachable], prep.id).toContain(prep.id);
    }
  });
});

// ---------------------------------------------------------------------------

describe('the ablaut cross-check', () => {
  it('pulls the stem vowel through a prefix', () => {
    expect(stemVowel('beschreiben')).toBe('ei');
    expect(stemVowel('geschrieben')).toBe('ie');
    expect(stemVowel('erschien')).toBe('ie');
  });

  /** Stripping suffixes instead reported scheinen and raten as broken. */
  it('does not mistake a strong preterite ending for a suffix', () => {
    expect(stemVowel('schien')).toBe('ie');
    expect(stemVowel('riet')).toBe('ie');
    expect(stemVowel('blies')).toBe('ie');
  });

  it('takes the first word of a separated preterite', () => {
    expect(stemVowel('lud ein')).toBe('u');
  });

  it('reads a pattern, including alternatives', () => {
    expect(parsePattern('ei – ie – ie')).toEqual([['ei'], ['ie'], ['ie']]);
    expect(parsePattern('a/ä – i – a')).toEqual([['a', 'ä'], ['i'], ['a']]);
  });

  it('returns null for a pattern with no fixed vowel', () => {
    // The x–ie–x class has no infinitive vowel to check against.
    expect(parsePattern('vowel – ie – same vowel')).toBeNull();
  });
});

describe('the verb corpus that ships', () => {
  it('compiles with no errors or warnings', () => {
    expect(VERBS.issues).toEqual([]);
  });

  it('ships roughly 180+ strong verbs', () => {
    expect(VERBS.totalVerbs).toBeGreaterThanOrEqual(180);
  });

  /**
   * The claim the whole ablaut trainer rests on: the class predicts the forms.
   * A verb filed in the wrong class does not teach one wrong form, it
   * undermines the pattern the learner is being asked to trust.
   */
  it('agrees with the vowel pattern of every class it files a verb under', () => {
    expect(VERBS.ablautCheck.checked).toBeGreaterThan(400);
    expect(VERBS.ablautCheck.mismatches).toEqual([]);
    expect(VERBS.ablautCheck.agreed).toBe(VERBS.ablautCheck.checked);
  });

  it('gives every verb an auxiliary', () => {
    for (const cls of VERBS.classes) {
      for (const verb of cls.verbs) {
        expect(['haben', 'sein'], verb.infinitive).toContain(verb.aux);
      }
    }
  });

  it('never lists the same infinitive in two classes', () => {
    const seen = new Set<string>();
    for (const cls of VERBS.classes) {
      for (const verb of cls.verbs) {
        expect(seen.has(verb.infinitive), verb.infinitive).toBe(false);
        seen.add(verb.infinitive);
      }
    }
  });

  it('ships the ~80 verb+preposition pairs and 16+ dative verbs', () => {
    expect(VERBS.valency.length).toBeGreaterThanOrEqual(80);
    expect(VERBS.dativeVerbs.length).toBeGreaterThanOrEqual(16);
  });

  it('never lists a valency verb without its preposition and case', () => {
    for (const pair of VERBS.valency) {
      expect(pair.prep.length, pair.id).toBeGreaterThan(0);
      expect(['nom', 'acc', 'dat', 'gen'], pair.id).toContain(pair.case);
    }
  });
});
