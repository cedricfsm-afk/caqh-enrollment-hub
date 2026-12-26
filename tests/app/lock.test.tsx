import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { App } from '../../src/App';
import { ANSWER_MS, BACKUP_WAIT_MS, IdleLock } from '../../src/app/IdleLock';
import { IDLE_LOCK_MS } from '../../src/app/useIdleLock';
import * as auto from '../../src/backup/auto';
import { UpdateToast } from '../../src/app/UpdateToast';
import { saveUsername } from '../../src/core/db/username';
import { newRecoveryCode } from '../../src/core/crypto/recovery-code';
import { db } from '../../src/core/db/db';
import { LockedError, getDataKey, isPasscodeSet, lock, setRecoveryCode, setupPasscode } from '../../src/core/crypto/keyring';

beforeEach(async () => {
  sessionStorage.clear();
  lock();
  await db.delete();
  await db.open();
});
afterEach(() => vi.useRealTimers());

const WARNING = 'Next you get a recovery code, in case you forget the passcode.';

describe('first run', () => {
  it('shows passcode setup and says a recovery code comes next', async () => {
    render(<App />);
    expect(await screen.findByText(WARNING)).toBeInTheDocument();
  });

  it('rejects passcodes shorter than 8 characters', async () => {
    const u = userEvent.setup();
    render(<App />);
    await u.type(await screen.findByLabelText('New passcode'), 'short');
    await u.type(screen.getByLabelText('Confirm passcode'), 'short');
    await u.click(screen.getByRole('button', { name: 'Set passcode' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Use at least 8 characters.');
    expect(await isPasscodeSet()).toBe(false);
  });

  it('rejects mismatched confirmation, then accepts a valid passcode', async () => {
    const u = userEvent.setup();
    render(<App />);
    await u.type(await screen.findByLabelText('Username'), 'Test User');
    await u.type(await screen.findByLabelText('New passcode'), 'long enough');
    await u.type(screen.getByLabelText('Confirm passcode'), 'long enougH');
    await u.click(screen.getByRole('button', { name: 'Set passcode' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Passcodes do not match.');
    await u.click(screen.getByLabelText('I agree to the terms and privacy page'));
    await u.clear(screen.getByLabelText('Confirm passcode'));
    await u.type(screen.getByLabelText('Confirm passcode'), 'long enough');
    await u.click(screen.getByRole('button', { name: 'Set passcode' }));
    await waitFor(async () => expect(await isPasscodeSet()).toBe(true));
    await u.click(await screen.findByRole('button', { name: 'Do this later' }));
    expect(await screen.findByTestId('workspace', {}, { timeout: 5000 })).toBeInTheDocument();
  });
});

describe('lock screen', () => {
  it('shows when a passcode exists and unlocks with it', async () => {
    await setupPasscode('long enough');
    await saveUsername('Test User');
    await setRecoveryCode(newRecoveryCode());
    lock();
    const u = userEvent.setup();
    render(<App />);
    await u.type(await screen.findByLabelText('Passcode'), 'wrong one!');
    await u.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect passcode.');
    await u.clear(screen.getByLabelText('Passcode'));
    await u.type(screen.getByLabelText('Passcode'), 'long enough');
    await u.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByTestId('workspace', {}, { timeout: 5000 })).toBeInTheDocument();
  });
});

const HOUR = 3_600_000;
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const locked = () => { try { getDataKey(); return false; } catch (e) { return e instanceof LockedError; } };

describe('auto-lock', () => {
  let backup: MockInstance<typeof auto.runAuto>;
  beforeEach(async () => {
    await setupPasscode('long enough');
    backup = vi.spyOn(auto, 'runAuto').mockResolvedValue('saved');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    render(<IdleLock />);
  });
  afterEach(() => vi.restoreAllMocks());

  it('asks after 4 hours without use, with a backup saved first; input resets the timer', async () => {
    expect(IDLE_LOCK_MS).toBe(4 * HOUR);
    await wait(3.9 * HOUR);
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown')));
    await wait(3.9 * HOUR);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(backup).not.toHaveBeenCalled();
    await wait(0.1 * HOUR);
    expect(backup).toHaveBeenCalledExactlyOnceWith({ early: true });
    expect(screen.getByRole('status')).toHaveTextContent('Your backup is saved.');
    expect(locked()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Lock now' }));
    expect(locked()).toBe(true);
  });

  it('Keep working starts another 4 hours', async () => {
    await wait(4 * HOUR);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Keep working' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep working' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await wait(3.9 * HOUR);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(locked()).toBe(false);
    await wait(0.1 * HOUR);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('locks by itself after 5 minutes with no answer, even when the backup hangs', async () => {
    backup.mockReturnValue(new Promise(() => undefined));
    await wait(4 * HOUR);
    expect(screen.getByRole('button', { name: 'Lock now' })).toBeDisabled();
    await wait(BACKUP_WAIT_MS);
    expect(screen.getByRole('button', { name: 'Lock now' })).toBeEnabled();
    await wait(ANSWER_MS - BACKUP_WAIT_MS - 2000);
    expect(locked()).toBe(false);
    await wait(3000);
    expect(locked()).toBe(true);
  });

  it('says so when automatic backups are off', async () => {
    backup.mockResolvedValue('off');
    await wait(4 * HOUR);
    expect(screen.getByRole('status')).toHaveTextContent('No backup was saved, because automatic backups are off.');
  });

  it('after a long sleep, backs up and locks without offering to carry on', async () => {
    let done!: (r: auto.AutoResult) => void;
    backup.mockReturnValue(new Promise((r) => { done = r; }));
    // The computer sleeps: the wall clock moves, timers don't.
    vi.setSystemTime(Date.now() + 9 * HOUR);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(screen.getByRole('dialog', { name: 'Locking ProviderKeep' })).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    expect(locked()).toBe(false);
    await act(async () => done('saved'));
    expect(locked()).toBe(true);
  });
});

describe('update toast', () => {
  it('appears when an update is ready and reloads only on click', async () => {
    const onReload = vi.fn();
    const { rerender } = render(<UpdateToast needRefresh={false} onReload={onReload} />);
    expect(screen.queryByText(/New version available/)).toBeNull();
    rerender(<UpdateToast needRefresh onReload={onReload} />);
    expect(screen.getByText('New version available — Reload to update')).toBeInTheDocument();
    expect(onReload).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(onReload).toHaveBeenCalledOnce();
  });
});
