/**
 * A rule-based German lemmatiser (SPEC §3.5, "lemmatize with a lightweight
 * rule-based stemmer").
 *
 * There is no dictionary of inflected forms here and there is not going to be
 * one. The approach is: generate candidate base forms by peeling endings off in
 * a fixed order, and ask the lexicon which candidate it recognises. The first
 * hit wins, so the lexicon does the deciding and these rules only propose.
 *
 * That inversion matters. A stemmer that answers on its own has to be right;
 * a stemmer that proposes candidates only has to include the right one
 * somewhere in its list, which is a far easier thing to be reliable at.
 *
 * When nothing is recognised the caller still gets a best-effort lemma, flagged
 * with low confidence, so an imported text degrades into "unknown word" rather
 * than into a wrong gloss.
 */

export interface LemmaResult {
  /** The base form to look up. Lower-cased for non-nouns, capitalised for nouns. */
  lemma: string;
  /** Which rule produced it, for debugging and for the gloss card's honesty. */
  via: string;
  /** True when the lexicon recognised this form. */
  known: boolean;
  /** Every candidate tried, in order. */
  candidates: string[];
}

/**
 * Closed-class and highly irregular forms. Everything here is either a function
 * word (which no suffix rule will ever get right) or one of the handful of verbs
 * that carry most of the irregularity in the language.
 */
/**
 * Preposition + article contractions. These are extremely frequent — `im` alone
 * outranks most nouns in running text — and no suffix rule will ever reach them,
 * so they resolve straight to the preposition.
 */
export const CONTRACTIONS: Record<string, string> = {
  im: 'in', ins: 'in', am: 'an', ans: 'an', aufs: 'auf', beim: 'bei',
  vom: 'von', zum: 'zu', zur: 'zu', durchs: 'durch', fürs: 'für',
  ums: 'um', hinters: 'hinter', übers: 'über', unters: 'unter', vors: 'vor',
};

