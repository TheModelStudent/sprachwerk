/**
 * Compiles the production content (SPEC §3.7): transforms, chunks, free-write
 * prompts and speaking prompts.
 *
 * The check that earns its keep here is on the transform items: **the two sides
 * must actually differ, and they must differ in the way the operation claims.**
 * An "active → passive" item whose target contains no `werden` is not a passive
 * transformation, and drilling it teaches the operation wrong.
 */
import type {
  ChunkGroup,
  DiscourseChunk,
  SpeakingPrompt,
  SpeakingRubricRow,
  TransformItem,
  TransformOperation,
  WritingPrompt,
} from '../types';
import { countWords } from '../engine/text';
import {
  chunkFileSchema,
  promptFileSchema,
  speakingFileSchema,
  transformFileSchema,
} from './schema';
import type { ContentIssue, IssueSeverity } from './compile';

function schemaIssues(error: { issues: { path: (string | number)[]; message: string }[] }): ContentIssue[] {
  return error.issues.map((issue) => ({
    severity: 'error' as const,
    path: issue.path.join('.') || '(root)',
    message: issue.message,
  }));
}

// ---------------------------------------------------------------------------

export interface TransformCompileResult {
  operations: TransformOperation[];
  items: TransformItem[];
  issues: ContentIssue[];
  countsByOperation: Record<string, number>;
}

/**
 * A shape the target of each operation must show. This is what turns "is this
 * item filed correctly?" into a check rather than a hope — the same independent
 * verification as the cognate bracket markers and the ablaut cross-check.
 */
const OPERATION_SHAPE: Record<string, { holds: (to: string, from: string) => boolean; describe: string }> = {
  'aktiv-passiv': {
    holds: (to) => /\b(wird|werden|wurde|wurden|worden)\b/i.test(to),
    describe: 'a form of werden',
  },
  'passiv-aktiv': { holds: (to) => /\bman\b/i.test(to), describe: 'man' },
  'weil-deshalb': {
    holds: (to) => /\b(deshalb|deswegen|darum)\b/i.test(to),
    describe: 'deshalb',
  },
  'praeteritum-perfekt': {
    holds: (to) => /\b(habe|hat|haben|hast|habt|bin|ist|sind|bist|seid)\b/i.test(to),
    describe: 'a perfect auxiliary',
  },
  'konjunktiv-hoeflich': {
    holds: (to) => /\b(könnt|würd|hätt|wär|dürft|sollt|müsst|bräucht|wüsst|fänd|ging|käm|gäb)/i.test(to),
    describe: 'a Konjunktiv II form',
  },
  /**
   * Structural rather than lexical. Konjunktiv I in the third person is just
   * stem + -e, so listing forms means listing every verb in German — `komme`
   * and `stelle` are as much Konjunktiv I as `sei` is. What can be checked is
   * that the transformation actually HAPPENED: the quotation marks are gone and
   * the reported clause has been attached with a comma.
   */
  'direkt-indirekt': {
    holds: (to, from) => !/[„“"]/.test(to) && to.includes(',') && /[„“"]/.test(from),
    describe: 'reported speech (quotes removed, clause attached with a comma)',
  },
};

export function compileTransformFile(raw: unknown): TransformCompileResult {
  const parsed = transformFileSchema.safeParse(raw);
  if (!parsed.success) {
    return { operations: [], items: [], countsByOperation: {}, issues: schemaIssues(parsed.error) };
  }

  const file = parsed.data;
  const issues: ContentIssue[] = [];
  const push = (severity: IssueSeverity, path: string, message: string, id?: string): void => {
    issues.push({ severity, path, message, ...(id ? { sentenceId: id } : {}) });
  };

  const operationIds = new Set(file.operations.map((operation) => operation.id));
  const countsByOperation: Record<string, number> = {};
  const seen = new Set<string>();
  const items: TransformItem[] = [];

  file.items.forEach((item, index) => {
    const path = `items[${index}]`;
    if (!operationIds.has(item.operation)) {
      push('error', `${path}.operation`, `unknown operation "${item.operation}"`, item.id);
      return;
    }
    if (seen.has(item.id)) {
      push('error', `${path}.id`, `duplicate id "${item.id}"`, item.id);
      return;
    }
    seen.add(item.id);

    if (item.from === item.to) {
      push('error', path, 'the two sides are identical — nothing is being transformed', item.id);
      return;
    }

    const shape = OPERATION_SHAPE[item.operation];
    if (shape && !shape.holds(item.to, item.from)) {
      push(
        'warning',
        `${path}.to`,
        `filed under ${item.operation} but the target contains no ${shape.describe}`,
        item.id,
      );
    }

    countsByOperation[item.operation] = (countsByOperation[item.operation] ?? 0) + 1;
    items.push(item);
  });

  for (const operation of file.operations) {
    if ((countsByOperation[operation.id] ?? 0) < 10) {
      push(
        'warning',
        `operations.${operation.id}`,
        `only ${countsByOperation[operation.id] ?? 0} items — an operation needs at least 10 to be drillable`,
        operation.id,
      );
    }
  }

  return { operations: file.operations, items, issues, countsByOperation };
}

