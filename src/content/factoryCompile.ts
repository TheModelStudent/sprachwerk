/**
 * Compiles genderRules.json and morphology.json.
 *
 * The checks worth knowing about, because they are the ones that caught real
 * mistakes while the corpus was being written:
 *
 *  - every compound's parts must CONCATENATE back to the word, so a wrong
 *    Fugen linker cannot slip through;
 *  - every gender rule's own examples must actually match its own pattern
 *    (a "-er" rule listing der Schlüssel is simply wrong);
 *  - a compound's stated gender must agree with what the gender engine derives
 *    from its head — the two halves of the Word Factory cross-check each other;
 *  - a separable prefix verb's example must show the prefix ACTUALLY separated
 *    and sitting at the end of the clause, because that example is the drill.
 */
import type {
  Compound,
  CompoundPart,
  GenderRule,
  PrefixEntry,
  PrefixVerb,
  StemEntry,
} from '../types';
import { bareNoun, predictGender } from '../engine/gender';
import {
  genderRuleFileSchema,
  morphologyFileSchema,
  type GenderRuleFile,
  type MorphologyFile,
} from './schema';
import type { ContentIssue, IssueSeverity } from './compile';

/** The linking elements German actually uses between compound members. */
export const FUGEN = ['s', 'es', 'n', 'en', 'er', 'e', 'ns', 'ens'];

const ARTICLE_OF: Record<string, string> = { der: 'm', die: 'f', das: 'n' };

export interface GenderRuleCompileResult {
  rules: GenderRule[];
  issues: ContentIssue[];
}

export function compileGenderRuleFile(raw: unknown): GenderRuleCompileResult {
  const parsed = genderRuleFileSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      rules: [],
      issues: parsed.error.issues.map((issue) => ({
        severity: 'error' as const,
        path: issue.path.join('.') || '(root)',
        message: issue.message,
      })),
    };
  }
  return compileGenderRules(parsed.data);
}

export function compileGenderRules(file: GenderRuleFile): GenderRuleCompileResult {
  const issues: ContentIssue[] = [];
  const push = (severity: IssueSeverity, path: string, message: string, id?: string): void => {
    issues.push({ severity, path, message, ...(id ? { sentenceId: id } : {}) });
  };

  const rules: GenderRule[] = [];
  const seen = new Set<string>();

  file.rules.forEach((rule, index) => {
    const path = `rules[${index}]`;
    if (seen.has(rule.id)) {
      push('error', `${path}.id`, `duplicate rule id "${rule.id}"`, rule.id);
      return;
    }
    seen.add(rule.id);

    if (rule.kind === 'suffix' && !rule.pattern.startsWith('-')) {
      push('error', `${path}.pattern`, 'a suffix pattern must be written with a leading hyphen', rule.id);
    }
    if (rule.kind === 'prefix' && !rule.pattern.endsWith('-')) {
      push('error', `${path}.pattern`, 'a prefix pattern must be written with a trailing hyphen', rule.id);
    }
    if (rule.kind === 'semantic' && (!rule.members || rule.members.length === 0)) {
      push('error', `${path}.members`, 'a semantic rule needs the list of words it covers', rule.id);
    }
    if (rule.kind !== 'semantic' && rule.members) {
      push('warning', `${path}.members`, 'members are only used by semantic rules', rule.id);
    }

    // Every example must carry the article the rule predicts, and must actually
    // match the rule's own pattern.
    for (const example of rule.examples) {
      const [article, ...rest] = example.split(/\s+/);
      const word = rest.join(' ');
      if (!article || ARTICLE_OF[article.toLowerCase()] === undefined) {
        push('error', `${path}.examples`, `"${example}" should be written with its article`, rule.id);
        continue;
      }
      if (ARTICLE_OF[article.toLowerCase()] !== rule.gender) {
        push(
          'error',
          `${path}.examples`,
          `"${example}" contradicts the rule, which says ${rule.gender}`,
          rule.id,
        );
      }
      if (!patternMatches(rule, word)) {
        push(
          'error',
          `${path}.examples`,
          `"${word}" does not match the rule's own pattern ${rule.pattern}`,
          rule.id,
        );
      }
    }

    for (const exception of rule.exceptions) {
      const [article, ...rest] = exception.word.split(/\s+/);
      const word = rest.join(' ');
      if (!article || ARTICLE_OF[article.toLowerCase()] === undefined) {
        push('error', `${path}.exceptions`, `"${exception.word}" should be written with its article`, rule.id);
        continue;
      }
      if (ARTICLE_OF[article.toLowerCase()] !== exception.gender) {
        push(
          'error',
          `${path}.exceptions`,
          `"${exception.word}" is listed as ${exception.gender} but written with ${article}`,
          rule.id,
        );
      }
      if (exception.gender === rule.gender) {
        push(
          'error',
          `${path}.exceptions`,
          `"${exception.word}" has the same gender as the rule, so it is not an exception`,
          rule.id,
        );
      }
      if (!patternMatches(rule, word)) {
        push(
          'warning',
          `${path}.exceptions`,
          `"${word}" does not match ${rule.pattern}, so the rule would never have claimed it anyway`,
          rule.id,
        );
      }
    }

    rules.push(rule as GenderRule);
  });

  return { rules, issues };
}

