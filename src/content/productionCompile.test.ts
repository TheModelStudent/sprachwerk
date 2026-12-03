import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  compileChunkFile,
  compilePromptFile,
  compileSpeakingFile,
  compileTransformFile,
} from './productionCompile';
import { compileNominalisationFile } from './grammarCompile';
import { countWords } from '../engine/text';
import { productiveCardsFor } from '../db/seed';
import { createScheduler } from '../srs/fsrs';
import type { Sentence } from '../types';

const read = (path: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8'));

const TRANSFORMS = compileTransformFile(read('content/transforms.json'));
const CHUNKS = compileChunkFile(read('content/chunks.json'));
const PROMPTS = compilePromptFile(read('content/prompts.json'));
const SPEAKING = compileSpeakingFile(read('content/speakingPrompts.json'));
const NOMINAL = compileNominalisationFile(read('content/nominalisation.json'));

describe('the transform gym that ships', () => {
  it('compiles with no errors and no warnings', () => {
    expect(TRANSFORMS.issues).toEqual([]);
  });

  it('reaches 200 items once the nominalisation pairs are joined in', () => {
    // 141 authored here plus the 60 already in nominalisation.json. Duplicating
    // them would be two copies of the same content to keep in step.
    expect(TRANSFORMS.items.length + NOMINAL.pairs.length).toBeGreaterThanOrEqual(200);
  });

  it('covers all six authored operations with enough items each', () => {
    expect(TRANSFORMS.operations).toHaveLength(6);
    for (const operation of TRANSFORMS.operations) {
      expect(TRANSFORMS.countsByOperation[operation.id] ?? 0, operation.id).toBeGreaterThanOrEqual(10);
    }
  });

  it('never lets the two sides be identical', () => {
    for (const item of TRANSFORMS.items) {
      expect(item.from, item.id).not.toBe(item.to);
    }
  });

  /**
   * The check that makes the corpus trustworthy: an item filed under
   * "active → passive" whose target has no werden is not a passive
   * transformation, and drilling it would teach the operation wrong.
   */
  it('produces a target that shows the operation it claims', () => {
    const passive = TRANSFORMS.items.filter((item) => item.operation === 'aktiv-passiv');
    for (const item of passive) {
      expect(/\b(wird|werden|wurde|wurden|worden)\b/i.test(item.to), item.id).toBe(true);
    }
    const polite = TRANSFORMS.items.filter((item) => item.operation === 'konjunktiv-hoeflich');
    for (const item of polite) {
      expect(
        /\b(könnt|würd|hätt|wär|dürft|sollt|müsst|bräucht|wüsst|fänd|ging|käm|gäb)/i.test(item.to),
        item.id,
      ).toBe(true);
    }
  });

  it('strips the quotation marks when converting to reported speech', () => {
    const reported = TRANSFORMS.items.filter((item) => item.operation === 'direkt-indirekt');
    expect(reported.length).toBeGreaterThan(10);
    for (const item of reported) {
      expect(/[„“]/.test(item.from), item.id).toBe(true);
      expect(/[„“]/.test(item.to), item.id).toBe(false);
    }
  });

  it('rejects an item whose sides are the same', () => {
    const result = compileTransformFile({
      version: '1',
      operations: [{ id: 'x', label: 'X', instruction: 'i', why: 'w', tag: 'verb.passive' }],
      items: [{ id: 'a', operation: 'x', from: 'Gleich.', to: 'Gleich.' }],
    });
    expect(result.issues.some((issue) => issue.severity === 'error')).toBe(true);
  });
});

describe('the chunks that ship', () => {
  it('compiles with no errors and no warnings', () => {
    expect(CHUNKS.issues).toEqual([]);
  });

  it('ships 120 chunks', () => {
    expect(CHUNKS.chunks).toHaveLength(120);
  });

  it('gives every group at least eight chunks', () => {
    for (const group of CHUNKS.groups) {
      expect(CHUNKS.countsByGroup[group.id] ?? 0, group.id).toBeGreaterThanOrEqual(8);
    }
  });

  it('gives every chunk a German example, not just a gloss', () => {
    for (const chunk of CHUNKS.chunks) {
      expect(chunk.example.length, chunk.id).toBeGreaterThan(chunk.phrase.length / 2);
    }
  });
});

describe('the free-write prompts that ship', () => {
  it('compiles with no errors and no warnings', () => {
    expect(PROMPTS.issues).toEqual([]);
  });

  /**
   * A model answer shorter than the task it models is a discouragement, not a
   * model. This caught five of mine.
   */
  it('gives every prompt a model that meets its own word floor', () => {
    for (const prompt of PROMPTS.prompts) {
      expect(countWords(prompt.model), prompt.id).toBeGreaterThanOrEqual(prompt.minWords);
    }
  });

  it('names what each model is demonstrating', () => {
    for (const prompt of PROMPTS.prompts) {
      expect(prompt.structures.length, prompt.id).toBeGreaterThanOrEqual(3);
    }
  });

  it('spans the levels', () => {
    const levels = new Set(PROMPTS.prompts.map((prompt) => prompt.cefr));
    expect(levels.has('A2')).toBe(true);
    expect(levels.has('B1')).toBe(true);
    expect(levels.has('B2')).toBe(true);
  });

  it('rejects a model that falls short', () => {
    const result = compilePromptFile({
      version: '1',
      prompts: [
        {
          id: 'x', cefr: 'B1', title: 'T', prompt: 'P', minWords: 100, maxWords: 150,
          targetTags: ['order.v2'], model: 'Zu kurz.', structures: ['a'],
        },
      ],
    });
    expect(result.issues.some((issue) => issue.severity === 'error')).toBe(true);
  });
});

describe('the speaking prompts that ship', () => {
  it('compiles with no errors', () => {
    expect(SPEAKING.issues).toEqual([]);
  });

  it('uses the four Goethe descriptors', () => {
    expect(SPEAKING.rubric.map((row) => row.id).sort()).toEqual([
      'accuracy',
      'coherence',
      'fluency',
      'range',
    ]);
  });

  it('gives every descriptor both a top and a bottom band', () => {
    for (const row of SPEAKING.rubric) {
      expect(row.band1.length, row.id).toBeGreaterThan(10);
      expect(row.band5.length, row.id).toBeGreaterThan(10);
    }
  });
});

// ---------------------------------------------------------------------------
// The productive card kinds (SPEC §3.8)
// ---------------------------------------------------------------------------

describe('productive card generation', () => {
  const engine = createScheduler({ retention: 0.9, enableFuzz: false });
  const newCard = () => engine.newCard(new Date('2026-07-26T09:00:00Z'));

  const sentence = (de: string, en = 'An English sentence.'): Sentence => ({
    id: 's900',
    de,
    en,
    cefr: 'A2',
    lexemeIds: [],
    clozeTargets: [{ start: 0, end: 3, text: de.slice(0, 3), tests: ['order.v2'] }],
    grammarTags: ['order.v2', 'case.gen'],
  });

  it('makes produce, listen-write and speak for any sentence', () => {
    const kinds = productiveCardsFor(sentence('Der Zug fährt ab.'), newCard).map((card) => card.kind);
    expect(kinds).toContain('produce');
    expect(kinds).toContain('listen-write');
    expect(kinds).toContain('speak');
  });

  it('adds a build card only when the sentence is short enough for tiles', () => {
    const short = productiveCardsFor(sentence('Der Zug fährt ab.'), newCard);
    expect(short.map((card) => card.kind)).toContain('build');

    const long = productiveCardsFor(
      sentence('Der Zug nach Berlin fährt heute wegen der Bauarbeiten leider erst um zwanzig Uhr ab.'),
      newCard,
    );
    expect(long.map((card) => card.kind)).not.toContain('build');
  });

  /** A mined sentence has no translation, so there is nothing to prompt with. */
  it('skips produce when the sentence has no English', () => {
    const kinds = productiveCardsFor(sentence('Der Zug fährt ab.', ''), newCard).map((card) => card.kind);
    expect(kinds).not.toContain('produce');
    expect(kinds).toContain('listen-write');
  });

  it('takes the whole sentence tags, since it tests the whole sentence', () => {
    const cards = productiveCardsFor(sentence('Der Zug fährt ab.'), newCard);
    for (const card of cards) {
      expect(card.skillTags).toEqual(['order.v2', 'case.gen']);
    }
  });

  it('gives every card a distinct, stable id', () => {
    const cards = productiveCardsFor(sentence('Der Zug fährt ab.'), newCard);
    const ids = cards.map((card) => card.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id.startsWith('s900:')).toBe(true);
  });

  it('starts every card unsuspended and not a leech', () => {
    for (const card of productiveCardsFor(sentence('Der Zug fährt ab.'), newCard)) {
      expect(card.suspended).toBe(false);
      expect(card.leech).toBe(false);
    }
  });
});
