import { describe, expect, it } from 'vitest';
import { setupPasscode } from '../../src/core/crypto/keyring';
import { db } from '../../src/core/db/db';
import { seedPayers } from '../../src/core/db/payers';
import { loadSampleData } from '../../src/sample/sample-data';
import { loadStatus } from '../../src/team/build-status';
import { makeInvite, newIdentity, openStatus, readInvite, sealStatus, type StatusPayload } from '../../src/team/status-file';

const status: StatusPayload = {
  v: 1, member_id: 'm1', made_at: '2026-12-23T10:00:00.000Z', as_of: '2026-12-23', providers: 2, with_payer: 1,
  tasks: [{ type: 'Follow up', due: '2026-12-20', when: 'now', who: 'SAMPLE-A, B', what: 'Aetna', where: 'SAMPLE Clinic', why: 'Follow-up 3 days late', waiting: 12 }],
  missing: [{ who: 'SAMPLE-A, B', docs: ['W-9'] }],
};

describe('invite code', () => {
  it('survives line breaks and other alphabets, and says no to a cut-off one', async () => {
    const i = { member_id: 'm1', name: 'Añá Sample', hq: (await newIdentity()).publicKey };
    const code = makeInvite(i);
    expect(await readInvite(` ${code.slice(0, 60)}\n${code.slice(60)} \r\n`)).toEqual(i);
    expect(await readInvite(code.slice(0, -20))).toBeNull();
    expect(await readInvite('hello')).toBeNull();
    expect(await readInvite(makeInvite({ ...i, hq: 'AAAA' }))).toBeNull();
  });
});

describe('status file', () => {
  it('opens only in the HQ it was made for', async () => {
    const mine = await newIdentity(), other = await newIdentity();
    const file = await sealStatus(status, mine.publicKey);
    expect(file).not.toContain('SAMPLE');
    expect(await openStatus(file, mine)).toEqual({ ok: true, status });
    expect(await openStatus(file, other)).toEqual({ ok: false, error: 'locked' });
    const f = JSON.parse(file);
    expect(await openStatus(JSON.stringify({ ...f, ct: `AAAA${f.ct.slice(4)}` }), mine)).toEqual({ ok: false, error: 'locked' });
    expect(await openStatus(JSON.stringify({ ...f, v: 2 }), mine)).toEqual({ ok: false, error: 'newer' });
    for (const bad of ['', 'null', '[]', '{"format":"x"}']) expect(await openStatus(bad, mine)).toEqual({ ok: false, error: 'not_status' });
  });

  it('drops odd values instead of breaking the screen', async () => {
    const mine = await newIdentity();
    const odd = { ...status, providers: 'x', tasks: [null, { type: 'Nope' }, { type: 'Follow up', due: 'soon', who: 5 }], missing: 'x' } as unknown as StatusPayload;
    const r = await openStatus(await sealStatus(odd, mine.publicKey), mine);
    expect(r).toMatchObject({ ok: true, status: { providers: 0, missing: [], tasks: [{ due: '', who: '', waiting: null }] } });
  });
});

describe('what goes in the file', () => {
  it('holds names and work, and none of the private numbers', async () => {
    await setupPasscode('sample pass');
    await seedPayers();
    await loadSampleData();
    // Everything is about to lapse, so every kind of credential is in the file.
    const soon = '2026-01-01';
    await db.providers.toCollection().modify((p) => {
      p.primary_license_exp = soon; p.dea_exp = soon; p.dea_number = 'XD1234563'; p.malpractice_exp = soon; p.malpractice_policy_no = 'POLICY-77'; p.caqh_last_attest_date = '2025-01-01';
      p.dob = '1970-03-04';
    });
    await db.locations.toCollection().modify((l) => { l.group_license_exp_date = soon; });
    await db.enrollments.toCollection().modify((e) => { e.follow_ups = [{ id: 'f', date: soon, method: 'Phone', note: 'SECRET NOTE' } as never]; });
    const s = await loadStatus('m1');
    const text = JSON.stringify(s);
    expect(s.providers).toBeGreaterThan(0);
    expect(s.tasks.filter((t) => t.type === 'Expiring credential').length).toBeGreaterThan(4);
    const [providers, locations] = [await db.providers.toArray(), await db.locations.toArray()];
    const secret = [
      ...providers.flatMap((p) => [p.individual_npi, p.caqh_id, p.primary_license_number, p.dea_number, p.dob, p.malpractice_policy_no, p.ssn_encrypted]),
      ...locations.flatMap((l) => [l.group_npi, l.ein_tin, l.group_license_number, l.group_malpractice_policy_no]), 'SECRET NOTE',
    ].filter((v): v is string => typeof v === 'string' && v.length > 0);
    expect(secret.length).toBeGreaterThan(15);
    for (const v of secret) expect(text).not.toContain(v);
    expect(text).toContain(providers.find((p) => s.tasks.some((t) => t.who.startsWith(p.legal_last_name)))!.legal_last_name);
  });
});
