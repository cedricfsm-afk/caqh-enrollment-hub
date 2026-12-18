import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/db/db';
import { seedPayers } from '../../src/db/payers';
import { lock, setupPasscode } from '../../src/crypto/keyring';
import { blankProvider } from '../../src/model/factories';
import { upsert } from '../../src/db/repo';
import { loadSampleData } from '../../src/sample/sample-data';
import { Workspace } from '../../src/workspace/Workspace';
import { missingCount } from '../../src/workspace/missing';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await seedPayers();
  await setupPasscode('long enough');
  await loadSampleData();
});

describe('roster sidebar', () => {
  it('lists providers with name, NPI, license exp and missing badge', async () => {
    await upsert('providers', { ...blankProvider('incomplete'), legal_last_name: 'SAMPLE-Incomplete', legal_first_name: 'Ivy' }, 'ui');
    render(<Workspace />);
    const roster = await screen.findByRole('navigation', { name: 'Provider roster' });
    const rows = await within(roster).findAllByRole('button', { name: /SAMPLE-/ });
    expect(rows).toHaveLength(4);
    const okafor = within(roster).getByRole('button', { name: /SAMPLE-Okafor, Daniel/ });
    expect(okafor).toHaveTextContent('1456789019');
    expect(okafor).toHaveTextContent(/Lic exp \d{2}\/\d{2}\/\d{4}/);
    expect(within(okafor).queryByTestId('missing-badge')).toBeNull();
    const ivy = within(roster).getByRole('button', { name: /SAMPLE-Incomplete, Ivy/ });
    expect(within(ivy).getByTestId('missing-badge')).toHaveTextContent('5 missing');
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
    expect(within(roster).getByRole('button', { name: /SAMPLE-/ })).toHaveTextContent('SAMPLE-Nguyen');
  });
});

describe('top bar', () => {
  it('switching location updates the quick-copy values', async () => {
    const u = userEvent.setup();
    render(<Workspace />);
    const bar = await screen.findByRole('banner');
    const select = within(bar).getByLabelText('Group / clinic location');
    await within(bar).findByRole('option', { name: /North Austin/ });
    await u.selectOptions(select, 'sample-loc-1');
    expect(within(bar).getByTestId('copy-Group NPI')).toHaveTextContent('1333444556');
    expect(within(bar).getByTestId('copy-Tax ID/EIN')).toHaveTextContent('99-1234567');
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
