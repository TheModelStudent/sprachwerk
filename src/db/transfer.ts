/**
 * Export / import of all learner progress as one JSON file. SPEC §1: "Never trap
 * the learner's data."
 *
 * Content is NOT included. Sentences live in /content under version control and
 * are reproducible; progress is not. The envelope records `contentVersion` so an
 * import against different content can warn instead of silently mismatching.
 *
 * Dates are the subtle part: `fsrs.due` and `fsrs.last_review` are Date objects
 * and JSON.stringify turns them into strings. Import revives them explicitly —
 * a string `due` would compare as never-due and quietly stall the scheduler.
 */
import { z } from 'zod';
import { db, type SprachwerkDB } from './schema';
import { SCHEMA_VERSION } from './migrations';
import { isMined } from './seed';
import { CONTENT_VERSION } from '../content/load';
import {
  DEFAULT_SETTINGS,
  DRILL_KINDS,
  SKILL_TAGS,
  type ExamAttempt,
  type ReaderText,
  type Recording,
  type ReviewCard,
  type Sentence,
  type Settings,
  type SpeakingTake,
  type Writing,
} from '../types';

const APP_ID = 'sprachwerk' as const;

const dateSchema = z.union([z.string(), z.number(), z.date()]).transform((value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`invalid date: ${String(value)}`);
  return date;
});

const fsrsCardSchema = z
  .object({
    due: dateSchema,
    stability: z.number(),
    difficulty: z.number(),
    elapsed_days: z.number(),
    scheduled_days: z.number(),
    learning_steps: z.number().default(0),
    reps: z.number(),
    lapses: z.number(),
    state: z.number().int().min(0).max(3),
    last_review: dateSchema.optional(),
  })
  .passthrough();

const cardSchema = z.object({
  id: z.string(),
  kind: z.enum(['produce', 'cloze', 'speak', 'build', 'listen-write', 'transform']),
  refId: z.string(),
  skillTags: z.array(z.enum(SKILL_TAGS)),
  fsrs: fsrsCardSchema,
  suspended: z.boolean(),
  leech: z.boolean(),
  targetIndex: z.number().int().nonnegative().optional(),
});

const errorEventSchema = z.object({
  id: z.number().optional(),
  ts: z.number(),
  skillTag: z.enum(SKILL_TAGS),
  cardId: z.string(),
  userAnswer: z.string(),
  correct: z.string(),
  diffKind: z.enum(['ending', 'wordorder', 'gender', 'lexical', 'spelling', 'omission']),
});

const reviewLogSchema = z.object({
  id: z.number().optional(),
  ts: z.number(),
  cardId: z.string(),
  skillTags: z.array(z.enum(SKILL_TAGS)).default([]),
  rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  verdict: z.enum(['correct', 'near-miss', 'incorrect']),
  diffKind: z.enum(['ending', 'wordorder', 'gender', 'lexical', 'spelling', 'omission']).optional(),
  stateBefore: z.number(),
  stabilityAfter: z.number(),
  difficultyAfter: z.number(),
  elapsedDays: z.number(),
  scheduledDays: z.number(),
  latencyMs: z.number().optional(),
});

const drillAttemptSchema = z.object({
  id: z.number().optional(),
  ts: z.number(),
  // Every module that writes a drill attempt. Adding a module without adding it
  // here would make its own exports fail to import — silently losing the
  // history of whichever module was newest.
  module: z.enum(['cognate', 'gender', 'compound', 'prefix', 'audio', 'grammar', 'produce']),
  drill: z.enum(DRILL_KINDS),
  itemId: z.string(),
  ruleId: z.string().optional(),
  skillTags: z.array(z.enum(SKILL_TAGS)),
  correct: z.boolean(),
  score: z.number(),
  answer: z.string(),
  expected: z.string(),
  latencyMs: z.number().optional(),
});

const settingsSchema = z
  .object({
    retention: z.number().min(0.5).max(0.99),
    maximumInterval: z.number().int().positive(),
    enableFuzz: z.boolean(),
    dailyNewLimit: z.number().int().nonnegative(),
    dailyReviewLimit: z.number().int().nonnegative(),
    ttsVoiceURI: z.string().nullable(),
    ttsRate: z.number().min(0.3).max(2),
    umlautAutoConvert: z.boolean(),
    umlautAutoConvertSS: z.boolean(),
    leechThreshold: z.number().int().positive(),
    seededContentVersion: z.string().nullable(),
    lastExportAt: z.number().nullable(),
  })
  .partial();

