/**
 * The word order builder (SPEC §3.4c).
 *
 * Tiles are dragged into a row and checked against `engine/wordOrder.ts`. An
 * invalid arrangement shakes and NAMES the rule it broke — "the finite verb has
 * to be the second constituent" rather than "wrong" — and the violation is
 * logged under its own `order.*` tag.
 *
 * The Satzklammer is drawn as a literal bracket under the tiles, because once
 * you can see the verb split around the middle field, V2 and verb-final stop
 * being two rules and become one shape.
 *
 * The "front a different element" challenge exists because word order in German
 * is a rhetorical choice, and a builder that only ever accepts one answer would
 * teach the opposite.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  assignFields,
  legalFrontings,
  renderTiles,
  validateOrder,
  type ClauseKind,
  type Tile,
  type Violation,
} from '../../engine/wordOrder';
import { recordDrillAttempt } from '../../srs/drillLog';
import { useHotkeys } from '../../lib/hotkeys';

interface Puzzle {
  id: string;
  kind: ClauseKind;
  english: string;
  tiles: Tile[];
  /** What the drill is exercising, for the header. */
  focus: string;
}

const t = (id: string, text: string, role: Tile['role']): Tile => ({ id, text, role });

const PUZZLES: Puzzle[] = [
  {
    id: 'wo1',
    kind: 'main',
    english: "I'm travelling to Berlin tomorrow by train because of work.",
    focus: 'TeKaMoLo in the middle field',
    tiles: [
      t('a', 'Ich', 'subject'),
      t('b', 'fahre', 'finite-verb'),
      t('c', 'morgen', 'temporal'),
      t('d', 'wegen der Arbeit', 'kausal'),
      t('e', 'mit dem Zug', 'modal-adverb'),
      t('f', 'nach Berlin', 'lokal'),
    ],
  },
  {
    id: 'wo2',
    kind: 'main',
    english: 'I saw a film yesterday.',
    focus: 'the Satzklammer',
    tiles: [
      t('a', 'Ich', 'subject'),
      t('b', 'habe', 'finite-verb'),
      t('c', 'gestern', 'temporal'),
      t('d', 'einen Film', 'object-acc'),
      t('e', 'gesehen', 'participle'),
    ],
  },
  {
    id: 'wo3',
    kind: 'main',
    english: 'I get up at six every day.',
    focus: 'separable prefix closes the bracket',
    tiles: [
      t('a', 'Ich', 'subject'),
      t('b', 'stehe', 'finite-verb'),
      t('c', 'jeden Tag', 'temporal'),
      t('d', 'um sechs Uhr', 'temporal'),
      t('e', 'auf', 'separable-prefix'),
    ],
  },
  {
    id: 'wo4',
    kind: 'subordinate',
    english: '…because I saw a film yesterday.',
    focus: 'verb-final after a subordinating conjunction',
    tiles: [
      t('a', 'weil', 'conjunction'),
      t('b', 'ich', 'pronoun-nom'),
      t('c', 'gestern', 'temporal'),
      t('d', 'einen Film', 'object-acc'),
      t('e', 'gesehen', 'participle'),
      t('f', 'habe', 'finite-verb'),
    ],
  },
  {
    id: 'wo5',
    kind: 'subordinate',
    english: '…because I had to work yesterday.',
    focus: 'the double-infinitive exception',
    tiles: [
      t('a', 'weil', 'conjunction'),
      t('b', 'ich', 'pronoun-nom'),
      t('c', 'gestern', 'temporal'),
      t('d', 'habe', 'finite-verb'),
      t('e', 'arbeiten', 'infinitive'),
      t('f', 'müssen', 'modal-infinitive'),
    ],
  },
  {
    id: 'wo6',
    kind: 'main',
    english: "I'm giving the man the book.",
    focus: 'noun objects: dative before accusative',
    tiles: [
      t('a', 'Ich', 'subject'),
      t('b', 'gebe', 'finite-verb'),
      t('c', 'dem Mann', 'object-dat'),
      t('d', 'das Buch', 'object-acc'),
    ],
  },
  {
    id: 'wo7',
    kind: 'main',
    english: "I'm giving it to him.",
    focus: 'pronouns: accusative before dative — the reversal',
    tiles: [
      t('a', 'Ich', 'subject'),
      t('b', 'gebe', 'finite-verb'),
      t('c', 'es', 'pronoun-acc'),
      t('d', 'ihm', 'pronoun-dat'),
    ],
  },
  {
    id: 'wo8',
    kind: 'main',
    english: "I gave it to the man.",
    focus: 'pronouns move left, ahead of noun phrases',
    tiles: [
      t('a', 'Ich', 'subject'),
      t('b', 'habe', 'finite-verb'),
      t('c', 'es', 'pronoun-acc'),
      t('d', 'dem Mann', 'object-dat'),
      t('e', 'gegeben', 'participle'),
    ],
  },
  {
    id: 'wo9',
    kind: 'main',
    english: "I haven't read the book.",
    focus: 'where nicht sits',
    tiles: [
      t('a', 'Ich', 'subject'),
      t('b', 'habe', 'finite-verb'),
      t('c', 'das Buch', 'object-acc'),
      t('d', 'nicht', 'negation'),
      t('e', 'gelesen', 'participle'),
    ],
  },
  {
    id: 'wo10',
    kind: 'question-yesno',
    english: 'Are you travelling to Berlin tomorrow?',
    focus: 'a yes/no question has an empty Vorfeld',
    tiles: [
      t('a', 'Fährst', 'finite-verb'),
      t('b', 'du', 'pronoun-nom'),
      t('c', 'morgen', 'temporal'),
      t('d', 'nach Berlin', 'lokal'),
    ],
  },
];

