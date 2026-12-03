import { describe, expect, it } from 'vitest';
import {
  buildNounPhrase,
  CASES,
  declineAdjective,
  declineNoun,
  determinerForm,
  determinerKind,
  determinerSignals,
  diagnoseEnding,
  isEinBlindSpot,
  referenceGrid,
  SLOTS,
} from './declension';

describe('the one-signal principle', () => {
  it('holds in every one of the 48 cells: exactly one slot carries the signal', () => {
    for (const kind of ['none', 'der', 'ein'] as const) {
      for (const kase of CASES) {
        for (const slot of SLOTS) {
          const result = declineAdjective(kind, kase, slot);
          const articleSignals = determinerSignals(kind, kase, slot);
          // If the article signals, the adjective must not, and vice versa.
          expect(result.signal === 'article', `${kind} ${kase} ${slot}`).toBe(articleSignals);
          expect(['article', 'adjective', 'noun']).toContain(result.signal);
        }
      }
    }
  });

  it('marks the adjective strong exactly when the article does not signal', () => {
    for (const kind of ['none', 'der', 'ein'] as const) {
      for (const kase of CASES) {
        for (const slot of SLOTS) {
          const result = declineAdjective(kind, kase, slot);
          expect(result.strength === 'weak', `${kind} ${kase} ${slot}`).toBe(
            determinerSignals(kind, kase, slot),
          );
        }
      }
    }
  });
});

describe('ein-words are bare in exactly three cells', () => {
  it('names them: nom-m, nom-n, acc-n', () => {
    const blind: string[] = [];
    for (const kase of CASES) {
      for (const slot of SLOTS) {
        if (isEinBlindSpot(kase, slot)) blind.push(`${kase}:${slot}`);
      }
    }
    expect(blind.sort()).toEqual(['acc:n', 'nom:m', 'nom:n']);
  });

  it('is where the adjective steps in, and only there', () => {
    expect(declineAdjective('ein', 'nom', 'm').ending).toBe('er');
    expect(declineAdjective('ein', 'nom', 'n').ending).toBe('es');
    expect(declineAdjective('ein', 'acc', 'n').ending).toBe('es');
    // One cell over, the ein-word does show an ending, so the adjective relaxes.
    expect(declineAdjective('ein', 'acc', 'm').ending).toBe('en');
    expect(declineAdjective('ein', 'nom', 'f').ending).toBe('e');
  });
});

describe('weak endings — -e in five slots, -en in the other eleven', () => {
  it('has exactly five -e cells', () => {
    const easy: string[] = [];
    for (const kase of CASES) {
      for (const slot of SLOTS) {
        if (declineAdjective('der', kase, slot).ending === 'e') easy.push(`${kase}:${slot}`);
      }
    }
    expect(easy.sort()).toEqual(['acc:f', 'acc:n', 'nom:f', 'nom:m', 'nom:n']);
  });

  it('is -en everywhere else', () => {
    for (const kase of CASES) {
      for (const slot of SLOTS) {
        const ending = declineAdjective('der', kase, slot).ending;
        expect(['e', 'en'], `${kase}:${slot}`).toContain(ending);
      }
    }
  });
});

describe('strong endings copy der/die/das', () => {
  it('reproduces the article ending in nominative and accusative', () => {
    expect(declineAdjective('none', 'nom', 'm').ending).toBe('er'); // der
    expect(declineAdjective('none', 'nom', 'f').ending).toBe('e'); // die
    expect(declineAdjective('none', 'nom', 'n').ending).toBe('es'); // das
    expect(declineAdjective('none', 'acc', 'm').ending).toBe('en'); // den
    expect(declineAdjective('none', 'dat', 'm').ending).toBe('em'); // dem
    expect(declineAdjective('none', 'dat', 'pl').ending).toBe('en'); // den
  });

  /**
   * The one place the noun carries the signal. Without this the engine would
   * produce "gutes Weines", which no German speaker says.
   */
  it('steps back to -en in masculine and neuter genitive, where the noun shows -(e)s', () => {
    const masc = declineAdjective('none', 'gen', 'm');
    expect(masc.ending).toBe('en');
    expect(masc.signal).toBe('noun');
    expect(declineAdjective('none', 'gen', 'n').ending).toBe('en');
    // Feminine and plural have no noun -s, so the adjective still carries it.
    expect(declineAdjective('none', 'gen', 'f').ending).toBe('er');
    expect(declineAdjective('none', 'gen', 'pl').ending).toBe('er');
  });
});

