import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AxiosError, type AxiosResponse } from 'axios';
import SourcePreviewPanel from './SourcePreviewPanel';
import * as docService from '../services/documentService';
import type { ChatSource, Document } from '../types';

vi.mock('../services/documentService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/documentService')>();
  return { ...actual, getDocument: vi.fn(), fetchDocumentContent: vi.fn() };
});

const baseDoc: Document = {
  id: 'd1',
  filename: 'notes.txt',
  mime_type: 'text/plain',
  file_size: 100,
  file_hash: 'h',
  status: 'indexed',
  visibility: 'private',
  is_owner: true,
  user_id: 'u1',
  error_message: null,
  created_at: '2026-12-20T10:00:00Z',
  updated_at: null,
};

const sources: ChatSource[] = [
  {
    marker: 1,
    document_id: 'd1',
    document_name: 'notes.txt',
    page: null,
    section: null,
    source_type: 'text',
    text: 'The bank name is HALKBANK, Girne branch.',
    highlight: 'HALKBANK, Girne branch',
    score: 0.9,
  },
  {
    marker: 2,
    document_id: 'd2',
    document_name: 'SharedPolicy.txt',
    page: null,
    section: null,
    source_type: 'text',
    text: 'Public passage text.',
    highlight: null,
    score: 0.8,
  },
  {
    marker: 3,
    document_id: 'd3',
    document_name: 'Other.txt',
    page: null,
    section: null,
    source_type: 'text',
    text: 'Private passage text.',
    highlight: null,
    score: 0.7,
  },
];

function toBuffer(text: string): ArrayBuffer {
  const bytes = new TextEncoder().encode(text);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

describe('SourcePreviewPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(docService.getDocument).mockImplementation(async (id: string) =>
      id === 'd1'
        ? baseDoc
        : id === 'd3'
          ? { ...baseDoc, id: 'd3', filename: 'Other.txt', is_owner: false, user_id: null }
          : { ...baseDoc, id: 'd2', filename: 'SharedPolicy.txt', visibility: 'public', is_owner: false, user_id: null },
    );
    vi.mocked(docService.fetchDocumentContent).mockResolvedValue({
      data: toBuffer('Intro line.\nThe bank name is HALKBANK, Girne branch.\nOther text.'),
      mimeType: 'text/plain',
    });
  });

  it('opens the owned file and highlights the cited part', async () => {
    render(<SourcePreviewPanel open sources={sources} activeMarker={1} onSelect={vi.fn()} onClose={vi.fn()} />);
    const panel = await screen.findByTestId('source-preview');
    await waitFor(() => expect(panel.querySelector('.source-mark--key')).not.toBeNull());
    expect(panel.querySelector('.source-mark--key')?.textContent).toBe('HALKBANK, Girne branch');
    expect(await screen.findByRole('status')).toHaveTextContent(/highlighted/i);
  });

  it('opens someone else’s public file view only: no download, no full viewer', async () => {
    render(
      <SourcePreviewPanel
        open
        sources={sources}
        activeMarker={2}
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onOpenFullViewer={vi.fn()}
      />,
    );
    expect(await screen.findByText('View only')).toBeInTheDocument();
    expect(docService.fetchDocumentContent).toHaveBeenCalledWith('d2', expect.anything());
    expect(screen.queryByRole('button', { name: /^Download/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open in full viewer' })).toBeNull();
  });

  it('shows download and full viewer for the owner', async () => {
    render(
      <SourcePreviewPanel
        open
        sources={sources}
        activeMarker={1}
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onOpenFullViewer={vi.fn()}
      />,
    );
    expect(await screen.findByRole('button', { name: 'Download notes.txt' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open in full viewer' })).toBeInTheDocument();
    expect(screen.queryByText('View only')).toBeNull();
  });

  it('explains when a shared public file has no preview copy yet', async () => {
    vi.mocked(docService.fetchDocumentContent).mockRejectedValue(
      new AxiosError('Not found', '404', undefined, undefined, { status: 404 } as AxiosResponse),
    );
    render(<SourcePreviewPanel open sources={sources} activeMarker={2} onSelect={vi.fn()} onClose={vi.fn()} />);
    expect(await screen.findByText(/preview of this shared file is not available/i)).toBeInTheDocument();
    expect(screen.getByText('Public passage text.')).toBeInTheDocument();
  });

  it('shows only the passage for someone else’s private file', async () => {
    render(<SourcePreviewPanel open sources={sources} activeMarker={3} onSelect={vi.fn()} onClose={vi.fn()} />);
    expect(await screen.findByText(/private to its owner/i)).toBeInTheDocument();
    expect(screen.getByText('Private passage text.')).toBeInTheDocument();
    expect(docService.fetchDocumentContent).not.toHaveBeenCalled();
  });

  it('switches source with the tabs and closes with the button', async () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(<SourcePreviewPanel open sources={sources} activeMarker={1} onSelect={onSelect} onClose={onClose} />);
    fireEvent.click(await screen.findByRole('button', { name: /SharedPolicy\.txt/ }));
    expect(onSelect).toHaveBeenCalledWith(2);
    fireEvent.click(screen.getByRole('button', { name: 'Close source' }));
    expect(onClose).toHaveBeenCalled();
  });
});
