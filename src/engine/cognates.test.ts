import { describe, expect, it } from 'vitest';
import {
  markedTexts,
  MarkSyntaxError,
  parseMarked,
  scoreEnglishGuess,
  scoreGuess,
  segments,
} from './cognates';

describe('parseMarked', () => {
  it('strips the brackets and records the offsets', () => {
    const word = parseMarked('wa[t]er');
    expect(word.plain).toBe('water');
    expect(word.marks).toEqual([{ start: 2, end: 3 }]);
    expect(markedTexts(word)).toEqual(['t']);
  });

  it('handles a mark at the start and at the end', () => {
    expect(parseMarked('[t]en').marks).toEqual([{ start: 0, end: 1 }]);
    expect(parseMarked('friend[ly]').marks).toEqual([{ start: 6, end: 8 }]);
  });

  it('handles several marks in order', () => {
    const word = parseMarked('[p]lan[t]');
    expect(word.plain).toBe('plant');
    expect(markedTexts(word)).toEqual(['p', 't']);
  });

  it('leaves an unmarked word alone', () => {
    expect(parseMarked('Wasser')).toEqual({ plain: 'Wasser', marks: [] });
  });

  it('keeps umlauts intact', () => {
    const word = parseMarked('Qual[ität]');
    expect(word.plain).toBe('Qualität');
    expect(markedTexts(word)).toEqual(['ität']);
  });

  it('rejects malformed syntax rather than guessing', () => {
    expect(() => parseMarked('wa[ter')).toThrow(MarkSyntaxError);
    expect(() => parseMarked('water]')).toThrow(MarkSyntaxError);
    expect(() => parseMarked('wa[[t]]er')).toThrow(MarkSyntaxError);
    expect(() => parseMarked('wa[]ter')).toThrow(MarkSyntaxError);
  });
});

describe('segments', () => {
  it('splits a word into plain and highlighted runs', () => {
    const word = parseMarked('Wa[ss]er');
    expect(segments(word.plain, word.marks)).toEqual([
      { kind: 'same', text: 'Wa' },
      { kind: 'shift', text: 'ss' },
      { kind: 'same', text: 'er' },
    ]);
  });

  it('reassembles to the original word', () => {
    for (const marked of ['[t]oo', 'e[ss]en', '[p]lan[t]', 'Universit[ät]', 'Wasser']) {
      const word = parseMarked(marked);
      expect(segments(word.plain, word.marks).map((s) => s.text).join('')).toBe(word.plain);
    }
  });
});

describe('scoreGuess', () => {
  it('gives full marks for an exact answer', () => {
    const score = scoreGuess('Wasser', 'Wasser');
    expect(score.verdict).toBe('correct');
    expect(score.score).toBe(1);
  });

  it('gives full marks for ae/oe/ue/ss transliteration', () => {
    expect(scoreGuess('München', 'Muenchen').verdict).toBe('correct');
    expect(scoreGuess('Fuß', 'Fuss').verdict).toBe('correct');
    expect(scoreGuess('zwölf', 'zwoelf').verdict).toBe('correct');
  });

  it('does not dock a point for capitalisation, but says so', () => {
    // This is a derivation drill, not a spelling drill: deriving Wasser from
    // water is the skill being tested.
    const score = scoreGuess('Wasser', 'wasser');
    expect(score.verdict).toBe('correct');
    expect(score.score).toBe(1);
    expect(score.capitalisationOnly).toBe(true);
  });

  it('flags a missing umlaut without calling it correct', () => {
    const score = scoreGuess('zwölf', 'zwolf');
    expect(score.verdict).not.toBe('correct');
    expect(score.umlautOnly).toBe(true);
  });

  it('gives partial credit on a near miss', () => {
    const score = scoreGuess('Wasser', 'Wasel');
    expect(score.score).toBeGreaterThan(0);
    expect(score.score).toBeLessThan(1);
    expect(['close', 'warm', 'miss']).toContain(score.verdict);
  });

  it('scales the verdict with how close the guess was', () => {
    // One letter off a six-letter word is 'close'; a different word is a miss.
    expect(scoreGuess('Wasser', 'Wasser').verdict).toBe('correct');
    expect(scoreGuess('schlafen', 'schlaffen').verdict).toBe('close');
    expect(scoreGuess('Wasser', 'Hund').verdict).toBe('miss');
  });

  it('scores an empty answer as zero rather than crashing', () => {
    const score = scoreGuess('Wasser', '');
    expect(score.score).toBe(0);
    expect(score.verdict).toBe('miss');
  });

  it('ignores surrounding whitespace', () => {
    expect(scoreGuess('Wasser', '  Wasser  ').verdict).toBe('correct');
  });
});

describe('scoreEnglishGuess', () => {
  it('accepts any of the supplied alternatives', () => {
    const accepted = ['to receive', 'to get'];
    expect(scoreEnglishGuess(accepted, 'to receive').verdict).toBe('correct');
    expect(scoreEnglishGuess(accepted, 'to get').verdict).toBe('correct');
  });

  it('ignores a leading article or infinitive marker', () => {
    expect(scoreEnglishGuess(['to eat'], 'eat').verdict).toBe('correct');
    expect(scoreEnglishGuess(['water'], 'the water').verdict).toBe('correct');
    expect(scoreEnglishGuess(['eat'], 'to eat').verdict).toBe('correct');
  });

  it('is case-insensitive', () => {
    expect(scoreEnglishGuess(['water'], 'WATER').verdict).toBe('correct');
  });

  it('takes the best-scoring alternative, not the first', () => {
    const score = scoreEnglishGuess(['advice', 'counsel'], 'counsel');
    expect(score.verdict).toBe('correct');
  });

  it('still gives partial credit for a near miss', () => {
    const score = scoreEnglishGuess(['brother'], 'brothr');
    expect(score.score).toBeGreaterThan(0.8);
  });

  it('handles an empty accepted list without throwing', () => {
    const score = scoreEnglishGuess([], 'anything');
    expect(score.verdict).toBe('miss');
  });
});
