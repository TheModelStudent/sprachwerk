import { segments } from '../../engine/cognates';
import type { MarkSpan } from '../../types';

/**
 * A word with the letters the sound law moved highlighted in place.
 *
 * In place is the whole point: `wa·t·er → Wa·ss·er` teaches the rule in one
 * glance, where "t becomes ss" as a separate caption does not.
 */
export function ShiftWord({
  word,
  marks,
  tone = 'de',
  className = '',
}: {
  word: string;
  marks: readonly MarkSpan[];
  /** 'en' dims the source side so the German reads as the answer. */
  tone?: 'en' | 'de';
  className?: string;
}) {
  const base = tone === 'en' ? 'text-ink-300' : 'text-ink-50';
  const shift =
    tone === 'en'
      ? 'text-almost/90 border-b border-almost/40'
      : 'text-almost border-b border-almost/60';

  return (
    <span className={`${base} ${className}`}>
      {segments(word, marks).map((segment, index) =>
        segment.kind === 'shift' ? (
          <span key={index} className={`font-semibold ${shift}`}>
            {segment.text}
          </span>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </span>
  );
}
