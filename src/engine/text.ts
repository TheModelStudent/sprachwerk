/**
 * Tokenising and sentence-splitting for the Reader (SPEC §3.5).
 *
 * Every token keeps its offsets into the original string, because the reader
 * renders the text itself — not a reconstruction — and mining has to be able to
 * hand back the exact sentence the learner was looking at.
 */

export interface Token {
  /** Surface form as it appears in the text. */
  text: string;
  start: number;
  end: number;
  /** False for punctuation, whitespace and digits. */
  isWord: boolean;
  /** Index of the sentence this token belongs to. */
  sentence: number;
}

export interface Sentence {
  index: number;
  text: string;
  start: number;
  end: number;
}

const WORD = /[\p{L}][\p{L}\p{M}'’-]*/gu;

/**
 * Abbreviations that end in a full stop without ending the sentence. German
 * loves these, and splitting on every dot turns "z. B. der Zug" into three
 * sentences.
 */
const ABBREVIATIONS = new Set([
  'z', 'b', 'ca', 'bzw', 'usw', 'etc', 'ggf', 'evtl', 'inkl', 'exkl',
  'dr', 'prof', 'nr', 'abs', 'vgl', 'sog', 'u', 'a', 'd', 'h', 'st', 'jh',
  'mio', 'mrd', 'tsd', 'max', 'min',
]);

/**
 * Splits into sentences. Deliberately conservative: it breaks on . ! ? … only
 * when followed by whitespace and something that looks like a new sentence, and
 * never straight after a known abbreviation or a bare number.
 */
export function splitSentences(text: string): Sentence[] {
  const out: Sentence[] = [];
  let start = 0;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char !== '.' && char !== '!' && char !== '?' && char !== '…') continue;

    // Swallow a run of terminators plus any closing quote or bracket.
    let end = i + 1;
    while (end < text.length && '.!?…"»”\')]'.includes(text[end] ?? '')) end++;

    const rest = text.slice(end);
    if (rest.length > 0 && !/^\s/.test(rest)) continue;

    if (char === '.') {
      const before = text.slice(start, i).trimEnd();
      const lastWord = /([\p{L}\d]+)$/u.exec(before)?.[1] ?? '';
      // "z. B." is never an ending. Neither is a short number, because German
      // writes ordinals with a dot — "am 3. Oktober" is one sentence. A long
      // number is a year, and "Im Jahr 1919." really does end there.
      if (ABBREVIATIONS.has(lastWord.toLowerCase())) continue;
      if (/^\d{1,2}$/.test(lastWord)) continue;
    }

    const slice = text.slice(start, end).trim();
    if (slice.length > 0) {
      const offset = text.indexOf(slice, start);
      out.push({ index: out.length, text: slice, start: offset, end: offset + slice.length });
    }
    start = end;
  }

  const tail = text.slice(start).trim();
  if (tail.length > 0) {
    const offset = text.indexOf(tail, start);
    out.push({ index: out.length, text: tail, start: offset, end: offset + tail.length });
  }
  return out;
}

export function tokenize(text: string): Token[] {
  const sentences = splitSentences(text);
  const sentenceAt = (position: number): number => {
    const found = sentences.find((sentence) => position >= sentence.start && position < sentence.end);
    return found ? found.index : Math.max(0, sentences.length - 1);
  };

  const out: Token[] = [];
  WORD.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = WORD.exec(text)) !== null) {
    out.push({
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
      isWord: true,
      sentence: sentenceAt(match.index),
    });
  }
  return out;
}

/** Word tokens only, lower-cased, for counting. */
export function words(text: string): string[] {
  return tokenize(text).map((token) => token.text);
}

export function countWords(text: string): number {
  return tokenize(text).length;
}
