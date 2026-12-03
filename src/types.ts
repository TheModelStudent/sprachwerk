/**
 * Domain types. These mirror SPEC §2 exactly; additions are marked ADDED and are
 * documented in ARCHITECTURE.md. Nothing here may drift from the spec silently.
 */
import type { Card as FSRSCard } from 'ts-fsrs';

export type SrsCard = FSRSCard;

export type Pos =
  | 'noun'
  | 'verb'
  | 'adj'
  | 'adv'
  | 'prep'
  | 'conj'
  | 'particle'
  | 'phrase'
  // ADDED. SPEC §2's list covers content words, but the Reader has to gloss
  // every token the learner clicks, and "der" is the most frequent word in the
  // language. Closed classes need a part of speech like anything else.
  | 'det'
  | 'pron'
  | 'num';

export type Gender = 'm' | 'f' | 'n';
export type Cefr = 'A1' | 'A2' | 'B1' | 'B2';
export type Case = 'nom' | 'acc' | 'dat' | 'gen';

/**
 * The app's diagnostic vocabulary. Every error is tagged with one of these, and
 * the rolling error log over these tags is what decides what to drill.
 * Order matters only for display grouping.
 */
export const SKILL_TAGS = [
  'case.acc.after-verb',
  'case.dat.after-verb',
  'case.gen',
  'case.wechselprep.wohin',
  'case.wechselprep.wo',
  'gender.assignment',
  'plural.formation',
  'adj.strong',
  'adj.weak',
  'adj.mixed',
  'order.v2',
  'order.verb-final',
  'order.tekamolo',
  'order.separable-prefix',
  // ADDED. Pronoun placement is its own failure mode and needs its own tag: the
  // accusative-before-dative reversal is the single most-missed ordering rule in
  // the language, and folding it into `order.tekamolo` would hide it.
  'order.pronoun',
  'verb.strong-ablaut',
  'verb.perfekt-aux',
  'verb.konjunktiv2',
  'verb.passive',
  'verb.valency-prep',
  'verb.reflexive',
  'connector.subordinating',
  'connector.adverbial',
  'nominalization',
  'particle.modal',
  'pron.vowel-length',
  'pron.ch-laut',
  'pron.r',
  'pron.umlaut',
  'pron.final-devoicing',
  // Cognate Bridge (SPEC §3.2). One tag per sound law, so the error log can say
  // "your k→ch is solid but your p→pf is not" instead of "cognates: weak".
  'cognate.t-s',
  'cognate.p-f',
  'cognate.k-ch',
  'cognate.d-t',
  'cognate.th-d',
  'cognate.v-b',
  'cognate.y-g',
  'cognate.ly-lich',
  'cognate.tion',
  'cognate.ity-itaet',
  'cognate.ism-ismus',
  'cognate.y-ie',
  'cognate.false-friend',
  // Word Factory (SPEC §3.3). Gender itself already has `gender.assignment`;
  // these are the generative machinery around it.
  'morph.compound-head',
  'morph.fugen',
  'morph.prefix-semantics',
  'morph.prefix-separability',
  // ADDED (Reader, SPEC §3.5). A sentence mined from a text is kept because a
  // WORD in it was worth keeping; the learner is not asked to classify the
  // grammar at mining speed. Without a tag of its own the card would have to
  // borrow a grammar tag it does not test, which is exactly the poisoning of the
  // weak-spot ranking that db/seed.ts is careful to avoid.
  'vocab.mined',
] as const;

export type SkillTag = (typeof SKILL_TAGS)[number];

/** Tags that only become reachable once the audio modules exist (SPEC §3.6). */
export const AUDIO_ONLY_TAGS: readonly SkillTag[] = [
  'pron.vowel-length',
  'pron.ch-laut',
  'pron.r',
  'pron.umlaut',
  'pron.final-devoicing',
];

/** Tags owned by the Cognate Bridge, not by sentence content (SPEC §3.2). */
export const COGNATE_TAGS: readonly SkillTag[] = [
  'cognate.t-s',
  'cognate.p-f',
  'cognate.k-ch',
  'cognate.d-t',
  'cognate.th-d',
  'cognate.v-b',
  'cognate.y-g',
  'cognate.ly-lich',
  'cognate.tion',
  'cognate.ity-itaet',
  'cognate.ism-ismus',
  'cognate.y-ie',
  'cognate.false-friend',
];

