import type Dexie from 'dexie';
import type { Transaction } from 'dexie';

/**
 * Schema migrations, versioned from v1 so there is never an "initial schema"
 * special case.
 *
 * Rules for adding a migration:
 *   1. NEVER edit an existing entry. Append a new one with version = last + 1.
 *   2. `stores` is a full Dexie store spec for the tables that CHANGE. Tables
 *      not mentioned carry over unchanged. Set a table to `null` to drop it.
 *   3. If existing rows need rewriting, add `upgrade`. It runs inside a
 *      transaction with the OLD data still present.
 *   4. Bump SCHEMA_VERSION and add the same version to the export envelope
 *      handling in db/transfer.ts.
 *
 * IndexedDB key rules that bite here: booleans are NOT valid keys, so
 * `suspended` and `leech` are deliberately not indexed and are filtered in JS.
 * Dates ARE valid keys, so `fsrs.due` is indexed directly.
 */

export interface Migration {
  version: number;
  stores: Record<string, string | null>;
  upgrade?: (tx: Transaction) => void | Promise<unknown>;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    stores: {
      lexemes: 'id, lemma, pos, cefr, freqRank, gender',
      sentences: 'id, cefr, *grammarTags',
      cards: 'id, kind, refId, fsrs.due, fsrs.state, *skillTags',
      errors: '++id, ts, skillTag, cardId, diffKind',
      reviewLog: '++id, ts, cardId',
      settings: 'id',
    },
  },
  {
    // Phase 1 — Cognate Bridge. Drill attempts are not FSRS reviews and do not
    // belong in reviewLog: they have no card, no rating and no interval. They
    // get their own table so per-rule accuracy is one indexed scan.
    version: 2,
    stores: {
      drillLog: '++id, ts, module, drill, itemId, *skillTags',
    },
  },
  {
    // Phase 2 — Word Factory. `ruleId` gets an index because the Gender Reflex
    // grid reads per-rule accuracy on every render, and that is a different
    // question from per-word accuracy (SPEC §3.3c: train the rule, not the word).
    version: 3,
    stores: {
      drillLog: '++id, ts, module, drill, itemId, ruleId, *skillTags',
    },
  },
  {
    // Phase 3 — Reader. `lexemeState` is what the coverage meter reads, and
    // `importedTexts` holds anything the learner pasted in. Both are learner
    // data, so both go in the export.
    version: 4,
    stores: {
      lexemeState: 'lemma, state, ts',
      importedTexts: 'id, ts',
    },
  },
  {
    // Phase 4 — Shadowing. Blobs are valid IndexedDB values (unlike booleans as
    // keys), so a take is stored whole and "Then vs Now" needs no file system.
    // Indexed on refId+ts because the only query is "oldest and newest take of
    // this sentence".
    version: 5,
    stores: {
      recordings: '++id, refId, ts, [refId+ts]',
    },
  },
  {
    // Phase 6 — Production. Writing is kept forever so month 1 can be reread in
    // month 4, which is the whole reason it is stored rather than scored and
    // discarded. Speaking takes carry the rubric scores; the audio itself lives
    // in `recordings` and is referenced.
    version: 6,
    stores: {
      writings: '++id, promptId, ts',
      speakingTakes: '++id, promptId, ts',
    },
  },
  {
    // Phase 7 — Diagnostics. A sitting is kept so the same set taken again in a
    // month is comparable; that comparison is the only thing a mock exam score
    // is actually good for.
    version: 7,
    stores: {
      examAttempts: '++id, setId, ts',
    },
  },
];

export const SCHEMA_VERSION: number =
  MIGRATIONS[MIGRATIONS.length - 1]?.version ?? 1;

export function applyMigrations(db: Dexie): void {
  for (const migration of MIGRATIONS) {
    const version = db.version(migration.version).stores(migration.stores);
    if (migration.upgrade) version.upgrade(migration.upgrade);
  }
}
