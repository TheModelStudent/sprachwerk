/**
 * Compiles the Grammar Lab content (SPEC §3.4).
 *
 * The check that earns its keep here is the ABLAUT CROSS-CHECK: for every strong
 * verb, does its actual vowel sequence match the class it is filed under? The
 * class is the entire teaching claim — "knowing bleiben→blieb→geblieben lets you
 * produce treiben→trieb→getrieben" — so a verb in the wrong class does not just
 * teach one wrong form, it undermines the pattern the learner is being asked to
 * trust. Same reasoning as the cognate bracket markers and the minimal-pair
 * classifier check.
 */
import type {
  AblautClass,
  DativeVerb,
  Konjunktiv2Form,
  ModalParticle,
  NominalPair,
  ConnectorGroup,
  StrongVerb,
  ValencyPair,
  WechselConfig,
} from '../types';
import {
  connectorFileSchema,
  nominalisationFileSchema,
  particleFileSchema,
  verbFileSchema,
  wechselFileSchema,
} from './schema';
import type { ContentIssue, IssueSeverity } from './compile';

// ---------------------------------------------------------------------------
// Ablaut cross-check
// ---------------------------------------------------------------------------

const PREFIXES = [
  'ge', 'be', 'er', 'ver', 'ent', 'emp', 'zer', 'miss',
  'an', 'auf', 'aus', 'ein', 'vor', 'zu', 'ab', 'mit', 'nach',
  'über', 'unter', 'um', 'durch', 'hinter', 'wider', 'wieder', 'voll',
];

/**
 * Pulls the stressed stem vowel out of a verb form.
 *
 * Stripping SUFFIXES was the obvious approach and it is wrong: a strong
 * preterite is not an infinitive, so "schien" is not "schi" + "en" and "riet" is
 * not "ri" + "et". Doing that reported `scheinen` and `raten` as mis-filed when
 * the content was correct.
 *
 * Peeling PREFIXES and then taking the FIRST vowel cluster works instead,
 * because German prefixes are unstressed and the stem vowel is the first one
 * after them.
 */
export function stemVowel(form: string): string | null {
  // Separable prefixes are written apart in the preterite: "lud ein" → "lud".
  let core = (form.trim().split(/\s+/)[0] ?? '').toLowerCase();

  let peeled = true;
  while (peeled) {
    peeled = false;
    for (const prefix of PREFIXES) {
      if (!core.startsWith(prefix)) continue;
      const rest = core.slice(prefix.length);
      // Never peel away the whole word or leave something with no vowel.
      if (rest.length < 3 || !/[aeiouäöüy]/.test(rest)) continue;
      core = rest;
      peeled = true;
      break;
    }
  }

  return /[aeiouäöüy]+/.exec(core)?.[0] ?? null;
}

/** Every vowel cluster in a form, prefix or not. */
export function vowelClusters(form: string): string[] {
  const word = (form.trim().split(/\s+/)[0] ?? '').toLowerCase();
  return [...word.matchAll(/[aeiouäöüy]+/g)].map((match) => match[0]);
}

/**
 * "ei – ie – ie" → [["ei"],["ie"],["ie"]]; "a/ä – i – a" → [["a","ä"],["i"],["a"]].
 *
 * Returns null when a segment is not a vowel string — the `x – ie – x` class
 * describes a pattern with no fixed infinitive vowel, and a checker that tried
 * to read "vowel" as a vowel would report every member as broken.
 */
export function parsePattern(pattern: string): string[][] | null {
  const parts = pattern
    .split(/[–\-—]/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length !== 3) return null;

  const parsed = parts.map((part) => part.split('/').map((option) => option.trim()));
  const allVowels = parsed.every((options) =>
    options.every((option) => /^[aeiouäöüy]+$/.test(option)),
  );
  return allVowels ? parsed : null;
}

export interface AblautCheck {
  checked: number;
  agreed: number;
  mismatches: { verb: string; classId: string; expected: string; found: string; part: string }[];
}

// ---------------------------------------------------------------------------

export interface AuxiliaryRule {
  statement: string;
  why: string;
  seinTriggers: { kind: string; label: string; examples: string[]; note?: string }[];
}

export interface VerbCompileResult {
  classes: AblautClass[];
  dativeVerbs: DativeVerb[];
  valency: ValencyPair[];
  konjunktiv2: Konjunktiv2Form[];
  auxiliaryRule: AuxiliaryRule;
  issues: ContentIssue[];
  ablautCheck: AblautCheck;
  totalVerbs: number;
}

