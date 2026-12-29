import { lazy, type ComponentType } from 'react';

const RELOADED_KEY = 'aether.page.reloaded';

/**
 * A part of the app that is downloaded only when it is opened.
 *
 * After a new version is put online, a tab that was still open asks for a file that no longer
 * exists. The page is then reloaded once, which brings the new version. If it fails again
 * (for example offline), the error is shown as usual instead of reloading forever.
 */
export function lazyPage<P extends object>(load: () => Promise<{ default: ComponentType<P> }>, reload = () => window.location.reload()) {
  return lazy(() => loadOrReload(load, reload));
}

export async function loadOrReload<T>(load: () => Promise<T>, reload: () => void): Promise<T> {
  try {
    const loaded = await load();
    remember(null);
    return loaded;
  } catch (error) {
    if (alreadyReloaded() || !remember('yes')) throw error;
    reload();
    return new Promise<T>(() => {}); // the page is about to reload
  }
}

function alreadyReloaded(): boolean {
  try {
    return window.sessionStorage.getItem(RELOADED_KEY) !== null;
  } catch {
    return true;
  }
}

function remember(value: string | null): boolean {
  try {
    if (value === null) window.sessionStorage.removeItem(RELOADED_KEY);
    else window.sessionStorage.setItem(RELOADED_KEY, value);
    return true;
  } catch {
    return false;
  }
}
