/**
 * The adjective ending engine (SPEC §3.4b).
 *
 * There is no 48-cell table on this screen. There is one rule — a noun phrase
 * shows gender and case EXACTLY ONCE — and three slots that light up to show
 * where that signal currently lives. Pick an ending that duplicates the signal
 * and two slots glow; pick one that drops it and none do.
 *
 * The reference grid exists behind a disclosure, because a table you choose to
 * open is a lookup and a table you are shown first is a teaching method.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  buildNounPhrase,
  CASES,
  declineAdjective,
  determinerKind,
  determinerSignals,
  diagnoseEnding,
  POSSIBLE_ENDINGS,
  referenceGrid,
  SLOTS,
  type Case,
  type DeterminerKind,
  type Slot,
} from '../../engine/declension';
import { recordDrillAttempt } from '../../srs/drillLog';
import { useHotkeys } from '../../lib/hotkeys';
import type { Gender, SkillTag } from '../../types';

const CASE_LABEL: Record<Case, string> = {
  nom: 'Nominativ',
  acc: 'Akkusativ',
  dat: 'Dativ',
  gen: 'Genitiv',
};

const SLOT_LABEL: Record<Slot, string> = { m: 'maskulin', f: 'feminin', n: 'neutrum', pl: 'Plural' };

/** Adjectives and nouns for the infinite generator. */
const ADJECTIVES = ['gut', 'alt', 'neu', 'klein', 'groß', 'kalt', 'warm', 'schön', 'teuer', 'jung'];

interface NounEntry {
  noun: string;
  gender: Gender;
  plural: string;
  gloss: string;
}

const NOUNS: NounEntry[] = [
  { noun: 'Wein', gender: 'm', plural: 'Weine', gloss: 'wine' },
  { noun: 'Tisch', gender: 'm', plural: 'Tische', gloss: 'table' },
  { noun: 'Mann', gender: 'm', plural: 'Männer', gloss: 'man' },
  { noun: 'Milch', gender: 'f', plural: 'Milchsorten', gloss: 'milk' },
  { noun: 'Stadt', gender: 'f', plural: 'Städte', gloss: 'city' },
  { noun: 'Frau', gender: 'f', plural: 'Frauen', gloss: 'woman' },
  { noun: 'Wasser', gender: 'n', plural: 'Wasser', gloss: 'water' },
  { noun: 'Haus', gender: 'n', plural: 'Häuser', gloss: 'house' },
  { noun: 'Kind', gender: 'n', plural: 'Kinder', gloss: 'child' },
  { noun: 'Auto', gender: 'n', plural: 'Autos', gloss: 'car' },
];

const DETERMINERS: (string | null)[] = [null, 'der', 'ein', 'dieser', 'kein', 'mein'];

interface Item {
  determiner: string | null;
  adjective: string;
  entry: NounEntry;
  number: 'sg' | 'pl';
  case: Case;
}

function pick<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length)]!;
}

function nextItem(): Item {
  const number = Math.random() < 0.25 ? 'pl' : 'sg';
  // ein has no plural, so it cannot be offered there.
  const determiners = number === 'pl' ? DETERMINERS.filter((d) => d !== 'ein') : DETERMINERS;
  return {
    determiner: pick(determiners),
    adjective: pick(ADJECTIVES),
    entry: pick(NOUNS),
    number,
    case: pick(CASES),
  };
}

const TAG_FOR: Record<DeterminerKind, SkillTag> = {
  none: 'adj.strong',
  der: 'adj.weak',
  ein: 'adj.mixed',
};

