/**
 * The Case Machine (SPEC §3.4a).
 *
 * Case is framed throughout as a QUESTION ASKED BY A VERB OR PREPOSITION, never
 * as a standalone table. Every card here shows the asker, and a verb is never
 * shown without its preposition and case as one unit — "warten auf +A" is the
 * item, not "warten".
 *
 * Four decks, because they are four genuinely different things: prepositions
 * with a fixed case (nothing to decide), the two-way prepositions (decided by
 * motion, and taught in the sandbox), the dative verbs (a closed list), and
 * verb+preposition valency (~80 items, pure B1/B2 exam gold).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { loadVerbs, loadWechsel } from '../../content/load';
import { recordDrillAttempt } from '../../srs/drillLog';
import { strictKey } from '../../engine/normalize';
import { useHotkeys } from '../../lib/hotkeys';
import { useSettings } from '../../store/settings';
import { AnswerInput, type AnswerInputHandle } from '../../components/AnswerInput';
import type { SkillTag } from '../../types';

type Deck = 'fixed' | 'dative-verbs' | 'valency' | 'da-wo';

const DECK_LABEL: Record<Deck, string> = {
  fixed: 'Fixed-case prepositions',
  'dative-verbs': 'Dative verbs',
  valency: 'Verb + preposition',
  'da-wo': 'da- and wo- compounds',
};

interface Card {
  id: string;
  /** What asks the question. */
  asker: string;
  prompt: string;
  answer: string[];
  /** Shown after the answer. */
  explanation: string;
  example: string;
  exampleEnglish?: string;
  skillTag: SkillTag;
  ruleId: string;
  note?: string;
}

const CASE_NAME: Record<string, string> = {
  acc: 'Akkusativ',
  dat: 'Dativ',
  gen: 'Genitiv',
  nom: 'Nominativ',
};

/**
 * da-/wo- compounds. Generated from the valency pairs rather than authored,
 * because they are fully derivable: da(r) + preposition, wo(r) + preposition,
 * with the -r- appearing before a vowel.
 */
function daForm(prep: string): string {
  return /^[aeiouäöü]/.test(prep) ? `dar${prep}` : `da${prep}`;
}
function woForm(prep: string): string {
  return /^[aeiouäöü]/.test(prep) ? `wor${prep}` : `wo${prep}`;
}

