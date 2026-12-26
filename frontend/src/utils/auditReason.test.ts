import { describe, expect, it } from 'vitest';
import { formatAuditReason } from './auditReason';

describe('formatAuditReason', () => {
  it('writes storage limit changes in plain words', () => {
    const id = 'b79b4afa-585b-4403-95cc-350e31bf1741';
    expect(formatAuditReason(`Storage limit changed by admin actor_user_id=${id} from=106954752 to=default`)).toBe(
      'Storage limit changed from 102 MB to the default',
    );
    expect(formatAuditReason(`Storage limit changed by admin actor_user_id=${id} from=default to=536870912`)).toBe(
      'Storage limit changed from the default to 512 MB',
    );
  });

  it('leaves out the long admin id', () => {
    expect(formatAuditReason('Quarantine lifted by admin actor_user_id=b79b4afa-585b')).toBe('Quarantine lifted by admin');
  });

  it('keeps normal sentences and names known codes', () => {
    expect(formatAuditReason('Duplicate private document conflict')).toBe('Duplicate private document conflict');
    expect(formatAuditReason('firebase_google_login')).toBe('Google sign-in');
    expect(formatAuditReason('file_type_blocked')).toBe('File type blocked');
    expect(formatAuditReason('  ')).toBe('—');
  });
});
