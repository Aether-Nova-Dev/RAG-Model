import { afterEach, expect, it } from 'vitest';
import { pressSound } from './usePageSounds';

afterEach(() => {
  document.body.innerHTML = '';
});

function soundOf(html: string): string | null {
  document.body.innerHTML = html;
  return pressSound(document.querySelector('[data-x]'));
}

it('gives each kind of control its own sound', () => {
  expect(soundOf('<button><i data-x></i></button>')).toBe('click');
  expect(soundOf('<a href="/chats" data-x>All chats</a>')).toBe('nav');
  expect(soundOf('<nav><button data-x>Team</button></nav>')).toBe('nav');
  expect(soundOf('<button aria-haspopup="menu" data-x></button>')).toBe('open');
  expect(soundOf('<button role="switch" data-x></button>')).toBe('toggle');
  expect(soundOf('<button aria-pressed="false" data-x></button>')).toBe('toggle');
});

it('stays silent on plain text, disabled buttons and parts with their own sounds', () => {
  expect(soundOf('<p data-x>Text</p>')).toBeNull();
  expect(soundOf('<button disabled data-x></button>')).toBeNull();
  expect(soundOf('<div data-sound="off"><button data-x></button></div>')).toBeNull();
});
