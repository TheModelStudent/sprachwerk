import { describe, expect, it } from 'vitest';
import { charSpans, diffSequence, diffTokens } from './diff';
import { strictKey } from './normalize';

describe('diffSequence', () => {
  it('reports an identical sequence as one equal run', () => {
    const ops = diffSequence(['a', 'b', 'c'], ['a', 'b', 'c']);
    expect(ops).toHaveLength(1);
    expect(ops[0]?.type).toBe('equal');
  });

  it('pairs a deletion and an insertion into a replace', () => {
    const ops = diffSequence(['a', 'b', 'c'], ['a', 'x', 'c']);
    const replace = ops.find((op) => op.type === 'replace');
    expect(replace?.expected).toEqual(['b']);
    expect(replace?.actual).toEqual(['x']);
  });

  it('reports a pure deletion', () => {
    const ops = diffSequence(['a', 'b'], ['a']);
    expect(ops.map((op) => op.type)).toEqual(['equal', 'delete']);
  });

  it('reports a pure insertion', () => {
    const ops = diffSequence(['a'], ['a', 'b']);
    expect(ops.map((op) => op.type)).toEqual(['equal', 'insert']);
  });

  it('handles empty inputs on either side', () => {
    expect(diffSequence([], [])).toEqual([]);
    expect(diffSequence(['a'], [])[0]?.type).toBe('delete');
    expect(diffSequence([], ['a'])[0]?.type).toBe('insert');
  });

  it('uses the supplied key for equality but reports the originals', () => {
    const ops = diffTokens(['Haus'], ['HAUS'], strictKey);
    expect(ops).toHaveLength(1);
    expect(ops[0]?.type).toBe('equal');
    expect(ops[0]?.expected).toEqual(['Haus']);
    expect(ops[0]?.actual).toEqual(['HAUS']);
  });

  it('finds the longest common subsequence, not just a prefix', () => {
    const ops = diffSequence(['ich', 'gebe', 'es', 'ihm'], ['ich', 'gebe', 'ihm', 'es']);
    const equalTokens = ops
      .filter((op) => op.type === 'equal')
      .flatMap((op) => op.expected);
    expect(equalTokens).toContain('ich');
    expect(equalTokens).toContain('gebe');
    expect(equalTokens.length).toBeGreaterThanOrEqual(3);
  });
});

describe('charSpans', () => {
  it('reconstructs both strings exactly', () => {
    const spans = charSpans('meinem', 'meinen');
    expect(spans.map((span) => span.expected).join('')).toBe('meinem');
    expect(spans.map((span) => span.actual).join('')).toBe('meinen');
  });

  it('isolates the changed characters', () => {
    const changed = charSpans('guten', 'gutem').filter((span) => span.type !== 'equal');
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({ type: 'replace', expected: 'n', actual: 'm' });
  });

  it('marks an inserted character', () => {
    const changed = charSpans('Haus', 'Hause').filter((span) => span.type !== 'equal');
    expect(changed[0]).toMatchObject({ type: 'insert', actual: 'e' });
  });

  it('handles an empty answer', () => {
    const spans = charSpans('Haus', '');
    expect(spans).toHaveLength(1);
    expect(spans[0]).toMatchObject({ type: 'delete', expected: 'Haus' });
  });
});
