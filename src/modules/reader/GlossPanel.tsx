/**
 * The gloss card (SPEC §3.5 requirement 2).
 *
 * Everything on this card except the meaning is DERIVED, not looked up: the
 * gender comes from the rule engine and says which rule fired, the decomposition
 * comes from the compound splitter, the English relative comes from the sound
 * laws. That is the whole argument of the app in one popover — you are not being
 * told a fact about this word, you are being shown the machine that produced it.
 */
import { GenderChip } from '../../components/GenderChip';
import { partSurface } from '../../engine/morphology';
import type { GlossCard } from '../../engine/gloss';
import type { KnownState } from '../../types';

const STATE_LABEL: Record<KnownState, string> = {
  known: 'Known',
  learning: 'Learning',
  unknown: 'New',
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 border-t border-ink-800 px-4 py-2.5">
      <span className="w-20 shrink-0 text-2xs uppercase tracking-wider text-ink-600">{label}</span>
      <div className="min-w-0 flex-1 text-2xs leading-relaxed text-ink-300">{children}</div>
    </div>
  );
}

export function GlossPanel({
  card,
  state,
  onSetState,
  onClose,
  onMine,
}: {
  card: GlossCard;
  state: KnownState;
  onSetState: (state: KnownState) => void;
  onClose: () => void;
  onMine?: () => void;
}) {
  const compound = card.compound;
  const parts = compound?.parts ?? [];

  return (
    <aside className="overflow-hidden rounded-lg border border-ink-600 bg-ink-900 shadow-xl">
      <header className="flex items-start gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            {card.gender && <GenderChip gender={card.gender} />}
            <h2 className="truncate text-base text-ink-50">{card.lemma}</h2>
            {card.cefr && <span className="font-mono text-2xs text-ink-600">{card.cefr}</span>}
          </div>
          {card.surface.toLowerCase() !== card.lemma.toLowerCase() && (
            <p className="mt-0.5 font-mono text-2xs text-ink-600">
              from “{card.surface}” · {card.via}
            </p>
          )}
          <p className="mt-1.5 text-sm text-ink-200">
            {card.meaning ?? (
              <span className="text-ink-500">
                No entry for this word. Gender and structure below are derived from the rules.
              </span>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="shrink-0 text-ink-600 transition-colors hover:text-ink-300"
        >
          ✕
        </button>
      </header>

      {card.plural && <Row label="Plural">{card.plural}</Row>}

      {card.genderVerdict && (
        <Row label="Gender">
          {card.genderVerdict.rule && (
            <span className="mr-1 font-mono text-ink-200">{card.genderVerdict.rule.pattern}</span>
          )}
          {card.genderVerdict.reason}
          {card.genderVerdict.rule && (
            <span className="ml-1 text-ink-600">
              ({card.genderVerdict.rule.reliability}% reliable)
            </span>
          )}
        </Row>
      )}

      {compound && (
        <Row label="Built from">
          <span className="flex flex-wrap items-center gap-1">
            {parts.map((part, index) => (
              <span key={`${part.text}-${index}`} className="flex items-center gap-1">
                {index > 0 && <span className="text-ink-700">+</span>}
                <span
                  className={
                    part.type === 'linker'
                      ? 'font-mono text-ink-600'
                      : index === compound.headIndex
                        ? 'font-mono text-ink-50'
                        : 'font-mono text-ink-300'
                  }
                >
                  {partSurface(part.text)}
                </span>
              </span>
            ))}
          </span>
          <p className="mt-1 text-ink-500">
            literally “{compound.literal}” — head <span className="text-ink-300">{card.head}</span>
          </p>
        </Row>
      )}

      {card.prefixVerb && (
        <Row label="Prefix">
          <span className="font-mono text-almost">{card.prefixVerb.prefix.prefix}</span>{' '}
          {card.prefixVerb.prefix.operator}
          <p className="mt-1 text-ink-500">
            {card.prefixVerb.verb.separable ? 'Separates' : 'Does not separate'} ·{' '}
            {card.prefixVerb.verb.meaning}
          </p>
        </Row>
      )}

      {card.valency && <Row label="Takes">{card.valency}</Row>}

      {card.cognate && (
        <Row label="Cognate">
          English <span className="text-ink-100">{card.cognate.english}</span>
          <span className="ml-1 font-mono text-ink-600">({card.cognate.rule})</span>
          {card.cognate.confidence !== 'exact' && (
            <span className="ml-1 text-ink-600">· {card.cognate.confidence}</span>
          )}
        </Row>
      )}

      <footer className="flex items-center gap-1 border-t border-ink-800 bg-ink-850 px-3 py-2">
        <span className="mr-1 text-2xs text-ink-600">Mark as</span>
        {(['known', 'learning', 'unknown'] as const).map((next) => (
          <button
            key={next}
            type="button"
            onClick={() => onSetState(next)}
            className={`rounded px-2 py-1 text-2xs transition-colors ${
              state === next ? 'bg-ink-700 text-ink-50' : 'text-ink-400 hover:text-ink-100'
            }`}
          >
            {STATE_LABEL[next]}
          </button>
        ))}
        {onMine && (
          <button
            type="button"
            onClick={onMine}
            className="ml-auto rounded px-2 py-1 text-2xs text-ink-300 transition-colors hover:text-ink-50"
          >
            Mine sentence <span className="kbd">m</span>
          </button>
        )}
      </footer>
    </aside>
  );
}
