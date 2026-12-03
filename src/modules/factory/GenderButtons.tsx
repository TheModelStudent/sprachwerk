import { GENDER_META } from '../../components/GenderChip';
import type { Gender } from '../../types';

const ORDER: Gender[] = ['m', 'f', 'n'];

/**
 * The three-key answer bar for Gender Reflex. Keys 1/2/3 map to der/die/das in
 * that fixed order, and the colour, shape and letter are the same three cues
 * used everywhere else — the reflex being trained is partly a colour reflex.
 */
export function GenderButtons({
  onPick,
  disabled = false,
  correct,
  picked,
}: {
  onPick: (gender: Gender) => void;
  disabled?: boolean;
  /** Once revealed, highlights the right answer. */
  correct?: Gender | undefined;
  /** What the learner actually pressed, if anything. */
  picked?: Gender | undefined;
}) {
  return (
    <div className="grid grid-cols-3 gap-3">
      {ORDER.map((gender, index) => {
        const meta = GENDER_META[gender];
        const isCorrect = correct === gender;
        const isWrongPick = picked === gender && correct !== undefined && correct !== gender;
        const tone = isCorrect
          ? 'border-ok bg-ok/10'
          : isWrongPick
            ? 'border-bad bg-bad/10'
            : 'border-ink-700 bg-ink-900 hover:bg-ink-850';
        return (
          <button
            key={gender}
            type="button"
            disabled={disabled}
            onClick={() => onPick(gender)}
            className={`flex flex-col items-center gap-1 rounded-lg border py-4 transition-colors disabled:cursor-default ${tone}`}
          >
            <span className={`text-2xl leading-none ${meta.className.split(' ')[0]}`} aria-hidden="true">
              {meta.shape}
            </span>
            <span className={`text-lg font-medium ${meta.className.split(' ')[0]}`}>
              {meta.article}
            </span>
            <span className="kbd mt-1">{index + 1}</span>
          </button>
        );
      })}
    </div>
  );
}
