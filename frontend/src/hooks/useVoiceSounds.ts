import { useEffect, useRef } from 'react';
import { buzz, keepQuiet, playSound } from '../services/sounds';
import type { LiveNotice } from '../services/liveVoiceErrors';
import type { LiveVoiceState } from './useLiveVoice';
import type { VoiceRecorderStatus } from './useVoiceRecorder';

const THINK_FIRST_MS = 900;
const THINK_EVERY_MS = 1700;

interface LiveSoundsInput {
  open: boolean;
  state: LiveVoiceState;
  /** The sentence being spoken; '' when the reply has ended. */
  speakingSentence: string;
  notice: LiveNotice | null;
  muted: boolean;
}

/**
 * Sounds that tell you what live voice is doing without looking at the screen:
 * opened, listening, heard you, thinking, did not understand, problem, closed.
 */
export function useLiveVoiceSounds({ open, state, speakingSentence, notice, muted }: LiveSoundsInput): void {
  const wasOpen = useRef(false);
  const before = useRef<LiveVoiceState>('idle');
  const wasMuted = useRef(muted);

  useEffect(() => {
    if (!open) return;
    return keepQuiet();
  }, [open]);

  useEffect(() => {
    if (open === wasOpen.current) return;
    wasOpen.current = open;
    playSound(open ? 'liveOpen' : 'liveEnd');
    buzz(open ? [18, 50, 18] : 30);
  }, [open]);

  useEffect(() => {
    const from = before.current;
    before.current = state;
    if (!open || from === state) return;
    if (state === 'listening') {
      // Your turn: at the start, and when the reply is over. Not when you interrupt the reply by
      // talking (it is only paused then, so its sentence is still there): a sound would talk over you.
      if (from === 'starting' || (from === 'speaking' && !speakingSentence)) {
        playSound('liveListen');
        buzz(18);
      }
    } else if (state === 'transcribing') {
      playSound('liveHeard');
      buzz(12);
    } else if (state === 'error') {
      playSound('error');
      buzz([40, 60, 40]);
    }
  }, [open, state, speakingSentence]);

  // A very soft pulse while the answer is on its way.
  useEffect(() => {
    if (!open || state !== 'thinking') return;
    let timer = window.setTimeout(function pulse() {
      playSound('liveThink');
      timer = window.setTimeout(pulse, THINK_EVERY_MS);
    }, THINK_FIRST_MS);
    return () => window.clearTimeout(timer);
  }, [open, state]);

  useEffect(() => {
    if (open && notice && !notice.fatal && notice.kind !== 'info') playSound('liveMissed');
  }, [open, notice]);

  useEffect(() => {
    if (muted === wasMuted.current) return;
    wasMuted.current = muted;
    if (open) playSound(muted ? 'liveMicOff' : 'liveMicOn');
  }, [open, muted]);
}

/** Dictation in the chat box: a sound when the microphone opens and when it closes. */
export function useDictationSounds(status: VoiceRecorderStatus): void {
  const before = useRef(status);

  useEffect(() => {
    if (status !== 'recording') return;
    return keepQuiet();
  }, [status]);

  useEffect(() => {
    const from = before.current;
    before.current = status;
    if (from === status) return;
    if (status === 'recording') {
      playSound('liveListen');
      buzz(18);
    } else if (status === 'error') playSound('error');
    else if (from === 'recording') playSound('liveHeard');
  }, [status]);
}
