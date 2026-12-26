import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { db } from '../../src/core/db/db';
import { lock } from '../../src/core/crypto/keyring';
import { BackupDialog } from '../../src/backup/BackupDialog';
import { ImportReviewModal } from '../../src/imports/caqh/ImportReviewModal';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
});

describe('errors are shown, never swallowed', () => {
  it('backup export failure shows a message and re-enables the form', async () => {
    const u = userEvent.setup();
    render(<BackupDialog mode="export" onClose={() => {}} />); // locked: exporting SSNs throws
    await u.type(screen.getByLabelText('Backup passphrase'), 'backup phrase');
    await u.click(screen.getByRole('button', { name: 'Export' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Backup failed/);
    expect(screen.getByRole('button', { name: 'Export' })).toBeEnabled();
  });

  it('import apply failure shows a message and re-enables Apply', async () => {
    const u = userEvent.setup();
    const onApply = vi.fn(async () => { throw new Error('boom'); });
    render(<ImportReviewModal plan={[{ id: 'i1', fileName: 'a.pdf', kind: 'new', providerId: 'x' }]} onCancel={() => {}} onApply={onApply} />);
    await u.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Import failed: boom');
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
  });

  it('first-run failure shows a message', async () => {
    const u = userEvent.setup();
    render(<App />);
    await u.type(await screen.findByLabelText('Username'), 'Test User');
    await u.type(await screen.findByLabelText('New passcode'), 'long enough');
    await u.type(screen.getByLabelText('Confirm passcode'), 'long enough');
    await u.click(screen.getByLabelText('I agree to the terms and privacy page'));
    // e.g. a second tab finished setup first: a keyring appears in storage.
    await db.meta.put({ key: 'keyring', value: { salt: 'AA==', iv: 'AA==', wrapped: 'AA==' } });
    await u.click(screen.getByRole('button', { name: 'Set passcode' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A passcode is already set.');
    expect(screen.getByRole('button', { name: 'Set passcode' })).toBeEnabled();
  });
});