const lexemeStateSchema = z.object({
  lemma: z.string(),
  state: z.enum(['known', 'learning', 'unknown']),
  ts: z.number(),
  source: z.enum(['baseline', 'manual', 'mined']),
});

const posSchema = z.enum([
  'noun', 'verb', 'adj', 'adv', 'prep', 'conj', 'particle', 'phrase', 'det', 'pron', 'num',
]);

const readerTextSchema = z.object({
  id: z.string(),
  title: z.string(),
  subtitle: z.string(),
  cefr: z.enum(['A1', 'A2', 'B1', 'B2']),
  paragraphs: z.array(z.string()),
  wordCount: z.number().int().nonnegative(),
  questions: z.array(z.object({ question: z.string(), answers: z.array(z.string()) })).default([]),
  summary: z.string().default(''),
  glossary: z
    .array(
      z.object({
        lemma: z.string(),
        pos: posSchema,
        gender: z.enum(['m', 'f', 'n']).optional(),
        gloss: z.string(),
      }),
    )
    .default([]),
  imported: z.boolean().optional(),
  source: z.string().optional(),
});

/**
 * A mined sentence is progress, not content: it exists only in IndexedDB and
 * cannot be reproduced from /content, so unlike the seeded sentences it has to
 * travel with the export or it is lost.
 */
const minedSentenceSchema = z.object({
  id: z.string(),
  de: z.string(),
  en: z.string(),
  cefr: z.enum(['A1', 'A2', 'B1', 'B2']),
  lexemeIds: z.array(z.string()).default([]),
  clozeTargets: z.array(
    z.object({
      start: z.number().int().nonnegative(),
      end: z.number().int().nonnegative(),
      text: z.string().optional(),
      tests: z.array(z.enum(SKILL_TAGS)),
      why: z.string().optional(),
    }),
  ),
  grammarTags: z.array(z.enum(SKILL_TAGS)).default([]),
  audioHint: z.string().optional(),
  source: z.string().optional(),
});

const writingSchema = z.object({
  promptId: z.string(),
  ts: z.number(),
  text: z.string(),
  wordCount: z.number().int().nonnegative(),
  selfTags: z.array(z.enum(SKILL_TAGS)).default([]),
  selfScore: z.number().optional(),
  notes: z.string().optional(),
});

const speakingTakeSchema = z.object({
  promptId: z.string(),
  ts: z.number(),
  durationMs: z.number(),
  scores: z.record(z.string(), z.number()).default({}),
  recordingId: z.number().optional(),
  notes: z.string().optional(),
});

const examAttemptSchema = z.object({
  setId: z.string(),
  ts: z.number(),
  lesen: z.object({ correct: z.number(), total: z.number() }),
  hoeren: z.object({ correct: z.number(), total: z.number() }),
  schreibenWords: z.number(),
  schreibenSelf: z.number().optional(),
  sprechenSelf: z.number().optional(),
  minutesTaken: z.number(),
});

const recordingSchema = z.object({
  refId: z.string(),
  ts: z.number(),
  mimeType: z.string(),
  durationMs: z.number(),
  peaks: z.array(z.number()).default([]),
  /** base64, no data: prefix. */
  audio: z.string(),
});

