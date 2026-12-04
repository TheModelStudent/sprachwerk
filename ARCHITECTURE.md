# Architecture — Sprachwerk

Working notes for anyone picking this up. `01_WEBSITE_SPEC.md`
in this directory is the **source of truth**. This file records what was decided,
what was added on top of the spec, and what must not be broken. When this file
and the spec disagree, the spec wins and this file is stale — fix it.

**Current state: Phases 0-7 complete. The app is finished against SPEC §3.** Phase 0 gave the shell, Dexie, FSRS, the
`cloze` card type and 60 seed sentences. Phase 1 added the Cognate Bridge
(SPEC §3.2). Phase 2 added the Word Factory (SPEC §3.3): 49 gender rules, 342
decomposed compounds, a 17×20 prefix matrix and seven drills. Phase 3 added the
Reader (SPEC §3.5): 12 texts, a 797-entry lexicon plus per-text glossaries, the
coverage meter, click-to-gloss, one-key mining, four reading modes, comprehension
and paste-import. Phase 4 added the audio modules (SPEC §3.6): dictation,
minimal pairs, shadowing with recording, and pronunciation checking. Phase 5
added the Grammar Lab (SPEC §3.4): the Wechselpräposition sandbox, the adjective
one-signal engine, the Case Machine, the word-order builder, verb systems over
198 strong verbs, modal particles, the connectors ladder and Nominalstil ↔
Verbalstil.

Phase 6 added the rest of SPEC §3.7/§3.8: the five remaining card kinds, a
provably-correct interleave, the Weak Spot Gauntlet, leech reformulation, Free
Write, Speak-a-Minute, the Transform Gym, the Chunk Builder and the one-button
session plan.

Phase 7 added SPEC §3.9 and the hardening: the weekly report, four mock exam
sets, route-level code splitting, an offline check against a killed server, the
accessibility pass, `npm run stats`, and `content/AUTHORING.md`.

See "What is deliberately not built yet" for the two honest gaps that remain.

---

## The thesis, in one paragraph

German is ~80% *derivable* and ~20% *memorizable*, and most courses invert that
ratio. Every feature must make structure **visible and generative** rather than
asking the learner to memorize items. Compounds decompose (the head is last and
carries the gender). Prefix verbs are one stem plus a learnable operator. English
cognates fall out of six regular sound shifts. Adjective endings are one rule
(*the noun phrase signals gender/case exactly once*), not a 48-cell table. Case is
a question the verb or preposition asks, so it is learned attached to the verb.
Strong verbs are ~7 ablaut classes. **If a feature teaches an item where it could
teach the generator, it is the wrong feature.**

Corollaries that constrain the code:

- **Sentences, not word pairs.** A card is always a sentence with a gap.
- **Production, not recognition.** Typed, spoken, or built from tiles. No
  multiple choice anywhere except the ear-training minimal-pairs module.
- **The error log is the brain.** What gets drilled is decided by measured skill
  weakness, never by a fixed syllabus.

---

## Architecture

```
content/            authored JSON — the entire curriculum. No German in /src.
src/
  types.ts          SPEC §2 domain types. Additions marked ADDED.
  db/               Dexie: schema, migrations, seeding, export/import,
                    lexemes.ts (lexeme state, baselining, sentence mining)
  srs/              fsrs.ts (the only ts-fsrs importer), queue.ts, errorLog.ts,
                    cognateQueue.ts, factoryQueue.ts, drillLog.ts, gauntlet.ts,
                    report.ts
  engine/           normalize, diff, determiners, explanations, grader, cognates,
                    gender, morphology, text, lemma, coverage, gloss,
                    freeAnswer, pronunciation, declension, wordOrder, wechsel
  audio/            tts.ts (Web Speech), recorder.ts (MediaRecorder), asr.ts
  content/          zod schemas + compilers + runtime loader
  modules/          one folder per learning module (heute, review, cognates,
                    factory, reader, audio, grammar, produce, report, settings)
  components/       shared UI
  store/            zustand: settings, session, cognateDrill, factoryDrill
```

**Hard boundaries, in order of how much damage breaking them does:**

1. **`srs/fsrs.ts` is the only file that may import `ts-fsrs`.** Everything else
   talks to `Scheduler` and `SrsCard`. Swapping the scheduler must mean rewriting
   one file.
2. **No German in `/src`.** Content lives in `/content`, code lives in `/src`.
   The one deliberate exception is `engine/determiners.ts`, which encodes the
   closed-class determiner and pronoun paradigms — that is grammar machinery, not
   curriculum, and the grader cannot classify errors without it.
3. **No network at runtime.** No fonts, no CDNs, no analytics, no API keys. The
   service worker precaches everything. If a change adds a fetch, it is wrong.
4. **Content is validated by the same zod schemas at build time and at boot.**
   `npm run validate:content` and `src/content/load.ts` share `content/schema.ts`.

## The macOS app

`npm run app` wraps the same web build in a native window (`macos/README.md`).
One Swift file, ~1.8 MB, no Rust and no Electron. It adds no features: the
bundle inside is exactly what `vite build` produces.

**Two constants are permanent, and changing either is silent total data loss.**
IndexedDB is partitioned by origin, and everything the learner owns is in
IndexedDB:

- `sprachwerk://app` — the custom scheme, in `macos/Sprachwerk.swift`
- `com.sprachwerk.app` — the bundle id, in `scripts/build-app.sh`

Orphaned data looks exactly like a fresh install, so there is no error to
notice. `file://` was not an option: WebKit gives it an opaque origin and
IndexedDB does not exist on one. A registered custom scheme gets a real origin
and — measured, not assumed — a secure context, so `crypto.subtle` and the
media APIs survive.

The delegates in that file are not boilerplate. Each restores one thing a bare
WKWebView drops: the open panel IS import, `WKDownloadDelegate` IS export, and
without an Edit menu there is no Cmd-V and the Reader cannot be pasted into.

The signing step must not use `--options runtime`: the hardened runtime revokes
the microphone unless the binary carries `com.apple.security.device.audio-input`,
which an ad-hoc signature cannot, and `getUserMedia` then never settles — no
prompt, no error. Measured, then removed.

