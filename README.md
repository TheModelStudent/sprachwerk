# Sprachwerk

I live in Germany, and when I started this my German was only A2. I wanted to get to B2 in about four months. Most courses and apps teach German as long lists to memorise, a word, its article, its plural, then the next word. But a lot of German isn't random. Most of it follows rules. The last part of a long word decides its gender, and plenty of English words turn into German ones through a few regular sound changes, so water becomes Wasser and ship becomes Schiff. Once you know the rules you can work out words you've never seen. So I built Sprachwerk around that idea.

It's a German learning app for the stretch from A2 to B2, and it runs completely on your own machine. There's no account, no server and no tracking, and after the first load it works offline. Apart from the ear training and the mock exams, nothing in it is multiple choice. You type the answer, say it out loud or build it from tiles, and the app sorts every mistake by what kind of mistake it was. Those mistakes decide what you practise next.

## Try it

- **[Open it in your browser](https://themodelstudent.github.io/sprachwerk/)**. There's nothing to install, and it works on Windows and Linux as well.
- **[Download the macOS app](https://github.com/TheModelStudent/sprachwerk/releases/latest)**. It's about 2 MB and runs offline.

> The first time you open the Mac app, macOS will say it can't verify the developer. That's because the app is signed but not notarized through Apple's paid Developer Program. Right-click the app, choose Open, then Open again. You only have to do this once.

## The idea behind it

I think of German as roughly 80% things you can work out and 20% things you simply have to memorise, and most courses treat it the other way round. Every part of Sprachwerk tries to show you the rule underneath, so you can build the words yourself.

| What you'd usually memorise | The rule Sprachwerk teaches instead |
|---|---|
| The article of every long word | The last part of a compound decides its gender. *die Hand* + *der Schuh* = **der** Handschuh (glove). |
| Thousands of separate vocabulary pairs | English and German split along regular sound changes. t→s gives water/**Wasser**, p→f gives ship/**Schiff**, k→ch gives make/**machen**. |
| *verstehen, bestehen, entstehen, aufstehen* as four new words | One stem, *stehen*, plus a prefix that changes the meaning in a predictable way. |
| A 48-cell table of adjective endings | One rule: a German noun phrase shows its gender and case exactly once. |
| Case tables | Case belongs to the verb or preposition. *helfen* always takes the dative, so you learn it as part of *helfen*. |
| 200 irregular verbs | 13 vowel patterns (called ablaut classes). *trinken, trank, getrunken* and *singen, sang, gesungen* follow the same one. |

Three rules follow from that, and the whole codebase sticks to them:

1. **Sentences, not word pairs.** Every card is a full sentence with a gap in it.
2. **Production, not recognition.** You type the answer, say it or build it from tiles. The one place with multiple choice is the ear training with minimal pairs (two words that differ by a single sound, like *Miete* and *Mitte*), because hearing that difference is the skill being trained. The mock exams use it for reading and listening too, since the real exam does.
3. **The error log decides what you drill.** What comes next depends on the mistakes you make, so there's no fixed syllabus to follow.

## How it finds out what you're bad at

When you answer a card, the grader compares your answer with the right one word by word. It gives one of three verdicts (correct, almost, or not yet), and for a wrong answer it also works out the shape of the mistake. There are six shapes: a wrong ending, the wrong gender, the wrong word, a spelling slip like a missing umlaut, words in the wrong order, or something left out. It pairs that shape with the grammar point the gap was testing, and that pair goes into the error log, which every other part of the app reads from.

I ran the grader on four answers. This is what it printed:

```text
you wrote  auf dem   (answer: auf den)
verdict    near-miss · ending
feedback   Almost — you wrote »dem«, the ending should be »den« (masculine/plural accusative/dative) — because wohin? — there is motion into a new place, so the two-way preposition takes the accusative.

you wrote  Madchen   (answer: Mädchen)
verdict    near-miss · spelling
feedback   Almost — the umlaut. You wrote »Madchen«, it's »Mädchen«. Type ae/oe/ue and the field converts for you.

you wrote  Muenchen   (answer: München)
verdict    correct
feedback   Correct.
           Counted correct — ae/oe/ue/ss are accepted for ä/ö/ü/ß. Written: »München«.

you wrote  getreffen   (answer: getroffen)
verdict    near-miss · ending
feedback   Almost — you wrote »getreffen«, the form is »getroffen« — because strong verbs are ~7 vowel patterns, not 200 exceptions — learn the class and the siblings come free.
```

*den* against *dem* is the most common mistake people make with these prepositions, and a simple checker would call it a gender mistake, because *den* can also be a plural dative. In a real sentence the noun's gender is already fixed, so the grader calls it a case mistake, which sends you to practise the right thing. Typing *ae, oe, ue* or *ss* always counts as correct, but leaving the umlaut off completely is only "almost".

Every answer, right or wrong, also goes to the scheduler. It uses FSRS, a spaced repetition algorithm (the same kind modern Anki uses), which decides when you see a card again so that it comes back just before you'd forget it.

```mermaid
flowchart LR
    A["You type, say or build<br/>a sentence"] --> B["Grader"]
    B --> C["FSRS scheduler<br/>decides when you see it again"]
    B -- "almost / not yet" --> D["Error log<br/>shape of the mistake + grammar point"]
    D --> E["Your weakest skills<br/>over the last 14 days"]
    E --> F["Today's plan"]
    E --> G["Weak Spot Gauntlet"]
    E --> H["Weekly report"]
    C --> F
    F --> A
    G --> A
```

A mistake is logged only against the grammar point the gap tests. A sentence might use five grammar points while the gap tests one, and logging all five would send you to drill things you got right. Every drill in every module writes to this same log, including the writing checklist I describe further down.

## A day with it

The rule I set for myself in my [learning plan](00_LEARNING_PLAN.md) was to decide nothing at study time, because that's where study hours get lost. So the Heute ("today") page builds the whole session with one button, from what's in your database, and every part of it says why it's there.

| Part | Time | How it's chosen |
|---|---|---|
| Due reviews | 10 to 35 min | About six cards a minute, sized to how many are due or new |
| Your weakest skill | 15 min | The grammar point with the most measured errors, opened in the module that trains it |
| Weak Spot Gauntlet | 10 min | 15 cards from your three weakest skills of the last 14 days, taken one skill at a time |
| Reading | 20 min | The text closest to the right level for you, where you know most of the words but not all |
| Shadowing | 10 min | Speaking along with sentences you've already met that day |
| Writing | 15 min | The day's prompt, with a model answer to compare against |

The two weak spot parts only show up once the app has errors to go on. The plan stays at the top of every page, so moving to the next part never means going back to a menu.

In the review queue, two cards that test the same skill never come straight after each other, as long as the day's cards make that possible. Mixing topics like this (interleaving) makes you work out which rule applies each time, instead of repeating the same move ten times in a row.

## What's inside

| Module | What you do there | How much is in it |
|---|---|---|
| Review | Six kinds of card | 62 sentences, 94 gap cards |
| Cognate Bridge | Decode German words from English | 12 rules, 454 word pairs, 68 false friends |
| Word Factory | Gender, compounds, prefix verbs | 49 gender rules, 342 compounds, 168 prefix verbs |
| Reader | Read real texts with help | 12 texts, 4,751 words, a 797 word core lexicon |
| Ear and mouth | Dictation, minimal pairs, shadowing | 57 minimal pairs over 6 sound contrasts |
| Grammar Lab | Play with the grammar directly | 198 strong verbs, 13 particles, 45 connectors, 60 style pairs |
| Produce | Write and speak | 8 writing prompts, 15 speaking prompts, 201 transforms, 120 phrases |
| Report | See where you stand | Retention, a skill heatmap, a level estimate, 4 mock exams |

### Review

There are six kinds of card. You answer every one of them yourself, and they differ only in how much they give away.

| Card | What you get | What you do |
|---|---|---|
| cloze | the sentence with one gap | fill in the gap |
| produce | only the English | write the whole German sentence |
| listen-write | the audio, with nothing on screen | type what you heard |
| speak | the English | say the German sentence out loud |
| build | the words, scrambled | put them in the right order |
| transform | a sentence and a change to make | rewrite it, for example from active to passive |

Build cards only come from sentences of three to nine words. Past that, the drill stops being about word order and turns into searching for the next tile.

### Cognate Bridge

Twelve rule cards: six sound changes (t→s, p→f, k→ch, d→t, th→d, v→b) and six suffix maps, like *-tion* staying *-tion* and always taking *die*, or *-ity* becoming *-ität*. You guess the German from an English word you've never seen in German, go the other way, and work through a "minefield" of false friends like *Gift* (poison) and *bekommen* (to receive). The count of words you can now decode only includes words you got right.

```mermaid
xychart-beta
    title "Word pairs per rule in the Cognate Bridge"
    x-axis ["t→s", "p→f", "k→ch", "d→t", "th→d", "v→b", "y→g", "-ly", "-tion", "-ity", "-ism", "-y"]
    y-axis "pairs" 0 --> 65
    bar [60, 42, 22, 52, 43, 30, 14, 46, 50, 35, 26, 34]
```

y→g and k→ch are small on purpose. They're small groups in the language itself, and padding them with word histories I'm not sure about would teach things that aren't true.

### Word Factory

49 gender rules with a grid that shows how well you know each one, 342 compounds that slide apart on screen into their parts, and a 17 × 20 grid of prefixes and verb stems. It includes the pairs where only the stress changes the meaning: *ÜBERsetzen* means to ferry across and *überSETZen* means to translate. There are seven drills, from the Gender Reflex, where you get two seconds to pick der, die or das, to a listening drill where the separable prefix only arrives with the last word of the sentence, the way it does when people speak.

Gender has its own colours everywhere in the app: der is blue, die is red, das is green. Each also has a shape and a letter, so nothing depends on seeing colour.

### Reader

12 texts from A2 to B2 on grown-up topics: the Deutschlandticket, why German compounds run so long, Schrebergärten, sleep and memory, the end of coal, dialects dying out, and two short stories. Click any word to see what it means. Between the core lexicon and a glossary for each text, 98.6% of the words in an average text can be looked up. A coverage meter shows how much of a text you already know, one key turns a sentence into a new card, and each text has comprehension questions. You can paste in your own texts as well.

There are four ways to read: normal, gist (no translations until you reveal them), audio first (you hear a paragraph before you see it), and audio with text, where each word lights up as it's spoken.

### Ear and mouth

Dictation marks exactly which letters you got wrong and tags the sound you missed. The 57 minimal pairs cover six contrasts: long against short vowels, umlauts, the two ch sounds, final devoicing (a *d* at the end of a word sounds like *t*), *ei* against *eu*, and the vocalised r. Shadowing means speaking along with a recording, and the app records you so you can compare an old take with a new one ("Then vs Now"). It also draws sentence stress and glottal stops on the sentence itself.

Pronunciation checking uses the browser's speech recognition. That's trained on fluent native speakers and corrects towards real words without telling you, so the app shows which sounds came back and doesn't make up a score.

### Grammar Lab

No declension table is ever the first thing you're shown here. The two reference tables that exist sit behind a click inside their own drill.

The two-way prepositions (Wechselpräpositionen like *in, auf, unter*) take the accusative when something moves somewhere and the dative when it's already there. The sandbox turns that into dragging. Drag a book into a box and *Ich lege das Buch in die Schachtel* writes itself. Click the book where it lies and you get *Das Buch liegt in der Schachtel*. The only thing that changed is *die* against *der*, and it changed because something moved.

The adjective engine is built on one rule: a noun phrase shows its gender and case once. If something else in the phrase already shows them, the adjective stays lazy. If nothing does, the adjective has to show it.

| Phrase | What shows gender and case | Adjective ending |
|---|---|---|
| **der** gute Wein | the article *der* | lazy *-e* |
| ein gut**er** Wein | *ein* shows nothing here, so the adjective does | *-er* |
| gut**er** Wein | there's no article, so the adjective does | *-er* |
| des guten Wein**es** | the noun's own *-es* | lazy *-en* |

The word order builder draws the Satzklammer (the sentence bracket) as an actual bracket under the words. Once you see the verb split around the middle of the sentence, the verb in second place, the separable prefix at the end and the verb at the end of a *weil* clause all follow from the same picture.

| Before the verb | Verb, part 1 | Middle | Verb, part 2 |
|---|---|---|---|
| Ich | **stehe** | jeden Morgen um sechs Uhr | **auf**. |
| Gestern | **habe** | ich lange | **gearbeitet**. |

Every mistake in the builder gets a reason, like "*morgen* is temporal and belongs before *nach Berlin*, which is local". German lets you choose what goes first depending on what you want to stress, so the builder knows every correct way to start a sentence, and one challenge asks you to put a particular part first.

The rest of the lab: the Case Machine, which always shows a verb together with its case (you learn *warten auf* + accusative as one thing), 198 strong verbs in 13 vowel patterns, 13 modal particles like *doch, mal* and *halt* taught by the situation they fit in a conversation, 45 connectors grouped by what they do to word order, and 60 pairs of Nominalstil and Verbalstil (the noun-heavy written style next to the way you'd say the same thing with verbs).

### Produce

Free Write gives you a prompt and, once you're done, a native-level model answer with its structures named. You tag your own mistakes from a checklist, and those tags go into the same error log as everything else, so what you flag changes what you're drilled on. Speak-a-Minute has you talk for a minute and rate yourself on the four criteria the Goethe exam uses. The Transform Gym has 201 items: active to passive and back, *weil* to *deshalb*, Präteritum to Perfekt, polite Konjunktiv II, direct to indirect speech, and the Nominalstil pairs. The Chunk Builder has 120 ready-made phrases like *Es kommt darauf an, ob …* and *Meiner Meinung nach …*, learned as whole units because that's how fluent speakers use them.

There's no AI model inside the app, so nothing you write or say is graded by a machine, and the app tells you that. I'd rather have no score than a made-up one. Everything you write is kept, so in month four you can go back and read what you wrote in month one.

### Report

The report shows how much you retain, and a heatmap of every skill. A cell stays grey until you've tried that skill four times, because one lucky answer shouldn't turn it green. The CEFR level estimate (A1 to C2, the European scale) is held back by whichever is weaker, your vocabulary or your grammar, since 4,000 words with no control of case isn't B2. There are four mock exam sets, two at B1 and two at B2, written to the Goethe and telc task types. It also gives you exactly one recommendation for the coming week, picked by what's costing you the most study time.

## How it's built

It's a React and TypeScript app built with Vite and Tailwind. The data lives in IndexedDB (the database built into every browser) through Dexie, the scheduling comes from ts-fsrs, and zod checks the content. It's local-first, which means your data lives on your own machine and the app never needs a server.

```mermaid
flowchart TB
    subgraph content["content/ : the whole curriculum as JSON"]
        J["sentences, cognates, verbs,<br/>reader texts, mock exams ..."]
    end
    Z["zod schemas<br/>check it at build time and at every start"]
    subgraph src["src/"]
        M["modules/<br/>Heute, Review, Reader, Grammar Lab ..."]
        E["engine/<br/>grader, declension, word order,<br/>gender, lemmatiser, pronunciation"]
        S["srs/<br/>FSRS scheduler, queue,<br/>error log, report"]
        D[("db/<br/>IndexedDB through Dexie")]
    end
    B["Backup folder<br/>one JSON file"]
    J --> Z --> M
    M <--> E
    M <--> S
    S <--> D
    D --> B
```

The same code becomes two things:

```mermaid
flowchart LR
    V["vite build"] --> W["Web build<br/>with a service worker"] --> P["GitHub Pages<br/>works offline after the first load"]
    V --> A["App build<br/>no service worker"] --> X["Sprachwerk.app<br/>one Swift file around a WKWebView"]
```

Every push to `main` builds the web version and publishes it to GitHub Pages. The service worker (a small script the browser keeps) caches every file, which is why it keeps working without a connection. The Mac app is one Swift file that puts the exact same build in a native window, about 2 MB, with no Electron. It serves the app from its own `sprachwerk://app` address instead of `file://`, because WebKit gives `file://` pages no real origin (the address a browser files your data under), and IndexedDB doesn't work without one. That address and the app's bundle id can never change, since your data is stored under them. Changing either would look exactly like a fresh install.

A few rules I keep in the code:

- Only `src/srs/fsrs.ts` imports `ts-fsrs`, so swapping the scheduler would mean rewriting one file.
- There's no German in `src/`. The words and sentences live in `content/` and the code lives in `src/`. The one exception is the table of articles and pronouns in `engine/determiners.ts`, because the grader can't tell a case mistake from a gender mistake without it.
- Nothing goes to the network while the app runs. There are no web fonts, CDNs, analytics or API keys. In the Mac app a Content-Security-Policy blocks network requests at the container level as well.
- The same zod schemas check the content at build time and when the app starts, so content that passes `npm run validate:content` is content that loads.

## Your progress, and the backup

Your progress lives in IndexedDB on the machine you study on. Two things protect it.

The first is persistence. Browsers are allowed to delete site data, and Safari deletes it after seven days without a visit. The app asks the browser for permanent storage when it starts, and Settings shows you the answer, including when the browser says no, which happens a lot. The Mac app doesn't have this problem because its data sits in its own app container.

The second is a backup folder. Pick one in Settings, and about two minutes after you stop studying your whole progress is written there as one JSON file. If you close the app before then, it catches up the next time you open it. Put the folder in iCloud Drive, Dropbox or Google Drive and your progress reaches your other machines through a drive that already syncs, still with no server and no account. The previous backup is always kept next to the new one.

Where this could go wrong is a new machine, or a reinstall, pointed at a folder that already holds months of work. The new machine has a full set of fresh cards and no history, so a careless first backup would write an empty copy over the real one. This is how it decides:

```mermaid
flowchart TD
    A["2 minutes after you stop studying,<br/>or at start-up if a change wasn't saved"] --> B{"Folder chosen<br/>and writable?"}
    B -- no --> X["Skip, and Settings says why"]
    B -- yes --> C{"Has this machine<br/>done any studying yet?"}
    C -- no --> Y["Write nothing.<br/>A cloud folder may not<br/>have synced down yet"]
    C -- yes --> D{"Is there already<br/>a backup in the folder?"}
    D -- no --> W["Write the backup"]
    D -- yes --> E{"Compare reviews, errors, drills,<br/>writing, speaking takes and exams"}
    E -- "this machine has everything" --> W
    E -- "the folder has more" --> R["Stop and offer to restore"]
    E -- "each has something<br/>the other lacks" --> V["Stop and call it diverged.<br/>You choose which side to keep"]
    W --> K["The old file is kept<br/>as the previous backup"]
```

It compares the two copies on each of those six counts separately rather than as one total, because two totals can tie while the contents differ. If each side has something the other doesn't, nothing can merge them, and whichever you pick, the other side's work is lost. The app tells you that, and the choice is yours.

So this is backup and restore, and it doesn't sync. The folder holds one file, and if you study on two machines in the same period, one of them wins. Settings says so as well.

I've tested it end to end in the Mac app. In Chrome and Edge it uses the File System Access API. The code checks whether the browser supports it, but I haven't tried it in a real browser yet. If Settings offers you a folder there, it's available. If it says the browser can't write to one, the manual export in Settings still works. Safari and Firefox don't let a web page write to a folder at all.

## Run it yourself

```bash
npm install
npm run dev
```

Then open http://localhost:5173.

To build the Mac app:

```bash
npm run app
```

That gives you `dist-mac/Sprachwerk.app`, which you can drag into `/Applications`. It only needs macOS and the Xcode Command Line Tools, with no Rust, no Electron and no extra npm packages. The details and the reasons behind each choice are in [`macos/README.md`](macos/README.md).

| Command | What it does |
|---|---|
| `npm run dev` | starts the dev server |
| `npm run check` | validates the content, typechecks, and runs the tests |
| `npm run validate:content` | checks everything in `content/` against the schemas and reports skill coverage |
| `npm test` | runs the 607 tests with vitest |
| `npm run build` | typecheck, production build and service worker |
| `npm run app` | builds the macOS app |
| `npm run stats` | lexicon coverage and the most useful words to add next |

This is the end of `npm run check` on the current code:

```text
 Test Files  28 passed (28)
      Tests  607 passed (607)
   Duration  10.61s
```

The tests I care about most are the ones for the grader and the scheduler, because a hidden bug in either would cost weeks of study before anyone noticed.

## Keyboard

| Key | What it does |
|---|---|
| `Enter` | submit, then grade as Good |
| `1` `2` `3` `4` | Again / Hard / Good / Easy |
| `Space` | hear the sentence |
| `Esc` | leave the session |
| `Ctrl`/`Cmd` `K` | command palette |

In any answer field, typing `ae` `oe` `ue` `ss` turns into `ä` `ö` `ü` `ß`. Pressing Backspace straight after undoes it. *ss* to *ß* has its own switch in Settings, because *ss* is also correct in words like *essen*, *Wasser* and *dass*.

## How the content checks itself

I wrote all the content by hand, so I made the code check it against itself wherever it could. The gender engine runs over every compound and compares its answer with the gender I wrote down, the ablaut classifier works out the stem vowel of all 498 verb forms again and checks each one against the pattern I filed the verb under, and the pronunciation classifier does the same for the sound contrast in the minimal pairs. Each of these caught real mistakes in my content the first time it ran. I had filed *fangen* and *hängen* under the `a-ie-a` pattern, for example, but their past tense has a short i (*fing*, not *fieng*).

This is part of what `npm run validate:content` prints:

```text
content/morphology.json
  342 compounds, 168 prefix verbs over 17 prefixes
  gender engine vs corpus: 117/117 agree (225 not derivable from rules alone)

content/minimalPairs.json
  57 pairs over 6 contrasts
  vowel-length 12 · umlaut 12 · ch-laut 10 · final-devoicing 8 · diphthong 8 · r-vocalisation 7
  classifier agrees with the filed contrast: 31/31

content/verbs.json
  198 strong verbs over 13 ablaut classes · 20 dative verbs · 84 verb+prep pairs · 15 Konjunktiv II forms
  vowel pattern vs filed class: 498/498 agree
```

## Adding your own content

Edit any file in `content/`, bump its `version`, then run:

```bash
npm run validate:content
```

New gaps become new cards the next time the app loads. Existing cards keep their review history, because seeding never overwrites a card that already exists. Never reuse or renumber an `id`, since ids are what your review history is attached to. If you use the Mac app, run `npm run app` again afterwards, since the content is compiled into the bundle.

The format of each file is in [`content/SCHEMA.md`](content/SCHEMA.md), and [`content/AUTHORING.md`](content/AUTHORING.md) walks through adding each kind of content with an example.

## Where things are

- [`00_LEARNING_PLAN.md`](00_LEARNING_PLAN.md) is the 16 week plan I wrote for myself, and the reason the app looks the way it does.
- [`01_WEBSITE_SPEC.md`](01_WEBSITE_SPEC.md) is the spec the app was built to.
- [`ARCHITECTURE.md`](ARCHITECTURE.md) has every design decision and the reasoning behind it.
- `content/` holds the whole curriculum as JSON you can edit by hand.
- `src/engine/grader.ts` compares answers and sorts the mistakes.
- `src/engine/declension.ts` is the one-signal adjective model. All 48 cells come from a single rule.
- `src/engine/wordOrder.ts` is the sentence bracket model.
- `src/engine/lemma.ts` turns a word back into its dictionary form. It suggests candidates and lets the lexicon decide, and flags what it can't place instead of guessing.
- `src/srs/fsrs.ts` is the only file that imports `ts-fsrs`.
- `src/srs/errorLog.ts` is the error log that decides what gets drilled.
- `src/db/backup.ts` decides when a backup happens and when it must not.
- `src/db/persist.ts` checks whether the browser may delete your progress.
- `macos/Sprachwerk.swift` is the entire Mac app wrapper.

## What isn't done yet

- There are 62 sentences against the 2,500 in the spec, 797 lexemes against 3,000, and 12 reader texts against 30. Every engine and validator is finished, and the content is meant to grow by hand. `npm run stats` lists the most useful words to add next, most frequent first.
- Konjunktiv I (the verb form used for reported speech) isn't built. The other four verb systems are.
- The official Goethe B2 wordlist can't be redistributed, so `npm run stats` measures against a list built from this repo's own content, and says so every time it runs. If you put the real list at `content/wordlists/goethe-b2.json`, the script uses that instead.
- There's no light mode. The app is dark only, as the spec asks.

```text
$ npm run stats
Lexicon coverage
  61.9% — 797 of 1288 entries

Against a B2 vocabulary
  A1 323 · A2 168 · B1 182 · B2 124
  797 lexemes shipped · 3203 short of the 4000 a B2 vocabulary is usually taken to be

Reader glossability
  98.5% of 4747 running tokens can be glossed

Highest-value additions
  ältere·4  Ländern·2  verbunden·2  beschlossen·2  Neunundvierzig-Euro-Ticket·1  ...
```

## Licence

MIT, see [`LICENSE`](LICENSE).