const EMPTY_AUX: AuxiliaryRule = { statement: '', why: '', seinTriggers: [] };

export function compileVerbFile(raw: unknown): VerbCompileResult {
  const empty = {
    classes: [],
    dativeVerbs: [],
    valency: [],
    konjunktiv2: [],
    auxiliaryRule: EMPTY_AUX,
    ablautCheck: { checked: 0, agreed: 0, mismatches: [] },
    totalVerbs: 0,
  };

  const parsed = verbFileSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ...empty,
      issues: parsed.error.issues.map((issue) => ({
        severity: 'error' as const,
        path: issue.path.join('.') || '(root)',
        message: issue.message,
      })),
    };
  }

  const file = parsed.data;
  const issues: ContentIssue[] = [];
  const push = (severity: IssueSeverity, path: string, message: string, id?: string): void => {
    issues.push({ severity, path, message, ...(id ? { sentenceId: id } : {}) });
  };

  const seenInfinitive = new Set<string>();
  const classes: AblautClass[] = [];
  const check: AblautCheck = { checked: 0, agreed: 0, mismatches: [] };

  file.ablautClasses.forEach((cls, classIndex) => {
    const expected = parsePattern(cls.pattern);
    const isIrregular = cls.id === 'irregular';
    const verbs: StrongVerb[] = [];

    cls.verbs.forEach((verb, verbIndex) => {
      const path = `ablautClasses[${classIndex}].verbs[${verbIndex}]`;
      if (seenInfinitive.has(verb.infinitive)) {
        push('error', `${path}.infinitive`, `"${verb.infinitive}" appears twice`, verb.infinitive);
        return;
      }
      seenInfinitive.add(verb.infinitive);

      // sein and tun are the two infinitives that do not end in -en.
      if (!/n$/.test(verb.infinitive)) {
        push('warning', `${path}.infinitive`, `"${verb.infinitive}" does not look like an infinitive`, verb.infinitive);
      }

      // The cross-check. Irregular verbs, and classes with no fixed vowel, are
      // exempt by definition.
      if (!isIrregular && expected) {
        const forms: [string, string][] = [
          ['infinitive', verb.infinitive],
          ['preterite', verb.preterite],
          ['participle', verb.participle],
        ];
        let agreed = true;
        forms.forEach(([part, form], i) => {
          const found = stemVowel(form);
          const want = expected[i];
          if (!found || !want) return;
          check.checked++;
          // Prefix-stripping is the primary reading, but it cannot tell the
          // prefix be- in "bekommen" from the stem be- in "beißen". So a form
          // also passes if the expected vowel appears anywhere in it: that is
          // weaker, and still rejects lügen under ie–o–o and fing under a–ie–a,
          // which are the errors worth catching.
          const clusters = vowelClusters(form);
          if (want.includes(found) || want.some((option) => clusters.includes(option))) {
            check.agreed++;
          } else {
            agreed = false;
            check.mismatches.push({
              verb: verb.infinitive,
              classId: cls.id,
              expected: want.join('/'),
              found,
              part,
            });
          }
        });
        if (!agreed) {
          push(
            'warning',
            `${path}`,
            `"${verb.infinitive}" does not match the ${cls.pattern} pattern its class claims`,
            verb.infinitive,
          );
        }
      }

      verbs.push({ ...verb, classId: cls.id });
    });

    classes.push({ ...cls, verbs });
  });

  // Dative verbs and valency pairs
  const dativeVerbs: DativeVerb[] = [];
  const seenDative = new Set<string>();
  file.dativeVerbs.forEach((verb, index) => {
    if (seenDative.has(verb.verb)) {
      push('error', `dativeVerbs[${index}].verb`, `duplicate "${verb.verb}"`, verb.verb);
      return;
    }
    seenDative.add(verb.verb);
    // A separable verb is split in its own example ("Hör mir bitte zu"), so the
    // check has to look for the STEM rather than the whole infinitive.
    const stem = verb.verb.replace(/^sich /, '');
    const bare = PREFIXES.reduce(
      (rest, prefix) =>
        rest.startsWith(prefix) && rest.length - prefix.length >= 4 ? rest.slice(prefix.length) : rest,
      stem,
    );
    // Compare CONSONANT skeletons, not letters: the example shows the verb
    // conjugated, and a strong verb changes its stem vowel when it is
    // (gefallen → gefällt, gelingen → gelungen). The consonants survive.
    //
    // Both the full verb and the prefix-stripped stem count, because a
    // separable verb is split in its own example ("Hör mir bitte zu") while an
    // inseparable one keeps its prefix ("Das Buch gehört ihr"). This is a
    // sanity check against an example pasted next to the wrong verb, not a
    // proof, so two shared consonants is enough.
    const skeleton = (word: string): string =>
      word.toLowerCase().replace(/[aeiouäöüy\s]/g, '');
    const haystack = skeleton(verb.example);
    const needles = [skeleton(stem).slice(0, 2), skeleton(bare).slice(0, 2)];
    if (!needles.some((needle) => needle.length > 0 && haystack.includes(needle))) {
      push(
        'warning',
        `dativeVerbs[${index}].example`,
        `the example for "${verb.verb}" does not appear to contain it`,
        verb.verb,
      );
    }
    dativeVerbs.push(verb);
  });

  const valency: ValencyPair[] = [];
  const seenValency = new Set<string>();
  file.valency.forEach((pair, index) => {
    const id = `${pair.verb}+${pair.prep}`;
    if (seenValency.has(id)) {
      push('error', `valency[${index}]`, `duplicate "${id}"`, id);
      return;
    }
    seenValency.add(id);
    // The whole point of this deck is verb+preposition as one unit, so the
    // example must actually show the preposition.
    if (!pair.example.includes(pair.prep) && !pair.example.includes(contract(pair.prep))) {
      push(
        'warning',
        `valency[${index}].example`,
        `"${id}" — the example does not contain the preposition "${pair.prep}"`,
        id,
      );
    }
    valency.push({ ...pair, id });
  });

  const konjunktiv2: Konjunktiv2Form[] = file.konjunktiv2.map((form) => ({ ...form }));

  return {
    classes,
    dativeVerbs,
    valency,
    konjunktiv2,
    auxiliaryRule: file.auxiliaryRule,
    issues,
    ablautCheck: check,
    totalVerbs: seenInfinitive.size,
  };
}

