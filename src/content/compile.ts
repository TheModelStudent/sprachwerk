/**
 * Turns authored content into runtime records: resolves each cloze target's
 * surface string to the { start, end } offsets SPEC §2 specifies, and reports
 * every problem it can find rather than dying on the first one.
 */
import type { Sentence, SkillTag } from '../types';
import { SENTENCE_TAGS } from '../types';
import { sentenceFileSchema, type SentenceFile } from './schema';

export type IssueSeverity = 'error' | 'warning';

export interface ContentIssue {
  severity: IssueSeverity;
  /** e.g. "sentences[3].clozeTargets[0].text" */
  path: string;
  sentenceId?: string;
  message: string;
}

export interface CompileResult {
  sentences: Sentence[];
  issues: ContentIssue[];
  /** Skill tags with at least one cloze target testing them. */
  coveredTags: SkillTag[];
  /** Non-audio skill tags with no coverage at all. */
  uncoveredTags: SkillTag[];
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

function isBoundary(char: string | undefined): boolean {
  return char === undefined || !WORD_CHAR.test(char);
}

/** Word-boundary-anchored search, so "der" does not match inside "wieder". */
export function findWordBoundaryOccurrences(haystack: string, needle: string): number[] {
  const out: number[] = [];
  if (needle.length === 0) return out;
  let from = 0;
  for (;;) {
    const index = haystack.indexOf(needle, from);
    if (index === -1) break;
    const before = haystack[index - 1];
    const after = haystack[index + needle.length];
    if (isBoundary(before) && isBoundary(after)) out.push(index);
    from = index + 1;
  }
  return out;
}

/** Parses and compiles. Throws only on a schema violation; other problems are issues. */
export function compileSentenceFile(raw: unknown): CompileResult {
  const parsed = sentenceFileSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      sentences: [],
      issues: parsed.error.issues.map((issue) => ({
        severity: 'error' as const,
        path: issue.path.join('.') || '(root)',
        message: issue.message,
      })),
      coveredTags: [],
      uncoveredTags: [...SENTENCE_TAGS],
    };
  }
  return compile(parsed.data);
}

export function compile(file: SentenceFile): CompileResult {
  const issues: ContentIssue[] = [];
  const sentences: Sentence[] = [];
  const seenIds = new Set<string>();
  const covered = new Set<SkillTag>();

  file.sentences.forEach((authored, sentenceIndex) => {
    const base = `sentences[${sentenceIndex}]`;
    const push = (severity: IssueSeverity, path: string, message: string): void => {
      issues.push({ severity, path, sentenceId: authored.id, message });
    };

    if (seenIds.has(authored.id)) {
      push('error', `${base}.id`, `duplicate id "${authored.id}"`);
    }
    seenIds.add(authored.id);

    if (authored.de.trim() !== authored.de) {
      push('warning', `${base}.de`, 'leading or trailing whitespace');
    }

    const spans: { start: number; end: number }[] = [];
    const targets: Sentence['clozeTargets'] = [];

    authored.clozeTargets.forEach((target, targetIndex) => {
      const path = `${base}.clozeTargets[${targetIndex}]`;
      const occurrences = findWordBoundaryOccurrences(authored.de, target.text);

      if (occurrences.length === 0) {
        const looseHit = authored.de.includes(target.text);
        push(
          'error',
          `${path}.text`,
          looseHit
            ? `"${target.text}" only occurs inside a larger word in "${authored.de}" — cloze targets must be whole words`
            : `"${target.text}" does not occur in "${authored.de}"`,
        );
        return;
      }
      if (occurrences.length > 1 && target.occurrence === undefined) {
        push(
          'error',
          `${path}.occurrence`,
          `"${target.text}" occurs ${occurrences.length} times — add "occurrence": 1..${occurrences.length}`,
        );
        return;
      }
      const which = (target.occurrence ?? 1) - 1;
      const start = occurrences[which];
      if (start === undefined) {
        push(
          'error',
          `${path}.occurrence`,
          `occurrence ${target.occurrence} requested but "${target.text}" occurs only ${occurrences.length} time(s)`,
        );
        return;
      }
      const end = start + target.text.length;

      const overlap = spans.find((span) => start < span.end && end > span.start);
      if (overlap) {
        push('error', `${path}.text`, `overlaps another cloze target at ${overlap.start}-${overlap.end}`);
        return;
      }
      spans.push({ start, end });

      const stray = target.tests.filter((tag) => !authored.grammarTags.includes(tag));
      if (stray.length > 0) {
        push(
          'warning',
          `${path}.tests`,
          `tests ${stray.join(', ')} but the sentence's grammarTags do not list them`,
        );
      }
      if (target.why && /[.!?]$/.test(target.why.trim())) {
        push('warning', `${path}.why`, 'omit the final full stop — it is appended by the grader');
      }

      for (const tag of target.tests) covered.add(tag);

      targets.push({
        start,
        end,
        text: target.text,
        tests: [...target.tests],
        ...(target.why ? { why: target.why } : {}),
      });
    });

    if (targets.length === 0) {
      push('error', `${base}.clozeTargets`, 'no usable cloze target — sentence produces no cards');
      return;
    }

    sentences.push({
      id: authored.id,
      de: authored.de,
      en: authored.en,
      cefr: authored.cefr,
      lexemeIds: authored.lexemeIds,
      clozeTargets: targets,
      grammarTags: [...authored.grammarTags],
      ...(authored.audioHint ? { audioHint: authored.audioHint } : {}),
      ...(authored.source ? { source: authored.source } : {}),
    });
  });

  // Only tags sentences.json is responsible for: the audio tags need the
  // listening modules, and the cognate tags belong to cognates.json.
  const uncovered = SENTENCE_TAGS.filter((tag) => !covered.has(tag));

  return {
    sentences,
    issues,
    coveredTags: SENTENCE_TAGS.filter((tag) => covered.has(tag)),
    uncoveredTags: uncovered,
  };
}

export function hasErrors(issues: readonly ContentIssue[]): boolean {
  return issues.some((issue) => issue.severity === 'error');
}

export function formatIssue(issue: ContentIssue): string {
  const id = issue.sentenceId ? ` (${issue.sentenceId})` : '';
  return `${issue.severity.toUpperCase()} ${issue.path}${id}: ${issue.message}`;
}
