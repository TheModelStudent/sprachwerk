# Authoring guide

How to add content by hand. `SCHEMA.md` is the field reference; this is the
workflow, with a worked example for each type.

**The loop, every time:**

```bash
npm run validate:content
```

It fails on errors, warns on things worth a second look, and prints coverage.
The app runs the same schemas at boot, so content that validates is content that
loads. Nothing else needs restarting — the dev server picks up JSON edits.

**Two rules that will save you pain:**

1. **Never reuse or renumber an `id`.** Ids are the primary key of your review
   history. Changing `s042` to `s041` silently transfers weeks of scheduling
   from one sentence to another. Append, never renumber.
2. **Bump `version` after every edit.** The app re-seeds when it changes, which
   is how new cards appear.

---

## Adding a sentence

`content/sentences.json`. This is the highest-value thing you can add: every
sentence becomes 4-5 cards (one per gap, plus produce, dictation, speak and —
if it is short enough — build).

**Worked example.** You want to drill the fact that `sich freuen auf` takes the
accusative and looks forward, while `sich freuen über` looks back.

```json
{
  "id": "s063",
  "de": "Ich freue mich schon auf den Sommer.",
  "en": "I'm already looking forward to the summer.",
  "cefr": "B1",
  "grammarTags": ["verb.valency-prep", "case.acc.after-verb", "particle.modal"],
  "clozeTargets": [
    {
      "text": "auf den",
      "tests": ["verb.valency-prep"],
      "why": "sich freuen auf takes the accusative and points forward in time; über + Akkusativ would mean you were pleased about something that already happened"
    }
  ]
}
```

Working through the decisions:

- **`id`** is the next free number. Check the end of the file.
- **`de`** must be something a person would actually say. Textbook German is
  worse than no sentence, because you will learn to produce it.
- **`en`** is the *prompt* for the `produce` card, not a gloss. Write what an
  English speaker would say, not a word-for-word crib — otherwise the produce
  card teaches you to translate rather than to mean.
- **`grammarTags`** = everything the sentence exercises. Three is normal.
- **`tests`** = what *this gap* tests, and nothing else. This is the one that
  matters: the error log is built from `tests`, and tagging a gap with all three
  grammar tags logs two false errors every time you slip. The gap above tests
  valency; it does not test `particle.modal`, even though `schon` is in the
  sentence.
- **`why`** is appended after the word "because", so: start lower case, no full
  stop, and name the *mechanism*. "sich freuen auf takes the accusative" beats
  "accusative masculine is den".

**Choosing a good gap.** The gap should be the thing that is hard, and it should
have exactly one right answer. `"auf den"` is a good gap. `"Sommer"` is a bad one
— it tests whether you remember which noun the sentence used, which is not a
skill.

**Multi-word gaps are fine and often better.** `"es ihm"` tests pronoun order in
a way that `"es"` alone cannot.

**If the word appears twice**, add `"occurrence": 2`. The validator tells you
when it is needed.

---

## Adding a reader text

`content/readers/rNN.json`. One file per text, ids `r01`, `r02`, …

**Worked example**, abbreviated:

```json
{
  "id": "r13",
  "title": "Warum Pfand funktioniert",
  "subtitle": "Ein System, das kaum jemand erklärt bekommt",
  "cefr": "B1",
  "paragraphs": [
    "Wer in Deutschland eine Flasche kauft, zahlt fast immer mehr, als auf dem Preisschild steht.",
    "Der Grund dafür ist das Pfandsystem, das seit 2003 gilt."
  ],
  "wordCount": 31,
  "questions": [
    {
      "question": "Warum zahlt man mehr als den Preis auf dem Schild?",
      "answers": ["wegen des Pfands", "man zahlt Pfand dazu"]
    }
  ],
  "summary": "Das Pfandsystem verteuert Getränke zunächst. Das Geld kommt beim Rückgeben zurück. Deshalb liegen in Deutschland kaum Flaschen herum.",
  "glossary": [
    { "lemma": "Pfand", "pos": "noun", "gender": "n", "gloss": "deposit (on a bottle)" },
    { "lemma": "Preisschild", "pos": "noun", "gender": "n", "gloss": "price tag" }
  ]
}
```

**The order to do this in:**

1. Write the paragraphs first. 300-900 words, adult topics. The validator warns
   outside that range.
2. Put a rough number in `wordCount` and run the validator — it tells you the
   real count and errors if you are more than 3 out. Copy its number in.
