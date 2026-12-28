import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { ToastProvider } from '../components/Toast';
import { session } from '../services/session';
import * as chatService from '../services/chatService';
import * as docService from '../services/documentService';
import * as colService from '../services/collectionService';
import type { ChatAnswer, Document, User } from '../types';

vi.mock('../services/chatService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/chatService')>();
  return {
    ...actual,
    ask: vi.fn(),
    listConversations: vi.fn(),
    getConversation: vi.fn(),
    deleteConversation: vi.fn(),
  };
});

vi.mock('../services/documentService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/documentService')>();
  return {
    ...actual,
    listDocuments: vi.fn(),
    getDocument: vi.fn(),
    fetchDocumentContent: vi.fn(),
    uploadCheck: vi.fn(),
  };
});

vi.mock('../services/collectionService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/collectionService')>();
  return {
    ...actual,
    listCollections: vi.fn(),
  };
});

const user: User = {
  id: 'u1',
  email: 'user@example.com',
  full_name: 'Test User',
  role: 'user',
  created_at: '2026-01-01T00:00:00Z',
  is_deleted: false,
};

const indexedDoc: Document = {
  id: 'd1',
  filename: 'Handbook.pdf',
  mime_type: 'application/pdf',
  file_size: 1024,
  file_hash: 'a'.repeat(64),
  status: 'indexed',
  visibility: 'private',
  is_owner: true,
  user_id: 'u1',
  error_message: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: null,
};

function renderAt(path = '/chat') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </ToastProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  session.start('tok', user, 3600);
  vi.mocked(docService.listDocuments).mockResolvedValue([indexedDoc]);
  vi.mocked(docService.uploadCheck).mockResolvedValue({
    max_files_per_batch: 10,
    max_file_size: 25 * 1024 * 1024,
    storage_limit: 1024 * 1024 * 1024,
    storage_used: 1024,
    storage_left: 1024 * 1024 * 1024 - 1024,
    uploads_left: 20,
    upload_bytes_left: 2 * 1024 * 1024 * 1024,
    files: [],
  });
  vi.mocked(colService.listCollections).mockResolvedValue([]);
  vi.mocked(chatService.listConversations).mockResolvedValue([]);
});