Four probes measure the things that can only be seen from inside a WKWebView —
`--probe`, `--probe-export`, `--probe-mic` and `--probe-shot`. Run `--probe`
twice: the second run reports the first run's marker, which is the
storage-persistence proof.

## Commands

```bash
npm run dev               # vite dev server
npm run check             # validate content + typecheck + tests. Run before committing.
npm run validate:content  # zod-validates /content, reports skill-tag coverage
npm test                  # vitest
npm run build             # typecheck + production build + service worker
npm run stats             # lexicon coverage and the highest-value words to add next
npm run app               # build Sprachwerk.app (macOS) — see macos/README.md
```

---

## Data model — deviations from SPEC §2

The spec's interfaces are implemented exactly. These fields were **added**; each
is marked `ADDED` in `src/types.ts`.

| Addition | Why |
|---|---|
| `ClozeTarget.text` | Denormalised surface string so the runtime never re-slices `de`. |
| `ClozeTarget.why` | Hand-authored reason, shown verbatim after "because …" in feedback. Beats any generated explanation because it can name the actual verb in the sentence. |
| `ReviewCard.targetIndex` | Which gap of the sentence this card tests. `refId` alone cannot say. |
| `ErrorEvent.id` | Dexie auto-increment primary key. |
| `ReviewLogRow` (whole table) | Every graded answer, win or lose. Measured retention (SPEC §3.1) and any future FSRS parameter optimisation both need full review history, **and history you did not capture on day one can never be backfilled.** One table now, weeks of data later. |
| `Settings` (whole table) | Required by the brief; not specified in §2. |
| `Pos` + `det`/`pron`/`num` | SPEC §2's list covers content words, but the Reader glosses every token the learner clicks, and `der` is the most frequent word in the language. |
| `vocab.mined` skill tag | So a mined card need not borrow a grammar tag it does not test. In `READER_TAGS`, excluded from the content coverage report. |
| `LexemeState`, `ReaderText`, `Recording`, `MinimalPair` (tables/types) | The Reader and audio modules. All are learner progress, so all are in the export. |
| `order.pronoun` skill tag | Pronoun placement is its own failure mode. The accusative-before-dative reversal is the most-missed ordering rule in the language and folding it into `order.tekamolo` would hide it. |
| Grammar Lab types (`AblautClass`, `ValencyPair`, `WechselConfig`, `ModalParticle`, `ConnectorGroup`, `NominalPair`, …) | SPEC §3.4 content. Authored, not learner data, so none of it is in the export. |
| `Writing`, `SpeakingTake` (tables) | Free Write and Speak-a-Minute. Learner data, kept forever, both in the export. |
| `SessionItem.target` is optional | Only `cloze` cards have a gap; the other five kinds test the whole sentence. |
| `ExamAttempt` (table) | A mock-exam sitting. Kept so the same set taken again in a month is comparable — that comparison is the only thing an exam score is good for. |
| `Settings.lastExportAt` | Drives the weekly export nudge. Measured from the last export rather than a timer, so acting on it makes it disappear. |

**Authored content uses `text` + optional `occurrence` instead of `{start, end}`.**
Hand-editing character offsets is not something a person can do reliably, and the
brief requires content to be hand-editable. `src/content/compile.ts` resolves the
surface string to offsets at load, verifying word boundaries and rejecting
ambiguity. **The stored `Sentence` record matches SPEC §2 exactly** — `start` and
`end` are present and correct. See `content/SCHEMA.md`.

### IndexedDB gotcha, written down so it is not rediscovered

**Booleans are not valid IndexedDB keys.** `suspended` and `leech` are therefore
deliberately *not* indexed and are filtered in JS. Dates *are* valid keys, so
`fsrs.due` is indexed directly. See `src/db/migrations.ts`.

### Migrations

`src/db/migrations.ts` holds an append-only list, versioned from v1 so there is
never an "initial schema" special case. Never edit an existing entry; append a
new one and bump `SCHEMA_VERSION`. The export envelope carries `schemaVersion`
and refuses to import anything newer than the running build.

---

## The grader — `src/engine/grader.ts`

The most consequential file in the project. A miscategorised error sends the
learner to drill the wrong thing for days.

**Two orthogonal axes, and neither is diagnostic alone:**

- `diffKind` describes the **shape** of the mistake (wrong ending, wrong word,
  scrambled clause). Fixed by SPEC §2 to six values.
- `skillTag` describes the **grammar** being tested, and comes from the cloze
  target.

The pair is what the error log is for.

**Three comparison keys, loosened one step at a time** (`engine/normalize.ts`):

| Key | Folds | A match here means |
|---|---|---|
| `strictKey` | whitespace, umlauts → ae/oe/ue/ss, case on non-initial letters | **correct** |
| `looseKey` | + initial-letter case | near-miss: capitalisation |
| `bareKey` | + ä/ö/ü → a/o/u | near-miss: missing umlaut |

`ae/oe/ue/ss` are **equivalents, not approximations** — typing "Muenchen" for
"München" is correct, full stop. But typing "Madchen" for "Mädchen" is a
near-miss, and the layering above is what tells those two apart.

**Verdicts:** `correct` / `near-miss` / `incorrect`. A near-miss is exactly one
wrong token whose kind is `ending` or `spelling` — the spec's "single wrong
ending, or a missing umlaut". Everything else is `incorrect`, but still gets a
message that names the mechanism rather than saying "wrong".

**Classification order in `classifyTokenPair` is load-bearing.** Two orderings
were established by failing tests and must not be shuffled:

1. **Same-gender-different-case beats same-case-different-gender**
   (`engine/determiners.ts`). `den` vs `dem` has a reading where the genders
   differ (`den` can be plural dative), but in a real sentence the noun's gender
   is already fixed, so a pair that *can* share a gender is a case error. `den
   Tisch` → `dem Tisch` is the single most common Wechselpräposition mistake
   there is; calling it a gender error would be actively harmful.
2. **Stem-vowel change beats the generic typo rule.** `getroffen` → `getreffen`
   is one character, so edit distance calls it a typo. On a card tagged
   `verb.strong-ablaut` it is the exact thing being tested. The stem-change rule
   only fires when the card carries `verb.strong-ablaut` or `plural.formation`;
   without those tags the same pair is correctly a spelling slip.

