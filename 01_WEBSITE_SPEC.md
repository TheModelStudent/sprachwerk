# SPEC — "Sprachwerk": An A2→B2 German Acquisition Engine

**Learner profile:** English L1, German A1 complete. Target B2 in ~4 months at 3–4 hrs/day.
**Design constraint:** Local static web app. No backend, no API keys, no network required after first load.
**Core thesis:** German is 80% *derivable* and 20% *memorizable*. Most courses invert that ratio. This app doesn't.

---

## 0. The pedagogical argument (read this before writing any code)

Every design decision below follows from five claims. If a feature doesn't serve one of these, cut it.

### Claim 1 — German vocabulary is mostly a *derivation* problem, not a memory problem.
Three generative systems produce the bulk of German lexis:

- **Compounding.** `Handschuh` = Hand + Schuh. `Krankenhaus` = Kranken + Haus. The *last* element carries the gender and the core meaning; earlier elements modify. A learner who can decompose never needs to store the whole.
- **Prefix + stem verbs.** `stehen / verstehen / bestehen / entstehen / aufstehen / widerstehen` are not six words. They are one stem and six operators with *learnable* semantics.
- **Sound-law cognates with English.** German and English split ~1,500 years ago along regular consonant shifts. `t→s/z/ss`, `p→f/pf`, `k→ch`, `d→t`, `th→d`, `v→b`. Teaching six rules unlocks thousands of words for free. This is the single highest-leverage thing in the entire app.

The app must make these systems *visible and drillable*, not just mentioned in a footnote.

### Claim 2 — Grammar should be taught as a small set of mechanical operations, not as tables.
The learner does not need to memorize the 48-cell adjective ending table. They need one rule: **exactly one element in the noun phrase must carry the gender/case signal.** If the article carries it, the adjective takes the lazy ending (`-e`/`-en`). If the article can't (no article, or `ein`/`mein` in the three "blind" slots), the adjective takes over the article's ending.

Similarly:
- **Word order** is not a list of exceptions. It is: *finite verb goes in slot 2 in main clauses, final in subordinate clauses; everything else fills a template (TeKaMoLo).*
- **Case** is not a table. It is a **question the verb or preposition asks**. `helfen` asks Dative. `warten` asks `auf` + Accusative. Cases are properties of *verbs and prepositions*, so they should be learned attached to verbs and prepositions, never in isolation.
- **Strong verbs** are not 200 irregular forms. They are ~7 ablaut classes with high internal consistency (`i-a-u`: trinken/trank/getrunken, singen, finden, binden, springen…).

### Claim 3 — Comprehensible input drives acquisition; drills only sharpen it.
Roughly 70% of study time should be *understanding German slightly above current level*, and 30% deliberate practice. The app's job is to make input *frictionless* (instant gloss, one-click mining) and to make practice *targeted* (only drill what your error log says is broken).

### Claim 4 — Retrieval must be productive, not recognitive.
Multiple-choice and tap-the-word are near-worthless past A1. Every core review must require the learner to **produce** German: type it, say it, or build it. The app should have almost no passive recognition modes.

### Claim 5 — Sentences, not words.
Cards are *sentences with a cloze deletion*, not word pairs. This encodes gender, case, word order, collocation, and register in a single unit. `Ich helfe ___ Mann.` teaches dative-after-helfen far better than `helfen = to help`.

---

## 1. Technical architecture

