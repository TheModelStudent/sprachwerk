import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { analyseText, coverageOf, analyseTokens, rankTexts, verdictOf, IDEAL_MAX, IDEAL_MIN } from './coverage';
import { buildGloss } from './gloss';
import { compareSummaries, contentWords, scoreFreeAnswer } from './freeAnswer';
import { compileLexiconFile, compileReaderTexts } from '../content/readerCompile';
import { compileGenderRuleFile, compileMorphologyFile } from '../content/factoryCompile';
import { buildDecomposer, buildHeadGenderIndex } from './morphology';
import type { KnownState, ReaderText } from '../types';

const root = new URL('../../', import.meta.url);
const read = (path: string): unknown => JSON.parse(readFileSync(fileURLToPath(new URL(path, root)), 'utf8'));

const LEXEMES = compileLexiconFile(read('content/lexicon.json')).lexemes;
const RULES = compileGenderRuleFile(read('content/genderRules.json')).rules;
const MORPH = compileMorphologyFile(read('content/morphology.json'), RULES);
const TEXTS = compileReaderTexts(
  readdirSync(fileURLToPath(new URL('content/readers', root)))
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => read(`content/readers/${file}`)),
  LEXEMES,
).texts;

const DICT = new Set(LEXEMES.map((lexeme) => lexeme.lemma));
const has = (word: string): boolean => DICT.has(word);
const allKnown = (): KnownState => 'known';
const allUnknown = (): KnownState => 'unknown';

describe('coverage', () => {
  it('is 100% when every lemma is known', () => {
    const coverage = analyseText('Der Zug fährt ab.', { has, stateOf: allKnown });
    expect(coverage.ratio).toBe(1);
    expect(coverage.unknown).toBe(0);
  });

  it('is 0% when nothing is known', () => {
    const coverage = analyseText('Der Zug fährt ab.', { has, stateOf: allUnknown });
    expect(coverage.ratio).toBe(0);
    expect(coverage.tokens).toBe(4);
  });

  it('counts tokens, not types', () => {
    // "der" three times is three interruptions, not one.
    const coverage = analyseText('der der der Haus', {
      has,
      stateOf: (lemma) => (lemma === 'Haus' ? 'known' : 'unknown'),
    });
    expect(coverage.tokens).toBe(4);
    expect(coverage.unknown).toBe(3);
    expect(coverage.ratio).toBeCloseTo(0.25);
  });

  it("counts 'learning' as known for the ratio but reports it separately", () => {
    const coverage = analyseText('Der Zug', {
      has,
      stateOf: (lemma) => (lemma === 'Zug' ? 'learning' : 'known'),
    });
    expect(coverage.ratio).toBe(1);
    expect(coverage.learning).toBe(1);
    expect(coverage.known).toBe(1);
  });

  it('ranks unknown lemmas by how often they interrupt', () => {
    const coverage = analyseText('Haus Haus Haus Garten', {
      has: () => false,
      stateOf: allUnknown,
    });
    expect(coverage.unknownLemmas[0]).toEqual({ lemma: 'Haus', count: 3 });
  });

  it('reports distance from the 95-98% band, and zero inside it', () => {
    const inside = coverageOf(
      analyseTokens('a '.repeat(100), { has: () => true, stateOf: (l) => (l === 'a' ? 'known' : 'unknown') }),
    );
    expect(verdictOf(inside)).toBe('too-easy');
    expect(inside.distanceFromIdeal).toBeCloseTo(1 - IDEAL_MAX);
  });

  it('calls a text in the band just right', () => {
    const words = Array.from({ length: 100 }, (_, i) => (i < 96 ? 'Haus' : 'Garten')).join(' ');
    const coverage = analyseText(words, {
      has: () => true,
      stateOf: (lemma) => (lemma === 'Haus' ? 'known' : 'unknown'),
    });
    expect(coverage.ratio).toBeGreaterThanOrEqual(IDEAL_MIN);
    expect(coverage.ratio).toBeLessThanOrEqual(IDEAL_MAX);
    expect(verdictOf(coverage)).toBe('just-right');
    expect(coverage.distanceFromIdeal).toBe(0);
  });

  it('sorts the just-right text ahead of an easier and a harder one', () => {
    const make = (id: string, known: number, total: number): ReaderText => ({
      id,
      title: id,
      subtitle: '',
      cefr: 'B1',
      paragraphs: [
        Array.from({ length: total }, (_, i) => (i < known ? 'Haus' : 'Garten')).join(' '),
      ],
      wordCount: total,
      questions: [],
      summary: '',
      glossary: [],
    });

    const ranked = rankTexts([make('easy', 100, 100), make('hard', 70, 100), make('right', 96, 100)], {
      has: () => true,
      stateOf: (lemma) => (lemma === 'Haus' ? 'known' : 'unknown'),
    });
    expect(ranked[0]?.text.id).toBe('right');
    expect(ranked[0]?.verdict).toBe('just-right');
  });
});

