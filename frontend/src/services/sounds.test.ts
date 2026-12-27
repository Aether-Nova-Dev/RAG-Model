import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VadMachine } from './liveAudio';

const started: string[] = [];

class FakeParam {
  value = 0;
  setValueAtTime() {}
  exponentialRampToValueAtTime() {}
}
class FakeNode {
  gain = new FakeParam();
  frequency = new FakeParam();
  type = '';
  buffer: unknown = null;
  connect() {}
  stop() {}
  start() {
    started.push(this.buffer ? 'noise' : 'tone');
  }
}
class FakeContext {
  state = 'running';
  currentTime = 0;
  sampleRate = 8000;
  destination = {};
  createGain = () => new FakeNode();
  createOscillator = () => new FakeNode();
  createBufferSource = () => new FakeNode();
  createBiquadFilter = () => new FakeNode();
  createBuffer = (_c: number, length: number, sampleRate: number) => ({ sampleRate, getChannelData: () => new Float32Array(length) });
  resume = () => Promise.resolve();
  suspend = () => Promise.resolve();
}

async function load() {
  vi.resetModules();
  return import('./sounds');
}

beforeEach(() => {
  started.length = 0;
  localStorage.clear();
  vi.stubGlobal('AudioContext', FakeContext);
});
afterEach(() => vi.unstubAllGlobals());

describe('sounds', () => {
  it('are off until the person turns them on, and the choice is remembered', async () => {
    let sounds = await load();
    sounds.playSound('click');
    expect(started).toHaveLength(0);

    sounds.changeSound({ on: true, volume: 0.3 });
    sounds.playSound('click');
    expect(started).toEqual(['tone']);

    sounds = await load();
    expect(sounds.getSoundSetting()).toMatchObject({ on: true, volume: 0.3, off: [] });
  });

  it('can be switched off group by group, and still be tried in the settings', async () => {
    let sounds = await load();
    sounds.changeSound({ on: true, off: ['buttons'] });
    sounds.playSound('click');
    expect(started).toHaveLength(0);
    sounds.playSound('hover');
    expect(started).toHaveLength(1);
    sounds.previewGroup('buttons');
    expect(started).toHaveLength(2);

    sounds = await load();
    expect(sounds.getSoundSetting().off).toEqual(['buttons']);
  });

  it('every sound belongs to a group, so everything can be switched off', async () => {
    const { SOUNDS, groupOf } = await load();
    for (const name of Object.keys(SOUNDS) as (keyof typeof SOUNDS)[]) expect(groupOf(name), name).toBeDefined();
  });

  it('only play voice sounds and errors while the microphone is open', async () => {
    const sounds = await load();
    sounds.changeSound({ on: true });
    const end = sounds.keepQuiet();
    sounds.playSound('click');
    sounds.playSound('snowHit');
    expect(started).toHaveLength(0);
    sounds.playSound('liveHeard');
    const heard = sounds.SOUNDS.liveHeard.length;
    expect(started).toHaveLength(heard);
    end();
    end(); // ending twice changes nothing
    sounds.playSound('click');
    expect(started).toHaveLength(heard + 1);
  });

  it('do not repeat the same sound too fast', async () => {
    const sounds = await load();
    sounds.changeSound({ on: true });
    sounds.playSound('hover');
    sounds.playSound('hover');
    expect(started).toHaveLength(1);
  });

  it('keep the page working when the browser has no sound', async () => {
    vi.stubGlobal('AudioContext', undefined);
    const sounds = await load();
    sounds.changeSound({ on: true });
    expect(() => sounds.playSound('click')).not.toThrow();
  });

  it('voice sounds are too short to be heard as a person talking', async () => {
    const { VOICE_CUE_MAX, soundLength, SOUNDS } = await load();
    const names = (Object.keys(SOUNDS) as (keyof typeof SOUNDS)[]).filter((n) => n.startsWith('live') && n !== 'liveEnd');
    for (const name of names) {
      expect(soundLength(name), name).toBeLessThanOrEqual(VOICE_CUE_MAX);
      const vad = new VadMachine();
      const events: string[] = [];
      for (let ms = 0; ms < soundLength(name) * 1000; ms += 20) events.push(vad.push(0.2, 20));
      for (let i = 0; i < 50; i += 1) events.push(vad.push(0.001, 20));
      expect(events, name).not.toContain('start');
    }
  });
});
