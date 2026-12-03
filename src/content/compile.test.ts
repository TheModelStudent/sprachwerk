import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  compileSentenceFile,
  findWordBoundaryOccurrences,
  hasErrors,
  type ContentIssue,
} from './compile';

const REAL_CONTENT = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../content/sentences.json', import.meta.url)), 'utf8'),
) as unknown;

function file(sentences: unknown[]): unknown {
  return { version: 'test', sentences };
}

const VALID = {
  id: 's001',
  de: 'Ich helfe meinem Bruder bei den Hausaufgaben.',
  en: "I'm helping my brother with his homework.",
  cefr: 'A2',
  grammarTags: ['case.dat.after-verb'],
  clozeTargets: [{ text: 'meinem', tests: ['case.dat.after-verb'] }],
};

const errorsOf = (issues: readonly ContentIssue[]): ContentIssue[] =>
  issues.filter((issue) => issue.severity === 'error');

describe('word-boundary matching', () => {
  it('does not match a target inside a larger word', () => {
    expect(findWordBoundaryOccurrences('Ich komme wieder mit.', 'der')).toEqual([]);
    expect(findWordBoundaryOccurrences('Der Zug ist weg.', 'Zug')).toEqual([4]);
  });

  it('finds every standalone occurrence', () => {
    expect(findWordBoundaryOccurrences('das Buch und das Heft', 'das')).toEqual([0, 13]);
  });

  it('handles multi-word targets', () => {
    expect(findWordBoundaryOccurrences('Leg es auf den Tisch.', 'auf den')).toEqual([7]);
  });
});

describe('compiler — offsets', () => {
  it('resolves text to offsets that slice back to the same string', () => {
    const result = compileSentenceFile(file([VALID]));
    expect(errorsOf(result.issues)).toEqual([]);
    const sentence = result.sentences[0]!;
    const target = sentence.clozeTargets[0]!;
    expect(sentence.de.slice(target.start, target.end)).toBe('meinem');
    expect(target.text).toBe('meinem');
  });

  it('requires an occurrence when the target is ambiguous', () => {
    const result = compileSentenceFile(
      file([
        {
          ...VALID,
          de: 'Ich hänge das Bild über das Sofa.',
          clozeTargets: [{ text: 'das', tests: ['case.wechselprep.wohin'] }],
          grammarTags: ['case.wechselprep.wohin'],
        },
      ]),
    );
    expect(errorsOf(result.issues)[0]?.message).toMatch(/occurs 2 times/);
  });

  it('uses the requested occurrence', () => {
    const result = compileSentenceFile(
      file([
        {
          ...VALID,
          de: 'Ich hänge das Bild über das Sofa.',
          clozeTargets: [
            { text: 'das', occurrence: 2, tests: ['case.wechselprep.wohin'] },
          ],
          grammarTags: ['case.wechselprep.wohin'],
        },
      ]),
    );
    expect(errorsOf(result.issues)).toEqual([]);
    const sentence = result.sentences[0]!;
    const target = sentence.clozeTargets[0]!;
    // The second "das" — the one after "über", not the one after "hänge".
    expect(target.start).toBe(sentence.de.lastIndexOf('das'));
    expect(sentence.de.slice(target.start - 5, target.end)).toBe('über das');
  });

  it('rejects an occurrence beyond what exists', () => {
    const result = compileSentenceFile(
      file([{ ...VALID, clozeTargets: [{ text: 'meinem', occurrence: 3, tests: ['case.gen'] }] }]),
    );
    expect(errorsOf(result.issues)[0]?.message).toMatch(/occurs only 1/);
  });

  it('rejects a target that only appears inside a larger word', () => {
    const result = compileSentenceFile(
      file([
        {
          ...VALID,
          de: 'Ich komme wieder mit.',
          clozeTargets: [{ text: 'der', tests: ['gender.assignment'] }],
          grammarTags: ['gender.assignment'],
        },
      ]),
    );
    expect(errorsOf(result.issues)[0]?.message).toMatch(/whole words/);
  });

  it('rejects a target that is not in the sentence at all', () => {
    const result = compileSentenceFile(
      file([{ ...VALID, clozeTargets: [{ text: 'Katze', tests: ['gender.assignment'] }] }]),
    );
    expect(errorsOf(result.issues)[0]?.message).toMatch(/does not occur/);
  });

  it('rejects overlapping targets', () => {
    const result = compileSentenceFile(
      file([
        {
          ...VALID,
          de: 'Leg das Buch auf den Tisch.',
          grammarTags: ['case.wechselprep.wohin'],
          clozeTargets: [
            { text: 'auf den', tests: ['case.wechselprep.wohin'] },
            { text: 'den', tests: ['case.wechselprep.wohin'] },
          ],
        },
      ]),
    );
    expect(errorsOf(result.issues)[0]?.message).toMatch(/overlaps/);
  });
});

