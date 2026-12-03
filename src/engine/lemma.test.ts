import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { candidateLemmas, lemmatize, unumlaut } from './lemma';
import { splitSentences, tokenize } from './text';
import { compileLexiconFile } from '../content/readerCompile';

const LEXEMES = compileLexiconFile(
  JSON.parse(readFileSync(fileURLToPath(new URL('../../content/lexicon.json', import.meta.url)), 'utf8')),
).lexemes;
const DICT = new Set(LEXEMES.map((lexeme) => lexeme.lemma));
const has = (word: string): boolean => DICT.has(word);
const lem = (token: string) => lemmatize(token, { has });

describe('tokenize', () => {
  it('keeps offsets that slice back to the token', () => {
    const text = 'Der Zug fährt ab.';
    for (const token of tokenize(text)) {
      expect(text.slice(token.start, token.end)).toBe(token.text);
    }
  });

  it('drops punctuation but keeps hyphenated words whole', () => {
    expect(tokenize('Das Neunundvierzig-Euro-Ticket, ja!').map((t) => t.text)).toEqual([
      'Das',
      'Neunundvierzig-Euro-Ticket',
      'ja',
    ]);
  });

  it('tags each token with its sentence', () => {
    const tokens = tokenize('Er kam. Sie ging.');
    expect(tokens.map((t) => t.sentence)).toEqual([0, 0, 1, 1]);
  });
});

describe('splitSentences', () => {
  it('splits on terminators', () => {
    expect(splitSentences('Er kam. Sie ging! Warum?').map((s) => s.text)).toEqual([
      'Er kam.',
      'Sie ging!',
      'Warum?',
    ]);
  });

  it('does not split inside an abbreviation', () => {
    // "z. B." is one of the commonest strings in written German.
    expect(splitSentences('Man nimmt z. B. den Bus. Dann läuft man.')).toHaveLength(2);
  });

  it('does not split a German ordinal, but does split after a year', () => {
    // "am 3. Oktober" is one sentence; "Im Jahr 1919." really ends there.
    expect(splitSentences('Wir kommen am 3. Oktober an.')).toHaveLength(1);
    expect(splitSentences('Im Jahr 1919. Danach nicht mehr.')).toHaveLength(2);
  });

  it('keeps offsets that slice back', () => {
    const text = 'Erster Satz. Zweiter Satz.';
    for (const sentence of splitSentences(text)) {
      expect(text.slice(sentence.start, sentence.end)).toBe(sentence.text);
    }
  });

  it('handles text with no terminator at all', () => {
    expect(splitSentences('Kein Punkt hier')).toHaveLength(1);
  });
});

describe('lemmatize — the surface form wins first', () => {
  it('leaves a word that is already the lemma alone', () => {
    expect(lem('Haus').lemma).toBe('Haus');
    expect(lem('gehen').lemma).toBe('gehen');
    expect(lem('gut').lemma).toBe('gut');
  });

  it('is case-tolerant on a sentence-initial word', () => {
    expect(lem('Der').lemma).toBe('der');
    expect(lem('Und').lemma).toBe('und');
  });
});

describe('lemmatize — contractions', () => {
  it('resolves preposition plus article to the preposition', () => {
    // `im` is more frequent than almost any noun; getting it wrong costs
    // several percent of coverage on every text.
    for (const [form, expected] of [
      ['im', 'in'], ['am', 'an'], ['zum', 'zu'], ['zur', 'zu'],
      ['vom', 'von'], ['beim', 'bei'], ['ins', 'in'],
    ] as const) {
      const result = lem(form);
      expect(result.lemma, form).toBe(expected);
      expect(result.via, form).toBe('contraction');
      expect(result.known, form).toBe(true);
    }
  });

  it('resolves a capitalised contraction too', () => {
    expect(lem('Im').lemma).toBe('in');
  });
});

describe('lemmatize — irregular forms', () => {
  it('handles the verbs that carry most of the irregularity', () => {
    for (const [form, expected] of [
      ['ist', 'sein'], ['war', 'sein'], ['gewesen', 'sein'],
      ['hat', 'haben'], ['hatte', 'haben'],
      ['wird', 'werden'], ['wurde', 'werden'],
      ['kann', 'können'], ['muss', 'müssen'], ['weiß', 'wissen'],
      ['ging', 'gehen'], ['kam', 'kommen'], ['gab', 'geben'],
      ['sprach', 'sprechen'], ['fuhr', 'fahren'], ['stand', 'stehen'],
    ] as const) {
      expect(lem(form).lemma, form).toBe(expected);
    }
  });

  it('handles articles and pronouns', () => {
    for (const form of ['den', 'dem', 'des', 'einer', 'einem']) {
      expect(['der', 'ein']).toContain(lem(form).lemma);
    }
    expect(lem('mich').lemma).toBe('ich');
    expect(lem('ihnen').lemma).toBe('sie');
  });
});

