/**
 * Compiles minimalPairs.json (SPEC §3.6.4).
 *
 * The check that earns its keep here is the one that verifies a pair really is
 * MINIMAL — that the two words differ in exactly the contrast they are filed
 * under. A pair filed under "vowel length" that actually differs in three sounds
 * teaches nothing, because failing it tells the learner nothing specific. The
 * same reasoning as the cognate marker check in cognateCompile.ts.
 */
import type { MinimalPair, PairContrast } from '../types';
import { classifyPronPair } from '../engine/pronunciation';
import { minimalPairFileSchema, type MinimalPairFile } from './schema';
import type { ContentIssue, IssueSeverity } from './compile';

export interface MinimalPairCompileResult {
  contrasts: PairContrast[];
  pairs: MinimalPair[];
  issues: ContentIssue[];
  countsByContrast: Record<string, number>;
  /** How many pairs the pronunciation classifier independently agrees with. */
  agreement: { checked: number; agreed: number };
}

export function compileMinimalPairFile(raw: unknown): MinimalPairCompileResult {
  const parsed = minimalPairFileSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      contrasts: [],
      pairs: [],
      countsByContrast: {},
      agreement: { checked: 0, agreed: 0 },
      issues: parsed.error.issues.map((issue) => ({
        severity: 'error' as const,
        path: issue.path.join('.') || '(root)',
        message: issue.message,
      })),
    };
  }
  return compileMinimalPairs(parsed.data);
}

export function compileMinimalPairs(file: MinimalPairFile): MinimalPairCompileResult {
  const issues: ContentIssue[] = [];
  const push = (severity: IssueSeverity, path: string, message: string, id?: string): void => {
    issues.push({ severity, path, message, ...(id ? { sentenceId: id } : {}) });
  };

  const contrasts: PairContrast[] = [];
  const seenContrast = new Set<string>();
  file.contrasts.forEach((contrast, index) => {
    if (seenContrast.has(contrast.id)) {
      push('error', `contrasts[${index}].id`, `duplicate contrast "${contrast.id}"`, contrast.id);
      return;
    }
    seenContrast.add(contrast.id);
    contrasts.push(contrast);
  });

  const pairs: MinimalPair[] = [];
  const countsByContrast: Record<string, number> = {};
  const seenPair = new Set<string>();
  let checked = 0;
  let agreed = 0;

  file.pairs.forEach((pair, index) => {
    const path = `pairs[${index}]`;
    const id = `mp:${pair.contrast}:${pair.a.toLowerCase()}`;

    if (!seenContrast.has(pair.contrast)) {
      push('error', `${path}.contrast`, `unknown contrast "${pair.contrast}"`, id);
      return;
    }
    if (seenPair.has(id)) {
      push('error', `${path}.a`, `duplicate pair "${pair.a}" under ${pair.contrast}`, id);
      return;
    }
    seenPair.add(id);

    if (pair.a.toLowerCase() === pair.b.toLowerCase() && pair.a !== pair.b) {
      // Weg/weg is a real pair distinguished only by capitalisation and length.
      push(
        'warning',
        `${path}.b`,
        `"${pair.a}" and "${pair.b}" differ only in case — the drill cannot show the difference in writing`,
        id,
      );
    }
    if (pair.a === pair.b) {
      push('error', `${path}.b`, `"${pair.a}" is paired with itself`, id);
      return;
    }

    // The independent check: does the pronunciation classifier, which knows
    // nothing about this file, put the pair in the same class the author did?
    const contrast = contrasts.find((entry) => entry.id === pair.contrast);
    const finding = classifyPronPair(pair.a, pair.b);
    if (contrast && finding) {
      checked++;
      if (finding.tag === contrast.tag) {
        agreed++;
      } else {
        push(
          'warning',
          `${path}.contrast`,
          `filed under ${contrast.tag} but the classifier reads it as ${finding.tag}`,
          id,
        );
      }
    }

    countsByContrast[pair.contrast] = (countsByContrast[pair.contrast] ?? 0) + 1;
    pairs.push({ id, ...pair });
  });

  for (const contrast of contrasts) {
    const count = countsByContrast[contrast.id] ?? 0;
    if (count < 6) {
      push(
        'warning',
        `contrasts.${contrast.id}`,
        `only ${count} pairs — a contrast needs at least 6 to be drillable`,
        contrast.id,
      );
    }
  }

  return { contrasts, pairs, issues, countsByContrast, agreement: { checked, agreed } };
}
