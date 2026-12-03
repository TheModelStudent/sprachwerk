/**
 * Runtime content loading. Bundled by Vite, so it is precached by the service
 * worker and available offline with no fetch.
 *
 * Validation runs on every boot. 60 sentences parse in well under a millisecond
 * and a malformed content file must never reach the scheduler quietly.
 */
import sentencesJson from '../../content/sentences.json';
import cognatesJson from '../../content/cognates.json';
import genderRulesJson from '../../content/genderRules.json';
import morphologyJson from '../../content/morphology.json';
import lexiconJson from '../../content/lexicon.json';
import minimalPairsJson from '../../content/minimalPairs.json';
import verbsJson from '../../content/verbs.json';
import wechselJson from '../../content/grammar/wechsel.json';
import particlesJson from '../../content/particles.json';
import connectorsJson from '../../content/connectors.json';
import nominalisationJson from '../../content/nominalisation.json';
import transformsJson from '../../content/transforms.json';
import chunksJson from '../../content/chunks.json';
import promptsJson from '../../content/prompts.json';
import speakingPromptsJson from '../../content/speakingPrompts.json';
import mockExamsJson from '../../content/mockExams.json';
import { compileSentenceFile, formatIssue, hasErrors, type CompileResult } from './compile';
import { compileCognateFile, type CognateCompileResult } from './cognateCompile';
import {
  compileGenderRuleFile,
  compileMorphologyFile,
  type GenderRuleCompileResult,
  type MorphologyCompileResult,
} from './factoryCompile';
import {
  compileLexiconFile,
  compileReaderTexts,
  type LexiconCompileResult,
  type ReaderCompileResult,
} from './readerCompile';
import { compileMinimalPairFile, type MinimalPairCompileResult } from './audioCompile';
import {
  compileConnectorFile,
  compileNominalisationFile,
  compileParticleFile,
  compileVerbFile,
  compileWechselFile,
  type ConnectorCompileResult,
  type NominalisationCompileResult,
  type ParticleCompileResult,
  type VerbCompileResult,
  type WechselCompileResult,
} from './grammarCompile';
import { compileMockExamFile, type ExamCompileResult } from './examCompile';
import {
  compileChunkFile,
  compilePromptFile,
  compileSpeakingFile,
  compileTransformFile,
  type ChunkCompileResult,
  type PromptCompileResult,
  type SpeakingCompileResult,
  type TransformCompileResult,
} from './productionCompile';
import { buildDecomposer, buildHeadGenderIndex } from '../engine/morphology';
import { buildGloss, type GlossCard } from '../engine/gloss';
import type { LemmatiseOptions } from '../engine/lemma';
import type { PredictOptions } from '../engine/gender';
import type {
  CognatePair,
  Compound,
  Lexeme,
  PrefixEntry,
  PrefixVerb,
  ReaderText,
  TransformItem,
  TransformOperation,
  WechselConfig,
} from '../types';

let cached: CompileResult | null = null;
let cachedCognates: CognateCompileResult | null = null;
let cachedGenderRules: GenderRuleCompileResult | null = null;
let cachedMorphology: MorphologyCompileResult | null = null;

export function contentResult(): CompileResult {
  if (!cached) cached = compileSentenceFile(sentencesJson);
  return cached;
}

export function cognateResult(): CognateCompileResult {
  if (!cachedCognates) cachedCognates = compileCognateFile(cognatesJson);
  return cachedCognates;
}

/** Throws on any error, exactly like loadSentences. */
export function loadCognates(): CognateCompileResult {
  const result = cognateResult();
  if (hasErrors(result.issues)) {
    const detail = result.issues.filter((i) => i.severity === 'error').map(formatIssue).join('\n');
    throw new Error(`content/cognates.json is invalid:\n${detail}`);
  }
  if (import.meta.env.DEV) {
    for (const issue of result.issues) console.warn(`[cognates] ${formatIssue(issue)}`);
  }
  return result;
}

export function loadSentences(): CompileResult['sentences'] {
  const result = contentResult();
  if (hasErrors(result.issues)) {
    const detail = result.issues.filter((i) => i.severity === 'error').map(formatIssue).join('\n');
    throw new Error(`content/sentences.json is invalid:\n${detail}`);
  }
  if (import.meta.env.DEV) {
    for (const issue of result.issues) {
      console.warn(`[content] ${formatIssue(issue)}`);
    }
  }
  return result.sentences;
}

