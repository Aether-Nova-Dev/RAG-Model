import { Loader2, Square, Volume2 } from 'lucide-react';

interface ListenButtonProps {
  state: 'idle' | 'preparing' | 'reading';
  onPress: () => void;
}

const LABELS = { idle: 'Listen', preparing: 'Getting the voice ready', reading: 'Stop' };

/** Reads the answer aloud, and stops it when pressed again. */
export default function ListenButton({ state, onPress }: ListenButtonProps) {
  return (
    <button
      type="button"
      className={state === 'idle' ? 'listen-btn' : 'listen-btn is-on'}
      aria-label={state === 'idle' ? 'Listen to this answer' : 'Stop reading'}
      title={state === 'idle' ? 'Listen to this answer' : 'Stop reading'}
      data-sound="off"
      onClick={onPress}
    >
      {state === 'idle' && <Volume2 size={14} aria-hidden="true" />}
      {state === 'preparing' && <Loader2 size={14} className="listen-btn__spin" aria-hidden="true" />}
      {state === 'reading' && <Square size={10} fill="currentColor" aria-hidden="true" />}
      <span aria-hidden="true">{LABELS[state]}</span>
      {state === 'reading' && (
        <span className="listen-btn__bars" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      )}
    </button>
  );
}
