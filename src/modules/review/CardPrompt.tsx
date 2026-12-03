/**
 * The prompt half of a review card, dispatched on `card.kind` (SPEC §3.8).
 *
 * All six kinds are PRODUCTIVE — the learner types, says or assembles the
 * answer. None of them offers a choice to recognise, which is the whole
 * distinction the spec draws between this app and a flashcard deck.
 *
 * What differs between kinds is only how much is given away:
 *
 *   cloze        the sentence with one gap
 *   produce      the English only — the hardest, and the closest to speaking
 *   listen-write audio only, nothing on screen
 *   speak        the English, answered aloud
 *   build        the words, scrambled
 *   transform    a sentence and an operation to apply to it
 */
import { useEffect, useMemo, useState } from 'react';
import type { CardKind, ClozeTarget, Sentence } from '../../types';

export function ClozePrompt({
  sentence,
  target,
  reveal,
}: {
  sentence: Sentence;
  target: ClozeTarget;
  reveal: boolean;
}) {
  const before = sentence.de.slice(0, target.start);
  const after = sentence.de.slice(target.end);
  return (
    <p className="text-2xl leading-relaxed text-ink-50">
      {before}
      <span
        className={
          reveal
            ? 'rounded bg-ok/20 px-1 text-ok'
            : 'mx-0.5 inline-block min-w-[4ch] border-b-2 border-ink-500 align-baseline'
        }
      >
        {reveal ? target.text : ' '}
      </span>
      {after}
    </p>
  );
}

/** English → the whole German sentence. No German on screen at all. */
function ProducePrompt({ sentence, reveal }: { sentence: Sentence; reveal: boolean }) {
  return (
    <div>
      <p className="mb-2 text-2xs uppercase tracking-wider text-ink-600">Say this in German</p>
      <p className="text-2xl leading-relaxed text-ink-50">{sentence.en}</p>
      {reveal && (
        <p className="mt-4 rounded-lg border border-ink-700 bg-ink-900 p-3 text-lg text-ink-100">
          {sentence.de}
        </p>
      )}
    </div>
  );
}

/** Audio only. Nothing is shown until the reveal — that is the exercise. */
function ListenPrompt({ sentence, reveal }: { sentence: Sentence; reveal: boolean }) {
  return (
    <div>
      <p className="mb-2 text-2xs uppercase tracking-wider text-ink-600">
        Write what you hear · <span className="kbd">space</span> replays
      </p>
      {reveal ? (
        <>
          <p className="text-2xl leading-relaxed text-ink-50">{sentence.de}</p>
          <p className="mt-2 text-sm text-ink-400">{sentence.en}</p>
        </>
      ) : (
        <div className="flex items-center gap-3 rounded-lg border border-dashed border-ink-700 px-4 py-8">
          <span className="text-2xl text-ink-600">♪</span>
          <span className="text-2xs text-ink-600">
            Audio only. The sentence appears after you answer.
          </span>
        </div>
      )}
    </div>
  );
}

function SpeakPrompt({ sentence, reveal }: { sentence: Sentence; reveal: boolean }) {
  return (
    <div>
      <p className="mb-2 text-2xs uppercase tracking-wider text-ink-600">
        Say it aloud, then type what you said
      </p>
      <p className="text-2xl leading-relaxed text-ink-50">{sentence.en}</p>
      {reveal && (
        <p className="mt-4 rounded-lg border border-ink-700 bg-ink-900 p-3 text-lg text-ink-100">
          {sentence.de}
        </p>
      )}
    </div>
  );
}

/**
 * Scrambled tiles. The answer is assembled by clicking rather than typed, and
 * the assembled string is written back so the ordinary grader can diff it —
 * which keeps `build` on exactly the same grading path as everything else.
 */
