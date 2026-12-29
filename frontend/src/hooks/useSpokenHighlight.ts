import { useEffect, useRef } from 'react';
import { findSpoken } from '../utils/readAloud';

const NAME = 'reading-aloud'; // ::highlight(reading-aloud) in listen.css
const HANDS_OFF_MS = 4000;

/**
 * Marks the sentence being read inside `selector` and keeps it in view. It uses the browser's own
 * text highlights, so the answer itself is never changed. Older browsers just show no mark.
 */
export function useSpokenHighlight(selector: string | null, sentence: string): void {
  const place = useRef({ selector: '', end: 0 });
  const scrolledAt = useRef(0);

  // After you scroll yourself, the page stays where you put it for a moment.
  useEffect(() => {
    if (!selector) return;
    const onScroll = () => {
      scrolledAt.current = Date.now();
    };
    window.addEventListener('wheel', onScroll, { passive: true });
    window.addEventListener('touchmove', onScroll, { passive: true });
    return () => {
      window.removeEventListener('wheel', onScroll);
      window.removeEventListener('touchmove', onScroll);
    };
  }, [selector]);

  useEffect(() => {
    if (!selector) {
      place.current = { selector: '', end: 0 };
      return;
    }
    if (place.current.selector !== selector) place.current = { selector, end: 0 };
    const answer = sentence ? document.querySelector(selector) : null;
    const found = answer && findSpoken(answer, sentence, place.current.end);
    if (!answer || !found) return;
    place.current.end = found.end;

    const supported = typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined';
    if (supported) CSS.highlights.set(NAME, new Highlight(found.range));

    const list = answer.closest('.ws-chat__stream');
    if (list && Date.now() - scrolledAt.current > HANDS_OFF_MS) {
      const view = list.getBoundingClientRect();
      const mark = found.range.getBoundingClientRect?.();
      if (mark && (mark.top < view.top + 24 || mark.bottom > view.bottom - 60)) {
        const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        list.scrollBy?.({ top: mark.top - view.top - view.height * 0.35, behavior: calm ? 'auto' : 'smooth' });
      }
    }
    return () => {
      if (supported) CSS.highlights.delete(NAME);
    };
  }, [selector, sentence]);
}
