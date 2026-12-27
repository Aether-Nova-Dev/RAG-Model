import { useCallback, useEffect, useRef, useState } from 'react';
import { SpeechPlayer } from '../services/liveAudio';
import { keepQuiet } from '../services/sounds';
import { synthesizeSpeech } from '../services/speechService';
import { sentencesToRead } from '../utils/readAloud';

export interface ReadAloud {
  /** The answer being read, or null. */
  readingId: string | null;
  /** True until the first sentence is heard. */
  preparing: boolean;
  /** The sentence being spoken now. */
  sentence: string;
  /** Start reading this answer, or stop it if it is the one being read. Call it from a click. */
  toggle: (id: string, markdown: string) => void;
  stop: () => void;
}

/**
 * Reads one answer at a time with the voice of live voice, sentence by sentence. If the voice service
 * is not available, the browser's own voice takes over. `onFail` is called when there is no voice at all.
 */
export function useReadAloud(onFail: () => void): ReadAloud {
  const [readingId, setReadingId] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [sentence, setSentence] = useState('');
  const current = useRef<{ id: string; player: SpeechPlayer; endQuiet: () => void } | null>(null);
  const onFailRef = useRef(onFail);
  onFailRef.current = onFail;

  const stop = useCallback(() => {
    const reading = current.current;
    if (!reading) return;
    current.current = null;
    reading.player.dispose();
    reading.endQuiet();
    setReadingId(null);
    setPreparing(false);
    setSentence('');
  }, []);

  const toggle = useCallback(
    (id: string, markdown: string) => {
      const same = current.current?.id === id;
      stop();
      if (same) return;
      const sentences = sentencesToRead(markdown);
      if (!sentences.length) return;

      const isCurrent = () => current.current?.player === player;
      const player: SpeechPlayer = new SpeechPlayer({
        direct: true,
        synthesize: (text, signal) => synthesizeSpeech(text, { signal }),
        onSentenceStart: (text) => {
          if (!isCurrent()) return;
          setPreparing(false);
          setSentence(text);
        },
        onIdle: () => {
          if (isCurrent()) stop();
        },
        onFallback: () => {
          if (!isCurrent() || 'speechSynthesis' in window) return;
          stop();
          onFailRef.current();
        },
      });
      try {
        player.unlock(); // inside the click, so the browser allows sound
      } catch {
        onFailRef.current();
        return;
      }
      // Button sounds would talk over the voice.
      current.current = { id, player, endQuiet: keepQuiet() };
      setReadingId(id);
      setPreparing(true);
      void player.prepareOutput();
      player.begin();
      sentences.forEach((text) => player.enqueue(text));
      player.end();
    },
    [stop],
  );

  // Leaving the page ends the reading.
  useEffect(() => stop, [stop]);

  return { readingId, preparing, sentence, toggle, stop };
}
