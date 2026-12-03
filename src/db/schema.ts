import Dexie, { type Table } from 'dexie';
import { applyMigrations } from './migrations';
import type {
  DrillAttempt,
  ExamAttempt,
  LexemeState,
  ReaderText,
  ErrorEvent,
  Lexeme,
  Recording,
  ReviewCard,
  ReviewLogRow,
  Sentence,
  Settings,
  SpeakingTake,
  Writing,
} from '../types';
import { DEFAULT_SETTINGS } from '../types';

export class SprachwerkDB extends Dexie {
  lexemes!: Table<Lexeme, string>;
  sentences!: Table<Sentence, string>;
  cards!: Table<ReviewCard, string>;
  errors!: Table<ErrorEvent, number>;
  reviewLog!: Table<ReviewLogRow, number>;
  drillLog!: Table<DrillAttempt, number>;
  lexemeState!: Table<LexemeState, string>;
  importedTexts!: Table<ReaderText, string>;
  recordings!: Table<Recording, number>;
  writings!: Table<Writing, number>;
  speakingTakes!: Table<SpeakingTake, number>;
  examAttempts!: Table<ExamAttempt, number>;
  settings!: Table<Settings, string>;

  constructor(name = 'sprachwerk') {
    super(name);
    applyMigrations(this);
  }
}

export const db = new SprachwerkDB();

/** Reads the single settings row, creating it from defaults on first run. */
export async function getSettings(database: SprachwerkDB = db): Promise<Settings> {
  const existing = await database.settings.get('app');
  if (existing) {
    // Merge forward so a settings field added in a later release is populated
    // without needing a migration.
    return { ...DEFAULT_SETTINGS, ...existing, id: 'app' };
  }
  await database.settings.put(DEFAULT_SETTINGS);
  return DEFAULT_SETTINGS;
}

export async function patchSettings(
  patch: Partial<Omit<Settings, 'id'>>,
  database: SprachwerkDB = db,
): Promise<Settings> {
  const current = await getSettings(database);
  const next: Settings = { ...current, ...patch, id: 'app' };
  await database.settings.put(next);
  return next;
}