```
sprachwerk/
├── index.html
├── vite.config.ts
├── package.json
├── src/
│   ├── main.tsx
│   ├── App.tsx
│   ├── router.tsx
│   ├── db/
│   │   ├── schema.ts          # Dexie table definitions
│   │   ├── seed.ts            # loads /content into IndexedDB on first run
│   │   └── migrations.ts
│   ├── srs/
│   │   ├── fsrs.ts            # ts-fsrs wrapper
│   │   ├── queue.ts           # daily queue builder + interleaving
│   │   └── errorLog.ts        # tracks error TYPES, feeds adaptive drills
│   ├── engine/
│   │   ├── morphology.ts      # compound splitter, prefix semantics
│   │   ├── cognates.ts        # sound-law transformer EN <-> DE
│   │   ├── declension.ts      # article/adjective/noun ending generator
│   │   ├── conjugation.ts     # full verb conjugator incl. ablaut classes
│   │   ├── wordOrder.ts       # V2 / verb-final / TeKaMoLo validator
│   │   └── grader.ts          # diff-based free-text answer grading
│   ├── modules/               # one folder per learning module (§3)
│   ├── components/
│   ├── audio/
│   │   ├── tts.ts             # Web Speech API wrapper, de-DE voice
│   │   └── asr.ts             # Web Speech API recognition + scoring
│   └── styles/
└── content/                   # authored JSON, versioned, human-editable
    ├── lexicon.json
    ├── sentences.json
    ├── grammar/
    ├── readers/
    ├── cognates.json
    └── morphology.json
```

**Stack:** Vite + React 18 + TypeScript + Tailwind + Dexie (IndexedDB) + `ts-fsrs` + Zustand + Framer Motion. No server. Deployable as a folder of static files.

**Non-negotiables:**
- Everything works offline after first load (service worker, precache all content).
- All progress data exportable/importable as a single JSON file (Settings → Export). Never trap the learner's data.
- Keyboard-first. Every drill completable without touching the mouse. `Enter` submits, `Space` replays audio, `1-4` grades, `Esc` exits. Umlaut hotkeys: typing `ae/oe/ue/ss` auto-converts to `ä/ö/ü/ß` in answer fields (with an undo tap).
- Answer input is **always** a text field or a mic. Never a multiple-choice list, except in the explicit "Ear Training" minimal-pair module.

---

## 2. Data model

```ts
// A lexeme = one dictionary entry
interface Lexeme {
  id: string;
  lemma: string;                  // "verstehen"
  pos: 'noun'|'verb'|'adj'|'adv'|'prep'|'conj'|'particle'|'phrase';
  gender?: 'm'|'f'|'n';           // nouns only
  plural?: string;                // "Häuser"
  gloss: string[];                // ["to understand"]
  cefr: 'A1'|'A2'|'B1'|'B2';
  freqRank: number;               // 1..8000, drives introduction order

  // --- derivation metadata: the heart of the app ---
  morphology?: {
    parts: { text: string; type: 'prefix'|'stem'|'suffix'|'linker'; lexemeId?: string }[];
    headId?: string;              // compound head → source of gender+meaning
    literal?: string;             // "Hand-shoe"
    transparency: 'high'|'medium'|'opaque';
  };
  cognate?: {
    english: string;              // "stand"
    rule: string;                 // "d→t, medial"
    confidence: 'exact'|'shifted'|'false-friend';
    note?: string;
  };
  genderRule?: string;            // "-ung → die (99%)"

  // --- verb-specific ---
  verb?: {
    class: 'weak'|'strong'|'mixed'|'modal';
    ablautClass?: string;         // "i-a-u"
    principalParts?: [string,string,string];  // ["trinken","trank","getrunken"]
    aux: 'haben'|'sein'|'both';
    separable?: boolean;
    prefix?: string;
    valency: {                    // WHAT CASE DOES THIS VERB DEMAND
      case?: 'acc'|'dat'|'gen'|'acc+dat';
      preposition?: { prep: string; case: 'acc'|'dat'; sense: string }[];
      reflexive?: 'acc'|'dat'|null;
    };
  };
}

interface Sentence {
  id: string;
  de: string;
  en: string;
  audioHint?: string;             // SSML-ish hints for TTS
  cefr: string;
  lexemeIds: string[];
  clozeTargets: { start: number; end: number; tests: SkillTag[] }[];
  grammarTags: SkillTag[];
  source?: string;                // provenance if mined
}

// Skill tags are the app's diagnostic vocabulary. Every error is tagged.
type SkillTag =
  | 'case.acc.after-verb' | 'case.dat.after-verb' | 'case.gen'
  | 'case.wechselprep.wohin' | 'case.wechselprep.wo'
  | 'gender.assignment' | 'plural.formation'
  | 'adj.strong' | 'adj.weak' | 'adj.mixed'
  | 'order.v2' | 'order.verb-final' | 'order.tekamolo' | 'order.separable-prefix'
  | 'verb.strong-ablaut' | 'verb.perfekt-aux' | 'verb.konjunktiv2' | 'verb.passive'
  | 'verb.valency-prep' | 'verb.reflexive'
  | 'connector.subordinating' | 'connector.adverbial'
  | 'nominalization' | 'particle.modal'
  | 'pron.vowel-length' | 'pron.ch-laut' | 'pron.r' | 'pron.umlaut' | 'pron.final-devoicing';

interface ReviewCard {
  id: string;
  kind: 'produce'|'cloze'|'speak'|'build'|'listen-write'|'transform';
  refId: string;                  // sentence or lexeme
  skillTags: SkillTag[];
  fsrs: FSRSCard;                 // from ts-fsrs
  suspended: boolean;
  leech: boolean;
}

interface ErrorEvent {
  ts: number;
  skillTag: SkillTag;
  cardId: string;
  userAnswer: string;
  correct: string;
  diffKind: 'ending'|'wordorder'|'gender'|'lexical'|'spelling'|'omission';
}
```