function BuildPrompt({
  sentence,
  reveal,
  value,
  onChange,
}: {
  sentence: Sentence;
  reveal: boolean;
  value: string;
  onChange: (value: string) => void;
}) {
  const words = useMemo(() => sentence.de.replace(/[.!?]$/, '').split(/\s+/).filter(Boolean), [sentence]);
  const [pool, setPool] = useState<string[]>([]);
  const [placed, setPlaced] = useState<string[]>([]);

  useEffect(() => {
    setPool([...words].sort(() => Math.random() - 0.5));
    setPlaced([]);
  }, [words]);

  // The grader reads the answer string, so every tile move has to write it.
  useEffect(() => {
    const assembled = placed.join(' ');
    const punctuation = /[.!?]$/.exec(sentence.de)?.[0] ?? '';
    onChange(placed.length > 0 ? assembled + punctuation : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed]);

  const take = (word: string, index: number): void => {
    if (reveal) return;
    setPool((current) => current.filter((_, i) => i !== index));
    setPlaced((current) => [...current, word]);
  };
  const putBack = (index: number): void => {
    if (reveal) return;
    const word = placed[index];
    if (!word) return;
    setPlaced((current) => current.filter((_, i) => i !== index));
    setPool((current) => [...current, word]);
  };

  return (
    <div>
      <p className="mb-2 text-2xs uppercase tracking-wider text-ink-600">
        Build the sentence · {sentence.en}
      </p>
      <div className="min-h-[60px] rounded-lg border-2 border-dashed border-ink-700 p-2">
        <div className="flex flex-wrap gap-1.5">
          {placed.length === 0 && (
            <span className="px-1 py-2 text-2xs text-ink-700">click the words below</span>
          )}
          {placed.map((word, index) => (
            <button
              key={`${word}-${index}`}
              type="button"
              onClick={() => putBack(index)}
              className="rounded-md border border-ink-600 bg-ink-850 px-2.5 py-1.5 text-base text-ink-100"
            >
              {word}
            </button>
          ))}
        </div>
      </div>
      {!reveal && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {pool.map((word, index) => (
            <button
              key={`${word}-${index}`}
              type="button"
              onClick={() => take(word, index)}
              className="rounded-md border border-ink-700 bg-ink-900 px-2.5 py-1.5 text-base text-ink-300 transition-colors hover:border-ink-500 hover:text-ink-50"
            >
              {word}
            </button>
          ))}
        </div>
      )}
      {reveal && (
        <p className="mt-3 rounded-lg border border-ink-700 bg-ink-900 p-3 text-lg text-ink-100">
          {sentence.de}
        </p>
      )}
      <input type="hidden" value={value} readOnly />
    </div>
  );
}

export interface CardPromptProps {
  kind: CardKind;
  sentence: Sentence;
  target?: ClozeTarget;
  reveal: boolean;
  /** For `build`, which writes the assembled string back into the answer. */
  answer: string;
  onAnswerChange: (value: string) => void;
}

/** True when the card is answered by clicking tiles rather than typing. */
export function usesTiles(kind: CardKind): boolean {
  return kind === 'build';
}

/** True when the prompt has to be spoken before it can be shown. */
export function isAudioFirst(kind: CardKind): boolean {
  return kind === 'listen-write';
}

export function CardPrompt({
  kind,
  sentence,
  target,
  reveal,
  answer,
  onAnswerChange,
}: CardPromptProps) {
  switch (kind) {
    case 'produce':
      return <ProducePrompt sentence={sentence} reveal={reveal} />;
    case 'listen-write':
      return <ListenPrompt sentence={sentence} reveal={reveal} />;
    case 'speak':
      return <SpeakPrompt sentence={sentence} reveal={reveal} />;
    case 'build':
      return (
        <BuildPrompt
          sentence={sentence}
          reveal={reveal}
          value={answer}
          onChange={onAnswerChange}
        />
      );
    case 'cloze':
    default:
      return target ? (
        <ClozePrompt sentence={sentence} target={target} reveal={reveal} />
      ) : (
        <p className="text-2xl leading-relaxed text-ink-50">{sentence.de}</p>
      );
  }
}

export const KIND_LABEL: Record<CardKind, string> = {
  cloze: 'fill the gap',
  produce: 'produce',
  speak: 'say it',
  build: 'build',
  'listen-write': 'dictation',
  transform: 'transform',
};

export const KIND_PLACEHOLDER: Record<CardKind, string> = {
  cloze: 'Type the missing form…',
  produce: 'Schreib den ganzen Satz…',
  speak: 'Type what you just said…',
  build: 'Click the words above',
  'listen-write': 'Schreib, was du hörst…',
  transform: 'Schreib den umgeformten Satz…',
};
