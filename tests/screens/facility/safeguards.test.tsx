import { loadSnapshot } from '../../../src/core/db/snapshot';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SetupCard, setSetupCard } from '../../../src/app/SetupCard';
import { AuditLogView } from '../../../src/screens/audit/AuditLogView';
import { exportBackup, restoreBackup } from '../../../src/backup/backup';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { joinRows, leftOutTerminations, withoutTerminated } from '../../../src/forms/roster/roster';
import { RosterExport } from '../../../src/forms/roster/RosterExport';
import { blankEnrollment, blankLocation } from '../../../src/core/model/factories';
import { loadSampleData } from '../../../src/sample/sample-data';
import { changedGroupFields, copyTargets } from '../../../src/screens/facility/copy-group';
import { LocationEditor } from '../../../src/screens/facility/LocationEditor';
import { ProviderPanel } from '../../../src/screens/provider/ProviderPanel';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('long enough');
  await seedPayers();
});

const owner = (id: string, last4: string) => ({ id, full_name: 'SAMPLE Owner', address: '', ownership_pct: '100', interest_type: '', relationship: '', ssn_encrypted: null, ssn_last4: last4 });
const loc = (id: string, over = {}) => ({ ...blankLocation(id), group_name: `SAMPLE ${id}`, ein_tin: '123456789', ...over });

