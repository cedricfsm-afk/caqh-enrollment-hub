import { loadSnapshot } from '../../../src/core/db/snapshot';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { revertEntry } from '../../../src/credentialing/audit/audit';
import { openMatches } from '../../../src/credentialing/checks/exclusions';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { deleteLocation } from '../../../src/core/db/repo';
import { collectExpirations } from '../../../src/credentialing/expirations/items';
import { joinRows, leftOutTerminations, scopeOptions, withoutTerminated } from '../../../src/forms/roster/roster';
import { blankAssignment, blankEnrollment, blankLocation, blankProvider } from '../../../src/core/model/factories';
import { indexReadiness } from '../../../src/credentialing/readiness/batch';
import { buildReport } from '../../../src/forms/report/status';
import { todayTasks } from '../../../src/credentialing/tasks/items';
import { AssignmentsCard } from '../../../src/screens/provider/AssignmentsCard';
import { FacilityDetails } from '../../../src/screens/facility/FacilityDetails';
import { unlocked } from '../../unlocked';

const TODAY = '2026-12-23';
const place = (id: string, over = {}) => ({ ...blankLocation(id), service_location_name: `SAMPLE ${id}`, ...over });

beforeEach(async () => {
  await unlocked();
  await seedPayers();
  await db.locations.bulkAdd([place('north', { group_license_exp_date: '2026-12-30' }), place('south')]);
  await db.providers.bulkAdd(['p1', 'p2'].map((id) => ({ ...blankProvider(id), legal_last_name: `SAMPLE-${id}`, legal_first_name: 'Test' })));
  await db.assignments.bulkAdd([
    { ...blankAssignment('p1', 'north'), is_primary_location: true }, blankAssignment('p1', 'south'),
    { ...blankAssignment('p2', 'north'), is_primary_location: true },
  ]);
  const e = (p: string, l: string, y: string, over: object) => ({ ...blankEnrollment(p, l, y), date_submitted: '2026-10-01', ...over });
  await db.enrollments.bulkAdd([
    e('p1', 'north', 'tmhp', { status: 'Submitted' }), e('p1', 'south', 'tmhp', { status: 'Submitted' }),
    e('p2', 'north', 'cigna', { status: 'Submitted' }), e('p2', 'north', 'tmhp', { status: 'Draft' }),
  ]);
});

const show = async (id: string) => render(<FacilityDetails location={(await db.locations.get(id))!} />);
const rows = (table: 'assignments' | 'enrollments') => db.table(table).toArray();

