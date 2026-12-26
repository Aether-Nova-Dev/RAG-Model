import { useSyncExternalStore } from 'react';
import { changeSound, getSoundSetting, subscribeSound, type SoundSetting } from '../services/sounds';

/** The saved sound choice, the same everywhere in the app, and the function that changes it. */
export function useSoundSetting(): SoundSetting & { change: (next: Partial<SoundSetting>) => void } {
  const setting = useSyncExternalStore(subscribeSound, getSoundSetting);
  return { ...setting, change: changeSound };
}
