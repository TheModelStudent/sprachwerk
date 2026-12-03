import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadMorphology } from '../../content/load';
import { buildMatrix, stressedForm, stressPairs } from '../../engine/morphology';
import type { PrefixEntry, PrefixVerb } from '../../types';

/** ÜBER·setzen vs über·SETZEN — the stress is the whole difference. */
export function StressedVerb({ verb, className = '' }: { verb: PrefixVerb; className?: string }) {
  const { prefix, rest, stressed } = stressedForm(verb);
  const strong = 'font-semibold text-almost underline decoration-almost/50 underline-offset-2';
  const weak = 'text-ink-300';
  return (
    <span className={`font-mono ${className}`}>
      <span className={stressed === 'prefix' ? strong : weak}>{prefix}</span>
      <span className={stressed === 'stem' ? strong : weak}>{rest}</span>
    </span>
  );
}

function SeparableTag({ separable }: { separable: boolean }) {
  return (
    <span
      className={`rounded border px-1 py-px font-mono text-2xs ${
        separable ? 'border-ok/40 text-ok' : 'border-ink-600 text-ink-400'
      }`}
    >
      {separable ? 'splits' : 'fixed'}
    </span>
  );
}

export function PrefixMatrixPage() {
  const navigate = useNavigate();
  const { prefixes, stems, prefixVerbs } = useMemo(() => loadMorphology(), []);
  const axis = useMemo(() => stems.filter((stem) => stem.axis), [stems]);
  const matrix = useMemo(
    () => buildMatrix(prefixes, axis, prefixVerbs),
    [prefixes, axis, prefixVerbs],
  );
  const pairs = useMemo(() => stressPairs(prefixVerbs), [prefixVerbs]);

  const [selected, setSelected] = useState<{ prefix: PrefixEntry; verbs: PrefixVerb[] } | null>(
    null,
  );

  const filled = matrix.flat().filter((cell) => cell.verbs.length > 0).length;
  const total = matrix.flat().length;

  return (
    <div className="mx-auto max-w-5xl">
      <header className="mb-6">
        <h1 className="text-lg font-medium text-ink-50">Prefix map</h1>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-400">
          Not a vocabulary list: one stem down each column, one operator down each row. A prefix
          verb is a stem plus a meaning operator, so once you know both axes you can read a verb you
          have never met. {filled} of {total} combinations exist — the gaps are information too.
        </p>
      </header>

      <div className="overflow-x-auto rounded-lg border border-ink-700">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-ink-900">
              <th className="sticky left-0 z-10 bg-ink-900 px-3 py-2 text-2xs uppercase tracking-wider text-ink-500">
                prefix
              </th>
              {axis.map((stem) => (
                <th
                  key={stem.id}
                  className="px-2 py-2 font-mono text-2xs font-normal text-ink-300"
                  title={stem.gloss}
                >
                  {stem.stem}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {prefixes.map((prefix, row) => (
              <tr key={prefix.id} className="border-t border-ink-800">
                <th className="sticky left-0 z-10 border-r border-ink-800 bg-ink-900 px-3 py-2 align-top">
                  <div className="font-mono text-sm text-almost">{prefix.prefix}</div>
                  <div className="mt-0.5 max-w-[10rem] text-2xs leading-tight text-ink-500">
                    {prefix.operator}
                  </div>
                  <div className="mt-1">
                    <span
                      className={`font-mono text-2xs ${
                        prefix.separable === 'yes'
                          ? 'text-ok'
                          : prefix.separable === 'both'
                            ? 'text-almost'
                            : 'text-ink-500'
                      }`}
                    >
                      {prefix.separable === 'both' ? 'both ways' : prefix.separable === 'yes' ? 'splits' : 'fixed'}
                    </span>
                  </div>
                </th>
                {matrix[row]?.map((cell) => (
                  <td
                    key={`${cell.prefix}-${cell.stem}`}
                    className={`border-l border-ink-800/60 px-1 py-1 align-top ${
                      cell.verbs.length === 0 ? 'bg-ink-950/40' : ''
                    }`}
                  >
                    {cell.verbs.length === 0 ? (
                      <span className="sr-only">no such verb</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSelected({ prefix, verbs: cell.verbs })}
                        className="w-full rounded px-1.5 py-1 text-left transition-colors hover:bg-ink-800"
                      >
                        {cell.verbs.map((verb) => (
                          <span key={verb.id} className="block">
                            <StressedVerb verb={verb} className="text-2xs" />
                            <span className="block text-2xs leading-tight text-ink-500">
                              {verb.meaning}
                            </span>
                          </span>
                        ))}
                      </button>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected && (
        <section className="panel mt-4 p-5">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <span className="font-mono text-lg text-almost">{selected.prefix.prefix}</span>
              <span className="ml-3 text-sm text-ink-300">{selected.prefix.operator}</span>
            </div>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="text-2xs text-ink-500 hover:text-ink-300"
            >
              close
            </button>
          </div>
          {selected.prefix.why && (
            <p className="mt-2 text-sm leading-relaxed text-ink-300">{selected.prefix.why}</p>
          )}
          {selected.prefix.note && (
            <p className="mt-2 rounded border border-almost/30 bg-almost/5 px-3 py-2 text-sm text-ink-200">
              {selected.prefix.note}
            </p>
          )}

          <ul className="mt-4 space-y-3">
            {selected.verbs.map((verb) => (
              <li key={verb.id} className="border-t border-ink-800 pt-3 first:border-0 first:pt-0">
                <div className="flex flex-wrap items-baseline gap-3">
                  <StressedVerb verb={verb} className="text-lg" />
                  <SeparableTag separable={verb.separable} />
                  <span className="text-sm text-ink-200">{verb.meaning}</span>
                  <span className="ml-auto font-mono text-2xs text-ink-600">{verb.cefr}</span>
                </div>
                <p className="mt-1 text-sm text-ink-400">{verb.example}</p>
                <p className="text-2xs text-ink-600">{verb.exampleEnglish}</p>
              </li>
            ))}
          </ul>

          <div className="mt-4 flex gap-2">
            <button
              type="button"
              className="btn-primary flex-1 justify-center"
              onClick={() => navigate(`/factory/drill/prefix-meaning?rule=${selected.prefix.id}`)}
            >
              Drill this prefix
            </button>
            {selected.prefix.separable !== 'no' && (
              <button
                type="button"
                className="btn"
                onClick={() => navigate(`/factory/drill/prefix-separate?rule=${selected.prefix.id}`)}
              >
                Separation
              </button>
            )}
          </div>
        </section>
      )}

      <section className="panel mt-6 p-5">
        <div className="label">Where the stress changes the word</div>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-400">
          über-, um- and durch- go both ways, and nothing but the stress tells you which. Stressed
          prefix means it separates and the meaning is literal; stressed stem means it does not and
          the meaning is figurative.
        </p>
        <ul className="mt-4 space-y-3">
          {pairs.map((pair) => (
            <li key={pair[0]?.id} className="grid gap-2 border-t border-ink-800 pt-3 sm:grid-cols-2">
              {pair.map((verb) => (
                <div key={verb.id} className="flex flex-col gap-1">
                  <div className="flex items-baseline gap-2">
                    <StressedVerb verb={verb} className="text-base" />
                    <SeparableTag separable={verb.separable} />
                  </div>
                  <span className="text-sm text-ink-200">{verb.meaning}</span>
                  <span className="text-2xs text-ink-500">{verb.example}</span>
                </div>
              ))}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
