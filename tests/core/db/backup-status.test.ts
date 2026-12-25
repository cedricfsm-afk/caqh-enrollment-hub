import { beforeEach, describe, expect, it } from 'vitest';
import { upsert } from '../../../src/core/db/repo';
import { blankProvider } from '../../../src/core/model/factories';
import {
  EDITS_KEY, LAST_BACKUP_KEY, countEdit, markBackedUp, readBackupStatus, reminderReason, snoozeReminder,
} from '../../../src/core/db/backup-status';
import { unlocked } from '../../unlocked';

const DAY = 86_400_000;

beforeEach(async () => {
  localStorage.clear();
  await unlocked();
});

describe('backup reminder', () => {
  it('audited edits count toward edits_since_backup', async () => {
    const p = { ...blankProvider('p1'), legal_last_name: 'SAMPLE-A' };
    await upsert('providers', p, 'ui');
    await upsert('providers', { ...p, legal_last_name: 'SAMPLE-B' }, 'ui');
    await upsert('providers', { ...p, legal_last_name: 'SAMPLE-B' }, 'ui'); // no change, no count
    expect(localStorage.getItem(EDITS_KEY)).toBe('2');
  });

  it('shows at 15 edits, not 14', () => {
    const t = new Date('2026-12-20T12:00:00Z');
    markBackedUp(t);
    for (let i = 0; i < 14; i++) countEdit(t);
    expect(reminderReason(t)).toBeNull();
    countEdit(t);
    expect(reminderReason(t)).toMatch(/15 edits/);
  });

  it('shows after more than 7 days, not at exactly 7', () => {
    const t = new Date('2026-12-01T12:00:00Z');
    markBackedUp(t);
    expect(reminderReason(new Date(t.getTime() + 7 * DAY))).toBeNull();
    expect(reminderReason(new Date(t.getTime() + 7 * DAY + 1000))).toMatch(/7 days ago/);
  });

  it('never backed up: the clock starts at the first edit', () => {
    const t = new Date('2026-12-01T12:00:00Z');
    expect(reminderReason(t)).toBeNull();
    countEdit(t);
    expect(reminderReason(new Date(t.getTime() + 8 * DAY))).toMatch(/No backup yet/);
  });

  it('snooze hides it for 24h; a backup resets everything', () => {
    const t = new Date('2026-12-20T12:00:00Z');
    for (let i = 0; i < 20; i++) countEdit(t);
    snoozeReminder(t);
    expect(reminderReason(new Date(t.getTime() + 23 * 3_600_000))).toBeNull();
    expect(reminderReason(new Date(t.getTime() + 25 * 3_600_000))).not.toBeNull();
    markBackedUp(t);
    expect(readBackupStatus()).toEqual({ lastBackupAt: t.toISOString(), editsSinceBackup: 0, snoozedUntil: null });
    expect(localStorage.getItem(LAST_BACKUP_KEY)).toBe(t.toISOString());
  });
});
