import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import SoundToggle from './SoundToggle';
import { changeSound } from '../services/sounds';

beforeEach(() => changeSound({ on: false }));

it('turns sounds on and off, and every button on the page agrees', () => {
  render(
    <>
      <SoundToggle />
      <SoundToggle />
    </>,
  );
  fireEvent.click(screen.getAllByRole('button', { name: 'Turn sounds on' })[0]);
  expect(screen.getAllByRole('button', { name: 'Turn sounds off' })).toHaveLength(2);
  expect(localStorage.getItem('aether.sound')).toBe('on');

  fireEvent.click(screen.getAllByRole('button', { name: 'Turn sounds off' })[1]);
  expect(screen.getAllByRole('button', { name: 'Turn sounds on' })).toHaveLength(2);
  expect(localStorage.getItem('aether.sound')).toBe('off');
});
