import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { ToastProvider } from '../components/Toast';
import { session } from '../services/session';
import * as chatService from '../services/chatService';

const voice = vi.hoisted(() => ({ disposed: 0 }));
vi.mock('../services/liveAudio', async (original) => ({
  ...(await original<typeof import('../services/liveAudio')>()),
  SpeechPlayer: class {
    unlock() {}
    async prepareOutput() {}
    begin() {}
    end() {}
    enqueue() {}
    dispose() {
      voice.disposed += 1;
    }
  },
}));
vi.mock('../services/chatService', async (original) => ({
  ...(await original<typeof import('../services/chatService')>()),
  ask: vi.fn(),
  listConversations: vi.fn(async () => []),
  getConversation: vi.fn(),
}));

beforeEach(() => {
  voice.disposed = 0;
  session.start('tok', { id: 'u1', email: 'user@example.com', role: 'user', created_at: '2026-01-01T00:00:00Z', is_deleted: false }, 3600);
  const base = { conversation_id: 'c1', sources: [], insufficient: false, uncertain: false, uncertain_reason: null, injection_detected: false, created_at: '2026-01-01T00:00:00Z' };
  vi.mocked(chatService.getConversation).mockResolvedValue({
    id: 'c1', title: 'Leave', created_at: base.created_at, updated_at: base.created_at,
    messages: [
      { ...base, id: 'q', role: 'user', content: 'How many days?' },
      { ...base, id: 'a', role: 'assistant', content: 'Twenty days every year.' },
    ],
  } as unknown as Awaited<ReturnType<typeof chatService.getConversation>>);
});

it('reads an answer, and is silent as soon as a new question is sent', async () => {
  vi.mocked(chatService.ask).mockReturnValue(new Promise(() => {}));
  render(<ToastProvider><MemoryRouter initialEntries={['/chat?c=c1']}><AppRoutes /></MemoryRouter></ToastProvider>);
  await userEvent.click(await screen.findByRole('button', { name: 'Listen to this answer' }));
  expect(screen.getByRole('button', { name: 'Stop reading' })).toBeInTheDocument();
  expect(voice.disposed).toBe(0);

  await userEvent.type(screen.getByRole('textbox', { name: /ask anything about your documents/i }), 'And sick days?{Enter}');
  expect(voice.disposed).toBe(1);
  expect(screen.queryByRole('button', { name: 'Stop reading' })).toBeNull();
});
