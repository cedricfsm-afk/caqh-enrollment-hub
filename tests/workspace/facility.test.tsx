import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/db/db';
import { seedPayers } from '../../src/db/payers';
import { lock, setupPasscode } from '../../src/crypto/keyring';
import { loadSampleData } from '../../src/sample/sample-data';
import { Workspace } from '../../src/workspace/Workspace';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await seedPayers();
  await setupPasscode('long enough');
  await loadSampleData();
});

describe('Facility/Group Details workspace', () => {
  it('shows every facility field with a Copy button, and the pinned back button returns', async () => {
    const u = userEvent.setup();
    render(<Workspace />);
    const bar = await screen.findByRole('banner');
    await within(bar).findByRole('option', { name: /North Austin/ });
    await u.selectOptions(within(bar).getByLabelText('Facility/Group Name'), 'sample-loc-1');
    expect(within(bar).queryByRole('button', { name: '← Back to Workspace' })).toBeNull();
    await u.click(within(bar).getByRole('button', { name: 'Facility/Group Details' }));
    const view = await screen.findByRole('region', { name: 'Facility/Group details' });
    expect(within(view).getByTestId('copy-Group legal name')).toHaveTextContent('SAMPLE Lone Star Family Clinic PLLC');
    expect(within(view).getByRole('button', { name: 'Copy Group NPI' })).toBeEnabled();
    expect(within(view).getByTestId('facility-service_zip')).toBeInTheDocument();
    await u.click(within(bar).getByRole('button', { name: '← Back to Workspace' }));
    expect(screen.queryByRole('region', { name: 'Facility/Group details' })).toBeNull();
    expect(await screen.findByRole('navigation', { name: 'Provider roster' })).toBeInTheDocument();
  });

  it('the pinned back button also closes an open dialog', async () => {
    const u = userEvent.setup();
    render(<Workspace />);
    const bar = await screen.findByRole('banner');
    await u.click(within(bar).getByRole('button', { name: '+ Add Location' }));
    expect(screen.getByRole('dialog', { name: 'Edit location' })).toBeInTheDocument();
    await u.click(within(bar).getByRole('button', { name: '← Back to Workspace' }));
    expect(screen.queryByRole('dialog', { name: 'Edit location' })).toBeNull();
  });
});
