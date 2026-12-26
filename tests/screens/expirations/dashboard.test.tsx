import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { ExpirationsDashboard } from '../../../src/screens/expirations/ExpirationsDashboard';
import { loadRenewals } from '../../../src/credentialing/expirations/store';
import { addDays, fmtDate, todayIso } from '../../../src/core/model/dates';
import { loadReadinessIndex } from '../../../src/credentialing/readiness/batch';
import { loadSampleData } from '../../../src/sample/sample-data';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('long enough');
  await seedPayers();
  await loadSampleData();
});

const rows = () => within(screen.getByRole('table', { name: 'Action queue' })).getAllByRole('row').slice(1);

describe('expirations dashboard', () => {
  it('KPI tile filters the action queue', async () => {
    const u = userEvent.setup();
    render(<ExpirationsDashboard />);
    await screen.findByRole('table', { name: 'Action queue' });
    const kpi = within(screen.getByRole('group', { name: 'Expiration windows' })).getByRole('button', { name: /Expired/ });
    expect(kpi).toHaveTextContent('1Expired'); // Okafor's CAQH attestation (130 days ago)
    await u.click(kpi);
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]).toHaveTextContent('CAQH Attestation');
  });

  it('inline edit persists, marks Updated and clears the readiness finding', async () => {
    render(<ExpirationsDashboard />);
    await screen.findByRole('table', { name: 'Action queue' });
    const before = await loadReadinessIndex();
    expect(before.byProvider.get('sample-prov-2')).toBe('BLOCKED');
    const input = screen.getByLabelText(/Okafor.* CAQH Attestation last attested/);
    const fresh = addDays(todayIso(), -1);
    fireEvent.change(input, { target: { value: fmtDate(fresh) } });
    fireEvent.blur(input);
    await waitFor(async () => expect((await db.providers.get('sample-prov-2'))!.caqh_last_attest_date).toBe(fresh));
    await waitFor(async () => expect((await loadRenewals())['sample-prov-2|caqh_last_attest_date']).toBe('Updated'));
    const after = await loadReadinessIndex();
    const findings = [...after.byEnrollment.entries()].filter(([k]) => k.startsWith('sample-prov-2|')).flatMap(([, r]) => r.findings.map((f) => f.rule));
    expect(findings).not.toContain('caqh.attest.120');
    const log = (await db.audit_log.filter((e) => e.entity_id === 'sample-prov-2').toArray()).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    expect(log.at(-1)?.changes.map((c) => c.field)).toContain('caqh_last_attest_date');
  });

  it('renewal status persists', async () => {
    const u = userEvent.setup();
    render(<ExpirationsDashboard />);
    await screen.findByRole('table', { name: 'Action queue' });
    await u.selectOptions(screen.getByLabelText(/Okafor.* License renewal status/), 'Requested');
    await waitFor(async () => expect((await loadRenewals())['sample-prov-2|primary_license_exp']).toBe('Requested'));
  });

  it('payer filter narrows to enrolled providers and their location', async () => {
    const u = userEvent.setup();
    render(<ExpirationsDashboard />);
    await screen.findByRole('table', { name: 'Action queue' });
    await u.selectOptions(screen.getByLabelText('Payer'), 'aetna');
    await waitFor(() => expect(rows().every((r) => /Rivera|North Austin/.test(r.textContent ?? ''))).toBe(true));
  });

  it('credential types are picked from one drop-down', async () => {
    const u = userEvent.setup();
    render(<ExpirationsDashboard />);
    await screen.findByRole('table', { name: 'Action queue' });
    await u.click(screen.getByRole('button', { name: 'Credential type: All' }));
    await u.click(screen.getByRole('checkbox', { name: 'DEA' }));
    await waitFor(() => expect(rows().every((r) => /DEA/.test(r.textContent ?? ''))).toBe(true));
    await u.click(screen.getByRole('button', { name: 'Show all types' }));
    expect(screen.getByRole('button', { name: 'Credential type: All' })).toBeInTheDocument();
  });

  it('Missing Docs lists what payers need, and Mark on file clears the row and is logged', async () => {
    const u = userEvent.setup();
    render(<ExpirationsDashboard />);
    await screen.findByRole('table', { name: 'Action queue' });
    const card = () => within(screen.getByRole('group', { name: 'Expiration windows' })).getByRole('button', { name: /Missing Docs/ });
    const count = Number(card().querySelector('.n')!.textContent);
    expect(count).toBeGreaterThan(0);
    await u.click(card());
    await waitFor(() => expect(rows()).toHaveLength(count));
    expect(screen.queryByLabelText(/expires$/)).toBeNull();
    const row = rows().find((r) => /Houston.*EFT \/ Voided Check/.test(r.textContent ?? ''))!;
    expect(row).toHaveTextContent('Medicare, Superior');
    await u.click(within(row).getByRole('button', { name: /^Mark EFT/ }));
    await waitFor(() => expect(rows()).toHaveLength(count - 1));
    expect(await screen.findByRole('status')).toHaveTextContent('Marked EFT / Voided Check on file');
    expect((await db.locations.get('sample-loc-2'))!.documents.find((d) => d.doc_type === 'EFT / Voided Check')).toMatchObject({ file_present: true, verified_at: todayIso() });
    expect((await db.audit_log.filter((e) => e.entity_id === 'sample-loc-2').toArray()).some((e) => e.action_type === 'UPDATE')).toBe(true);
  });

  it('a group license date can be edited in the queue', async () => {
    render(<ExpirationsDashboard />);
    const input = await screen.findByLabelText('SAMPLE Lone Star – North Austin License expires');
    const soon = addDays(todayIso(), 20);
    fireEvent.change(input, { target: { value: fmtDate(soon) } });
    fireEvent.blur(input);
    await waitFor(async () => expect((await db.locations.get('sample-loc-1'))!.group_license_exp_date).toBe(soon));
  });
});