**The `ErrorEvent` log is the app's brain.** A rolling 14-day window over `skillTag` frequency decides:
1. Which grammar module surfaces on the dashboard tomorrow.
2. Which sentences get pulled into the "Weak Spot Gauntlet."
3. What the weekly diagnostic report says.

---

## 3. Modules

### 3.1 Dashboard — "Heute"
Single screen on launch. Shows:
- **Due today**: N reviews, est. minutes.
- **The Session Plan**: an auto-built ~90-min block, e.g. `Reviews (25m) → Grammar: Konjunktiv II intro (20m) → Reader ch. 12 (25m) → Shadowing (10m) → Free write (10m)`. One "Start" button runs the whole thing back-to-back with no menu navigation between segments.
- **Weak spots**: top 3 `skillTag`s by recent error rate, each a one-click drill.
- **Streak + retention curve** (actual measured retention, not gamified points).
- **Level estimate**: a real CEFR estimate from known-lexeme count + skill-tag mastery, not a made-up XP number.

### 3.2 The Cognate Bridge ★ *build this first — highest ROI*
Interactive tool teaching the High German consonant shift so the learner can *guess* German words from English and vice versa.

Rules taught (each with a mini-drill):

| English | German | Examples |
|---|---|---|
| **t → s / ss / z / tz** | | water→Wasser, eat→essen, foot→Fuß, ten→zehn, to→zu, two→zwei, heart→Herz, that→das, better→besser, sit→sitzen |
| **p → f / ff / pf** | | ship→Schiff, sleep→schlafen, help→helfen, apple→Apfel, pepper→Pfeffer, plant→Pflanze, open→offen, deep→tief |
| **k → ch** | | make→machen, book→Buch, break→brechen, seek→suchen, week→Woche, milk→Milch, speak→sprechen |
| **d → t** | | day→Tag, do→tun, daughter→Tochter, red→rot, bed→Bett, drink→trinken, door→Tür, dream→Traum |
| **th → d** | | think→denken, thing→Ding, three→drei, brother→Bruder, thank→danken, thirst→Durst, thou→du |
| **v/f → b** | | give→geben, have→haben, love→Liebe, seven→sieben, live→leben, evil→übel |
| **y → g / ch** | | yesterday→gestern, garden/yard→Garten, yellow→gelb |
| **-ly → -lich** | | friendly→freundlich, monthly→monatlich |
| **-tion → -tion (f)** | | nation→die Nation — *identical, always feminine, stress on last syllable* |
| **-ity → -ität (f)** | | university→Universität, quality→Qualität |
| **-ism → -ismus (m)** | | |
| **-y (abstract) → -ie (f)** | | biology→Biologie, energy→Energie |