3. Write five questions in German with accepted answers. Grading is by
   **content-word recall**, so one natural phrasing is usually enough; function
   words and inflection are already ignored. Add a second phrasing only when the
   answer could reasonably be worded very differently.
4. Write a three-sentence model summary.
5. **Run the validator and read the glossability line.** It prints the
   percentage of tokens the app can gloss and — more usefully —
   `npm run stats` prints the actual missing lemmas, most frequent first.
6. Add those lemmas to `glossary` until the text is above 95%. Base forms only:
   singular nouns, infinitives, uninflected adjectives. The lemmatiser proposes
   `Anlagen → Anlage` on its own, so you write `Anlage`.

**Where a word goes.** If it is specific to this text (`Braunkohle`), it belongs
in that text's `glossary`. If it will recur (`beschließen`), it belongs in
`content/lexicon.json`, which every text shares.

---

## Adding a lexeme

`content/lexicon.json`. This is what the coverage meter and the gloss card read.

```json
{
  "lemma": "beschließen",
  "pos": "verb",
  "gloss": "to decide, to resolve",
  "cefr": "B1",
  "freqRank": 798
}
```

For a noun:

```json
{
  "lemma": "Entscheidung",
  "pos": "noun",
  "gender": "f",
  "plural": "Entscheidungen",
  "gloss": "decision",
  "cefr": "B1",
  "freqRank": 799
}
```

- **`freqRank` must be unique and ascending.** Take the next number off the end;
  it does not need to be a real frequency, only an order.
- **A noun must be capitalised and must have a gender; nothing else may have
  one.** Both directions are checked.
- **Verbs may carry valency**, which is what drives the gloss card's "Takes" line:

```json
{
  "lemma": "warten", "pos": "verb", "gloss": "to wait", "cefr": "A2", "freqRank": 800,
  "valencyPrep": [{ "prep": "auf", "case": "acc", "sense": "for something" }]
}
```

**`npm run stats` is the fastest way to decide what to add next** — it ends with
the twenty highest-frequency lemmas the reader texts use that the lexicon cannot
gloss. Working down that list raises coverage faster than anything else.

---

## Adding a transform item

`content/transforms.json`. One sentence, one operation.

```json
{ "id": "tf142", "operation": "aktiv-passiv", "from": "Der Verlag druckt das Buch.", "to": "Das Buch wird gedruckt." }
```

The compiler **checks that the target actually shows the operation** — an
`aktiv-passiv` item whose `to` has no form of `werden` is rejected as a warning,
because drilling it would teach the operation wrong. Existing operations:

| id | what it does |
|---|---|
| `aktiv-passiv` | active → werden-passive |
| `passiv-aktiv` | passive → active with `man` |
| `weil-deshalb` | conjunction → adverb, with the word-order change |
| `praeteritum-perfekt` | written past → spoken past, forcing the auxiliary |
| `konjunktiv-hoeflich` | direct → polite Konjunktiv II |
| `direkt-indirekt` | direct → reported speech |

`nominal-verbal` is the seventh, drawn from `nominalisation.json` — add pairs
there, not here.

---

## Adding a chunk

`content/chunks.json`. A whole phrase plus a sentence that uses it.

```json
{
  "id": "ch121",
  "group": "abwaegen",
  "phrase": "Das spricht dafür, dass …",
  "gloss": "That's an argument for …",
  "example": "Das spricht dafür, dass wir früher anfangen sollten.",
  "note": "dafür points forward at the dass-clause."
}
```

The `example` must actually contain the phrase — the compiler checks the first
segment, so a two-part chunk like `Zwar … aber …` is checked on `Zwar` alone.

---

## Adding a free-write prompt

`content/prompts.json`. The model answer is the work; the prompt is one line.

```json
{
  "id": "fw009",
  "cefr": "B2",
  "title": "Wohnungsnot",
  "prompt": "Was sollte gegen steigende Mieten getan werden? Nehmen Sie Stellung.",
  "minWords": 200,
  "maxWords": 250,
  "targetTags": ["verb.passive", "connector.adverbial", "nominalization"],
  "model": "…",
  "structures": [
    "Position-1 connectors with inversion: „Hinzu kommt“, „Dagegen spricht“.",
    "werden-passive with a modal: „sollte … gebaut werden“.",
    "Konjunktiv II for the recommendation."
  ]
}
```

**The model must be at least `minWords` long** — the compiler errors otherwise.
A model shorter than the task it models is a discouragement, not a
demonstration. `structures` is what the reader is meant to notice; write it
after the model, by rereading your own text and naming what you did.

