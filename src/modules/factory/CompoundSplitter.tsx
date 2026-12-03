import { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { GenderChip } from '../../components/GenderChip';
import { loadMorphology, loadGenderRules, genderPredictOptions } from '../../content/load';
import { predictGender } from '../../engine/gender';
import { buildDecomposer, headLabel, partSurface } from '../../engine/morphology';
import type { Compound, CompoundPart } from '../../types';

const PART_LABEL: Record<CompoundPart['type'], string> = {
  stem: 'stem',
  linker: 'Fugen linker',
  prefix: 'prefix',
  suffix: 'suffix',
};

/**
 * The animated decomposition (SPEC §3.3a).
 *
 * Motion is doing real work here, which is the only reason it exists in this
 * app: the parts physically slide apart, so "the head is the last piece" is
 * something you watch happen rather than something you are told.
 */
export function CompoundSplitter({
  compound,
  onPartClick,
}: {
  compound: Compound;
  onPartClick?: (word: string) => void;
}) {
  const reduceMotion = useReducedMotion();
  const rules = useMemo(() => loadGenderRules(), []);
  const options = useMemo(() => genderPredictOptions(), []);
  const verdict = predictGender(compound.word, rules, options);
  const head = headLabel(compound);

  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
        <span className="font-mono text-3xl tracking-tight text-ink-50">{compound.word}</span>
        <GenderChip gender={compound.gender} />
        <span className="ml-auto font-mono text-2xs text-ink-600">{compound.cefr}</span>
      </div>

      <div className="mt-5 flex flex-wrap items-stretch gap-2">
        <AnimatePresence initial={false}>
          {compound.parts.map((part, index) => {
            const isHead = index === compound.headIndex;
            const surface = partSurface(part.text);
            const clickable = part.type === 'stem' && Boolean(onPartClick);
            return (
              <motion.div
                key={`${compound.id}-${index}`}
                layout
                initial={reduceMotion ? false : { opacity: 0, x: -24 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{
                  duration: reduceMotion ? 0 : 0.28,
                  delay: reduceMotion ? 0 : index * 0.09,
                  ease: 'easeOut',
                }}
                className="flex"
              >
                {part.type === 'linker' ? (
                  <div className="flex flex-col items-center justify-center px-1">
                    <span className="font-mono text-lg text-ink-500">{surface}</span>
                    <span className="text-2xs text-ink-600">glue</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={!clickable}
                    onClick={() => clickable && onPartClick?.(surface)}
                    className={`min-w-[5rem] rounded-lg border px-3 py-2 text-left transition-colors ${
                      isHead
                        ? 'border-almost/50 bg-almost/5'
                        : 'border-ink-700 bg-ink-900'
                    } ${clickable ? 'hover:border-ink-500' : 'cursor-default'}`}
                  >
                    <div className="font-mono text-lg text-ink-50">{part.text}</div>
                    {part.gloss && <div className="text-2xs text-ink-400">{part.gloss}</div>}
                    <div className="mt-1 text-2xs text-ink-600">
                      {isHead ? 'HEAD' : PART_LABEL[part.type]}
                    </div>
                  </button>
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>

      <motion.div
        initial={reduceMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: reduceMotion ? 0 : compound.parts.length * 0.09 + 0.1 }}
        className="mt-5 space-y-2"
      >
        <p className="font-mono text-sm text-ink-300">
          “{compound.literal}” = <span className="text-ink-50">{compound.meaning}</span>
        </p>
        <p className="flex flex-wrap items-center gap-2 text-sm text-ink-300">
          <GenderChip gender={compound.gender} showArticle={false} />
          <span>
            from the head <span className="font-mono text-ink-100">{head}</span>, which is always
            the last part.
          </span>
        </p>
        {verdict.rule && (
          <p className="text-2xs leading-relaxed text-ink-500">{verdict.rule.statement}</p>
        )}
        {compound.note && <p className="text-2xs text-ink-500">{compound.note}</p>}
      </motion.div>
    </div>
  );
}

/** The explore tool: type or click a compound and watch it come apart. */
export function CompoundLab() {
  const { compounds } = useMemo(() => loadMorphology(), []);
  const decompose = useMemo(() => buildDecomposer(compounds), [compounds]);
  const [query, setQuery] = useState('Geschwindigkeitsbegrenzung');
  const [history, setHistory] = useState<string[]>([]);

  const current = decompose(query);
  const suggestions = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle.length < 2) return [];
    return compounds
      .filter((compound) => compound.word.toLowerCase().includes(needle))
      .slice(0, 8);
  }, [compounds, query]);

  // A part is only clickable when the corpus can decompose it further — that is
  // what makes Geschwindigkeit → geschwindig + -keit reachable from the top.
  const openPart = (word: string): void => {
    if (!decompose(word)) return;
    setHistory((past) => [query, ...past].slice(0, 6));
    setQuery(word);
  };

  return (
    <div>
      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Type any compound…"
        aria-label="Compound to split"
        autoComplete="off"
        spellCheck={false}
        className="field font-mono text-lg"
      />

      {history.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-2xs text-ink-500">
          <span>back to</span>
          {history.map((word, index) => (
            <button
              key={`${word}-${index}`}
              type="button"
              onClick={() => setQuery(word)}
              className="font-mono text-ink-300 underline decoration-ink-700 hover:text-ink-100"
            >
              {word}
            </button>
          ))}
        </div>
      )}

      <div className="panel mt-4 p-5">
        {current ? (
          <CompoundSplitter compound={current} onPartClick={openPart} />
        ) : (
          <div>
            <p className="text-sm text-ink-400">
              {query.trim().length === 0
                ? 'Type a compound to take it apart.'
                : `“${query.trim()}” is not in the corpus yet.`}
            </p>
            {suggestions.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-2">
                {suggestions.map((compound) => (
                  <li key={compound.id}>
                    <button
                      type="button"
                      onClick={() => setQuery(compound.word)}
                      className="rounded border border-ink-700 px-2 py-1 font-mono text-2xs text-ink-300 hover:border-ink-500"
                    >
                      {compound.word}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