describe('lemmatize — suffix rules', () => {
  it('reduces present-tense verb forms', () => {
    expect(lem('wohnt').lemma).toBe('wohnen');
    expect(lem('arbeitest').lemma).toBe('arbeiten');
    expect(lem('lernen').lemma).toBe('lernen');
  });

  it('reduces preterite forms', () => {
    expect(lem('wohnte').lemma).toBe('wohnen');
    expect(lem('lernten').lemma).toBe('lernen');
  });

  it('reduces participles', () => {
    expect(lem('gewohnt').lemma).toBe('wohnen');
    expect(lem('gelernt').lemma).toBe('lernen');
  });

  it('reduces a separable participle through its prefix', () => {
    // aufgehört → auf + gehört → aufhören
    expect(lem('aufgehört').lemma).toBe('aufhören');
  });

  it('reduces noun plurals, undoing the umlaut', () => {
    expect(lem('Häuser').lemma).toBe('Haus');
    expect(lem('Wörter').lemma).toBe('Wort');
    expect(lem('Städte').lemma).toBe('Stadt');
    expect(lem('Bäume').lemma).toBe('Baum');
    expect(lem('Flaschen').lemma).toBe('Flasche');
  });

  it('reduces adjective endings', () => {
    expect(lem('großen').lemma).toBe('groß');
    expect(lem('kleines').lemma).toBe('klein');
    expect(lem('neuer').lemma).toBe('neu');
  });

  it('undoes an umlaut on a present-tense stem', () => {
    expect(lem('fährt').lemma).toBe('fahren');
    expect(lem('läuft').lemma).toBe('laufen');
  });
});

describe('lemmatize — falling back honestly', () => {
  it('flags a word it cannot place instead of inventing one', () => {
    const result = lem('Quatschgebilde');
    expect(result.known).toBe(false);
    expect(result.via).toBe('unknown');
    expect(result.lemma).toBe('Quatschgebilde');
  });

  it('keeps a noun capitalised in the fallback', () => {
    expect(lem('Hippocampus').lemma).toBe('Hippocampus');
  });

  it('reaches a compound through its head when asked', () => {
    const result = lemmatize('Kühlschranktür', {
      has,
      compoundHead: (word) => (word === 'Kühlschranktür' ? 'Tür' : undefined),
    });
    expect(result.lemma).toBe('Tür');
    expect(result.via).toBe('compound-head');
  });

  it('survives punctuation and empty input', () => {
    expect(lem('„Haus“').lemma).toBe('Haus');
    expect(lem('').lemma).toBe('');
  });

  it('never returns a one-character lemma from a real word', () => {
    for (const word of ['die', 'ein', 'und', 'Haus']) {
      expect(lem(word).lemma.length, word).toBeGreaterThan(1);
    }
  });
});

describe('helpers', () => {
  it('undoes umlauts including the au digraph', () => {
    expect(unumlaut('Häuser')).toBe('Hauser');
    expect(unumlaut('Bäume')).toBe('Baume');
    expect(unumlaut('können')).toBe('konnen');
  });

  it('lists candidates without needing a lexicon', () => {
    const candidates = candidateLemmas('wohnte');
    expect(candidates).toContain('wohnen');
    expect(candidateLemmas('im')).toContain('in');
  });
});

describe('the lexicon that ships', () => {
  it('compiles without errors', () => {
    expect(
      compileLexiconFile(
        JSON.parse(readFileSync(fileURLToPath(new URL('../../content/lexicon.json', import.meta.url)), 'utf8')),
      ).issues.filter((i) => i.severity === 'error'),
    ).toEqual([]);
  });

  it('capitalises every noun and only nouns', () => {
    for (const lexeme of LEXEMES) {
      const first = lexeme.lemma.charAt(0);
      const capitalised = first === first.toUpperCase() && first !== first.toLowerCase();
      expect(capitalised, lexeme.lemma).toBe(lexeme.pos === 'noun');
    }
  });

  it('gives every noun a gender', () => {
    for (const lexeme of LEXEMES) {
      if (lexeme.pos === 'noun') expect(lexeme.gender, lexeme.lemma).toBeTruthy();
    }
  });

  it('is frequency-ordered with no gaps', () => {
    const ranks = LEXEMES.map((lexeme) => lexeme.freqRank);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(new Set(ranks).size).toBe(ranks.length);
  });
});
