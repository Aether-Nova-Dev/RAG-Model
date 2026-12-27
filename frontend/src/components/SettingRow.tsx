import { useId, type ReactNode } from 'react';

interface SettingRowProps {
  title: string;
  hint?: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  /** Something small in front of the switch, for example a play button. */
  extra?: ReactNode;
  /** The switch plays its own sound. */
  ownSound?: boolean;
}

/** One line in the settings window: a name, a short explanation and a switch. */
export default function SettingRow({ title, hint, checked, onChange, disabled, extra, ownSound }: SettingRowProps) {
  const id = useId();
  return (
    <div className={disabled ? 'setting-row is-disabled' : 'setting-row'}>
      <div className="setting-row__text">
        <strong id={id}>{title}</strong>
        {hint && <span id={`${id}-hint`}>{hint}</span>}
      </div>
      {extra}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="setting-row__switch"
        disabled={disabled}
        data-sound={ownSound ? 'off' : undefined}
        onClick={onChange}
      >
        <span aria-hidden="true" />
      </button>
    </div>
  );
}
