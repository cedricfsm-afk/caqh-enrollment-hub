import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { ErrorBoundary } from '../../src/app/ErrorScreen';
import { noteError, problemReport } from '../../src/app/problem-report';
import { TermsDialog, TermsNotice } from '../../src/app/Terms';
import { UnsupportedNotice } from '../../src/app/Unsupported';
import { lock } from '../../src/core/crypto/keyring';
import { db } from '../../src/core/db/db';
import { TERMS_DATE, termsAccepted } from '../../src/core/db/terms';
import { blankProvider } from '../../src/core/model/factories';
import { isPhone, keepsData } from '../../src/ui/device';
import { unlocked } from '../unlocked';

const CHROME = navigator.userAgent;
const pretend = (value: string) => Object.defineProperty(navigator, 'userAgent', { configurable: true, value });
const UA = {
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0',
  safari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15',
  firefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/142.0.0.0 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
};

beforeEach(async () => { lock(); await db.delete(); await db.open(); sessionStorage.clear(); });
afterEach(() => { pretend(CHROME); vi.restoreAllMocks(); });

describe('browser warning', () => {
  it('knows which browsers keep records', () => {
    const answers = Object.entries(UA).map(([k, ua]) => { pretend(ua); return [k, keepsData(), isPhone()]; });
    expect(answers).toEqual([['edge', true, false], ['safari', false, false], ['firefox', false, false], ['iphoneChrome', false, true], ['android', false, true]]);
  });

  it('comes before setup, and can be passed', async () => {
    pretend(UA.safari);
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Open ProviderKeep in Chrome or Edge' })).toBeInTheDocument();
    expect(screen.queryByLabelText('New passcode')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Continue here just to look around' }));
    expect(screen.getByLabelText('New passcode')).toBeInTheDocument();
  });

  it('offers a backup to someone who already has records there', async () => {
    pretend(UA.iphoneChrome);
    const onBackup = vi.fn();
    render(<UnsupportedNotice onBackup={onBackup} />);
    await userEvent.click(screen.getByRole('button', { name: 'Save a backup' }));
    expect(onBackup).toHaveBeenCalled();
  });
});

describe('terms', () => {
  it('asks people who set up earlier, once per version', async () => {
    await db.meta.put({ key: 'terms', value: { date: '2020-01-01' } });
    const { rerender } = render(<TermsNotice onRead={() => {}} />);
    expect(await screen.findByRole('button', { name: 'Read and agree' })).toBeInTheDocument();
    rerender(<><TermsNotice onRead={() => {}} /><TermsDialog ask onClose={() => {}} /></>);
    await userEvent.click(await screen.findByRole('button', { name: 'I agree' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Read and agree' })).toBeNull());
    expect(await termsAccepted()).toBe(true);
    expect(TERMS_DATE).toMatch(/^\d{4}-\d\d-\d\d$/);
  });
});

describe('problem report and error screen', () => {
  it('holds counts and code places, never names, numbers or error messages', async () => {
    await unlocked();
    await db.providers.add({ ...blankProvider('p1'), legal_first_name: 'Quentin', legal_last_name: 'Zebrowski', individual_npi: '1234567893' });
    const e = new TypeError('cannot read Zebrowski 1234567893');
    e.stack = 'TypeError: cannot read Zebrowski 1234567893\n    at Xy (https://secret-host.example/assets/index-Ab_1.js:12:345)';
    noteError(e);
    const text = await problemReport();
    expect(text).toContain('Last error: TypeError at index-Ab_1.js:12:345');
    expect(text).toContain('1 providers');
    expect(text).not.toMatch(/Zebrowski|Quentin|1234567893|secret-host|cannot read/);
  });

  it('replaces a crashed screen and saves a backup', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const save = vi.fn(async () => undefined);
    const Bomb = () => { throw new RangeError('boom'); };
    render(<ErrorBoundary backup={() => save}><Bomb /></ErrorBoundary>);
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save a backup first' }));
    expect(await screen.findByText(/Backup saved/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Problem report')).toHaveTextContent('Last error: RangeError'));
  });

  it('has no backup button while locked', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Bomb = () => { throw new Error('boom'); };
    render(<ErrorBoundary backup={() => null}><Bomb /></ErrorBoundary>);
    expect(screen.queryByRole('button', { name: /backup/ })).toBeNull();
  });
});