// ---------------------------------------------------------------------------

export interface ChunkCompileResult {
  groups: ChunkGroup[];
  chunks: DiscourseChunk[];
  issues: ContentIssue[];
  countsByGroup: Record<string, number>;
}

export function compileChunkFile(raw: unknown): ChunkCompileResult {
  const parsed = chunkFileSchema.safeParse(raw);
  if (!parsed.success) {
    return { groups: [], chunks: [], countsByGroup: {}, issues: schemaIssues(parsed.error) };
  }

  const file = parsed.data;
  const issues: ContentIssue[] = [];
  const groupIds = new Set(file.groups.map((group) => group.id));
  const countsByGroup: Record<string, number> = {};
  const seen = new Set<string>();
  const chunks: DiscourseChunk[] = [];

  file.chunks.forEach((chunk, index) => {
    const path = `chunks[${index}]`;
    if (!groupIds.has(chunk.group)) {
      issues.push({ severity: 'error', path: `${path}.group`, message: `unknown group "${chunk.group}"`, sentenceId: chunk.id });
      return;
    }
    if (seen.has(chunk.id)) {
      issues.push({ severity: 'error', path: `${path}.id`, message: `duplicate id "${chunk.id}"`, sentenceId: chunk.id });
      return;
    }
    seen.add(chunk.id);

    // A chunk is drilled IN CONTEXT, so the example has to actually use it.
    // Only the FIRST segment is checked: a two-part chunk like "Zwar … aber …"
    // never appears contiguously in a real sentence, so comparing the whole
    // phrase would flag every correct example. Punctuation is stripped because
    // the example inflects around it ("Moment mal, das …").
    const head = chunk.phrase
      .split(/…|\.\.\.|\//)[0]
      ?.replace(/[,.:;!?„“"]/g, '')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .join(' ') ?? '';
    const exampleBare = chunk.example.replace(/[,.:;!?„“"]/g, '').toLowerCase();
    if (head.length > 2 && !exampleBare.includes(head.toLowerCase())) {
      issues.push({
        severity: 'warning',
        path: `${path}.example`,
        message: `the example does not appear to contain "${head}"`,
        sentenceId: chunk.id,
      });
    }

    countsByGroup[chunk.group] = (countsByGroup[chunk.group] ?? 0) + 1;
    chunks.push(chunk);
  });

  return { groups: file.groups, chunks, issues, countsByGroup };
}

// ---------------------------------------------------------------------------

export interface PromptCompileResult {
  prompts: WritingPrompt[];
  issues: ContentIssue[];
}

export function compilePromptFile(raw: unknown): PromptCompileResult {
  const parsed = promptFileSchema.safeParse(raw);
  if (!parsed.success) return { prompts: [], issues: schemaIssues(parsed.error) };

  const issues: ContentIssue[] = [];
  const seen = new Set<string>();

  parsed.data.prompts.forEach((prompt, index) => {
    const path = `prompts[${index}]`;
    if (seen.has(prompt.id)) {
      issues.push({ severity: 'error', path: `${path}.id`, message: `duplicate id "${prompt.id}"`, sentenceId: prompt.id });
    }
    seen.add(prompt.id);

    if (prompt.minWords >= prompt.maxWords) {
      issues.push({ severity: 'error', path, message: 'minWords is not below maxWords', sentenceId: prompt.id });
    }

    // The model answer has to be a real answer to the question it is modelling:
    // one that falls short of the length the learner is being asked for is not
    // a model, it is a discouragement.
    const words = countWords(prompt.model);
    if (words < prompt.minWords) {
      issues.push({
        severity: 'error',
        path: `${path}.model`,
        message: `the model answer is ${words} words but the task asks for at least ${prompt.minWords}`,
        sentenceId: prompt.id,
      });
    }
    if (words > prompt.maxWords * 1.3) {
      issues.push({
        severity: 'warning',
        path: `${path}.model`,
        message: `the model answer is ${words} words against a ${prompt.maxWords}-word ceiling`,
        sentenceId: prompt.id,
      });
    }
  });

  return { prompts: parsed.data.prompts, issues };
}

// ---------------------------------------------------------------------------

export interface SpeakingCompileResult {
  rubric: SpeakingRubricRow[];
  prompts: SpeakingPrompt[];
  issues: ContentIssue[];
}

export function compileSpeakingFile(raw: unknown): SpeakingCompileResult {
  const parsed = speakingFileSchema.safeParse(raw);
  if (!parsed.success) return { rubric: [], prompts: [], issues: schemaIssues(parsed.error) };

  const issues: ContentIssue[] = [];
  const seen = new Set<string>();
  for (const prompt of parsed.data.prompts) {
    if (seen.has(prompt.id)) {
      issues.push({ severity: 'error', path: 'prompts', message: `duplicate id "${prompt.id}"`, sentenceId: prompt.id });
    }
    seen.add(prompt.id);
  }

  return { rubric: parsed.data.rubric, prompts: parsed.data.prompts, issues };
}
