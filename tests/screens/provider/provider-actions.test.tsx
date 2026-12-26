import { loadSnapshot } from '../../../src/core/db/snapshot';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { deleteProvider } from '../../../src/core/db/repo';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { decryptSsn } from '../../../src/core/crypto/ssn-crypto';
import { revertEntry } from '../../../src/credentialing/audit/audit';
import { joinRows, withoutTerminated } from '../../../src/forms/roster/roster';
import { loadSampleData } from '../../../src/sample/sample-data';
import { ProviderPanel } from '../../../src/screens/provider/ProviderPanel';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('long enough');
  await seedPayers();
  await loadSampleData();
});

const panel = async (id: string) => {
  const p = (await db.providers.get(id))!;
  const ls = await db.locations.toArray();
  return render(<ProviderPanel provider={p} locations={ls} />);
};

describe('terminate and delete', () => {
  it('Terminate sets status and an MM-DD-YYYY date; rosters leave the provider out unless included', async () => {
    const u = userEvent.setup();
    await panel('sample-prov-1');
    await u.click(screen.getByRole('button', { name: 'More' }));
    await u.click(screen.getByRole('button', { name: 'Terminate' }));
    const form = screen.getByRole('form', { name: 'Terminate provider' });
    const box = within(form).getByLabelText('Termination date');
    await u.clear(box);
    await u.type(box, '12-15-2026');
    await u.tab();
    await u.click(within(form).getByRole('button', { name: /Terminate SAMPLE-Rivera/ }));
    await waitFor(async () => expect(await db.providers.get('sample-prov-1')).toMatchObject({ status: 'Terminated', termination_date: '2026-12-15' }));
    const s = await loadSnapshot();
    expect(joinRows(s, 'tx_medicaid').some((r) => r.provider.provider_id === 'sample-prov-1')).toBe(true);
    expect(joinRows(withoutTerminated(s), 'tx_medicaid').some((r) => r.provider.provider_id === 'sample-prov-1')).toBe(false);
  });

  it('Delete asks first, removes provider + assignments + enrollments, and one revert brings all back with the SSN', async () => {
    const u = userEvent.setup();
    await panel('sample-prov-3');
    const before = { a: await db.assignments.where('provider_id').equals('sample-prov-3').count(), e: await db.enrollments.where('provider_id').equals('sample-prov-3').count() };
    expect(before.a).toBe(2);
    await u.click(screen.getByRole('button', { name: 'More' }));
    await u.click(screen.getByRole('button', { name: 'Delete' }));
    const dlg = screen.getByRole('dialog', { name: 'Delete provider' });
    expect(await db.providers.get('sample-prov-3')).toBeTruthy();
    await u.click(within(dlg).getByRole('button', { name: 'Delete permanently' }));
    await waitFor(async () => expect(await db.providers.get('sample-prov-3')).toBeUndefined());
    expect(await db.assignments.where('provider_id').equals('sample-prov-3').count()).toBe(0);
    expect(await db.enrollments.where('provider_id').equals('sample-prov-3').count()).toBe(0);
    const entry = (await db.audit_log.toArray()).find((x) => x.action_type === 'DELETE' && x.entity_type === 'providers')!;
    const r = await revertEntry(entry.log_id);
    expect(r.ok).toBe(true);
    const back = (await db.providers.get('sample-prov-3'))!;
    expect(await decryptSsn(back.ssn_encrypted!)).toBe('900556666');
    expect(await db.assignments.where('provider_id').equals('sample-prov-3').count()).toBe(before.a);
    expect(await db.enrollments.where('provider_id').equals('sample-prov-3').count()).toBe(before.e);
  });

  it('deleteProvider leaves other providers alone', async () => {
    await deleteProvider('sample-prov-1');
    expect(await db.providers.count()).toBe(2);
    expect(await db.assignments.where('provider_id').equals('sample-prov-3').count()).toBe(2);
  });
});

describe('provider lists and NPI helper', () => {
  it('NPI Registry is a plain new-tab link with no provider data in it', async () => {
    await panel('sample-prov-1');
    const a = screen.getByRole('link', { name: /Lookup NPI Registry/ });
    expect(a).toHaveAttribute('href', 'https://npiregistry.cms.hhs.gov/search');
    expect(a).toHaveAttribute('target', '_blank');
    expect(a.getAttribute('rel')).toContain('noopener');
  });

  it('taxonomy marked primary updates the primary taxonomy; hospital NPI/EIN keep digits only', async () => {
    const u = userEvent.setup();
    const { unmount } = await panel('sample-prov-1');
    await u.click(screen.getByRole('button', { name: 'Add taxonomy' }));
    unmount();
    await panel('sample-prov-1');
    await u.type(screen.getByLabelText('Taxonomy code 1'), '207q00000x');
    await u.tab();
    await waitFor(async () => expect((await db.providers.get('sample-prov-1'))!.taxonomy_primary).toBe('207Q00000X'));
    const p = (await db.providers.get('sample-prov-1'))!;
    expect(p.taxonomies).toEqual([expect.objectContaining({ code: '207Q00000X', primary: true })]);

    const v = await panel('sample-prov-1');
    await u.click(within(v.container).getByRole('button', { name: 'Add hospital' }));
    const d = within(screen.getByRole('dialog', { name: 'Add hospital' }));
    await u.type(d.getByLabelText(/Hospital name/), 'SAMPLE General');
    await u.type(d.getByLabelText('Hospital NPI'), '1234-567-893');
    await u.type(d.getByLabelText('Hospital EIN'), '99-0000001');
    await u.click(d.getByRole('button', { name: 'Save hospital' }));
    await waitFor(async () => expect((await db.providers.get('sample-prov-1'))!.hospital_privileges![0]).toMatchObject({ id: expect.stringMatching(/./), hospital_npi: '1234567893', hospital_ein: '990000001' }));
  });
});