Two known-imperfect cases, documented rather than hidden: a `verb.perfekt-aux`
error (`hat` for `ist`) classifies as `lexical`, because in shape it *is* a
different word — the skill tag carries the real meaning. And when the whole
answer is different and shorter, `omission` outranks `lexical` by the priority
list; both mean "did not know it".

**Error events are written per cloze-target tag, never per sentence tag.** A
sentence may exercise five things while a given gap tests one. Logging the other
four would poison the weak-spot ranking. This discipline is enforced in
`db/seed.ts` (cards take `target.tests`) and warned about in the content
validator.

---

## The Cognate Bridge (SPEC §3.2)

The highest-ROI module in the app: six regular sound shifts plus six suffix maps
turn thousands of unseen German words into derivable ones. Three decisions are
worth knowing before touching it.

### 1. Cognate items are NOT FSRS cards

Deliberately. The thing being learned is the **rule**, not the item; scheduling
`water → Wasser` as a card is exactly the item-memorisation this app exists to
avoid, and once you know t→ss you never need to review that pair again.

So drills have no `ReviewCard`, no interval and no self-grade. Selection is
driven by measured per-rule accuracy (`srs/cognateQueue.ts`), attempts land in
the `drillLog` table, and errors land in the app-wide `errors` table so a weak
sound law shows up on the Heute dashboard beside a weak dative.

Consequences to remember:

- `ErrorEvent.cardId` carries a **content id** here (`cog:t-s:water`,
  `ff:bekommen`), because there is no card. Every reader of that field wants the
  item identity anyway.
- `skillStats` in `srs/errorLog.ts` must union `reviewLog` **and** `drillLog`
  for its attempt counts, or every cognate tag reads as "2 errors, 0 attempts".
- False friends are the one part of this module that genuinely *are* items to
  memorise. If they ever want real spaced repetition, that needs a new
  `CardKind`, which is a change to SPEC §2.

### 2. Shifting letters are marked in the content, not inferred

`wa[t]er` / `Wa[ss]er`. This began as a character-level diff between the two
words and that approach is hopeless — `eat` and `essen` share one letter, and no
alignment heuristic concludes "t became ss" rather than "the word changed".

Marking it in the source is unambiguous, reads correctly in raw JSON, and turns
"is this pair filed under the right rule?" into an exact check that runs over all
454 entries. **It caught ten genuine errors in the corpus on first run**,
including a `Specialität` typo and three `-ssion` words mis-marked. Format and
rules are in `content/SCHEMA.md`.

### 3. The estimator counts, it does not extrapolate

"How many B1/B2 words can I decode without study?" is answered as: **pairs whose
rule you have mastered (≥8 attempts, ≥80% over a 20-attempt window) that you have
never been drilled on.** Both halves of the sentence are enforced —
`computeEstimate` excludes every item id present in the drill log.

There is no multiplier and no assumed vocabulary size. The denominator is the
454 pairs actually in `content/cognates.json`, and the UI says so on the card.

**To widen it honestly you need `content/lexicon.json`** (SPEC §4: 3,000
frequency-ordered lexemes). With that, the same computation runs over real
vocabulary instead of a hand-built sample and the number becomes a claim about
German rather than about this deck. Until then, do not be tempted to multiply by
anything.

### Drill notes

- Guess-the-German must show a word **never seen in German** (SPEC §3.2). That
  constraint beats the per-rule weighting: when enough unseen words exist, seen
  ones are excluded from the pool entirely, and weighting distributes what is
  left. A test pins this.
- Scoring is edit distance with partial credit, and **capitalisation costs
  nothing** — this is a derivation drill, not a spelling drill. It is reported,
  not penalised.
- The rule is not named until after the guess. Naming it in the prompt turns
  derivation into a lookup.

## The Word Factory (SPEC §3.3)

Three generative systems in one module. The decisions worth knowing:

### 1. The two halves check each other

`genderRules.json` and `morphology.json` are compiled together, and the compiler
runs the **gender engine over every compound** and compares its answer with the
authored gender. It currently agrees 117/117 on the compounds whose gender the
rules can decide at all.

That check is not decoration. It found that the agent `-in` rule was claiming
*der Schein*, and that the Latin `-um` rule was claiming *der Raum* — both of
which would have poisoned every compound with those heads. The fix was
`blockedBy`, an anti-pattern list on a rule. Keep the check; it is the reason the
rule set can be trusted.

The check is deliberately **not** circular: it uses the rules only, never the
corpus-derived head genders described below.

### 2. Gender resolution has a strict hierarchy

`engine/gender.ts`, highest first:

1. **A listed exception.** Checked before anything else — a rule set that gets
   *die Mutter* wrong teaches the learner to distrust the `-er` rule entirely.
2. **Diminutives.** `-chen`/`-lein` are neuter and beat everything, including the
   compound head. *das Mädchen* is the canonical case.
3. **The compound head.** Delegated to the corpus, and only for TRUE compounds:
   in a derivation the head is a suffix, and the suffix is already the end of the
   whole word, so the ordinary rules see it — and see it better, because
   *Gebäude* needs `Ge-` (priority 30) to beat `-e` (priority 20).
4. **Rules**, by priority then pattern length.
5. **A gender the corpus knows.** `buildHeadGenderIndex` learns *das Haus* from
   the fact that ten `-haus` compounds all agree. Nothing states it anywhere.
6. Otherwise `null`, and the app says so rather than guessing.

The engine takes its corpus access as **injected callbacks**, so `gender.ts` has
no dependency on `morphology.json` and still works on a noun nobody has ever
decomposed. `content/load.ts` is the only place the two are joined.

### 3. Per-rule and per-word accuracy are different questions

`DrillAttempt.ruleId` was added (schema v3, indexed) precisely so they can be
asked separately. A learner can be at 95% on `-ung` while failing *die Zeitung*
every single time; averaging those together hides both facts. The mastery grid
shows **per rule**, because SPEC §3.3c says the drill exists to train the rule.

