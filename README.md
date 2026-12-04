# Sprachwerk

An A2→B2 German acquisition engine. Local-first, offline, no backend, no
accounts, no telemetry, no network calls at runtime. Your progress is a database
on your own machine, backed up automatically to a folder you choose — put that
folder in iCloud Drive or Dropbox and it follows you to your other machines,
still with no server and no account.

## Try it

**[Open it in your browser →](https://themodelstudent.github.io/sprachwerk/)**  Nothing to install. Works on any machine.

**[Download the macOS app →](https://github.com/TheModelStudent/sprachwerk/releases/latest)**  2 MB, runs offline.

> On first launch macOS will say it cannot verify the developer, because the app is signed but not notarized through Apple's paid Developer Program. **Right-click the app → Open → Open.** Once only.

Built to the spec in [`01_WEBSITE_SPEC.md`](01_WEBSITE_SPEC.md). The
architecture and the reasoning behind each decision are in
[`ARCHITECTURE.md`](ARCHITECTURE.md).

## The thesis

German is roughly 80% **derivable** and 20% memorizable, and most courses invert
that ratio. Every feature here tries to make structure visible and generative
rather than asking you to memorize items:

- Compounds decompose, and the head is last and carries the gender.
- Prefix verbs are one stem plus a learnable operator.
- English cognates fall out of twelve regular sound shifts.
- Adjective endings are **one** rule — the noun phrase signals gender and case
  exactly once — not a 48-cell table.
- Case is a question the verb or preposition asks, so it is learned attached to
  the verb.
- Strong verbs are a dozen ablaut classes, not 200 facts.

Three rules follow from that, and they constrain the whole codebase:

1. **Sentences, not word pairs.** A card is always a sentence with a gap.
2. **Production, not recognition.** Typed, spoken, or built from tiles. There is
   no multiple choice anywhere except the ear-training minimal-pairs drill,
   where discrimination *is* the skill.
3. **The error log decides what you drill**, never a fixed syllabus.

## Run it

```bash
npm install
npm run dev
```

Then open http://localhost:5173.

### As a macOS app

```bash
npm run app
```

Produces `dist-mac/Sprachwerk.app` — drag it to `/Applications`. One Swift file
around a `WKWebView`; no Electron, no Rust, no extra npm packages. Needs only
macOS and the Xcode Command Line Tools. Details and the design constraints are
in [`macos/README.md`](macos/README.md).

## Commands

| | |
|---|---|
| `npm run dev` | dev server |
| `npm run check` | validate content + typecheck + tests |
| `npm run validate:content` | zod-validate `/content`, with skill-tag coverage |
| `npm test` | vitest (607 tests) |
| `npm run build` | typecheck, production build, service worker |
| `npm run app` | build the macOS app |
| `npm run stats` | lexicon coverage and the highest-value words to add next |

## What's built

**Heute** — a one-button session plan assembled from what is actually due, what
you are measurably worst at, and which reader text sits at the right coverage.
Every segment says why it is there.

**Review** — six card kinds (`cloze`, `produce`, `speak`, `listen-write`,
`build`, `transform`), none of them recognitive. The queue provably never puts
two cards with the same primary skill tag back to back.

**Cognate Bridge** — twelve sound-law rule cards, 454 word pairs, 68 false
friends. Guess the German from an English word you have never seen in German,
the reverse, and a false-friend minefield. The decoding estimator counts; it
does not extrapolate.

**Word Factory** — 49 gender rules with a per-rule mastery grid, 342 compounds
that split apart on screen, and a 17×20 prefix matrix including the stress pairs
(ÜBERsetzen vs überSETZen). Seven drills, from the 2-second Gender Reflex to a
listening drill where the separable prefix only arrives on the last word.

**Reader** — 12 texts (4,751 words, A2–B2), a 797-lexeme core lexicon plus
per-text glossaries giving 98.6% mean dictionary coverage, a live coverage
meter, click-to-gloss, one-key sentence mining, comprehension questions and
paste-import for your own texts.

**Ear and mouth** — dictation with character-level diffing, 57 minimal pairs
over six contrasts, shadowing with recording and a "Then vs Now" comparison, and
pronunciation checking that shows which sounds came back but refuses to invent a
score.

**Grammar Lab** — a drag-and-drop Wechselpräposition sandbox where the case
falls out of the physical action, the one-signal adjective engine, the Case
Machine, a word-order builder that draws the Satzklammer as a literal bracket,
198 strong verbs over 13 ablaut classes, 13 modal particles taught as speech
acts, 45 connectors grouped by clause effect, and 60 Nominalstil ↔ Verbalstil
pairs. **No declension table is ever the primary teaching device.**

**Produce** — Free Write against a native-quality model answer, Speak-a-Minute
scored on the Goethe descriptors, a Transform Gym and a Chunk Builder.

**Report** — measured retention, a skill-tag heatmap that stays grey below four
attempts rather than colouring on one lucky answer, an honest CEFR estimate held
back by the weaker of vocabulary and grammar, four mock exam sets, and exactly
one recommendation for the coming week.

Every drill in every module feeds the same error log.

## Keyboard

| | |
|---|---|
| `Enter` | submit, then grade as Good |
| `1` `2` `3` `4` | Again / Hard / Good / Easy |
| `Space` | hear the sentence |
| `Esc` | leave the session |
| `Ctrl`/`Cmd` `K` | command palette |

In any answer field, typing `ae` `oe` `ue` `ss` becomes `ä` `ö` `ü` `ß`.
Backspace immediately after undoes it.

## Your progress

It lives in IndexedDB on the machine you study on. Two things protect it, and
the app is honest about both rather than assuming either:

- **Persistence.** Browsers treat site storage as evictable by default, and
  Safari deletes it after seven days without a visit. The app asks for
  persistent storage at boot and Settings reports the answer, including when the
  browser refuses — which it often does. The macOS app is not subject to this at
  all; its data is in its own container.
- **A backup folder.** Pick one in Settings and your whole progress is written
  there as a single JSON file a couple of minutes after you stop studying. Point
  it at iCloud Drive, Dropbox or Google Drive and your progress reaches your
  other machines as a side effect of a drive that already syncs.

The backup never overwrites a copy holding work the writing machine does not
have, so pointing a fresh install at an established folder offers to restore
rather than quietly destroying four months of work. It also refuses to write
anything at all before the first session, because a cloud folder on a new
machine may not have synced down yet and an empty backup would be carried over
the real one. The previous backup is always kept alongside the current one.

Where each side holds something the other lacks, it says so and calls it
diverged rather than offering a winner — nothing can merge them, and whichever
you pick, the other side goes.

This is backup and restore, not sync. The folder holds one file; studying on two
machines in the same period means one of them wins. Settings says so.

Verified end to end in the macOS app. In Chrome and Edge it uses the File
System Access API and the code path is feature-detected but has not been
exercised on a real browser yet — if Settings offers you a folder, it is
available; if it says the browser cannot write to one, the manual export is
still it. Safari and Firefox have no way for a page to write to a folder at all.

## Where things are

- **`content/`** — the entire curriculum as hand-editable JSON. Format and
  editing rules: [`content/SCHEMA.md`](content/SCHEMA.md). How to add your own:
  [`content/AUTHORING.md`](content/AUTHORING.md).
- **`src/engine/grader.ts`** — diff-based grading and error classification.
- **`src/engine/declension.ts`** — the one-signal adjective model, all 48 cells
  generated from a single predicate.
- **`src/engine/wordOrder.ts`** — the topological field model.
- **`src/engine/lemma.ts`** — a lemmatiser that proposes candidates and lets the
  lexicon decide, rather than trying to be right on its own.
- **`src/srs/fsrs.ts`** — the only file that imports `ts-fsrs`.
- **`src/srs/errorLog.ts`** — the error log that decides what gets drilled.
- **`src/db/backup.ts`** — when a backup happens and when it must not.
- **`src/db/persist.ts`** — whether the browser may delete your progress.
- **`macos/Sprachwerk.swift`** — the entire macOS wrapper.

## Editing content

Edit any file in `content/`, bump its `version`, then:

```bash
npm run validate:content
```

New cloze targets become new cards on the next load. Existing cards keep their
review history — seeding never overwrites a card that already exists. If you use
the macOS app, rerun `npm run app`, since content is compiled into the bundle.

Content is checked against itself wherever it can be. The gender engine is run
over every compound and compared with the authored gender; the ablaut classifier
re-derives the stem vowel of all 498 principal parts; the pronunciation
classifier re-derives every minimal pair's contrast. Each of those cross-checks
caught real errors in the corpus the first time it ran.

## Honest gaps

- **Content volume.** 60 sentences against the spec's 2,500, 797 lexemes against
  3,000, 12 reader texts against 30. Every engine and validator is finished; the
  corpus is meant to be grown by hand. `npm run stats` names the highest-value
  additions in frequency order.
- **Konjunktiv I** is not built. The other four verb systems are.
- **The official Goethe B2 wordlist** is not redistributable, so `npm run stats`
  measures against a reference list assembled from this repo's own content, and
  says so on every run.

## Licence

MIT — see [`LICENSE`](LICENSE).