// ---------------------------------------------------------------------------
// Word Factory (SPEC §3.3)
// ---------------------------------------------------------------------------

export function genderRuleResult(): GenderRuleCompileResult {
  if (!cachedGenderRules) cachedGenderRules = compileGenderRuleFile(genderRulesJson);
  return cachedGenderRules;
}

export function morphologyResult(): MorphologyCompileResult {
  if (!cachedMorphology) {
    cachedMorphology = compileMorphologyFile(morphologyJson, genderRuleResult().rules);
  }
  return cachedMorphology;
}

function throwOnErrors(result: { issues: CompileResult['issues'] }, file: string): void {
  if (hasErrors(result.issues)) {
    const detail = result.issues.filter((i) => i.severity === 'error').map(formatIssue).join('\n');
    throw new Error(`content/${file} is invalid:\n${detail}`);
  }
  if (import.meta.env.DEV) {
    for (const issue of result.issues) console.warn(`[${file}] ${formatIssue(issue)}`);
  }
}

export function loadGenderRules(): GenderRuleCompileResult['rules'] {
  const result = genderRuleResult();
  throwOnErrors(result, 'genderRules.json');
  return result.rules;
}

export function loadMorphology(): MorphologyCompileResult {
  const result = morphologyResult();
  throwOnErrors(result, 'morphology.json');
  return result;
}

let cachedPredictOptions: PredictOptions | null = null;

/**
 * Wires the compound corpus into the gender engine, so the Gender Reflex drill
 * can answer "das Krankenhaus, because the head is Haus, and Haus is neuter".
 * The engine itself has no dependency on the corpus — this is the join.
 */
export function genderPredictOptions(): PredictOptions {
  if (!cachedPredictOptions) {
    const { compounds } = loadMorphology();
    const decompose = buildDecomposer(compounds);
    const headGenders = buildHeadGenderIndex(compounds);
    cachedPredictOptions = {
      compoundHead: (noun) => {
        const compound = decompose(noun);
        if (!compound) return undefined;
        const head = compound.parts[compound.headIndex];
        // Only true compounds delegate to their head; a derivation's head is a
        // suffix, and the ordinary suffix rules already see it.
        if (head?.type !== 'stem') return undefined;
        return head.text.replace(/^-/, '').replace(/-$/, '');
      },
      knownGender: (noun) => headGenders.get(noun.toLowerCase()),
    };
  }
  return cachedPredictOptions;
}

// ---------------------------------------------------------------------------
// The Reader (SPEC §3.5)
// ---------------------------------------------------------------------------

let cachedLexicon: LexiconCompileResult | null = null;
let cachedReaders: ReaderCompileResult | null = null;

export function lexiconResult(): LexiconCompileResult {
  if (!cachedLexicon) cachedLexicon = compileLexiconFile(lexiconJson);
  return cachedLexicon;
}

export function loadLexicon(): Lexeme[] {
  const result = lexiconResult();
  throwOnErrors(result, 'lexicon.json');
  return result.lexemes;
}

/**
 * `import.meta.glob` with `eager` keeps the reader texts statically analysable,
 * so Vite bundles all twelve and the service worker precaches them. Adding
 * content/readers/r13.json needs no code change.
 */
const readerModules = import.meta.glob<{ default: unknown }>('../../content/readers/*.json', {
  eager: true,
});

export function readerResult(): ReaderCompileResult {
  if (!cachedReaders) {
    const raws = Object.keys(readerModules)
      .sort()
      .map((path) => readerModules[path]?.default);
    cachedReaders = compileReaderTexts(raws, lexiconResult().lexemes);
  }
  return cachedReaders;
}

export function loadReaderTexts(): ReaderText[] {
  const result = readerResult();
  throwOnErrors(result, 'readers/*.json');
  return result.texts;
}

/**
 * The join that makes the gloss card work: lexicon, the text's own glossary, the
 * compound corpus, the prefix verbs and the cognate pairs, all behind one set of
 * lookups. `engine/gloss.ts` knows about none of these files.
 */
export interface ReaderSources {
  gloss: (surface: string) => GlossCard;
  lemmatise: LemmatiseOptions;
  /** True when the lexicon or the text's glossary can define this lemma. */
  hasLemma: (lemma: string) => boolean;
}

