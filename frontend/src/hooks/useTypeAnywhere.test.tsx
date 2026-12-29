import { useRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { useTypeAnywhere } from './useTypeAnywhere';

function Page({ popup = false, chat = 'a' }: { popup?: boolean; chat?: string }) {
  const box = useRef<HTMLTextAreaElement>(null);
  useTypeAnywhere(box, true, chat);
  return (
    <>
      <button type="button">A button</button>
      <input aria-label="Search" />
      <textarea ref={box} aria-label="Chat" />
      {popup && <div role="dialog">Settings</div>}
    </>
  );
}
const chat = () => screen.getByLabelText('Chat');

afterEach(() => vi.unstubAllGlobals());

it('writes in the chat box when you type anywhere, from the first letter', async () => {
  render(<Page />);
  await userEvent.click(screen.getByRole('button'));
  await userEvent.keyboard('Hello');
  expect(chat()).toHaveValue('Hello');
});

it('leaves other fields, popups and the search key alone', async () => {
  const { rerender } = render(<Page />);
  await userEvent.type(screen.getByLabelText('Search'), 'abc');
  expect(screen.getByLabelText('Search')).toHaveValue('abc');
  await userEvent.click(screen.getByRole('button'));
  await userEvent.keyboard('/');
  rerender(<Page popup />);
  await userEvent.keyboard('x');
  expect(chat()).toHaveValue('');
});

it('is ready when a chat opens, but not on phones', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const { rerender } = render(<Page />);
  expect(chat()).not.toHaveFocus();
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  rerender(<Page chat="b" />);
  expect(chat()).toHaveFocus();
});
