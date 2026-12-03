/**
 * Form → morphological features, for determiners and personal pronouns.
 *
 * This exists so the grader can tell a GENDER error from a CASE error, which is
 * the single most useful distinction in the whole error log: "wrong gender" and
 * "wrong case" need completely different remediation.
 *
 * German forms are massively syncretic (`der` is four different things), so
 * every form maps to a SET of features and the classifier reasons over the sets.
 */
import type { Case, Gender } from '../types';

export type FeatureGender = Gender | 'pl';

export interface FormFeature {
  family: 'det' | 'pron';
  /** 'der' | 'dies' | 'ein' | 'kein' | 'mein' … or a pronoun person key. */
  paradigm: string;
  gender: FeatureGender;
  case: Case;
}

const FEATURES = new Map<string, FormFeature[]>();

function add(form: string, ...features: FormFeature[]): void {
  const key = form.toLowerCase();
  const existing = FEATURES.get(key);
  if (existing) existing.push(...features);
  else FEATURES.set(key, [...features]);
}

function det(paradigm: string, gender: FeatureGender, kasus: Case): FormFeature {
  return { family: 'det', paradigm, gender, case: kasus };
}

function pron(paradigm: string, gender: FeatureGender, kasus: Case): FormFeature {
  return { family: 'pron', paradigm, gender, case: kasus };
}

// --- definite article and der-words -----------------------------------------
// dieser/jener/jeder/welcher/mancher/solcher inflect exactly like `der`.

const DER_WORDS: { stem: string; paradigm: string; plural: boolean }[] = [
  { stem: '', paradigm: 'der', plural: true }, // handled specially below
  { stem: 'dies', paradigm: 'dies', plural: true },
  { stem: 'jen', paradigm: 'jen', plural: true },
  { stem: 'jed', paradigm: 'jed', plural: false },
  { stem: 'welch', paradigm: 'welch', plural: true },
  { stem: 'manch', paradigm: 'manch', plural: true },
  { stem: 'solch', paradigm: 'solch', plural: true },
];

// The definite article is irregular relative to the der-word endings.
add('der', det('der', 'm', 'nom'), det('der', 'f', 'dat'), det('der', 'f', 'gen'), det('der', 'pl', 'gen'));
add('die', det('der', 'f', 'nom'), det('der', 'f', 'acc'), det('der', 'pl', 'nom'), det('der', 'pl', 'acc'));
add('das', det('der', 'n', 'nom'), det('der', 'n', 'acc'));
add('den', det('der', 'm', 'acc'), det('der', 'pl', 'dat'));
add('dem', det('der', 'm', 'dat'), det('der', 'n', 'dat'));
add('des', det('der', 'm', 'gen'), det('der', 'n', 'gen'));

for (const { stem, paradigm, plural } of DER_WORDS) {
  if (stem === '') continue;
  add(`${stem}er`, det(paradigm, 'm', 'nom'), det(paradigm, 'f', 'dat'), det(paradigm, 'f', 'gen'));
  add(`${stem}e`, det(paradigm, 'f', 'nom'), det(paradigm, 'f', 'acc'));
  add(`${stem}es`, det(paradigm, 'n', 'nom'), det(paradigm, 'n', 'acc'), det(paradigm, 'm', 'gen'), det(paradigm, 'n', 'gen'));
  add(`${stem}en`, det(paradigm, 'm', 'acc'));
  add(`${stem}em`, det(paradigm, 'm', 'dat'), det(paradigm, 'n', 'dat'));
  if (plural) {
    add(`${stem}e`, det(paradigm, 'pl', 'nom'), det(paradigm, 'pl', 'acc'));
    add(`${stem}en`, det(paradigm, 'pl', 'dat'));
    add(`${stem}er`, det(paradigm, 'pl', 'gen'));
  }
}

// --- ein-words ---------------------------------------------------------------
// The three slots where the bare stem fails to signal gender (nom-m, nom-n,
// acc-n) are exactly where the adjective has to step in. SPEC §3.4b.