function patternMatches(rule: GenderRule | GenderRuleFile['rules'][number], word: string): boolean {
  const lower = bareNoun(word).toLowerCase();
  if (rule.kind === 'suffix') return lower.endsWith(rule.pattern.replace(/^-/, '').toLowerCase());
  if (rule.kind === 'prefix') return lower.startsWith(rule.pattern.replace(/-$/, '').toLowerCase());
  return (rule.members ?? []).some((member) => member.toLowerCase() === lower);
}

// ---------------------------------------------------------------------------
// morphology.json
// ---------------------------------------------------------------------------

export interface MorphologyCompileResult {
  compounds: Compound[];
  prefixes: PrefixEntry[];
  stems: StemEntry[];
  prefixVerbs: PrefixVerb[];
  issues: ContentIssue[];
  /** prefixVerb counts per prefix, for the validator report. */
  verbsByPrefix: Record<string, number>;
  /** How the gender engine scored against the compound corpus. */
  genderCheck: { derivable: number; agreed: number };
}

export function compoundId(word: string): string {
  return `cmp:${word.toLowerCase()}`;
}

export function prefixVerbId(prefix: string, stem: string, stress?: string): string {
  return `pv:${prefix}:${stem}${stress ? `:${stress}` : ''}`;
}

/**
 * Splits the authored `parts` string into typed parts.
 *
 * `+s` is a linker, `-keit` a suffix, `Ge-` a prefix, anything else a stem.
 * The distinction is not cosmetic: a suffix carries the gender in a derivation
 * (Geschwindig·keit is feminine because of -keit), and only a stem is a word
 * the learner can click through to.
 */
export function parseParts(parts: string, gloss: string): CompoundPart[] {
  const tokens = parts.trim().split(/\s+/).filter(Boolean);
  const glosses = gloss.split('|').map((part) => part.trim());
  let glossIndex = 0;

  return tokens.map((token) => {
    if (token.startsWith('+')) return { text: token.slice(1), type: 'linker' as const };

    const type: CompoundPart['type'] = token.startsWith('-')
      ? 'suffix'
      : token.endsWith('-')
        ? 'prefix'
        : 'stem';
    const nextGloss = glosses[glossIndex++];
    return { text: token, type, ...(nextGloss ? { gloss: nextGloss } : {}) };
  });
}

/** The head is the last part that is not a linker — stem or suffix alike. */
export function headIndexOf(parts: readonly CompoundPart[]): number {
  return parts.reduce(
    (last, part, index) => (part.type === 'linker' ? last : index),
    -1,
  );
}

/** The surface letters a part contributes to the compound. */
export function partSurface(text: string): string {
  return text.replace(/^-/, '').replace(/-$/, '');
}

export function compileMorphologyFile(
  raw: unknown,
  genderRules: readonly GenderRule[],
): MorphologyCompileResult {
  const parsed = morphologyFileSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      compounds: [],
      prefixes: [],
      stems: [],
      prefixVerbs: [],
      verbsByPrefix: {},
      genderCheck: { derivable: 0, agreed: 0 },
      issues: parsed.error.issues.map((issue) => ({
        severity: 'error' as const,
        path: issue.path.join('.') || '(root)',
        message: issue.message,
      })),
    };
  }
  return compileMorphology(parsed.data, genderRules);
}

