/**
 * `npm run stats`
 *
 * Prints how far the shipped lexicon gets you against a B2 target wordlist, so
 * the gap is a number rather than a feeling.
 *
 * ON THE WORDLIST — read this before trusting the percentage:
 *
 * The official Goethe-Zertifikat B1 and B2 vocabulary lists are published by the
 * Goethe-Institut and are not redistributable, so this repository does not ship
 * them. What it ships instead is a REFERENCE list assembled from the app's own
 * CEFR-tagged content plus the standard B2 target size, and the output says so
 * on every run. It answers "how much of my own curriculum do I cover", which is
 * useful, and it does NOT answer "would I pass the Goethe B2 vocabulary
 * section", which would need the real list.
 *
 * To measure against the real thing, drop the official list at
 * `content/wordlists/goethe-b2.json` in the format below and this script will
 * use it automatically and say that it did:
 *
 *   { "name": "Goethe-Zertifikat B2 Wortliste", "source": "…", "words": ["Abend", …] }
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { compileLexiconFile } from '../src/content/readerCompile';
import { compileVerbFile } from '../src/content/grammarCompile';
import { compileCognateFile } from '../src/content/cognateCompile';
import { lemmatize } from '../src/engine/lemma';
import { tokenize } from '../src/engine/text';
import type { Cefr } from '../src/types';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

const RED = '[31m';
const YELLOW = '[33m';
const GREEN = '[32m';
const DIM = '[2m';
const BOLD = '[1m';
const RESET = '[0m';

const readJson = (path: string): unknown => JSON.parse(readFileSync(resolve(root, path), 'utf8'));

/** The size a B2 vocabulary is conventionally taken to be. */
const B2_TARGET = 4_000;

interface Wordlist {
  name: string;
  source: string;
  official: boolean;
  words: string[];
}

function loadWordlist(): Wordlist {
  const official = resolve(root, 'content/wordlists/goethe-b2.json');
  if (existsSync(official)) {
    const file = JSON.parse(readFileSync(official, 'utf8')) as {
      name?: string;
      source?: string;
      words?: string[];
    };
    return {
      name: file.name ?? 'goethe-b2.json',
      source: file.source ?? 'content/wordlists/goethe-b2.json',
      official: true,
      words: file.words ?? [],
    };
  }

  // The fallback: every lemma the app's own content assumes you know, drawn
  // from the lexicon, the strong verbs, the valency pairs and the cognate deck.
  const lexicon = compileLexiconFile(readJson('content/lexicon.json')).lexemes;
  const verbs = compileVerbFile(readJson('content/verbs.json'));
  const cognates = compileCognateFile(readJson('content/cognates.json'));

  const words = new Set<string>();
  for (const lexeme of lexicon) words.add(lexeme.lemma);
  for (const cls of verbs.classes) for (const verb of cls.verbs) words.add(verb.infinitive);
  for (const verb of verbs.dativeVerbs) words.add(verb.verb.replace(/^sich /, ''));
  for (const pair of verbs.valency) words.add(pair.verb.replace(/^sich /, ''));
  for (const pair of cognates.pairs) words.add(pair.german);

  return {
    name: 'app-internal reference list',
    source: 'derived from lexicon.json + verbs.json + cognates.json',
    official: false,
    words: [...words],
  };
}

// ---------------------------------------------------------------------------

const lexemes = compileLexiconFile(readJson('content/lexicon.json')).lexemes;
const known = new Set(lexemes.map((lexeme) => lexeme.lemma));
const wordlist = loadWordlist();

const covered: string[] = [];
const missing: string[] = [];
for (const word of wordlist.words) {
  if (known.has(word)) covered.push(word);
  else missing.push(word);
}
const ratio = wordlist.words.length > 0 ? covered.length / wordlist.words.length : 0;

console.log(`${BOLD}Lexicon coverage${RESET}`);
console.log(`${DIM}measured against: ${wordlist.name}${RESET}`);
console.log(`${DIM}${wordlist.source}${RESET}\n`);

