/**
 * Zod schemas for everything in /content.
 *
 * These are the single source of truth for the content format: `npm run
 * validate:content` and the runtime loader both use them, so content that boots
 * the app is exactly the content that passes validation.
 *
 * `.strict()` everywhere is deliberate — a typo'd key in a hand-edited file
 * should be a loud failure, not a silently ignored field.
 */
import { z } from 'zod';
import { SKILL_TAGS } from '../types';

export const skillTagSchema = z.enum(SKILL_TAGS);
export const cefrSchema = z.enum(['A1', 'A2', 'B1', 'B2']);

/**
 * Authored cloze target. Note there are no character offsets here: hand-editing
 * `{ "start": 9, "end": 16 }` is not something a human can do reliably, so the
 * author writes the surface string and the compiler computes the offsets that
 * SPEC §2 requires. See ARCHITECTURE.md.
 */
export const authoredClozeTargetSchema = z
  .object({
    /** Exact substring of `de` to blank out. Matched at word boundaries only. */
    text: z.string().min(1),
    /** 1-based, required only when `text` occurs more than once in `de`. */
    occurrence: z.number().int().positive().optional(),
    tests: z.array(skillTagSchema).min(1),
    /** Shown verbatim in near-miss feedback after "because …". Lower case, no full stop. */
    why: z.string().min(1).optional(),
  })
  .strict();

export const authoredSentenceSchema = z
  .object({
    id: z.string().regex(/^s\d{3,}$/, 'ids look like "s001"'),
    de: z.string().min(1),
    en: z.string().min(1),
    cefr: cefrSchema,
    grammarTags: z.array(skillTagSchema).min(1),
    clozeTargets: z.array(authoredClozeTargetSchema).min(1),
    lexemeIds: z.array(z.string()).default([]),
    audioHint: z.string().optional(),
    source: z.string().optional(),
  })
  .strict();

export const sentenceFileSchema = z
  .object({
    version: z.string().min(1),
    description: z.string().optional(),
    sentences: z.array(authoredSentenceSchema).min(1),
  })
  .strict();

// ---------------------------------------------------------------------------
// cognates.json (SPEC §3.2)
// ---------------------------------------------------------------------------

export const cognateRuleIdSchema = z.enum([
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
]);

export const genderSchema = z.enum(['m', 'f', 'n']);

export const cognateRuleSchema = z
  .object({
    id: cognateRuleIdSchema,
    kind: z.enum(['shift', 'suffix']),
    english: z.string().min(1),
    german: z.string().min(1),
    statement: z.string().min(1),
    why: z.string().min(1),
    fromForms: z.array(z.string().min(1)).min(1),
    toForms: z.array(z.string().min(1)).min(1),
    gender: genderSchema.optional(),
    caveat: z.string().min(1).optional(),
  })
  .strict();

export const cognatePairSchema = z
  .object({
    english: z.string().min(1),
    german: z.string().min(1),
    gender: genderSchema.optional(),
    rule: cognateRuleIdSchema,
    alsoRules: z.array(cognateRuleIdSchema).optional(),
    confidence: z.enum(['exact', 'shifted', 'partial']),
    cefr: cefrSchema,
    example: z.string().min(1),
    note: z.string().min(1).optional(),
  })
  .strict();

export const falseFriendSchema = z
  .object({
    german: z.string().min(1),
    gender: genderSchema.optional(),
    looksLike: z.string().min(1),
    actualMeaning: z.string().min(1),
    englishWordIs: z.string().min(1),
    cefr: cefrSchema,
    example: z.string().min(1),
    exampleEnglish: z.string().min(1),
    trap: z.string().min(1),
  })
  .strict();

export const cognateFileSchema = z
  .object({
    version: z.string().min(1),
    description: z.string().optional(),
    rules: z.array(cognateRuleSchema).min(1),
    pairs: z.array(cognatePairSchema).min(1),
    falseFriends: z.array(falseFriendSchema).min(1),
  })
  .strict();

export type AuthoredCognatePair = z.infer<typeof cognatePairSchema>;
export type AuthoredFalseFriend = z.infer<typeof falseFriendSchema>;
export type CognateFile = z.infer<typeof cognateFileSchema>;

// ---------------------------------------------------------------------------
// genderRules.json (SPEC §3.3c)
// ---------------------------------------------------------------------------

