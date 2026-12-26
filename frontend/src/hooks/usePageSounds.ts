import { useEffect } from 'react';
import { playSound, type SoundName } from '../services/sounds';

// One place gives every button and link its sound, so pages need no sound code of their own.
// In the page:
//   data-sound="off"            no button sounds here or inside (the part plays its own sound)
//   data-sound-hover="snowFall" play this sound instead of the normal hover sound
const PRESSABLE = [
  'button', 'a[href]', 'summary', 'select', 'input[type="checkbox"]', 'input[type="radio"]',
  '[role="button"]', '[role="menuitem"]', '[role="option"]', '[role="switch"]', '[role="tab"]',
].join(',');

const HOVER_REST_MS = 45; // the mouse must rest this long, so crossing a list stays silent

function pressableOf(target: EventTarget | null): Element | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest(PRESSABLE);
  if (!el || el.closest('[data-sound="off"]')) return null;
  if (el.matches(':disabled, [aria-disabled="true"], [data-disabled]')) return null;
  return el;
}

/** The sound of pressing this element, or null for none. */
export function pressSound(target: EventTarget | null): SoundName | null {
  const el = pressableOf(target);
  if (!el) return null;
  if (el.matches('[role="switch"], [aria-pressed], input[type="checkbox"], input[type="radio"]')) return 'toggle';
  if (el.matches('[aria-haspopup]:not([aria-haspopup="false"]), summary, select')) return 'open';
  if (el.matches('a[href], [role="tab"], nav button')) return 'nav';
  return 'click';
}

/** Sounds for hovering and pressing, for the whole app. Use it once. */
export function usePageSounds(): void {
  useEffect(() => {
    let over: Element | null = null;
    let restTimer = 0;
    let menuPressedAt = 0;

    const onPointerDown = (event: PointerEvent) => {
      // Menus open on press, and then the click never reaches their button.
      if (event.button !== 0 || pressSound(event.target) !== 'open') return;
      menuPressedAt = performance.now();
      playSound('open');
    };

    const onClick = (event: MouseEvent) => {
      const sound = pressSound(event.target);
      if (!sound || (sound === 'open' && performance.now() - menuPressedAt < 1000)) return;
      playSound(sound);
    };

    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      const special = event.target instanceof Element ? event.target.closest('[data-sound-hover]') : null;
      const el = special ?? pressableOf(event.target);
      if (el === over) return;
      over = el;
      window.clearTimeout(restTimer);
      if (!el || event.buttons) return;
      const sound = (special?.getAttribute('data-sound-hover') ?? 'hover') as SoundName;
      restTimer = window.setTimeout(() => playSound(sound), HOVER_REST_MS);
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('pointerover', onPointerOver, true);
    return () => {
      window.clearTimeout(restTimer);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('pointerover', onPointerOver, true);
    };
  }, []);
}