function buildDecks(): Record<Deck, Card[]> {
  const verbs = loadVerbs();
  const wechsel = loadWechsel();

  const fixed: Card[] = [
    ...wechsel.fixedAccusative.prepositions.map((prep) => ({
      id: `fix:acc:${prep.prep}`,
      asker: prep.prep,
      prompt: `Which case does “${prep.prep}” ask for?`,
      answer: ['akkusativ', 'akk', 'acc', 'accusative'],
      explanation: `${prep.prep} always takes the accusative — it never asks wohin/wo, so there is nothing to decide.`,
      example: prep.example,
      skillTag: 'case.acc.after-verb' as SkillTag,
      ruleId: 'fixed-acc',
      ...(prep.note ? { note: prep.note } : {}),
    })),
    ...wechsel.fixedDative.prepositions.map((prep) => ({
      id: `fix:dat:${prep.prep}`,
      asker: prep.prep,
      prompt: `Which case does “${prep.prep}” ask for?`,
      answer: ['dativ', 'dat', 'dative'],
      explanation: `${prep.prep} always takes the dative.`,
      example: prep.example,
      skillTag: 'case.dat.after-verb' as SkillTag,
      ruleId: 'fixed-dat',
      ...(prep.note ? { note: prep.note } : {}),
    })),
  ];

  const dativeVerbs: Card[] = verbs.dativeVerbs.map((verb) => ({
    id: `datv:${verb.verb}`,
    asker: verb.verb,
    prompt: `“${verb.verb}” — ${verb.gloss}. Which case does it take?`,
    answer: ['dativ', 'dat', 'dative'],
    explanation:
      `${verb.verb} takes the dative and has NO accusative object at all.` +
      (verb.trap ? ` ${verb.trap}` : ''),
    example: verb.example,
    exampleEnglish: verb.exampleEnglish,
    skillTag: 'case.dat.after-verb' as SkillTag,
    ruleId: 'dative-verb',
  }));

  const valency: Card[] = verbs.valency.map((pair) => ({
    id: `val:${pair.id}`,
    asker: pair.verb,
    prompt: `“${pair.verb}” — ${pair.gloss}. Which preposition and case?`,
    answer: [
      `${pair.prep} ${pair.case}`,
      `${pair.prep}+${pair.case}`,
      `${pair.prep} + ${pair.case}`,
      `${pair.prep} ${CASE_NAME[pair.case] ?? pair.case}`,
    ],
    explanation: `${pair.verb} ${pair.prep} + ${CASE_NAME[pair.case] ?? pair.case}. Learn the three together as one unit — the verb alone is not the item.`,
    example: pair.example,
    exampleEnglish: pair.exampleEnglish,
    skillTag: 'verb.valency-prep' as SkillTag,
    ruleId: `valency:${pair.prep}`,
    ...(pair.note ? { note: pair.note } : {}),
  }));

  // Only prepositional-object verbs form da-/wo- compounds, and only with a
  // handful of prepositions, so this is drawn from the valency deck.
  const seen = new Set<string>();
  const daWo: Card[] = [];
  for (const pair of verbs.valency) {
    if (seen.has(pair.prep) || pair.case === 'nom') continue;
    seen.add(pair.prep);
    daWo.push({
      id: `dawo:${pair.prep}`,
      asker: pair.prep,
      prompt: `“${pair.verb} ${pair.prep}” — what are the da- and wo- forms?`,
      answer: [
        `${daForm(pair.prep)} ${woForm(pair.prep)}`,
        `${daForm(pair.prep)}, ${woForm(pair.prep)}`,
        `${daForm(pair.prep)}/${woForm(pair.prep)}`,
      ],
      explanation:
        `da${/^[aeiouäöü]/.test(pair.prep) ? 'r' : ''}- for a thing already mentioned, ` +
        `wo${/^[aeiouäöü]/.test(pair.prep) ? 'r' : ''}- to ask about one. ` +
        `The -r- appears only before a vowel, which is why it is ${daForm(pair.prep)} and not *da${pair.prep}.`,
      example: `Ich warte darauf. — Worauf wartest du?`,
      skillTag: 'verb.valency-prep' as SkillTag,
      ruleId: 'da-wo',
    });
  }

  return { fixed, 'dative-verbs': dativeVerbs, valency, 'da-wo': daWo };
}

function accepts(card: Card, given: string): boolean {
  const key = strictKey(given);
  return card.answer.some((option) => strictKey(option) === key);
}