const EIN_WORDS: { stem: string; paradigm: string; plural: boolean }[] = [
  { stem: 'ein', paradigm: 'ein', plural: false },
  { stem: 'kein', paradigm: 'kein', plural: true },
  { stem: 'mein', paradigm: 'mein', plural: true },
  { stem: 'dein', paradigm: 'dein', plural: true },
  { stem: 'sein', paradigm: 'sein', plural: true },
  { stem: 'ihr', paradigm: 'ihr-poss', plural: true },
  { stem: 'unser', paradigm: 'unser', plural: true },
  { stem: 'euer', paradigm: 'euer', plural: true },
];

for (const { stem, paradigm, plural } of EIN_WORDS) {
  add(stem, det(paradigm, 'm', 'nom'), det(paradigm, 'n', 'nom'), det(paradigm, 'n', 'acc'));
  add(`${stem}e`, det(paradigm, 'f', 'nom'), det(paradigm, 'f', 'acc'));
  add(`${stem}en`, det(paradigm, 'm', 'acc'));
  add(`${stem}em`, det(paradigm, 'm', 'dat'), det(paradigm, 'n', 'dat'));
  add(`${stem}er`, det(paradigm, 'f', 'dat'), det(paradigm, 'f', 'gen'));
  add(`${stem}es`, det(paradigm, 'm', 'gen'), det(paradigm, 'n', 'gen'));
  if (plural) {
    add(`${stem}e`, det(paradigm, 'pl', 'nom'), det(paradigm, 'pl', 'acc'));
    add(`${stem}en`, det(paradigm, 'pl', 'dat'));
    add(`${stem}er`, det(paradigm, 'pl', 'gen'));
  }
}

// `unser`/`euer` drop the -e- before endings in normal usage (unsre/unserm are
// possible but unserem/unseren are the taught forms). The generated forms above
// cover the taught set; the contracted variants are not worth the ambiguity.

// --- personal pronouns -------------------------------------------------------

add('ich', pron('1sg', 'm', 'nom'));
add('mich', pron('1sg', 'm', 'acc'));
add('mir', pron('1sg', 'm', 'dat'));

add('du', pron('2sg', 'm', 'nom'));
add('dich', pron('2sg', 'm', 'acc'));
add('dir', pron('2sg', 'm', 'dat'));

add('er', pron('3sg', 'm', 'nom'));
add('ihn', pron('3sg', 'm', 'acc'));
add('ihm', pron('3sg', 'm', 'dat'), pron('3sg', 'n', 'dat'));
add('es', pron('3sg', 'n', 'nom'), pron('3sg', 'n', 'acc'));

add('wir', pron('1pl', 'pl', 'nom'));
add('uns', pron('1pl', 'pl', 'acc'), pron('1pl', 'pl', 'dat'));

add('euch', pron('2pl', 'pl', 'acc'), pron('2pl', 'pl', 'dat'));

// `sie` and `ihr` are genuinely ambiguous across person and number.
add('sie', pron('3sg', 'f', 'nom'), pron('3sg', 'f', 'acc'), pron('3pl', 'pl', 'nom'), pron('3pl', 'pl', 'acc'));
add('ihr', pron('3sg', 'f', 'dat'), pron('2pl', 'pl', 'nom'));
add('ihnen', pron('3pl', 'pl', 'dat'));

export function lookupForm(form: string): FormFeature[] | undefined {
  const key = form.toLowerCase().trim();
  if (!key) return undefined;
  return FEATURES.get(key);
}

export function isKnownForm(form: string): boolean {
  return lookupForm(form) !== undefined;
}

export type FormMismatch =
  | {
      kind: 'gender';
      sharedCase: Case;
      expectedGenders: FeatureGender[];
      actualGenders: FeatureGender[];
    }
  | {
      kind: 'case';
      sharedGender: FeatureGender;
      expectedCases: Case[];
      actualCases: Case[];
    }
  | { kind: 'different-word' };

