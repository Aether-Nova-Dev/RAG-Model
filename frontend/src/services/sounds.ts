// Small interface sounds, made in the browser with Web Audio (no sound files, no packages).
//
// Rules:
// - Off until the person turns sounds on. The choice and the volume are saved in this browser.
// - Quiet mode: while the microphone is open (live voice, dictation) only the short voice sounds and
//   errors play, so the microphone never picks up button sounds.
// - Voice sounds stay under VOICE_CUE_MAX seconds. The voice detection needs 140 ms of sound to think
//   that somebody is talking (START_MS in liveAudio.ts), so a cue can never start a question.
// - The browser only allows sound after the first click or key press on the page.

interface Tone {
  kind: 'tone';
  /** Start and end pitch in Hz. */
  from: number;
  to?: number;
  wave?: OscillatorType;
  at?: number;
  length: number;
  gain: number;
}

interface Noise {
  kind: 'noise';
  /** Filter sweep in Hz: low is a soft thud, high is a hiss. */
  from: number;
  to?: number;
  filter: BiquadFilterType;
  at?: number;
  length: number;
  gain: number;
  /** Part of the length used to fade in (0..1). */
  rise?: number;
}

type Part = Tone | Noise;

const tone = (from: number, to: number, at: number, length: number, gain: number, wave: OscillatorType = 'sine'): Tone => ({
  kind: 'tone', from, to, at, length, gain, wave,
});
const noise = (
  filter: BiquadFilterType, from: number, to: number, at: number, length: number, gain: number, rise = 0.05,
): Noise => ({ kind: 'noise', filter, from, to, at, length, gain, rise });

export const VOICE_CUE_MAX = 0.12;

export const SOUNDS = {
  // buttons and pages
  hover: [tone(1320, 1180, 0, 0.045, 0.016)],
  click: [tone(520, 360, 0, 0.065, 0.11)],
  nav: [tone(440, 440, 0, 0.07, 0.075), tone(660, 660, 0.055, 0.1, 0.07)],
  open: [tone(420, 620, 0, 0.1, 0.085)],
  toggle: [tone(560, 700, 0, 0.06, 0.09)],
  // signed in: four soft notes going up, the last one rings out
  welcome: [
    tone(392, 392, 0, 0.3, 0.075),
    tone(494, 494, 0.11, 0.32, 0.075),
    tone(587, 587, 0.22, 0.4, 0.075),
    tone(784, 784, 0.34, 0.9, 0.085),
    tone(1568, 1568, 0.34, 0.5, 0.012),
  ],
  // chat, messages and files
  send: [tone(480, 820, 0, 0.12, 0.1)],
  reply: [tone(587, 587, 0, 0.22, 0.09), tone(880, 880, 0.1, 0.42, 0.075), tone(1760, 1760, 0.1, 0.2, 0.01)],
  info: [tone(660, 660, 0, 0.2, 0.085)],
  done: [tone(587, 587, 0, 0.18, 0.085), tone(880, 880, 0.09, 0.32, 0.08)],
  ready: [tone(587, 587, 0, 0.18, 0.08), tone(740, 740, 0.09, 0.2, 0.08), tone(1175, 1175, 0.18, 0.42, 0.065)],
  // something new appears: a small bubble
  added: [tone(520, 840, 0, 0.09, 0.09), tone(1040, 1040, 0.07, 0.24, 0.05)],
  // something is thrown away: soft paper, then a small thud in the bin
  trash: [
    noise('bandpass', 2100, 1100, 0, 0.09, 0.09, 0.3),
    noise('bandpass', 1600, 700, 0.075, 0.12, 0.1, 0.25),
    tone(190, 95, 0.17, 0.13, 0.13),
  ],
  // admin pages: the same sounds under their own names, so admins can switch them alone
  adminDone: [tone(587, 587, 0, 0.18, 0.085), tone(880, 880, 0.09, 0.32, 0.08)],
  adminTrash: [
    noise('bandpass', 2100, 1100, 0, 0.09, 0.09, 0.3),
    noise('bandpass', 1600, 700, 0.075, 0.12, 0.1, 0.25),
    tone(190, 95, 0.17, 0.13, 0.13),
  ],
  error: [tone(294, 294, 0, 0.15, 0.14), tone(220, 220, 0.12, 0.26, 0.14)],
  // live voice and dictation: short on purpose, see VOICE_CUE_MAX
  liveOpen: [tone(330, 440, 0, 0.05, 0.12), tone(494, 660, 0.06, 0.055, 0.12)],
  // your turn: two clear notes going up; heard you: the same going down
  liveListen: [tone(659, 659, 0, 0.055, 0.12), tone(988, 988, 0.045, 0.07, 0.12), tone(1976, 1976, 0.045, 0.05, 0.012)],
  liveHeard: [tone(784, 784, 0, 0.05, 0.1), tone(523, 523, 0.045, 0.07, 0.11)],
  liveThink: [tone(330, 350, 0, 0.09, 0.041)],
  liveMissed: [tone(392, 392, 0, 0.05, 0.095), tone(330, 330, 0.05, 0.06, 0.095)],
  liveMicOff: [tone(440, 300, 0, 0.09, 0.102)],
  liveMicOn: [tone(330, 520, 0, 0.09, 0.102)],
  liveEnd: [tone(784, 784, 0, 0.12, 0.09), tone(587, 587, 0.09, 0.14, 0.09), tone(392, 392, 0.19, 0.3, 0.1)],
  // snow
  snowThrow: [noise('bandpass', 450, 1300, 0, 0.26, 0.13, 0.5)],
  snowHit: [noise('lowpass', 900, 220, 0, 0.16, 0.24, 0.08), tone(140, 75, 0, 0.1, 0.12)],
} satisfies Record<string, Part[]>;