describe('compiler — schema', () => {
  it('rejects an unknown field rather than ignoring it', () => {
    const result = compileSentenceFile(file([{ ...VALID, sentance: 'typo' }]));
    expect(hasErrors(result.issues)).toBe(true);
  });

  it('rejects an unknown skill tag', () => {
    const result = compileSentenceFile(file([{ ...VALID, grammarTags: ['case.nonsense'] }]));
    expect(hasErrors(result.issues)).toBe(true);
  });

  it('rejects a sentence with no cloze targets', () => {
    const result = compileSentenceFile(file([{ ...VALID, clozeTargets: [] }]));
    expect(hasErrors(result.issues)).toBe(true);
  });

  it('reports duplicate ids', () => {
    const result = compileSentenceFile(file([VALID, VALID]));
    expect(errorsOf(result.issues).some((issue) => /duplicate id/.test(issue.message))).toBe(true);
  });

  it('defaults lexemeIds to an empty array', () => {
    const result = compileSentenceFile(file([VALID]));
    expect(result.sentences[0]?.lexemeIds).toEqual([]);
  });
});

describe('compiler — warnings', () => {
  it('warns when a target tests a tag the sentence does not declare', () => {
    const result = compileSentenceFile(
      file([{ ...VALID, clozeTargets: [{ text: 'meinem', tests: ['verb.passive'] }] }]),
    );
    expect(errorsOf(result.issues)).toEqual([]);
    expect(result.issues.some((issue) => issue.severity === 'warning')).toBe(true);
  });

  it('warns about a trailing full stop in why', () => {
    const result = compileSentenceFile(
      file([
        {
          ...VALID,
          clozeTargets: [
            { text: 'meinem', tests: ['case.dat.after-verb'], why: 'helfen takes the dative.' },
          ],
        },
      ]),
    );
    expect(result.issues.some((issue) => /full stop/.test(issue.message))).toBe(true);
  });
});

describe('the content that actually ships', () => {
  const result = compileSentenceFile(REAL_CONTENT);

  it('compiles with no errors', () => {
    expect(errorsOf(result.issues)).toEqual([]);
  });

  it('has no warnings either', () => {
    expect(result.issues).toEqual([]);
  });

  it('has at least the seeded 60 sentences', () => {
    // A floor, not an exact count: adding content must never fail the suite.
    expect(result.sentences.length).toBeGreaterThanOrEqual(60);
  });

  it('covers every skill tag that is testable without audio', () => {
    expect(result.uncoveredTags).toEqual([]);
  });

  it('gives every cloze target an offset that slices back correctly', () => {
    for (const sentence of result.sentences) {
      for (const target of sentence.clozeTargets) {
        expect(sentence.de.slice(target.start, target.end)).toBe(target.text);
      }
    }
  });

  it('gives every cloze target a hand-authored reason', () => {
    const missing = result.sentences.flatMap((sentence) =>
      sentence.clozeTargets.filter((target) => !target.why).map(() => sentence.id),
    );
    expect(missing).toEqual([]);
  });
});
