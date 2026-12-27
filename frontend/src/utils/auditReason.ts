import { formatBytes } from './format';

const REASON_LABELS: Record<string, string> = {
  firebase_google_login: 'Google sign-in',
  firebase_google_signup: 'Google sign-up',
  firebase_token_invalid: 'Invalid authentication token',
  user_logout: 'User signed out',
  token_revoked: 'Session token revoked',
};

function limitLabel(value: string): string {
  if (value === 'default') return 'the default';
  return Number(value) > 0 ? formatBytes(Number(value)) : 'unlimited';
}

/** The reason of an audit event in plain words. The full text stays in the cell's tooltip. */
export function formatAuditReason(reason: string): string {
  const trimmed = reason.trim();
  if (!trimmed) return '—';
  if (trimmed in REASON_LABELS) return REASON_LABELS[trimmed];

  const limit = /^Storage limit changed by admin\b.*\bfrom=(\d+|default) to=(\d+|default)$/.exec(trimmed);
  if (limit) return `Storage limit changed from ${limitLabel(limit[1])} to ${limitLabel(limit[2])}`;

  // The admin's id is long and is not needed to understand the event.
  const words = trimmed.replace(/\s*\bactor_user_id=\S+/g, '').trim() || trimmed;

  // Humanize raw snake_case identifiers while preserving normal sentences untouched.
  if (/^[a-z0-9]+(?:_[a-z0-9]+)+$/.test(words)) {
    const spaced = words.replace(/_/g, ' ');
    return spaced.charAt(0).toUpperCase() + spaced.slice(1);
  }
  return words;
}