---

## Adding a mock exam set

`content/mockExams.json`. The largest job — budget an evening per set.

Structure: `lesen` (reading passages with questions), `hoeren` (transcripts the
app speaks aloud, with questions), `schreiben` (one task plus a model), and
`sprechen` (prompts only, since speaking is self-scored).

```json
{
  "id": "b2-3",
  "level": "B2",
  "title": "Modellsatz B2 · 3",
  "minutes": { "lesen": 65, "hoeren": 40, "schreiben": 75, "sprechen": 15 },
  "lesen": [
    {
      "id": "l1",
      "title": "Kommentar: …",
      "text": "…",
      "questions": [
        {
          "prompt": "Wie beurteilt der Autor …?",
          "options": ["…", "…", "…", "…"],
          "answer": 1,
          "why": "The second paragraph says so directly."
        }
      ]
    }
  ]
}
```

**`answer` is a zero-based index into `options`.** The compiler errors if it
points outside the list or if two options are identical — an exam whose key is
off by one teaches the wrong answer with the full authority of an exam.

Aim for 6+ reading and 4+ listening questions or the validator warns: a mock
that is much shorter than the real thing does not rehearse the part that makes
exams hard, which is sustaining attention.

---

## Adding a cognate pair

`content/cognates.json`. **Mark the shifting letters with brackets on both
sides.**

```json
{
  "english": "boo[k]", "german": "Bu[ch]", "gender": "n",
  "rule": "k-ch", "confidence": "shifted", "cefr": "A1",
  "example": "Ich lese gerade ein gutes Buch."
}
```

The compiler checks the marked English against the rule's `fromForms` and the
marked German against its `toForms`, so a pair filed under the wrong rule is a
hard error rather than a quiet lie. Both sides need the same number of marks,
and a second mark means a second rule — name it in `alsoRules`, in mark order.

---

## Adding a minimal pair

`content/minimalPairs.json`. **The two words must differ in exactly the contrast
they are filed under**, and the pronunciation classifier checks that
independently.

```json
{
  "contrast": "vowel-length", "a": "Ratte", "b": "Rate",
  "aGloss": "rat", "bGloss": "instalment",
  "aGender": "f", "bGender": "f"
}
```

If the two are genuinely identical in speech, say so with `"homophone": true` —
the drill then tells you there is nothing to hear, rather than letting you spend
a week trying.

---

## Adding a strong verb

`content/verbs.json`, inside the right `ablautClasses` entry.

```json
{ "infinitive": "schwören", "preterite": "schwor", "participle": "geschworen", "aux": "haben", "gloss": "to swear" }
```

**The class is the teaching claim, so it is checked.** The compiler extracts the
stem vowel of all three principal parts and compares them with the class's
`pattern`. Put `schwören` in `ie-o-o` and it will tell you the infinitive vowel
is `ö`, not `ie`. Add `present3` only where the stem vowel changes
(`nehmen → nimmt`).

If a verb genuinely fits no existing class, add a class rather than forcing it —
that is how `a/ä–i–a`, `x–ie–x` and `misc-o-o` came to exist.

---

## When the validator complains

| Message | What to do |
|---|---|
| `"X" does not occur at a word boundary in de` | Your `text` only appears inside a longer word. Widen it. |
| `"X" occurs N times; add "occurrence"` | Say which one you mean, 1-based. |
| `tests contains a tag missing from grammarTags` | Add it to `grammarTags`, or you tagged the wrong thing. |
| `the model answer is N words but the task asks for at least M` | Extend the model. Do not lower `minWords`. |
| `filed under X but the classifier reads it as Y` | Usually you are right about the word and wrong about the class. Check the vowels. |
| `answer index N is outside the option list` | Off-by-one in an exam key. |

Warnings are worth reading but do not block. Errors mean the app will refuse to
boot on that file — deliberately, because half-loaded content is worse than a
loud failure.

---

## A sensible weekly rhythm

If you are adding content alongside studying, this order gives the most back per
hour:

1. **Mine sentences while reading** (`m` in the Reader). Free, and they are
   sentences you have already met in context.
2. **Run `npm run stats`** and add the top ten missing lexemes. Ten minutes,
   and it directly raises how much of the next text you can read.
3. **Add 5-10 sentences** for whatever the weekly report says is your worst
   skill tag. The report names it; `grammarTags` is how you aim at it.
4. **One reader text a fortnight.** This is the big one — an hour or two,
   including the glossary pass.
5. **A mock exam set a month**, if you are working towards a date.