export const genderRuleSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(['suffix', 'prefix', 'semantic']),
    pattern: z.string().min(1),
    gender: genderSchema,
    reliability: z.number().int().min(1).max(100),
    priority: z.number().int().min(0).max(100),
    statement: z.string().min(1),
    why: z.string().min(1).optional(),
    examples: z.array(z.string().min(1)).min(3),
    exceptions: z
      .array(
        z
          .object({
            word: z.string().min(1),
            gender: genderSchema,
            why: z.string().min(1),
          })
          .strict(),
      )
      .default([]),
    members: z.array(z.string().min(1)).optional(),
    blockedBy: z.array(z.string().min(1)).optional(),
  })
  .strict();

export const genderRuleFileSchema = z
  .object({
    version: z.string().min(1),
    description: z.string().optional(),
    rules: z.array(genderRuleSchema).min(1),
  })
  .strict();

export type GenderRuleFile = z.infer<typeof genderRuleFileSchema>;

// ---------------------------------------------------------------------------
// morphology.json (SPEC §3.3a and §3.3b)
// ---------------------------------------------------------------------------

export const compoundSchema = z
  .object({
    word: z.string().min(1),
    gender: genderSchema,
    /** Space separated. `+x` linker, `-x` suffix, `x-` prefix, else stem. */
    parts: z.string().min(1),
    /** Pipe separated, one per non-linker part. */
    gloss: z.string().min(1),
    meaning: z.string().min(1),
    transparency: z.enum(['high', 'medium', 'opaque']),
    cefr: cefrSchema,
    note: z.string().min(1).optional(),
  })
  .strict();

export const prefixSchema = z
  .object({
    id: z.string().min(1),
    prefix: z.string().min(1),
    separable: z.enum(['yes', 'no', 'both']),
    operator: z.string().min(1),
    why: z.string().min(1).optional(),
    note: z.string().min(1).optional(),
  })
  .strict();

export const stemSchema = z
  .object({
    id: z.string().min(1),
    stem: z.string().min(1),
    gloss: z.string().min(1),
    axis: z.boolean(),
  })
  .strict();

export const prefixVerbSchema = z
  .object({
    prefix: z.string().min(1),
    stem: z.string().min(1),
    verb: z.string().min(1),
    meaning: z.string().min(1),
    separable: z.boolean(),
    stress: z.enum(['prefix', 'stem']).optional(),
    literal: z.string().min(1).optional(),
    example: z.string().min(1),
    exampleEnglish: z.string().min(1),
    cefr: cefrSchema,
    note: z.string().min(1).optional(),
  })
  .strict();

export const morphologyFileSchema = z
  .object({
    version: z.string().min(1),
    description: z.string().optional(),
    compounds: z.array(compoundSchema).min(1),
    prefixes: z.array(prefixSchema).min(1),
    stems: z.array(stemSchema).min(1),
    prefixVerbs: z.array(prefixVerbSchema).min(1),
  })
  .strict();

export type MorphologyFile = z.infer<typeof morphologyFileSchema>;

// ---------------------------------------------------------------------------
// lexicon.json and readers/*.json (SPEC §3.5)
// ---------------------------------------------------------------------------

export const posSchema = z.enum(['noun','verb','adj','adv','prep','conj','particle','phrase','det','pron','num']);

export const lexemeSchema = z
  .object({
    lemma: z.string().min(1),
    pos: posSchema,
    gender: genderSchema.optional(),
    plural: z.string().min(1).optional(),
    gloss: z.string().min(1),
    cefr: cefrSchema,
    freqRank: z.number().int().positive(),
    valencyCase: z.enum(['acc','dat','gen','acc+dat']).optional(),
    valencyPrep: z.array(z.object({
      prep: z.string().min(1),
      case: z.enum(['acc','dat']),
      sense: z.string().default(''),
    }).strict()).optional(),
    reflexive: z.enum(['acc','dat']).optional(),
  })
  .strict();

export const lexiconFileSchema = z
  .object({
    version: z.string().min(1),
    description: z.string().optional(),
    lexemes: z.array(lexemeSchema).min(1),
  })
  .strict();

export const readerQuestionSchema = z
  .object({
    question: z.string().min(1),
    answers: z.array(z.string().min(1)).min(1),
  })
  .strict();

export const glossaryEntrySchema = z
  .object({
    lemma: z.string().min(1),
    pos: posSchema,
    gender: genderSchema.optional(),
    gloss: z.string().min(1),
  })
  .strict();

