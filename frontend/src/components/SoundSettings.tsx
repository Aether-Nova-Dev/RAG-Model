import { Play } from 'lucide-react';
import SettingRow from './SettingRow';
import { useSoundSetting } from '../hooks/useSoundSetting';
import { playSound, previewGroup, type SoundGroup } from '../services/sounds';

const ROWS: { group: SoundGroup; title: string; hint: string; admin?: boolean }[] = [
  { group: 'hover', title: 'Hover', hint: 'Mouse over buttons and links' },
  { group: 'buttons', title: 'Buttons and menus', hint: 'Clicks, switches, menus and page changes' },
  { group: 'chat', title: 'Messages', hint: 'Question sent and answer ready' },
  { group: 'files', title: 'Files and bell', hint: 'Added, ready, deleted and other news' },
  { group: 'errors', title: 'Errors', hint: 'When something goes wrong' },
  { group: 'voice', title: 'Live voice', hint: 'Listening, heard you, thinking and end' },
  { group: 'snow', title: 'Snowballs', hint: 'Big throws and falls from the chat box' },
  { group: 'login', title: 'Sign in', hint: 'Welcome sound after signing in' },
  { group: 'admin', title: 'Admin actions', hint: 'Limits, quarantine, wipes and vectors', admin: true },
];

/** The Sounds tab of the settings window. Admins get one more row for their own pages. */
export default function SoundSettings({ isAdmin }: { isAdmin: boolean }) {
  const { on, volume, off, vibrate, change } = useSoundSetting();
  const percent = Math.round(volume * 100);
  const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' && navigator.maxTouchPoints > 0;

  return (
    <div className="sound-settings">
      <SettingRow
        title="All sounds"
        hint="The same as the speaker button at the top"
        checked={on}
        ownSound
        onChange={() => {
          change({ on: !on });
          if (!on) playSound('done');
        }}
      />
      <label className={on ? 'sound-settings__volume' : 'sound-settings__volume is-disabled'}>
        <span>Volume</span>
        <input
          type="range"
          min={10}
          max={100}
          step={10}
          value={percent}
          disabled={!on}
          aria-label="Sound volume"
          onChange={(e) => {
            change({ volume: Number(e.target.value) / 100 });
            previewGroup('buttons');
          }}
        />
        <span>{percent}%</span>
      </label>

      <div className="sound-settings__list">
        {ROWS.filter((row) => isAdmin || !row.admin).map(({ group, title, hint }) => {
          const active = !off.includes(group);
          return (
            <SettingRow
              key={group}
              title={title}
              hint={hint}
              checked={active}
              disabled={!on}
              ownSound
              onChange={() => {
                change({ off: active ? [...off, group] : off.filter((g) => g !== group) });
                if (!active) previewGroup(group);
              }}
              extra={
                <button
                  type="button"
                  className="sound-settings__play"
                  aria-label={`Play the ${title} sound`}
                  title="Play"
                  disabled={!on}
                  data-sound="off"
                  onClick={() => previewGroup(group)}
                >
                  <Play size={12} aria-hidden="true" />
                </button>
              }
            />
          );
        })}
        {canVibrate && (
          <SettingRow
            title="Vibration"
            hint="Short buzz in live voice"
            checked={vibrate}
            onChange={() => change({ vibrate: !vibrate })}
          />
        )}
      </div>
    </div>
  );
}
