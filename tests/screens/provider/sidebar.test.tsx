import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { blankProvider } from '../../../src/core/model/factories';
import { upsert } from '../../../src/core/db/repo';
import { loadSampleData } from '../../../src/sample/sample-data';
import { Workspace } from '../../../src/app/Workspace';
import { missingCount } from '../../../src/screens/provider/missing';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('long enough');
  await seedPayers();
  await loadSampleData();
});

describe('roster sidebar', () => {
  it('lists only name, title and NPI; the open provider says what is missing', async () => {
    await upsert('providers', { ...blankProvider('incomplete'), legal_last_name: 'SAMPLE-Incomplete', legal_first_name: 'Ivy' }, 'ui');
    const u = userEvent.setup();
    render(<Workspace />);
    const roster = await screen.findByRole('navigation', { name: 'Provider roster' });
    const rows = await within(roster).findAllByRole('button', { name: /SAMPLE-/ });
    // Grouped by location: Nguyen works at both sample locations, the new provider has none.
    expect(rows).toHaveLength(5);
    expect(within(roster).getByRole('region', { name: 'No location assigned providers' })).toHaveTextContent('SAMPLE-Incomplete');
    const okafor = within(roster).getByRole('button', { name: /SAMPLE-Okafor, Daniel/ });
    expect(okafor.textContent).toBe('SAMPLE-Okafor, Daniel, DONPI 1456789019');
    const ivy = within(roster).getByRole('button', { name: /SAMPLE-Incomplete, Ivy/ });
    expect(ivy).not.toHaveTextContent('missing');
    await u.click(ivy);
    await waitFor(() => expect(screen.getByTestId('provider-state')).toHaveTextContent('5 missing'));
  });

  it('filters by name or NPI, case-insensitively', async () => {
    const u = userEvent.setup();
    render(<Workspace />);
    const roster = await screen.findByRole('navigation', { name: 'Provider roster' });
    await within(roster).findAllByRole('button', { name: /SAMPLE-/ });
    await u.type(screen.getByRole('searchbox', { name: 'Search providers' }), 'OKAFOR');
    expect(within(roster).getAllByRole('button', { name: /SAMPLE-/ })).toHaveLength(1);
    await u.clear(screen.getByRole('searchbox', { name: 'Search providers' }));
    await u.type(screen.getByRole('searchbox', { name: 'Search providers' }), '17654');
    expect(within(roster).getAllByRole('button', { name: /SAMPLE-/ }).map((b) => b.textContent)).toEqual([
      expect.stringContaining('SAMPLE-Nguyen'), expect.stringContaining('SAMPLE-Nguyen'),
    ]);
  });
});

describe('roster grouped by Facility/Group location', () => {
  it('shows collapsible location headers with provider counts', async () => {
    const u = userEvent.setup();
    render(<Workspace />);
    const roster = await screen.findByRole('navigation', { name: 'Provider roster' });
    const north = await within(roster).findByRole('region', { name: 'SAMPLE Lone Star – North Austin providers' });
    expect(within(north).getByTestId('group-count')).toHaveTextContent('2');
    expect(within(north).getAllByRole('button', { name: /SAMPLE-/ }).map((b) => b.textContent)).toEqual([
      expect.stringContaining('SAMPLE-Nguyen'), expect.stringContaining('SAMPLE-Rivera'),
    ]);
    const head = within(north).getByRole('button', { name: /North Austin/, expanded: true });
    await u.click(head);
    expect(head).toHaveAttribute('aria-expanded', 'false');
    expect(within(north).queryAllByRole('button', { name: /SAMPLE-/ })).toHaveLength(0);
  });

  it('picking a provider under a location opens that location too', async () => {
    const u = userEvent.setup();
    render(<Workspace />);
    const roster = await screen.findByRole('navigation', { name: 'Provider roster' });
    const under = (name: RegExp) => within(within(roster).getByRole('region', { name }));
    await within(roster).findByRole('region', { name: /Houston/ });
    const select = screen.getByLabelText('Facility/Group Name');
    const matrix = screen.getByRole('complementary', { name: 'Payer enrollment matrix' });
    await u.click(under(/Houston/).getByRole('button', { name: /SAMPLE-Nguyen/ }));
    await waitFor(() => expect(select).toHaveValue('sample-loc-2'));
    expect(within(matrix).getByText('At SAMPLE Gulf Coast – Houston Medical Center')).toBeInTheDocument();
    expect(await within(matrix).findByRole('checkbox', { name: 'Enroll in UHC', checked: true })).toBeInTheDocument();
    // Listed twice, marked once.
    expect(within(roster).getAllByRole('button', { current: true })).toHaveLength(1);
    await u.click(under(/North Austin/).getByRole('button', { name: /SAMPLE-Nguyen/ }));
    await waitFor(() => expect(select).toHaveValue('sample-loc-1'));
    expect(await within(matrix).findByRole('checkbox', { name: 'Enroll in Wellmed', checked: true })).toBeInTheDocument();
  });

  it('hides terminated providers unless shown', async () => {
    const u = userEvent.setup();
    const p = (await db.providers.get('sample-prov-2'))!;
    await upsert('providers', { ...p, status: 'Terminated', termination_date: '2026-12-01' }, 'ui');
    render(<Workspace />);
    const roster = await screen.findByRole('navigation', { name: 'Provider roster' });
    await within(roster).findAllByRole('button', { name: /SAMPLE-Rivera/ });
    expect(within(roster).queryByRole('button', { name: /SAMPLE-Okafor/ })).toBeNull();
    await u.click(within(roster).getByLabelText(/Show terminated \(1\)/));
    expect(within(roster).getByRole('button', { name: /SAMPLE-Okafor/ })).toHaveTextContent('Terminated');
  });
});

describe('top bar', () => {
  it('switching location updates the quick-copy values', async () => {
    const u = userEvent.setup();
    render(<Workspace />);
    const bar = await screen.findByRole('banner');
    const select = within(bar).getByLabelText('Facility/Group Name');
    await within(bar).findByRole('option', { name: /North Austin/ });
    await u.selectOptions(select, 'sample-loc-1');
    expect(within(bar).getByTestId('copy-Group NPI')).toHaveTextContent('1333444556');
    expect(within(bar).getByTestId('copy-Tax ID/EIN')).toHaveTextContent('991234567');
    await u.selectOptions(select, 'sample-loc-2');
    expect(within(bar).getByTestId('copy-Group NPI')).toHaveTextContent('1888777665');
    expect(within(bar).getByTestId('copy-Billing Address')).toHaveTextContent('400 Billing Ln, Houston, TX 77002');
  });
});

describe('missingCount', () => {
  it('counts flagged and blank required fields once each', () => {
    const p = { ...blankProvider('x'), legal_last_name: 'A', legal_first_name: 'B', field_confidence: { dob: 'missing' as const, gender: 'uncertain' as const } };
    // blank required: dob, individual_npi, caqh_id, primary_license_number, primary_license_exp; flagged: dob (dup), gender
    expect(missingCount(p)).toBe(6);
  });
});
