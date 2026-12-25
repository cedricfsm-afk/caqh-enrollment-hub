import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { loadSampleData } from '../../../src/sample/sample-data';
import { EnrollmentMatrix } from '../../../src/screens/provider/EnrollmentMatrix';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('long enough');
  await seedPayers();
  await loadSampleData();
});

const row = async (name: string) => (await screen.findByRole('row', { name: new RegExp(`^${name}\\b`) }));

describe('enrollment matrix', () => {
  it('lists all payers; checking one creates a Draft enrollment', async () => {
    const u = userEvent.setup();
    render(<EnrollmentMatrix providerId="sample-prov-1" locationId="sample-loc-1" />);
    await screen.findByRole('row', { name: /^Wellmed/ });
    expect(screen.getAllByRole('row').filter((r) => within(r).queryByRole('checkbox'))).toHaveLength(14);
    expect(within(await row('TMHP')).getByText('Approved')).toBeInTheDocument();
    await u.click(within(await row('Cigna')).getByRole('checkbox'));
    await waitFor(async () => expect((await db.enrollments.get(['sample-prov-1', 'sample-loc-1', 'cigna']))?.status).toBe('Draft'));
    expect(await within(await row('Cigna')).findByText('Draft')).toBeInTheDocument();
  });

  it('edits status, action, dates and tracking ref', async () => {
    const u = userEvent.setup();
    render(<EnrollmentMatrix providerId="sample-prov-1" locationId="sample-loc-1" />);
    await u.click(within(await row('Aetna')).getByRole('button', { name: 'Details' }));
    const details = await screen.findByRole('group', { name: 'Aetna enrollment details' });
    await u.selectOptions(within(details).getByLabelText('Status'), 'In Review');
    await u.selectOptions(within(details).getByLabelText('Action'), 'Add Location');
    const ref = within(details).getByLabelText('Tracking / reference #');
    await u.clear(ref);
    await u.type(ref, 'AET-42');
    await u.tab();
    const eff = within(details).getByLabelText('Requested effective date');
    await u.type(eff, '2027-01-01');
    await u.tab();
    await waitFor(async () => expect(await db.enrollments.get(['sample-prov-1', 'sample-loc-1', 'aetna'])).toMatchObject({
      status: 'In Review', enrollment_action: 'Add Location', tracking_ref_no: 'AET-42', effective_date_requested: '2027-01-01',
    }));
  });

  it('keeps both of two edits made before the first one is shown', async () => {
    const u = userEvent.setup();
    render(<EnrollmentMatrix providerId="sample-prov-1" locationId="sample-loc-1" />);
    await u.click(within(await row('Aetna')).getByRole('button', { name: 'Details' }));
    const details = await screen.findByRole('group', { name: 'Aetna enrollment details' });
    fireEvent.change(within(details).getByLabelText('Status'), { target: { value: 'In Review' } });
    fireEvent.change(within(details).getByLabelText('Action'), { target: { value: 'Add Location' } });
    await waitFor(async () => expect(await db.enrollments.get(['sample-prov-1', 'sample-loc-1', 'aetna'])).toMatchObject({
      status: 'In Review', enrollment_action: 'Add Location',
    }));
  });

  it('asks before deleting a non-Draft enrollment', async () => {
    const u = userEvent.setup();
    render(<EnrollmentMatrix providerId="sample-prov-1" locationId="sample-loc-1" />);
    await u.click(within(await row('Aetna')).getByRole('checkbox'));
    const ask = await screen.findByRole('alertdialog');
    expect(ask).toHaveTextContent('Remove the Submitted Aetna enrollment?');
    await u.click(within(ask).getByRole('button', { name: 'Keep' }));
    expect(await db.enrollments.get(['sample-prov-1', 'sample-loc-1', 'aetna'])).toBeTruthy();
    await u.click(within(await row('Aetna')).getByRole('checkbox'));
    await u.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(async () => expect(await db.enrollments.get(['sample-prov-1', 'sample-loc-1', 'aetna'])).toBeUndefined());
  });

  it('removes a Draft enrollment without asking', async () => {
    const u = userEvent.setup();
    render(<EnrollmentMatrix providerId="sample-prov-2" locationId="sample-loc-2" />);
    await u.click(within(await row('Medicare')).getByRole('checkbox'));
    await waitFor(async () => expect(await db.enrollments.get(['sample-prov-2', 'sample-loc-2', 'medicare'])).toBeUndefined());
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('adds a custom payer row immediately', async () => {
    const u = userEvent.setup();
    render(<EnrollmentMatrix providerId="sample-prov-1" locationId="sample-loc-1" />);
    await u.click(await screen.findByRole('button', { name: 'Add Custom Payer' }));
    await u.type(screen.getByLabelText('Payer name'), 'SAMPLE Community Health Choice');
    await u.type(screen.getByLabelText('Category'), 'Medicaid MCO');
    await u.selectOptions(screen.getByLabelText('Roster preset'), 'tx_medicaid');
    await u.click(screen.getByRole('button', { name: 'Add payer' }));
    expect(await row('SAMPLE Community Health Choice')).toBeInTheDocument();
  });

  it('asks to assign the location first when the provider is not assigned there', async () => {
    render(<EnrollmentMatrix providerId="sample-prov-2" locationId="sample-loc-1" />);
    expect(await screen.findByText(/Assign this provider to this location first/)).toBeInTheDocument();
  });
});
