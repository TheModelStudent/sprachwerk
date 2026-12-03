/**
 * The gap picker (SPEC §3.5 requirement 3).
 *
 * The brief is explicit: "if mining takes more than two seconds I won't do it".
 * So this opens with a gap already chosen — the word that was clicked, or the
 * rarest word in the sentence — and Enter accepts it. Picking a different gap is
 * one click. Nothing here is required.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { tokenize } from '../../engine/text';
import { useHotkeys } from '../../lib/hotkeys';
import { SENTENCE_TAGS, type SkillTag } from '../../types';
import type { TokenAnalysis } from '../../engine/coverage';

export interface MinePayload {
  gap: string;
  start: number;
  end: number;
  skillTags: SkillTag[];
}

/** A short list. All 24 sentence tags would be a wall of text at mining speed. */
const QUICK_TAGS: SkillTag[] = SENTENCE_TAGS.filter((tag) =>
  (
    [
      'case.acc.after-verb',
      'case.dat.after-verb',
      'case.wechselprep.wohin',
      'case.wechselprep.wo',
      'gender.assignment',
      'plural.formation',
      'adj.weak',
      'verb.strong-ablaut',
      'verb.perfekt-aux',
      'order.verb-final',
      'order.separable-prefix',
      'connector.subordinating',
    ] as readonly string[]
  ).includes(tag),
);

export function MineDialog({
  sentence,
  analysis,
  preferred,
  onCancel,
  onMine,
}: {
  sentence: string;
  /** Token analysis for this sentence, used to default to the least-known word. */
  analysis: readonly TokenAnalysis[];
  /** Offset of the word the learner clicked, if any. */
  preferred?: number;
  onCancel: () => void;
  onMine: (payload: MinePayload) => void;
}) {
  const tokens = useMemo(() => tokenize(sentence), [sentence]);

  const defaultIndex = useMemo(() => {
    if (preferred !== undefined) {
      const hit = tokens.findIndex((token) => token.start === preferred);
      if (hit >= 0) return hit;
    }
    // Otherwise the first word the learner does not know — that is what the
    // sentence is worth keeping for.
    const unknown = tokens.findIndex((token) =>
      analysis.some((row) => row.text === token.text && row.state !== 'known'),
    );
    return unknown >= 0 ? unknown : 0;
  }, [tokens, analysis, preferred]);

  const [index, setIndex] = useState(defaultIndex);
  const [tags, setTags] = useState<SkillTag[]>([]);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => setIndex(defaultIndex), [defaultIndex]);
  useEffect(() => confirmRef.current?.focus(), []);

  const chosen = tokens[index];

  const submit = (): void => {
    if (!chosen) return;
    onMine({
      gap: chosen.text,
      start: chosen.start,
      end: chosen.end,
      // `vocab.mined` exists precisely so an untagged card does not have to
      // borrow a grammar tag it is not testing.
      skillTags: tags.length > 0 ? tags : ['vocab.mined'],
    });
  };

  useHotkeys({
    Enter: { allowInInput: true, run: submit },
    Escape: { allowInInput: true, run: onCancel },
  });

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink-950/70 p-4 sm:items-center">
      <div className="w-full max-w-xl overflow-hidden rounded-lg border border-ink-600 bg-ink-900 shadow-xl">
        <header className="border-b border-ink-800 px-4 py-3">
          <h2 className="text-sm font-medium text-ink-100">Pick the gap</h2>
          <p className="mt-0.5 text-2xs text-ink-500">
            Click a word to blank it. <span className="kbd">↵</span> to save,{' '}
            <span className="kbd">esc</span> to cancel.
          </p>
        </header>

        <div className="px-4 py-4 text-base leading-relaxed">
          {tokens.map((token, tokenIndex) => (
            <span key={`${token.start}-${token.text}`}>
              <button
                type="button"
                onClick={() => setIndex(tokenIndex)}
                className={`rounded px-0.5 transition-colors ${
                  tokenIndex === index
                    ? 'bg-almost/25 text-ink-50 underline decoration-almost decoration-2 underline-offset-4'
                    : 'text-ink-300 hover:bg-ink-800'
                }`}
              >
                {token.text}
              </button>{' '}
            </span>
          ))}
        </div>

        <div className="border-t border-ink-800 px-4 py-3">
          <div className="label mb-2">What does this gap test? (optional)</div>
          <div className="flex flex-wrap gap-1">
            {QUICK_TAGS.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() =>
                  setTags((current) =>
                    current.includes(tag)
                      ? current.filter((item) => item !== tag)
                      : [...current, tag],
                  )
                }
                className={`rounded px-2 py-1 font-mono text-2xs transition-colors ${
                  tags.includes(tag)
                    ? 'bg-ink-700 text-ink-50'
                    : 'bg-ink-850 text-ink-500 hover:text-ink-200'
                }`}
              >
                {tag}
              </button>
            ))}
          </div>
        </div>

        <footer className="flex items-center gap-2 border-t border-ink-800 bg-ink-850 px-4 py-3">
          <span className="flex-1 truncate font-mono text-2xs text-ink-500">
            gap: {chosen?.text ?? '—'}
          </span>
          <button type="button" onClick={onCancel} className="btn text-2xs">
            Cancel
          </button>
          <button ref={confirmRef} type="button" onClick={submit} className="btn-primary text-2xs">
            Mine it <span className="kbd">↵</span>
          </button>
        </footer>
      </div>
    </div>
  );
}
