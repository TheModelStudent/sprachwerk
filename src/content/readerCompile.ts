/**
 * Compiles lexicon.json and readers/*.json.
 *
 * The check that matters here is the coverage report: for every shipped text,
 * how much of it can the app actually gloss? A reader whose vocabulary the
 * dictionary does not cover produces empty gloss cards, which is exactly the
 * friction SPEC §3.5 exists to remove — so the number is printed on every run
 * rather than left to be discovered in use.
 */
import type { GlossaryEntry, Lexeme, ReaderText } from '../types';
import { lemmatize } from '../engine/lemma';
import { tokenize } from '../engine/text';
import { lexiconFileSchema, readerTextSchema, type LexiconFile } from './schema';
import type { ContentIssue, IssueSeverity } from './compile';

export interface LexiconCompileResult {
  lexemes: Lexeme[];
  issues: ContentIssue[];
}

export function compileLexiconFile(raw: unknown): LexiconCompileResult {
  const parsed = lexiconFileSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      lexemes: [],
      issues: parsed.error.issues.map((issue) => ({
        severity: 'error' as const,
        path: issue.path.join('.') || '(root)',
        message: issue.message,
      })),
    };
  }
  return compileLexicon(parsed.data);
}

export function compileLexicon(file: LexiconFile): LexiconCompileResult {
  const issues: ContentIssue[] = [];
  const push = (severity: IssueSeverity, path: string, message: string, id?: string): void => {
    issues.push({ severity, path, message, ...(id ? { sentenceId: id } : {}) });
  };

  const lexemes: Lexeme[] = [];
  const seen = new Set<string>();

  file.lexemes.forEach((entry, index) => {
    const path = `lexemes[${index}]`;
    if (seen.has(entry.lemma)) {
      push('error', `${path}.lemma`, `duplicate lemma "${entry.lemma}"`, entry.lemma);
      return;
    }
    seen.add(entry.lemma);

    // German capitalises nouns and only nouns — the same check that keeps the
    // cognate corpus honest.
    const first = entry.lemma.charAt(0);
    const capitalised = first === first.toUpperCase() && first !== first.toLowerCase();
    if (entry.pos === 'noun' && !capitalised) {
      push('error', `${path}.lemma`, `"${entry.lemma}" is a noun and must be capitalised`, entry.lemma);
    }
    if (entry.pos !== 'noun' && capitalised) {
      push('warning', `${path}.lemma`, `"${entry.lemma}" is capitalised but is not a noun`, entry.lemma);
    }
    if (entry.pos === 'noun' && !entry.gender) {
      push('error', `${path}.gender`, `noun "${entry.lemma}" needs a gender`, entry.lemma);
    }
    if (entry.pos !== 'noun' && entry.gender) {
      push('error', `${path}.gender`, `"${entry.lemma}" is not a noun but has a gender`, entry.lemma);
    }

    lexemes.push({
      id: `lex:${entry.lemma.toLowerCase()}`,
      lemma: entry.lemma,
      pos: entry.pos,
      gloss: entry.gloss.split(',').map((part) => part.trim()).filter(Boolean),
      cefr: entry.cefr,
      freqRank: entry.freqRank,
      ...(entry.gender ? { gender: entry.gender } : {}),
      ...(entry.plural ? { plural: entry.plural } : {}),
      ...(entry.pos === 'verb'
        ? {
            verb: {
              class: 'weak' as const,
              aux: 'haben' as const,
              valency: {
                ...(entry.valencyCase ? { case: entry.valencyCase } : {}),
                ...(entry.valencyPrep ? { preposition: entry.valencyPrep } : {}),
                ...(entry.reflexive ? { reflexive: entry.reflexive } : {}),
              },
            },
          }
        : {}),
    });
  });

  return { lexemes, issues };
}

// ---------------------------------------------------------------------------
// readers/*.json
// ---------------------------------------------------------------------------

export interface ReaderCompileResult {
  texts: ReaderText[];
  issues: ContentIssue[];
  /** Per text: share of tokens the app can gloss from lexicon + glossary. */
  dictionaryCoverage: { id: string; ratio: number; missing: string[] }[];
}

export function compileReaderTexts(
  raws: readonly unknown[],
  lexemes: readonly Lexeme[],
): ReaderCompileResult {
  const issues: ContentIssue[] = [];
  const push = (severity: IssueSeverity, path: string, message: string, id?: string): void => {
    issues.push({ severity, path, message, ...(id ? { sentenceId: id } : {}) });
  };

  const texts: ReaderText[] = [];
  const seen = new Set<string>();

  raws.forEach((raw, index) => {
    const parsed = readerTextSchema.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        push('error', `readers[${index}].${issue.path.join('.')}`, issue.message);
      }
      return;
    }
    const text = parsed.data;
    if (seen.has(text.id)) {
      push('error', `readers[${index}].id`, `duplicate text id "${text.id}"`, text.id);
      return;
    }
    seen.add(text.id);

    const actual = text.paragraphs.reduce((sum, p) => sum + tokenize(p).length, 0);
    if (Math.abs(actual - text.wordCount) > 3) {
      push('error', `readers[${index}].wordCount`, `says ${text.wordCount} but counts ${actual}`, text.id);
    }
    // SPEC §3.5 asks for 300-900 words. Outside that a text is either too short
    // to build momentum or too long to finish in one sitting.
    if (actual < 300 || actual > 900) {
      push('warning', `readers[${index}].paragraphs`, `${actual} words, outside the 300-900 range`, text.id);
    }
    if (text.questions.length < 5) {
      push('warning', `readers[${index}].questions`, `only ${text.questions.length} questions (5 expected)`, text.id);
    }
    const summarySentences = text.summary.split(/[.!?]+\s/).filter(Boolean).length;
    if (summarySentences < 2 || summarySentences > 4) {
      push('warning', `readers[${index}].summary`, `${summarySentences} sentences (3 expected)`, text.id);
    }
    for (const question of text.questions) {
      if (!question.question.trim().endsWith('?')) {
        push('warning', `readers[${index}].questions`, `"${question.question}" is not a question`, text.id);
      }
    }

    texts.push({ ...text, glossary: text.glossary as GlossaryEntry[] });
  });

  // --- dictionary coverage -------------------------------------------------
  const lexiconLemmas = new Set(lexemes.map((lexeme) => lexeme.lemma));
  const dictionaryCoverage = texts.map((text) => {
    const glossary = new Set(text.glossary.map((entry) => entry.lemma));
    const has = (candidate: string): boolean =>
      lexiconLemmas.has(candidate) || glossary.has(candidate);
    let total = 0;
    let covered = 0;
    const missing = new Map<string, number>();
    for (const paragraph of text.paragraphs) {
      for (const token of tokenize(paragraph)) {
        total++;
        const result = lemmatize(token.text, { has });
        if (result.known) covered++;
        else missing.set(result.lemma, (missing.get(result.lemma) ?? 0) + 1);
      }
    }
    return {
      id: text.id,
      ratio: total > 0 ? covered / total : 0,
      missing: [...missing.entries()].sort((a, b) => b[1] - a[1]).map(([lemma]) => lemma),
    };
  });

  return { texts, issues, dictionaryCoverage };
}