export type SoundName = keyof typeof SOUNDS;

// ------------------------------------------------------------------ groups, for the settings window

export type SoundGroup = 'hover' | 'buttons' | 'chat' | 'files' | 'errors' | 'voice' | 'snow' | 'login' | 'admin';

const GROUP_SOUNDS: Record<SoundGroup, SoundName[]> = {
  hover: ['hover'],
  buttons: ['click', 'nav', 'open', 'toggle'],
  chat: ['reply', 'send'],
  files: ['done', 'ready', 'added', 'trash', 'info'],
  errors: ['error'],
  voice: ['liveListen', 'liveOpen', 'liveHeard', 'liveThink', 'liveMissed', 'liveMicOff', 'liveMicOn', 'liveEnd'],
  snow: ['snowHit', 'snowThrow'],
  login: ['welcome'],
  admin: ['adminDone', 'adminTrash'],
};

const GROUPS = Object.keys(GROUP_SOUNDS) as SoundGroup[];

export function groupOf(name: SoundName): SoundGroup | undefined {
  return GROUPS.find((group) => GROUP_SOUNDS[group].includes(name));
}

/** How long a sound lasts, in seconds. */
export function soundLength(name: SoundName): number {
  return Math.max(...(SOUNDS[name] as Part[]).map((p) => (p.at ?? 0) + p.length));
}

// ------------------------------------------------------------------ the saved choice

export interface SoundSetting {
  on: boolean;
  /** 0..1 */
  volume: number;
  /** Groups the person switched off. */
  off: SoundGroup[];
  /** Short buzz in live voice, on phones that can do it. */
  vibrate: boolean;
}

const ON_KEY = 'aether.sound';
const VOLUME_KEY = 'aether.sound.volume';
const OFF_KEY = 'aether.sound.off';
const VIBRATE_KEY = 'aether.vibrate';
const DEFAULT_VOLUME = 0.6;

function readSetting(): SoundSetting {
  try {
    const saved = window.localStorage.getItem(VOLUME_KEY);
    const off = (window.localStorage.getItem(OFF_KEY) ?? '').split(',');
    const volume = saved === null ? Number.NaN : Number(saved);
    return {
      on: window.localStorage.getItem(ON_KEY) === 'on',
      volume: volume >= 0 && volume <= 1 ? volume : DEFAULT_VOLUME,
      off: GROUPS.filter((group) => off.includes(group)),
      vibrate: window.localStorage.getItem(VIBRATE_KEY) !== 'off',
    };
  } catch {
    return { on: false, volume: DEFAULT_VOLUME, off: [], vibrate: true };
  }
}

let setting = readSetting();
const listeners = new Set<() => void>();

export function getSoundSetting(): SoundSetting {
  return setting;
}