### Drill notes

- Gender Reflex draws **one noun per rule**, not one per word list, and weights
  toward rules the learner is weak on. The word is a vehicle.
- The 2-second and 3-second timers are real: running out is recorded as a wrong
  answer with `timedOut`, and the reveal says "Too slow" rather than "Wrong".
- The build drill only uses compounds that **take a linker**. Without one there
  is nothing to get wrong.
- The hold-the-stem drill shows no German text at all until the reveal — it is a
  listening exercise, and seeing the sentence would defeat it. The content
  validator guarantees every separable example really does end with its prefix.
- Separability and stress are the same fact from two sides, so `stressedForm`
  defaults one from the other, and the compiler rejects a verb that claims to be
  separable with stem stress.

## The Reader (SPEC §3.5)

The module that holds ~70% of study time. All seven requirements are built.

### The lexicon problem, and what was actually done about it

Coverage % is the i+1 selector and the whole point of the module, and it is
computed from lexeme state — but SPEC §4's 3,000-lexeme frequency list does not
exist and was never authored. Inventing 3,000 entries to make a number appear
would have made the meter *look* right while measuring nothing.

What was built instead is the structure real graded readers use: **a shared core
lexicon plus per-text glossaries.** `content/lexicon.json` holds 807
frequency-ordered lexemes; the long tail lives in each text's `glossary` array,
605 entries across the 12 texts. Mean dictionary coverage is **98.6%**, every
text above 97%, and a test enforces the 95% floor.

Getting there was three moves, in descending order of payoff:

1. **Per-text glossaries** (84.0% → 98.6%). The long tail really is text-specific
   — "Braunkohle" belongs to the coal piece and nowhere else.
2. **Strong-verb forms in the lemmatiser's `IRREGULAR` table** (86.3% from 84.0%
   before glossaries). A strong preterite is exactly the form no suffix rule can
   reach: `galt` shares no ending with `gelten`.
3. **Not re-casing the unknown fallback.** It was turning `Baden-Württemberg`
   into `Baden-württemberg` and `DDR` into `Ddr`.

`buildGloss` still sets `unglossed: true` when nothing knows a word — the card
admits ignorance instead of inventing a meaning, and that behaviour must be kept.
It is what makes the paste-import path honest, since an imported text has no
glossary at all.

### The lemmatiser inverts the usual responsibility

`engine/lemma.ts` does not try to be right. It **proposes candidates and lets
the lexicon decide** — first hit wins. A stemmer that answers on its own has to
be correct; a stemmer that proposes only has to include the right answer
somewhere in its list, which is a far weaker requirement and fails much more
gracefully on a language with this much inflection.

Resolution order: surface form → contraction → irregular → suffix rules →
compound head → best effort flagged `via: 'unknown'`.

Two things worth not re-deriving:

- **Contractions carry real weight.** `im/am/zum/zur/vom/beim/ins` are more
  frequent than almost any noun; adding the contraction table moved measured
  coverage from 75.4% to 80.0% on its own.
- **German ordinals are written with a dot**, so "am 3. Oktober" must not split
  into two sentences — but "Im Jahr 1919." must. The rule is length: suppress
  the break after a 1-2 digit number, allow it after a year. A test pins both
  directions, and it caught the over-broad first version of this rule.

**Coverage is counted over tokens, not types**, because the reading experience
is interrupted once per unknown *token*. `'learning'` counts as known for the
ratio and is reported separately.

### Three decisions in the Reader UI

- **The baseline is an assumption and is labelled as one.** An empty
  `lexemeState` makes every text read 0% and the "just right" sort useless, so
  the learner picks a CEFR level once and everything at or below it is marked
  known with `source: 'baseline'`. Anything marked by hand is `source: 'manual'`
  and **a re-baseline never overwrites it** — a guess must not overwrite
  evidence. A test pins this.
- **Mining must not be a form.** SPEC §3.5: "if mining takes more than two
  seconds I won't do it." So `m` opens with a gap already chosen — the clicked
  word, else the first unknown one — and Enter accepts. Tags are optional, and
  an untagged card gets `vocab.mined` rather than borrowing a grammar tag it does
  not test.
- **Unknown words are underlined, not highlighted.** A block of colour tells you
  where the hard words are before you have tried to read the sentence, which is
  the opposite of what reading practice is for.

`vocab.mined` is in `READER_TAGS` and excluded from `SENTENCE_TAGS`, so it never
appears in the authored-content coverage report.

## The audio modules (SPEC §3.6)

### The TTS wrapper refuses to fake it

`audio/tts.ts` clamps rate to 0.6-1.4 (below 0.6 most engines distort into
something that is no longer a model of the language; above 1.4 the `boundary`
events that drive word highlighting stop arriving). `voiceStatus()` reports
`ok` / `no-german-voice` / `unsupported` and carries an OS-specific remedy, and
`components/VoiceWarning.tsx` shows it wherever audio is used.

**An audio module that silently reads German with an English voice does active
harm** — it models wrong pronunciation while appearing to work. So the app says
what is missing and how to install it rather than degrading quietly.

### `engine/pronunciation.ts` classifies sounds, not typos

Dictation and pronunciation scoring produce the same raw material and need the
same question answered: *which sound was missed?* "You wrote Madchen for
Mädchen" is a typo report; "you did not hear the umlaut" routes to a drill.

Every rule fires on a **pair** of words, never on one, because none of these
classes is visible in isolation — `Rat` is only evidence of final devoicing when
the target was `Rad`. Order is load-bearing: umlaut beats length (ä/a is also a
length contrast, and the umlaut reading is the actionable one), and final
devoicing beats length for the same reason.

It returns `null` for a plainly different word. **A wrong word is a vocabulary
problem**, and labelling it a pronunciation problem would send the learner to
drill a sound they never got wrong.

Two things found by its own tests, worth not re-breaking:

- **German shortens with clusters, not just doubled consonants.** `Stadt` against
  `Staat` turns on `dt`; without `dt`/`ck`/`tz` the commonest length pair in the
  language did not classify at all.
