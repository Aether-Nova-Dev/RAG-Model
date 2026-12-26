import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { SpeechPlayerOptions } from '../services/liveAudio';

interface FakePlayer {
  opts: SpeechPlayerOptions;
  said: string[];
  disposed: boolean;
}
const players = vi.hoisted(() => [] as FakePlayer[]);
vi.mock('../services/liveAudio', async (original) => ({
  ...(await original<typeof import('../services/liveAudio')>()),
  SpeechPlayer: class {
    said: string[] = [];
    disposed = false;
    constructor(public opts: SpeechPlayerOptions) {
      players.push(this);
    }
    unlock() {}
    async prepareOutput() {}
    begin() {}
    end() {}
    enqueue(text: string) {
      this.said.push(text);
    }
    dispose() {
      this.disposed = true;
    }
  },
}));
import { useReadAloud } from './useReadAloud';

beforeEach(() => {
  players.length = 0;
});

it('reads an answer, follows the voice and ends by itself', () => {
  const { result } = renderHook(() => useReadAloud(() => {}));
  act(() => result.current.toggle('a', 'First sentence here [1]. Second sentence here.'));
  expect(result.current).toMatchObject({ readingId: 'a', preparing: true });
  expect(players[0].said).toEqual(['First sentence here.', 'Second sentence here.']);

  act(() => players[0].opts.onSentenceStart?.('First sentence here.'));
  expect(result.current).toMatchObject({ preparing: false, sentence: 'First sentence here.' });

  act(() => players[0].opts.onIdle?.());
  expect(result.current).toMatchObject({ readingId: null, sentence: '' });
  expect(players[0].disposed).toBe(true);
});

it('reads one answer at a time, and a second press stops it', () => {
  const { result, unmount } = renderHook(() => useReadAloud(() => {}));
  act(() => result.current.toggle('a', 'The first answer.'));
  act(() => result.current.toggle('b', 'The second answer.'));
  expect(players[0].disposed).toBe(true);
  expect(result.current.readingId).toBe('b');
  // A late message from the old voice changes nothing.
  act(() => players[0].opts.onIdle?.());
  expect(result.current.readingId).toBe('b');

  act(() => result.current.toggle('b', 'The second answer.'));
  expect(result.current.readingId).toBeNull();

  act(() => result.current.toggle('a', 'The first answer.'));
  unmount();
  expect(players.every((p) => p.disposed)).toBe(true);
});

it('says so when there is no voice at all', () => {
  const onFail = vi.fn();
  const { result } = renderHook(() => useReadAloud(onFail));
  act(() => result.current.toggle('a', 'The first answer.'));
  act(() => players[0].opts.onFallback?.()); // jsdom has no browser voice either
  expect(onFail).toHaveBeenCalledOnce();
  expect(result.current.readingId).toBeNull();
});
