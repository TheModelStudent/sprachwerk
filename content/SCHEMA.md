# Content schema

Everything the app teaches lives in this directory as plain JSON. Code and
content are strictly separate: nothing in `/src` hard-codes a German word, and
nothing here describes behaviour.

Validate after every edit:

```bash
npm run validate:content
```

It fails on errors, prints warnings, and reports skill-tag coverage. The app runs
the same schemas at boot, so content that validates is content that will load.

---

## `sentences.json`

```jsonc
{
  "version": "2026-07-25.1",     // bump after any edit; the app re-seeds on change
  "description": "…",            // optional, for humans
  "sentences": [ /* Sentence */ ]
}
```

### Sentence

| Field | Required | Notes |
|---|---|---|
| `id` | ✓ | `s001`-style. Must be unique. **Never reuse or renumber an id** — it is the primary key of the learner's review history. |
| `de` | ✓ | The German sentence, exactly as it should be displayed. Natural modern German only. |
| `en` | ✓ | Natural English. This is the *prompt*, not a gloss — write what a person would actually say, not a word-for-word crib. |
| `cefr` | ✓ | `A1` \| `A2` \| `B1` \| `B2`. Be honest; it drives introduction order later. |
| `grammarTags` | ✓ | ≥1 `SkillTag`. Everything the sentence *exercises*. |
| `clozeTargets` | ✓ | ≥1. Each one becomes a separate review card. |
| `lexemeIds` | | Defaults to `[]`. Populated once `lexicon.json` exists. |
| `audioHint` | | SSML-ish hint for TTS. |
| `source` | | Provenance if the sentence was mined rather than authored. |

Unknown keys are a hard error. A typo'd field name should not fail silently.

### ClozeTarget

| Field | Required | Notes |
|---|---|---|
| `text` | ✓ | The exact substring of `de` to blank out. Matched **at word boundaries only**, so `"der"` will never match inside `wieder`. May span several words (`"auf den"`, `"es ihm"`). |
| `occurrence` | conditionally | 1-based. Required *only* when `text` occurs more than once in `de`. The validator tells you when. |
| `tests` | ✓ | ≥1 `SkillTag`. **This is what gets written to the error log.** Tag only what this specific gap tests, not everything the sentence contains — see below. |
| `why` | | The explanation shown after a wrong answer. |

#### `tests` vs `grammarTags` — the distinction that matters

`grammarTags` describes the sentence. `tests` describes the *gap*.

The error log is built from `tests`. A sentence can exercise five things while a
given gap only tests one; tagging that gap with all five would log four false
errors every time the learner slips, and the weak-spot ranking is only as good as
this discipline. The validator warns when `tests` contains a tag missing from
`grammarTags`.

#### Writing a good `why`

It is appended after the word "because", so:

- start lower case, **no full stop** (the validator warns);
- state the *mechanism*, not the table cell. "helfen takes the dative and never
  has an accusative object" beats "dative singular masculine is -em";
- name the actual verb or preposition in this sentence — that is the whole reason
  hand-authored `why` beats the generated fallback in `src/engine/explanations.ts`.

#### No character offsets

`SPEC §2` defines `clozeTargets` as `{ start, end, tests }`. Authoring those by
hand is not something a person can do reliably, so the authored form uses `text`
and the compiler (`src/content/compile.ts`) resolves it to `{ start, end, text }`
before anything reaches the database. The stored record matches the spec exactly.

Constraints the compiler enforces:

- `text` must occur in `de` at a word boundary (error if it only appears inside a
  larger word);
- ambiguity must be resolved with `occurrence`;
- two targets in one sentence may not overlap.

### Example

```json
{
  "id": "s001",
  "de": "Ich helfe meinem Bruder bei den Hausaufgaben.",
  "en": "I'm helping my brother with his homework.",
  "cefr": "A2",
  "grammarTags": ["case.dat.after-verb", "gender.assignment"],
  "clozeTargets": [
    {
      "text": "meinem",
      "tests": ["case.dat.after-verb"],
      "why": "helfen takes the dative and never has an accusative object, and der Bruder is masculine, so mein- takes -em"
    }
  ]
}
```

---

## `cognates.json`

The Cognate Bridge (SPEC §3.2): sound-law rules, word pairs, and false friends.

```jsonc
{
  "version": "2026-07-25.1",
  "rules":        [ /* CognateRule  — one per sound law */ ],
  "pairs":        [ /* CognatePair  — English↔German word pairs */ ],
  "falseFriends": [ /* FalseFriend  — where the resemblance lies */ ]
}
```

