import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { Settings } from '../../src/app/Settings';
import { Tips } from '../../src/app/Tips';
import { db } from '../../src/db/db';
import { APP_VERSION } from '../../src/version';
import { unlocked } from '../unlocked';

beforeEach(async () => {
  await unlocked();
});

describe('first-run tips', () => {
  it('shows the install tip, then the FileVault tip once the first is dismissed', async () => {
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
});

describe('settings', () => {
  it('shows the app version and storage persistence status', async () => {
    await db.meta.put({ key: 'persisted', value: false });
    render(<Settings onClose={() => {}} />);
    expect(screen.getByText(`Version ${APP_VERSION}`)).toBeInTheDocument();
    expect(await screen.findByText(/Chrome may clear this data/)).toBeInTheDocument();
  });
});