describe('determinerKind', () => {
  it('classifies der-words and ein-words', () => {
    expect(determinerKind('der')).toBe('der');
    expect(determinerKind('dieser')).toBe('der');
    expect(determinerKind('jeder')).toBe('der');
    expect(determinerKind('ein')).toBe('ein');
    expect(determinerKind('kein')).toBe('ein');
    expect(determinerKind('mein')).toBe('ein');
    expect(determinerKind(null)).toBe('none');
    expect(determinerKind('')).toBe('none');
  });
});

describe('determinerForm', () => {
  it('declines the definite article correctly', () => {
    expect(determinerForm('der', 'nom', 'm')).toBe('der');
    expect(determinerForm('der', 'acc', 'm')).toBe('den');
    expect(determinerForm('der', 'dat', 'm')).toBe('dem');
    expect(determinerForm('der', 'gen', 'm')).toBe('des');
    expect(determinerForm('der', 'dat', 'pl')).toBe('den');
  });

  it('leaves an ein-word bare in its three blind spots', () => {
    expect(determinerForm('ein', 'nom', 'm')).toBe('ein');
    expect(determinerForm('ein', 'nom', 'n')).toBe('ein');
    expect(determinerForm('ein', 'acc', 'n')).toBe('ein');
    expect(determinerForm('ein', 'acc', 'm')).toBe('einen');
    expect(determinerForm('ein', 'dat', 'f')).toBe('einer');
  });

  it('declines dieser like der', () => {
    expect(determinerForm('dieser', 'nom', 'm')).toBe('dieser');
    expect(determinerForm('dieser', 'acc', 'm')).toBe('diesen');
    expect(determinerForm('dieser', 'dat', 'n')).toBe('diesem');
  });
});

describe('declineNoun', () => {
  it('adds -n in the dative plural', () => {
    expect(declineNoun('Kind', 'n', 'pl', 'dat', 'Kinder')).toBe('Kindern');
    expect(declineNoun('Haus', 'n', 'pl', 'nom', 'Häuser')).toBe('Häuser');
  });

  it('does not double an -n or -s that is already there', () => {
    expect(declineNoun('Frau', 'f', 'pl', 'dat', 'Frauen')).toBe('Frauen');
    expect(declineNoun('Auto', 'n', 'pl', 'dat', 'Autos')).toBe('Autos');
  });

  it('adds -(e)s in masculine and neuter genitive only', () => {
    expect(declineNoun('Mann', 'm', 'sg', 'gen')).toBe('Mannes');
    expect(declineNoun('Frau', 'f', 'sg', 'gen')).toBe('Frau');
    expect(declineNoun('Lehrer', 'm', 'sg', 'gen')).toBe('Lehrers');
  });
});

describe('buildNounPhrase — the forms a learner would actually meet', () => {
  const cases: [string, string][] = [
    // [built phrase, what it should be]
    [
      buildNounPhrase({ determiner: 'der', adjective: 'gut', noun: 'Wein', gender: 'm', number: 'sg', case: 'nom' }).text,
      'der gute Wein',
    ],
    [
      buildNounPhrase({ determiner: 'der', adjective: 'gut', noun: 'Wein', gender: 'm', number: 'sg', case: 'acc' }).text,
      'den guten Wein',
    ],
    [
      buildNounPhrase({ determiner: null, adjective: 'gut', noun: 'Wein', gender: 'm', number: 'sg', case: 'nom' }).text,
      'guter Wein',
    ],
    [
      buildNounPhrase({ determiner: null, adjective: 'kalt', noun: 'Milch', gender: 'f', number: 'sg', case: 'nom' }).text,
      'kalte Milch',
    ],
    [
      buildNounPhrase({ determiner: null, adjective: 'kalt', noun: 'Wasser', gender: 'n', number: 'sg', case: 'nom' }).text,
      'kaltes Wasser',
    ],
    [
      buildNounPhrase({ determiner: 'ein', adjective: 'gut', noun: 'Wein', gender: 'm', number: 'sg', case: 'nom' }).text,
      'ein guter Wein',
    ],
    [
      buildNounPhrase({ determiner: 'ein', adjective: 'kalt', noun: 'Bier', gender: 'n', number: 'sg', case: 'nom' }).text,
      'ein kaltes Bier',
    ],
    [
      buildNounPhrase({ determiner: 'ein', adjective: 'gut', noun: 'Wein', gender: 'm', number: 'sg', case: 'acc' }).text,
      'einen guten Wein',
    ],
    [
      buildNounPhrase({ determiner: 'die', adjective: 'klein', noun: 'Kind', gender: 'n', number: 'pl', case: 'dat', plural: 'Kinder' }).text,
      'kleinen Kindern',
    ],
    [
      buildNounPhrase({ determiner: 'der', adjective: 'klein', noun: 'Kind', gender: 'n', number: 'pl', case: 'dat', plural: 'Kinder' }).text,
      'den kleinen Kindern',
    ],
    [
      buildNounPhrase({ determiner: 'der', adjective: 'alt', noun: 'Mann', gender: 'm', number: 'sg', case: 'gen' }).text,
      'des alten Mannes',
    ],
    [
      buildNounPhrase({ determiner: null, adjective: 'gut', noun: 'Wein', gender: 'm', number: 'sg', case: 'gen' }).text,
      'guten Weines',
    ],
    [
      buildNounPhrase({ determiner: 'mein', adjective: 'neu', noun: 'Auto', gender: 'n', number: 'sg', case: 'nom' }).text,
      'mein neues Auto',
    ],
    [
      buildNounPhrase({ determiner: 'dieser', adjective: 'alt', noun: 'Haus', gender: 'n', number: 'sg', case: 'dat' }).text,
      'diesem alten Haus',
    ],
  ];

  it.each(cases)('renders %s', (built, expected) => {
    expect(built).toBe(expected);
  });

  it('reports which slot is glowing', () => {
    expect(
      buildNounPhrase({ determiner: 'der', adjective: 'gut', noun: 'Wein', gender: 'm', number: 'sg', case: 'nom' })
        .declension.signal,
    ).toBe('article');
    expect(
      buildNounPhrase({ determiner: null, adjective: 'gut', noun: 'Wein', gender: 'm', number: 'sg', case: 'nom' })
        .declension.signal,
    ).toBe('adjective');
    expect(
      buildNounPhrase({ determiner: 'ein', adjective: 'gut', noun: 'Wein', gender: 'm', number: 'sg', case: 'nom' })
        .declension.signal,
    ).toBe('adjective');
  });
});

