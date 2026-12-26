import { useEffect } from 'react';
import { playSound } from '../services/sounds';

/** Play the error sound when an error message appears or changes. */
export function useErrorSound(message: string | null | undefined): void {
  useEffect(() => {
    if (message) playSound('error');
  }, [message]);
}