describe('redesigned chat workspace', () => {
  it('renders sidebar with storage quota and hides unsupported Team section', async () => {
    renderAt('/chat');
    expect(await screen.findByText('Storage')).toBeInTheDocument();
    expect(screen.getByText('<1%')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: /storage used/i })).toBeInTheDocument();
    expect(screen.getByText(/20 uploads left/)).toBeInTheDocument();
    expect(screen.queryByText(/invite/i)).not.toBeInTheDocument();
  });

  it('shows starter prompts from real indexed documents and streams an answer with citations', async () => {
    const answer: ChatAnswer = {
      conversation_id: 'c1',
      message_id: 'm1',
      answer: 'Leave is 20 days per year [1].',
      sources: [
        {
          marker: 1,
          document_id: 'd1',
          document_name: 'Handbook.pdf',
          page: 2,
          section: null,
          source_type: 'text',
          text: 'Full-time staff receive 20 days of paid leave.',
          score: 0.91,
          highlight: '20 days of paid leave',
        },
      ],
      insufficient: false,
      uncertain: false,
      injection_detected: false,
      uncertain_reason: null,
      comparison: null,
    };

    vi.mocked(chatService.ask).mockImplementation(async (_req, opts) => {
      opts?.onToken?.('Leave is 20 days ');
      return answer;
    });

    renderAt('/chat');
    const promptBtn = await screen.findByRole('button', { name: /Summarize Handbook\.pdf/i });
    await userEvent.click(promptBtn);

    expect(await screen.findByText(/Leave is 20 days per year/)).toBeInTheDocument();

    // Open unified SourcePreviewPanel via inline citation chip
    await userEvent.click(screen.getByRole('button', { name: /view citation 1/i }));
    expect(await screen.findByText(/Full-time staff receive/)).toBeInTheDocument();
  });

  it('respects Private Docs and Public Knowledge scope toggles', async () => {
    vi.mocked(chatService.ask).mockResolvedValue({
      conversation_id: 'c2',
      message_id: 'm2',
      answer: 'Answer from private docs.',
      sources: [],
      insufficient: false,
      uncertain: false,
      injection_detected: false,
      uncertain_reason: null,
      comparison: null,
    });

    renderAt('/chat');
    await userEvent.click(await screen.findByRole('button', { name: /Public Knowledge/i }));
    const input = screen.getByLabelText(/Ask anything about your documents/i);
    await userEvent.type(input, 'What is our policy?{enter}');

    await waitFor(() => {
      expect(chatService.ask).toHaveBeenCalledWith(
        expect.objectContaining({
          question: 'What is our policy?',
          include_private: true,
          include_public: false,
        }),
        expect.any(Object),
      );
    });
  });

  it('shows errors when ask fails', async () => {
    vi.mocked(chatService.ask).mockRejectedValue(new chatService.ChatError('Backend unavailable'));
    renderAt('/chat');
    const input = await screen.findByLabelText(/Ask anything about your documents/i);
    await userEvent.type(input, 'Hello?{enter}');
    expect(await screen.findByText('Backend unavailable')).toBeInTheDocument();
  });

  it('loads a saved conversation from Chat History', async () => {
    vi.mocked(chatService.listConversations).mockResolvedValue([
      {
        id: 'conv-1',
        title: 'Saved Thread',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        message_count: 2,
      },
    ]);
    vi.mocked(chatService.getConversation).mockResolvedValue({
      id: 'conv-1',
      title: 'Saved Thread',
      message_count: 2,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      messages: [
        {
          id: 'u-msg',
          conversation_id: 'conv-1',
          role: 'user',
          content: 'Saved question',
          sources: [],
          insufficient: false,
          uncertain: false,
          injection_detected: false,
          uncertain_reason: null,
          comparison: null,
          created_at: '2026-01-01T00:00:00Z',
        },
        {
          id: 'a-msg',
          conversation_id: 'conv-1',
          role: 'assistant',
          content: 'Saved answer',
          sources: [],
          insufficient: false,
          uncertain: false,
          injection_detected: false,
          uncertain_reason: null,
          comparison: null,
          created_at: '2026-01-01T00:00:01Z',
        },
      ],
    });

    renderAt('/chat');
    await userEvent.click(await screen.findByRole('button', { name: 'Saved Thread' }));
    expect(await screen.findByText('Saved question')).toBeInTheDocument();
    expect(screen.getByText('Saved answer')).toBeInTheDocument();

    // The open chat has its own menu beside its name at the top.
    const topBar = within(document.querySelector<HTMLElement>('.ws-topbar')!);
    await userEvent.click(topBar.getByRole('button', { name: 'Options for Saved Thread' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /delete/i }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Saved Thread');
  });

  it('shows Open document (p. 2) for owned PDF citations and keeps non-owner public citations passage-only', async () => {
    const publicDoc: Document = {
      ...indexedDoc,
      id: 'd-public',
      filename: 'SharedPolicy.pdf',
      visibility: 'public',
      is_owner: false,
      user_id: null,
    };
    vi.mocked(docService.listDocuments).mockResolvedValue([indexedDoc, publicDoc]);
    vi.mocked(chatService.ask).mockResolvedValue({
      conversation_id: 'c-cite',
      message_id: 'm-cite',
      answer: 'Owned detail [1] and public detail [2].',
      sources: [
        {
          marker: 1,
          document_id: 'd1',
          document_name: 'Handbook.pdf',
          page: 2,
          section: 'Leave',
          source_type: 'text',
          text: 'Owned passage text.',
          score: 0.92,
          highlight: 'Owned passage text.',
        },
        {
          marker: 2,
          document_id: 'd-public',
          document_name: 'SharedPolicy.pdf',
          page: 5,
          section: 'Rules',
          source_type: 'text',
          text: 'Public passage text.',
          score: 0.88,
          highlight: 'Public passage text.',
        },
      ],
      insufficient: false,
      uncertain: false,
      uncertain_reason: null,
      injection_detected: false,
      comparison: null,
    });

    renderAt('/chat');
    await userEvent.type(screen.getByPlaceholderText(/ask anything/i), 'Check policies{enter}');
    expect(await screen.findByText(/Owned detail/)).toBeInTheDocument();

    // Non-owner public citation [2]: opens unified SourcePreviewPanel (passage-only, no full viewer button)
    await userEvent.click(screen.getByRole('button', { name: /view citation 2/i }));
    expect(await screen.findByTestId('source-preview')).toBeInTheDocument();
    expect(await screen.findByText(/Public passage text\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /open in full viewer/i })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /close source/i }));

    // Owner PDF citation [1]: opens SourcePreviewPanel with citation 1 active
    await userEvent.click(screen.getByRole('button', { name: /view citation 1/i }));
    expect(await screen.findByTestId('source-preview')).toBeInTheDocument();
    expect(await screen.findByText(/Owned passage text\./)).toBeInTheDocument();
  });

  it('closes the source panel when another chat or a new chat is opened', async () => {
    const chats = [
      { id: 'conv-a', title: 'Leave chat' },
      { id: 'conv-b', title: 'Travel chat' },
    ].map((c) => ({ ...c, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', message_count: 2 }));
    const flags = {
      insufficient: false,
      uncertain: false,
      injection_detected: false,
      uncertain_reason: null,
      comparison: null,
      created_at: '2026-01-01T00:00:00Z',
    };
    vi.mocked(chatService.listConversations).mockResolvedValue(chats);
    vi.mocked(docService.getDocument).mockResolvedValue({ ...indexedDoc, is_owner: false });
    vi.mocked(chatService.getConversation).mockImplementation(async (id) => ({
      ...chats.find((c) => c.id === id)!,
      messages: [
        { ...flags, id: `${id}-q`, conversation_id: id, role: 'user', content: 'Question?', sources: [] },
        {
          ...flags,
          id: `${id}-a`,
          conversation_id: id,
          role: 'assistant',
          content: `Answer in ${id} [1].`,
          sources: [
            {
              marker: 1,
              document_id: 'd1',
              document_name: 'Handbook.pdf',
              page: 2,
              section: null,
              source_type: 'text',
              text: 'Full-time staff receive 20 days of paid leave.',
              score: 0.91,
              highlight: null,
            },
          ],
        },
      ],
    }));

    renderAt('/chat?c=conv-a');
    expect(await screen.findByText(/Answer in conv-a/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sources (1)' }));
    expect(await screen.findByTestId('source-preview')).toBeInTheDocument();

    // Open another chat from the sidebar.
    await userEvent.click(screen.getByText('Travel chat'));
    expect(await screen.findByText(/Answer in conv-b/)).toBeInTheDocument();
    expect(screen.queryByTestId('source-preview')).not.toBeInTheDocument();

    // Start a new chat with the keyboard shortcut.
    await userEvent.click(screen.getByRole('button', { name: 'Sources (1)' }));
    expect(await screen.findByTestId('source-preview')).toBeInTheDocument();
    await userEvent.keyboard('{Control>}{Shift>}o{/Shift}{/Control}');
    await waitFor(() => expect(screen.queryByTestId('source-preview')).not.toBeInTheDocument());
  });

  it('shows live SSE status labels while waiting for the first token', async () => {
    let emitStatus: ((stage: string) => void) | undefined;
    let resolveAsk: ((answer: ChatAnswer) => void) | undefined;

    vi.mocked(chatService.ask).mockImplementation(
      (_req, opts) =>
        new Promise<ChatAnswer>((resolve) => {
          emitStatus = opts?.onStatus;
          resolveAsk = resolve;
        }),
    );

    renderAt('/chat');
    const input = await screen.findByLabelText(/Ask anything about your documents/i);
    await userEvent.type(input, 'Status check{enter}');

    await waitFor(() => expect(emitStatus).toBeDefined());

    emitStatus?.('routing');
    expect(await screen.findByText('Understanding your question…')).toBeInTheDocument();

    emitStatus?.('searching');
    expect(await screen.findByText('Searching your documents…')).toBeInTheDocument();

    emitStatus?.('generating');
    expect(await screen.findByText('Writing answer…')).toBeInTheDocument();

    resolveAsk?.({
      conversation_id: 'c-status',
      message_id: 'm-status',
      answer: 'Done streaming.',
      sources: [],
      insufficient: false,
      uncertain: false,
      uncertain_reason: null,
      injection_detected: false,
      comparison: null,
      answer_source: 'documents',
      intent: 'document_query',
      timings_ms: { total: 1200 },
    });

    expect(await screen.findByText('Done streaming.')).toBeInTheDocument();
    expect(screen.getByText('From your documents')).toBeInTheDocument();
  });

  it('renders the general answer badge when answer_source is general', async () => {
    vi.mocked(chatService.ask).mockResolvedValue({
      conversation_id: 'c-gen',
      message_id: 'm-gen',
      answer: 'Paris is the capital of France.',
      sources: [],
      insufficient: false,
      uncertain: false,
      uncertain_reason: null,
      injection_detected: false,
      comparison: null,
      answer_source: 'general',
      intent: 'general_knowledge',
    });

    renderAt('/chat');
    const input = await screen.findByLabelText(/Ask anything about your documents/i);
    await userEvent.type(input, 'What is the capital of France?{enter}');

    expect(await screen.findByText('Paris is the capital of France.')).toBeInTheDocument();
    expect(screen.getByText('General answer · not from your documents')).toBeInTheDocument();
  });

  it('scopes chat requests by Collection and File, filters files by collection and visibility, and auto-clears ineligible files', async () => {
    const fiuPrivate: Document = {
      ...indexedDoc,
      id: 'd-fiu-priv',
      filename: 'FIU_Private.pdf',
      visibility: 'private',
      collection_id: 'col-fiu',
    };
    const fiuPublic: Document = {
      ...indexedDoc,
      id: 'd-fiu-pub',
      filename: 'FIU_Public.pdf',
      visibility: 'public',
      collection_id: 'col-fiu',
    };
    const mmiPrivate: Document = {
      ...indexedDoc,
      id: 'd-mmi-priv',
      filename: 'MMI_Notes.pdf',
      visibility: 'private',
      collection_id: 'col-mmi',
    };
    const pendingDoc: Document = {
      ...indexedDoc,
      id: 'd-pending',
      filename: 'Processing.pdf',
      status: 'processing',
      visibility: 'private',
      collection_id: 'col-fiu',
    };

    vi.mocked(docService.listDocuments).mockResolvedValue([fiuPrivate, fiuPublic, mmiPrivate, pendingDoc]);
    vi.mocked(colService.listCollections).mockResolvedValue([
      { id: 'col-fiu', name: 'FIU', document_count: 2 },
      { id: 'col-mmi', name: 'MMI', document_count: 1 },
    ]);
    vi.mocked(chatService.ask).mockResolvedValue({
      conversation_id: 'c-scope',
      message_id: 'm-scope',
      answer: 'Scoped answer.',
      sources: [],
      insufficient: false,
      uncertain: false,
      uncertain_reason: null,
      injection_detected: false,
      comparison: null,
    });

    renderAt('/chat');

    const collectionSelect = (await screen.findByLabelText('Collection scope')) as HTMLSelectElement;
    const fileSelect = screen.getByLabelText('File scope') as HTMLSelectElement;

    // Wait for collections and indexed docs to populate
    await waitFor(() => {
      expect(within(collectionSelect).getByRole('option', { name: 'FIU' })).toBeInTheDocument();
      expect(within(fileSelect).getByRole('option', { name: 'MMI_Notes.pdf' })).toBeInTheDocument();
    });
    // Non-indexed docs are excluded
    expect(within(fileSelect).queryByRole('option', { name: 'Processing.pdf' })).not.toBeInTheDocument();

    // Select a file first, then switch collection -> file resets to "" and filters to FIU docs only
    await userEvent.selectOptions(fileSelect, 'd-mmi-priv');
    expect(fileSelect.value).toBe('d-mmi-priv');

    await userEvent.selectOptions(collectionSelect, 'col-fiu');
    expect(fileSelect.value).toBe('');
    expect(within(fileSelect).getByRole('option', { name: 'All files in collection' })).toBeInTheDocument();
    expect(within(fileSelect).getByRole('option', { name: 'FIU_Private.pdf' })).toBeInTheDocument();
    expect(within(fileSelect).getByRole('option', { name: 'FIU_Public.pdf' })).toBeInTheDocument();
    expect(within(fileSelect).queryByRole('option', { name: 'MMI_Notes.pdf' })).not.toBeInTheDocument();

    // Select FIU_Private.pdf and ask -> passes both collection_ids and document_ids
    await userEvent.selectOptions(fileSelect, 'd-fiu-priv');
    const input = screen.getByLabelText(/Ask anything about your documents/i);
    await userEvent.type(input, 'Check syllabus{enter}');

    await waitFor(() => {
      expect(chatService.ask).toHaveBeenCalledWith(
        expect.objectContaining({
          question: 'Check syllabus',
          include_private: true,
          include_public: true,
          collection_ids: ['col-fiu'],
          document_ids: ['d-fiu-priv'],
        }),
        expect.any(Object),
      );
    });

    // Turn off Private Docs -> FIU_Private.pdf becomes ineligible and auto-clears
    await userEvent.click(screen.getByRole('button', { name: /Private Docs/i }));
    await waitFor(() => {
      expect(fileSelect.value).toBe('');
    });
    expect(within(fileSelect).queryByRole('option', { name: 'FIU_Private.pdf' })).not.toBeInTheDocument();
    expect(within(fileSelect).getByRole('option', { name: 'FIU_Public.pdf' })).toBeInTheDocument();

    // Ask again -> passes collection_ids only, no document_ids
    await userEvent.type(input, 'Public FIU question{enter}');
    await waitFor(() => {
      const lastCallArg = vi.mocked(chatService.ask).mock.calls[1][0];
      expect(lastCallArg).toMatchObject({
        question: 'Public FIU question',
        include_private: false,
        include_public: true,
        collection_ids: ['col-fiu'],
      });
      expect(lastCallArg.document_ids).toBeUndefined();
    });
  });

  it('still allows @filename mention when both Private and Public are toggled off', async () => {
    vi.mocked(chatService.ask).mockResolvedValue({
      conversation_id: 'c-mention',
      message_id: 'm-mention',
      answer: 'Mentioned answer.',
      sources: [],
      insufficient: false,
      uncertain: false,
      uncertain_reason: null,
      injection_detected: false,
      comparison: null,
    });

    renderAt('/chat');
    await screen.findByRole('button', { name: /Summarize Handbook\.pdf/i });

    await userEvent.click(screen.getByRole('button', { name: /Private Docs/i }));
    await userEvent.click(screen.getByRole('button', { name: /Public Knowledge/i }));

    const input = screen.getByLabelText(/Ask anything about your documents/i);
    await userEvent.type(input, 'What is in @Handbook.pdf?{enter}');

    await waitFor(() => {
      expect(chatService.ask).toHaveBeenCalledWith(
        expect.objectContaining({
          question: 'What is in @Handbook.pdf?',
          include_private: false,
          include_public: false,
        }),
        expect.any(Object),
      );
    });
  });
});
