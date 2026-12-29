import { Volume2, VolumeX } from 'lucide-react';
import { useSoundSetting } from '../hooks/useSoundSetting';
import { playSound } from '../services/sounds';

/** Turns the interface sounds on and off. Sits next to the theme switch on every page. */
export default function SoundToggle() {
  const { on, change } = useSoundSetting();
  const label = on ? 'Turn sounds off' : 'Turn sounds on';

  return (
    <button
      type="button"
      className={on ? 'ws-icon-btn ws-sound-toggle is-on' : 'ws-icon-btn ws-sound-toggle'}
      aria-pressed={on}
      aria-label={label}
      title={label}
      data-sound="off"
      onClick={() => {
        change({ on: !on });
        if (!on) playSound('done'); // so the person hears that it works
      }}
    >
      {on ? <Volume2 size={16} aria-hidden="true" /> : <VolumeX size={16} aria-hidden="true" />}
    </button>
  );
}
