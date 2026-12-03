/**
 * Lexeme state and sentence mining (SPEC §3.5).
 *
 * Coverage is computed from what the learner knows, so this table is what makes
 * the i+1 selector mean anything. Two things are worth knowing:
 *
 * 1. The baseline is an ASSUMPTION, and it is labelled as one. Starting with an
 *    empty table makes every text read as 0% known and the "just right" sort
 *    useless on day one; assuming a whole CEFR band is known is a guess. So the
 *    guess is made explicitly, recorded with `source: 'baseline'`, and can be
 *    redone at a different level from Settings. Anything the learner marks by
 *    hand wins and is never overwritten by a re-baseline.
 *
 * 2. Mining must cost one keystroke. The whole path from "press m" to "card
 *    exists" is one function with no round trips beyond a single transaction.
 */
import { db, getSettings, type SprachwerkDB } from './schema';
import { createScheduler } from '../srs/fsrs';
import { clozeCardId, isMined, MINED_SOURCE } from './seed';
import type { Cefr, KnownState, LexemeState, ReviewCard, Sentence, SkillTag } from '../types';

export const CEFR_ORDER: readonly Cefr[] = ['A1', 'A2', 'B1', 'B2'];

/** Marks every lexeme at or below `level` as known, unless the learner has said otherwise. */
export async function baselineLexemeState(
  lexemes: readonly { lemma: string; cefr: Cefr }[],
  level: Cefr,
  database: SprachwerkDB = db,
): Promise<number> {
  const cutoff = CEFR_ORDER.indexOf(level);
  const now = Date.now();

  return database.transaction('rw', database.lexemeState, async () => {
    // A hand-marked lemma is evidence; a baseline is a guess. The guess never
    // overwrites the evidence.
    const manual = new Set(
      (await database.lexemeState.toArray())
        .filter((row) => row.source !== 'baseline')
        .map((row) => row.lemma),
    );

    const rows: LexemeState[] = lexemes
      .filter((lexeme) => !manual.has(lexeme.lemma))
      .filter((lexeme) => CEFR_ORDER.indexOf(lexeme.cefr) <= cutoff)
      .map((lexeme) => ({
        lemma: lexeme.lemma,
        state: 'known' as const,
        ts: now,
        source: 'baseline' as const,
      }));

    // Drop stale baseline rows above the new cutoff so lowering the level works.
    const stale = (await database.lexemeState.toArray()).filter(
      (row) => row.source === 'baseline' && !rows.some((next) => next.lemma === row.lemma),
    );
    if (stale.length > 0) await database.lexemeState.bulkDelete(stale.map((row) => row.lemma));
    if (rows.length > 0) await database.lexemeState.bulkPut(rows);
    return rows.length;
  });
}

export async function hasBaseline(database: SprachwerkDB = db): Promise<boolean> {
  return (await database.lexemeState.count()) > 0;
}

export async function setLexemeState(
  lemma: string,
  state: KnownState,
  database: SprachwerkDB = db,
): Promise<void> {
  await database.lexemeState.put({ lemma, state, ts: Date.now(), source: 'manual' });
}

export async function lexemeStateMap(database: SprachwerkDB = db): Promise<Map<string, KnownState>> {
  const rows = await database.lexemeState.toArray();
  return new Map(rows.map((row) => [row.lemma, row.state]));
}

// ---------------------------------------------------------------------------
// Mining
// ---------------------------------------------------------------------------

export { isMined, MINED_SOURCE } from './seed';

/**
 * A timestamp alone is not enough: `put` overwrites by primary key, so two
 * sentences mined inside the same millisecond would silently replace each other
 * and take the first card with them. The suffix makes the id collision-proof
 * while keeping it sortable by time.
 */
export function minedSentenceId(now: number = Date.now()): string {
  const suffix = Math.floor(Math.random() * 0x10000)
    .toString(36)
    .padStart(4, '0');
  return `mined-${now.toString(36)}-${suffix}`;
}

export interface MineRequest {
  /** The sentence exactly as it appeared in the text. */
  de: string;
  /** The gap, as a substring of `de`. */
  gap: string;
  /** Offsets of the gap within `de`, so a repeated word is unambiguous. */
  start: number;
  end: number;
  skillTags: SkillTag[];
  /** Which text it came from, for provenance. */
  origin: string;
  /** Optional English, if the learner bothered to type one. */
  en?: string;
}

export interface MineResult {
  sentenceId: string;
  cardId: string;
}

/**
 * Turns a sentence from a reader text into a cloze card. One transaction, no
 * validation round trip: SPEC §3.5 says mining over two seconds does not happen.
 */
export async function mineSentence(
  request: MineRequest,
  database: SprachwerkDB = db,
): Promise<MineResult> {
  const settings = await getSettings(database);
  const scheduler = createScheduler({
    retention: settings.retention,
    maximumInterval: settings.maximumInterval,
    enableFuzz: settings.enableFuzz,
  });

  const id = minedSentenceId();
  const sentence: Sentence = {
    id,
    de: request.de,
    en: request.en ?? '',
    cefr: 'B1',
    lexemeIds: [],
    clozeTargets: [
      {
        start: request.start,
        end: request.end,
        text: request.gap,
        tests: request.skillTags,
      },
    ],
    grammarTags: request.skillTags,
    source: `${MINED_SOURCE}:${request.origin}`,
  };

  const card: ReviewCard = {
    id: clozeCardId(id, 0),
    kind: 'cloze',
    refId: id,
    skillTags: request.skillTags,
    fsrs: scheduler.newCard(new Date()),
    suspended: false,
    leech: false,
    targetIndex: 0,
  };

  await database.transaction('rw', database.sentences, database.cards, async () => {
    await database.sentences.put(sentence);
    await database.cards.put(card);
  });

  return { sentenceId: id, cardId: card.id };
}

export async function minedSentences(database: SprachwerkDB = db): Promise<Sentence[]> {
  return (await database.sentences.toArray()).filter(isMined);
}
