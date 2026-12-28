function isExtensionContextValid(): boolean {
  return typeof chrome !== "undefined" && Boolean(chrome.runtime?.id);
}

function safeStorageSet(payload: Record<string, unknown>) {
  if (!isExtensionContextValid()) return;
  try {
    const pending = chrome.storage.local.set(payload);
    if (pending && typeof pending.catch === "function") {
      void pending.catch(() => {});
    }
  } catch {
    // Extension context invalidated; ignore.
  }
}

function syncFromSessionStorage() {
  try {
    const raw = sessionStorage.getItem("aether.session");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.token) return null;
    const payload = {
      ragToken: parsed.token,
      ...(parsed.refreshToken ? { ragRefreshToken: parsed.refreshToken } : {}),
      ...(parsed.user ? { ragUser: parsed.user } : {}),
    };
    safeStorageSet(payload);
    return payload;
  } catch {
    return null;
  }
}

syncFromSessionStorage();

window.addEventListener("message", (event) => {
  if (event.source !== window) return;
  if (event.data?.type === "RAG_AUTH_TOKEN" && event.data.token) {
    safeStorageSet({
      ragToken: event.data.token,
      ...(event.data.refreshToken ? { ragRefreshToken: event.data.refreshToken } : {}),
      ...(event.data.user ? { ragUser: event.data.user } : {}),
    });
  }
});

if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
  try {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg?.type === "SYNC_RAG_SESSION") {
        const synced = syncFromSessionStorage();
        sendResponse(synced || {});
      } else if (msg?.type === "CLEAR_RAG_SESSION") {
        sessionStorage.removeItem("aether.session");
        sendResponse({ ok: true });
      }
    });
  } catch {
    // Extension context invalidated; ignore.
  }
}