/** The three slots, with the signal drawn where it actually is. */
function SignalSlots({
  determiner,
  adjective,
  noun,
  signal,
  duplicate,
  missing,
}: {
  determiner: string;
  adjective: string;
  noun: string;
  signal: 'article' | 'adjective' | 'noun' | null;
  duplicate?: boolean;
  missing?: boolean;
}) {
  const slots: { key: 'article' | 'adjective' | 'noun'; label: string; text: string }[] = [
    { key: 'article', label: 'ARTICLE', text: determiner || '—' },
    { key: 'adjective', label: 'ADJECTIVE', text: adjective },
    { key: 'noun', label: 'NOUN', text: noun },
  ];

  return (
    <div>
      <div className="flex gap-2">
        {slots.map((slot) => {
          const lit = signal === slot.key || (duplicate && (slot.key === 'article' || slot.key === 'adjective'));
          return (
            <div
              key={slot.key}
              className={`flex-1 rounded-lg border-2 px-3 py-4 text-center transition-all ${
                lit
                  ? duplicate
                    ? 'border-bad bg-bad/15 shadow-[0_0_18px_-4px] shadow-bad'
                    : 'border-ok bg-ok/10 shadow-[0_0_18px_-4px] shadow-ok'
                  : 'border-ink-700 bg-ink-900'
              }`}
            >
              <div className="text-2xs uppercase tracking-wider text-ink-600">{slot.label}</div>
              <div className="mt-1.5 font-mono text-lg text-ink-50">{slot.text}</div>
              <div className="mt-1 h-4">
                {lit && (
                  <span className={`text-2xs ${duplicate ? 'text-bad' : 'text-ok'}`}>
                    ● signal
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-center text-2xs text-ink-600">
        {duplicate
          ? 'Two signals. The phrase says its gender and case twice.'
          : missing
            ? 'No signal anywhere. Nothing marks the gender or case.'
            : 'Exactly one signal — that is the rule, and it is the whole rule.'}
      </p>
    </div>
  );
}

export function AdjectiveEngine() {
  const navigate = useNavigate();
  const [item, setItem] = useState<Item>(() => nextItem());
  const [answer, setAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const [showGrid, setShowGrid] = useState(false);
  const startedAt = useRef(Date.now());

  const slot: Slot = item.number === 'pl' ? 'pl' : item.entry.gender;
  const kind = determinerKind(item.determiner);
  const target = useMemo(() => declineAdjective(kind, item.case, slot), [kind, item.case, slot]);
  const phrase = useMemo(
    () =>
      buildNounPhrase({
        determiner: item.determiner,
        adjective: item.adjective,
        noun: item.entry.noun,
        gender: item.entry.gender,
        number: item.number,
        case: item.case,
        plural: item.entry.plural,
      }),
    [item],
  );

  const diagnosis = revealed ? diagnoseEnding(kind, item.case, slot, answer) : null;

  const submit = useCallback(
    (ending: string): void => {
      if (revealed) return;
      setAnswer(ending);
      setRevealed(true);
      const result = diagnoseEnding(kind, item.case, slot, ending);
      setScore((s) => ({ right: s.right + (result.correct ? 1 : 0), total: s.total + 1 }));

      void recordDrillAttempt({
        ts: Date.now(),
        module: 'grammar',
        drill: 'adj-ending',
        itemId: `adj:${kind}:${item.case}:${slot}`,
        // Per-PATTERN accuracy, not per-word: the drill trains the signal rule.
        ruleId: `${kind}:${target.strength}`,
        skillTags: [TAG_FOR[kind]],
        correct: result.correct,
        score: result.correct ? 1 : 0,
        answer: ending,
        expected: result.expected,
        latencyMs: Date.now() - startedAt.current,
      });
    },
    [revealed, kind, item.case, slot, target.strength],
  );

  const next = useCallback((): void => {
    setItem(nextItem());
    setAnswer('');
    setRevealed(false);
    startedAt.current = Date.now();
  }, []);

  useHotkeys({
    Escape: () => navigate('/grammar'),
    Enter: () => {
      if (revealed) next();
    },
    '1': () => submit('e'),
    '2': () => submit('en'),
    '3': () => submit('er'),
    '4': () => submit('em'),
    '5': () => submit('es'),
    g: () => setShowGrid((value) => !value),
  });

  const determinerText = phrase.parts.determiner;
  const duplicate = diagnosis?.problem === 'duplicate-signal';
  const missing = diagnosis?.problem === 'missing-signal';

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-5 flex items-center gap-3 text-2xs text-ink-600">
        <button type="button" onClick={() => navigate('/grammar')} className="hover:text-ink-300">
          ← Grammar <span className="kbd">esc</span>
        </button>
        <span className="ml-auto font-mono">
          {score.right}/{score.total}
        </span>
      </div>

      <div className="mb-5 flex items-baseline gap-3">
        <span className="font-mono text-2xs uppercase tracking-wider text-almost">
          {CASE_LABEL[item.case]}
        </span>
        <span className="font-mono text-2xs text-ink-500">{SLOT_LABEL[slot]}</span>
        <span className="ml-auto text-2xs text-ink-600">{item.entry.gloss}</span>
      </div>

      <SignalSlots
        determiner={determinerText}
        adjective={revealed ? item.adjective + diagnosis!.expected : `${item.adjective}—`}
        noun={phrase.parts.noun}
        signal={revealed && diagnosis?.correct ? target.signal : revealed ? null : null}
        {...(duplicate ? { duplicate: true } : {})}
        {...(missing ? { missing: true } : {})}
      />

      {!revealed && (
        <>
          <p className="mt-6 mb-2 text-center text-2xs text-ink-500">
            Which ending does the adjective take?
          </p>
          <div className="grid grid-cols-5 gap-2">
            {POSSIBLE_ENDINGS.map((ending, index) => (
              <button
                key={ending}
                type="button"
                onClick={() => submit(ending)}
                className="btn flex-col justify-center py-3"
              >
                <span className="font-mono text-base text-ink-100">-{ending}</span>
                <span className="kbd mt-1">{index + 1}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {revealed && diagnosis && (
        <div className="mt-6 space-y-4">
          <div
            className={`rounded-lg border p-4 ${
              diagnosis.correct ? 'border-ok/50 bg-ok/5' : 'border-bad/50 bg-bad/5'
            }`}
          >
            <p className={`text-sm ${diagnosis.correct ? 'text-ok' : 'text-bad'}`}>
              {diagnosis.correct ? '✓ Correct' : `✕ It is -${diagnosis.expected}`}
            </p>
            <p className="mt-2 text-xl text-ink-50">{phrase.text}</p>
            <p className="mt-2 text-2xs leading-relaxed text-ink-400">{diagnosis.message}</p>
          </div>

          <div className="rounded-lg border border-ink-700 bg-ink-900 p-4">
            <p className="text-2xs uppercase tracking-wider text-ink-600">Why this ending</p>
            <p className="mt-1.5 text-2xs leading-relaxed text-ink-300">
              {target.why.charAt(0).toUpperCase() + target.why.slice(1)}.
            </p>
            <p className="mt-2 font-mono text-2xs text-ink-500">
              {kind === 'none'
                ? 'no article'
                : kind === 'der'
                  ? 'der-word'
                  : 'ein-word'}{' '}
              · {target.strength} · signal on the {target.signal}
            </p>
          </div>

          <button type="button" onClick={next} className="btn-primary w-full justify-center">
            Next <span className="kbd">↵</span>
          </button>
        </div>
      )}

      <div className="mt-8 border-t border-ink-800 pt-4">
        <button
          type="button"
          onClick={() => setShowGrid((value) => !value)}
          className="text-2xs text-ink-500 transition-colors hover:text-ink-300"
        >
          {showGrid ? '▾' : '▸'} Reference grid <span className="kbd">g</span>
        </button>
        {showGrid && (
          <div className="mt-3 space-y-4">
            <p className="text-2xs leading-relaxed text-ink-600">
              Generated from the same rule the drill uses, so it cannot drift from what you are
              being taught. It is here to look something up, not to learn from — the rule above
              produces every cell of it.
            </p>
            {(['der', 'ein', 'none'] as DeterminerKind[]).map((gridKind) => {
              const grid = referenceGrid(gridKind);
              return (
                <div key={gridKind} className="overflow-x-auto">
                  <p className="mb-1 font-mono text-2xs text-ink-400">
                    {gridKind === 'der' ? 'after a der-word' : gridKind === 'ein' ? 'after an ein-word' : 'no article'}
                  </p>
                  <table className="w-full min-w-[380px] border-collapse text-2xs">
                    <thead>
                      <tr className="text-ink-600">
                        <th className="p-1 text-left font-normal" />
                        {SLOTS.map((s) => (
                          <th key={s} className="p-1 text-left font-normal">
                            {SLOT_LABEL[s]}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="font-mono">
                      {CASES.map((c) => (
                        <tr key={c} className="border-t border-ink-800">
                          <td className="p-1 text-ink-500">{CASE_LABEL[c]}</td>
                          {SLOTS.map((s) => (
                            <td
                              key={s}
                              className={`p-1 ${
                                determinerSignals(gridKind, c, s) ? 'text-ink-400' : 'text-almost'
                              }`}
                            >
                              -{grid[c][s]}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })}
            <p className="text-2xs text-ink-600">
              <span className="text-almost">Amber</span> cells are where the adjective carries the
              signal. Notice there are exactly three of them in the ein-word grid.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