/** Tags owned by the Word Factory (SPEC §3.3). */
export const WORD_FACTORY_TAGS: readonly SkillTag[] = [
  'morph.compound-head',
  'morph.fugen',
  'morph.prefix-semantics',
  'morph.prefix-separability',
];

/** Tags owned by the Reader (SPEC §3.5). Produced at runtime, never authored. */
export const READER_TAGS: readonly SkillTag[] = ['vocab.mined'];

/** Tags that sentences.json is expected to cover; drives its coverage report. */
export const SENTENCE_TAGS: readonly SkillTag[] = SKILL_TAGS.filter(
  (tag) =>
    !AUDIO_ONLY_TAGS.includes(tag) &&
    !COGNATE_TAGS.includes(tag) &&
    !WORD_FACTORY_TAGS.includes(tag) &&
    !READER_TAGS.includes(tag),
);

// ---------------------------------------------------------------------------
// Cognate Bridge (SPEC §3.2)
// ---------------------------------------------------------------------------

export type CognateRuleId =
  | 't-s'
  | 'p-f'
  | 'k-ch'
  | 'd-t'
  | 'th-d'
  | 'v-b'
  | 'y-g'
  | 'ly-lich'
  | 'tion'
  | 'ity-itaet'
  | 'ism-ismus'
  | 'y-ie';

export const COGNATE_RULE_IDS: readonly CognateRuleId[] = [
  't-s',
  'p-f',
  'k-ch',
  'd-t',
  'th-d',
  'v-b',
  'y-g',
  'ly-lich',
  'tion',
  'ity-itaet',
  'ism-ismus',
  'y-ie',
];

export interface CognateRule {
  id: CognateRuleId;
  /**
   * 'shift' — a High German consonant shift law, applying inside the word.
   * 'suffix' — a word-ending correspondence, applying only at the end.
   */
  kind: 'shift' | 'suffix';
  /** "t" or "-ity". Display form. */
  english: string;
  /** "s / ss / z / tz". Display form. */
  german: string;
  /** One line, imperative. This is the whole rule. */
  statement: string;
  /** One sentence of history. SPEC §3.2: history makes the rule stick. */
  why: string;
  /** Letter sequences to look for on the English side, longest first. */
  fromForms: string[];
  /** Letter sequences to look for on the German side, longest first. */
  toForms: string[];
  /** Gender every noun formed by this suffix takes. Suffix rules only. */
  gender?: Gender;
  /** Anything that trips learners up, shown under the rule statement. */
  caveat?: string;
}

/** How reliably the rule alone gets you from the English word to the German. */
export type CognateConfidence = 'exact' | 'shifted' | 'partial';

/** Half-open offsets into a plain word, marking letters the rule moved. */
export interface MarkSpan {
  start: number;
  end: number;
}

export interface CognatePair {
  id: string;
  /** Bracket-free. Authored as `wa[t]er`; the compiler splits it. */
  english: string;
  german: string;
  englishMarks: MarkSpan[];
  germanMarks: MarkSpan[];
  /** Nouns only. Drives the der/die/das colour chip. */
  gender?: Gender;
  rule: CognateRuleId;
  /** Other rules also visible in this pair, e.g. plant→Pflanze is p-f and t-s. */
  alsoRules?: CognateRuleId[];
  confidence: CognateConfidence;
  cefr: Cefr;
  /** Short, natural German sentence using the German word. */
  example: string;
  /** Shown when the pair needs a caveat (meaning drift, register, regionality). */
  note?: string;
}

export interface FalseFriend {
  id: string;
  german: string;
  gender?: Gender;
  /** The English word it is mistaken for. */
  looksLike: string;
  /** What the German word actually means. */
  actualMeaning: string;
  /** The German word you actually wanted for `looksLike`. */
  englishWordIs: string;
  cefr: Cefr;
  example: string;
  /** English gloss of `example`, so the trap is visible in context. */
  exampleEnglish: string;
  /** One sentence naming the trap explicitly. */
  trap: string;
}