### The marker convention — the important part

**The shifting letters are marked inline with `[ ]`, on both sides:**

```json
{ "english": "wa[t]er", "german": "Wa[ss]er", "rule": "t-s", ... }
```

The compiler strips the brackets to get the runtime words and keeps the offsets
so the UI can highlight the shift *in place*. Marking it in the source rather
than inferring it is what lets the validator check all 454 pairs: the marked
English must be a listed `fromForms` of the rule, the marked German a `toForms`.
**A pair filed under the wrong rule is a hard error**, because it would teach a
correspondence that does not exist.

Rules for marks:

- both sides must have the **same number** of marks, and they pair up in order;
- a second mark means a second rule is visible — name it in `alsoRules`, in mark
  order (`"[p]lan[t]" / "[Pf]lan[z]e"` with `"rule": "p-f", "alsoRules": ["t-s"]`);
- suffix rules must mark the **end** of the word;
- `[]`, nested `[`, and unclosed `[` are all errors.

Ids come from the *plain* word (`cog:t-s:water`), so moving a bracket to fix the
highlighting never orphans your drill history for that word.

### CognateRule

| Field | Required | Notes |
|---|---|---|
| `id` | ✓ | One of the twelve in `COGNATE_RULE_IDS`. |
| `kind` | ✓ | `shift` (inside the word) or `suffix` (word ending only). |
| `english`, `german` | ✓ | Display forms, e.g. `t` and `s / ss / z / tz / ß`. |
| `statement` | ✓ | The whole rule in one line. |
| `why` | ✓ | One sentence of history. SPEC §3.2: history makes the rule stick. |
| `fromForms`, `toForms` | ✓ | Every letter sequence the rule may mark. Extend these before adding a pair that needs a new one. |
| `gender` | | Suffix rules that form nouns. Warned about if missing. |
| `caveat` | | Where the rule does *not* apply — as valuable as the rule. |

### CognatePair

| Field | Required | Notes |
|---|---|---|
| `english`, `german` | ✓ | Marked, as above. |
| `rule` | ✓ | Matches the **first** mark. |
| `alsoRules` | | One entry per additional mark, in order. |
| `gender` | conditionally | **Required iff the German word is capitalised** — German capitalises nouns and only nouns, so the validator checks both directions. |
| `confidence` | ✓ | `exact` (identical), `shifted` (the rule alone gets you there), `partial` (rule applies, plus an extra irregularity or a meaning drift). |
| `cefr` | ✓ | Drives the estimator's B1/B2 count — be honest. |
| `example` | ✓ | Short natural German sentence containing the word. Warned about if it does not. |
| `note` | | Meaning drift, register, regionality. Required in spirit for `partial`. |

### FalseFriend

`german`, `looksLike`, `actualMeaning`, `englishWordIs`, `cefr`, `example`,
`exampleEnglish` and `trap` are all required; `gender` follows the same
capitalisation rule as pairs. `trap` is one sentence naming the trap explicitly
and is shown verbatim on a wrong answer, so write it as the correction you would
want to read. `englishWordIs` is the German word you actually wanted — a trap
without the repair is only half the lesson.

---

## `genderRules.json`

SPEC §3.3(c), the Suffix→Gender Machine, as data.

| Field | Required | Notes |
|---|---|---|
| `id` | ✓ | Stable. It is the key per-rule mastery is stored under, so **never rename one**. |
| `kind` | ✓ | `suffix` (ends with), `prefix` (starts with), `semantic` (explicit member list). |
| `pattern` | ✓ | `-ung`, `Ge-`, or a plain-English description for semantic rules. Suffixes need the leading hyphen, prefixes the trailing one. |
| `gender` | ✓ | What the rule predicts. |
| `reliability` | ✓ | 1–100. **A rounded conventional teaching figure, not a measured corpus count** — see the note below. |
| `priority` | ✓ | Higher wins; ties go to the longer pattern. Diminutives sit at 100 and beat everything, including the compound head. |
| `statement` | ✓ | The rule in one line. Shown after every drill answer, so write it as the thing you want remembered. |
| `examples` | ✓ | ≥3, **written with their article**. Each must match the rule's own pattern and gender — the validator checks both, and the test suite checks the engine predicts every one of them. |
| `exceptions` | | `{ word, gender, why }`. Checked *before* the rule, so a listed exception always wins. |
| `members` | semantic only | The words the category covers. Exceptions must also appear here, or the rule never sees them and the exception can never fire. |
| `blockedBy` | | Longer endings that are **not** this suffix. Without `["ein"]` the agent `-in` rule claims *der Schein*; without `["aum"]` the Latin `-um` claims *der Raum*. |

