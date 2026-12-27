import { afterEach, describe, expect, it, vi } from 'vitest';
import api from './api';
import { logoutAllDevices } from './authService';
import { session } from './session';
import type { User } from '../types';

vi.mock('./firebase', () => ({ getFirebaseAuth: () => null, googleAuthProvider: {} }));

const user: User = { id: 'u1', email: 'a@b.com', role: 'user', created_at: '', is_deleted: false };

afterEach(() => {
  vi.restoreAllMocks();
  session.clear();
});

describe('logoutAllDevices (FR-118)', () => {
  it('asks the server to end every session, then clears the local one', async () => {
    session.start('tok', user, 60, 'refresh');
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { message: 'Signed out of all devices.' } });

    await logoutAllDevices();

    expect(post).toHaveBeenCalledWith('/auth/logout-all');
    expect(session.isAuthenticated()).toBe(false);
  });

  it('reports a failure and keeps this session, because the other devices are still signed in', async () => {
    session.start('tok', user, 60, 'refresh');
    vi.spyOn(api, 'post').mockRejectedValue(new Error('503'));

    await expect(logoutAllDevices()).rejects.toThrow('503');
    expect(session.isAuthenticated()).toBe(true);
  });
});

describe('api client and /auth/logout-all', () => {
  it('treats a 401 on /auth/logout-all like any signed-in call: the session ends', async () => {
    session.start('stale', user, 60);
    const onExpired = vi.fn();
    window.addEventListener('auth:expired', onExpired);
    await expect(
      api.post('/auth/logout-all', undefined, {
        adapter: async (config) => {
          throw Object.assign(new Error('401'), { isAxiosError: true, config, response: { status: 401, data: {} } });
        },
      }),
    ).rejects.toBeTruthy();
    window.removeEventListener('auth:expired', onExpired);
    expect(session.isAuthenticated()).toBe(false);
    expect(onExpired).toHaveBeenCalledOnce();
  });

  it('still leaves a 401 on /auth/logout to the caller', async () => {
    session.start('stale', user, 60);
    const onExpired = vi.fn();
    window.addEventListener('auth:expired', onExpired);
    await expect(
      api.post('/auth/logout', {}, {
        adapter: async (config) => {
          throw Object.assign(new Error('401'), { isAxiosError: true, config, response: { status: 401, data: {} } });
        },
      }),
    ).rejects.toBeTruthy();
    window.removeEventListener('auth:expired', onExpired);
    expect(onExpired).not.toHaveBeenCalled();
  });
});