/** im/am/zum/zur/ins/ans — a preposition may be contracted in an example. */
function contract(prep: string): string {
  const map: Record<string, string> = {
    in: 'im', an: 'am', zu: 'zum', bei: 'beim', von: 'vom', auf: 'aufs', über: 'übers',
  };
  return map[prep] ?? prep;
}

// ---------------------------------------------------------------------------

export interface WechselCompileResult {
  config: WechselConfig | null;
  issues: ContentIssue[];
}

export function compileWechselFile(raw: unknown): WechselCompileResult {
  const parsed = wechselFileSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      config: null,
      issues: parsed.error.issues.map((issue) => ({
        severity: 'error' as const,
        path: issue.path.join('.') || '(root)',
        message: issue.message,
      })),
    };
  }

  const file = parsed.data;
  const issues: ContentIssue[] = [];
  const push = (severity: IssueSeverity, path: string, message: string, id?: string): void => {
    issues.push({ severity, path, message, ...(id ? { sentenceId: id } : {}) });
  };

  const prepIds = new Set(file.prepositions.map((prep) => prep.id));
  const pairIds = new Set(file.verbPairs.map((pair) => pair.id));

  file.objects.forEach((object, index) => {
    if (!pairIds.has(object.verbPair)) {
      push('error', `objects[${index}].verbPair`, `unknown verb pair "${object.verbPair}"`, object.id);
    }
  });

  file.containers.forEach((container, index) => {
    for (const prep of container.prepositions) {
      if (!prepIds.has(prep)) {
        push('error', `containers[${index}].prepositions`, `unknown preposition "${prep}"`, container.id);
      }
    }
  });

  // Every one of the nine two-way prepositions has to be reachable from at least
  // one container, or the sandbox silently cannot teach it.
  const reachable = new Set(file.containers.flatMap((container) => container.prepositions));
  for (const prep of file.prepositions) {
    if (!reachable.has(prep.id)) {
      push(
        'warning',
        `prepositions`,
        `"${prep.prep}" is on no container, so the sandbox can never produce it`,
        prep.id,
      );
    }
  }

  return { config: file, issues };
}

// ---------------------------------------------------------------------------

export interface ParticleCompileResult {
  particles: ModalParticle[];
  issues: ContentIssue[];
  totalPairs: number;
}

