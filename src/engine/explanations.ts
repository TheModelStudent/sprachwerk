/**
 * Fallback explanations, keyed by skill tag.
 *
 * These are the *mechanism* one-liners from SPEC §3.4, not table lookups. They
 * are used when a cloze target has no hand-authored `why`. Authored `why` always
 * wins, because it can name the actual verb or preposition in the sentence.
 */
import type { SkillTag } from '../types';

export const SKILL_EXPLANATIONS: Record<SkillTag, string> = {
  'case.acc.after-verb':
    'the verb takes a direct (accusative) object — the case is a property of the verb, not of the noun',
  'case.dat.after-verb':
    'this verb takes the dative and has no accusative object at all (helfen, danken, gefallen, gehören, passen, folgen, antworten…)',
  'case.gen':
    'this preposition takes the genitive (wegen, trotz, während, statt), and masculine/neuter nouns add -s',
  'case.wechselprep.wohin':
    'wohin? — there is motion into a new place, so the two-way preposition takes the accusative',
  'case.wechselprep.wo':
    'wo? — the thing is already there and nothing moves into a new place, so the two-way preposition takes the dative',
  'gender.assignment':
    'German gender is ~80% predictable from the ending; compounds always take the gender of the last element',
  'plural.formation':
    'the plural is part of the noun, learned with it — and an umlaut on the stem is part of the plural, not decoration',
  'adj.strong':
    'there is no article, so the adjective has to do the article’s job and carries the der/die/das ending itself',
  'adj.weak':
    'the definite article already shows gender and case, so the adjective goes lazy: -e in the five easy slots, -en everywhere else',
  'adj.mixed':
    'ein/kein/mein fail to signal gender in exactly three slots (nom-m, nom-n, acc-n), so the adjective steps in there and is lazy everywhere else',
  'order.v2':
    'exactly one constituent stands before the finite verb in a main clause — fronting anything else pushes the subject after the verb',
  'order.verb-final':
    'a subordinating conjunction sends the finite verb to the very end of its clause',
  'order.tekamolo':
    'the middle field runs Temporal → Kausal → Modal → Lokal',
  'order.separable-prefix':
    'the separable prefix detaches and lands at the end of the main clause — you do not know the verb until the sentence ends',
  'verb.strong-ablaut':
    'strong verbs are ~7 vowel patterns, not 200 exceptions — learn the class and the siblings come free',
  'verb.perfekt-aux':
    'sein for change of state or motion (gehen, fahren, kommen, werden, bleiben, passieren), haben for everything else',
  'verb.konjunktiv2':
    'real Konjunktiv II forms for the ~15 verbs that matter (wäre, hätte, könnte, müsste, würde, wüsste), würde + infinitive for the rest',
  'verb.passive':
    'werden + Partizip II; the agent, if named at all, arrives with von + dative',
  'verb.valency-prep':
    'this verb and its preposition are one unit — the preposition fixes the case, and neither is guessable from the other',
  'verb.reflexive':
    'the reflexive pronoun is accusative unless there is already an accusative object, in which case it goes dative',
  'connector.subordinating':
    'a subordinating connector (weil, dass, wenn, obwohl, damit, bevor, nachdem…) sends the finite verb to the end',
  'connector.adverbial':
    'an adverbial connector (deshalb, trotzdem, außerdem, dennoch) occupies position 1, so the finite verb still comes second and the subject follows it',
  nominalization:
    'an infinitive used as a noun is always neuter and capitalised — das Essen, das Lesen, das Rauchen',
  'particle.modal':
    'modal particles carry attitude, not information — they soften, sharpen, or mark shared knowledge, and they live in the middle field',
  'pron.vowel-length':
    'vowel length is contrastive in German: Staat/Stadt, Ofen/offen, Miete/Mitte are different words',
  'pron.ch-laut':
    'ich-Laut after front vowels (ich, München), ach-Laut after back vowels (machen, doch)',
  'pron.r':
    'the r is uvular before vowels and vocalised to a schwa-like sound after them (Uhr, Vater)',
  'pron.umlaut':
    'ä/ö/ü are separate vowels, not decorated a/o/u — schon and schön are different words',
  'pron.final-devoicing':
    'final b/d/g devoice to p/t/k: Rad and Rat sound identical',

  // Cognate Bridge. Phrased as the rule itself, so a weak-spot line on the
  // dashboard is already the reminder.
  'cognate.t-s':
    'English t answers to German s or ss after a vowel and z or tz at the start: water→Wasser, ten→zehn',
  'cognate.p-f':
    'English p answers to German f or ff after a vowel and pf at the start: sleep→schlafen, apple→Apfel',
  'cognate.k-ch':
    'English k answers to German ch after a vowel: make→machen, book→Buch — but not initially or after n',
  'cognate.d-t': 'English d answers to German t anywhere: day→Tag, red→rot, door→Tür',
  'cognate.th-d': 'English th answers to German d: think→denken, three→drei, brother→Bruder',
  'cognate.v-b': 'English v or f answers to German b between vowels: give→geben, half→halb',
  'cognate.y-g': 'English initial y answers to German g or j: yesterday→gestern, year→Jahr',
  'cognate.ly-lich': 'English -ly answers to German -lich, which is adjective and adverb at once',
  'cognate.tion': 'English -tion and -sion are unchanged in German and always feminine',
  'cognate.ity-itaet': 'English -ity becomes German -ität, always feminine, stressed on the ä',
  'cognate.ism-ismus': 'English -ism becomes German -ismus, always masculine',
  'cognate.y-ie': 'Abstract English nouns in -y become German -ie, always feminine',
  'cognate.false-friend':
    'the resemblance is a trap here — the two words look alike and mean different things',

  // Word Factory. Each one states the generative rule, not the item.
  'morph.compound-head':
    'a compound takes the gender and the part of speech of its LAST element — decompose it and you never have to learn its gender',
  'morph.fugen':
    'the Fugen linker (-s-, -n-, -en-, -er-) is glue between the parts and carries no meaning of its own',
  'morph.prefix-semantics':
    'a prefix verb is one stem plus an operator: ver- undoes or completes, be- makes it transitive, er- brings it to a result, ent- takes it away',
  'morph.prefix-separability':
    'separable prefixes carry the stress and detach to the clause end; inseparable ones (be-, ge-, er-, ver-, zer-, ent-, emp-, miss-) never move and are never stressed',
  'order.pronoun':
    'pronouns move to the front of the middle field, and among themselves they run accusative before dative — “Ich gebe es ihm”, the reverse of the noun order “dem Mann das Buch”',
  'vocab.mined':
    'you kept this sentence from something you were reading, so the gap is a word you decided was worth having',
};

export function explainSkillTags(tags: readonly SkillTag[]): string | undefined {
  for (const tag of tags) {
    const explanation = SKILL_EXPLANATIONS[tag];
    if (explanation) return explanation;
  }
  return undefined;
}