**Drills:**
- *Guess-the-German*: shows an English word the learner has never seen in German, learner types their guess before seeing the answer. Scored on how close. This trains an actual generative skill.
- *Reverse*: shows an unknown German word, learner types the English cognate.
- *False Friend Minefield*: `bekommen ≠ become` (= to receive), `Gift ≠ gift` (= poison), `also ≠ also` (= therefore/so), `bald ≠ bald` (= soon), `Rat ≠ rat` (= advice), `Chef ≠ chef` (= boss), `sensibel ≠ sensible` (= sensitive), `eventuell ≠ eventually` (= possibly), `aktuell ≠ actually` (= current), `Handy ≠ handy` (= mobile phone), `spenden ≠ spend` (= to donate), `Kind ≠ kind` (= child), `See` (m = lake, f = sea). Learner must flag traps in context.

### 3.3 The Word Factory (morphology lab) ★
Three sub-tools.

**a) Compound Splitter.** Paste or click any compound → animated decomposition.
```
Geschwindigkeitsbegrenzung
Geschwindigkeit + s + Begrenzung
  ← geschwind (swift) + -keit        ← begrenzen (to limit) + -ung
"swiftness-limitation" = speed limit
Gender: die (from -ung on the HEAD, which is always the last part)
```
Teach explicitly: **the head is always last**; gender and part of speech come from the head; the *Fugen-s* linker is glue, not meaning. Drill: given parts, build the compound; given a compound, predict its gender in <3s.

**b) Prefix Semantics Map.** Not a list — a semantic grid. For each prefix, show its *meaning operator* and 5–8 stems it applies to.

| Prefix | Sep? | Operator | Examples |
|---|---|---|---|
| `ver-` | no | away / wrongly / to completion / transformation | verlaufen (get lost), versprechen (promise / misspeak), verkaufen (sell off), verbessern (improve), vergessen |
| `be-` | no | makes intransitive→transitive, "apply to an object" | antworten→beantworten, sprechen→besprechen, arbeiten→bearbeiten, kommen→bekommen |
| `er-` | no | achieve / attain / bring to result | finden→erfinden (invent), warten→erwarten (expect), kennen→erkennen (recognize), schießen→erschießen |
| `ent-` | no | removal / away from / origination | entfernen (remove), entkommen (escape), entstehen (arise), entscheiden |
| `zer-` | no | destruction into pieces | zerbrechen, zerstören, zerreißen, zerlegen |
| `miss-` | no | wrongly / failed | missverstehen, misslingen, misstrauen |
| `auf-` | yes | up / open / onto | aufstehen, aufmachen, aufhören (stop!), aufpassen |
| `an-` | yes | at / toward / begin contact | ankommen, anfangen, anrufen, anziehen |
| `aus-` | yes | out / off / completion | ausgehen, ausmachen, ausziehen, aussehen |
| `mit-` | yes | along with | mitkommen, mitbringen, mitmachen |
| `nach-` | yes | after / following / re-do | nachdenken, nachmachen, nachschauen |
| `vor-` | yes | before / forward / present | vorstellen, vorschlagen, vorbereiten |
| `zu-` | yes | closed / toward | zumachen, zuhören, zusehen, zunehmen |
| `ab-` | yes | off / away / down | abfahren, abnehmen, abholen, absagen |
| `über-` | both | over — *sep = physically over, insep = figuratively* | ÜBERsetzen (ferry across) vs überSETZen (translate) |
| `um-` | both | around / re- | UMziehen (move house) vs umARMen (embrace) |
| `durch-` | both | through | |

**Drill:** show `stem + prefix` → learner types the meaning *and* whether it separates. Then: a sentence where the prefix must be correctly separated and placed at the clause end.
Also teach the **separable-verb hearing trick**: in a spoken main clause you hear the prefix at the very end, so you cannot know the verb's meaning until the sentence ends — train the ear to *hold* the stem and wait.

**c) Suffix → Gender Machine.** German gender is ~80% predictable. Teach it as rules, drill it as reflex.