**On `reliability`:** these are the figures German teaching materials conventionally
use, rounded. They are not measured over a corpus, and the app does not pretend
otherwise. If you tighten one, tighten the wording too.

---

## `morphology.json`

SPEC §3.3(a) and (b): compounds, and the prefix grid.

```jsonc
{
  "version": "…",
  "compounds":   [ /* 342 decomposed compounds */ ],
  "prefixes":    [ /* 17 prefixes with their meaning operator */ ],
  "stems":       [ /* the matrix column axis, plus off-axis stems */ ],
  "prefixVerbs": [ /* 168 cells */ ]
}
```

### Compound

`parts` is a **space-separated** string, and the token shape says what each part is:

| Token | Type | Example |
|---|---|---|
| `+s` `+n` `+es` `+er` `+e` `+ns` `+ens` | Fugen linker | `Arbeit +s Platz` |
| `-keit` | suffix | `geschwindig -keit` |
| `Ge-` | prefix | `Ge- bäud -e` |
| anything else | stem | `Hand Schuh` |

`gloss` is pipe-separated with **one entry per non-linker part** — linkers get no
gloss because they carry no meaning. The `literal` field is derived by joining
the glosses, so you never write it.

The compiler enforces:

- the parts must **concatenate back to the word** (lower-cased), which catches a
  wrong or missing linker immediately;
- the head is the last non-linker part, and it decides the gender;
- **the gender engine is run over every compound and must agree** with the stated
  gender wherever the rules can decide at all. This is the strongest check in the
  file: the two halves of the Word Factory verify each other, and it currently
  runs 117/117.

Author the *surface* form of each part, not its dictionary form: `Wört +er Buch`,
not `Wort +er Buch`, because the compound really is spelled *Wörterbuch*.

### Prefix, Stem, PrefixVerb

`prefixes[].separable` is `yes`, `no` or `both`. A `both` prefix (über-, um-,
durch-) **must** have at least one stem appearing twice with different `stress`,
because that minimal pair is the entire lesson — the compiler rejects it
otherwise.

`stems[].axis` marks the columns of the matrix. Off-axis stems still get verbs
(miss- needs *misstrauen*, *misslingen* and friends), they just do not widen the
grid.

For `prefixVerbs`:

- `verb` must literally be `prefix + stem`, minus a leading `sich`;
- a **separable** verb's `example` must show the prefix *actually separated and
  last in the clause* — that example is the drill, so an infinitive like *Ich
  will dich anrufen* is rejected;
- `stress` is `prefix` for separable verbs and `stem` for inseparable ones; the
  compiler rejects the contradiction, since separability and stress are the same
  fact seen from two sides.

---

## Skill tags

The full list is `SKILL_TAGS` in `src/types.ts` and matches SPEC §2 exactly. Adding
a tag means editing that array — the zod enum, the validator, and the fallback
explanations in `src/engine/explanations.ts` all derive from it, and TypeScript
will point at everything that needs updating.

```
case.acc.after-verb   case.dat.after-verb   case.gen
case.wechselprep.wohin   case.wechselprep.wo
gender.assignment   plural.formation
adj.strong   adj.weak   adj.mixed
order.v2   order.verb-final   order.tekamolo   order.separable-prefix
verb.strong-ablaut   verb.perfekt-aux   verb.konjunktiv2   verb.passive
verb.valency-prep   verb.reflexive
connector.subordinating   connector.adverbial
nominalization   particle.modal
pron.vowel-length   pron.ch-laut   pron.r   pron.umlaut   pron.final-devoicing
cognate.t-s   cognate.p-f   cognate.k-ch   cognate.d-t   cognate.th-d
cognate.v-b   cognate.y-g   cognate.ly-lich   cognate.tion   cognate.ity-itaet
cognate.ism-ismus   cognate.y-ie   cognate.false-friend
morph.compound-head   morph.fugen
morph.prefix-semantics   morph.prefix-separability
```

Tags are owned by exactly one content file, and the coverage report is scoped to
that owner (`SENTENCE_TAGS` in `src/types.ts`). The five `pron.*` tags are
unreachable until the audio modules exist (SPEC §3.6); the thirteen `cognate.*`
tags belong to `cognates.json`, not to sentences.

---

## Editing safely

