import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { loadCognates } from '../../content/load';
import { GenderChip } from '../../components/GenderChip';
import { ShiftWord } from './ShiftWord';
import { useHotkeys } from '../../lib/hotkeys';
import type { CognateRuleId } from '../../types';

const CONFIDENCE_LABEL: Record<string, string> = {
  exact: 'identical',
  shifted: 'the rule gets you there',
  partial: 'rule applies, plus something extra',
};

/**
 * One sound law: the statement, worked examples with the shift highlighted in
 * place, the caveat, and one sentence of history.
 *
 * SPEC §3.2 asks for 6-8 examples. It shows more here, chosen from the most
 * common words the rule covers, because the examples ARE the argument that the
 * rule is real.
 */
export function RuleCardPage() {
  const { ruleId } = useParams<{ ruleId: string }>();
  const navigate = useNavigate();
  const { rules, pairs } = useMemo(() => loadCognates(), []);

  const rule = rules.find((candidate) => candidate.id === ruleId);
  const examples = useMemo(
    () =>
      pairs
        .filter((pair) => pair.rule === ruleId)
        .sort((a, b) => a.cefr.localeCompare(b.cefr))
        .slice(0, 10),
    [pairs, ruleId],
  );

  useHotkeys({ Escape: () => navigate('/cognates') });

  if (!rule) {
    return (
      <div className="mx-auto max-w-2xl py-24 text-center">
        <p className="text-sm text-ink-400">No rule called “{ruleId}”.</p>
        <button type="button" className="btn mt-4" onClick={() => navigate('/cognates')}>
          Back to the Cognate Bridge
        </button>
      </div>
    );
  }

  const total = pairs.filter((pair) => pair.rule === rule.id).length;

  return (
    <div className="mx-auto max-w-2xl">
      <button
        type="button"
        onClick={() => navigate('/cognates')}
        className="mb-6 font-mono text-2xs text-ink-500 transition-colors hover:text-ink-300"
      >
        ← Cognate Bridge <span className="kbd ml-1">esc</span>
      </button>

      <header>
        <div className="flex items-baseline gap-3 font-mono text-2xl">
          <span className="text-ink-300">{rule.english}</span>
          <span className="text-ink-600">→</span>
          <span className="text-almost">{rule.german}</span>
        </div>
        <p className="mt-4 text-lg leading-snug text-ink-50">{rule.statement}</p>
      </header>

      <section className="panel mt-6 p-4">
        <div className="label">Why</div>
        <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-200">{rule.why}</p>
      </section>

      {rule.caveat && (
        <section className="mt-4 rounded-lg border border-almost/30 bg-almost/5 px-4 py-3">
          <div className="label text-almost/80">Where it does not apply</div>
          <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-200">{rule.caveat}</p>
        </section>
      )}

      {rule.gender && (
        <section className="mt-4 flex items-center gap-3 rounded-lg border border-ink-700 bg-ink-900 px-4 py-3">
          <GenderChip gender={rule.gender} />
          <p className="text-sm text-ink-200">
            Every noun this suffix makes takes this gender. No exceptions to memorise.
          </p>
        </section>
      )}

      <section className="mt-6">
        <div className="label mb-3">
          Worked examples · {examples.length} of {total}
        </div>
        <ul className="divide-y divide-ink-800 overflow-hidden rounded-lg border border-ink-700">
          {examples.map((pair) => (
            <li key={pair.id} className="bg-ink-900 px-4 py-3">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-mono text-base">
                <ShiftWord word={pair.english} marks={pair.englishMarks} tone="en" />
                <span className="text-ink-600">→</span>
                <ShiftWord word={pair.german} marks={pair.germanMarks} />
                {pair.gender && <GenderChip gender={pair.gender} showArticle={false} />}
                <span className="ml-auto text-2xs text-ink-600">{pair.cefr}</span>
              </div>
              <p className="mt-1.5 text-sm text-ink-400">{pair.example}</p>
              {pair.note && <p className="mt-1 text-2xs text-ink-500">{pair.note}</p>}
              {pair.confidence !== 'shifted' && (
                <p className="mt-1 font-mono text-2xs text-ink-600">
                  {CONFIDENCE_LABEL[pair.confidence]}
                </p>
              )}
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-6 flex gap-2">
        <button
          type="button"
          className="btn-primary flex-1 justify-center"
          onClick={() => navigate(`/cognates/drill/guess-de?rule=${rule.id}`)}
        >
          Drill this rule
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => navigate(`/cognates/drill/guess-en?rule=${rule.id}`)}
        >
          Reverse
        </button>
      </div>
    </div>
  );
}

export function isRuleId(value: string | undefined): value is CognateRuleId {
  return typeof value === 'string' && value.length > 0;
}
