import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LiveVoiceState } from './useLiveVoice';

const played: string[] = [];
let quiet = 0;
vi.mock('../services/sounds', () => ({
  playSound: (name: string) => played.push(name),
  buzz: () => {},
  keepQuiet: () => {
    quiet += 1;
    return () => (quiet -= 1);
  },
}));
import { useDictationSounds, useLiveVoiceSounds } from './useVoiceSounds';

beforeEach(() => {
  played.length = 0;
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

function live() {
  let props = { open: false, state: 'idle' as LiveVoiceState, speakingSentence: '', notice: null, muted: false };
  const hook = renderHook((p: typeof props) => useLiveVoiceSounds(p), { initialProps: props });
  return {
    set(next: Partial<typeof props>) {
      played.length = 0;
      props = { ...props, ...next };
      hook.rerender(props);
      return [...played];
    },
  };
}

it('plays a sound for each step of a live conversation', () => {
  const l = live();
  expect(l.set({ open: true, state: 'starting' })).toEqual(['liveOpen']);
  expect(quiet).toBe(1);
  expect(l.set({ state: 'listening' })).toEqual(['liveListen']);
  expect(l.set({ state: 'transcribing' })).toEqual(['liveHeard']);
  expect(l.set({ state: 'thinking' })).toEqual([]);
  vi.advanceTimersByTime(3000);
  expect(played).toEqual(['liveThink', 'liveThink']);
  expect(l.set({ state: 'speaking', speakingSentence: 'Hello.' })).toEqual([]);
  vi.advanceTimersByTime(5000);
  expect(played).toEqual([]);
  expect(l.set({ speakingSentence: '', state: 'listening' })).toEqual(['liveListen']);
  expect(l.set({ muted: true })).toEqual(['liveMicOff']);
  expect(l.set({ open: false, state: 'idle', muted: false })).toEqual(['liveEnd']);
  expect(quiet).toBe(0);
});

it('stays silent when you interrupt the reply by talking', () => {
  const l = live();
  l.set({ open: true, state: 'speaking', speakingSentence: 'A long answer.' });
  expect(l.set({ state: 'listening' })).toEqual([]);
  expect(l.set({ state: 'speaking' })).toEqual([]);
});

it('says when dictation starts and stops', () => {
  const hook = renderHook((s: 'idle' | 'recording' | 'transcribing') => useDictationSounds(s), { initialProps: 'idle' });
  hook.rerender('recording');
  expect(quiet).toBe(1);
  hook.rerender('transcribing');
  expect(quiet).toBe(0);
  hook.rerender('idle');
  expect(played).toEqual(['liveListen', 'liveHeard']);
});
