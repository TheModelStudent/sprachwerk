import type { Gender } from '../types';

/**
 * SPEC §3.3c: der = blue, die = red, das = green, app-wide, never violated.
 *
 * Colour alone is not enough, so every chip also carries a distinct SHAPE and a
 * LETTER. The three cues are redundant, which is what makes the convention work
 * for a red/green colour-blind reader — and legible in a screenshot.
 *
 * Rule for the rest of the app: these three hues appear ONLY inside a gender
 * chip. Bare colour anywhere else is verdict colour and means something else.
 */
export const GENDER_META: Record<
  Gender,
  { article: string; letter: string; shape: string; className: string; label: string }
> = {
  m: {
    article: 'der',
    letter: 'M',
    shape: '■',
    className: 'text-der border-der/40 bg-der/10',
    label: 'masculine',
  },
  f: {
    article: 'die',
    letter: 'F',
    shape: '●',
    className: 'text-die border-die/40 bg-die/10',
    label: 'feminine',
  },
  n: {
    article: 'das',
    letter: 'N',
    shape: '▲',
    className: 'text-das border-das/40 bg-das/10',
    label: 'neuter',
  },
};

interface Props {
  gender: Gender;
  /** Show the article word alongside the shape and letter. */
  showArticle?: boolean;
  className?: string;
}

export function GenderChip({ gender, showArticle = true, className = '' }: Props) {
  const meta = GENDER_META[gender];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 font-mono text-2xs ${meta.className} ${className}`}
      title={`${meta.article} — ${meta.label}`}
    >
      <span aria-hidden="true">{meta.shape}</span>
      <span className="font-semibold">{meta.letter}</span>
      {showArticle && <span className="opacity-80">{meta.article}</span>}
      <span className="sr-only">{`${meta.article}, ${meta.label}`}</span>
    </span>
  );
}

export function GenderLegend() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {(['m', 'f', 'n'] as const).map((gender) => (
        <GenderChip key={gender} gender={gender} />
      ))}
    </div>
  );
}