let cachedLexiconIndex: Map<string, Lexeme> | null = null;
let cachedCompoundIndex: Map<string, Compound> | null = null;
let cachedPrefixIndex: Map<string, { verb: PrefixVerb; prefix: PrefixEntry }> | null = null;
let cachedCognateIndex: Map<string, CognatePair> | null = null;

function lexiconIndex(): Map<string, Lexeme> {
  if (!cachedLexiconIndex) {
    cachedLexiconIndex = new Map(loadLexicon().map((lexeme) => [lexeme.lemma, lexeme]));
  }
  return cachedLexiconIndex;
}

function compoundIndex(): Map<string, Compound> {
  if (!cachedCompoundIndex) {
    cachedCompoundIndex = new Map(
      loadMorphology().compounds.map((compound) => [compound.word.toLowerCase(), compound]),
    );
  }
  return cachedCompoundIndex;
}

function prefixIndex(): Map<string, { verb: PrefixVerb; prefix: PrefixEntry }> {
  if (!cachedPrefixIndex) {
    const { prefixVerbs, prefixes } = loadMorphology();
    const byId = new Map(prefixes.map((prefix) => [prefix.prefix, prefix]));
    cachedPrefixIndex = new Map();
    for (const verb of prefixVerbs) {
      const prefix = byId.get(verb.prefix);
      if (prefix) cachedPrefixIndex.set(verb.verb.toLowerCase(), { verb, prefix });
    }
  }
  return cachedPrefixIndex;
}

function cognateIndex(): Map<string, CognatePair> {
  if (!cachedCognateIndex) {
    cachedCognateIndex = new Map(
      // `german` is already bracket-free — the compiler strips the marks.
      loadCognates().pairs.map((pair) => [pair.german.toLowerCase(), pair]),
    );
  }
  return cachedCognateIndex;
}

/**
 * Builds the lookups for one text. The glossary is per text by design — the long
 * tail of "Braunkohle" belongs to the coal piece, not to the shared frequency
 * list — so this is called with whichever text is open.
 */
export function readerSources(text?: Pick<ReaderText, 'glossary'>): ReaderSources {
  const lexicon = lexiconIndex();
  const glossary = new Map((text?.glossary ?? []).map((entry) => [entry.lemma, entry]));
  const compounds = compoundIndex();
  const prefixVerbs = prefixIndex();
  const cognates = cognateIndex();
  const rules = loadGenderRules();
  const predictOptions = genderPredictOptions();

  const hasLemma = (lemma: string): boolean => lexicon.has(lemma) || glossary.has(lemma);
  const lemmatise: LemmatiseOptions = {
    has: hasLemma,
    compoundHead: predictOptions.compoundHead,
  };

  return {
    hasLemma,
    lemmatise,
    gloss: (surface) =>
      buildGloss(surface, {
        lexeme: (lemma) => lexicon.get(lemma),
        glossary: (lemma) => glossary.get(lemma),
        compound: (word) => compounds.get(word.toLowerCase()),
        prefixVerb: (lemma) => prefixVerbs.get(lemma.toLowerCase()),
        cognate: (german) => cognates.get(german.toLowerCase()),
        genderRules: rules,
        predictOptions,
        lemmatise,
      }),
  };
}

// ---------------------------------------------------------------------------
// Audio modules (SPEC §3.6)
// ---------------------------------------------------------------------------

let cachedPairs: MinimalPairCompileResult | null = null;

export function minimalPairResult(): MinimalPairCompileResult {
  if (!cachedPairs) cachedPairs = compileMinimalPairFile(minimalPairsJson);
  return cachedPairs;
}

export function loadMinimalPairs(): MinimalPairCompileResult {
  const result = minimalPairResult();
  throwOnErrors(result, 'minimalPairs.json');
  return result;
}

// ---------------------------------------------------------------------------
// Grammar Lab (SPEC §3.4)
// ---------------------------------------------------------------------------

let cachedVerbs: VerbCompileResult | null = null;
let cachedWechsel: WechselCompileResult | null = null;
let cachedParticles: ParticleCompileResult | null = null;
let cachedConnectors: ConnectorCompileResult | null = null;
let cachedNominal: NominalisationCompileResult | null = null;