- **The transcript aligner's tolerance has to be generous.** A substitution must
  be *accepted as the same slot* before it can be diagnosed, and the interesting
  ones are two edits away (`Vater`/`Vata`). `ok` still demands a near-exact
  match, so widening tolerance buys diagnosis without inflating the match count.

### Minimal pairs are the only multiple choice in the app

Because the skill is **discrimination**: can the ear tell these apart? Typing
would test spelling instead, and would fail everyone on `Rad`/`Rat`.

Which is the honest part: some pairs *are* homophones, and the drill says so.
`homophone: true` puts a note on the reveal saying there is nothing to hear.
A learner spending a week trying to hear the d in `Rad` is being taught
something false.

`content/audioCompile.ts` runs the pronunciation classifier over every pair and
compares its verdict with the authored contrast — the same independent-check
pattern as the cognate markers and the gender-vs-compound cross-check. **It
caught three bad pairs on first run**: `Weg`/`weg` (differ only in case, so a
written drill cannot show it), and `Uhr`/`Ur` and `Herr`/`Heer` filed under
r-vocalisation when the audible difference is vowel length. It now agrees 31/31.

### Shadowing and scoring both refuse to produce a number

- **Shadowing** records over the model and plays them back-to-back; "Then vs Now"
  puts your first take against your latest. There is no score because there is
  no right answer to grade against — the value is in the comparison.
- **Pronunciation checking** shows which words came back and, where the
  substitution is a nameable contrast, which one. It shows **no percentage**.
  Browser ASR is trained on fluent native speech and quietly corrects toward
  words it expects, so a word it missed may be your pronunciation or may be the
  engine guessing. The UI says exactly that.

Recordings are `Blob`s in IndexedDB (blobs are valid *values*, unlike booleans as
*keys*) and travel in the export as base64 — roughly 1.4x the raw audio. The
alternative was silently leaving the learner's own voice behind on export.

### Dictation tags only what failed

`recordDrillAttempt` writes one `ErrorEvent` per skill tag, so dictation attaches
**only the `pron.*` findings**, never the sentence's grammar tags. Tagging a
mis-heard umlaut with a sentence's five grammar tags is the same poisoning of the
weak-spot ranking that `db/seed.ts` and the content validator work to prevent.

The hint ladder (`Tab` reveals one more word) is recorded: a sentence finished
with hints is scored 0.5 and never counted as clean.

## The Grammar Lab (SPEC §3.4)

**The rule for the whole section: never show a declension table as the primary
teaching device.** Two reference grids exist; both live behind a `▸` disclosure
inside their own drill, and the adjective one is *generated from the same rule
the drill uses* so it cannot drift from what is being taught. A table you open
on purpose is a lookup; a table you are shown first is a teaching method, and
only the first is allowed here.

### The sandbox is the argument (§3.4a)

Drag a thing into a box and `Ich lege das Buch in die Schachtel` writes itself.
Click it where it rests and `Das Buch liegt in der Schachtel` writes itself. The
two are rendered side by side and the app says the quiet part out loud: *one
difference, `die` against `der`, and the case changed because something moved.*

`engine/wechsel.ts` reads the preposition off the **geometry** — inside the
footprint, above it, below it, beside it — which is what makes the case fall out
of the physical action rather than out of a rule the learner has to recall.
Ordering matters: "inside" is tested before "on top", because a thing in a box is
also geometrically above the box's floor.

The reverse mode (read a sentence, place the object) is not decoration. Watching
the sentence generate is not the same as knowing which one to generate.

**Pointer capture broke the drag.** `setPointerCapture` ties the gesture to one
element and drops it the moment the pointer leaves; the fix is window-level
`pointermove`/`pointerup` listeners for the duration of the drag.

### The adjective engine has one rule, not 48 cells (§3.4b)

`engine/declension.ts` is built around a single predicate —
`determinerSignals(kind, case, slot)` — and everything else reads off it. If the
determiner shows gender and case, the adjective goes weak; if it does not, the
adjective goes strong. That is the whole module.

A test asserts the invariant across all 48 cells: **exactly one slot carries the
signal, always.** The UI draws those three slots and lights the one that has it,
so a duplicated signal shows as two glowing boxes rather than as a red cross.

Two things worth not re-deriving:

- **`ein`-words are bare in exactly three cells** (nom-m, nom-n, acc-n), and
  those are precisely where the adjective steps in. A test enumerates them.
- **Masculine and neuter genitive is the one place the NOUN carries the signal.**
  `des guten Weines` — the noun's own `-(e)s` does the work, so the adjective
  stays `-en`. Without this the engine produces `gutes Weines`, which nobody says.

Errors are diagnosed as *signal* problems (`duplicate-signal`, `missing-signal`),
never as "you used -en where -er belongs". The first generalises; the second is a
table lookup wearing a sentence.

### Word order is a shape, not three rules (§3.4c)

`engine/wordOrder.ts` uses the topological field model, and the UI draws the
Satzklammer as a literal bracket under the tiles. Once the verb is visibly split
around the middle field, V2, verb-final and separable prefixes stop being three
rules and become one picture.

Every violation names a mechanism and points at the offending tiles — "*morgen*
is temporal and belongs before *nach Berlin*, which is local" — and is logged
under its own `order.*` tag. `order.pronoun` was **added** as a tag because the
accusative-before-dative reversal (`Ich gebe es ihm`, against the noun order
`dem Mann das Buch`) is the most-missed ordering rule in the language and folding
it into `order.tekamolo` would hide it.

`legalFrontings` exists because word order is a rhetorical choice. A builder that
accepted one answer would teach the opposite of what §3.4c says, so the "front a
different element" challenge enumerates every legal Vorfeld and asks for a
specific one.

The double-infinitive exception is implemented and tested in both directions: in
`…, weil ich habe arbeiten müssen` the finite verb is **not** last, and a learner
who has only memorised "verb goes last" gets it wrong.

### The ablaut cross-check caught real mis-filings (§3.4d)

`content/grammarCompile.ts` extracts the stem vowel of every principal part and
checks it against the pattern its class claims — the same independent-check
discipline as the cognate bracket markers and the minimal-pair classifier. It now
agrees **498/498**, and getting there found four genuine errors in the corpus:

- `fangen/hängen/anfangen/empfangen` were filed under `a–ie–a` but have a SHORT
  i (`fing`, not `*fieng`). They are now `a/ä–i–a`.
- `laufen/heißen/rufen/stoßen/anrufen` were in the same bucket but have no shared
  infinitive vowel at all — they are the old reduplicating class, now `x–ie–x`.
- `schmelzen` is `e–o–o`, not `e–a–o`.
- `lügen`/`betrügen` are `ü–o–o`. Filing them under `ie–o–o` would have been a
  lie: a learner applying that rule predicts the wrong stem.

The extractor itself had a bug worth remembering: **stripping suffixes is wrong,
because a strong preterite is not an infinitive.** `schien` is not `schi`+`en`
and `riet` is not `ri`+`et`, and doing that reported `scheinen` and `raten` as
broken when the content was fine. Peeling PREFIXES and taking the first vowel
cluster works, with a fallback that accepts the expected vowel anywhere in the
form — because prefix-stripping cannot tell the prefix `be-` in *bekommen* from
the stem `be-` in *beißen*.

### Particles are taught as speech acts, not meanings (§3.4e)

The drill plays the same sentence with and without the particle and asks **which
social situation fits** — because the propositional content is identical and only
the speaker changes. "Setz dich" and "Setz dich doch" request the same action;
one is an instruction and one is an invitation.

The compiler enforces that a "with" sentence actually contains its particle and
that the "without" sentence does not, which is the only way a minimal pair stays
minimal.

### Connectors are grouped by clause effect, never alphabetically (§3.4f)

The group IS the teaching claim, so the compiler rejects a connector listed in
two groups. What matters about `deshalb` is not its meaning but that it fills the
Vorfeld and pushes the subject behind the verb — which is why `deshalb ich gehe`
is the classic error and why `denn` and `weil` are in different groups despite
meaning the same thing.

## The SRS core and production (SPEC §3.7, §3.8)

### All six card kinds, none of them recognitive

`cloze` was the only kind until Phase 6. The other five differ only in how much
is given away — `produce` shows the English alone, `listen-write` shows nothing
at all, `build` scrambles the words — and every one of them is answered by
typing, saying or assembling. `modules/review/CardPrompt.tsx` dispatches on
`card.kind`; the grading path is identical for all of them, which is why `build`
writes its assembled string back into the answer rather than grading tiles.

The non-cloze kinds take the SENTENCE's `grammarTags` rather than one target's,
because producing a whole sentence from English genuinely does exercise
everything in it. That is the one place the "tag the target, not the sentence"
rule does not apply, and it is deliberate.

`build` is only generated for sentences of 3-9 words. Past that the drill stops
being about word order and becomes visual search.

### The interleave is provably correct now, not just usually right

The old greedy — "take the first card that does not collide" — **can fail even
when a valid arrangement exists**: it exhausts the small tag groups early and
strands the big one at the end. Choosing from the tag with the MOST cards
remaining is the standard fix and is optimal, so `interleave` now succeeds
whenever `canInterleave` says an arrangement exists at all.

`canInterleave` is exposed rather than hidden because a session drawn from a
single tag genuinely cannot be interleaved, and the honest answer there is "not
possible" — not a silently broken sequence. The guarantee is on the PRIMARY tag;
secondary tags are a tiebreak, because guaranteeing on every tag at once is
often impossible and failing on a secondary tag is far cheaper.

### The Weak Spot Gauntlet draws round-robin, not worst-first

Fifteen cards from the top-3 failing tags of the last 14 days. Cards are taken
one tag at a time rather than filling from the worst tag down — a session that
was 15 cards of one tag would be blocked practice, which is the exact thing the
interleave exists to prevent. Suspended cards are excluded: a leech is not
something you should be fighting.

### Leech reformulation replaces the sentence, not the gap

SPEC §3.8: fighting a broken card is wasted time. Auto-suspension at the lapse
threshold already existed; Phase 6 added the offer. The replacement must be a
**different sentence** — reformulating within the same one keeps whatever made it
unanswerable — and is preferred unseen. The leech is retired with its history
intact rather than deleted, because the evidence that a sentence does not work is
worth keeping.

### Nothing in production is machine-graded, and the UI says so

There is no model in this app, so Free Write shows a native-quality answer with
its structures named and asks the learner to tag their own errors from a
checklist. Those self-tags are written to the same `errors` table as everything
else, so what you flag changes what you get drilled on. Speak-a-Minute is scored
against the four Goethe descriptors by the learner. A fabricated score would be
worse than no score.

**Writing is kept forever.** SPEC §3.7 wants month 1 rereadable in month 4, and
that only works if nothing is discarded — so `writings` is append-only and
travels in the export.

### The session plan is built from measurements

`buildSessionPlan` reads the due count, the error log and the coverage meter, and
sizes each segment from what it finds: review minutes scale with the backlog, the
grammar segment is chosen by routing the worst tag, the reader text is whichever
is closest to the i+1 band. Every segment carries a `because` string, so the plan
can always say why it contains what it contains.

`PlanBar` renders above every route so moving between segments never means going
"back" — the brief's "decisions are where study time dies" is the whole design
constraint.

## Diagnostics (SPEC §3.9)

### Every figure is measured, and the estimate says what it is not

`srs/report.ts` derives everything from the review log, the error log and the
lexeme table. The CEFR estimate is the one number resting on an assumption — the
lexeme-per-level thresholds are conventional teaching figures — so the caveat is
printed **on the card**, not in a footnote: *a floor, not a certificate.*

Two rules the heatmap depends on:

- **Below four attempts a cell stays grey.** An untested skill is unknown, and
  colouring it green because one answer happened to be right is an invention.
- **The estimate is held back by the weaker half.** 4,000 words with no case
  control is not B2, and neither is perfect grammar over 600 words, so `progress`
  is the *minimum* of vocabulary and skill mastery.

**Exactly one recommendation.** The checks are ordered by damage: leeches you
keep fighting waste more time than a weak skill, which wastes more than a thin
habit. A list of five things to work on is a list of five things not done.

### Mock exams are the one place recognition is honest