- **die** (feminine): `-ung, -heit, -keit, -schaft, -tion, -sion, -tät, -ik, -ie, -ei, -enz, -anz, -ur, -age`; most nouns ending in `-e` (~90%: die Lampe, die Blume — but `der Name`, `das Auge` exceptions); numbers, most trees & flowers
- **das** (neuter): `-chen, -lein` (always, overriding! das Mädchen), `-ment, -um, -ium, -ma, -tel, -nis*, -sel`; all infinitives-as-nouns (das Essen, das Laufen); most metals & elements; `Ge-` collectives (das Gebäude, das Gemüse); colors as nouns; letters
- **der** (masculine): `-er` (agent: der Lehrer), `-ling, -ich, -ig, -ismus, -ant, -ent, -ist, -or, -eur`; days/months/seasons/compass points/weather (der Montag, der Regen, der Wind — *"male weather"*); most alcohol (except das Bier); car brands
- **Overrides:** compound gender always = head's gender. Diminutive `-chen/-lein` always beats everything.

**Drill mode "Gender Reflex":** noun flashes, learner presses `1`/`2`/`3` for der/die/das within 2 seconds. After each, the app shows *which rule applied* — so it trains the rule, not the item. Colour-code persistently across the whole app: **der = blue, die = red, das = green.**

### 3.4 Grammar Lab — mechanism, not tables

Each grammar concept gets: (1) a 60-second explanation with the *mechanism*, (2) an interactive sandbox, (3) generative drills, (4) an error-tagged review card type.

**a) The Case Machine.**
Frame cases as *questions asked by the verb or preposition*, never as a standalone table.
- Fixed-Accusative preps: `durch, für, gegen, ohne, um, bis, entlang` — teach with the mnemonic sentence, but drill in context.
- Fixed-Dative preps: `aus, außer, bei, mit, nach, seit, von, zu, gegenüber, ab`
- **Wechselpräpositionen** (`an, auf, hinter, in, neben, über, unter, vor, zwischen`): the *only* rule is **wohin? → Akkusativ (motion into a new place); wo? → Dativ (already there)**.
  → **Interactive sandbox:** a 2D room. Learner drags an object. If they drag it *into* the box, the sentence auto-renders `Ich lege das Buch **in die** Schachtel` (acc). If the object is already in the box and they just click it, `Das Buch liegt **in der** Schachtel` (dat). Pair with the verb pairs: legen/liegen, stellen/stehen, setzen/sitzen, hängen/hängen, stecken/stecken. This one visual makes an entire notorious topic obvious.
- **Dative verbs** (no accusative object!): `helfen, danken, gefallen, gehören, passen, folgen, antworten, glauben, gratulieren, begegnen, schmecken, fehlen, dienen, vertrauen, zuhören, widersprechen`. Learn as a closed list — but always inside a sentence.
- **Verb + preposition (Rektion)**: `warten auf +A, denken an +A, sich freuen auf +A (future) / über +A (past), sich interessieren für +A, teilnehmen an +D, bestehen aus +D, sich handeln um +A, sich kümmern um +A, abhängen von +D, sich erinnern an +A`. **Never present the verb without its preposition and case as a single unit.** These are ~80 items; they are pure B1/B2 exam gold and should be a dedicated deck.

**b) The Adjective Ending Engine.** Do NOT show a 48-cell table.
Teach the single principle: **the noun phrase must show gender/case exactly once.**
1. If the article already shows it (`der`, `die`, `das`, `dem`, `den`…) → adjective is lazy: `-e` in the 5 "easy" slots (nom m/f/n, acc f/n), `-en` everywhere else.
2. If there's no article → adjective must do the article's job: it takes the *der/die/das* ending (`guter Wein`, `kalte Milch`, `kaltes Wasser`).
3. `ein/kein/mein` fail to show gender in exactly **three** slots (nom-m, nom-n, acc-n) → adjective steps in there: `ein guter Wein`, `ein kaltes Bier`.

**Interactive widget:** a three-slot visualizer showing ARTICLE / ADJECTIVE / NOUN with a glowing "signal" token that must live in exactly one slot. Learner picks the ending; the widget shows the signal lighting up (or a duplicate/missing signal error). Drill via a rapid `[article?] + [adj] + [noun] + [case]` generator.

