import { expect, it, vi } from 'vitest';
import { loadOrReload } from './lazyPage';

it('reloads once when a file is gone, then shows the error', async () => {
  const reload = vi.fn();
  const gone = () => Promise.reject(new Error('gone'));
  void loadOrReload(gone, reload);
  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  await expect(loadOrReload(gone, reload)).rejects.toThrow('gone');
  expect(reload).toHaveBeenCalledOnce();

  // Once a file loads again, the next problem may reload again.
  await expect(loadOrReload(async () => 'page', reload)).resolves.toBe('page');
  void loadOrReload(gone, reload);
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
});
