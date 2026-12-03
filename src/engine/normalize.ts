/**
 * Answer normalisation.
 *
 * Three comparison keys, deliberately layered so the grader can tell the
 * difference between "right", "almost", and "wrong":
 *
 *   strictKey — trim + collapse whitespace, umlauts folded to ae/oe/ue/ss,
 *               case-insensitive on NON-INITIAL letters only. The initial
 *               letter's case is significant because German capitalises nouns
 *               and that is worth knowing about.
 *   looseKey  — as above but fully case-insensitive. A match here and not at
 *               strict level means a capitalisation slip.
 *   bareKey   — as loose, plus ä/ö/ü stripped to a/o/u. A match here and not at
 *               loose level means a missing (or invented) umlaut.
 */

const EDGE_PUNCT = /^[\s"'«»„“”‚‘’(){}\[\].,!?;:…-]+|[\s"'«»„“”‚‘’(){}\[\].,!?;:…-]+$/g;

/** Unicode + whitespace tidying. Applied before anything else. */
export function normalizeAnswer(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”„]/g, '"')
    .replace(/[‐-―−]/g, '-')
    .replace(/ /g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * ä→ae, ö→oe, ü→ue, ß→ss. SPEC §1 declares these *equivalent*, not merely
 * close: typing "Muenchen" for "München" is correct, full stop.
 */
export function foldUmlauts(s: string): string {
  return s
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/Ä/g, 'Ae')
    .replace(/Ö/g, 'Oe')
    .replace(/Ü/g, 'Ue')
    .replace(/ß/g, 'ss');
}

/**
 * ä→a, ö→o, ü→u, ß→ss. Note this maps the *characters* only: an already-typed
 * "ae" is left alone, so `bare("Mädchen") === bare("Madchen")` (near-miss) while
 * "Maedchen" has already matched at strict level (correct).
 */
export function stripUmlauts(s: string): string {
  return s
    .replace(/[äÄ]/g, (m) => (m === 'ä' ? 'a' : 'A'))
    .replace(/[öÖ]/g, (m) => (m === 'ö' ? 'o' : 'O'))
    .replace(/[üÜ]/g, (m) => (m === 'ü' ? 'u' : 'U'))
    .replace(/ß/g, 'ss');
}

export function stripEdgePunctuation(s: string): string {
  return s.replace(EDGE_PUNCT, '');
}

/** Case-insensitive except for the first character. */
function initialCasePreservingLower(s: string): string {
  if (s.length === 0) return s;
  const first = s.slice(0, 1);
  return first + s.slice(1).toLowerCase();
}

export function strictKey(s: string): string {
  return initialCasePreservingLower(foldUmlauts(stripEdgePunctuation(normalizeAnswer(s))));
}

export function looseKey(s: string): string {
  return foldUmlauts(stripEdgePunctuation(normalizeAnswer(s))).toLowerCase();
}

export function bareKey(s: string): string {
  return stripUmlauts(stripEdgePunctuation(normalizeAnswer(s))).toLowerCase();
}

export interface Token {
  text: string;
  start: number;
  end: number;
}

const WORD_RE = /[\p{L}\p{N}]+(?:[-'][\p{L}\p{N}]+)*/gu;

/** Word tokens only; punctuation is dropped. Offsets index the input string. */
export function tokenize(s: string): Token[] {
  const out: Token[] = [];
  WORD_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = WORD_RE.exec(s)) !== null) {
    out.push({ text: m[0], start: m.index, end: m.index + m[0].length });
  }
  return out;
}

export function words(s: string): string[] {
  return tokenize(normalizeAnswer(s)).map((t) => t.text);
}

/** Levenshtein distance. Inputs here are single words, so the O(nm) DP is fine. */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev = new Array<number>(b.length + 1);
  let curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    const ai = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ai === b.charCodeAt(j - 1) ? 0 : 1;
      const del = (prev[j] ?? 0) + 1;
      const ins = (curr[j - 1] ?? 0) + 1;
      const sub = (prev[j - 1] ?? 0) + cost;
      curr[j] = Math.min(del, ins, sub);
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }
  return prev[b.length] ?? 0;
}

export function commonPrefixLength(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return i;
}

export function commonSuffixLength(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return i;
}