// ---------------------------------------------------------------------------
// Word Factory (SPEC §3.3)
// ---------------------------------------------------------------------------

/**
 * How a gender rule decides whether it applies.
 *  'suffix'   — the noun ends in this string
 *  'prefix'   — the noun starts with it (Ge- collectives)
 *  'semantic' — an explicit list of members (days, metals, compass points)
 */
export type GenderRuleKind = 'suffix' | 'prefix' | 'semantic';

export interface GenderRuleException {
  word: string;
  gender: Gender;
  why: string;
}

export interface GenderRule {
  id: string;
  kind: GenderRuleKind;
  /** "-ung", "Ge-", or a plain-English description for semantic rules. */
  pattern: string;
  gender: Gender;
  /**
   * Rounded conventional teaching figure, NOT a measured corpus count.
   * See content/SCHEMA.md — overstating these would teach false confidence.
   */
  reliability: number;
  /** Higher wins. Diminutives are 100 and beat everything. */
  priority: number;
  statement: string;
  why?: string;
  examples: string[];
  exceptions: GenderRuleException[];
  /** Semantic rules only: the words the rule covers. */
  members?: string[];
  /**
   * Longer endings that are NOT this suffix and must not match it. The agent
   * -in claims der Schein without this, and the Latin -um claims der Raum.
   */
  blockedBy?: string[];
}

export type CompoundPartType = 'stem' | 'linker' | 'prefix' | 'suffix';

export interface CompoundPart {
  text: string;
  type: CompoundPartType;
  /** English gloss. Linkers have none — they carry no meaning. */
  gloss?: string;
}

export interface Compound {
  id: string;
  word: string;
  gender: Gender;
  parts: CompoundPart[];
  /** Index into `parts` of the head — always the last stem. */
  headIndex: number;
  /** Glosses joined with hyphens: "swiftness-limitation". */
  literal: string;
  /** What it actually means: "speed limit". */
  meaning: string;
  transparency: 'high' | 'medium' | 'opaque';
  cefr: Cefr;
  note?: string;
}

export type Separability = 'yes' | 'no' | 'both';

export interface PrefixEntry {
  id: string;
  /** Display form, e.g. "ver-". */
  prefix: string;
  separable: Separability;
  /** The meaning operator this prefix applies to a stem. */
  operator: string;
  why?: string;
  note?: string;
}

export interface StemEntry {
  id: string;
  stem: string;
  gloss: string;
  /** True for the stems that form the matrix's column axis. */
  axis: boolean;
}

export interface PrefixVerb {
  id: string;
  prefix: string;
  stem: string;
  verb: string;
  meaning: string;
  separable: boolean;
  /**
   * Where the stress falls, for über-/um-/durch-, where it is the ONLY thing
   * distinguishing two different verbs: ÜBERsetzen (ferry) vs überSETZen
   * (translate).
   */
  stress?: 'prefix' | 'stem';
  literal?: string;
  example: string;
  exampleEnglish: string;
  cefr: Cefr;
  note?: string;
}

// ---------------------------------------------------------------------------
// Reader (SPEC §3.5)
// ---------------------------------------------------------------------------

export interface ReaderQuestion {
  question: string;
  /** Accepted answers. The first is the model answer shown after grading. */
  answers: string[];
}

/** A word glossed by the text itself, for vocabulary outside the core lexicon. */
export interface GlossaryEntry {
  lemma: string;
  pos: Pos;
  gender?: Gender;
  gloss: string;
}

export interface ReaderText {
  id: string;
  title: string;
  subtitle: string;
  cefr: Cefr;
  paragraphs: string[];
  wordCount: number;
  questions: ReaderQuestion[];
  /** Three sentences. Revealed after the learner writes their own. */
  summary: string;
  glossary: GlossaryEntry[];
  /** Set for texts the learner pasted in, absent for shipped ones. */
  imported?: boolean;
  source?: string;
}

/**
 * What the learner knows, keyed by lemma. Kept apart from `Lexeme` on purpose:
 * a Lexeme is content and ships with the app, this is learner data and belongs
 * in the export.
 */
// ---------------------------------------------------------------------------
// Audio modules (SPEC §3.6)
// ---------------------------------------------------------------------------

