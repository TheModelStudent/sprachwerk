/**
 * LCS diff over arbitrary sequences, used at both token and character level.
 * Answers are one clause long at most, so the O(nm) table is never a problem and
 * an exact LCS beats a heuristic for feedback quality.
 */

export type DiffOpType = 'equal' | 'insert' | 'delete' | 'replace';

export interface DiffOp<T> {
  type: DiffOpType;
  /** Expected side (empty for `insert`). */
  expected: T[];
  /** Actual side (empty for `delete`). */
  actual: T[];
  expectedIndex: number;
  actualIndex: number;
}

/**
 * @param key maps an element to the string used for equality, so the caller can
 *        diff on a folded key while still reporting original surface forms.
 */
export function diffSequence<T>(
  expected: readonly T[],
  actual: readonly T[],
  key: (item: T) => string = (item) => String(item),
): DiffOp<T>[] {
  const n = expected.length;
  const m = actual.length;
  const ek = expected.map(key);
  const ak = actual.map(key);

  // lcs[i][j] = length of LCS of expected[i..] and actual[j..]
  const lcs: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i--) {
    const row = lcs[i]!;
    const next = lcs[i + 1]!;
    for (let j = m - 1; j >= 0; j--) {
      row[j] = ek[i] === ak[j] ? (next[j + 1] ?? 0) + 1 : Math.max(next[j] ?? 0, row[j + 1] ?? 0);
    }
  }

  const raw: DiffOp<T>[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (ek[i] === ak[j]) {
      push(raw, 'equal', [expected[i]!], [actual[j]!], i, j);
      i++;
      j++;
    } else if ((lcs[i + 1]?.[j] ?? 0) >= (lcs[i]?.[j + 1] ?? 0)) {
      push(raw, 'delete', [expected[i]!], [], i, j);
      i++;
    } else {
      push(raw, 'insert', [], [actual[j]!], i, j);
      j++;
    }
  }
  while (i < n) {
    push(raw, 'delete', [expected[i]!], [], i, j);
    i++;
  }
  while (j < m) {
    push(raw, 'insert', [], [actual[j]!], i, j);
    j++;
  }

  return coalesce(raw);
}

function push<T>(
  out: DiffOp<T>[],
  type: DiffOpType,
  expected: T[],
  actual: T[],
  expectedIndex: number,
  actualIndex: number,
): void {
  out.push({ type, expected, actual, expectedIndex, actualIndex });
}

/**
 * Merge runs of the same type, then rewrite adjacent delete+insert as `replace`
 * so the UI can say "you wrote X, expected Y" instead of showing two ops.
 */
function coalesce<T>(ops: readonly DiffOp<T>[]): DiffOp<T>[] {
  const merged: DiffOp<T>[] = [];
  for (const op of ops) {
    const last = merged[merged.length - 1];
    if (last && last.type === op.type) {
      last.expected.push(...op.expected);
      last.actual.push(...op.actual);
    } else {
      merged.push({ ...op, expected: [...op.expected], actual: [...op.actual] });
    }
  }

  const out: DiffOp<T>[] = [];
  for (let i = 0; i < merged.length; i++) {
    const cur = merged[i]!;
    const next = merged[i + 1];
    const isPair =
      next &&
      ((cur.type === 'delete' && next.type === 'insert') ||
        (cur.type === 'insert' && next.type === 'delete'));
    if (isPair && next) {
      const del = cur.type === 'delete' ? cur : next;
      const ins = cur.type === 'insert' ? cur : next;
      out.push({
        type: 'replace',
        expected: del.expected,
        actual: ins.actual,
        expectedIndex: del.expectedIndex,
        actualIndex: ins.actualIndex,
      });
      i++;
    } else {
      out.push(cur);
    }
  }
  return out;
}

export type TokenDiff = DiffOp<string>;
export type CharDiff = DiffOp<string>;

export function diffTokens(
  expected: readonly string[],
  actual: readonly string[],
  key: (s: string) => string,
): TokenDiff[] {
  return diffSequence(expected, actual, key);
}

export function diffChars(expected: string, actual: string): CharDiff[] {
  return diffSequence([...expected], [...actual], (c) => c);
}

/** Flattens a char diff back to strings for compact rendering. */
export interface CharSpan {
  type: DiffOpType;
  expected: string;
  actual: string;
}

export function charSpans(expected: string, actual: string): CharSpan[] {
  return diffChars(expected, actual).map((op) => ({
    type: op.type,
    expected: op.expected.join(''),
    actual: op.actual.join(''),
  }));
}
