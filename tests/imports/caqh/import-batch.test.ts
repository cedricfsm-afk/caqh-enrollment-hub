// @vitest-environment node
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../src/core/db/db';
import { upsert } from '../../../src/core/db/repo';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { decryptSsn } from '../../../src/core/crypto/ssn-crypto';
import { applyImport, planImport } from '../../../src/imports/caqh/import-batch';
import { pdfjs } from './parser/pdf-node';
import { collectExpirations } from '../../../src/credentialing/expirations/items';
import { updateStoredDate } from '../../../src/credentialing/expirations/store';

const file = (name: string, as = name) =>
  new File([readFileSync(new URL(`../../fixtures/${name}`, import.meta.url))], as, { type: 'application/pdf' });

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('import passcode');
});

describe('CAQH batch import', () => {
  it('re-import adds new CAQH jobs and keeps the user\'s own', async () => {
    await applyImport(await planImport([file('caqh_proview_sample.pdf')], pdfjs), {});
    const p = (await db.providers.toArray())[0];
    const mine = { id: 'mine', organization: 'SAMPLE Own Entry', role: 'NP', start_date: '2009-01', end_date: '2010-05', gap_explanation: '' };
    await upsert('providers', { ...p, work_history: [{ ...p.work_history[0], role: 'Edited' }, mine] }, 'ui');
    await applyImport(await planImport([file('caqh_proview_sample.pdf')], pdfjs), {});
    const after = (await db.providers.get(p.provider_id))!;
    expect(after.work_history.map((w) => w.role)).toEqual(['Edited', 'NP', '']);
  });

  it('stores the CAQH profile and fills blank job addresses on re-import without changing edits', async () => {
    await applyImport(await planImport([file('caqh_proview_sample.pdf')], pdfjs), {});
    const p = (await db.providers.toArray())[0];
    expect(p.caqh_profile?.home.zip).toBe('79001');
    const [first, second] = p.work_history;
    // Simulate a record imported before addresses were read, with one hand edit.
    await upsert('providers', { ...p, caqh_profile: undefined, work_history: [{ ...first, address_1: '', city: 'Edited City' }, { id: second.id, organization: second.organization, role: '', start_date: second.start_date, end_date: second.end_date, gap_explanation: second.gap_explanation }] }, 'ui');
    await applyImport(await planImport([file('caqh_proview_sample.pdf')], pdfjs), {});
    const after = (await db.providers.get(p.provider_id))!;
    expect(after.caqh_profile?.references[0].name).toBe('Pat Reference');
    expect(after.work_history[0]).toMatchObject({ address_1: '100 Sample Rd', city: 'Edited City' });
    expect(after.work_history[1].reason_left).toBe('new career');
  });

  it('stores all active licenses and the latest + prior policy from a ProView PDF', async () => {
    await applyImport(await planImport([file('caqh_proview_sample.pdf')], pdfjs), {});
    const [p] = await db.providers.toArray();
    expect(p.primary_license_number).toBe('AP90022');
    expect(p.licenses?.map((l) => `${l.type} ${l.number}`)).toEqual(['APN AP90022', 'RN 900111']);
    expect(p.malpractice_policies?.map((m) => m.policy_no)).toEqual(['n/a', 'SMP-1234567']);
    expect(p.work_history.map((w) => `${w.organization} ${w.start_date}-${w.end_date}`)).toEqual([
      'SAMPLE Example Pediatrics PA 2019-07-Present', "SAMPLE Children's Hospital, PLLC 2010-06-2018-08"]);
    expect(new Set(p.work_history.map((w) => w.id)).size).toBe(2);
    // The RN license shows up in expirations, and an inline edit writes back to it.
    const rn = collectExpirations([p], [], [], '2026-12-21').find((i) => i.detail.includes('900111'))!;
    await updateStoredDate(rn, '2032-01-31');
    const after = (await db.providers.get(p.provider_id))!;
    expect(after.licenses?.find((l) => l.number === '900111')?.exp_date).toBe('2032-01-31');
    expect(after.primary_license_exp).toBe('2031-06-30');
  });

  it('creates a new provider with confidences and an encrypted SSN', async () => {
    const plan = await planImport([file('caqh_sample_a.pdf')], pdfjs);
    expect(plan.map((p) => p.kind)).toEqual(['new']);
    await applyImport(plan, {});
    const [p] = await db.providers.toArray();
    expect(p.individual_npi).toBe('1234567893');
    expect(p.field_confidence.individual_npi).toBe('parsed');
    expect(p.caqh_practice_locations).toHaveLength(2);
    expect(p.ssn_last4).toBe('1234');
    expect(await decryptSsn(p.ssn_encrypted!)).toBe('900771234');
    const log = await db.audit_log.toArray();
    expect(log[0]).toMatchObject({ action_type: 'CREATE', source: 'import' });
  });

  it('re-import diffs against the existing provider and protects user edits', async () => {
    await applyImport(await planImport([file('caqh_sample_a.pdf')], pdfjs), {});
    const p = (await db.providers.toArray())[0];
    await upsert('providers', {
      ...p, legal_first_name: 'Mari', primary_license_number: 'S00000',
      field_confidence: { ...p.field_confidence, legal_first_name: 'confirmed' },
    }, 'ui');

    const plan = await planImport([file('caqh_sample_a.pdf', 'again.pdf')], pdfjs);
    expect(plan[0].kind).toBe('update');
    expect(plan[0].providerId).toBe(p.provider_id);
    expect(plan[0].diff).toEqual(expect.arrayContaining([
      { field: 'legal_first_name', current: 'Mari', incoming: 'Marisol', userEdited: true },
      { field: 'primary_license_number', current: 'S00000', incoming: 'S12345', userEdited: false },
    ]));

    await applyImport(plan, {}); // default: only non-user-edited fields
    let after = await db.providers.get(p.provider_id);
    expect(after?.legal_first_name).toBe('Mari');
    expect(after?.primary_license_number).toBe('S12345');
    const last = (await db.audit_log.orderBy('timestamp').toArray()).at(-1)!;
    expect(last.action_type).toBe('PDF_IMPORT_OVERWRITE');

    const plan2 = await planImport([file('caqh_sample_a.pdf', 'third.pdf')], pdfjs);
    await applyImport(plan2, { [plan2[0].id]: ['legal_first_name'] });
    after = await db.providers.get(p.provider_id);
    expect(after?.legal_first_name).toBe('Marisol');
  });

  it('the same provider twice in one batch yields one provider', async () => {
    const plan = await planImport([file('caqh_sample_a.pdf', 'a1.pdf'), file('caqh_sample_a.pdf', 'a2.pdf')], pdfjs);
    expect(plan.map((p) => p.kind)).toEqual(['new', 'update']);
    expect(plan[1].providerId).toBe(plan[0].providerId);
    await applyImport(plan, {});
    expect(await db.providers.count()).toBe(1);
  });

  it('an unreadable file does not block good files', async () => {
    const plan = await planImport([file('caqh_scanned.pdf'), file('caqh_sample_b.pdf'), file('not_caqh.pdf')], pdfjs);
    expect(plan.map((p) => p.kind)).toEqual(['error', 'new', 'error']);
    expect(plan[0].error).toBe('No readable CAQH text found');
    await applyImport(plan, {});
    expect((await db.providers.toArray()).map((p) => p.legal_last_name)).toEqual(['SAMPLE-Patel']);
  });

  it('a corrupt file becomes an error item', async () => {
    const plan = await planImport([new File([new Uint8Array([1, 2, 3])], 'junk.pdf')], pdfjs);
    expect(plan[0]).toMatchObject({ kind: 'error', error: 'No readable CAQH text found' });
  });

  it('a non-PDF file becomes a clear error item', async () => {
    const plan = await planImport([new File(['x'], 'summary.jpg', { type: 'image/jpeg' })], pdfjs);
    expect(plan[0]).toMatchObject({ kind: 'error', error: 'Not a PDF. Save or export the CAQH summary as a PDF and try again.' });
  });
});