export const envelopeSchema = z.object({
  app: z.literal(APP_ID),
  schemaVersion: z.number().int().positive(),
  exportedAt: z.string(),
  contentVersion: z.string(),
  settings: settingsSchema,
  cards: z.array(cardSchema),
  errors: z.array(errorEventSchema),
  reviewLog: z.array(reviewLogSchema),
  // Added in schema v2. Defaulted so a v1 export still imports cleanly.
  drillLog: z.array(drillAttemptSchema).default([]),
  // Added in schema v4, same reasoning: a v1-v3 export simply has none of these.
  lexemeState: z.array(lexemeStateSchema).default([]),
  importedTexts: z.array(readerTextSchema).default([]),
  minedSentences: z.array(minedSentenceSchema).default([]),
  // Added in schema v5. Audio is base64 here: it is the learner's data and the
  // brief says never trap it, so a shadowing take travels with everything else
  // rather than being silently left behind. Cost is roughly 1.4x the raw audio.
  recordings: z.array(recordingSchema).default([]),
  // Added in schema v6. Writing is kept forever by design (SPEC §3.7 wants
  // month 1 rereadable in month 4), so losing it on export would defeat the
  // point of storing it.
  writings: z.array(writingSchema).default([]),
  speakingTakes: z.array(speakingTakeSchema).default([]),
  // Added in schema v7 and, until now, written to the database but never put in
  // the envelope — so every export silently dropped the learner's mock exam
  // sittings, and every import deleted the ones already there. A sitting exists
  // only to be compared with the same set taken a month later, so losing it
  // destroyed the single thing it was for. Defaulted, so exports written before
  // this fix still import.
  examAttempts: z.array(examAttemptSchema).default([]),
});

export type ExportEnvelope = z.infer<typeof envelopeSchema>;

/** Blob → base64 without pulling the whole thing through a data URL twice. */
async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const CHUNK = 0x8000; // btoa chokes on very large spreads
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

/**
 * `stamp` records the moment as the last export, which silences the reminder
 * banner. An automatic folder backup passes false: it keeps its own journal,
 * and letting it clear that banner would tell the learner they had taken a
 * copy they can hold when they had not.
 */
export async function exportProgress(
  database: SprachwerkDB = db,
  { stamp = true }: { stamp?: boolean } = {},
): Promise<string> {
  const [
    settings,
    cards,
    errors,
    reviewLog,
    drillLog,
    lexemeState,
    importedTexts,
    sentences,
    takes,
    writings,
    speakingTakes,
    examAttempts,
  ] = await Promise.all([
    database.settings.get('app'),
    database.cards.toArray(),
    database.errors.toArray(),
    database.reviewLog.toArray(),
    database.drillLog.toArray(),
    database.lexemeState.toArray(),
    database.importedTexts.toArray(),
    database.sentences.toArray(),
    database.recordings.toArray(),
    database.writings.toArray(),
    database.speakingTakes.toArray(),
    database.examAttempts.toArray(),
  ]);

  const recordings = await Promise.all(
    takes.map(async (take) => ({
      refId: take.refId,
      ts: take.ts,
      mimeType: take.mimeType,
      durationMs: take.durationMs,
      peaks: take.peaks,
      audio: await blobToBase64(take.blob),
    })),
  );

  const envelope = {
    app: APP_ID,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    contentVersion: CONTENT_VERSION,
    settings: settings ?? DEFAULT_SETTINGS,
    cards,
    errors,
    reviewLog,
    drillLog,
    lexemeState,
    importedTexts,
    // Seeded sentences are reproducible from /content; mined ones are not.
    minedSentences: sentences.filter(isMined),
    recordings,
    writings,
    speakingTakes,
    examAttempts,
  };

  // Stamped here rather than in the UI, so an export triggered from the command
  // palette silences the reminder just as an export from Settings does.
  if (stamp) {
    await database.settings.put({
      ...DEFAULT_SETTINGS,
      ...(settings ?? {}),
      id: 'app',
      lastExportAt: Date.now(),
    });
  }

  return JSON.stringify(envelope, null, 2);
}

export interface ImportReport {
  cards: number;
  errors: number;
  reviewLog: number;
  drillLog: number;
  lexemeState: number;
  importedTexts: number;
  minedSentences: number;
  recordings: number;
  writings: number;
  speakingTakes: number;
  examAttempts: number;
  contentVersionMatches: boolean;
  importedContentVersion: string;
}

/**
 * Replaces all progress. Destructive by design — a merge would need conflict
 * rules for FSRS state that do not have a defensible answer. The caller must
 * confirm first.
 */
