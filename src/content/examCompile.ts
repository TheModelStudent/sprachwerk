/**
 * Compiles mockExams.json (SPEC §3.9).
 *
 * The check that matters: every question's `answer` must actually index into its
 * own `options`, and every option list must have no duplicates. An exam whose
 * key is off by one teaches the wrong answer with the full authority of a mock
 * exam, which is worse than not having one.
 */
import type { MockExamSet } from '../types';
import { countWords } from '../engine/text';
import { mockExamFileSchema } from './schema';
import type { ContentIssue, IssueSeverity } from './compile';

export interface ExamCompileResult {
  sets: MockExamSet[];
  issues: ContentIssue[];
  /** Auto-scored question counts per set. */
  counts: { id: string; lesen: number; hoeren: number }[];
}

export function compileMockExamFile(raw: unknown): ExamCompileResult {
  const parsed = mockExamFileSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      sets: [],
      counts: [],
      issues: parsed.error.issues.map((issue) => ({
        severity: 'error' as const,
        path: issue.path.join('.') || '(root)',
        message: issue.message,
      })),
    };
  }

  const issues: ContentIssue[] = [];
  const push = (severity: IssueSeverity, path: string, message: string, id?: string): void => {
    issues.push({ severity, path, message, ...(id ? { sentenceId: id } : {}) });
  };

  const seen = new Set<string>();
  const counts: { id: string; lesen: number; hoeren: number }[] = [];

  parsed.data.sets.forEach((set, index) => {
    const base = `sets[${index}]`;
    if (seen.has(set.id)) push('error', `${base}.id`, `duplicate set "${set.id}"`, set.id);
    seen.add(set.id);

    let lesen = 0;
    let hoeren = 0;

    const checkQuestions = (
      section: string,
      passages: { id: string; questions: { prompt: string; options: string[]; answer: number }[] }[],
    ): number => {
      let total = 0;
      for (const passage of passages) {
        for (const [qi, question] of passage.questions.entries()) {
          total++;
          const path = `${base}.${section}.${passage.id}.q${qi}`;
          // The one that would silently teach a lie.
          if (question.answer >= question.options.length) {
            push('error', path, `answer index ${question.answer} is outside the option list`, set.id);
          }
          if (new Set(question.options).size !== question.options.length) {
            push('error', path, 'two options are identical', set.id);
          }
        }
      }
      return total;
    };

    lesen = checkQuestions('lesen', set.lesen);
    hoeren = checkQuestions('hoeren', set.hoeren);

    // A mock exam that is much shorter than the real one does not rehearse the
    // thing that makes exams hard, which is sustaining attention.
    if (lesen < 6) push('warning', `${base}.lesen`, `only ${lesen} reading questions`, set.id);
    if (hoeren < 4) push('warning', `${base}.hoeren`, `only ${hoeren} listening questions`, set.id);

    for (const task of set.schreiben) {
      const words = countWords(task.model);
      if (words < task.minWords) {
        push(
          'error',
          `${base}.schreiben.${task.id}`,
          `the model answer is ${words} words but the task asks for at least ${task.minWords}`,
          set.id,
        );
      }
    }

    counts.push({ id: set.id, lesen, hoeren });
  });

  const levels = new Set(parsed.data.sets.map((set) => set.level));
  for (const level of ['B1', 'B2'] as const) {
    const n = parsed.data.sets.filter((set) => set.level === level).length;
    if (n < 2) push('warning', 'sets', `only ${n} ${level} set(s) — SPEC §3.9 asks for two`);
  }
  if (levels.size < 2) push('warning', 'sets', 'only one level is covered');

  return { sets: parsed.data.sets, issues, counts };
}