export const IRREGULAR: Record<string, string> = {
  // sein
  bin: 'sein', bist: 'sein', ist: 'sein', sind: 'sein', seid: 'sein',
  war: 'sein', warst: 'sein', waren: 'sein', wart: 'sein', gewesen: 'sein',
  sei: 'sein', seien: 'sein', wäre: 'sein', wären: 'sein', wärst: 'sein',
  // haben
  habe: 'haben', hast: 'haben', hat: 'haben', habt: 'haben',
  hatte: 'haben', hattest: 'haben', hatten: 'haben', hattet: 'haben',
  gehabt: 'haben', hätte: 'haben', hätten: 'haben',
  // werden
  werde: 'werden', wirst: 'werden', wird: 'werden', werdet: 'werden',
  wurde: 'werden', wurdest: 'werden', wurden: 'werden', wurdet: 'werden',
  geworden: 'werden', worden: 'werden', würde: 'werden', würden: 'werden',
  // modals
  kann: 'können', kannst: 'können', könnt: 'können', konnte: 'können',
  konnten: 'können', gekonnt: 'können', könnte: 'können', könnten: 'können',
  muss: 'müssen', musst: 'müssen', müsst: 'müssen', musste: 'müssen',
  mussten: 'müssen', gemusst: 'müssen', müsste: 'müssen', müssten: 'müssen',
  darf: 'dürfen', darfst: 'dürfen', dürft: 'dürfen', durfte: 'dürfen',
  durften: 'dürfen', gedurft: 'dürfen', dürfte: 'dürfen', dürften: 'dürfen',
  soll: 'sollen', sollst: 'sollen', sollt: 'sollen', sollte: 'sollen',
  sollten: 'sollen', gesollt: 'sollen',
  will: 'wollen', willst: 'wollen', wollt: 'wollen', wollte: 'wollen',
  wollten: 'wollen', gewollt: 'wollen',
  mag: 'mögen', magst: 'mögen', mögt: 'mögen', mochte: 'mögen',
  mochten: 'mögen', gemocht: 'mögen', möchte: 'mögen', möchten: 'mögen',
  weiß: 'wissen', weißt: 'wissen', wisst: 'wissen', wusste: 'wissen',
  wussten: 'wissen', gewusst: 'wissen',
  // very common strong verbs whose stem vowel changes
  ging: 'gehen', gingen: 'gehen', gegangen: 'gehen', geht: 'gehen',
  kam: 'kommen', kamen: 'kommen', gekommen: 'kommen', kommt: 'kommen',
  gab: 'geben', gaben: 'geben', gegeben: 'geben', gibt: 'geben',
  nahm: 'nehmen', nahmen: 'nehmen', genommen: 'nehmen', nimmt: 'nehmen',
  sah: 'sehen', sahen: 'sehen', gesehen: 'sehen', sieht: 'sehen',
  stand: 'stehen', standen: 'stehen', gestanden: 'stehen', steht: 'stehen',
  fuhr: 'fahren', fuhren: 'fahren', gefahren: 'fahren', fährt: 'fahren',
  sprach: 'sprechen', sprachen: 'sprechen', gesprochen: 'sprechen', spricht: 'sprechen',
  las: 'lesen', lasen: 'lesen', gelesen: 'lesen', liest: 'lesen',
  hielt: 'halten', hielten: 'halten', gehalten: 'halten', hält: 'halten',
  blieb: 'bleiben', blieben: 'bleiben', geblieben: 'bleiben',
  schrieb: 'schreiben', schrieben: 'schreiben', geschrieben: 'schreiben',
  fand: 'finden', fanden: 'finden', gefunden: 'finden',
  hieß: 'heißen', hießen: 'heißen', geheißen: 'heißen',
  saß: 'sitzen', saßen: 'sitzen', gesessen: 'sitzen',
  lag: 'liegen', lagen: 'liegen', gelegen: 'liegen',
  trug: 'tragen', trugen: 'tragen', getragen: 'tragen', trägt: 'tragen',
  lief: 'laufen', liefen: 'laufen', gelaufen: 'laufen', läuft: 'laufen',
  zog: 'ziehen', zogen: 'ziehen', gezogen: 'ziehen',
  brachte: 'bringen', brachten: 'bringen', gebracht: 'bringen',
  dachte: 'denken', dachten: 'denken', gedacht: 'denken',
  // The rest of the ablaut classes. Each of these was measured as a miss on the
  // shipped reader texts, and a strong preterite is exactly the form no suffix
  // rule can reach — "galt" shares no ending with "gelten".
  lässt: 'lassen', ließ: 'lassen', ließen: 'lassen', gelassen: 'lassen',
  gilt: 'gelten', galt: 'gelten', galten: 'gelten', gegolten: 'gelten',
  fällt: 'fallen', fiel: 'fallen', fielen: 'fallen', gefallen: 'fallen',
  behält: 'behalten', behielt: 'behalten', behalten: 'behalten',
  klingt: 'klingen', klang: 'klingen', klangen: 'klingen', geklungen: 'klingen',
  bricht: 'brechen', brach: 'brechen', brachen: 'brechen', gebrochen: 'brechen',
  fängt: 'fangen', fing: 'fangen', fingen: 'fangen', gefangen: 'fangen',
  hängt: 'hängen', hing: 'hängen', hingen: 'hängen', gehangen: 'hängen',
  schlägt: 'schlagen', schlug: 'schlagen', schlugen: 'schlagen', geschlagen: 'schlagen',
  springt: 'springen', sprang: 'springen', sprangen: 'springen', gesprungen: 'springen',
  steigt: 'steigen', stieg: 'steigen', stiegen: 'steigen', gestiegen: 'steigen',
  tritt: 'treten', trat: 'treten', traten: 'treten', getreten: 'treten',
  wirft: 'werfen', warf: 'werfen', warfen: 'werfen', geworfen: 'werfen',
  wirbt: 'werben', warb: 'werben', warben: 'werben', geworben: 'werben',
  frisst: 'fressen', fraß: 'fressen', gefressen: 'fressen',
  isst: 'essen', aß: 'essen', aßen: 'essen', gegessen: 'essen',
  greift: 'greifen', griff: 'greifen', griffen: 'greifen', gegriffen: 'greifen',
  fließt: 'fließen', floss: 'fließen', geflossen: 'fließen',
  stirbt: 'sterben', starb: 'sterben', starben: 'sterben', gestorben: 'sterben',
  hilft: 'helfen', half: 'helfen', halfen: 'helfen', geholfen: 'helfen',
  wächst: 'wachsen', wuchs: 'wachsen', gewachsen: 'wachsen',
  schiebt: 'schieben', schob: 'schieben', geschoben: 'schieben',
  schließt: 'schließen', schloss: 'schließen', geschlossen: 'schließen',
  verschwand: 'verschwinden', verschwunden: 'verschwinden',
  verstand: 'verstehen', verstanden: 'verstehen',
  bestand: 'bestehen', bestanden: 'bestehen',
  entstand: 'entstehen', entstanden: 'entstehen',
  kannte: 'kennen', kannten: 'kennen', gekannt: 'kennen',
  nannte: 'nennen', nannten: 'nennen', genannt: 'nennen',
  verlor: 'verlieren', verloren: 'verlieren',
  vergaß: 'vergessen', vergessen: 'vergessen',
  empfand: 'empfinden', empfunden: 'empfinden',
  gewann: 'gewinnen', gewonnen: 'gewinnen',
  zwang: 'zwingen', gezwungen: 'zwingen',
  rief: 'rufen', riefen: 'rufen', gerufen: 'rufen',
  schrie: 'schreien', geschrien: 'schreien',
  schnitt: 'schneiden', geschnitten: 'schneiden',
  litt: 'leiden', gelitten: 'leiden',
  schien: 'scheinen', geschienen: 'scheinen',
  wusch: 'waschen', gewaschen: 'waschen',
  goss: 'gießen', gegossen: 'gießen',
  schmolz: 'schmelzen', geschmolzen: 'schmelzen',
  // articles, pronouns, determiners — no suffix rule will ever reach these
  der: 'der', die: 'der', das: 'der', den: 'der', dem: 'der', des: 'der',
  ein: 'ein', eine: 'ein', einen: 'ein', einem: 'ein', einer: 'ein', eines: 'ein',
  ich: 'ich', mich: 'ich', mir: 'ich', meiner: 'ich',
  du: 'du', dich: 'du', dir: 'du',
  er: 'er', ihn: 'er', ihm: 'er',
  sie: 'sie', ihr: 'sie', ihnen: 'sie',
  es: 'es', wir: 'wir', uns: 'wir', euch: 'ihr',
  mein: 'mein', dein: 'dein', sein: 'sein-poss', unser: 'unser', euer: 'euer',
  kein: 'kein', keine: 'kein', keinen: 'kein', keinem: 'kein', keiner: 'kein',
  dieser: 'dies', diese: 'dies', dieses: 'dies', diesen: 'dies', diesem: 'dies',
  jener: 'jen', jene: 'jen', jenes: 'jen', jenen: 'jen', jenem: 'jen',
  jeder: 'jeder', jede: 'jeder', jedes: 'jeder', jeden: 'jeder', jedem: 'jeder',
  welcher: 'welche', welches: 'welche', welchen: 'welche', welchem: 'welche',
  beide: 'beide', beiden: 'beide', beides: 'beide',
  derselbe: 'derselbe', dieselbe: 'derselbe', dasselbe: 'derselbe',
  denselben: 'derselbe', demselben: 'derselbe', derselben: 'derselbe',
  dieselben: 'derselbe', desselben: 'derselbe',
  dessen: 'der', deren: 'der', denen: 'der',
  nächste: 'nächst', nächsten: 'nächst', nächster: 'nächst', nächstes: 'nächst',
  meiste: 'meist', meisten: 'meist', meister: 'meist',
  besser: 'gut', bessere: 'gut', besseren: 'gut', beste: 'gut', besten: 'gut',
  mehr: 'mehr', meer: 'meer',
  höher: 'hoch', höhere: 'hoch', höheren: 'hoch', höchste: 'hoch', höchsten: 'hoch',
  größer: 'groß', größere: 'groß', größten: 'groß', größte: 'groß',
  länger: 'lang', längere: 'lang', längsten: 'lang',
  teurer: 'teuer', teure: 'teuer', teuren: 'teuer',
};