describe('copy to other locations', () => {
  it('compares owners by content and only offers locations with the same Tax ID that differ', () => {
    const a = loc('a', { group_license_number: 'L1', ownership_interests: [owner('1', '1111')] });
    expect(changedGroupFields(a, { ...a, group_name: 'New', ownership_interests: [owner('2', '1111')] })).toEqual([]);
    const saved = { ...a, group_license_number: 'L2' };
    const all = [saved, loc('b'), loc('c', { ein_tin: '999999999' }), loc('d', { group_license_number: 'L2' })];
    expect(copyTargets(saved, changedGroupFields(a, saved), all).map((t) => t.location.location_id)).toEqual(['b']);
    expect(copyTargets({ ...saved, ein_tin: '' }, ['group_license_number'], [loc('b', { ein_tin: '' })])).toEqual([]);
  });

  it('previews after saving, copies only the changed fields to the ticked locations', async () => {
    const u = userEvent.setup();
    const onClose = vi.fn();
    await db.locations.bulkAdd([loc('a'), loc('b', { service_city: 'Austin' }), loc('c')]);
    render(<LocationEditor location={loc('a')} onClose={onClose} />);
    await u.type(screen.getByLabelText(/license number/i), 'LIC-9');
    await u.click(screen.getByRole('button', { name: /^Save/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Copy to other locations' });
    expect(within(dialog).getAllByText('LIC-9')).toHaveLength(2);
    await u.click(within(dialog).getByRole('checkbox', { name: 'SAMPLE c' }));
    await u.click(within(dialog).getByRole('button', { name: 'Copy to 1 location' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(await db.locations.get('b')).toMatchObject({ group_license_number: 'LIC-9', service_city: 'Austin', group_name: 'SAMPLE b' });
    expect((await db.locations.get('c'))!.group_license_number ?? '').toBe('');
  });

  it('a confirmed location default survives a backup, and one without the new field still restores', async () => {
    await db.locations.bulkAdd([loc('a', { confirmed_defaults: ['handicap_accessible'] }), loc('b')]);
    const file = await exportBackup('long enough');
    await db.locations.clear();
    await restoreBackup(file, 'long enough', 'replace');
    expect((await db.locations.get('a'))!.confirmed_defaults).toEqual(['handicap_accessible']);
    expect((await db.locations.get('b'))!.confirmed_defaults).toBeUndefined();
  });
});

describe('terminating a provider', () => {
  const live = async () => {
    await loadSampleData();
    await db.enrollments.clear();
    const [a] = await db.assignments.where('provider_id').equals('sample-prov-1').toArray();
    const e = (payer: string, over: object) => ({ ...blankEnrollment('sample-prov-1', a.location_id, payer), ...over });
    await db.enrollments.bulkAdd([e('tmhp', { status: 'Approved' }), e('cigna', { status: 'Submitted' }), e('molina', { status: 'Draft' })]);
  };

  it('lists live enrollments and sets the ticked ones to Termination', async () => {
    const u = userEvent.setup();
    await live();
    render(<ProviderPanel provider={(await db.providers.get('sample-prov-1'))!} locations={await db.locations.toArray()} />);
    await u.click(screen.getByRole('button', { name: 'More' }));
    await u.click(screen.getByRole('button', { name: 'Terminate' }));
    const form = screen.getByRole('form', { name: 'Terminate provider' });
    expect(await within(form).findAllByRole('checkbox')).toHaveLength(2);
    await u.click(within(form).getByRole('checkbox', { name: /Cigna/ }));
    await u.type(within(form).getByLabelText(/Termination reason/), 'Left group');
    await u.click(within(form).getByRole('button', { name: /Terminate SAMPLE-Rivera/ }));
    await waitFor(async () => expect((await db.providers.get('sample-prov-1'))!.status).toBe('Terminated'));
    const rows = Object.fromEntries((await db.enrollments.toArray()).map((e) => [e.payer_id, e]));
    expect(rows.tmhp).toMatchObject({ enrollment_action: 'Termination', termination_reason: 'Left group' });
    expect(rows.cigna.enrollment_action).toBe('Initial');
    expect(rows.molina.enrollment_action).toBe('Initial');
  });

  it('rosters say how many termination requests are left out, and can include just those', async () => {
    const u = userEvent.setup();
    await live();
    await db.enrollments.toCollection().modify((e) => { if (e.payer_id === 'tmhp') e.enrollment_action = 'Termination'; });
    await db.providers.update('sample-prov-1', { status: 'Terminated', termination_date: '2026-12-01' });
    const s = await loadSnapshot();
    expect(leftOutTerminations(s)).toHaveLength(1);
    const mine = (x: typeof s) => joinRows(x, 'tx_medicaid').filter((r) => r.provider.provider_id === 'sample-prov-1');
    expect(mine(withoutTerminated(s))).toHaveLength(0);
    expect(mine(withoutTerminated(s, true)).map((r) => r.enrollment?.payer_id)).toEqual(['tmhp']);
    render(<RosterExport onFix={() => undefined} />);
    expect(await screen.findByText(/1 termination request is left out because the provider or facility is terminated/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Include' }));
    expect(await screen.findByText(/Including 1 termination request/)).toBeInTheDocument();
  });
});

describe('first-run card', () => {
  const card = () => render(<SetupCard onAddLocation={vi.fn()} onImportLocations={vi.fn()} onSample={vi.fn()} onImportPdfs={vi.fn()} onAddProvider={vi.fn()} onImportProviders={vi.fn()} onImportEnrollments={vi.fn()} onImportPayers={vi.fn()} />);

  it('shows in an empty workspace, ticks steps off from real data, hides and comes back', async () => {
    const u = userEvent.setup();
    card();
    await screen.findByRole('region', { name: 'Get started' });
    await waitFor(async () => expect((await db.meta.get('setup_card'))?.value).toBe('open'));
    expect(screen.queryByText('(done)')).toBeNull();
    await db.locations.add(loc('a'));
    expect(await screen.findByText('(done)')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Hide' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Get started' })).toBeNull());
    await setSetupCard('open');
    expect(await screen.findByRole('region', { name: 'Get started' })).toBeInTheDocument();
  });

  it('stays away when there already is data', async () => {
    await db.locations.add(loc('a'));
    card();
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByRole('region', { name: 'Get started' })).toBeNull();
    expect(await db.meta.get('setup_card')).toBeUndefined();
  });
});

it('pruning warns that changes can no longer be reverted, and Keep deletes nothing', async () => {
  const u = userEvent.setup();
  await loadSampleData();
  render(<AuditLogView />);
  const button = await screen.findByRole('button', { name: /^Prune Older/ });
  await u.click(button);
  expect(await screen.findByText(/No entries are older than/)).toBeInTheDocument();
  const first = (await db.audit_log.toCollection().first())!;
  await db.audit_log.put({ ...first, timestamp: '2020-01-01T00:00:00.000Z' });
  const n = await db.audit_log.count();
  await u.click(button);
  const ask = await screen.findByRole('alertdialog', { name: 'Confirm prune' });
  expect(ask).toHaveTextContent('can no longer be reverted');
  await u.click(within(ask).getByRole('button', { name: 'Keep' }));
  expect(await db.audit_log.count()).toBe(n);
  await u.click(button);
  await u.click(await screen.findByRole('button', { name: 'Prune 1' }));
  await waitFor(async () => expect(await db.audit_log.count()).toBe(n - 1));
});