export function compileMorphology(
  file: MorphologyFile,
  genderRules: readonly GenderRule[],
): MorphologyCompileResult {
  const issues: ContentIssue[] = [];
  const push = (severity: IssueSeverity, path: string, message: string, id?: string): void => {
    issues.push({ severity, path, message, ...(id ? { sentenceId: id } : {}) });
  };

  // --- compounds -----------------------------------------------------------
  const compounds: Compound[] = [];
  const seenWords = new Set<string>();

  file.compounds.forEach((authored, index) => {
    const path = `compounds[${index}]`;
    const id = compoundId(authored.word);
    if (seenWords.has(authored.word.toLowerCase())) {
      push('error', `${path}.word`, `duplicate compound "${authored.word}"`, id);
      return;
    }
    seenWords.add(authored.word.toLowerCase());

    const parts = parseParts(authored.parts, authored.gloss);
    const meaningful = parts.filter((part) => part.type !== 'linker');
    const glosses = authored.gloss.split('|').map((part) => part.trim()).filter(Boolean);

    if (meaningful.length < 2) {
      push('error', `${path}.parts`, 'a compound needs at least two non-linker parts', id);
      return;
    }
    if (glosses.length !== meaningful.length) {
      push(
        'error',
        `${path}.gloss`,
        `${glosses.length} gloss(es) for ${meaningful.length} part(s) — they must line up`,
        id,
      );
      return;
    }

    const joined = parts.map((part) => partSurface(part.text)).join('');
    if (joined.toLowerCase() !== authored.word.toLowerCase()) {
      push(
        'error',
        `${path}.parts`,
        `parts spell "${joined}" but the word is "${authored.word}" — check the Fugen linker`,
        id,
      );
      return;
    }

    for (const part of parts) {
      if (part.type === 'linker' && !FUGEN.includes(part.text)) {
        push('error', `${path}.parts`, `"${part.text}" is not a German linking element`, id);
      }
    }

    const headIndex = headIndexOf(parts);
    const head = parts[headIndex];
    if (!head) {
      push('error', `${path}.parts`, 'no head — the last part must be a stem or a suffix', id);
      return;
    }

    compounds.push({
      id,
      word: authored.word,
      gender: authored.gender,
      parts,
      headIndex,
      // Glosses of suffixes already start with a hyphen ("-ness"), so a plain
      // join gives "swift--ness".
      literal: glosses.join('-').replace(/-{2,}/g, '-'),
      meaning: authored.meaning,
      transparency: authored.transparency,
      cefr: authored.cefr,
      ...(authored.note ? { note: authored.note } : {}),
    });
  });

  // --- second pass: the two halves of the Word Factory check each other ----
  //
  // Now that the corpus exists, run the gender ENGINE over every compound and
  // compare it with the gender the content claims. This is the strongest check
  // in the file: it measures the rule engine against 340-odd real nouns, and a
  // disagreement means either the rule set or the entry is wrong.
  //
  // The head resolver deliberately only fires for true compounds. In a
  // derivation the head is a suffix, and the suffix is already the end of the
  // whole word, so the ordinary rules handle it — and handle it better, since
  // Ge-…-e collectives need the Ge- rule to beat the -e rule.
  const headOf = new Map<string, string>();
  for (const compound of compounds) {
    const head = compound.parts[compound.headIndex];
    if (head?.type === 'stem') headOf.set(compound.word.toLowerCase(), partSurface(head.text));
  }
  const compoundHead = (noun: string): string | undefined => headOf.get(noun.toLowerCase());

  let derivable = 0;
  let agreed = 0;
  for (const compound of compounds) {
    const derived = predictGender(compound.word, genderRules, { compoundHead });
    if (!derived.gender) continue;
    derivable++;
    if (derived.gender === compound.gender) {
      agreed++;
      continue;
    }
    push(
      'warning',
      `compounds.${compound.word}`,
      `the gender engine derives ${derived.gender} (${derived.rule?.pattern ?? derived.via}) but the entry says ${compound.gender}`,
      compound.id,
    );
  }

  // --- prefixes and stems --------------------------------------------------
  const prefixes = file.prefixes as PrefixEntry[];
  const stems = file.stems as StemEntry[];
  const prefixIds = new Set(prefixes.map((entry) => entry.id));
  const stemIds = new Set(stems.map((entry) => entry.id));

  if (new Set(prefixes.map((p) => p.id)).size !== prefixes.length) {
    push('error', 'prefixes', 'duplicate prefix id');
  }
  if (new Set(stems.map((s) => s.id)).size !== stems.length) {
    push('error', 'stems', 'duplicate stem id');
  }

  // --- prefix verbs --------------------------------------------------------
  const prefixVerbs: PrefixVerb[] = [];
  const verbsByPrefix: Record<string, number> = {};
  const seenVerbKeys = new Set<string>();

  file.prefixVerbs.forEach((authored, index) => {
    const path = `prefixVerbs[${index}]`;
    const id = prefixVerbId(authored.prefix, authored.stem, authored.stress);
    if (seenVerbKeys.has(id)) {
      push('error', `${path}`, `duplicate ${authored.prefix}- + ${authored.stem}`, id);
      return;
    }
    seenVerbKeys.add(id);

    if (!prefixIds.has(authored.prefix)) {
      push('error', `${path}.prefix`, `unknown prefix "${authored.prefix}"`, id);
      return;
    }
    if (!stemIds.has(authored.stem)) {
      push('error', `${path}.stem`, `unknown stem "${authored.stem}"`, id);
      return;
    }

    // The verb really has to be the prefix glued to the stem.
    const bare = authored.verb.replace(/^sich\s+/, '');
    const expected = `${authored.prefix}${authored.stem}`;
    if (bare.toLowerCase() !== expected.toLowerCase()) {
      push('error', `${path}.verb`, `"${bare}" is not ${authored.prefix} + ${authored.stem}`, id);
    }

    // A separable verb's example is the drill for "put the prefix at the end",
    // so the example must actually show it there.
    if (authored.separable) {
      const words = authored.example.replace(/[.!?…]+$/, '').trim().split(/\s+/);
      const last = words[words.length - 1]?.toLowerCase();
      if (last !== authored.prefix.toLowerCase()) {
        push(
          'error',
          `${path}.example`,
          `separable verb: the example must end with the separated prefix "${authored.prefix}", but it ends with "${last}"`,
          id,
        );
      }
    } else if (authored.example.toLowerCase().includes(` ${authored.prefix.toLowerCase()}.`)) {
      push('warning', `${path}.example`, 'inseparable verb, but the example looks separated', id);
    }

    if (authored.separable && authored.stress === 'stem') {
      push('error', `${path}.stress`, 'a separable prefix always carries the stress', id);
    }
    if (!authored.separable && authored.stress === 'prefix') {
      push('error', `${path}.stress`, 'an inseparable prefix is never stressed', id);
    }

    verbsByPrefix[authored.prefix] = (verbsByPrefix[authored.prefix] ?? 0) + 1;
    prefixVerbs.push({ id, ...authored } as PrefixVerb);
  });

  for (const prefix of prefixes) {
    const count = verbsByPrefix[prefix.id] ?? 0;
    if (count < 6) {
      push('warning', 'prefixVerbs', `prefix "${prefix.id}" has only ${count} verbs (SPEC asks for 6-8)`);
    }
    if (prefix.separable === 'both') {
      // The whole point of über-/um-/durch- is the minimal pair, so each needs
      // at least one stem showing both readings.
      const pairs = prefixVerbs.filter((verb) => verb.prefix === prefix.id);
      const byStem = new Map<string, number>();
      for (const verb of pairs) byStem.set(verb.stem, (byStem.get(verb.stem) ?? 0) + 1);
      if (![...byStem.values()].some((count) => count > 1)) {
        push(
          'error',
          'prefixVerbs',
          `prefix "${prefix.id}" is marked both-ways but no stem shows both readings — the stress contrast is the lesson`,
        );
      }
    }
  }

  return {
    compounds,
    prefixes,
    stems,
    prefixVerbs,
    issues,
    verbsByPrefix,
    genderCheck: { derivable, agreed },
  };
}