- **Adding a sentence** — append it, give it the next free id, bump `version`. New
  cloze cards appear on next load with fresh FSRS state.
- **Editing a sentence's `de`** — the existing cards keep their scheduling. If you
  change the text a cloze target points at, the validator will tell you.
- **Removing a sentence** — its cards are *suspended*, not deleted, so the review
  history survives. Put the sentence back and they come off suspension.
- **Reordering `clozeTargets`** — don't. Card ids are `s001:cloze:0`, so
  reordering silently swaps two cards' review histories. Append instead.

## `lexicon.json`

Frequency-ordered core vocabulary. The Reader's coverage meter is computed from
it, so `freqRank` must be unique and ascending.

```json
{
  "lemma": "Straßenbahn",
  "pos": "noun",
  "gender": "f",
  "plural": "Straßenbahnen",
  "gloss": "tram, streetcar",
  "cefr": "A2",
  "freqRank": 412
}
```

- `pos` — `noun` `verb` `adj` `adv` `prep` `conj` `particle` `phrase` `det`
  `pron` `num`.
- **A noun must be capitalised and must have a `gender`; nothing else may have
  one.** Both are checked, in both directions.
- `gloss` is comma-separated; the app splits it.
- Verbs may carry `valencyCase` (`acc` `dat` `gen` `acc+dat`), `valencyPrep`
  (`[{prep, case, sense}]`) and `reflexive` (`acc` `dat`). These drive the gloss
  card's "Takes" line.

**Write base forms only** — singular nouns, infinitives, uninflected adjectives.
The lemmatiser proposes inflected forms and asks the lexicon; it never asks the
other way round, so `Anlagen` finds `Anlage` on its own.

## `readers/*.json`

One file per text, ids `r01`, `r02`, …

```json
{
  "id": "r01",
  "title": "Das Deutschlandticket",
  "subtitle": "Wie ein Ticket für neunundvierzig Euro das Pendeln verändert hat",
  "cefr": "A2",
  "paragraphs": ["…", "…"],
  "wordCount": 302,
  "questions": [{ "question": "Wie viel kostete das Ticket?", "answers": ["neunundvierzig Euro"] }],
  "summary": "Drei Sätze auf Deutsch.",
  "glossary": [{ "lemma": "Straßenbahn", "pos": "noun", "gender": "f", "gloss": "tram" }]
}
```

- `wordCount` must match the real token count within ±3 — the validator counts.
- 300-900 words, 5 questions, a 2-4 sentence `summary`. Outside those, a warning.
- `answers` is a list of *accepted* answers. Grading is by content-word recall
  (`engine/freeAnswer.ts`), so one natural phrasing is usually enough — function
  words and inflection are already ignored.
- **`glossary` is the text-specific long tail.** Anything a reader of *this* text
  needs that is not in `lexicon.json`. Base forms, same as the lexicon.

The validator prints per-text **dictionary coverage**: the share of tokens the
app can gloss from lexicon + glossary. Below 95% the gloss card starts admitting
ignorance often enough to break the reading flow, and a test enforces that floor.

## `minimalPairs.json`

Ear training (SPEC §3.6.4). Two blocks: `contrasts` (the sound laws) and `pairs`.

```json
{
  "contrasts": [{
    "id": "final-devoicing",
    "tag": "pron.final-devoicing",
    "label": "Final devoicing",
    "statement": "b, d, g at the end of a word are pronounced p, t, k.",
    "why": "One sentence of mechanism, shown after the answer."
  }],
  "pairs": [{
    "contrast": "final-devoicing",
    "a": "Rad", "b": "Rat",
    "aGloss": "wheel, bike", "bGloss": "advice",
    "aGender": "n", "bGender": "m",
    "homophone": true,
    "note": "Only context tells them apart — the plural gives the spelling away."
  }]
}
```

- `tag` must be one of the five `pron.*` tags.
- **A pair must differ in exactly the contrast it is filed under.** The compiler
  runs `engine/pronunciation.ts` over every pair and warns when its verdict
  disagrees with the authored `contrast`. This is the same independent-check
  pattern as the cognate bracket markers, and it caught three bad pairs on the
  first run. Keep it.
- **`homophone: true` when the two really are identical in speech.** The drill
  then says so. A learner trying to hear a difference that is not there is being
  taught something false.
- At least 6 pairs per contrast, or a warning: fewer is not drillable.

## `verbs.json`

Four blocks: `ablautClasses`, `auxiliaryRule`, `dativeVerbs`, `valency`,
`konjunktiv2`.

