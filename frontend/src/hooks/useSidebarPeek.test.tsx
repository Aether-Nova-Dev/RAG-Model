import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useSidebarPeek } from './useSidebarPeek';

function Page() {
  const open = useSidebarPeek(true);
  return (
    <>
      <button data-sidebar-toggle>menu</button>
      <aside className="ws-sidebar">{open ? 'open' : 'closed'}</aside>
      <p>page</p>
    </>
  );
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

it('opens only when the mouse stays on the button', () => {
  render(<Page />);
  fireEvent.pointerOver(screen.getByText('menu'));
  wait(60);
  fireEvent.pointerOver(screen.getByText('page'));
  wait(1000);
  expect(screen.getByRole('complementary')).toHaveTextContent('closed');

  fireEvent.pointerOver(screen.getByText('menu'));
  wait(200);
  expect(screen.getByRole('complementary')).toHaveTextContent('open');
});

it('stays open when the mouse slips off for a moment, then closes', () => {
  render(<Page />);
  fireEvent.pointerOver(screen.getByText('menu'));
  wait(200);
  fireEvent.pointerOver(screen.getByText('page'));
  wait(200);
  fireEvent.pointerOver(screen.getByText('open'));
  wait(1000);
  expect(screen.getByRole('complementary')).toHaveTextContent('open');

  fireEvent.pointerOver(screen.getByText('page'));
  wait(400);
  expect(screen.getByRole('complementary')).toHaveTextContent('closed');
});