export function CaseMachine() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const settings = useSettings((state) => state.settings);
  const decks = useMemo(() => buildDecks(), []);

  const initial = (params.get('deck') as Deck) || 'valency';
  const [deck, setDeck] = useState<Deck>(initial in decks ? initial : 'valency');
  const [queue, setQueue] = useState<Card[]>([]);
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const inputRef = useRef<AnswerInputHandle>(null);
  const startedAt = useRef(Date.now());

  const reshuffle = useCallback(
    (which: Deck) => {
      setQueue([...decks[which]].sort(() => Math.random() - 0.5));
      setIndex(0);
      setAnswer('');
      setRevealed(false);
    },
    [decks],
  );

  useEffect(() => reshuffle(deck), [deck, reshuffle]);
  useEffect(() => {
    setAnswer('');
    setRevealed(false);
    startedAt.current = Date.now();
    inputRef.current?.focus();
  }, [index]);

  const card = queue[index];

  const submit = useCallback((): void => {
    if (!card) return;
    if (revealed) {
      setIndex((value) => (value + 1 >= queue.length ? 0 : value + 1));
      return;
    }
    if (answer.trim().length === 0) return;

    const correct = accepts(card, answer);
    setRevealed(true);
    setScore((s) => ({ right: s.right + (correct ? 1 : 0), total: s.total + 1 }));

    void recordDrillAttempt({
      ts: Date.now(),
      module: 'grammar',
      drill: 'case-machine',
      itemId: card.id,
      ruleId: card.ruleId,
      skillTags: [card.skillTag],
      correct,
      score: correct ? 1 : 0,
      answer,
      expected: card.answer[0] ?? '',
      latencyMs: Date.now() - startedAt.current,
    });
  }, [card, revealed, answer, queue.length]);

  useHotkeys({
    Enter: { allowInInput: true, run: submit },
    Escape: { allowInInput: true, run: () => navigate('/grammar') },
  });

  if (!card) return null;
  const correct = revealed && accepts(card, answer);

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center gap-3 text-2xs text-ink-600">
        <button type="button" onClick={() => navigate('/grammar')} className="hover:text-ink-300">
          ← Grammar <span className="kbd">esc</span>
        </button>
        <span className="ml-auto font-mono">
          {score.right}/{score.total} · {index + 1}/{queue.length}
        </span>
      </div>

      <nav className="mb-5 grid grid-cols-2 gap-1 rounded-lg border border-ink-700 bg-ink-900 p-1 sm:grid-cols-4">
        {(Object.keys(DECK_LABEL) as Deck[]).map((entry) => (
          <button
            key={entry}
            type="button"
            onClick={() => setDeck(entry)}
            className={`rounded-md px-2 py-1.5 text-2xs transition-colors ${
              deck === entry ? 'bg-ink-800 text-ink-50' : 'text-ink-400 hover:text-ink-200'
            }`}
          >
            {DECK_LABEL[entry]}
            <span className="ml-1 text-ink-600">{decks[entry].length}</span>
          </button>
        ))}
      </nav>

      <div className="mb-5 rounded-lg border border-ink-700 bg-ink-900 p-5">
        <p className="text-2xs uppercase tracking-wider text-ink-600">Who is asking</p>
        <p className="mt-1 font-mono text-2xl text-almost">{card.asker}</p>
        <p className="mt-3 text-sm leading-relaxed text-ink-200">{card.prompt}</p>
      </div>

      <AnswerInput
        ref={inputRef}
        value={answer}
        onChange={setAnswer}
        disabled={revealed}
        autoConvert={settings.umlautAutoConvert}
        autoConvertSS={settings.umlautAutoConvertSS}
        placeholder={deck === 'valency' ? 'z. B. auf acc' : 'Akkusativ / Dativ / Genitiv'}
        aria-label="Your answer"
      />

      {revealed && (
        <div className="mt-4 space-y-3">
          <div
            className={`rounded-lg border p-4 ${
              correct ? 'border-ok/50 bg-ok/5' : 'border-bad/50 bg-bad/5'
            }`}
          >
            <p className={`text-sm ${correct ? 'text-ok' : 'text-bad'}`}>
              {correct ? '✓ Correct' : `✕ ${card.answer[0]}`}
            </p>
            <p className="mt-2 text-2xs leading-relaxed text-ink-300">{card.explanation}</p>
            {card.note && (
              <p className="mt-1.5 rounded bg-ink-950/60 px-2 py-1.5 text-2xs leading-relaxed text-almost">
                {card.note}
              </p>
            )}
          </div>
          <div className="rounded-lg border border-ink-700 bg-ink-900 p-4">
            <p className="text-base text-ink-100">{card.example}</p>
            {card.exampleEnglish && (
              <p className="mt-1 text-2xs text-ink-500">{card.exampleEnglish}</p>
            )}
          </div>
        </div>
      )}

      <button type="button" onClick={submit} className="btn-primary mt-4 w-full justify-center">
        {revealed ? 'Next' : 'Check'} <span className="kbd">↵</span>
      </button>
    </div>
  );
}
