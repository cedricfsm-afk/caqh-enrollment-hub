import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Settings } from '../../src/app/Settings';
import { Tips } from '../../src/app/Tips';
import { db } from '../../src/core/db/db';
import { APP_VERSION } from '../../src/version';
import { unlocked } from '../unlocked';

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0';
const on = (platform: string, ua: string) => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua);
};
afterEach(() => { vi.restoreAllMocks(); });

beforeEach(async () => {
  await unlocked();
});

describe('first-run tips', () => {
  it('shows the install tip, then the FileVault tip once the first is dismissed', async () => {
    on('MacIntel', MAC);
    const u = userEvent.setup();
    const { unmount } = render(<Tips />);
    expect(await screen.findByText(/Install app/)).toBeInTheDocument();
    expect(screen.queryByText(/FileVault/)).toBeNull();
    await u.click(screen.getAllByRole('button', { name: 'Dismiss' })[0]);
    await waitFor(() => expect(screen.queryByText(/Install app/)).toBeNull());
    unmount();
    render(<Tips />);
    expect(await screen.findByText(/FileVault/)).toBeInTheDocument();
    expect(screen.queryByText(/Install app/)).toBeNull();
  });
  it('speaks of Windows and Edge there', async () => {
    on('Win32', EDGE);
    const { unmount } = render(<Tips />);
    expect(await screen.findByText(/In Edge, use the App available icon.*Start menu or taskbar/)).toBeInTheDocument();
    unmount();
    await db.meta.put({ key: 'tips_dismissed', value: ['install'] });
    render(<Tips />);
    expect(await screen.findByText(/Device encryption.*this PC/)).toBeInTheDocument();
  });
});

describe('settings', () => {
  it('shows the app version and storage persistence status', async () => {
    on('Win32', EDGE);
    await db.meta.put({ key: 'persisted', value: false });
    render(<Settings onHelp={() => {}} onTerms={() => {}} onClose={() => {}} />);
    expect(screen.getByText(`Version ${APP_VERSION}`)).toBeInTheDocument();
    expect(await screen.findByText(/Edge may clear this data/)).toBeInTheDocument();
  });
});
