/**
 * `npm run validate:content`
 *
 * Reads /content, runs it through the same zod schemas and compiler the app
 * uses at boot, and fails loudly. Also prints skill-tag coverage, because
 * content that validates but tests nothing is its own kind of broken.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { compileSentenceFile, formatIssue, type ContentIssue } from '../src/content/compile';
import { compileCognateFile } from '../src/content/cognateCompile';
import { compileGenderRuleFile, compileMorphologyFile } from '../src/content/factoryCompile';
import { compileLexiconFile, compileReaderTexts } from '../src/content/readerCompile';
import { compileMinimalPairFile } from '../src/content/audioCompile';
import { compileMockExamFile } from '../src/content/examCompile';
import {
  compileChunkFile,
  compilePromptFile,
  compileSpeakingFile,
  compileTransformFile,
} from '../src/content/productionCompile';
import {
  compileConnectorFile,
  compileNominalisationFile,
  compileParticleFile,
  compileVerbFile,
  compileWechselFile,
} from '../src/content/grammarCompile';
import { COGNATE_RULE_IDS, SENTENCE_TAGS } from '../src/types';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

const RED = '[31m';
const YELLOW = '[33m';
const GREEN = '[32m';
const DIM = '[2m';
const RESET = '[0m';

function readJson(relativePath: string): unknown {
  const absolute = resolve(root, relativePath);
  try {
    return JSON.parse(readFileSync(absolute, 'utf8'));
  } catch (error) {
    console.error(`${RED}FAIL${RESET} ${relativePath} could not be read or parsed`);
    console.error(`  ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

function report(issues: readonly ContentIssue[]): { errors: number; warnings: number } {
  let errors = 0;
  let warnings = 0;
  for (const issue of issues) {
    if (issue.severity === 'error') {
      errors++;
      console.error(`  ${RED}${formatIssue(issue)}${RESET}`);
    } else {
      warnings++;
      console.warn(`  ${YELLOW}${formatIssue(issue)}${RESET}`);
    }
  }
  return { errors, warnings };
}

const raw = readJson('content/sentences.json');
const result = compileSentenceFile(raw);

console.log(`${DIM}content/sentences.json${RESET}`);
const { errors, warnings } = report(result.issues);

const targetCount = result.sentences.reduce((sum, s) => sum + s.clozeTargets.length, 0);
const byCefr = new Map<string, number>();
for (const sentence of result.sentences) {
  byCefr.set(sentence.cefr, (byCefr.get(sentence.cefr) ?? 0) + 1);
}
const cefrSummary = [...byCefr.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([level, count]) => `${level} ${count}`)
  .join(', ');

console.log(
  `  ${result.sentences.length} sentences, ${targetCount} cloze cards${cefrSummary ? ` (${cefrSummary})` : ''}`,
);

console.log(
  `  skill-tag coverage: ${result.coveredTags.length}/${SENTENCE_TAGS.length} testable tags`,
);
if (result.uncoveredTags.length > 0) {
  console.log(`  ${YELLOW}no cloze target tests: ${result.uncoveredTags.join(', ')}${RESET}`);
}

// --- cognates.json ---------------------------------------------------------
console.log(`\n${DIM}content/cognates.json${RESET}`);
const cognates = compileCognateFile(readJson('content/cognates.json'));
const cognateReport = report(cognates.issues);

console.log(
  `  ${cognates.pairs.length} pairs, ${cognates.falseFriends.length} false friends, ${cognates.rules.length} rules`,
);
const ruleLine = COGNATE_RULE_IDS.map((id) => `${id} ${cognates.countsByRule[id] ?? 0}`).join(' · ');
console.log(`  ${DIM}${ruleLine}${RESET}`);

// --- genderRules.json ------------------------------------------------------
console.log(`\n${DIM}content/genderRules.json${RESET}`);
const genderRules = compileGenderRuleFile(readJson('content/genderRules.json'));
const genderReport = report(genderRules.issues);
const byGender = { m: 0, f: 0, n: 0 };
for (const rule of genderRules.rules) byGender[rule.gender]++;
console.log(
  `  ${genderRules.rules.length} rules — der ${byGender.m} · die ${byGender.f} · das ${byGender.n}`,
);

// --- morphology.json -------------------------------------------------------
console.log(`\n${DIM}content/morphology.json${RESET}`);
const morphology = compileMorphologyFile(readJson('content/morphology.json'), genderRules.rules);
const morphReport = report(morphology.issues);
console.log(
  `  ${morphology.compounds.length} compounds, ${morphology.prefixVerbs.length} prefix verbs over ${morphology.prefixes.length} prefixes`,
);
console.log(
  `  ${DIM}${morphology.prefixes.map((p) => `${p.id} ${morphology.verbsByPrefix[p.id] ?? 0}`).join(' · ')}${RESET}`,
);
const { derivable, agreed } = morphology.genderCheck;
console.log(
  `  gender engine vs corpus: ${agreed}/${derivable} agree` +
    ` (${morphology.compounds.length - derivable} not derivable from rules alone)`,
);

// --- lexicon.json ----------------------------------------------------------
console.log(`\n${DIM}content/lexicon.json${RESET}`);
const lexicon = compileLexiconFile(readJson('content/lexicon.json'));
const lexReport = report(lexicon.issues);
const lexByCefr = new Map<string, number>();
for (const lexeme of lexicon.lexemes) lexByCefr.set(lexeme.cefr, (lexByCefr.get(lexeme.cefr) ?? 0) + 1);
console.log(
  `  ${lexicon.lexemes.length} lexemes — ` +
    [...lexByCefr.entries()].sort().map(([level, n]) => `${level} ${n}`).join(' · '),
);

// --- readers/*.json --------------------------------------------------------
console.log(`\n${DIM}content/readers/${RESET}`);
const readerFiles = readdirSync(resolve(root, 'content/readers')).filter((f) => f.endsWith('.json')).sort();
const readers = compileReaderTexts(
  readerFiles.map((f) => readJson(`content/readers/${f}`)),
  lexicon.lexemes,
);
const readerReport = report(readers.issues);
const levels = new Map<string, number>();
for (const text of readers.texts) levels.set(text.cefr, (levels.get(text.cefr) ?? 0) + 1);
console.log(
  `  ${readers.texts.length} texts — ` +
    [...levels.entries()].sort().map(([level, n]) => `${level} ${n}`).join(' · ') +
    `, ${readers.texts.reduce((sum, t) => sum + t.wordCount, 0)} words total`,
);
for (const row of readers.dictionaryCoverage) {
  const pct = (row.ratio * 100).toFixed(1);
  const tone = row.ratio >= 0.95 ? GREEN : row.ratio >= 0.9 ? YELLOW : RED;
  console.log(`  ${DIM}${row.id}${RESET} ${tone}${pct}%${RESET} glossable, ${row.missing.length} lemmas missing`);
}
const meanCoverage =
  readers.dictionaryCoverage.reduce((sum, row) => sum + row.ratio, 0) /
  Math.max(1, readers.dictionaryCoverage.length);
console.log(`  mean dictionary coverage ${(meanCoverage * 100).toFixed(1)}%`);

// --- minimalPairs.json -----------------------------------------------------
console.log(`\n${DIM}content/minimalPairs.json${RESET}`);
const pairs = compileMinimalPairFile(readJson('content/minimalPairs.json'));
const pairReport = report(pairs.issues);
console.log(
  `  ${pairs.pairs.length} pairs over ${pairs.contrasts.length} contrasts`,
);
console.log(
  `  ${DIM}${pairs.contrasts.map((c) => `${c.id} ${pairs.countsByContrast[c.id] ?? 0}`).join(' · ')}${RESET}`,
);
console.log(
  `  classifier agrees with the filed contrast: ${pairs.agreement.agreed}/${pairs.agreement.checked}`,
);

// --- Grammar Lab (SPEC §3.4) -----------------------------------------------
console.log(`\n${DIM}content/verbs.json${RESET}`);
const verbs = compileVerbFile(readJson('content/verbs.json'));
const verbReport = report(verbs.issues);
console.log(
  `  ${verbs.totalVerbs} strong verbs over ${verbs.classes.length} ablaut classes · ` +
    `${verbs.dativeVerbs.length} dative verbs · ${verbs.valency.length} verb+prep pairs · ` +
    `${verbs.konjunktiv2.length} Konjunktiv II forms`,
);
console.log(
  `  ${DIM}${verbs.classes.map((c) => `${c.id} ${c.verbs.length}`).join(' · ')}${RESET}`,
);
const ablaut = verbs.ablautCheck;
const ablautTone = ablaut.agreed === ablaut.checked ? GREEN : YELLOW;
console.log(
  `  vowel pattern vs filed class: ${ablautTone}${ablaut.agreed}/${ablaut.checked}${RESET} agree`,
);
for (const miss of ablaut.mismatches.slice(0, 8)) {
  console.log(
    `    ${YELLOW}${miss.verb} (${miss.classId}): ${miss.part} has "${miss.found}", pattern says "${miss.expected}"${RESET}`,
  );
}

console.log(`\n${DIM}content/grammar/wechsel.json${RESET}`);
const wechsel = compileWechselFile(readJson('content/grammar/wechsel.json'));
const wechselReport = report(wechsel.issues);
if (wechsel.config) {
  console.log(
    `  ${wechsel.config.prepositions.length} two-way prepositions · ` +
      `${wechsel.config.verbPairs.length} verb pairs · ` +
      `${wechsel.config.objects.length} objects × ${wechsel.config.containers.length} containers`,
  );
}

console.log(`\n${DIM}content/particles.json${RESET}`);
const particles = compileParticleFile(readJson('content/particles.json'));
const particleReport = report(particles.issues);
console.log(`  ${particles.particles.length} particles, ${particles.totalPairs} minimal pairs`);

console.log(`\n${DIM}content/connectors.json${RESET}`);
const connectors = compileConnectorFile(readJson('content/connectors.json'));
const connectorReport = report(connectors.issues);
console.log(
  `  ${connectors.total} connectors over ${connectors.groups.length} clause effects — ` +
    connectors.groups.map((g) => `${g.id} ${g.connectors.length}`).join(' · '),
);

console.log(`\n${DIM}content/nominalisation.json${RESET}`);
const nominal = compileNominalisationFile(readJson('content/nominalisation.json'));
const nominalReport = report(nominal.issues);
console.log(`  ${nominal.pairs.length} Nominalstil ↔ Verbalstil pairs`);

const grammarErrors =
  verbReport.errors + wechselReport.errors + particleReport.errors +
  connectorReport.errors + nominalReport.errors;
const grammarWarnings =
  verbReport.warnings + wechselReport.warnings + particleReport.warnings +
  connectorReport.warnings + nominalReport.warnings;

// --- Production (SPEC §3.7) -------------------------------------------------
console.log(`\n${DIM}content/transforms.json${RESET}`);
const transforms = compileTransformFile(readJson('content/transforms.json'));
const transformReport = report(transforms.issues);
console.log(
  `  ${transforms.items.length} items over ${transforms.operations.length} operations` +
    ` (+60 Nominalstil pairs joined from nominalisation.json = ${transforms.items.length + 60})`,
);
console.log(
  `  ${DIM}${transforms.operations.map((o) => `${o.id} ${transforms.countsByOperation[o.id] ?? 0}`).join(' · ')}${RESET}`,
);

console.log(`\n${DIM}content/chunks.json${RESET}`);
const chunks = compileChunkFile(readJson('content/chunks.json'));
const chunkReport = report(chunks.issues);
console.log(`  ${chunks.chunks.length} chunks over ${chunks.groups.length} groups`);

console.log(`\n${DIM}content/prompts.json${RESET}`);
const prompts = compilePromptFile(readJson('content/prompts.json'));
const promptReport = report(prompts.issues);
console.log(`  ${prompts.prompts.length} free-write prompts with model answers`);

console.log(`\n${DIM}content/speakingPrompts.json${RESET}`);
const speaking = compileSpeakingFile(readJson('content/speakingPrompts.json'));
const speakingReport = report(speaking.issues);
console.log(
  `  ${speaking.prompts.length} speaking prompts · ${speaking.rubric.length} rubric descriptors`,
);

const productionErrors =
  transformReport.errors + chunkReport.errors + promptReport.errors + speakingReport.errors;
const productionWarnings =
  transformReport.warnings + chunkReport.warnings + promptReport.warnings + speakingReport.warnings;

console.log(`\n${DIM}content/mockExams.json${RESET}`);
const exams = compileMockExamFile(readJson('content/mockExams.json'));
const examReport = report(exams.issues);
console.log(
  `  ${exams.sets.length} sets — ` +
    exams.sets.map((set) => `${set.id} (${set.level})`).join(' · '),
);
console.log(
  `  ${DIM}${exams.counts.map((c) => `${c.id}: ${c.lesen} lesen, ${c.hoeren} hören`).join(' · ')}${RESET}`,
);

const totalErrors =
  errors + cognateReport.errors + genderReport.errors + morphReport.errors +
  lexReport.errors + readerReport.errors + pairReport.errors + grammarErrors + productionErrors + examReport.errors;
const totalWarnings =
  warnings + cognateReport.warnings + genderReport.warnings + morphReport.warnings +
  lexReport.warnings + readerReport.warnings + pairReport.warnings + grammarWarnings + productionWarnings + examReport.warnings;

if (totalErrors > 0) {
  console.error(`\n${RED}FAILED${RESET} ${totalErrors} error(s), ${totalWarnings} warning(s)`);
  process.exit(1);
}
console.log(
  `\n${GREEN}OK${RESET} ${totalWarnings > 0 ? `${totalWarnings} warning(s)` : 'no problems'}`,
);