interface Rule {
  via: string;
  /** Returns candidate base forms for a lower-cased token. */
  apply: (word: string) => string[];
}

const has = (word: string, ending: string): boolean =>
  word.length > ending.length + 1 && word.endsWith(ending);

const strip = (word: string, ending: string): string =>
  word.slice(0, word.length - ending.length);

/** ä→a, ö→o, ü→u — undoes the umlaut a plural or a present tense added. */
export function unumlaut(word: string): string {
  return word.replace(/äu/g, 'au').replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u');
}

const RULES: Rule[] = [
  {
    via: 'verb-infinitive',
    apply: (word) => (has(word, 'en') || has(word, 'eln') || has(word, 'ern') ? [word] : []),
  },
  {
    via: 'verb-present',
    apply: (word) => {
      const out: string[] = [];
      for (const ending of ['est', 'st', 'et', 't', 'e']) {
        if (!has(word, ending)) continue;
        const stem = strip(word, ending);
        out.push(`${stem}en`, `${stem}n`);
        // fährt → fahren, spricht → sprechen need the vowel put back.
        const plain = unumlaut(stem);
        if (plain !== stem) out.push(`${plain}en`);
      }
      return out;
    },
  },
  {
    via: 'verb-preterite',
    apply: (word) => {
      const out: string[] = [];
      for (const ending of ['test', 'tet', 'ten', 'te']) {
        if (!has(word, ending)) continue;
        const stem = strip(word, ending);
        out.push(`${stem}en`, `${stem}n`);
      }
      return out;
    },
  },
  {
    via: 'participle',
    apply: (word) => {
      if (!word.startsWith('ge')) return [];
      const rest = word.slice(2);
      const out: string[] = [];
      if (rest.endsWith('en')) out.push(rest);
      if (rest.endsWith('t')) out.push(`${strip(rest, 't')}en`);
      const plain = unumlaut(rest);
      if (plain !== rest && plain.endsWith('en')) out.push(plain);
      return out;
    },
  },
  {
    via: 'separable-participle',
    apply: (word) => {
      // aufgestanden → auf + gestanden → aufstehen
      const prefixes = ['auf', 'aus', 'ein', 'mit', 'nach', 'vor', 'zu', 'ab', 'an', 'über', 'um', 'durch', 'zurück', 'weg', 'los', 'her', 'hin'];
      const out: string[] = [];
      for (const prefix of prefixes) {
        if (!word.startsWith(`${prefix}ge`)) continue;
        const rest = word.slice(prefix.length + 2);
        if (rest.endsWith('en')) out.push(`${prefix}${rest}`);
        if (rest.endsWith('t')) out.push(`${prefix}${strip(rest, 't')}en`);
      }
      return out;
    },
  },
  {
    via: 'noun-plural',
    apply: (word) => {
      const out: string[] = [];
      for (const ending of ['innen', 'nen', 'en', 'er', 'se', 'e', 'n', 's']) {
        if (!has(word, ending)) continue;
        const stem = strip(word, ending);
        out.push(stem);
        const plain = unumlaut(stem);
        if (plain !== stem) out.push(plain);
      }
      // Häuser → Haus, Bücher → Buch: undo the umlaut on the whole word too.
      const plain = unumlaut(word);
      if (plain !== word) out.push(plain);
      return out;
    },
  },
  {
    via: 'adjective-ending',
    apply: (word) => {
      const out: string[] = [];
      for (const ending of ['sten', 'ste', 'eren', 'ere', 'em', 'en', 'er', 'es', 'e']) {
        if (!has(word, ending)) continue;
        out.push(strip(word, ending));
      }
      return out;
    },
  },
  {
    via: 'genitive',
    apply: (word) => (has(word, 'es') ? [strip(word, 'es')] : has(word, 's') ? [strip(word, 's')] : []),
  },
];

