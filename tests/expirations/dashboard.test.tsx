import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/db/db';
import { seedPayers } from '../../src/db/payers';
import { lock, setupPasscode } from '../../src/crypto/keyring';
import { ExpirationsDashboard } from '../../src/expirations/ExpirationsDashboard';
import { loadRenewals } from '../../src/expirations/store';
import { addDays, todayIso } from '../../src/model/dates';
import { loadReadinessIndex } from '../../src/readiness/batch';
import { loadSampleData } from '../../src/sample/sample-data';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await seedPayers();
  await setupPasscode('long enough');
  await loadSampleData();
});

const rows = () => within(screen.getByRole('table', { name: 'Action queue' })).getAllByRole('row').slice(1);

describe('expirations dashboard', () => {
  it('KPI tile filters the action queue', async () => {
    const u = userEvent.setup();
    render(<ExpirationsDashboard onBack={() => {}} />);
    await screen.findByRole('table', { name: 'Action queue' });
    const kpi = within(screen.getByRole('group', { name: 'Expiration windows' })).getByRole('button', { name: /Expired/ });
    expect(kpi).toHaveTextContent('1Expired'); // Okafor's CAQH attestation (130 days ago)
    await u.click(kpi);
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]).toHaveTextContent('CAQH Attestation');
  });

  it('inline edit persists, marks Updated and clears the readiness finding', async () => {
    render(<ExpirationsDashboard onBack={() => {}} />);
    await screen.findByRole('table', { name: 'Action queue' });
    const before = await loadReadinessIndex();
    expect(before.byProvider.get('sample-prov-2')).toBe('BLOCKED');
    const input = screen.getByLabelText(/Okafor.* CAQH Attestation last attested/);
    const fresh = addDays(todayIso(), -1);
    fireEvent.change(input, { target: { value: fresh } });
    await waitFor(async () => expect((await db.providers.get('sample-prov-2'))!.caqh_last_attest_date).toBe(fresh));
    await waitFor(async () => expect((await loadRenewals())['sample-prov-2|caqh_last_attest_date']).toBe('Updated'));
    const after = await loadReadinessIndex();
    const findings = [...after.byEnrollment.entries()].filter(([k]) => k.startsWith('sample-prov-2|')).flatMap(([, r]) => r.findings.map((f) => f.rule));
    expect(findings).not.toContain('caqh.attest.120');
    const log = (await db.audit_log.where('entity_id').equals('sample-prov-2').toArray()).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    expect(log.at(-1)?.changes.map((c) => c.field)).toContain('caqh_last_attest_date');
  });

  it('renewal status persists', async () => {
    const u = userEvent.setup();
    render(<ExpirationsDashboard onBack={() => {}} />);
    await screen.findByRole('table', { name: 'Action queue' });
    await u.selectOptions(screen.getByLabelText(/Okafor.* License renewal status/), 'Requested');
    await waitFor(async () => expect((await loadRenewals())['sample-prov-2|primary_license_exp']).toBe('Requested'));
  });

  it('payer filter narrows to enrolled providers', async () => {
    const u = userEvent.setup();
    render(<ExpirationsDashboard onBack={() => {}} />);
    await screen.findByRole('table', { name: 'Action queue' });
    await u.selectOptions(screen.getByLabelText('Payer'), 'aetna');
    await waitFor(() => expect(rows().every((r) => /Rivera/.test(r.textContent ?? ''))).toBe(true));
  });
});
