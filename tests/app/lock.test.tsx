import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { IDLE_LOCK_MS, useIdleLock } from '../../src/app/useIdleLock';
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

function Idle() {
  useIdleLock();
  return <p>idle harness</p>;
}

describe('auto-lock', () => {
  it('locks after 15 minutes idle; input resets the timer', async () => {
    expect(IDLE_LOCK_MS).toBe(15 * 60 * 1000);
    await setupPasscode('long enough');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    render(<Idle />);
    act(() => vi.advanceTimersByTime(14 * 60 * 1000));
    act(() => window.dispatchEvent(new KeyboardEvent('keydown')));
    act(() => vi.advanceTimersByTime(14 * 60 * 1000));
    expect(() => getDataKey()).not.toThrow();
    act(() => vi.advanceTimersByTime(60 * 1000 + 1));
    expect(() => getDataKey()).toThrow(LockedError);
  });
});

describe('auto-lock after sleep', () => {
  it('locks on wake when the clock jumped past 15 minutes without timers firing', async () => {
    await setupPasscode('long enough');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    render(<Idle />);
    // Simulate a Mac sleeping for 20 minutes: wall clock moves, timers don't.
    vi.setSystemTime(Date.now() + 20 * 60 * 1000);
    expect(() => getDataKey()).not.toThrow();
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(() => getDataKey()).toThrow(LockedError);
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