Reading and listening are multiple choice because the real exam is, and the skill
being rehearsed is comprehension under time pressure rather than production.
Writing and speaking are not machine-graded for the same reason nothing else in
the app is — they get a model answer with its band descriptors named instead.

`content/examCompile.ts` checks that every `answer` indexes into its own
`options` and that no two options are identical. **An exam whose key is off by
one teaches the wrong answer with the full authority of an exam**, which is worse
than having no exam.

The four sets are original items written to the Goethe/telc task types and
timings. They are not reproductions of any published paper, and the UI says so.

### Offline was verified by killing the server

43 precached entries, service worker active. The check was: build, serve, load,
`pkill vite preview`, confirm the port refuses connections, reload. The app came
up fully — including a lazy-loaded route chunk, which is the combination that
would break if precaching and code splitting disagreed.

### Performance

Route-level `React.lazy` for everything except the dashboard and the review
runner, which are the daily path and would feel a spinner every day. Production
boot is **55 ms warm, 148 ms cold**; lazy chunks resolve in ~2 ms from the
service worker. The content JSON is still in the main bundle — splitting it would
mean making every loader async for a parse cost that measures in tens of
milliseconds on an offline app, which is optimising the wrong thing.

## UI conventions

**Colour is a scarce resource.** The shell is monochrome. Colour is spent on
exactly two things:

- **Gender: der = blue, die = red, das = green.** Never violated. It appears
  *only inside a `GenderChip`*, which carries three redundant cues — hue, shape
  (■ ● ▲) and letter (M F N) — so nothing depends on colour vision.
- **Verdicts:** emerald / amber / rose, always with a glyph (✓ ≈ ✕) and a word
  ("Correct" / "Almost" / "Not yet").

Keeping gender hues inside chips is what stops "green = das" colliding with
"green = correct". If that ever feels ambiguous in practice, change the verdict
palette, not the gender palette.

**Keyboard.** `Enter` submits, then `1-4` grade (`Enter` is the fast path for
Good), `Space` replays audio, `Esc` exits, `Ctrl/Cmd-K` opens the palette.

> **A keypress must have exactly one handler.** Enter was originally handled both
> in `AnswerInput` and in the session's global hotkey map. React flushes a
> discrete event's state update synchronously *before* the event finishes
> bubbling to `window`, so one press submitted and then immediately graded — the
> learner never saw the feedback, which is the entire point of the card. Enter is
> now owned solely by the hotkey map in `SessionRunner`. There is also a 250 ms
> guard after the reveal before a keyboard grade is accepted, and `useHotkeys`
> ignores `event.repeat`.

**Umlaut auto-conversion** (`components/AnswerInput.tsx`): typing `ae/oe/ue/ss`
converts, Backspace immediately after undoes it. Two guards: it only fires on a
single typed character (never on paste), and `ue` is not converted after
`a/e/o/q` so Bauer, Feuer, neue and Quelle are typeable. **`ss` → `ß` is a
separate setting** because `ss` is a legitimate digraph in essen, Wasser, dass,
Fluss, müssen. It defaults to on per the brief; the toggle exists because the
undo tax is real.

---

## What is deliberately not built yet

- **The official Goethe B2 wordlist.** It is not redistributable, so `npm run
  stats` measures against a reference list assembled from this repo's own content
  and **says so on every run**. Drop the real list at
  `content/wordlists/goethe-b2.json` and the script uses it automatically. The
  absolute gap it reports — currently 3,203 lexemes short of 4,000 — does not
  depend on which list is used.
- **SPEC §4's full content volumes.** 62 sentences against 2,500, 797 lexemes
  against 3,000, 12 reader texts against 30. Everything is authored to be
  extended by hand; `content/AUTHORING.md` is the guide, and `npm run stats`
  names the highest-value additions in frequency order.

- **Konjunktiv I** (SPEC §3.4d). The other four verb systems are built; reported
  speech is recognition-level for B2 and was the one item of Phase 5 left out —
  see the report rather than assuming it is hidden somewhere.
- SPEC §4's full 3,000-lexeme frequency list. `content/lexicon.json` now exists
  with 755 entries, but it was sized to the demand of the 12 reader texts, not
  to §4. Until it is a real frequency list the Cognate Estimator still talks
  about this deck rather than about German.
- Light mode. Dark-only, as specified. The palette is in `tailwind.config.js`.
- `framer-motion` arrived with the compound splitter, as planned, and is used in
  exactly one place: the parts sliding apart. It honours `prefers-reduced-motion`.

## Content status

`sentences.json` — 60 sentences → 92 cloze cards, covering **all 24 sentence
skill tags**.

`cognates.json` — **454 pairs, 68 false friends, all 12 rules** from the SPEC
§3.2 table. Per-rule counts: t-s 60, p-f 42, k-ch 22, d-t 52, th-d 43, v-b 30,
y-g 14, ly-lich 46, tion 50, ity-itaet 35, ism-ismus 26, y-ie 34.

y→g and k→ch are the thin ones, and deliberately so: they are genuinely small
classes in the language. `MIN_PAIRS_PER_RULE` is 12 rather than higher because
padding them with dubious etymologies would teach noise. Anything where the rule
alone does not get you to the answer is marked `confidence: "partial"` with a
note saying what else happened.

`genderRules.json` — **49 rules**: 17 der, 18 die, 14 das. `reliability` figures
are rounded conventional teaching numbers, not corpus counts, and SCHEMA.md says
so on the page where someone might be tempted to trust them.

`morphology.json` — **342 compounds** (57% at B1/B2) and **168 prefix verbs**
across all 17 prefixes from the SPEC table, over a 20-stem matrix axis. Nine
stress minimal pairs cover über-, um- and durch-.

`lexicon.json` — **797 lexemes**, frequency-ordered. Sized to the 12 reader
texts, not to SPEC §4's 3,000.

`readers/*.json` — **12 texts, 4751 words** (4 A2 · 4 B1 · 4 B2, each 302-500
words), 60 German comprehension questions, 12 model summaries and **605 glossary
entries**. Topics are adult by design, per the brief: the Deutschlandticket, why
German compounds run long, Schrebergärten, the sleep-and-memory literature, the
end of coal, dialect loss, and two short pieces of fiction. Mean dictionary
coverage 98.6%, every text ≥97%.

