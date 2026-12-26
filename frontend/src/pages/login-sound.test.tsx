import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ login: vi.fn(), play: vi.fn() }));
vi.mock('../services/authService', () => ({ loginWithGoogle: mocks.login, getGoogleSignInErrorMessage: () => 'Failed' }));
vi.mock('../services/firebase', () => ({ getFirebaseAuth: () => ({}) }));
vi.mock('../services/config', async (original) => ({
  ...(await original<typeof import('../services/config')>()),
  isFirebaseConfigured: () => true,
}));
vi.mock('../services/sounds', async (original) => ({
  ...(await original<typeof import('../services/sounds')>()),
  playSound: mocks.play,
}));
import LoginPage from './login';

beforeEach(() => vi.clearAllMocks());

it('welcomes only after a successful sign in', async () => {
  mocks.login.mockRejectedValueOnce(new Error('closed'));
  render(<LoginPage />, { wrapper: MemoryRouter });
  const button = screen.getByRole('button', { name: /google/i });
  await userEvent.click(button);
  await waitFor(() => expect(mocks.play).toHaveBeenCalledWith('error'));
  expect(mocks.play).not.toHaveBeenCalledWith('welcome');

  mocks.login.mockResolvedValueOnce(undefined);
  await userEvent.click(button);
  await waitFor(() => expect(mocks.play).toHaveBeenCalledWith('welcome'));
});