export const readerTextSchema = z
  .object({
    id: z.string().regex(/^r\d{2,}$/, 'reader ids look like "r01"'),
    title: z.string().min(1),
    subtitle: z.string().min(1),
    cefr: cefrSchema,
    paragraphs: z.array(z.string().min(1)).min(1),
    wordCount: z.number().int().positive(),
    questions: z.array(readerQuestionSchema).min(1),
    summary: z.string().min(1),
    glossary: z.array(glossaryEntrySchema).default([]),
    source: z.string().optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// minimalPairs.json (SPEC §3.6.4)
// ---------------------------------------------------------------------------

export const pronTagSchema = z.enum([
  'pron.vowel-length',
  'pron.ch-laut',
  'pron.r',
  'pron.umlaut',
  'pron.final-devoicing',
]);

export const contrastSchema = z
  .object({
    id: z.string().min(1),
    tag: pronTagSchema,
    label: z.string().min(1),
    statement: z.string().min(1),
    why: z.string().min(1),
  })
  .strict();

export const minimalPairSchema = z
  .object({
    contrast: z.string().min(1),
    a: z.string().min(1),
    b: z.string().min(1),
    aGloss: z.string().min(1),
    bGloss: z.string().min(1),
    aGender: genderSchema.optional(),
    bGender: genderSchema.optional(),
    /** True when the two really are identical in speech (Rad/Rat). */
    homophone: z.boolean().optional(),
    note: z.string().min(1).optional(),
  })
  .strict();

export const minimalPairFileSchema = z
  .object({
    version: z.string().min(1),
    description: z.string().optional(),
    contrasts: z.array(contrastSchema).min(1),
    pairs: z.array(minimalPairSchema).min(1),
  })
  .strict();

export type MinimalPairFile = z.infer<typeof minimalPairFileSchema>;

// ---------------------------------------------------------------------------
// Grammar Lab (SPEC §3.4)
// ---------------------------------------------------------------------------

export const caseSchema = z.enum(['nom', 'acc', 'dat', 'gen']);

export const strongVerbSchema = z
  .object({
    infinitive: z.string().min(1),
    preterite: z.string().min(1),
    participle: z.string().min(1),
    aux: z.enum(['haben', 'sein']),
    gloss: z.string().min(1),
    /** 3rd person singular present, when the stem vowel changes. */
    present3: z.string().min(1).optional(),
    note: z.string().min(1).optional(),
  })
  .strict();

export const ablautClassSchema = z
  .object({
    id: z.string().min(1),
    pattern: z.string().min(1),
    statement: z.string().min(1),
    why: z.string().min(1),
    verbs: z.array(strongVerbSchema).min(2),
  })
  .strict();

export const dativeVerbSchema = z
  .object({
    verb: z.string().min(1),
    gloss: z.string().min(1),
    example: z.string().min(1),
    exampleEnglish: z.string().min(1),
    trap: z.string().min(1).optional(),
  })
  .strict();

export const valencySchema = z
  .object({
    verb: z.string().min(1),
    prep: z.string().min(1),
    case: z.enum(['nom', 'acc', 'dat', 'gen']),
    gloss: z.string().min(1),
    example: z.string().min(1),
    exampleEnglish: z.string().min(1),
    note: z.string().min(1).optional(),
  })
  .strict();

export const konjunktiv2Schema = z
  .object({
    infinitive: z.string().min(1),
    form: z.string().min(1),
    gloss: z.string().min(1),
    real: z.boolean(),
    example: z.string().min(1),
    exampleEnglish: z.string().min(1),
  })
  .strict();

export const verbFileSchema = z
  .object({
    version: z.string().min(1),
    description: z.string().optional(),
    ablautClasses: z.array(ablautClassSchema).min(1),
    auxiliaryRule: z
      .object({
        statement: z.string().min(1),
        why: z.string().min(1),
        seinTriggers: z.array(
          z
            .object({
              kind: z.string().min(1),
              label: z.string().min(1),
              examples: z.array(z.string().min(1)).min(1),
              note: z.string().min(1).optional(),
            })
            .strict(),
        ),
      })
      .strict(),
    dativeVerbs: z.array(dativeVerbSchema).min(1),
    valency: z.array(valencySchema).min(1),
    konjunktiv2: z.array(konjunktiv2Schema).min(1),
  })
  .strict();

export const wechselFileSchema = z
  .object({
    version: z.string().min(1),
    description: z.string().optional(),
    rule: z
      .object({
        question: z.string().min(1),
        accusative: z.string().min(1),
        dative: z.string().min(1),
        why: z.string().min(1),
      })
      .strict(),
    prepositions: z.array(
      z
        .object({
          id: z.string().min(1),
          prep: z.string().min(1),
          gloss: z.string().min(1),
          accContraction: z.string().min(1).optional(),
          datContraction: z.string().min(1).optional(),
          relation: z.string().min(1),
          note: z.string().min(1).optional(),
        })
        .strict(),
    ).min(9),
    verbPairs: z.array(
      z
        .object({
          id: z.string().min(1),
          motion: z.string().min(1),
          rest: z.string().min(1),
          motionParts: z.string().min(1),
          restParts: z.string().min(1),
          gloss: z.string().min(1),
          use: z.string().min(1),
          why: z.string().min(1).optional(),
        })
        .strict(),
    ).min(5),
    objects: z.array(
      z
        .object({
          id: z.string().min(1),
          noun: z.string().min(1),
          gender: genderSchema,
          plural: z.string().min(1),
          gloss: z.string().min(1),
          verbPair: z.string().min(1),
          icon: z.string().min(1),
        })
        .strict(),
    ).min(1),
    containers: z.array(
      z
        .object({
          id: z.string().min(1),
          noun: z.string().min(1),
          gender: genderSchema,
          plural: z.string().min(1),
          gloss: z.string().min(1),
          prepositions: z.array(z.string().min(1)).min(1),
          icon: z.string().min(1),
        })
        .strict(),
    ).min(1),
    fixedAccusative: fixedPrepGroupSchema(),
    fixedDative: fixedPrepGroupSchema(),
  })
  .strict();

function fixedPrepGroupSchema() {
  return z
    .object({
      label: z.string().min(1),
      mnemonic: z.string().min(1),
      why: z.string().min(1),
      prepositions: z.array(
        z
          .object({
            prep: z.string().min(1),
            gloss: z.string().min(1),
            example: z.string().min(1),
            note: z.string().min(1).optional(),
          })
          .strict(),
      ).min(1),
    })
    .strict();
}

export const particleFileSchema = z
  .object({
    version: z.string().min(1),
    description: z.string().optional(),
    particles: z.array(
      z
        .object({
          id: z.string().min(1),
          particle: z.string().min(1),
          operator: z.string().min(1),
          englishTone: z.string().min(1),
          why: z.string().min(1),
          register: z.string().min(1),
          pairs: z.array(
            z
              .object({
                without: z.string().min(1),
                with: z.string().min(1),
                withoutTone: z.string().min(1),
                withTone: z.string().min(1),
                situation: z.string().min(1),
                distractors: z.array(z.string().min(1)).min(2),
                note: z.string().min(1).optional(),
              })
              .strict(),
          ).min(3),
        })
        .strict(),
    ).min(1),
  })
  .strict();

export const connectorFileSchema = z
  .object({
    version: z.string().min(1),
    description: z.string().optional(),
    groups: z.array(
      z
        .object({
          id: z.string().min(1),
          label: z.string().min(1),
          effect: z.string().min(1),
          why: z.string().min(1),
          orderTag: skillTagSchema,
          connectors: z.array(
            z
              .object({
                connector: z.string().min(1),
                gloss: z.string().min(1),
                example: z.string().min(1),
                exampleEnglish: z.string().min(1),
                note: z.string().min(1).optional(),
              })
              .strict(),
          ).min(1),
        })
        .strict(),
    ).min(1),
  })
  .strict();

export const nominalisationFileSchema = z
  .object({
    version: z.string().min(1),
    description: z.string().optional(),
    why: z.string().optional(),
    pairs: z.array(
      z
        .object({
          id: z.string().min(1),
          nominal: z.string().min(1),
          verbal: z.string().min(1),
          hint: z.string().min(1),
          cefr: cefrSchema,
        })
        .strict(),
    ).min(1),
  })
  .strict();

export type VerbFile = z.infer<typeof verbFileSchema>;
export type WechselFile = z.infer<typeof wechselFileSchema>;
export type ParticleFile = z.infer<typeof particleFileSchema>;
export type ConnectorFile = z.infer<typeof connectorFileSchema>;
export type NominalisationFile = z.infer<typeof nominalisationFileSchema>;

// ---------------------------------------------------------------------------
// Production (SPEC §3.7)
// ---------------------------------------------------------------------------

export const transformFileSchema = z
  .object({
    version: z.string().min(1),
    description: z.string().optional(),
    operations: z
      .array(
        z
          .object({
            id: z.string().min(1),
            label: z.string().min(1),
            instruction: z.string().min(1),
            why: z.string().min(1),
            tag: skillTagSchema,
          })
          .strict(),
      )
      .min(1),
    items: z
      .array(
        z
          .object({
            id: z.string().min(1),
            operation: z.string().min(1),
            from: z.string().min(1),
            to: z.string().min(1),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export const chunkFileSchema = z
  .object({
    version: z.string().min(1),
    description: z.string().optional(),
    groups: z
      .array(z.object({ id: z.string().min(1), label: z.string().min(1), why: z.string().min(1) }).strict())
      .min(1),
    chunks: z
      .array(
        z
          .object({
            id: z.string().min(1),
            group: z.string().min(1),
            phrase: z.string().min(1),
            gloss: z.string().min(1),
            example: z.string().min(1),
            note: z.string().min(1).optional(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export const promptFileSchema = z
  .object({
    version: z.string().min(1),
    description: z.string().optional(),
    prompts: z
      .array(
        z
          .object({
            id: z.string().min(1),
            cefr: cefrSchema,
            title: z.string().min(1),
            prompt: z.string().min(1),
            minWords: z.number().int().positive(),
            maxWords: z.number().int().positive(),
            targetTags: z.array(skillTagSchema).min(1),
            model: z.string().min(1),
            /** What the model answer is demonstrating, shown alongside it. */
            structures: z.array(z.string().min(1)).min(1),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export const speakingFileSchema = z
  .object({
    version: z.string().min(1),
    description: z.string().optional(),
    rubric: z
      .array(
        z
          .object({
            id: z.string().min(1),
            label: z.string().min(1),
            descriptor: z.string().min(1),
            band5: z.string().min(1),
            band1: z.string().min(1),
          })
          .strict(),
      )
      .min(1),
    prompts: z
      .array(z.object({ id: z.string().min(1), cefr: cefrSchema, prompt: z.string().min(1) }).strict())
      .min(1),
  })
  .strict();

export type TransformFile = z.infer<typeof transformFileSchema>;
export type ChunkFile = z.infer<typeof chunkFileSchema>;
export type PromptFile = z.infer<typeof promptFileSchema>;
export type SpeakingFile = z.infer<typeof speakingFileSchema>;

// ---------------------------------------------------------------------------
// mockExams.json (SPEC §3.9)
// ---------------------------------------------------------------------------

const examQuestionSchema = z
  .object({
    prompt: z.string().min(1),
    options: z.array(z.string().min(1)).min(2),
    /** Index into `options`. */
    answer: z.number().int().nonnegative(),
    /** Shown after the answer — never just "wrong". */
    why: z.string().min(1),
  })
  .strict();

const readingPassageSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    text: z.string().min(1),
    questions: z.array(examQuestionSchema).min(1),
  })
  .strict();

const listeningPassageSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    /** Spoken by TTS; shown only after answering. */
    transcript: z.string().min(1),
    questions: z.array(examQuestionSchema).min(1),
  })
  .strict();

const writingTaskSchema = z
  .object({
    id: z.string().min(1),
    task: z.string().min(1),
    minWords: z.number().int().positive(),
    model: z.string().min(1),
    structures: z.array(z.string().min(1)).min(3),
  })
  .strict();

const speakingTaskSchema = z
  .object({ id: z.string().min(1), task: z.string().min(1), minutes: z.number().positive() })
  .strict();

export const mockExamFileSchema = z
  .object({
    version: z.string().min(1),
    description: z.string().optional(),
    sets: z
      .array(
        z
          .object({
            id: z.string().min(1),
            level: z.enum(['B1', 'B2']),
            title: z.string().min(1),
            minutes: z
              .object({
                lesen: z.number().int().positive(),
                hoeren: z.number().int().positive(),
                schreiben: z.number().int().positive(),
                sprechen: z.number().int().positive(),
              })
              .strict(),
            lesen: z.array(readingPassageSchema).min(1),
            hoeren: z.array(listeningPassageSchema).min(1),
            schreiben: z.array(writingTaskSchema).min(1),
            sprechen: z.array(speakingTaskSchema).min(1),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export type MockExamFile = z.infer<typeof mockExamFileSchema>;

export type LexiconFile = z.infer<typeof lexiconFileSchema>;
export type AuthoredReaderText = z.infer<typeof readerTextSchema>;

export type AuthoredClozeTarget = z.infer<typeof authoredClozeTargetSchema>;
export type AuthoredSentence = z.infer<typeof authoredSentenceSchema>;
export type SentenceFile = z.infer<typeof sentenceFileSchema>;