describe('terminate a facility', () => {
  it('lists everyone’s live enrollments there, ends the ticked ones, keeps providers active, and can be reactivated', async () => {
    const u = userEvent.setup();
    const v = await show('north');
    await u.click(screen.getByRole('button', { name: 'More' }));
    await u.click(screen.getByRole('button', { name: 'Terminate' }));
    const form = screen.getByRole('form', { name: 'Terminate facility' });
    expect((await within(form).findAllByRole('checkbox')).length).toBe(2);
    await u.click(within(form).getByRole('checkbox', { name: /SAMPLE-p2, Test: Cigna/ }));
    await u.type(within(form).getByLabelText(/Termination reason/), 'Closed');
    await u.click(within(form).getByRole('button', { name: 'Terminate SAMPLE north' }));
    await waitFor(async () => expect((await db.locations.get('north'))!.status).toBe('Terminated'));
    expect(await db.enrollments.get(['p1', 'north', 'tmhp'])).toMatchObject({ enrollment_action: 'Termination', termination_reason: 'Closed' });
    expect((await db.enrollments.get(['p2', 'north', 'cigna']))!.enrollment_action).toBe('Initial');
    expect((await db.enrollments.get(['p1', 'south', 'tmhp']))!.enrollment_action).toBe('Initial');
    expect((await db.providers.get('p1'))!.status ?? 'Active').toBe('Active');
    v.unmount();
    await show('north');
    expect(screen.getByTestId('facility-terminated')).toHaveTextContent('Terminated');
    await u.click(screen.getByRole('button', { name: 'Reactivate' }));
    await waitFor(async () => expect(await db.locations.get('north')).toMatchObject({ status: 'Active', termination_date: '' }));
  });

  it('leaves it out of rosters, Today, Expirations, reports and readiness, except requests to leave a payer', async () => {
    await db.locations.update('north', { status: 'Terminated', termination_date: TODAY, exclusion_checks: [{ id: 'x', checked_on: TODAY, list: 'OIG', file_name: 'f', result: 'Review', matches: [{ who: 'a', name: 'b', date: '', dob: '', npi: '' }] }] as never });
    await db.enrollments.update(['p1', 'north', 'tmhp'], { enrollment_action: 'Termination' });
    const s = await loadSnapshot();
    expect(leftOutTerminations(s).map((e) => e.provider_id)).toEqual(['p1']);
    const places = (x: typeof s) => joinRows(x, 'tx_medicaid', undefined, { unenrolled: true }).map((r) => `${r.provider.provider_id}@${r.location.location_id}`).sort();
    expect(places(withoutTerminated(s))).toEqual(['p1@south']);
    expect(places(withoutTerminated(s, true))).toEqual(['p1@north', 'p1@south']);
    expect(scopeOptions(withoutTerminated(s)).map((o) => o.location.location_id)).toEqual(['south']);
    expect(scopeOptions(withoutTerminated(s, true)).find((o) => o.location.location_id === 'north')!.providers).toHaveLength(1);

    const expirations = collectExpirations(s.providers, s.locations, s.enrollments, TODAY, s.payers);
    expect(expirations.filter((i) => i.location_id === 'north')).toEqual([]);
    const tasks = todayTasks({ ...s, expirations, renewals: {} }, TODAY);
    expect(tasks.map((t) => `${t.provider_id}@${t.location_id}`).sort()).toEqual(['p1@north', 'p1@south']);
    expect(openMatches(s.providers, s.locations)).toEqual([]);
    const report = buildReport({ ...s, items: [] }, { kind: 'provider', id: 'p2' }, { needs: false, notes: false }, TODAY);
    expect(report.sections[0].rows).toEqual([]);
    const r = indexReadiness(s);
    expect(r.byProvider.has('p2')).toBe(false);
    expect(r.byEnrollment.has('p2|north|cigna')).toBe(true);
  });

  it('is offered to a provider only while they are still assigned to it', async () => {
    await db.locations.update('south', { status: 'Terminated' });
    const locations = await db.locations.toArray();
    const v = render(<AssignmentsCard provider={(await db.providers.get('p1'))!} locations={locations} />);
    expect(await screen.findByRole('checkbox', { name: 'SAMPLE south (terminated)' })).toBeChecked();
    v.unmount();
    render(<AssignmentsCard provider={(await db.providers.get('p2'))!} locations={locations} />);
    expect(await screen.findByRole('checkbox', { name: 'SAMPLE north' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /south/ })).toBeNull();
  });
});

describe('delete a facility', () => {
  it('asks first with what goes, keeps the providers, moves primary on, and one revert brings all back', async () => {
    const u = userEvent.setup();
    const before = { a: await rows('assignments'), e: await rows('enrollments'), l: await db.locations.get('north') };
    await show('north');
    await u.click(screen.getByRole('button', { name: 'More' }));
    await u.click(screen.getByRole('button', { name: 'Delete' }));
    const dlg = screen.getByRole('dialog', { name: 'Delete facility' });
    expect(await within(dlg).findByText(/takes 2 providers off it and deletes 3 payer enrollments/)).toBeInTheDocument();
    expect(await db.locations.count()).toBe(2);
    await u.click(within(dlg).getByRole('button', { name: 'Delete facility' }));
    await waitFor(async () => expect(await db.locations.get('north')).toBeUndefined());
    expect(await db.providers.count()).toBe(2);
    expect(await rows('assignments')).toEqual([expect.objectContaining({ provider_id: 'p1', location_id: 'south', is_primary_location: true })]);
    expect(await rows('enrollments')).toHaveLength(1);

    const entry = (await db.audit_log.toArray()).find((x) => x.action_type === 'DELETE' && x.entity_type === 'locations')!;
    expect((await revertEntry(entry.log_id)).ok).toBe(true);
    expect(await db.locations.get('north')).toEqual(before.l);
    expect(await rows('assignments')).toEqual(before.a);
    expect(await rows('enrollments')).toEqual(before.e);
  });

  it('reverting one facility leaves another deleted one alone', async () => {
    await deleteLocation('south');
    await deleteLocation('north');
    const entry = (await db.audit_log.toArray()).find((x) => x.entity_type === 'locations' && x.entity_id === 'south' && x.action_type === 'DELETE')!;
    await revertEntry(entry.log_id);
    expect((await db.locations.toArray()).map((l) => l.location_id)).toEqual(['south']);
    expect((await rows('assignments')).map((a) => a.location_id)).toEqual(['south']);
  });
});
