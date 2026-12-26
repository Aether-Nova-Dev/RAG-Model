// Small notification stack (top-right) with enter/exit animations.
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { addNotice } from '../services/notices';
import { playSound, type SoundName } from '../services/sounds';

type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  message?: string;
  /** Makes the message clickable, for example to open the document it is about. */
  onOpen?: () => void;
  leaving?: boolean;
}

interface ToastApi {
  /** `sound` replaces the normal sound of the tone, for example 'trash' after a delete. */
  show: (tone: ToastTone, title: string, message?: string, onOpen?: () => void, sound?: SoundName) => void;
  success: (title: string, message?: string, onOpen?: () => void, sound?: SoundName) => void;
  error: (title: string, message?: string, onOpen?: () => void) => void;
  info: (title: string, message?: string, onOpen?: () => void, sound?: SoundName) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const TOAST_SOUNDS = { success: 'done', error: 'error', info: 'info' } as const;

const ICONS = { success: CircleCheck, error: CircleAlert, info: Info };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 260);
  }, []);

  const show = useCallback(
    (tone: ToastTone, title: string, message?: string, onOpen?: () => void, sound?: SoundName) => {
      const id = nextId.current++;
      playSound(sound ?? TOAST_SOUNDS[tone]);
      addNotice({ tone, title, message, onOpen }); // stays in the list behind the bell
      setToasts((list) => [...list.slice(-3), { id, tone, title, message, onOpen }]);
      setTimeout(() => dismiss(id), tone === 'error' ? 6500 : 4000);
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      show,
      success: (title, message, onOpen, sound) => show('success', title, message, onOpen, sound),
      error: (title, message, onOpen) => show('error', title, message, onOpen),
      info: (title, message, onOpen, sound) => show('info', title, message, onOpen, sound),
    }),
    [show],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((toast) => {
          const Icon = ICONS[toast.tone];
          return (
            <div key={toast.id} role="status" className={`toast toast--${toast.tone}${toast.leaving ? ' toast--leaving' : ''}`}>
              <Icon size={19} className="toast__icon" />
              {toast.onOpen ? (
                <button
                  type="button"
                  className="toast__body toast__body--link"
                  onClick={() => {
                    toast.onOpen?.();
                    dismiss(toast.id);
                  }}
                >
                  <strong>{toast.title}</strong>
                  {toast.message && <span>{toast.message}</span>}
                </button>
              ) : (
                <div className="toast__body">
                  <strong>{toast.title}</strong>
                  {toast.message && <span>{toast.message}</span>}
                </div>
              )}
              <button type="button" className="icon-button toast__close" aria-label="Dismiss" onClick={() => dismiss(toast.id)}>
                <X size={15} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
