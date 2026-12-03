import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  classifyPronPair,
  classifyPronunciation,
  prosodyMarks,
  scoreTranscript,
} from './pronunciation';
import { compileMinimalPairFile } from '../content/audioCompile';

describe('classifyPronPair — the classes it can name', () => {
  it('names a missed umlaut', () => {
    expect(classifyPronPair('Mädchen', 'Madchen')?.tag).toBe('pron.umlaut');
    expect(classifyPronPair('Mütter', 'Mutter')?.tag).toBe('pron.umlaut');
    expect(classifyPronPair('schön', 'schon')?.tag).toBe('pron.umlaut');
  });

  it('names final devoicing in both directions', () => {
    // The learner writes what they HEAR, so either order is the same error.
    expect(classifyPronPair('Rad', 'Rat')?.tag).toBe('pron.final-devoicing');
    expect(classifyPronPair('Rat', 'Rad')?.tag).toBe('pron.final-devoicing');
    expect(classifyPronPair('Bund', 'bunt')?.tag).toBe('pron.final-devoicing');
    expect(classifyPronPair('seid', 'seit')?.tag).toBe('pron.final-devoicing');
  });

  it('names a vowel-length confusion', () => {
    expect(classifyPronPair('Staat', 'Stadt')?.tag).toBe('pron.vowel-length');
    expect(classifyPronPair('Miete', 'Mitte')?.tag).toBe('pron.vowel-length');
    expect(classifyPronPair('Ofen', 'offen')?.tag).toBe('pron.vowel-length');
    expect(classifyPronPair('Wahl', 'Wall')?.tag).toBe('pron.vowel-length');
  });

  it('names a ch confusion', () => {
    expect(classifyPronPair('Kirche', 'Kirsche')?.tag).toBe('pron.ch-laut');
    expect(classifyPronPair('Tisch', 'Tish')?.tag).toBe('pron.ch-laut');
  });

  it('names r-vocalisation', () => {
    expect(classifyPronPair('Vater', 'Vata')?.tag).toBe('pron.r');
    expect(classifyPronPair('besser', 'bessa')?.tag).toBe('pron.r');
  });
});

describe('classifyPronPair — what it refuses to name', () => {
  it('returns null when the words are the same', () => {
    expect(classifyPronPair('Haus', 'Haus')).toBeNull();
    // strictKey folds ae/oe/ue, so Muenchen for München is not an error at all.
    expect(classifyPronPair('München', 'Muenchen')).toBeNull();
  });

  it('returns null for a plainly different word', () => {
    // A wrong word is a vocabulary problem. Calling it a pronunciation problem
    // would send the learner to drill a sound they never got wrong.
    expect(classifyPronPair('Haus', 'Garten')).toBeNull();
    expect(classifyPronPair('Bruder', 'Schwester')).toBeNull();
  });

  it('returns null on empty input', () => {
    expect(classifyPronPair('', 'Haus')).toBeNull();
    expect(classifyPronPair('Haus', '')).toBeNull();
  });

  it('does not call an umlaut pair a length pair', () => {
    // ä/a is also a length contrast in some pairs; the umlaut reading is the
    // actionable one, so it must win.
    expect(classifyPronPair('Väter', 'Vater')?.tag).toBe('pron.umlaut');
  });
});

describe('classifyPronunciation', () => {
  it('reports one finding per mismatched word', () => {
    const findings = classifyPronunciation(
      ['Der', 'Vater', 'liest', 'ein', 'Buch'],
      ['Der', 'Vata', 'liest', 'ein', 'Buch'],
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]?.tag).toBe('pron.r');
  });

  it('reports nothing when the answer is right', () => {
    expect(classifyPronunciation(['Das', 'Haus'], ['Das', 'Haus'])).toEqual([]);
  });
});

