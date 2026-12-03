import { describe, expect, it } from 'vitest';
import { grade } from './grader';
import type { SkillTag } from '../types';

const tags = (...values: SkillTag[]): SkillTag[] => values;

describe('grader — acceptance', () => {
  it('accepts an exact match', () => {
    const result = grade({ expected: 'meinem', actual: 'meinem' });
    expect(result.verdict).toBe('correct');
    expect(result.diffKind).toBeUndefined();
    expect(result.note).toBeUndefined();
  });

  it('trims and collapses whitespace', () => {
    const result = grade({ expected: 'auf den', actual: '  auf   den  ' });
    expect(result.verdict).toBe('correct');
  });

  it('ignores case on non-initial letters but not on the first one', () => {
    expect(grade({ expected: 'meinem', actual: 'meineM' }).verdict).toBe('correct');
    expect(grade({ expected: 'Haus', actual: 'HAUS' }).verdict).toBe('correct');
    // The initial letter IS significant: German capitalises nouns.
    expect(grade({ expected: 'Haus', actual: 'haus' }).verdict).toBe('near-miss');
  });

  it('treats ae/oe/ue/ss as equivalent to ä/ö/ü/ß', () => {
    expect(grade({ expected: 'München', actual: 'Muenchen' }).verdict).toBe('correct');
    expect(grade({ expected: 'Mädchen', actual: 'Maedchen' }).verdict).toBe('correct');
    expect(grade({ expected: 'schön', actual: 'schoen' }).verdict).toBe('correct');
    expect(grade({ expected: 'Fuß', actual: 'Fuss' }).verdict).toBe('correct');
    expect(grade({ expected: 'Straße', actual: 'Strasse' }).verdict).toBe('correct');
    // And in the other direction.
    expect(grade({ expected: 'Fuss', actual: 'Fuß' }).verdict).toBe('correct');
  });

  it('notes when a transliteration was accepted, and stays quiet otherwise', () => {
    expect(grade({ expected: 'München', actual: 'Muenchen' }).note).toContain('München');
    expect(grade({ expected: 'München', actual: 'München' }).note).toBeUndefined();
  });

  it('ignores punctuation at the edges of the answer', () => {
    expect(grade({ expected: 'kommt', actual: 'kommt.' }).verdict).toBe('correct');
  });
});

describe('grader — near-misses', () => {
  it('flags a missing umlaut as almost, not wrong', () => {
    const result = grade({ expected: 'Mädchen', actual: 'Madchen' });
    expect(result.verdict).toBe('near-miss');
    expect(result.diffKind).toBe('spelling');
    expect(result.message).toMatch(/almost/i);
    expect(result.message).toContain('Mädchen');
  });

  it('flags a capitalisation slip as almost', () => {
    const result = grade({ expected: 'Lesen', actual: 'lesen' });
    expect(result.verdict).toBe('near-miss');
    expect(result.diffKind).toBe('spelling');
    expect(result.message).toMatch(/capitalisation/i);
  });

  it('flags a single wrong ending as almost and says what it should be', () => {
    const result = grade({
      expected: 'guten',
      actual: 'gutem',
      skillTags: tags('adj.weak'),
    });
    expect(result.verdict).toBe('near-miss');
    expect(result.diffKind).toBe('ending');
    expect(result.message).toContain('gutem');
    expect(result.message).toContain('guten');
    expect(result.message).toMatch(/because/);
  });

  it('uses the hand-authored reason verbatim when the content supplies one', () => {
    const result = grade({
      expected: 'meinem',
      actual: 'meinen',
      skillTags: tags('case.dat.after-verb'),
      why: 'helfen takes the dative and never has an accusative object',
    });
    expect(result.message).toContain('helfen takes the dative');
  });

  it('falls back to the skill-tag mechanism when there is no authored reason', () => {
    const result = grade({
      expected: 'auf den',
      actual: 'auf dem',
      skillTags: tags('case.wechselprep.wohin'),
    });
    expect(result.message).toMatch(/wohin/);
  });

  it('treats a one-character typo as a near-miss, not a wrong word', () => {
    const result = grade({ expected: 'geschrieben', actual: 'gescrieben' });
    expect(result.verdict).toBe('near-miss');
    expect(result.diffKind).toBe('spelling');
  });
});