describe('diagnoseEnding — errors framed as signal problems', () => {
  it('accepts the right ending, with or without a leading hyphen', () => {
    expect(diagnoseEnding('der', 'nom', 'm', 'e').correct).toBe(true);
    expect(diagnoseEnding('der', 'nom', 'm', '-e').correct).toBe(true);
    expect(diagnoseEnding('der', 'nom', 'm', ' E ').correct).toBe(true);
  });

  it('names a duplicated signal', () => {
    // "der guter Wein" — the article already said masculine nominative.
    const diagnosis = diagnoseEnding('der', 'nom', 'm', 'er');
    expect(diagnosis.correct).toBe(false);
    expect(diagnosis.problem).toBe('duplicate-signal');
    expect(diagnosis.message).toMatch(/exactly once/);
  });

  it('names a missing signal', () => {
    // "gute Wein" — nothing marks the phrase at all.
    const diagnosis = diagnoseEnding('none', 'nom', 'm', 'e');
    expect(diagnosis.correct).toBe(false);
    expect(diagnosis.problem).toBe('missing-signal');
    expect(diagnosis.expected).toBe('er');
  });

  it('names a missing signal in an ein-word blind spot', () => {
    // "ein gute Wein" — ein shows nothing, so the adjective had to.
    const diagnosis = diagnoseEnding('ein', 'nom', 'm', 'e');
    expect(diagnosis.problem).toBe('missing-signal');
    expect(diagnosis.message).toMatch(/bare/);
  });

  it('falls back to restating the rule for an ending that is neither', () => {
    const diagnosis = diagnoseEnding('der', 'nom', 'm', 'em');
    expect(diagnosis.correct).toBe(false);
    expect(diagnosis.problem).toBe('wrong-signal');
    expect(diagnosis.expected).toBe('e');
  });
});

describe('referenceGrid', () => {
  /**
   * The grid is generated from the same rule the drills use, so it cannot drift
   * from what is being taught. That is the only reason it is allowed to exist.
   */
  it('agrees with declineAdjective in all 48 cells', () => {
    for (const kind of ['none', 'der', 'ein'] as const) {
      const grid = referenceGrid(kind);
      for (const kase of CASES) {
        for (const slot of SLOTS) {
          expect(grid[kase][slot], `${kind} ${kase} ${slot}`).toBe(
            declineAdjective(kind, kase, slot).ending,
          );
        }
      }
    }
  });

  it('produces only real German endings', () => {
    for (const kind of ['none', 'der', 'ein'] as const) {
      const grid = referenceGrid(kind);
      for (const kase of CASES) {
        for (const slot of SLOTS) {
          expect(['e', 'en', 'er', 'em', 'es']).toContain(grid[kase][slot]);
        }
      }
    }
  });
});