`minimalPairs.json` — **57 pairs over 6 contrasts** (vowel length 12, umlaut 12,
ch-Laut 10, final devoicing 8, ei/eu 8, r-vocalisation 7), covering all five
`pron.*` tags. Homophone pairs are marked `homophone: true` so the drill can say
there is nothing to hear.

`verbs.json` — **198 strong verbs over 13 ablaut classes**, 20 dative verbs, 84
verb+preposition valency pairs, 15 real Konjunktiv II forms, and the semantic
haben/sein rule. The classifier agrees with every filed class, 498/498.

`grammar/wechsel.json` — 9 two-way prepositions, 5 verb pairs, 10 objects × 8
containers for the sandbox, plus the two fixed-case preposition lists.

`particles.json` — **13 modal particles × 4 minimal pairs** (52), each with the
social situation it fits and two distractors.

`connectors.json` — **45 connectors over 4 clause effects** (verb-final 18,
position-0 5, position-1 14, two-part 8).

`nominalisation.json` — **60 Nominalstil ↔ Verbalstil pairs**, drilled both ways.

Skill tags are owned by exactly one content file, and each coverage report is
scoped to its owner (`SENTENCE_TAGS`, `COGNATE_TAGS`, `WORD_FACTORY_TAGS` in
`src/types.ts`).

43 sentences are A2; 17 are marked B1. Covering every skill tag at strictly A2 is
not possible — Konjunktiv II, passive, genitive prepositions and Nominalisierung
are B1 by definition. They are labelled honestly rather than mislabelled A2.

---

## Testing

601 tests. The two files that matter most are `engine/grader.test.ts` and
`srs/fsrs.test.ts`, because a silent bug in either costs weeks of study time
before it is noticed.

Things worth keeping in the suite:

- `fsrs.test.ts` asserts a **strict inequality** between intervals at retention
  0.80 vs 0.95. If `request_retention` were ever dropped on the floor, a
  weaker assertion would pass.
- `compile.test.ts` compiles **the content that actually ships** and asserts zero
  errors, zero warnings, full tag coverage, and that every cloze offset slices
  back to its own text.
- `seed.test.ts` asserts that re-seeding **never** touches an existing card's
  FSRS state.
- `transfer.test.ts` asserts dates come back as `Date` objects. A string `due`
  compares as never-due and would silently stall the scheduler. It also asserts a
  **schema-v1 export still imports**, since v1 files have no `drillLog`.
- `cognateCompile.test.ts` compiles the shipped corpus and asserts zero errors,
  zero warnings, 400+ pairs, 60+ false friends, and that every noun — and only
  nouns — carries a gender.
- `drillLog.test.ts` pins the estimator's honesty: it must claim nothing without
  evidence, must exclude already-drilled items, and must never claim more than
  the corpus contains. It also pins that per-rule and per-word accuracy stay
  separate.
- `gender.test.ts` asserts the engine predicts **every example and every
  exception in its own rule set**. A rule that cannot get its own examples right
  would teach a lie in the drill.
- `morphology.test.ts` asserts every compound reassembles from its own parts, and
  that the gender engine agrees with the corpus wherever the rules can decide.
- `pronunciation.test.ts` pins what the classifier **refuses** to name as much as
  what it names: a plainly different word must return `null`, or dictation sends
  the learner to drill a sound they never got wrong. It also asserts the shipped
  minimal pairs compile with zero warnings and that the classifier agrees with
  every authored contrast.
- `lexemes.test.ts` pins that a re-baseline never overwrites a hand-marked lemma
  (a guess must not overwrite evidence) and that `seed()` does not suspend mined
  cards — a bug that would have been silent for weeks.
- `transfer.test.ts` also asserts a recording survives base64 with its high bytes
  intact, and that mined sentences export while seeded ones do not.
- `declension.test.ts` asserts the one-signal invariant over **all 48 cells** —
  exactly one slot carries the signal, always — and pins the fourteen real noun
  phrases a learner would actually meet, including `guten Weines`, where the noun
  carries the signal rather than the adjective.
- `wordOrder.test.ts` pins the double-infinitive exception in both directions,
  and asserts every violation names a mechanism rather than saying "wrong".
- `wechsel.test.ts` asserts the ablaut cross-check finds **zero** mismatches over
  the shipped 198 verbs, and pins the stem-vowel extractor against the trap that
  broke it: a strong preterite is not an infinitive, so `schien` must not be read
  as `schi`+`en`.
- `gauntlet.test.ts` pins the interleave against the case the old greedy got
  wrong — a dominant tag that only just fits — and asserts it succeeds on forty
  random shuffles of a hard-but-possible set. It also pins that a reformulation
  is never drawn from the same sentence as the leech it replaces.
- `report.test.ts` asserts the report invents nothing on an empty database, that
  a barely-attempted tag stays grey rather than being coloured on one lucky
  answer, and that the CEFR estimate is held back by the weaker of vocabulary and
  skill. It also holds the **full export/import round trip** over all eleven
  tables, including a drill attempt from every module — a stale enum there would
  silently lose the newest module's history.
- `productionCompile.test.ts` asserts every model answer meets its own word
  floor (this caught five of mine), and that a transform's target actually shows
  the operation it claims.
- `lemma.test.ts` pins the sentence splitter against both German dot traps
  ("z. B." and "am 3. Oktober" must not split; "Im Jahr 1919." must), and pins
  that the lemmatiser flags what it cannot place rather than guessing — a
  stemmer that quietly invents a lemma inflates the coverage meter, which is
  the one number the module's whole text-selection logic rests on.

## House style

- TypeScript strict, plus `noUncheckedIndexedAccess` and `noUnusedLocals`. The
  index-access rule is on precisely because the grader and the diff are full of
  DP loops where an off-by-one is silent.
- Comments explain *why*, especially where an ordering or a guard is load-bearing.
  Do not remove the ones that explain a bug that was already found once.
- No `any`. No `as` casts except at the ts-fsrs boundary in `srs/fsrs.ts`.