```json
{
  "id": "ei-ie-ie",
  "pattern": "ei – ie – ie",
  "statement": "ei in the infinitive becomes a long ie in both the preterite and the participle.",
  "why": "One sentence on why the class is worth knowing.",
  "verbs": [
    { "infinitive": "bleiben", "preterite": "blieb", "participle": "geblieben",
      "aux": "sein", "gloss": "to stay", "present3": "bleibt" }
  ]
}
```

- **The class is the teaching claim, so it is checked.** The compiler pulls the
  stem vowel out of all three principal parts and compares it with `pattern`. A
  verb filed in the wrong class does not teach one wrong form — it undermines the
  pattern the learner is being asked to trust. It currently agrees 498/498.
- `pattern` is three vowel groups separated by `–`. Alternatives use `/`
  (`a/ä – i – a`). A pattern that is not three vowel strings (`vowel – ie – same
  vowel`) is **skipped** by the check rather than failing it.
- `id: "irregular"` is exempt from the check by definition.
- `present3` only where the stem vowel changes (`nehmen` → `nimmt`).
- **Never write a valency entry without its preposition and case.** `verb`,
  `prep` and `case` are one unit; the compiler warns when the example does not
  contain the preposition.

## `grammar/wechsel.json`

Config for the sandbox. `objects` reference a `verbPair` by id and `containers`
list which `prepositions` they support; both references are checked. A
preposition on no container is warned about, because the sandbox could then never
produce it.

## `particles.json`

13 particles × 4 minimal pairs. Each pair needs `without`, `with`, the tone of
each, the `situation` the WITH version fits, and at least two `distractors`.

**The compiler enforces that the pair is actually minimal**: the `with` sentence
must contain the particle and the `without` sentence must not. A "minimal pair"
that differs in two things teaches nothing specific.

## `connectors.json`

Grouped by **clause effect** — `verb-final`, `position-0`, `position-1`,
`two-part` — never alphabetically. The group is the teaching claim, so the
compiler **rejects a connector listed in two groups**. `orderTag` is the
`order.*` skill tag the group's failures are logged under.

## `nominalisation.json`

60 reversible Nominalstil ↔ Verbalstil pairs. The compiler warns when a `verbal`
side contains no subordinating conjunction, since it has then not actually been
verbalised.

## `transforms.json`

`operations` and `items`. Each item is one sentence and one operation applied to
it.

- **The target is checked against the operation it claims.** An `aktiv-passiv`
  item whose `to` contains no form of `werden` is not a passive transformation.
  `direkt-indirekt` is checked structurally instead — Konjunktiv I in the third
  person is just stem + `-e`, so listing valid forms would mean listing every
  verb in German; what is checked is that the quotes are gone and the clause has
  been attached with a comma.
- At least 10 items per operation, or a warning.
- The seventh operation, Nominalstil → Verbalstil, is **not** in this file — it
  is joined in from `nominalisation.json` at load. Two copies of the same content
  is two things to keep in step.

## `chunks.json`

120 B2 discourse phrases in `groups`. Each needs a `phrase`, a `gloss` and a
German `example` that actually uses it. The compiler checks only the FIRST
segment of the phrase: a two-part chunk like `Zwar … aber …` never appears
contiguously in a real sentence.

## `prompts.json`

Free-write prompts, each with a **model answer that meets its own `minWords`**.
The compiler enforces that, because a model shorter than the task it models is a
discouragement rather than a demonstration. `structures` names what the model is
showing, so the learner is not left to guess what to compare.

## `speakingPrompts.json`

Speaking prompts plus the four Goethe descriptors (`fluency`, `accuracy`,
`range`, `coherence`), each with a top and bottom band. Scoring is done by the
learner; the app never invents a number.

## `mockExams.json`

Four sections per set, at the real Goethe/telc timings. `answer` is a **zero-based
index into `options`**, and the compiler errors when it points outside the list or
when two options are identical — an exam whose key is off by one teaches the wrong
answer with the full authority of an exam.

See `AUTHORING.md` for a worked example.

## Files not yet written

`grammar/` beyond `wechsel.json` is specified in SPEC §4 as 40 lessons and
arrives with the modules that consume it.

`lexicon.json` exists but is **sized to the 12 reader texts, not to SPEC §4's
3,000 frequency-ordered lexemes**. Until it is a real frequency list, the Cognate
Estimator still describes this deck rather than German as a whole. See ARCHITECTURE.md.