/**
 * Given two determiner/pronoun forms, decide whether the learner picked the
 * wrong CASE or the wrong GENDER.
 *
 * Order of the two tests matters, and getting it backwards produces bad
 * diagnoses. `den` vs `dem` has a reading where the genders differ (`den` can be
 * plural dative, `dem` is masculine/neuter dative) — but in a real sentence the
 * noun's gender is already fixed, so a pair that CAN share a gender is nearly
 * always a case error. `den Tisch` → `dem Tisch` is the single most common
 * Wechselpräposition mistake there is, and calling it a gender error would send
 * the learner to drill the wrong thing.
 *
 * So: same-gender-different-case wins; only when no shared gender exists at all
 * is it a gender error (`einen` vs `eine`, `ihn` vs `sie`).
 *
 * Returns undefined when either form is not a determiner or pronoun, so the
 * caller can fall through to the generic classifiers.
 */
export function classifyFormMismatch(
  expected: string,
  actual: string,
): FormMismatch | undefined {
  const e = lookupForm(expected);
  const a = lookupForm(actual);
  if (!e || !a || e.length === 0 || a.length === 0) return undefined;

  // `meinem` vs `einem` is a possessive-choice error, not a declension error,
  // and a determiner vs a pronoun shares nothing at all.
  const sharedParadigms = new Set<string>();
  for (const ef of e) {
    for (const af of a) {
      if (ef.paradigm === af.paradigm) sharedParadigms.add(ef.paradigm);
    }
  }
  if (sharedParadigms.size === 0) return { kind: 'different-word' };

  const eIn = e.filter((f) => sharedParadigms.has(f.paradigm));
  const aIn = a.filter((f) => sharedParadigms.has(f.paradigm));

  for (const ef of eIn) {
    for (const af of aIn) {
      if (ef.gender === af.gender && ef.case !== af.case) {
        return {
          kind: 'case',
          sharedGender: ef.gender,
          expectedCases: unique(eIn.filter((f) => f.gender === ef.gender).map((f) => f.case)),
          actualCases: unique(aIn.filter((f) => f.gender === ef.gender).map((f) => f.case)),
        };
      }
    }
  }

  for (const ef of eIn) {
    for (const af of aIn) {
      if (ef.case === af.case && ef.gender !== af.gender) {
        return {
          kind: 'gender',
          sharedCase: ef.case,
          expectedGenders: unique(eIn.filter((f) => f.case === ef.case).map((f) => f.gender)),
          actualGenders: unique(aIn.filter((f) => f.case === ef.case).map((f) => f.gender)),
        };
      }
    }
  }

  return { kind: 'different-word' };
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

const CASE_NAMES: Record<Case, string> = {
  nom: 'nominative',
  acc: 'accusative',
  dat: 'dative',
  gen: 'genitive',
};

const GENDER_NAMES: Record<FeatureGender, string> = {
  m: 'masculine',
  f: 'feminine',
  n: 'neuter',
  pl: 'plural',
};

export function caseName(kasus: Case): string {
  return CASE_NAMES[kasus];
}

export function genderName(gender: FeatureGender): string {
  return GENDER_NAMES[gender];
}

/** "masculine/neuter dative", or undefined if the form is unknown. */
export function describeForm(form: string): string | undefined {
  const features = lookupForm(form);
  if (!features || features.length === 0) return undefined;
  const cases = unique(features.map((f) => f.case));
  const genders = unique(features.map((f) => f.gender));
  const g = genders.map(genderName).join('/');
  const c = cases.map(caseName).join('/');
  return `${g} ${c}`;
}

/** The unique gender of a form, or undefined when syncretic. Drives GenderChip. */
export function unambiguousGender(form: string): Gender | undefined {
  const features = lookupForm(form);
  if (!features || features.length === 0) return undefined;
  const genders = unique(features.map((f) => f.gender));
  const first = genders[0];
  if (genders.length !== 1 || first === undefined || first === 'pl') return undefined;
  return first;
}
