import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';

/**
 * The answer field. SPEC §1: typing `ae/oe/ue/ss` converts to `ä/ö/ü/ß`, with a
 * one-keystroke undo (press Backspace immediately after the conversion).
 *
 * Two guards keep this from being annoying:
 *  - `ue` is not converted after a/e/o/q, which covers Bauer, Feuer, neue,
 *    Steuer, Quelle and friends.
 *  - `ss` → `ß` is a separate setting, because `ss` is a legitimate digraph in
 *    essen, Wasser, dass, Fluss, müssen… Default is on, per spec. Turn it off in
 *    Settings if the undo tax gets tiring.
 */

const PAIRS: Record<string, string> = {
  ae: 'ä',
  Ae: 'Ä',
  AE: 'Ä',
  oe: 'ö',
  Oe: 'Ö',
  OE: 'Ö',
  ue: 'ü',
  Ue: 'Ü',
  UE: 'Ü',
};

const BLOCK_BEFORE_UE = new Set(['a', 'e', 'o', 'q', 'A', 'E', 'O', 'Q']);

export function convertPair(
  pair: string,
  charBefore: string | undefined,
  allowSS: boolean,
): string | null {
  if (pair === 'ss') return allowSS ? 'ß' : null;
  const lower = pair.toLowerCase();
  if (lower === 'ue' && charBefore !== undefined && BLOCK_BEFORE_UE.has(charBefore)) {
    return null;
  }
  return PAIRS[pair] ?? null;
}

export interface AnswerInputHandle {
  focus: () => void;
  blur: () => void;
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  autoConvert: boolean;
  autoConvertSS: boolean;
  placeholder?: string;
  'aria-label'?: string;
}

interface UndoState {
  converted: string;
  original: string;
  caret: number;
}

export const AnswerInput = forwardRef<AnswerInputHandle, Props>(function AnswerInput(
  {
    value,
    onChange,
    disabled = false,
    autoConvert,
    autoConvertSS,
    placeholder,
    'aria-label': ariaLabel,
  },
  ref,
) {
  const inputRef = useRef<HTMLInputElement>(null);
  const undoRef = useRef<UndoState | null>(null);
  const [pendingCaret, setPendingCaret] = useState<number | null>(null);

  useImperativeHandle(ref, () => ({
    focus: () => inputRef.current?.focus(),
    blur: () => inputRef.current?.blur(),
  }));

  useLayoutEffect(() => {
    if (pendingCaret === null) return;
    inputRef.current?.setSelectionRange(pendingCaret, pendingCaret);
    setPendingCaret(null);
  }, [pendingCaret, value]);

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const next = event.target.value;
    const caret = event.target.selectionStart ?? next.length;

    // Only fire on a single typed character, never on paste or a deletion.
    if (autoConvert && next.length === value.length + 1 && caret >= 2) {
      const pair = next.slice(caret - 2, caret);
      const replacement = convertPair(pair, next[caret - 3], autoConvertSS);
      if (replacement) {
        const converted = next.slice(0, caret - 2) + replacement + next.slice(caret);
        undoRef.current = { converted, original: next, caret: caret - 1 };
        onChange(converted);
        setPendingCaret(caret - 1);
        return;
      }
    }

    undoRef.current = null;
    onChange(next);
  };

  /**
   * Enter is deliberately NOT handled here. The session's global hotkey map owns
   * it, and handling it in both places means one physical press does two things:
   * React flushes the submit synchronously before the event finishes bubbling to
   * window, so the global handler then sees phase 'revealed' and grades the card
   * — blowing straight past the feedback the learner is supposed to read.
   */
  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    const undo = undoRef.current;
    if (
      event.key === 'Backspace' &&
      undo &&
      value === undo.converted &&
      event.currentTarget.selectionStart === undo.caret &&
      event.currentTarget.selectionEnd === undo.caret
    ) {
      event.preventDefault();
      undoRef.current = null;
      onChange(undo.original);
      setPendingCaret(undo.caret + 1);
    }
  };

  return (
    <input
      ref={inputRef}
      type="text"
      value={value}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      disabled={disabled}
      placeholder={placeholder}
      aria-label={ariaLabel}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      className="w-full rounded-md border border-ink-600 bg-ink-850 px-4 py-3 text-xl text-ink-50 placeholder:text-ink-500 focus:border-ink-400 focus:outline-none disabled:opacity-60"
    />
  );
});
