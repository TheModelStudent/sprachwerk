/**
 * Sentence stress and glottal stops, drawn on the sentence (SPEC §3.6.5).
 *
 * Both marks are approximations from orthography and the caption says so. Stress
 * in particular depends on what is being contrasted — "ICH fahre morgen" and
 * "ich fahre MORGEN" are both correct sentences with different meanings — so
 * what is shown is the DEFAULT placement, which is the one worth internalising.
 */
import type { ProsodyMark } from '../../engine/pronunciation';

export function Prosody({ sentence, marks }: { sentence: string; marks: readonly ProsodyMark[] }) {
  const byStart = new Map<number, ProsodyMark[]>();
  for (const mark of marks) {
    const list = byStart.get(mark.start) ?? [];
    list.push(mark);
    byStart.set(mark.start, list);
  }

  const nodes: React.ReactNode[] = [];
  let position = 0;
  const starts = [...byStart.keys()].sort((a, b) => a - b);

  for (const start of starts) {
    const list = byStart.get(start) ?? [];
    const end = list[0]?.end ?? start;
    if (start > position) {
      nodes.push(<span key={`gap-${start}`}>{sentence.slice(position, start)}</span>);
    }

    const stressed = list.some((mark) => mark.kind === 'stress');
    const glottal = list.some((mark) => mark.kind === 'glottal');

    nodes.push(
      <span key={`mark-${start}`} className="relative">
        {glottal && (
          <span
            className="text-almost"
            title="glottal stop — this vowel starts cleanly, it does not run on from the word before"
            aria-hidden
          >
            ˀ
          </span>
        )}
        <span
          className={
            stressed
              ? 'underline decoration-ok decoration-2 underline-offset-4 text-ink-50'
              : 'text-ink-200'
          }
          title={stressed ? 'default sentence stress falls here' : undefined}
        >
          {sentence.slice(start, end)}
        </span>
      </span>,
    );
    position = end;
  }

  if (position < sentence.length) {
    nodes.push(<span key="tail">{sentence.slice(position)}</span>);
  }

  return (
    <div>
      <p className="text-lg leading-relaxed text-ink-200">{nodes}</p>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-2xs text-ink-600">
        <span>
          <span className="text-almost">ˀ</span> glottal onset before a vowel
        </span>
        <span>
          <span className="underline decoration-ok decoration-2 underline-offset-2">underline</span>{' '}
          default sentence stress
        </span>
      </p>
    </div>
  );
}
