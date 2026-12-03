import { useEffect, useRef } from 'react';

export interface HotkeyHandler {
  /** Run even while a text input has focus. Enter and Escape usually want this. */
  allowInInput?: boolean;
  preventDefault?: boolean;
  run: (event: KeyboardEvent) => void;
}

export type HotkeyMap = Record<string, HotkeyHandler | ((event: KeyboardEvent) => void)>;

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

/** Normalises an event into "mod+k", "shift+Enter", "1", " " … */
export function keyOf(event: KeyboardEvent): string {
  const parts: string[] = [];
  if (event.metaKey || event.ctrlKey) parts.push('mod');
  if (event.altKey) parts.push('alt');
  if (event.shiftKey && event.key.length > 1) parts.push('shift');
  parts.push(event.key);
  return parts.join('+');
}

/**
 * Global keyboard map. SPEC §1: every drill completable without the mouse.
 * Handlers are held in a ref so callers do not need to memoise them.
 */
export function useHotkeys(map: HotkeyMap, enabled = true): void {
  const ref = useRef(map);
  ref.current = map;

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      // A held key must not grade a card twenty times.
      if (event.repeat) return;
      const entry = ref.current[keyOf(event)] ?? ref.current[event.key];
      if (!entry) return;
      const handler: HotkeyHandler =
        typeof entry === 'function' ? { run: entry } : entry;
      if (isEditable(event.target) && !handler.allowInInput) return;
      if (handler.preventDefault !== false) event.preventDefault();
      handler.run(event);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled]);
}