**c) Word Order Builder.**
- **V2 rule:** exactly one constituent before the finite verb. Anything can be fronted, and fronting is a *meaning* choice (emphasis).
- **Verb bracket (Satzklammer):** finite verb in slot 2, everything else at the end (participle, infinitive, separable prefix). Visualize as an actual bracket `[ ... ]` in the UI.
- **Subordinate clauses:** finite verb goes last. Trigger words: `weil, dass, wenn, als, ob, obwohl, damit, während, bevor, nachdem, seitdem, falls, sodass, indem, wie, wo, der/die/das (relative)`.
- **Two-verb-in-final-position order**, and the **double-infinitive** exception (`Ich habe arbeiten müssen`).
- **TeKaMoLo** for the middle field: **Te**mporal → **Ka**usal → **Mo**dal → **Lo**kal (*Ich fahre morgen wegen der Arbeit mit dem Zug nach Berlin*).
- Pronoun rule: pronouns move left, and accusative pronoun precedes dative pronoun (`Ich gebe es ihm` — opposite of the noun order `Ich gebe dem Mann das Buch`).
- **Drag-and-drop builder:** scattered word tiles, learner assembles. Invalid drops shake; a legend shows which rule was violated (tagged as `order.*` in the error log). Include a "now front a different element" challenge to teach that word order is a rhetorical tool.

**d) Verb Systems.**
- **Ablaut class trainer.** Group strong verbs by pattern instead of alphabetically:
  - `ei–ie–ie`: bleiben, schreiben, treiben, steigen, schweigen, leihen, scheinen
  - `ei–i–i`: reiten, greifen, pfeifen, streiten, schneiden, beißen, leiden
  - `ie–o–o`: fliegen, ziehen, biegen, frieren, verlieren, schließen, riechen, wiegen
  - `i–a–u`: trinken, singen, finden, binden, springen, zwingen, gelingen, sinken
  - `i–a–o`: beginnen, gewinnen, schwimmen, spinnen
  - `e–a–o`: nehmen, sprechen, treffen, helfen, sterben, werfen, brechen, stehlen, befehlen
  - `e–a–e`: geben, sehen, lesen, essen, treten, vergessen, messen
  - `a–u–a`: fahren, tragen, schlagen, laden, graben, waschen, wachsen
  - `a–ie–a`: fallen, halten, lassen, schlafen, raten, blasen, braten
  - Irregular singletons: sein, haben, werden, gehen, stehen, tun, bringen, denken
  Drill: give the infinitive, learner types **all three** principal parts + auxiliary. A pattern-completion mode shows one member of a class and asks the learner to predict a sibling they've never seen.
- **Auxiliary choice:** `sein` for change-of-state/motion verbs (gehen, fahren, kommen, werden, bleiben, sein, passieren, aufstehen, sterben, wachsen); `haben` otherwise. Teach the *semantic* rule, then drill.
- **Konjunktiv II** — critical B1→B2 threshold. Teach the two strategies: real forms for the ~15 verbs that matter (`wäre, hätte, könnte, müsste, würde, sollte, wollte, dürfte, ginge, käme, gäbe, wüsste, bräuchte`) and `würde + Infinitiv` for everything else. Uses: politeness, hypotheticals, unreal past (`hätte ... gemacht`), wishes with `wenn ... nur`.
- **Passive.** `werden + Partizip II`; state passive `sein + Partizip II`; passive with modals; the `man`-alternative; `sich lassen + Infinitiv`. B2 exams love passive↔active transformation — build a dedicated **transform drill** type.
- **Konjunktiv I** for reported speech — recognition-level for B2 (news, journalism), light production.
- **Nominalization / Verbalization (Nominalstil ↔ Verbalstil).** The B2 written-exam skill: `Nach der Prüfung des Antrags…` ↔ `Nachdem der Antrag geprüft worden war…`. Include a two-way transformation drill; this is what separates B1 writing from B2 writing.