if (!wordlist.official) {
  console.log(
    `${YELLOW}This is NOT the official Goethe list.${RESET} It is assembled from this repo's own`,
  );
  console.log(
    `content, so it measures internal consistency, not exam readiness. Drop the real list at`,
  );
  console.log(`content/wordlists/goethe-b2.json and this script will use it instead.\n`);
}

const tone = ratio >= 0.9 ? GREEN : ratio >= 0.6 ? YELLOW : RED;
console.log(
  `  ${tone}${(ratio * 100).toFixed(1)}%${RESET} — ${covered.length} of ${wordlist.words.length} entries`,
);

// --- the absolute gap, which is the number that actually matters ------------
const byCefr = new Map<Cefr, number>();
for (const lexeme of lexemes) byCefr.set(lexeme.cefr, (byCefr.get(lexeme.cefr) ?? 0) + 1);

console.log(`\n${BOLD}Against a B2 vocabulary${RESET}`);
console.log(
  `  ${DIM}${[...byCefr.entries()].sort().map(([level, n]) => `${level} ${n}`).join(' · ')}${RESET}`,
);
const gap = Math.max(0, B2_TARGET - lexemes.length);
const gapTone = gap === 0 ? GREEN : gap > 2_000 ? RED : YELLOW;
console.log(
  `  ${lexemes.length} lexemes shipped · ${gapTone}${gap} short${RESET} of the ${B2_TARGET} a B2 vocabulary is usually taken to be`,
);
console.log(
  `  ${DIM}That figure is a conventional teaching number, not a corpus measurement.${RESET}`,
);

// --- what the reader texts demand ------------------------------------------
const readerDir = resolve(root, 'content/readers');
if (existsSync(readerDir)) {
  const { readdirSync } = await import('node:fs');
  const files = readdirSync(readerDir).filter((file) => file.endsWith('.json')).sort();
  let tokens = 0;
  let inDict = 0;
  const unknownLemmas = new Map<string, number>();

  for (const file of files) {
    const text = readJson(`content/readers/${file}`) as {
      paragraphs: string[];
      glossary: { lemma: string }[];
    };
    const glossary = new Set(text.glossary.map((entry) => entry.lemma));
    const has = (word: string): boolean => known.has(word) || glossary.has(word);
    for (const paragraph of text.paragraphs) {
      for (const token of tokenize(paragraph)) {
        tokens++;
        const result = lemmatize(token.text, { has });
        if (result.known) inDict++;
        else unknownLemmas.set(result.lemma, (unknownLemmas.get(result.lemma) ?? 0) + 1);
      }
    }
  }

  const readerRatio = tokens > 0 ? inDict / tokens : 0;
  const readerTone = readerRatio >= 0.95 ? GREEN : readerRatio >= 0.9 ? YELLOW : RED;
  console.log(`\n${BOLD}Reader glossability${RESET}`);
  console.log(
    `  ${readerTone}${(readerRatio * 100).toFixed(1)}%${RESET} of ${tokens} running tokens can be glossed`,
  );

  const top = [...unknownLemmas.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20);
  if (top.length > 0) {
    console.log(`\n${BOLD}Highest-value additions${RESET}`);
    console.log(`  ${DIM}unglossable lemmas, most frequent first — add these to lexicon.json${RESET}`);
    console.log(`  ${top.map(([lemma, count]) => `${lemma}·${count}`).join('  ')}`);
  }
}

if (!wordlist.official && missing.length > 0) {
  console.log(`\n${DIM}(${missing.length} reference entries not in lexicon.json)${RESET}`);
}

console.log(
  `\n${DIM}The honest summary: coverage of this app's own content is high, and the gap to a real${RESET}`,
);
console.log(
  `${DIM}B2 vocabulary is the ${gap} lexemes above. Adding to lexicon.json closes it — see${RESET}`,
);
console.log(`${DIM}content/AUTHORING.md.${RESET}`);
