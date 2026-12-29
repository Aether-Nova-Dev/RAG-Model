// Turns backend upload rejections into a clear reason for the user (FR-068).
import axios from 'axios';
import { getErrorMessage, statusOf } from '../services/api';
import { ALLOWED_EXTENSIONS, MAX_UPLOAD_BYTES } from '../services/config';
import { extensionOf, formatBytes } from './format';

export type RejectionKind =
  | 'malware'
  | 'disguised'
  | 'extension'
  | 'type'
  | 'size'
  | 'empty'
  | 'duplicate'
  | 'scanner'
  | 'storage'
  | 'rate'
  | 'network'
  | 'other';

export interface UploadRejection {
  kind: RejectionKind;
  title: string;
  reason: string;
  security: boolean; // rejected by a security check (FR-064/065/066)
  retryable: boolean;
  note?: string; // replaces the dialog's default note on security rejections
}

// Checks we can do before sending anything (the server re-checks everything)
export function precheck(file: File): UploadRejection | null {
  if (!ALLOWED_EXTENSIONS.includes(extensionOf(file.name))) {
    return { kind: 'type', title: 'Unsupported file type', reason: 'Only PDF, DOCX, PPTX, TXT, PNG and JPG files are allowed.', security: false, retryable: false };
  }
  if (file.size === 0) {
    return { kind: 'empty', title: 'Empty file', reason: 'The file is empty (0 bytes).', security: false, retryable: false };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return { kind: 'size', title: 'File too large', reason: `Maximum size is ${formatBytes(MAX_UPLOAD_BYTES)}.`, security: false, retryable: false };
  }
  return null;
}

// FR-091: the background malware scan found a virus after the file was stored; the document
// is 'rejected' and cannot be retried or opened.
export function rejectedByScan(reason?: string | null): UploadRejection {
  return {
    kind: 'malware',
    title: 'File rejected: security check failed',
    reason: reason || 'Virus detected. The file was quarantined and will not be indexed.',
    security: true,
    retryable: false,
    note: 'Uploads are scanned for viruses after they are sent. This file was moved to quarantine: it will not be indexed and cannot be opened.',
  };
}

const RATE_WAIT_DEFAULT_S = 60; // the per-minute upload window, when the server sends no Retry-After
const RATE_WAIT_MAX_S = 3600; // the longest window (bytes per hour)

/**
 * Seconds to wait before sending a file again after the upload rate limit (HTTP 429), from the
 * server's Retry-After header; null for every other error. The upload list waits this long and
 * continues, so a big batch queues instead of failing (AL-459).
 */
export function rateLimitWait(error: unknown): number | null {
  if (statusOf(error) !== 429 || !axios.isAxiosError(error)) return null;
  const header = error.response?.headers?.['retry-after'];
  const seconds = Number.parseInt(String(header ?? ''), 10);
  if (!Number.isFinite(seconds) || seconds <= 0) return RATE_WAIT_DEFAULT_S;
  return Math.min(seconds, RATE_WAIT_MAX_S);
}

export function describeUploadError(error: unknown): UploadRejection {
  const status = statusOf(error);
  const detail = getErrorMessage(error, '');
  const text = detail.toLowerCase();

  if (axios.isAxiosError(error) && !error.response) {
    return { kind: 'network', title: 'Upload failed', reason: 'Cannot reach the server. Check your connection and try again.', security: false, retryable: true };
  }
  if (status === 422 && text.includes('malware')) {
    return { kind: 'malware', title: 'File rejected: security check failed', reason: 'Virus detected. The file was quarantined and was not stored.', security: true, retryable: false };
  }
  if (status === 503 && (!detail || text.includes('malware') || text.includes('scan'))) {
    return { kind: 'scanner', title: 'Security scan unavailable', reason: 'The malware scanner is temporarily unavailable, so the file was not accepted. Please try again in a moment.', security: true, retryable: true };
  }
  if (status === 413) {
    // FR-087: the user's storage is full; the server says how much space is left.
    return { kind: 'storage', title: 'Not enough storage', reason: detail || 'There is not enough storage left for this file.', security: false, retryable: false };
  }
  if (status === 429) {
    // FR-087: upload rate limit; the server says when uploads are allowed again.
    return { kind: 'rate', title: 'Upload limit reached', reason: detail || 'Too many uploads. Please wait a few minutes and try again.', security: false, retryable: true };
  }
  if (status === 409) {
    // FR-081: near-duplicates (>= 50 % similar) name the existing public or own document.
    const title = text.includes('similar') ? 'Similar document already exists' : 'Already uploaded';
    return { kind: 'duplicate', title, reason: detail || 'This document already exists.', security: false, retryable: false };
  }
  if (status === 400) {
    if (text.includes('double extension') || text.includes('archive extension') || text.includes('multiple extensions')) {
      return { kind: 'extension', title: 'File rejected: security check failed', reason: 'Suspicious file name: a dangerous extension is hidden before the file type (e.g. report.exe.pdf).', security: true, retryable: false };
    }
    if (text.includes('does not match') || text.includes('signature')) {
      return { kind: 'disguised', title: 'File rejected: security check failed', reason: "MIME mismatch: the file's content does not match its extension (possible disguised file).", security: true, retryable: false };
    }
    if (text.includes('invalid file type')) {
      return { kind: 'type', title: 'Unsupported file type', reason: 'Only PDF, DOCX, PPTX, TXT, PNG and JPG files are allowed.', security: false, retryable: false };
    }
    if (text.includes('size')) {
      return { kind: 'size', title: 'File too large', reason: detail, security: false, retryable: false };
    }
    if (text.includes('empty')) {
      return { kind: 'empty', title: 'Empty file', reason: 'The file is empty (0 bytes).', security: false, retryable: false };
    }
  }
  return { kind: 'other', title: 'Upload failed', reason: detail || 'Something went wrong. Please try again.', security: false, retryable: true };
}
