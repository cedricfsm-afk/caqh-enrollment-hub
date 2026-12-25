import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { chooseFolder, dirStore, loadAuto, runAuto } from '../../src/backup/auto';
import { lock, setupPasscode } from '../../src/core/crypto/keyring';
import { db } from '../../src/core/db/db';
import { AutoBackupDialog } from '../../src/backup/AutoBackupDialog';
import { BackupBanner } from '../../src/backup/BackupBanner';
import { FakeDir } from './fake-dir';

let dir: FakeDir;
let held: FakeDir | undefined;
const picker = vi.fn();
beforeEach(async () => {
  dir = new FakeDir();
  held = undefined;
  vi.spyOn(dirStore, 'get').mockImplementation(async () => held?.dir);
  vi.spyOn(dirStore, 'set').mockImplementation(async (d) => { held = d as unknown as FakeDir; });
  picker.mockReset().mockImplementation(async () => dir.dir);
  Object.assign(window, { showDirectoryPicker: picker });
  localStorage.clear();
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('long enough');
});

it('choosing a folder turns it on and saves; Back Up Now saves another; the box turns it off', async () => {
  const u = userEvent.setup();
  render(<AutoBackupDialog onClose={() => undefined} />);
  expect(await screen.findByText(/On this computer/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Back Up Now' })).toBeNull();
  await u.click(screen.getByRole('button', { name: 'Choose folder' }));
  expect(await screen.findByText('Backup saved.')).toBeInTheDocument();
  expect(screen.getByText('Hub Backups')).toBeInTheDocument();
  expect(dir.files.size).toBe(1);
  await u.click(screen.getByRole('button', { name: 'Back Up Now' }));
  await waitFor(() => expect(dir.files.size).toBe(2));
  await waitFor(() => expect(screen.getByRole('checkbox')).toBeEnabled());
  await u.click(screen.getByRole('checkbox', { name: 'Save backups automatically' }));
  expect(await screen.findByText(/Automatic backups are off/)).toBeInTheDocument();
  expect((await loadAuto())!.on).toBe(false);
});

it('closing the folder window changes nothing', async () => {
  const u = userEvent.setup();
  picker.mockRejectedValue(new DOMException('closed', 'AbortError'));
  render(<AutoBackupDialog onClose={() => undefined} />);
  await u.click(await screen.findByRole('button', { name: 'Choose folder' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Choose folder' })).toBeEnabled());
  expect(await loadAuto()).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('the banner names each problem and its button fixes it', async () => {
  const u = userEvent.setup();
  render(<BackupBanner onExport={() => undefined} />);
  await chooseFolder(dir.dir);
  dir.access = 'prompt';
  await runAuto();
  await u.click(await screen.findByRole('button', { name: 'Allow folder' }));
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  expect(dir.files.size).toBe(1);

  dir.failWrite = 'QuotaExceededError';
  await runAuto({ force: true });
  expect(await screen.findByText(/disk may be full/)).toBeInTheDocument();
  dir.failWrite = null;
  await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled());
  await u.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());

  dir.gone = true;
  await runAuto({ force: true });
  const next = new FakeDir('New place');
  picker.mockResolvedValue(next.dir);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Choose folder' })).toBeEnabled());
  await u.click(screen.getByRole('button', { name: 'Choose folder' }));
  await waitFor(() => expect(next.files.size).toBe(1));
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());

  // The banner goes away before the backup is done. Once it is, the button is ready for the next problem.
  await waitFor(async () => expect((await loadAuto())!.lastSavedAt).not.toBeNull());
  next.access = 'prompt';
  await runAuto({ force: true });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Allow folder' })).toBeEnabled());
});
