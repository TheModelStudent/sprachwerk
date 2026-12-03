import { describe, expect, it } from 'vitest';
import {
  bareKey,
  commonPrefixLength,
  commonSuffixLength,
  foldUmlauts,
  levenshtein,
  looseKey,
  normalizeAnswer,
  strictKey,
  stripUmlauts,
  tokenize,
  words,
} from './normalize';
import { convertPair } from '../components/AnswerInput';

describe('normalizeAnswer', () => {
  it('trims and collapses whitespace', () => {
    expect(normalizeAnswer('  auf    den  ')).toBe('auf den');
  });

  it('normalises typographic characters that a paste can introduce', () => {
    expect(normalizeAnswer('„Haus“')).toBe('"Haus"');
    expect(normalizeAnswer('kann’s')).toBe("kann's");
    expect(normalizeAnswer('E‑Mail')).toBe('E-Mail');
  });

  it('normalises a decomposed umlaut to the composed form', () => {
    expect(normalizeAnswer('Mädchen')).toBe('Mädchen');
  });
});

describe('comparison keys', () => {
  it('folds umlauts in both directions so ae equals ä', () => {
    expect(foldUmlauts('München')).toBe('Muenchen');
    expect(foldUmlauts('Straße')).toBe('Strasse');
    expect(strictKey('München')).toBe(strictKey('Muenchen'));
  });

  it('keeps the initial letter case-sensitive and lowers the rest', () => {
    expect(strictKey('HAUS')).toBe(strictKey('Haus'));
    expect(strictKey('haus')).not.toBe(strictKey('Haus'));
    expect(looseKey('haus')).toBe(looseKey('Haus'));
  });

  it('strips umlauts only in the bare key', () => {
    expect(stripUmlauts('Mädchen')).toBe('Madchen');
    expect(bareKey('Mädchen')).toBe(bareKey('Madchen'));
    expect(looseKey('Mädchen')).not.toBe(looseKey('Madchen'));
    // An already-transliterated answer matched at strict level, so bare must not
    // conflate it further.
    expect(bareKey('Maedchen')).not.toBe(bareKey('Madchen'));
  });

  it('ignores punctuation at the edges but not inside', () => {
    expect(strictKey('kommt.')).toBe(strictKey('kommt'));
    expect(strictKey('E-Mail')).not.toBe(strictKey('EMail'));
  });
});

describe('tokenize', () => {
  it('returns words with offsets and drops punctuation', () => {
    expect(tokenize('Ich helfe dir.')).toEqual([
      { text: 'Ich', start: 0, end: 3 },
      { text: 'helfe', start: 4, end: 9 },
      { text: 'dir', start: 10, end: 13 },
    ]);
  });

  it('keeps hyphenated and apostrophised words whole', () => {
    expect(words('E-Mail')).toEqual(['E-Mail']);
    expect(words("geht's")).toEqual(["geht's"]);
  });

  it('keeps umlauts and ß inside tokens', () => {
    expect(words('Die Straße heißt Müllerweg')).toEqual([
      'Die',
      'Straße',
      'heißt',
      'Müllerweg',
    ]);
  });
});

describe('string metrics', () => {
  it('measures levenshtein distance', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3);
    expect(levenshtein('guten', 'gutem')).toBe(1);
    expect(levenshtein('', 'abc')).toBe(3);
    expect(levenshtein('abc', 'abc')).toBe(0);
  });

  it('measures shared prefixes and suffixes', () => {
    expect(commonPrefixLength('guten', 'gutem')).toBe(4);
    expect(commonSuffixLength('getroffen', 'getreffen')).toBe(4);
    expect(commonPrefixLength('abc', '')).toBe(0);
  });
});

describe('umlaut auto-conversion', () => {
  it('converts the four digraphs', () => {
    expect(convertPair('ae', undefined, true)).toBe('ä');
    expect(convertPair('oe', undefined, true)).toBe('ö');
    expect(convertPair('ue', undefined, true)).toBe('ü');
    expect(convertPair('ss', undefined, true)).toBe('ß');
  });

  it('preserves capitalisation', () => {
    expect(convertPair('Ae', undefined, true)).toBe('Ä');
    expect(convertPair('Ue', undefined, true)).toBe('Ü');
  });

  it('leaves ss alone when the setting is off', () => {
    expect(convertPair('ss', undefined, false)).toBeNull();
    expect(convertPair('ae', undefined, false)).toBe('ä');
  });

  it('does not convert ue after a, e, o or q', () => {
    // Bauer, Feuer / neue, Quelle — otherwise typing these is miserable.
    expect(convertPair('ue', 'a', true)).toBeNull();
    expect(convertPair('ue', 'e', true)).toBeNull();
    expect(convertPair('ue', 'o', true)).toBeNull();
    expect(convertPair('ue', 'q', true)).toBeNull();
    expect(convertPair('ue', 'Q', true)).toBeNull();
    // But still converts in a normal position: m-ü-ssen, gr-ü-n.
    expect(convertPair('ue', 'm', true)).toBe('ü');
  });

  it('ignores anything that is not a digraph', () => {
    expect(convertPair('ab', undefined, true)).toBeNull();
    expect(convertPair('e', undefined, true)).toBeNull();
  });
});
