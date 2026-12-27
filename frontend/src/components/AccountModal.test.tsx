import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AccountModal from './AccountModal';
import { ToastProvider } from './Toast';
import * as auth from '../services/authService';
import type { User } from '../types';

vi.mock('../services/authService', () => ({
  getMe: vi.fn(),
  deleteMyAccount: vi.fn(),
  deletePrivateCollection: vi.fn(),
  logoutAllDevices: vi.fn(),
}));

const user: User = {
  id: 'u1',
  email: 'member@example.com',
  full_name: 'Test Member',
  role: 'user',
  created_at: '2026-12-01T00:00:00Z',
  is_deleted: false,
};

function renderModal(onClose = vi.fn()) {
  vi.mocked(auth.getMe).mockResolvedValue(user);
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/chat']}>
        <Routes>
          <Route
            path="/chat"
            element={<AccountModal open initialTab="account" user={user} onClose={onClose} />}
          />
          <Route path="/login" element={<p>Login page</p>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
  return onClose;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('AccountModal: sign out of all devices (FR-118)', () => {
  it('asks for confirmation, ends every session and goes to the login page', async () => {
    vi.mocked(auth.logoutAllDevices).mockResolvedValue();
    const onClose = renderModal();

    await userEvent.click(screen.getByRole('button', { name: 'Sign out everywhere' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Sign out of all devices?')).toBeInTheDocument();
    expect(auth.logoutAllDevices).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign out everywhere' }));

    await waitFor(() => expect(auth.logoutAllDevices).toHaveBeenCalledOnce());
    expect(onClose).toHaveBeenCalled();
    expect(await screen.findByText('Login page')).toBeInTheDocument();
  });

  it('does nothing when the user cancels', async () => {
    const onClose = renderModal();

    await userEvent.click(screen.getByRole('button', { name: 'Sign out everywhere' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(auth.logoutAllDevices).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows an error and stays signed in when the server cannot end the sessions', async () => {
    vi.mocked(auth.logoutAllDevices).mockRejectedValue(new Error('503'));
    const onClose = renderModal();

    await userEvent.click(screen.getByRole('button', { name: 'Sign out everywhere' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign out everywhere' }));

    expect(await screen.findByText('Sign-out failed')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText('Login page')).not.toBeInTheDocument();
  });
});
