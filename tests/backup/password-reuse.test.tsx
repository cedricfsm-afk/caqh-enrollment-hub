import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/core/db/db';
import { seedPayers } from '../../src/core/db/payers';
import { hasSessionPasscode, lock, sessionPasscode, setupPasscode, unlock } from '../../src/core/crypto/keyring';
import { exportBackup, readBackup } from '../../src/backup/backup';
import { loadSampleData } from '../../src/sample/sample-data';
import { BackupDialog } from '../../src/backup/BackupDialog';

const PASS = 'first passcode';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode(PASS);
  await seedPayers();
  await loadSampleData();
});

describe('backup password reuse', () => {
  it('keeps the passcode in memory only while unlocked', async () => {
    expect(hasSessionPasscode()).toBe(true);
    expect(sessionPasscode()).toBe(PASS);
    lock();
    expect(hasSessionPasscode()).toBe(false);
    expect(sessionPasscode()).toBeNull();
    expect(await unlock(PASS)).toBe(true);
    expect(sessionPasscode()).toBe(PASS);
    const stored = JSON.stringify([await db.meta.toArray(), { ...localStorage }, { ...sessionStorage }]);
    expect(stored).not.toContain(PASS);
  });

  it('Export defaults to the app passcode; the file opens with it', async () => {
    const u = userEvent.setup();
    const blobs: Blob[] = [];
    const orig = URL.createObjectURL;
    URL.createObjectURL = vi.fn((b: Blob) => { blobs.push(b); return 'blob:x'; }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
    HTMLAnchorElement.prototype.click = vi.fn();
    render(<BackupDialog mode="export" onClose={() => {}} />);
    expect(screen.getByLabelText('Use my app passcode for this backup')).toBeChecked();
    expect(screen.queryByLabelText('Backup passphrase')).toBeNull();
    await u.click(screen.getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(blobs).toHaveLength(1));
    expect((await readBackup(blobs[0], PASS)).ok).toBe(true);
    URL.createObjectURL = orig;
  });

  it('Restore tries the app passcode, then asks for an older backup passphrase', async () => {
    const u = userEvent.setup();
    const old = await exportBackup('older phrase');
    render(<BackupDialog mode="restore" onClose={() => {}} />);
    const file = new File([await old.text()], 'old.enc.json', { type: 'application/json' });
    await u.upload(screen.getByLabelText('Backup file'), file);
    expect(await screen.findByLabelText('Try my app passcode')).toBeChecked();
    await u.click(screen.getByRole('button', { name: 'Preview' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('does not use your app passcode');
    expect(screen.getByLabelText('Try my app passcode')).not.toBeChecked();
    await u.type(screen.getByLabelText('Backup passphrase'), 'older phrase');
    await u.click(screen.getByRole('button', { name: 'Preview' }));
    expect(await screen.findByRole('dialog', { name: 'Restore preview' })).toBeInTheDocument();
  });
});