export interface PairContrast {
  id: string;
  tag: SkillTag;
  label: string;
  statement: string;
  why: string;
}

export interface MinimalPair {
  id: string;
  contrast: string;
  a: string;
  b: string;
  aGloss: string;
  bGloss: string;
  aGender?: Gender;
  bGender?: Gender;
  /** True when the two are genuinely identical in speech (Rad/Rat). */
  homophone?: boolean;
  note?: string;
}

/**
 * A stored shadowing take. The blob lives in IndexedDB with everything else, so
 * "Then vs Now" works offline and the recordings travel in the export like all
 * other progress.
 */
export interface Recording {
  id?: number;
  /** Sentence id or minimal-pair id this take belongs to. */
  refId: string;
  ts: number;
  blob: Blob;
  mimeType: string;
  durationMs: number;
  /** Peak amplitudes, 0..1, for drawing the waveform without decoding audio. */
  peaks: number[];
}

// ---------------------------------------------------------------------------
// Grammar Lab (SPEC §3.4)
// ---------------------------------------------------------------------------

export interface StrongVerb {
  infinitive: string;
  preterite: string;
  participle: string;
  aux: 'haben' | 'sein';
  gloss: string;
  present3?: string;
  note?: string;
  /** Which ablaut class it belongs to — the thing actually being learned. */
  classId: string;
}

export interface AblautClass {
  id: string;
  /** "ei – ie – ie" */
  pattern: string;
  statement: string;
  why: string;
  verbs: StrongVerb[];
}

export interface DativeVerb {
  verb: string;
  gloss: string;
  example: string;
  exampleEnglish: string;
  /** What an English speaker gets wrong about it. */
  trap?: string;
}

export interface ValencyPair {
  id: string;
  verb: string;
  prep: string;
  case: 'nom' | 'acc' | 'dat' | 'gen';
  gloss: string;
  example: string;
  exampleEnglish: string;
  note?: string;
}

export interface Konjunktiv2Form {
  infinitive: string;
  form: string;
  gloss: string;
  /** True for the ~15 verbs whose real Konjunktiv II is still in living use. */
  real: boolean;
  example: string;
  exampleEnglish: string;
}

export interface WechselPreposition {
  id: string;
  prep: string;
  gloss: string;
  accContraction?: string;
  datContraction?: string;
  relation: string;
  note?: string;
}

export interface WechselVerbPair {
  id: string;
  /** The transitive, motion verb: legen, stellen, setzen … */
  motion: string;
  /** The intransitive, resting verb: liegen, stehen, sitzen … */
  rest: string;
  motionParts: string;
  restParts: string;
  gloss: string;
  use: string;
  why?: string;
}

export interface SandboxObject {
  id: string;
  noun: string;
  gender: Gender;
  plural: string;
  gloss: string;
  verbPair: string;
  icon: string;
}

export interface SandboxContainer {
  id: string;
  noun: string;
  gender: Gender;
  plural: string;
  gloss: string;
  prepositions: string[];
  icon: string;
}

export interface FixedPrepGroup {
  label: string;
  mnemonic: string;
  why: string;
  prepositions: { prep: string; gloss: string; example: string; note?: string }[];
}

export interface WechselConfig {
  version: string;
  description?: string;
  rule: { question: string; accusative: string; dative: string; why: string };
  prepositions: WechselPreposition[];
  verbPairs: WechselVerbPair[];
  objects: SandboxObject[];
  containers: SandboxContainer[];
  fixedAccusative: FixedPrepGroup;
  fixedDative: FixedPrepGroup;
}

export interface ParticlePair {
  without: string;
  with: string;
  withoutTone: string;
  withTone: string;
  /** The social situation the WITH version fits. */
  situation: string;
  /** Situations it does not fit — the wrong answers. */
  distractors: string[];
  note?: string;
}

export interface ModalParticle {
  id: string;
  particle: string;
  operator: string;
  englishTone: string;
  why: string;
  register: string;
  pairs: ParticlePair[];
}

export interface Connector {
  connector: string;
  gloss: string;
  example: string;
  exampleEnglish: string;
  note?: string;
}