export function compileParticleFile(raw: unknown): ParticleCompileResult {
  const parsed = particleFileSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      particles: [],
      totalPairs: 0,
      issues: parsed.error.issues.map((issue) => ({
        severity: 'error' as const,
        path: issue.path.join('.') || '(root)',
        message: issue.message,
      })),
    };
  }

  const issues: ContentIssue[] = [];
  let totalPairs = 0;

  parsed.data.particles.forEach((particle, index) => {
    particle.pairs.forEach((pair, pairIndex) => {
      totalPairs++;
      const path = `particles[${index}].pairs[${pairIndex}]`;
      // A minimal pair that does not contain the particle is not a minimal pair.
      if (!pair.with.toLowerCase().includes(particle.particle.toLowerCase())) {
        issues.push({
          severity: 'error',
          path: `${path}.with`,
          message: `"${pair.with}" does not contain the particle "${particle.particle}"`,
          sentenceId: particle.id,
        });
      }
      if (pair.without.toLowerCase().includes(` ${particle.particle.toLowerCase()} `)) {
        issues.push({
          severity: 'error',
          path: `${path}.without`,
          message: `the "without" sentence still contains "${particle.particle}"`,
          sentenceId: particle.id,
        });
      }
      if (pair.with === pair.without) {
        issues.push({
          severity: 'error',
          path,
          message: 'the two halves of the pair are identical',
          sentenceId: particle.id,
        });
      }
    });
  });

  return { particles: parsed.data.particles, issues, totalPairs };
}

// ---------------------------------------------------------------------------

export interface ConnectorCompileResult {
  groups: ConnectorGroup[];
  issues: ContentIssue[];
  total: number;
}

export function compileConnectorFile(raw: unknown): ConnectorCompileResult {
  const parsed = connectorFileSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      groups: [],
      total: 0,
      issues: parsed.error.issues.map((issue) => ({
        severity: 'error' as const,
        path: issue.path.join('.') || '(root)',
        message: issue.message,
      })),
    };
  }

  const issues: ContentIssue[] = [];
  const seen = new Set<string>();
  let total = 0;

  parsed.data.groups.forEach((group, groupIndex) => {
    group.connectors.forEach((connector, index) => {
      total++;
      const path = `groups[${groupIndex}].connectors[${index}]`;
      if (seen.has(connector.connector)) {
        issues.push({
          severity: 'error',
          path: `${path}.connector`,
          message: `"${connector.connector}" is listed in more than one group — the group IS the teaching claim`,
          sentenceId: connector.connector,
        });
      }
      seen.add(connector.connector);

      // A two-part connector's example must show both halves.
      const halves = connector.connector.split('…').map((half) => half.trim()).filter(Boolean);
      for (const half of halves) {
        if (!connector.example.toLowerCase().includes(half.toLowerCase())) {
          issues.push({
            severity: 'warning',
            path: `${path}.example`,
            message: `the example does not contain "${half}"`,
            sentenceId: connector.connector,
          });
        }
      }
    });
  });

  return { groups: parsed.data.groups, issues, total };
}

// ---------------------------------------------------------------------------

export interface NominalisationCompileResult {
  pairs: NominalPair[];
  issues: ContentIssue[];
}

export function compileNominalisationFile(raw: unknown): NominalisationCompileResult {
  const parsed = nominalisationFileSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      pairs: [],
      issues: parsed.error.issues.map((issue) => ({
        severity: 'error' as const,
        path: issue.path.join('.') || '(root)',
        message: issue.message,
      })),
    };
  }

  const issues: ContentIssue[] = [];
  const seen = new Set<string>();

  parsed.data.pairs.forEach((pair, index) => {
    if (seen.has(pair.id)) {
      issues.push({
        severity: 'error',
        path: `pairs[${index}].id`,
        message: `duplicate id "${pair.id}"`,
        sentenceId: pair.id,
      });
    }
    seen.add(pair.id);

    if (pair.nominal === pair.verbal) {
      issues.push({
        severity: 'error',
        path: `pairs[${index}]`,
        message: 'the two styles are identical',
        sentenceId: pair.id,
      });
    }
    // The verbal style must actually contain a subordinating conjunction or a
    // finite clause — otherwise it has not been verbalised at all.
    if (!/\b(nachdem|bevor|während|weil|obwohl|wenn|als|damit|seitdem|dadurch|um)\b/i.test(pair.verbal)) {
      issues.push({
        severity: 'warning',
        path: `pairs[${index}].verbal`,
        message: `"${pair.id}" has no subordinating conjunction, so it may not be a true verbalisation`,
        sentenceId: pair.id,
      });
    }
  });

  return { pairs: parsed.data.pairs, issues };
}
