import { useEffect, type RefObject } from 'react';

const BUSY = 'input, textarea, select, [contenteditable="true"]';
const POPUP = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

/** Can this key press go to the chat box? Only plain letters, numbers and signs, and only when nothing else wants them. */
export function goesToChatBox(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return false;
  // Space presses buttons and scrolls, "/" opens the search in the sidebar.
  if (event.key.length !== 1 || event.key === ' ' || event.key === '/') return false;
  if (event.target instanceof Element && event.target.closest(BUSY)) return false;
  return !document.querySelector(POPUP);
}

/**
 * The chat box is ready when the page opens and when another chat opens (`openedKey`), and typing
 * anywhere on the page writes in it. On phones it only waits, so the keyboard does not jump up.
 */
export function useTypeAnywhere(box: RefObject<HTMLTextAreaElement | null>, on: boolean, openedKey: string): void {
  useEffect(() => {
    if (!on || !window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;
    const el = box.current;
    if (!el || document.querySelector(POPUP)) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, [box, on, openedKey]);

  useEffect(() => {
    if (!on) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const el = box.current;
      // The key itself is not touched: the browser writes it in the box that has the focus now.
      if (el && !el.disabled && goesToChatBox(event)) el.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [box, on]);
}