export async function importProgress(
  json: string,
  database: SprachwerkDB = db,
): Promise<ImportReport> {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error('Not valid JSON.');
  }

  const parsed = envelopeSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new Error(
      `Not a Sprachwerk export${first ? `: ${first.path.join('.')} — ${first.message}` : '.'}`,
    );
  }
  const envelope = parsed.data;
  if (envelope.schemaVersion > SCHEMA_VERSION) {
    throw new Error(
      `Export is from a newer version (schema ${envelope.schemaVersion} > ${SCHEMA_VERSION}). Update the app first.`,
    );
  }

  const cards: ReviewCard[] = envelope.cards.map((card) => ({
    ...card,
    fsrs: {
      ...card.fsrs,
      due: card.fsrs.due,
      ...(card.fsrs.last_review ? { last_review: card.fsrs.last_review } : {}),
    },
  })) as ReviewCard[];

  const settings: Settings = { ...DEFAULT_SETTINGS, ...envelope.settings, id: 'app' };

  // Array form: Dexie's varargs overload tops out at five tables.
  await database.transaction(
    'rw',
    [
      database.cards,
      database.errors,
      database.reviewLog,
      database.drillLog,
      database.lexemeState,
      database.importedTexts,
      database.recordings,
      database.writings,
      database.speakingTakes,
      database.examAttempts,
      database.sentences,
      database.settings,
    ],
    async () => {
      await Promise.all([
        database.cards.clear(),
        database.errors.clear(),
        database.reviewLog.clear(),
        database.drillLog.clear(),
        database.lexemeState.clear(),
        database.importedTexts.clear(),
        database.recordings.clear(),
        database.writings.clear(),
        database.speakingTakes.clear(),
        database.examAttempts.clear(),
      ]);
      // Only the mined sentences are cleared — the seeded ones are reinstated by
      // the next seed() and clearing them here would break every content card
      // until then.
      const staleMined = (await database.sentences.toArray()).filter(isMined);
      if (staleMined.length > 0) {
        await database.sentences.bulkDelete(staleMined.map((sentence) => sentence.id));
      }

      await database.cards.bulkPut(cards);
      if (envelope.errors.length > 0) await database.errors.bulkPut(envelope.errors);
      if (envelope.reviewLog.length > 0) await database.reviewLog.bulkPut(envelope.reviewLog);
      if (envelope.drillLog.length > 0) await database.drillLog.bulkPut(envelope.drillLog);
      if (envelope.lexemeState.length > 0) {
        await database.lexemeState.bulkPut(envelope.lexemeState);
      }
      if (envelope.importedTexts.length > 0) {
        await database.importedTexts.bulkPut(envelope.importedTexts as ReaderText[]);
      }
      if (envelope.minedSentences.length > 0) {
        await database.sentences.bulkPut(envelope.minedSentences as Sentence[]);
      }
      if (envelope.recordings.length > 0) {
        await database.recordings.bulkAdd(
          envelope.recordings.map((take) => ({
            refId: take.refId,
            ts: take.ts,
            mimeType: take.mimeType,
            durationMs: take.durationMs,
            peaks: take.peaks,
            blob: base64ToBlob(take.audio, take.mimeType),
          })) as Recording[],
        );
      }
      if (envelope.writings.length > 0) {
        await database.writings.bulkAdd(envelope.writings as Writing[]);
      }
      if (envelope.speakingTakes.length > 0) {
        await database.speakingTakes.bulkAdd(envelope.speakingTakes as SpeakingTake[]);
      }
      if (envelope.examAttempts.length > 0) {
        await database.examAttempts.bulkAdd(envelope.examAttempts as ExamAttempt[]);
      }
      await database.settings.put(settings);
    },
  );

  return {
    cards: cards.length,
    errors: envelope.errors.length,
    reviewLog: envelope.reviewLog.length,
    drillLog: envelope.drillLog.length,
    lexemeState: envelope.lexemeState.length,
    importedTexts: envelope.importedTexts.length,
    minedSentences: envelope.minedSentences.length,
    recordings: envelope.recordings.length,
    writings: envelope.writings.length,
    speakingTakes: envelope.speakingTakes.length,
    examAttempts: envelope.examAttempts.length,
    contentVersionMatches: envelope.contentVersion === CONTENT_VERSION,
    importedContentVersion: envelope.contentVersion,
  };
}

export function suggestedFilename(now: Date = new Date()): string {
  const stamp = now.toISOString().slice(0, 10);
  return `sprachwerk-progress-${stamp}.json`;
}