export function subscribeSound(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function changeSound(next: Partial<SoundSetting>): void {
  setting = { ...setting, ...next };
  try {
    window.localStorage.setItem(ON_KEY, setting.on ? 'on' : 'off');
    window.localStorage.setItem(VOLUME_KEY, String(setting.volume));
    window.localStorage.setItem(OFF_KEY, setting.off.join(','));
    window.localStorage.setItem(VIBRATE_KEY, setting.vibrate ? 'on' : 'off');
  } catch {
    // Storage can be blocked; the choice then lasts for this visit only.
  }
  if (master) master.gain.value = setting.volume;
  listeners.forEach((listener) => listener());
}

// ------------------------------------------------------------------ playing

const IDLE_MS = 20000; // let the sound card sleep after this long without a sound
const LATE_MS = 250; // a sound that had to wait longer than this for the browser is skipped
const MIN_GAP_MS: Partial<Record<SoundName, number>> = { hover: 110, error: 500, done: 300, ready: 1500, snowHit: 60 };

let context: AudioContext | null = null;
let master: GainNode | null = null;
let hiss: AudioBuffer | null = null;
let idleTimer = 0;
let quietCount = 0;
const lastPlayed = new Map<SoundName, number>();

/** Keep button sounds away while the microphone is open. Returns the function that ends it. */
export function keepQuiet(): () => void {
  quietCount += 1;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    quietCount -= 1;
  };
}

function allowedNow(name: SoundName): boolean {
  const group = groupOf(name);
  if (group && setting.off.includes(group)) return false;
  return quietCount === 0 || name === 'error' || name.startsWith('live');
}

function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.5), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/** Put one sound on an audio context, starting now. Works with an offline context too. */
export function renderSound(ctx: BaseAudioContext, out: AudioNode, name: SoundName, strength = 1): void {
  for (const part of SOUNDS[name] as Part[]) {
    const start = ctx.currentTime + (part.at ?? 0);
    const end = start + part.length;
    const level = ctx.createGain();
    const peak = Math.max(0.0002, part.gain * strength);
    // Quick fade in and a soft fade out, so there is never a click at the start or the end.
    const rise = part.kind === 'noise' ? Math.max(0.006, part.length * (part.rise ?? 0.05)) : Math.min(0.012, part.length / 4);
    level.gain.setValueAtTime(0.0001, start);
    level.gain.exponentialRampToValueAtTime(peak, start + rise);
    level.gain.exponentialRampToValueAtTime(0.0001, end);
    level.connect(out);
    if (part.kind === 'tone') {
      const osc = ctx.createOscillator();
      osc.type = part.wave ?? 'sine';
      osc.frequency.setValueAtTime(part.from, start);
      if (part.to && part.to !== part.from) osc.frequency.exponentialRampToValueAtTime(part.to, end);
      osc.connect(level);
      osc.start(start);
      osc.stop(end + 0.02);
    } else {
      if (!hiss || hiss.sampleRate !== ctx.sampleRate) hiss = noiseBuffer(ctx);
      const source = ctx.createBufferSource();
      source.buffer = hiss;
      const filter = ctx.createBiquadFilter();
      filter.type = part.filter;
      filter.frequency.setValueAtTime(part.from, start);
      filter.frequency.exponentialRampToValueAtTime(part.to ?? part.from, end);
      source.connect(filter);
      filter.connect(level);
      source.start(start, Math.random() * 0.1, part.length + 0.02);
    }
  }
}

function getContext(): AudioContext | null {
  if (context) return context;
  const Ctx =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  context = new Ctx();
  master = context.createGain();
  master.gain.value = setting.volume;
  master.connect(context.destination);
  return context;
}

function sleepLater(): void {
  window.clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => void context?.suspend().catch(() => {}), IDLE_MS);
}

/** Play a sound. `strength` (0..1) makes it softer. Never throws: a missing sound must not break a page. */
export function playSound(name: SoundName, strength = 1): void {
  if (allowedNow(name)) play(name, strength);
}

/** Play the first sound of a group, also when the group is off: the play button in the settings. */
export function previewGroup(group: SoundGroup): void {
  play(GROUP_SOUNDS[group][0], 1);
}

function play(name: SoundName, strength: number): void {
  if (typeof window === 'undefined' || !setting.on || setting.volume === 0) return;
  // Before the first click the browser refuses sound and would only print warnings.
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  const asked = performance.now();
  if (asked - (lastPlayed.get(name) ?? -Infinity) < (MIN_GAP_MS[name] ?? 30)) return;
  lastPlayed.set(name, asked);
  try {
    const ctx = getContext();
    const out = master;
    if (!ctx || !out) return;
    sleepLater();
    if (ctx.state === 'running') {
      renderSound(ctx, out, name, strength);
      return;
    }
    void ctx
      .resume()
      .then(() => {
        if (performance.now() - asked < LATE_MS) renderSound(ctx, out, name, strength);
      })
      .catch(() => {});
  } catch {
    // No sound is better than a broken page.
  }
}

/** A short buzz on phones that can do it (Android). Has its own switch in the settings. */
export function buzz(pattern: number | number[]): void {
  if (typeof navigator === 'undefined' || !setting.vibrate || typeof navigator.vibrate !== 'function') return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Not allowed here: nothing to do.
  }
}