**e) Modal Particles** — the "sound like a human" module. Rarely taught, disproportionately effective.
`doch, mal, ja, denn, halt, eben, wohl, schon, eigentlich, aber, ruhig, bloß, etwa`.
Teach each as a *speech act modifier* through minimal-pair audio: `Komm her.` / `Komm mal her.` / `Komm doch mal her.` Learner hears both and picks the social situation. Then produces.

**f) Connectors ladder** — the fastest way to *sound* B2 while your grammar catches up. Organized by clause effect:
- Verb-final: `weil, obwohl, dass, damit, während, bevor, nachdem, sodass, indem, falls, seitdem`
- Position-0 (no effect on the next clause): `und, aber, oder, denn, sondern`
- Position-1 adverbs (trigger inversion): `deshalb, trotzdem, dennoch, außerdem, allerdings, jedoch, stattdessen, folglich, andererseits, zudem`
- Two-part: `entweder…oder, weder…noch, sowohl…als auch, nicht nur…sondern auch, je…desto/umso, zwar…aber`
`je … desto` and `sowohl … als auch` alone will lift a speaking exam grade.

### 3.5 Reader — comprehensible input with zero friction
- Graded texts A2→B2, each ~300–900 words, with **95%+ known-word coverage** computed against the learner's actual known-lexeme set.
- **Click any word** → instant inline gloss card showing: meaning, gender (colour-coded), *morphological decomposition*, *English cognate if one exists*, and the verb's valency. One keystroke (`m`) mines the whole sentence into the SRS as a cloze card.
- **Hover-free reading mode**: hide all glosses, read for gist, then reveal. Trains tolerance of ambiguity — a real skill.
- Per-text: comprehension questions in German (typed answers, fuzzy-graded), then a 3-sentence written summary.
- **Import your own text**: paste any German article → the app tokenizes, marks known vs unknown against your lexicon, computes coverage %, and offers one-click mining. This makes Der Spiegel / Zeit / Nachrichtenleicht usable from week 3.
- **Audio-first mode**: play TTS of the paragraph before showing the text.

### 3.6 Listening + Shadowing
- **Dictation (Diktat)**: TTS plays a sentence at chosen speed (0.75×/1.0×/1.25×), learner types what they hear. Diff-graded, character-level. This single exercise trains listening, spelling, gender, and case at once — it is arguably the highest-density drill in the app. Make it prominent.
- **Shadowing**: sentence plays, waveform shows; learner records themselves over it, then hears both back-to-back. Store recordings locally so week-1 vs week-8 can be compared.
- **Ear training (minimal pairs)** — the one legitimate multiple-choice module:
  - Long vs short vowels: `Staat/Stadt, Ofen/offen, Miete/Mitte, Bahn/Bann, fühlen/füllen`
  - Umlaut contrasts: `Mutter/Mütter, schon/schön, Bruder/Brüder, kann/Kähne`
  - `ich-Laut` vs `ach-Laut`: `Kirche/Kirsche, dich/doch, München/machen`
  - `e/ä`, `ei/eu/äu`
  - Final devoicing: `Rad/Rat, Bund/bunt, Weg/weg`
- **Pronunciation scoring** via Web Speech API (`SpeechRecognition`, `lang='de-DE'`): learner reads a target sentence, app compares the recognized transcript to the target with a token-level diff and flags which *phoneme class* likely failed (tagged `pron.*`). Be honest in the UI that this is approximate.
- **Prosody note in every card:** German sentence stress and the glottal stop before vowel-initial words (`ver-|eisen` vs `ver-reisen`) — mark it visually.

### 3.7 Production
- **Free Write**: daily prompt scaled to level. Learner writes 100–250 words. Since there's no LLM, grading is *self-scored against a rubric* plus a **model answer** written by a native-level author, revealed after submission, with the key structures highlighted. Learner tags their own errors → those tags feed the error log. (Self-correction against a model is a well-supported technique and requires no API.)
- **Speak-a-Minute**: a prompt appears, 60-second countdown, learner records. Playback + self-rubric. Weekly comparison view.
- **Sentence Transform Gym** (the B2 exam-shaped drill): given a sentence, apply an operation — active→passive, direct→reported speech, Nominalstil→Verbalstil, `weil`→`deshalb`, Präteritum→Perfekt, add Konjunktiv II politeness. All are typed, diff-graded, and skill-tagged.
- **Chunk Builder**: high-frequency B2 phrase templates learned as whole units — `Meiner Meinung nach…`, `Es kommt darauf an, ob…`, `Ich bin der Ansicht, dass…`, `Das liegt daran, dass…`, `Einerseits… andererseits…`, `Im Gegensatz dazu…`, `Es lässt sich sagen, dass…`. These are speaking-exam scaffolding.