const isCapitalised = (word: string): boolean => {
  const first = word.charAt(0);
  return first !== '' && first === first.toUpperCase() && first !== first.toLowerCase();
};

/** Restores the capitalisation a German noun must have. */
function cased(candidate: string, wasCapitalised: boolean): string {
  if (!wasCapitalised) return candidate;
  return candidate.charAt(0).toUpperCase() + candidate.slice(1);
}

export interface LemmatiseOptions {
  /** Returns true when the lexicon has an entry for this exact form. */
  has: (candidate: string) => boolean;
  /**
   * Optional last resort: split a compound and return its head, so
   * "Kühlschranktür" can be understood from "Tür" even though the whole word is
   * in no dictionary.
   */
  compoundHead?: (word: string) => string | undefined;
}

export function lemmatize(token: string, options: LemmatiseOptions): LemmaResult {
  const surface = token.trim().replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
  const capitalised = isCapitalised(surface);
  const lower = surface.toLowerCase();
  const tried: string[] = [];

  const check = (candidate: string, via: string): LemmaResult | null => {
    if (candidate.length < 2) return null;
    const forms = capitalised ? [cased(candidate, true), candidate] : [candidate];
    for (const form of forms) {
      if (tried.includes(form)) continue;
      tried.push(form);
      if (options.has(form)) {
        return { lemma: form, via, known: true, candidates: [...tried] };
      }
    }
    return null;
  };

  // 1. The surface form itself. Most tokens in running text are already the
  //    lemma, and trying anything else first would mangle them.
  const asIs = check(lower, 'surface');
  if (asIs) return asIs;

  // 2. Preposition + article contractions, before anything else can mangle them.
  const contracted = CONTRACTIONS[lower];
  if (contracted) {
    const hit = check(contracted, 'contraction');
    if (hit) return hit;
    return { lemma: contracted, via: 'contraction', known: false, candidates: [...tried] };
  }

  // 3. Closed-class and irregular forms.
  const irregular = IRREGULAR[lower];
  if (irregular) {
    const hit = check(irregular, 'irregular');
    if (hit) return hit;
    return { lemma: irregular, via: 'irregular', known: false, candidates: [...tried] };
  }

  // 4. Suffix rules, in order.
  for (const rule of RULES) {
    for (const candidate of rule.apply(lower)) {
      const hit = check(candidate, rule.via);
      if (hit) return hit;
    }
  }

  // 5. A compound nobody has listed: understand it through its head.
  const head = options.compoundHead?.(surface);
  if (head) {
    const hit = check(head.toLowerCase(), 'compound-head');
    if (hit) return { ...hit, lemma: cased(hit.lemma, true) };
  }

  // 6. Best effort, honestly flagged. The surface form is returned verbatim
  //    rather than re-cased: nothing matched, so lower-casing and re-capitalising
  //    only destroys information — it turned "Baden-Württemberg" into
  //    "Baden-württemberg" and "DDR" into "Ddr".
  return {
    lemma: capitalised ? surface : lower,
    via: 'unknown',
    known: false,
    candidates: [...tried],
  };
}

/** Every base form this token could plausibly reduce to, for offline analysis. */
export function candidateLemmas(token: string): string[] {
  const lower = token.trim().toLowerCase();
  const out = new Set<string>([lower]);
  const contracted = CONTRACTIONS[lower];
  if (contracted) out.add(contracted);
  const irregular = IRREGULAR[lower];
  if (irregular) out.add(irregular);
  for (const rule of RULES) {
    for (const candidate of rule.apply(lower)) out.add(candidate);
  }
  return [...out];
}