describe('grader — diffKind classification', () => {
  it('calls acc/dat confusion a case (ending) error, not a gender error', () => {
    // The classic Wechselpräposition mistake. `den` can be plural dative, so a
    // naive classifier reports "gender" here and sends the learner to the wrong
    // drill.
    const result = grade({
      expected: 'auf den',
      actual: 'auf dem',
      skillTags: tags('case.wechselprep.wohin'),
    });
    expect(result.diffKind).toBe('ending');
  });

  it('calls a genuine gender mix-up a gender error', () => {
    expect(grade({ expected: 'einen', actual: 'eine' }).diffKind).toBe('gender');
    expect(grade({ expected: 'einem', actual: 'einer' }).diffKind).toBe('gender');
    expect(grade({ expected: 'ihn', actual: 'sie' }).diffKind).toBe('gender');
  });

  it('calls pronoun case confusion an ending error', () => {
    expect(grade({ expected: 'mir', actual: 'mich' }).diffKind).toBe('ending');
    expect(grade({ expected: 'ihm', actual: 'ihn' }).diffKind).toBe('ending');
  });

  it('calls a different possessive a lexical error, not a declension error', () => {
    expect(grade({ expected: 'meinem', actual: 'einem' }).diffKind).toBe('lexical');
    expect(grade({ expected: 'mir', actual: 'dir' }).diffKind).toBe('lexical');
  });

  it('detects word order when the tokens match but the sequence does not', () => {
    const result = grade({
      expected: 'es ihm',
      actual: 'ihm es',
      skillTags: tags('case.dat.after-verb'),
    });
    expect(result.diffKind).toBe('wordorder');
    expect(result.verdict).toBe('incorrect');
    expect(result.message).toMatch(/order/i);
  });

  it('detects an omitted word', () => {
    const result = grade({ expected: 'auf den', actual: 'den' });
    expect(result.diffKind).toBe('omission');
    expect(result.message).toContain('auf');
  });

  it('detects an added word', () => {
    const result = grade({ expected: 'den', actual: 'auf den' });
    expect(result.diffKind).toBe('lexical');
    expect(result.message).toContain('auf');
  });

  it('treats an empty answer as an omission, not a wrong word', () => {
    const result = grade({ expected: 'meinem', actual: '   ' });
    expect(result.verdict).toBe('incorrect');
    expect(result.diffKind).toBe('omission');
  });

  it('calls a completely different word lexical', () => {
    expect(grade({ expected: 'über', actual: 'auf' }).diffKind).toBe('lexical');
    expect(grade({ expected: 'hätte', actual: 'wäre' }).diffKind).toBe('lexical');
  });

  it('recognises an umlauting plural as a form error when the card tests plurals', () => {
    const withTag = grade({
      expected: 'Häuser',
      actual: 'Hauser',
      skillTags: tags('plural.formation'),
    });
    // Bare-vowel match: this is the umlaut path, and it is a near-miss.
    expect(withTag.verdict).toBe('near-miss');

    const ablaut = grade({
      expected: 'getroffen',
      actual: 'getreffen',
      skillTags: tags('verb.strong-ablaut'),
    });
    expect(ablaut.diffKind).toBe('ending');
  });

  it('does not use the stem-change escape hatch on unrelated cards', () => {
    // Same pair, no ablaut tag: one swapped vowel is just a spelling slip, and
    // the error log should not claim the learner has an ablaut problem.
    const result = grade({
      expected: 'getroffen',
      actual: 'getreffen',
      skillTags: tags('order.v2'),
    });
    expect(result.diffKind).toBe('spelling');
  });
});

describe('grader — diffs for the UI', () => {
  it('produces a token diff that isolates the wrong word', () => {
    const result = grade({ expected: 'auf den', actual: 'auf dem' });
    const changed = result.tokenDiff.filter((op) => op.type !== 'equal');
    expect(changed).toHaveLength(1);
    expect(changed[0]?.expected).toEqual(['den']);
    expect(changed[0]?.actual).toEqual(['dem']);
  });

  it('produces a character diff that reconstructs both strings', () => {
    const result = grade({ expected: 'meinem', actual: 'meinen' });
    expect(result.charDiff.map((span) => span.expected).join('')).toBe('meinem');
    expect(result.charDiff.map((span) => span.actual).join('')).toBe('meinen');
  });

  it('carries the skill tags through to the result for the error log', () => {
    const result = grade({
      expected: 'mir',
      actual: 'mich',
      skillTags: tags('case.dat.after-verb', 'gender.assignment'),
    });
    expect(result.skillTags).toEqual(['case.dat.after-verb', 'gender.assignment']);
  });
});