export interface ConnectorGroup {
  id: string;
  label: string;
  /** What it does to the word order of the clause that follows. */
  effect: string;
  why: string;
  orderTag: SkillTag;
  connectors: Connector[];
}

export interface NominalPair {
  id: string;
  nominal: string;
  verbal: string;
  hint: string;
  cefr: Cefr;
}

// ---------------------------------------------------------------------------
// Production (SPEC §3.7)
// ---------------------------------------------------------------------------

export interface TransformOperation {
  id: string;
  label: string;
  instruction: string;
  why: string;
  tag: SkillTag;
}

export interface TransformItem {
  id: string;
  operation: string;
  from: string;
  to: string;
}

export interface ChunkGroup {
  id: string;
  label: string;
  why: string;
}

export interface DiscourseChunk {
  id: string;
  group: string;
  phrase: string;
  gloss: string;
  example: string;
  note?: string;
}

export interface WritingPrompt {
  id: string;
  cefr: Cefr;
  title: string;
  prompt: string;
  minWords: number;
  maxWords: number;
  targetTags: SkillTag[];
  /** A native-quality answer, revealed only after the learner submits. */
  model: string;
  /** What the model is demonstrating — shown beside it, not left to be guessed. */
  structures: string[];
}

/**
 * A piece of the learner's own writing. Kept forever on purpose: SPEC §3.7 wants
 * month 1 rereadable in month 4, and that is only possible if nothing is thrown
 * away.
 */
export interface Writing {
  id?: number;
  promptId: string;
  ts: number;
  text: string;
  wordCount: number;
  /** Errors the learner tagged in their own work; these feed the error log. */
  selfTags: SkillTag[];
  /** Self-assessment 1-5 against the rubric, once the model has been read. */
  selfScore?: number;
  notes?: string;
}

export interface SpeakingRubricRow {
  id: string;
  label: string;
  descriptor: string;
  band5: string;
  band1: string;
}

export interface SpeakingPrompt {
  id: string;
  cefr: Cefr;
  prompt: string;
}

/** A 60-second take, scored by the learner against the four descriptors. */
export interface SpeakingTake {
  id?: number;
  promptId: string;
  ts: number;
  durationMs: number;
  /** Key is a rubric row id; value is 1-5. */
  scores: Record<string, number>;
  /** Links to the blob in `recordings`. */
  recordingId?: number;
  notes?: string;
}

// ---------------------------------------------------------------------------
// Mock exams (SPEC §3.9)
// ---------------------------------------------------------------------------

export interface ExamQuestion {
  prompt: string;
  options: string[];
  answer: number;
  why: string;
}

export interface ReadingPassage {
  id: string;
  title: string;
  text: string;
  questions: ExamQuestion[];
}

export interface ListeningPassage {
  id: string;
  title: string;
  transcript: string;
  questions: ExamQuestion[];
}

export interface ExamWritingTask {
  id: string;
  task: string;
  minWords: number;
  model: string;
  structures: string[];
}

export interface ExamSpeakingTask {
  id: string;
  task: string;
  minutes: number;
}

export type ExamSection = 'lesen' | 'hoeren' | 'schreiben' | 'sprechen';

export interface MockExamSet {
  id: string;
  level: 'B1' | 'B2';
  title: string;
  minutes: Record<ExamSection, number>;
  lesen: ReadingPassage[];
  hoeren: ListeningPassage[];
  schreiben: ExamWritingTask[];
  sprechen: ExamSpeakingTask[];
}

/** One completed sitting, kept so a second attempt can be compared. */
export interface ExamAttempt {
  id?: number;
  setId: string;
  ts: number;
  /** Correct answers per auto-scored section. */
  lesen: { correct: number; total: number };
  hoeren: { correct: number; total: number };
  /** Word count of what was written; the model is compared by the learner. */
  schreibenWords: number;
  /** Self-scored 1-5 against the band descriptors. */
  schreibenSelf?: number;
  sprechenSelf?: number;
  minutesTaken: number;
}

export type KnownState = 'known' | 'learning' | 'unknown';

export interface LexemeState {
  lemma: string;
  state: KnownState;
  ts: number;
  /** 'baseline' when seeded from the CEFR band, 'manual' when the learner said so. */
  source: 'baseline' | 'manual' | 'mined';
}