### 3.8 The SRS core
- `ts-fsrs` (FSRS-6). Target retention configurable, default **0.90**.
- **Interleaving is mandatory**: never present two cards with the same `skillTag` back-to-back. Desirable difficulty beats blocked practice for transfer.
- Card types in rotation, all productive:
  1. `cloze` — sentence with a gap, type the correct form
  2. `produce` — English prompt → type the full German sentence
  3. `speak` — English prompt → say it aloud (ASR-checked)
  4. `listen-write` — audio only → type it
  5. `build` — drag word tiles into correct order
  6. `transform` — apply a grammatical operation
- **Leech handling**: after 6 lapses, the card is auto-suspended and the app *offers a reformulation* — a different sentence testing the same `skillTag`. Fighting a broken card is wasted time.
- **Weak Spot Gauntlet**: a generated 15-card session drawn entirely from your top-3 failing skill tags.

### 3.9 Diagnostics
- Weekly report: retention %, new lexemes, skill-tag heatmap (green→red), CEFR estimate, and *one concrete recommendation*.
- **Mock exam mode**: timed Goethe/telc-shaped B1 and B2 tasks — Leseverstehen, Hörverstehen, Schreiben (with model answers), Sprechen (recorded, self-rubric against official-style descriptors).

---

## 4. Content requirements

The app is only as good as `/content`. Minimum viable seed:

| File | Minimum | Notes |
|---|---|---|
| `lexicon.json` | 3,000 lexemes (A2–B2, frequency-ordered) | every entry needs `morphology` OR `cognate` OR `genderRule` where applicable |
| `sentences.json` | 2,500 sentences | each tagged with ≥1 `skillTag`, natural not textbook-stilted |
| `cognates.json` | 400 cognate pairs + 60 false friends | grouped by sound law |
| `morphology.json` | 300 compounds decomposed + 20 prefixes × 8 stems | |
| `grammar/*.json` | 40 lessons | mechanism explanation + sandbox config + 20 drill items each |
| `readers/*.json` | 30 texts | ~10 at A2, 10 at B1, 10 at B2 |
| `verbs.json` | 200 strong verbs by ablaut class; 80 verb+prep valency pairs; 20 dative verbs | |
| `particles.json` | 13 modal particles × 4 minimal-pair contexts | |

Content is plain JSON so it can be extended by hand or by pasting a generated batch. Ship a `content/SCHEMA.md` and a `npm run validate:content` script.

---

## 5. Explicit non-goals
- No gamified streaks-as-currency, no gems, no leaderboards, no mascot guilt. Motivation comes from measurable comprehension gains.
- No multiple-choice as a primary answer mode.
- No word-pair flashcards without a sentence context.
- No login, no cloud, no telemetry.
- No "levels" that unlock — the learner can access everything, and the *scheduler* decides what's useful.

---

## 6. Build order
1. Shell + Dexie + FSRS + one card type (`cloze`) + 50 seed sentences → **usable on day 1**
2. Cognate Bridge (huge win, low complexity)
3. Gender Reflex + Suffix rules
4. Word Factory (compounds, prefixes)
5. Reader with click-gloss + sentence mining
6. Dictation + TTS
7. Adjective Ending Engine + Wechselpräposition sandbox
8. Word Order Builder
9. Verb systems (ablaut, Konjunktiv II, passive)
10. Shadowing + ASR + minimal pairs
11. Free write / Transform Gym / Chunk Builder
12. Diagnostics + mock exams

Ship after step 1 and use it daily. Every later step is added to a tool already in use.
