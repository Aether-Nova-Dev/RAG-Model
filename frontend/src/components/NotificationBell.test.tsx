import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import NotificationBell from './NotificationBell';
import { ToastProvider, useToast } from './Toast';
import { addNotice, clearNotices, getNotices } from '../services/notices';

beforeEach(() => clearNotices());

const bell = (props = {}) =>
  render(<NotificationBell busyDocsCount={0} failedDocsCount={0} onOpened={() => {}} {...props} />, { wrapper: MemoryRouter });

it('counts what is new, lists it, and is quiet again after it was opened', () => {
  bell();
  act(() => {
    addNotice({ tone: 'success', title: 'File ready', message: 'Handbook.pdf' });
    addNotice({ tone: 'error', title: 'Delete failed' });
  });
  const button = screen.getByRole('button', { name: 'Notifications, 2 new' });
  expect(button.querySelector('.is-ringing')).not.toBeNull();

  fireEvent.click(button);
  expect(screen.getAllByRole('listitem').map((li) => li.querySelector('strong')?.textContent)).toEqual(['Delete failed', 'File ready']);
  expect(document.querySelectorAll('.bell-item.is-new')).toHaveLength(2);
  expect(document.querySelector('.is-ringing')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
  expect(screen.getByText('Nothing new')).toBeInTheDocument();
});

it('opens the document of a notice', () => {
  const onOpen = vi.fn();
  const onOpened = vi.fn();
  bell({ onOpened });
  act(() => addNotice({ tone: 'success', title: 'File ready', onOpen }));
  fireEvent.click(screen.getByRole('button', { name: 'Notifications, 1 new' }));
  fireEvent.click(screen.getByRole('button', { name: /File ready/ }));
  expect(onOpen).toHaveBeenCalledOnce();
  expect(onOpened).toHaveBeenCalledOnce();
});

it('gets every pop-up message of the app', () => {
  function Page() {
    const toast = useToast();
    return <button onClick={() => toast.success('Renamed', 'Notes.txt')}>go</button>;
  }
  render(<ToastProvider><Page /></ToastProvider>);
  fireEvent.click(screen.getByText('go'));
  expect(getNotices()).toMatchObject([{ tone: 'success', title: 'Renamed', message: 'Notes.txt', read: false }]);
});