// ---------------------------------------------------------------------------
// Lexeme
// ---------------------------------------------------------------------------

export interface MorphologyPart {
  text: string;
  type: 'prefix' | 'stem' | 'suffix' | 'linker';
  lexemeId?: string;
}

export interface Lexeme {
  id: string;
  lemma: string;
  pos: Pos;
  gender?: Gender;
  plural?: string;
  gloss: string[];
  cefr: Cefr;
  freqRank: number;

  morphology?: {
    parts: MorphologyPart[];
    headId?: string;
    literal?: string;
    transparency: 'high' | 'medium' | 'opaque';
  };
  cognate?: {
    english: string;
    rule: string;
    confidence: 'exact' | 'shifted' | 'false-friend';
    note?: string;
  };
  genderRule?: string;

  verb?: {
    class: 'weak' | 'strong' | 'mixed' | 'modal';
    ablautClass?: string;
    principalParts?: [string, string, string];
    aux: 'haben' | 'sein' | 'both';
    separable?: boolean;
    prefix?: string;
    valency: {
      case?: 'acc' | 'dat' | 'gen' | 'acc+dat';
      preposition?: { prep: string; case: 'acc' | 'dat'; sense: string }[];
      reflexive?: 'acc' | 'dat' | null;
    };
  };
}

// ---------------------------------------------------------------------------
// Sentence
// ---------------------------------------------------------------------------

export interface ClozeTarget {
  /** Character offset into `Sentence.de`, inclusive. Computed at content build. */
  start: number;
  /** Character offset into `Sentence.de`, exclusive. Computed at content build. */
  end: number;
  /** ADDED: the surface string, denormalised so the runtime never re-slices. */
  text: string;
  tests: SkillTag[];
  /**
   * ADDED: hand-authored reason, surfaced verbatim in near-miss feedback.
   * "…the ending should be -em because helfen takes the dative."
   */
  why?: string;
}

export interface Sentence {
  id: string;
  de: string;
  en: string;
  audioHint?: string;
  cefr: string;
  lexemeIds: string[];
  clozeTargets: ClozeTarget[];
  grammarTags: SkillTag[];
  source?: string;
}

// ---------------------------------------------------------------------------
// Review cards
// ---------------------------------------------------------------------------

export type CardKind =
  | 'produce'
  | 'cloze'
  | 'speak'
  | 'build'
  | 'listen-write'
  | 'transform';

export interface ReviewCard {
  id: string;
  kind: CardKind;
  refId: string;
  skillTags: SkillTag[];
  fsrs: SrsCard;
  suspended: boolean;
  leech: boolean;
  /** ADDED: which gap of `Sentence.clozeTargets` this card tests. */
  targetIndex?: number;
}

// ---------------------------------------------------------------------------
// The error log — the app's brain
// ---------------------------------------------------------------------------

export type DiffKind =
  | 'ending'
  | 'wordorder'
  | 'gender'
  | 'lexical'
  | 'spelling'
  | 'omission';

export interface ErrorEvent {
  /** ADDED: Dexie auto-increment primary key. */
  id?: number;
  ts: number;
  skillTag: SkillTag;
  cardId: string;
  userAnswer: string;
  correct: string;
  diffKind: DiffKind;
}

/**
 * ADDED (not in SPEC §2). Every graded answer, win or lose.
 *
 * Rationale: measured retention (SPEC §3.1) and any future FSRS parameter
 * optimisation both need full review history, and history you did not capture on
 * day one can never be backfilled. One extra table now, weeks of data later.
 */
export interface ReviewLogRow {
  id?: number;
  ts: number;
  cardId: string;
  /** Denormalised from the card so per-tag accuracy is a single table scan. */
  skillTags: SkillTag[];
  /** 1=Again 2=Hard 3=Good 4=Easy — the learner's self-grade. */
  rating: 1 | 2 | 3 | 4;
  /** What the grader decided, independent of the self-grade. */
  verdict: 'correct' | 'near-miss' | 'incorrect';
  diffKind?: DiffKind;
  stateBefore: number;
  stabilityAfter: number;
  difficultyAfter: number;
  elapsedDays: number;
  scheduledDays: number;
  /** Time from card presentation to submit, ms. Used for the <1s target. */
  latencyMs?: number;
}

