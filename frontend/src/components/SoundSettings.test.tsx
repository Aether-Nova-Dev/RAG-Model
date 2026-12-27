import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import SoundSettings from './SoundSettings';
import { changeSound, getSoundSetting } from '../services/sounds';

beforeEach(() => changeSound({ on: true, off: [] }));

it('switches one kind of sound off and on', () => {
  render(<SoundSettings isAdmin={false} />);
  const hover = screen.getByRole('switch', { name: 'Hover' });
  fireEvent.click(hover);
  expect(hover).not.toBeChecked();
  expect(getSoundSetting().off).toEqual(['hover']);
  fireEvent.click(hover);
  expect(getSoundSetting().off).toEqual([]);
});

it('shows the admin row only to admins', () => {
  const { rerender } = render(<SoundSettings isAdmin={false} />);
  expect(screen.queryByRole('switch', { name: 'Admin actions' })).toBeNull();
  rerender(<SoundSettings isAdmin />);
  expect(screen.getByRole('switch', { name: 'Admin actions' })).toBeChecked();
});

it('locks the rows while all sounds are off', () => {
  changeSound({ on: false });
  render(<SoundSettings isAdmin />);
  expect(screen.getByRole('switch', { name: 'Hover' })).toBeDisabled();
  expect(screen.getByRole('switch', { name: 'All sounds' })).toBeEnabled();
});
