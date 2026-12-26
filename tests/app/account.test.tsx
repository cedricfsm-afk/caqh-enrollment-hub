import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { Settings } from '../../src/app/Settings';
import { loadUsername, saveUsername } from '../../src/core/db/username';
import { db } from '../../src/core/db/db';
import { isPasscodeSet, isUnlocked, lock, recoveryInfo, resetWithCode, setRecoveryCode, setupPasscode, unlock } from '../../src/core/crypto/keyring';
import { newRecoveryCode } from '../../src/core/crypto/recovery-code';

beforeEach(async () => {
  sessionStorage.clear();
  lock();
  await db.delete();
  await db.open();
});

const shownCode = () => screen.getByTestId('copy-recovery code').textContent!;
const workspace = () => screen.findByTestId('workspace', {}, { timeout: 5000 });

describe('setup', () => {
  it('asks for a username, then shows a code that works once it is saved', async () => {
    const u = userEvent.setup();
    render(<App />);
    await u.type(await screen.findByLabelText('New passcode'), 'long enough');
    await u.type(screen.getByLabelText('Confirm passcode'), 'long enough');
    await u.click(screen.getByRole('button', { name: 'Set passcode' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a username.');
    await u.type(screen.getByLabelText('Username'), '  Maria ');
    await u.click(screen.getByRole('button', { name: 'Set passcode' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Tick the box to agree to the terms.');
    await u.click(screen.getByLabelText('I agree to the terms and privacy page'));
    await u.click(screen.getByRole('button', { name: 'Set passcode' }));
    await screen.findByRole('heading', { name: 'Save your recovery code' });
    const code = shownCode();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    expect(await recoveryInfo()).toBeNull();
    await u.click(screen.getByLabelText('I saved my recovery code'));
    await u.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await within(await workspace()).findByText('Maria')).toBeInTheDocument();
    lock();
    expect(await resetWithCode(code, 'another one')).toBe(true);
  });

  it('asks an existing user after unlock; later means not again in this window', async () => {
    await setupPasscode('long enough');
    lock();
    const u = userEvent.setup();
    render(<App />);
    const go = async () => {
      await u.type(await screen.findByLabelText('Passcode'), 'long enough');
      await u.click(screen.getByRole('button', { name: 'Unlock' }));
    };
    await go();
    expect(await screen.findByLabelText('Username')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Do this later' }));
    await workspace();
    lock();
    await go();
    await workspace();
    expect(await recoveryInfo()).toBeNull();
  });
});

describe('lock screen', () => {
  it('greets by name and resets a forgotten passcode with the code', async () => {
    await setupPasscode('long enough');
    await saveUsername('Maria');
    const code = newRecoveryCode();
    await setRecoveryCode(code);
    lock();
    const u = userEvent.setup();
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Welcome back, Maria' })).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Forgot passcode?' }));
    await u.type(await screen.findByLabelText('Recovery code'), newRecoveryCode());
    await u.type(screen.getByLabelText('New passcode'), 'brand new one');
    await u.type(screen.getByLabelText('Confirm passcode'), 'brand new one');
    await u.click(screen.getByRole('button', { name: 'Set new passcode' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That recovery code is not right.');
    expect(isUnlocked()).toBe(false);
    await u.clear(screen.getByLabelText('Recovery code'));
    await u.type(screen.getByLabelText('Recovery code'), code.toLowerCase());
    await u.click(screen.getByRole('button', { name: 'Set new passcode' }));
    await workspace();
    lock();
    expect(await unlock('brand new one')).toBe(true);
  });

  it('says when no code was made, and can start over', async () => {
    await setupPasscode('long enough');
    lock();
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const u = userEvent.setup();
    render(<App />);
    await u.click(await screen.findByRole('button', { name: 'Forgot passcode?' }));
    expect(await screen.findByText(/No recovery code was made/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Recovery code')).toBeNull();
    const erase = screen.getByRole('button', { name: 'Erase and start over' });
    expect(erase).toBeDisabled();
    await u.type(screen.getByLabelText('Type DELETE to confirm'), 'DELETE');
    await u.click(erase);
    await waitFor(() => expect(reload).toHaveBeenCalled());
    vi.unstubAllGlobals();
    await db.open();
    expect(await isPasscodeSet()).toBe(false);
  });
});

describe('settings', () => {
  beforeEach(async () => { await setupPasscode('long enough'); await saveUsername('Maria'); });

  it('changes the username', async () => {
    const u = userEvent.setup();
    render(<Settings onHelp={() => {}} onTerms={() => {}} onClose={() => {}} />);
    const box = screen.getByLabelText('Username');
    await waitFor(() => expect(box).toHaveValue('Maria'));
    await u.clear(box);
    await u.type(box, 'Ced');
    await u.click(screen.getByRole('button', { name: 'Save username' }));
    await waitFor(async () => expect(await loadUsername()).toBe('Ced'));
  });

  it('changes the passcode only with the current one', async () => {
    const u = userEvent.setup();
    render(<Settings onHelp={() => {}} onTerms={() => {}} onClose={() => {}} />);
    await u.click(screen.getByRole('button', { name: 'Change passcode' }));
    await u.type(screen.getByLabelText('Current passcode'), 'not this one');
    await u.type(screen.getByLabelText('New passcode'), 'brand new one');
    await u.type(screen.getByLabelText('Confirm passcode'), 'brand new one');
    await u.click(screen.getByRole('button', { name: 'Change passcode' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Current passcode is not right.');
    await u.clear(screen.getByLabelText('Current passcode'));
    await u.type(screen.getByLabelText('Current passcode'), 'long enough');
    await u.click(screen.getByRole('button', { name: 'Change passcode' }));
    expect(await screen.findByText('Passcode changed.')).toBeInTheDocument();
    lock();
    expect(await unlock('brand new one')).toBe(true);
  });

  it('makes a new recovery code after the passcode is checked', async () => {
    const u = userEvent.setup();
    render(<Settings onHelp={() => {}} onTerms={() => {}} onClose={() => {}} />);
    await u.click(await screen.findByRole('button', { name: 'Make a recovery code' }));
    await u.type(screen.getByLabelText('Current passcode'), 'long enough');
    await u.click(screen.getByRole('button', { name: 'Show new code' }));
    await screen.findByLabelText('I saved my recovery code');
    const code = shownCode();
    await u.click(screen.getByLabelText('I saved my recovery code'));
    await u.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Recovery code saved.')).toBeInTheDocument();
    lock();
    expect(await resetWithCode(code, 'brand new one')).toBe(true);
  });
});