/**
 * A non-SRS drill attempt. The Cognate Bridge deliberately does not create one
 * FSRS card per word pair: the thing being learned is the RULE, and scheduling
 * `water → Wasser` as an item is exactly the memorization this app exists to
 * avoid. Drill selection is driven by measured per-rule accuracy instead, and
 * this table is where that measurement lives.
 */
export type DrillModule =
  | 'cognate'
  | 'gender'
  | 'compound'
  | 'prefix'
  | 'audio'
  | 'grammar'
  | 'produce';

export const DRILL_KINDS = [
  'guess-de',
  'guess-en',
  'false-friend',
  'gender-reflex',
  'compound-gender',
  'compound-build',
  'compound-gloss',
  'prefix-meaning',
  'prefix-separate',
  'prefix-hold',
  // Audio modules (SPEC §3.6). Dictation is a drill rather than an FSRS card
  // because what it measures is a SOUND class, the same argument as the cognate
  // rules: you are training an ear, not memorising a sentence.
  'dictation',
  'minimal-pair',
  'shadow',
  'pronounce',
  // Grammar Lab (SPEC §3.4).
  'wechsel-place',
  'adj-ending',
  'case-machine',
  'word-order',
  'ablaut',
  'aux-choice',
  'konjunktiv2',
  'passive',
  'particle',
  'connector',
  'nominalise',
  // Production (SPEC §3.7).
  'transform',
  'chunk',
  'free-write',
  'speak-minute',
] as const;

export type DrillKind = (typeof DRILL_KINDS)[number];

export interface DrillAttempt {
  id?: number;
  ts: number;
  module: DrillModule;
  drill: DrillKind;
  /** Stable content id, e.g. "cog:t-s:water", "cmp:handschuh", "pv:ver:stehen". */
  itemId: string;
  /**
   * The RULE the item exercised, when there is one: a gender rule id, a prefix
   * id, or "compound-head". Per-rule accuracy is tracked separately from
   * per-word accuracy, and this field is what makes that possible — SPEC §3.3c
   * wants the rule trained, not the word.
   */
  ruleId?: string;
  skillTags: SkillTag[];
  /** Full credit. Partial credit still counts as an error in the log. */
  correct: boolean;
  /** 0..1 edit-distance score, before the correct/incorrect threshold. */
  score: number;
  answer: string;
  expected: string;
  latencyMs?: number;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export interface Settings {
  /** Always the literal 'app'. Single-row table. */
  id: 'app';
  /** FSRS desired retention. SPEC §3.8 default 0.90. */
  retention: number;
  maximumInterval: number;
  enableFuzz: boolean;
  dailyNewLimit: number;
  /** 0 = unlimited. */
  dailyReviewLimit: number;
  ttsVoiceURI: string | null;
  ttsRate: number;
  /** ae/oe/ue → ä/ö/ü in answer fields. */
  umlautAutoConvert: boolean;
  /**
   * ss → ß. Split out from the above because `ss` is a legitimate digraph in
   * hundreds of common words (essen, Wasser, dass, Fluss) — see ARCHITECTURE.md.
   */
  umlautAutoConvertSS: boolean;
  /** Lapses before a card is auto-suspended and offered for reformulation. */
  leechThreshold: number;
  /** Content version last seeded, so hand-edits to /content get picked up. */
  seededContentVersion: string | null;
  /**
   * ADDED. When progress was last exported, epoch ms. All of it lives in one
   * browser's IndexedDB, which a cleared cache erases without warning, so the
   * app nudges weekly — measured from this rather than shown on a timer, so the
   * nudge disappears as soon as it has been acted on.
   */
  lastExportAt: number | null;
}

export const DEFAULT_SETTINGS: Settings = {
  id: 'app',
  retention: 0.9,
  maximumInterval: 36500,
  enableFuzz: true,
  dailyNewLimit: 15,
  dailyReviewLimit: 0,
  ttsVoiceURI: null,
  ttsRate: 0.95,
  umlautAutoConvert: true,
  umlautAutoConvertSS: true,
  leechThreshold: 6,
  seededContentVersion: null,
  lastExportAt: null,
};