export function verbResult(): VerbCompileResult {
  if (!cachedVerbs) cachedVerbs = compileVerbFile(verbsJson);
  return cachedVerbs;
}

export function loadVerbs(): VerbCompileResult {
  const result = verbResult();
  throwOnErrors(result, 'verbs.json');
  return result;
}

export function loadWechsel(): WechselConfig {
  if (!cachedWechsel) cachedWechsel = compileWechselFile(wechselJson);
  throwOnErrors(cachedWechsel, 'grammar/wechsel.json');
  if (!cachedWechsel.config) throw new Error('content/grammar/wechsel.json failed to compile');
  return cachedWechsel.config;
}

export function loadParticles(): ParticleCompileResult {
  if (!cachedParticles) cachedParticles = compileParticleFile(particlesJson);
  throwOnErrors(cachedParticles, 'particles.json');
  return cachedParticles;
}

export function loadConnectors(): ConnectorCompileResult {
  if (!cachedConnectors) cachedConnectors = compileConnectorFile(connectorsJson);
  throwOnErrors(cachedConnectors, 'connectors.json');
  return cachedConnectors;
}

export function loadNominalisations(): NominalisationCompileResult {
  if (!cachedNominal) cachedNominal = compileNominalisationFile(nominalisationJson);
  throwOnErrors(cachedNominal, 'nominalisation.json');
  return cachedNominal;
}

// ---------------------------------------------------------------------------
// Production (SPEC §3.7)
// ---------------------------------------------------------------------------

let cachedTransforms: TransformCompileResult | null = null;
let cachedChunks: ChunkCompileResult | null = null;
let cachedPrompts: PromptCompileResult | null = null;
let cachedSpeaking: SpeakingCompileResult | null = null;

export function transformResult(): TransformCompileResult {
  if (!cachedTransforms) cachedTransforms = compileTransformFile(transformsJson);
  return cachedTransforms;
}

export function loadTransforms(): TransformCompileResult {
  const result = transformResult();
  throwOnErrors(result, 'transforms.json');
  return result;
}

export function loadChunks(): ChunkCompileResult {
  if (!cachedChunks) cachedChunks = compileChunkFile(chunksJson);
  throwOnErrors(cachedChunks, 'chunks.json');
  return cachedChunks;
}

export function loadWritingPrompts(): PromptCompileResult {
  if (!cachedPrompts) cachedPrompts = compilePromptFile(promptsJson);
  throwOnErrors(cachedPrompts, 'prompts.json');
  return cachedPrompts;
}

export function loadSpeakingPrompts(): SpeakingCompileResult {
  if (!cachedSpeaking) cachedSpeaking = compileSpeakingFile(speakingPromptsJson);
  throwOnErrors(cachedSpeaking, 'speakingPrompts.json');
  return cachedSpeaking;
}

/**
 * The Transform Gym's seventh operation. The 60 Nominalstil ↔ Verbalstil pairs
 * already exist in nominalisation.json, so they are joined in here rather than
 * duplicated — two copies of the same content is two things to keep in step.
 */
export function allTransformItems(): { operations: TransformOperation[]; items: TransformItem[] } {
  const base = loadTransforms();
  const nominal = loadNominalisations();
  const operations: TransformOperation[] = [
    ...base.operations,
    {
      id: 'nominal-verbal',
      label: 'Nominalstil → Verbalstil',
      instruction: 'Löse den Nominalstil in einen Nebensatz auf.',
      why: 'German officialese compresses whole clauses into prepositional phrases. If you cannot unpack them you cannot read a contract; if you cannot build them you cannot write a report.',
      tag: 'nominalization',
    },
  ];
  const items: TransformItem[] = [
    ...base.items,
    ...nominal.pairs.map((pair) => ({
      id: `tfn-${pair.id}`,
      operation: 'nominal-verbal',
      from: pair.nominal,
      to: pair.verbal,
    })),
  ];
  return { operations, items };
}

let cachedExams: ExamCompileResult | null = null;

export function loadMockExams(): ExamCompileResult {
  if (!cachedExams) cachedExams = compileMockExamFile(mockExamsJson);
  throwOnErrors(cachedExams, 'mockExams.json');
  return cachedExams;
}

export const CONTENT_VERSION: string =
  (sentencesJson as { version?: string }).version ?? 'unknown';