function shuffle<T>(list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const FIELD_LABEL: Record<string, string> = {
  vorfeld: 'Vorfeld',
  'left-bracket': 'linke Klammer',
  mittelfeld: 'Mittelfeld',
  'right-bracket': 'rechte Klammer',
  nachfeld: 'Nachfeld',
};

export function WordOrderBuilder() {
  const navigate = useNavigate();
  const [puzzleIndex, setPuzzleIndex] = useState(0);
  const [order, setOrder] = useState<Tile[]>([]);
  const [pool, setPool] = useState<Tile[]>([]);
  const [violations, setViolations] = useState<Violation[]>([]);
  const [shake, setShake] = useState(false);
  const [solved, setSolved] = useState(false);
  const [challengeFronting, setChallengeFronting] = useState<Tile | null>(null);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const startedAt = useRef(Date.now());

  const puzzle = PUZZLES[puzzleIndex]!;

  const reset = useCallback((index: number) => {
    const next = PUZZLES[index]!;
    setOrder([]);
    setPool(shuffle(next.tiles));
    setViolations([]);
    setSolved(false);
    setChallengeFronting(null);
    startedAt.current = Date.now();
  }, []);

  useEffect(() => reset(puzzleIndex), [puzzleIndex, reset]);

  const place = (tile: Tile): void => {
    if (solved) return;
    setPool((current) => current.filter((entry) => entry.id !== tile.id));
    setOrder((current) => [...current, tile]);
    setViolations([]);
  };

  const remove = (tile: Tile): void => {
    if (solved) return;
    setOrder((current) => current.filter((entry) => entry.id !== tile.id));
    setPool((current) => [...current, tile]);
    setViolations([]);
  };

  const check = useCallback((): void => {
    if (pool.length > 0 || order.length === 0) return;
    const result = validateOrder(order, puzzle.kind);

    // The extra constraint of the fronting challenge: a specific tile must lead.
    const frontingOk =
      !challengeFronting || order[0]?.id === challengeFronting.id;

    if (result.valid && frontingOk) {
      setSolved(true);
      setViolations([]);
      setScore((s) => ({ right: s.right + 1, total: s.total + 1 }));
      void recordDrillAttempt({
        ts: Date.now(),
        module: 'grammar',
        drill: 'word-order',
        itemId: `order:${puzzle.id}${challengeFronting ? `:front-${challengeFronting.id}` : ''}`,
        ruleId: puzzle.kind,
        skillTags: [],
        correct: true,
        score: 1,
        answer: renderTiles(order),
        expected: renderTiles(order),
        latencyMs: Date.now() - startedAt.current,
      });
      return;
    }

    const found: Violation[] = frontingOk
      ? result.violations
      : [
          {
            rule: 'order.v2',
            label: 'Fronting',
            message: `The challenge is to put “${challengeFronting?.text}” in the Vorfeld — it has to be the one constituent before the finite verb.`,
            tileIds: challengeFronting ? [challengeFronting.id] : [],
          },
          ...result.violations,
        ];

    setViolations(found);
    setShake(true);
    setTimeout(() => setShake(false), 420);
    setScore((s) => ({ ...s, total: s.total + 1 }));

    // One error event per rule broken, so the log says which rule, not "order".
    void recordDrillAttempt({
      ts: Date.now(),
      module: 'grammar',
      drill: 'word-order',
      itemId: `order:${puzzle.id}`,
      ruleId: puzzle.kind,
      skillTags: [...new Set(found.map((violation) => violation.rule))],
      correct: false,
      score: 0,
      answer: renderTiles(order),
      expected: puzzle.focus,
      latencyMs: Date.now() - startedAt.current,
    });
  }, [pool.length, order, puzzle, challengeFronting]);

  /** "Now front a different element" — the same tiles, a different emphasis. */
  const startFrontingChallenge = (): void => {
    const options = legalFrontings(order, puzzle.kind);
    const alternatives = options
      .map((option) => option[0]!)
      .filter((tile) => tile.id !== order[0]?.id);
    if (alternatives.length === 0) return;
    const target = alternatives[Math.floor(Math.random() * alternatives.length)]!;
    setChallengeFronting(target);
    setPool(shuffle(order));
    setOrder([]);
    setSolved(false);
    setViolations([]);
    startedAt.current = Date.now();
  };

  useHotkeys({
    Escape: () => navigate('/grammar'),
    Enter: () => (solved ? setPuzzleIndex((i) => (i + 1) % PUZZLES.length) : check()),
    Backspace: () => {
      const last = order[order.length - 1];
      if (last) remove(last);
    },
  });

  const fields = useMemo(
    () => (order.length > 0 ? assignFields(order, puzzle.kind) : []),
    [order, puzzle.kind],
  );
  const badTiles = new Set(violations.flatMap((violation) => violation.tileIds));

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex items-center gap-3 text-2xs text-ink-600">
        <button type="button" onClick={() => navigate('/grammar')} className="hover:text-ink-300">
          ← Grammar <span className="kbd">esc</span>
        </button>
        <span className="ml-auto font-mono">
          {score.right}/{score.total} · {puzzleIndex + 1}/{PUZZLES.length}
        </span>
      </div>

      <header className="mb-5">
        <p className="text-2xs uppercase tracking-wider text-almost">{puzzle.focus}</p>
        <h1 className="mt-1 text-lg text-ink-50">{puzzle.english}</h1>
        {challengeFronting && (
          <p className="mt-2 rounded border border-almost/40 bg-almost/10 px-3 py-2 text-2xs text-almost">
            Same sentence, different emphasis: start it with “{challengeFronting.text}”.
          </p>
        )}
      </header>

      {/* the built row */}
      <div
        className={`min-h-[76px] rounded-lg border-2 border-dashed p-3 transition-transform ${
          shake ? 'animate-[shake_0.4s]' : ''
        } ${solved ? 'border-ok/60 bg-ok/5' : violations.length > 0 ? 'border-bad/60' : 'border-ink-700'}`}
        style={shake ? { animationName: 'shake' } : undefined}
      >
        <div className="flex flex-wrap gap-2">
          {order.length === 0 && (
            <span className="px-1 py-2 text-2xs text-ink-700">click tiles below to build</span>
          )}
          {order.map((tile) => (
            <button
              key={tile.id}
              type="button"
              onClick={() => remove(tile)}
              className={`rounded-md border px-3 py-2 text-sm transition-colors ${
                badTiles.has(tile.id)
                  ? 'border-bad bg-bad/15 text-bad'
                  : solved
                    ? 'border-ok/50 bg-ok/10 text-ink-100'
                    : 'border-ink-600 bg-ink-850 text-ink-100 hover:border-ink-400'
              }`}
            >
              {tile.text}
            </button>
          ))}
        </div>
      </div>

      {/* the Satzklammer, drawn */}
      {fields.length > 0 && (
        <div className="mt-2 flex gap-1 text-2xs">
          {fields
            .filter((field) => field.tiles.length > 0)
            .map((field) => (
              <div
                key={field.field}
                className={`flex-1 rounded px-2 py-1 text-center ${
                  field.field === 'left-bracket' || field.field === 'right-bracket'
                    ? 'bg-almost/15 text-almost'
                    : 'bg-ink-900 text-ink-600'
                }`}
                style={{ flexGrow: Math.max(1, field.tiles.length) }}
              >
                {field.field === 'left-bracket' && '⟦ '}
                {FIELD_LABEL[field.field]}
                {field.field === 'right-bracket' && ' ⟧'}
              </div>
            ))}
        </div>
      )}

      {/* the pool */}
      <div className="mt-5 flex flex-wrap gap-2">
        {pool.map((tile) => (
          <button
            key={tile.id}
            type="button"
            onClick={() => place(tile)}
            className="rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-ink-200 transition-colors hover:border-ink-500 hover:text-ink-50"
          >
            {tile.text}
          </button>
        ))}
      </div>

      {violations.length > 0 && (
        <ul className="mt-5 space-y-2">
          {violations.map((violation, index) => (
            <li key={index} className="rounded-lg border border-bad/40 bg-bad/5 p-3">
              <span className="font-mono text-2xs text-bad">{violation.label}</span>
              <span className="ml-2 rounded bg-ink-850 px-1 font-mono text-2xs text-ink-400">
                {violation.rule}
              </span>
              <p className="mt-1 text-2xs leading-relaxed text-ink-300">{violation.message}</p>
            </li>
          ))}
        </ul>
      )}

      {solved && (
        <div className="mt-5 rounded-lg border border-ok/50 bg-ok/5 p-4">
          <p className="text-sm text-ok">✓ That works</p>
          <p className="mt-1 text-base text-ink-100">{renderTiles(order)}</p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={startFrontingChallenge}
              className="btn text-2xs"
              disabled={legalFrontings(order, puzzle.kind).length < 2}
            >
              Front a different element
            </button>
            <button
              type="button"
              onClick={() => setPuzzleIndex((i) => (i + 1) % PUZZLES.length)}
              className="btn-primary text-2xs"
            >
              Next sentence <span className="kbd">↵</span>
            </button>
          </div>
        </div>
      )}

      {!solved && (
        <button
          type="button"
          onClick={check}
          disabled={pool.length > 0}
          className="btn-primary mt-5 w-full justify-center disabled:opacity-40"
        >
          Check <span className="kbd">↵</span>
        </button>
      )}
    </div>
  );
}