describe('the reader texts that ship', () => {
  it('compiles with no errors', () => {
    expect(TEXTS.length).toBe(12);
  });

  it('can gloss at least 95% of every text', () => {
    // Below this the gloss card starts admitting ignorance often enough to break
    // the reading flow, which is the friction SPEC §3.5 exists to remove.
    for (const text of TEXTS) {
      const glossary = new Set(text.glossary.map((entry) => entry.lemma));
      const coverage = analyseText(text.paragraphs.join('\n\n'), {
        has: (lemma) => DICT.has(lemma) || glossary.has(lemma),
        stateOf: allUnknown,
      });
      const inDictionary =
        analyseTokens(text.paragraphs.join('\n\n'), {
          has: (lemma) => DICT.has(lemma) || glossary.has(lemma),
          stateOf: allUnknown,
        }).filter((token) => token.inDictionary).length / coverage.tokens;
      expect(inDictionary, text.id).toBeGreaterThanOrEqual(0.95);
    }
  });

  it('gives every text five questions and a model summary', () => {
    for (const text of TEXTS) {
      expect(text.questions.length, text.id).toBeGreaterThanOrEqual(5);
      expect(text.summary.length, text.id).toBeGreaterThan(0);
    }
  });
});

describe('buildGloss', () => {
  const decompose = buildDecomposer(MORPH.compounds);
  const headGenders = buildHeadGenderIndex(MORPH.compounds);
  const byLemma = new Map(LEXEMES.map((lexeme) => [lexeme.lemma, lexeme]));
  const compounds = new Map(MORPH.compounds.map((compound) => [compound.word.toLowerCase(), compound]));

  const sources = {
    lexeme: (lemma: string) => byLemma.get(lemma),
    compound: (word: string) => compounds.get(word.toLowerCase()),
    genderRules: RULES,
    predictOptions: {
      compoundHead: (noun: string) => {
        const compound = decompose(noun);
        const head = compound?.parts[compound.headIndex];
        return head?.type === 'stem' ? head.text.replace(/^-|-$/g, '') : undefined;
      },
      knownGender: (noun: string) => headGenders.get(noun.toLowerCase()),
    },
    lemmatise: { has },
  };

  it('reduces an inflected surface form to its lemma', () => {
    expect(buildGloss('Häuser', sources).lemma).toBe('Haus');
  });

  it('derives a compound gender from its head', () => {
    const card = buildGloss('Handschuh', sources);
    expect(card.compound).toBeDefined();
    expect(card.gender).toBe('m');
    expect(card.head).toContain('Schuh');
  });

  it('admits ignorance rather than inventing a meaning', () => {
    const card = buildGloss('Quatschgebilde', sources);
    expect(card.unglossed).toBe(true);
    expect(card.meaning).toBeUndefined();
  });

  it('still derives structure for a word with no dictionary entry', () => {
    // The whole argument of the app: gender is computable even when meaning is not.
    const card = buildGloss('Freundlichkeit', sources);
    expect(card.gender).toBe('f');
    expect(card.genderVerdict?.rule?.pattern).toContain('keit');
  });

  it('reports how the lemmatiser got there', () => {
    expect(buildGloss('Häuser', sources).via).toBe('noun-plural');
  });
});

describe('scoreFreeAnswer', () => {
  it('accepts a paraphrase that carries the content words', () => {
    const score = scoreFreeAnswer(['neunundvierzig Euro'], 'Es kostet neunundvierzig Euro im Monat');
    expect(score.verdict).toBe('correct');
    expect(score.recall).toBe(1);
  });

  it('accepts a different inflection of the same stem', () => {
    const score = scoreFreeAnswer(['Der Zug kostet viel'], 'Die Züge kosteten viel');
    expect(score.verdict).toBe('correct');
  });

  it('ignores function words entirely', () => {
    // Grammar has its own cards; being marked wrong on "der" here teaches nothing.
    const score = scoreFreeAnswer(['Der Mann liest ein Buch'], 'Mann liest Buch');
    expect(score.verdict).toBe('correct');
  });

  it('marks an empty answer incorrect, never partial', () => {
    const score = scoreFreeAnswer(['neunundvierzig Euro'], '   ');
    expect(score.verdict).toBe('incorrect');
    expect(score.recall).toBe(0);
  });

  it('marks an unrelated answer incorrect', () => {
    const score = scoreFreeAnswer(['Der Zug fährt nach Berlin'], 'Ich mag Schokolade sehr');
    expect(score.verdict).toBe('incorrect');
  });

  it('picks the best of several accepted answers', () => {
    const score = scoreFreeAnswer(
      ['völlig andere Formulierung', 'Der Zug kommt spät'],
      'Der Zug kommt spät an',
    );
    expect(score.matched).toBe('Der Zug kommt spät');
    expect(score.verdict).toBe('correct');
  });

  it('reports which key words were missing', () => {
    const score = scoreFreeAnswer(['Berlin Hamburg München'], 'Berlin');
    expect(score.missing).toContain('hamburg');
    expect(score.verdict).not.toBe('correct');
  });
});

describe('compareSummaries', () => {
  it('reports overlap without producing a score', () => {
    const comparison = compareSummaries(
      'Das Ticket kostet neunundvierzig Euro und gilt bundesweit.',
      'Das Ticket kostet neunundvierzig Euro.',
    );
    expect(comparison.shared.length).toBeGreaterThan(0);
    expect(comparison.missed).toContain('bundesweit');
    expect(comparison).not.toHaveProperty('score');
  });

  it('counts sentences on both sides', () => {
    const comparison = compareSummaries('Eins. Zwei. Drei.', 'Eins. Zwei.');
    expect(comparison.modelSentences).toBe(3);
    expect(comparison.learnerSentences).toBe(2);
  });

  it('lists what the learner added that the model does not have', () => {
    const comparison = compareSummaries('Das Ticket kostet Geld.', 'Das Ticket half Pendlern sehr.');
    expect(comparison.extra).toContain('pendlern');
  });
});

describe('contentWords', () => {
  it('drops function words and short tokens', () => {
    expect(contentWords('Der Mann ist in dem Haus')).toEqual(['mann', 'haus']);
  });
});
