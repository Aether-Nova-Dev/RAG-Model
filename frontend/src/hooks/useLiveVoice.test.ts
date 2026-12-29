// Live voice turn handling: a sound picked up while the agent is thinking must not cancel the
// answer being prepared (the answer then showed in the chat but was never spoken).
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { MicVadOptions, SpeechPlayerOptions } from '../services/liveAudio';

const audio = vi.hoisted(() => ({
  mic: null as null | { opts: MicVadOptions },
  player: null as null | {
    opts: SpeechPlayerOptions;
    spoken: string[];
    ended: boolean;
    paused: boolean;
  },
}));

vi.mock('../services/liveAudio', async (importOriginal) => {
  const real = await importOriginal<typeof import('../services/liveAudio')>();

  class FakeMicVad {
    opts: MicVadOptions;
    constructor(opts: MicVadOptions) {
      this.opts = opts;
      audio.mic = this;
    }
    static isSupported() {
      return true;
    }
    async start() {}
    stop() {}
    setBargeMode() {}
    setMuted() {}
    async resume() {
      return true;
    }
    stats() {
      return { mic: 0, out: 0, threshold: 0, barge: false, coupling: 0, noiseFloor: 0 };
    }
  }

  // Records what the hook asks it to say; "playing" is not simulated.
  class FakeSpeechPlayer {
    opts: SpeechPlayerOptions;
    spoken: string[] = [];
    ended = false;
    paused = false;
    private queue: string[] = [];
    private expectingMore = false;
    constructor(opts: SpeechPlayerOptions) {
      this.opts = opts;
      audio.player = this;
    }
    get echoCancelled() {
      return true;
    }
    get isActive() {
      return this.queue.length > 0 || this.expectingMore;
    }
    unlock() {}
    async prepareOutput() {}
    begin() {
      this.cancel();
      this.expectingMore = true;
      this.ended = false;
    }
    enqueue(text: string) {
      this.queue.push(text);
      this.spoken.push(text);
    }
    end() {
      this.expectingMore = false;
      this.ended = true;
    }
    pause() {
      this.paused = true;
    }
    resume() {
      this.paused = false;
    }
    cancel() {
      this.queue = [];
      this.expectingMore = false;
      this.paused = false;
    }
    async wake() {}
    outputLevel() {
      return 0;
    }
    dispose() {
      this.cancel();
    }
  }

  return { ...real, MicVad: FakeMicVad, SpeechPlayer: FakeSpeechPlayer };
});

const transcribeAudio = vi.hoisted(() => vi.fn());
vi.mock('../services/speechService', async (importOriginal) => {
  const real = await importOriginal<typeof import('../services/speechService')>();
  return { ...real, transcribeAudio, synthesizeSpeech: vi.fn() };
});

import { useLiveVoice } from './useLiveVoice';
import type { LiveAskFn, LiveAskResult } from './useLiveVoice';

const ANSWER = 'RAG means retrieval augmented generation.';
const TWO_SECONDS = () => new Float32Array(16000 * 2);

/** An ask() whose words and result the test releases by hand. */
function controlledAsk() {
  let onToken: (chunk: string) => void = () => {};
  let resolve: (result: LiveAskResult) => void = () => {};
  const ask = vi.fn<LiveAskFn>((_question, handlers) => {
    onToken = handlers.onToken;
    return new Promise<LiveAskResult>((r) => {
      resolve = r;
      // like the chat page: a cancelled question ends with "Generation stopped."
      handlers.signal.addEventListener('abort', () => r({ answer: null, error: 'Generation stopped.' }), {
        once: true,
      });
    });
  });
  return {
    ask,
    stream: (chunk: string) => onToken(chunk),
    finish: (result: LiveAskResult) => resolve(result),
  };
}

async function startAndAsk(ask: LiveAskFn) {
  const hook = renderHook(() => useLiveVoice({ ask }));
  await act(async () => {
    await hook.result.current.start();
  });
  expect(hook.result.current.state).toBe('listening');

  transcribeAudio.mockResolvedValueOnce({ text: 'What is RAG?' });
  await act(async () => {
    audio.mic!.opts.onSpeechEnd!(TWO_SECONDS());
  });
  expect(hook.result.current.state).toBe('thinking');
  return hook;
}

/** A sound while the agent is thinking: the reply pauses and the sound is transcribed. */
async function soundWhileThinking(text: string) {
  transcribeAudio.mockResolvedValueOnce({ text });
  await act(async () => {
    audio.mic!.opts.onSpeechStart!();
  });
  await act(async () => {
    audio.mic!.opts.onSpeechEnd!(TWO_SECONDS());
  });
}

describe('useLiveVoice turns', () => {
  beforeEach(() => {
    transcribeAudio.mockReset();
    audio.mic = null;
    audio.player = null;
  });

  it('speaks the answer when a sound during thinking transcribes to nothing', async () => {
    const { ask, stream, finish } = controlledAsk();
    const hook = await startAndAsk(ask);

    await soundWhileThinking('');
    expect(hook.result.current.state).toBe('thinking'); // resumed, still waiting for the answer

    await act(async () => {
      stream(`${ANSWER} `);
      finish({ answer: ANSWER, error: null });
    });

    expect(audio.player!.spoken.join(' ')).toContain(ANSWER);
    expect(audio.player!.ended).toBe(true); // the reply is closed, so the voice bar can move on
    expect(audio.player!.paused).toBe(false);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(hook.result.current.notice).toBeNull();
  });

  it('speaks an answer that arrives whole after two sounds during thinking', async () => {
    const { ask, finish } = controlledAsk();
    await startAndAsk(ask);

    await soundWhileThinking(''); // e.g. a cough that Whisper heard as silence
    await soundWhileThinking('');
    await act(async () => {
      finish({ answer: ANSWER, error: null }); // the whole answer at once, nothing streamed
    });

    expect(audio.player!.spoken.join(' ')).toContain(ANSWER);
    expect(audio.player!.ended).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('drops the answer quietly when you say "stop" while it is thinking', async () => {
    const { ask, finish } = controlledAsk();
    const hook = await startAndAsk(ask);

    await soundWhileThinking('stop');
    expect(hook.result.current.state).toBe('listening');

    await act(async () => {
      finish({ answer: null, error: 'aborted' }); // the dropped request ends with an error
    });

    expect(audio.player!.spoken.join(' ')).not.toContain(ANSWER);
    expect(hook.result.current.notice).toBeNull(); // no "the answer failed" message
    expect(hook.result.current.state).toBe('listening');
  });

  it('asks the new question when you really interrupt', async () => {
    const first = controlledAsk();
    const hook = await startAndAsk(first.ask);

    await soundWhileThinking('Actually, what is a vector database?');

    expect(first.ask).toHaveBeenCalledTimes(2);
    expect(first.ask.mock.calls[1][0]).toContain('what is a vector database');
    expect(hook.result.current.state).toBe('thinking');
  });
});