describe('prosodyMarks', () => {
  it('marks a glottal stop before every vowel-initial word', () => {
    const marks = prosodyMarks('Ich esse einen Apfel.');
    const glottal = marks.filter((mark) => mark.kind === 'glottal').map((mark) => mark.word);
    expect(glottal).toEqual(['Ich', 'esse', 'einen', 'Apfel']);
  });

  it('does not mark a consonant-initial word', () => {
    const marks = prosodyMarks('Der Zug fährt.');
    expect(marks.filter((mark) => mark.kind === 'glottal')).toEqual([]);
  });

  it('puts default stress on the last content word', () => {
    const stress = prosodyMarks('Ich fahre morgen nach Berlin.').find(
      (mark) => mark.kind === 'stress',
    );
    expect(stress?.word).toBe('Berlin');
  });

  it('skips function words when choosing the stressed word', () => {
    // "mit" and "dem" are unstressed, so the stress lands on Zug.
    const stress = prosodyMarks('Sie kommt mit dem Zug.').find((mark) => mark.kind === 'stress');
    expect(stress?.word).toBe('Zug');
  });

  it('keeps offsets that slice back to the marked word', () => {
    const sentence = 'Ich helfe meinem Bruder.';
    for (const mark of prosodyMarks(sentence)) {
      expect(sentence.slice(mark.start, mark.end)).toBe(mark.word);
    }
  });
});

describe('scoreTranscript', () => {
  it('matches a perfect transcript', () => {
    const score = scoreTranscript('Der Zug fährt ab.', 'Der Zug fährt ab');
    expect(score.matched).toBe(score.total);
    expect(score.ratio).toBe(1);
  });

  it('ignores punctuation and casing the recogniser invents', () => {
    const score = scoreTranscript('Der Zug fährt ab.', 'der zug fährt ab!!');
    expect(score.ratio).toBe(1);
  });

  it('marks a word the recogniser did not return', () => {
    const score = scoreTranscript('Ich gehe nach Hause', 'Ich gehe Hause');
    expect(score.matched).toBeLessThan(score.total);
    expect(score.tokens.find((token) => token.expected === 'nach')?.ok).toBe(false);
  });

  it('attaches a sound class when the substitution is one it can name', () => {
    const score = scoreTranscript('Der Vater kommt', 'Der Vata kommt');
    expect(score.findings.map((finding) => finding.tag)).toContain('pron.r');
  });

  it('never scores above 1 or below 0', () => {
    for (const transcript of ['', 'völlig anderer Text hier', 'Der Zug fährt ab']) {
      const score = scoreTranscript('Der Zug fährt ab', transcript);
      expect(score.ratio).toBeGreaterThanOrEqual(0);
      expect(score.ratio).toBeLessThanOrEqual(1);
    }
  });

  it('survives an empty transcript', () => {
    const score = scoreTranscript('Der Zug fährt ab', '');
    expect(score.matched).toBe(0);
    expect(score.total).toBe(4);
  });
});

describe('the minimal pairs that ship', () => {
  const result = compileMinimalPairFile(
    JSON.parse(readFileSync(fileURLToPath(new URL('../../content/minimalPairs.json', import.meta.url)), 'utf8')),
  );

  it('compiles with no errors and no warnings', () => {
    expect(result.issues).toEqual([]);
  });

  it('ships every contrast with enough pairs to drill', () => {
    expect(result.contrasts.length).toBeGreaterThanOrEqual(6);
    for (const contrast of result.contrasts) {
      expect(result.countsByContrast[contrast.id] ?? 0, contrast.id).toBeGreaterThanOrEqual(6);
    }
  });

  it('covers all five pron.* skill tags', () => {
    const tags = new Set(result.contrasts.map((contrast) => contrast.tag));
    for (const tag of ['pron.vowel-length', 'pron.umlaut', 'pron.ch-laut', 'pron.final-devoicing', 'pron.r']) {
      expect([...tags], tag).toContain(tag);
    }
  });

  /**
   * The check that makes the corpus trustworthy: the classifier knows nothing
   * about this file, so agreement is independent evidence that each pair really
   * does isolate the contrast it is filed under.
   */
  it('is classified the same way by the independent engine', () => {
    expect(result.agreement.checked).toBeGreaterThan(20);
    expect(result.agreement.agreed).toBe(result.agreement.checked);
  });

  it('never pairs a word with itself', () => {
    for (const pair of result.pairs) {
      expect(pair.a.toLowerCase(), pair.id).not.toBe(pair.b.toLowerCase());
    }
  });
});
