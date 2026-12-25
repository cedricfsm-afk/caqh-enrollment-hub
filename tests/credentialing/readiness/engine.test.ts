import { describe, expect, it } from 'vitest';
import { blankLocation, blankProvider } from '../../../src/core/model/factories';
import type { DocItem, Location, Payer, Provider } from '../../../src/core/model/types';
import { SEED_PAYERS } from '../../../src/core/db/payers';
import { evaluateReadiness, workGaps } from '../../../src/credentialing/readiness/engine';
import { isPoBox, normalizeAddress, hygieneFindings } from '../../../src/credentialing/readiness/hygiene';
import { addDays } from '../../../src/core/model/dates';

const TODAY = '2026-06-15';
const doc = (doc_type: string, expires_on: string | null = null): DocItem => ({ doc_type, file_present: true, expires_on, verified_at: null });
const payer = (id: string): Payer => SEED_PAYERS.find((p) => p.payer_id === id)!;
const custom: Payer = { payer_id: 'custom-x', name: 'Custom', category: '', preset: 'commercial', is_custom: true, sort_order: 99 };

/** A fully clean synthetic provider + location: READY for every payer. */
function clean(): { p: Provider; l: Location } {
  const p: Provider = {
    ...blankProvider('p1'), legal_last_name: 'SAMPLE-Test', legal_first_name: 'Ana', dob: '1980-01-01',
    individual_npi: '1987654328', caqh_id: '90000009', caqh_last_attest_date: addDays(TODAY, -30),
    primary_license_number: 'S1', primary_license_effective: '2010-01-01', primary_license_exp: addDays(TODAY, 365),
    dea_number: 'FT1234567', dea_exp: addDays(TODAY, 365), dea_tx_address_match: 'Yes',
    malpractice_exp: addDays(TODAY, 365), adverse_action_disclosed: 'No', pecos_enrolled: 'Yes', pcp_or_specialist: 'PCP',
    work_history: [{ id: 'w1', organization: 'SAMPLE Clinic', role: 'MD', start_date: '2010-01', end_date: 'Present', gap_explanation: '' }],
    documents: ['Malpractice COI', 'State License', 'OIG/SAM Check', 'CV', 'State CSR', 'Board Cert', 'Signed Attestation'].map((t) => doc(t)),
  };
  const l: Location = {
    ...blankLocation('l1'), group_name: 'SAMPLE Group', group_npi: '1333444556', ein_tin: '99-1234567',
    service_address_1: '1200 Example Parkway', service_city: 'Austin', service_state: 'TX', service_zip: '78758',
    billing_address_same: 'Yes', billing_address_1: '1200 Example Pkwy.', billing_city: 'Austin', billing_state: 'TX', billing_zip: '78758-1234',
    documents: ['W-9', 'IRS CP-575/147C', 'EFT / Voided Check', '5%+ Ownership Disclosure'].map((t) => doc(t)),
  };
  return { p, l };
}
const rules = (p: Provider, l: Location, id: string | Payer) =>
  evaluateReadiness(p, l, typeof id === 'string' ? payer(id) : id, { today: TODAY }).findings.map((f) => `${f.severity}:${f.rule}`);

describe('clean record', () => {
  it('is READY for all 14 payers and a custom payer', () => {
    const { p, l } = clean();
    for (const y of [...SEED_PAYERS, custom]) expect(evaluateReadiness(p, l, y, { today: TODAY }), y.payer_id).toEqual({ status: 'READY', findings: [] });
  });
});

describe('data hygiene', () => {
  it('NPI: blank or bad Luhn blocks; same individual and group warns', () => {
    const { p, l } = clean();
    expect(rules({ ...p, individual_npi: '' }, l, 'aetna')).toContain('BLOCKER:npi.individual.blank');
    expect(rules({ ...p, individual_npi: '1987654321' }, l, 'aetna')).toContain('BLOCKER:npi.individual.invalid');
    expect(rules(p, { ...l, group_npi: '12345' }, 'aetna')).toContain('BLOCKER:npi.group.invalid');
    expect(rules(p, { ...l, group_npi: '' }, 'aetna')).toContain('BLOCKER:npi.group.blank');
    expect(rules(p, { ...l, group_npi: p.individual_npi }, 'aetna')).toContain('WARN:npi.same');
  });
  it('PO Box service address blocks', () => {
    for (const a of ['PO Box 12', 'P.O. Box 9', 'p o box 1', 'Post Office Box 4', 'POB 77', 'POBox 3']) expect(isPoBox(a), a).toBe(true);
    for (const a of ['1200 Example Pkwy', '50 Boxwood Ln', '12 Poboy Plaza']) expect(isPoBox(a), a).toBe(false);
    const { p, l } = clean();
    expect(rules(p, { ...l, service_address_1: 'PO Box 9000' }, 'aetna')).toContain('BLOCKER:addr.service.pobox');
  });
  it('billing "same" but different address warns; normalization ignores punctuation and suffix spelling', () => {
    expect(normalizeAddress('1200 Example Parkway, Suite #210')).toBe('1200 EXAMPLE PKWY STE STE 210');
    const { p, l } = clean();
    expect(rules(p, l, 'aetna')).not.toContain('WARN:addr.billing.mismatch');
    expect(rules(p, { ...l, billing_address_1: '400 Billing Ln' }, 'aetna')).toContain('WARN:addr.billing.mismatch');
    expect(rules(p, { ...l, billing_address_same: 'No', billing_address_1: '400 Billing Ln' }, 'aetna')).not.toContain('WARN:addr.billing.mismatch');
  });
  it('CAQH practice address must match the assigned location', () => {
    const { p, l } = clean();
    const caqh = (address_1: string) => [{ name: 'x', address_1, address_2: '', city: 'Austin', state: 'TX', zip: '78758', phone: '' }];
    expect(rules({ ...p, caqh_practice_locations: caqh('1200 EXAMPLE PKWY') }, l, 'aetna')).not.toContain('WARN:addr.caqh.mismatch');
    expect(rules({ ...p, caqh_practice_locations: caqh('99 Other St') }, l, 'aetna')).toContain('WARN:addr.caqh.mismatch');
  });
  it('bad state, bad ZIP and inverted dates warn', () => {
    const { p, l } = clean();
    const f = hygieneFindings(
      { ...p, primary_license_effective: '2030-01-01', work_history: [{ id: 'w', organization: 'X', role: '', start_date: '2020-05', end_date: '2019-01', gap_explanation: '' }] },
      { ...l, service_state: 'Texas', service_zip: '7875', payto_zip: '78701' }, TODAY).map((x) => x.rule);
    expect(f).toEqual(expect.arrayContaining(['addr.service.state', 'addr.service.zip', 'date.license.inverted', 'date.work.inverted.w']));
    expect(f).not.toContain('addr.pay-to.zip');
  });
});

describe('global rules', () => {
  it('license: expired / ≤30 days block, 31–60 warns', () => {
    const { p, l } = clean();
    expect(rules({ ...p, primary_license_exp: addDays(TODAY, -1) }, l, 'aetna')).toContain('BLOCKER:license.exp.expired');
    expect(rules({ ...p, primary_license_exp: addDays(TODAY, 30) }, l, 'aetna')).toContain('BLOCKER:license.exp.30');
    expect(rules({ ...p, primary_license_exp: addDays(TODAY, 31) }, l, 'aetna')).toContain('WARN:license.exp.60');
    expect(rules({ ...p, primary_license_exp: addDays(TODAY, 61) }, l, 'aetna')).toEqual([]);
  });
  it('DEA and malpractice: expired blocks, ≤30 days warns; DEA "Exempt" is skipped', () => {
    const { p, l } = clean();
    expect(rules({ ...p, dea_exp: addDays(TODAY, -1) }, l, 'aetna')).toContain('BLOCKER:dea.exp.expired');
    expect(rules({ ...p, dea_exp: addDays(TODAY, 10) }, l, 'aetna')).toContain('WARN:dea.exp.30');
    expect(rules({ ...p, dea_number: 'Exempt', dea_exp: '' }, l, 'aetna')).toEqual([]);
    expect(rules({ ...p, malpractice_exp: addDays(TODAY, -5) }, l, 'aetna')).toContain('BLOCKER:malpractice.exp.expired');
    expect(rules({ ...p, malpractice_exp: addDays(TODAY, 5) }, l, 'aetna')).toContain('WARN:malpractice.exp.30');
  });
  it('CAQH attestation older than 120 days warns', () => {
    const { p, l } = clean();
    expect(rules({ ...p, caqh_last_attest_date: addDays(TODAY, -120) }, l, 'aetna')).toEqual([]);
    expect(rules({ ...p, caqh_last_attest_date: addDays(TODAY, -121) }, l, 'aetna')).toContain('WARN:caqh.attest.120');
  });
  it('work gap over 6 months without explanation blocks', () => {
    const { p } = clean();
    const wh = (gap = '') => [
      { id: 'a', organization: 'A', role: '', start_date: '2010-01', end_date: '2015-03', gap_explanation: '' },
      { id: 'b', organization: 'B', role: '', start_date: '2015-11', end_date: 'Present', gap_explanation: gap },
    ];
    expect(workGaps({ ...p, work_history: wh() }, TODAY)).toEqual([{ from: '2015-03', to: '2015-11', months: 7 }]);
    expect(workGaps({ ...p, work_history: wh('Family leave') }, TODAY)).toEqual([]);
    // Exactly 6 months (2015-04 … 2015-09) is allowed.
    expect(workGaps({ ...p, work_history: [wh()[0], { ...wh()[1], start_date: '2015-10' }] }, TODAY)).toEqual([]);
    // Overlapping jobs don't create a gap.
    expect(workGaps({ ...p, work_history: [...wh(), { id: 'c', organization: 'C', role: '', start_date: '2014-01', end_date: '2016-01', gap_explanation: '' }] }, TODAY)).toEqual([]);
    // No current job for over 6 months.
    expect(workGaps({ ...p, work_history: [{ ...wh()[0], end_date: '2025-11' }] }, TODAY)).toEqual([{ from: '2025-11', to: 'today', months: 7 }]);
  });
});

describe('payer rule sets', () => {
  it('TMHP / TX MCOs: group docs and DEA address block; EFT is a missing doc', () => {
    const { p, l } = clean();
    const bare = { ...l, documents: [] };
    for (const id of ['tmhp', 'superior', 'molina', 'amerigroup']) {
      expect(rules({ ...p, dea_tx_address_match: 'No' }, bare, id)).toEqual(expect.arrayContaining([
        'BLOCKER:doc.IRS CP-575/147C', 'BLOCKER:doc.W-9', 'BLOCKER:doc.5%+ Ownership Disclosure', 'BLOCKER:dea.tx.address', 'MISSING_DOC:doc.EFT / Voided Check',
      ]));
    }
    expect(rules(p, bare, 'aetna')).toEqual([]);
  });
  it('Medicare: blank IDs / unanswered adverse action block; PTAN warns on reassignment', () => {
    const { p, l } = clean();
    const r = rules({ ...p, dob: '', adverse_action_disclosed: '' }, { ...l, ein_tin: '', documents: [] }, 'medicare');
    expect(r).toEqual(expect.arrayContaining(['BLOCKER:medicare.Date of birth', 'BLOCKER:medicare.EIN / TIN', 'BLOCKER:medicare.adverse', 'MISSING_DOC:doc.EFT / Voided Check']));
    expect(rules({ ...p, documents: [] }, l, 'medicare')).toContain('MISSING_DOC:doc.OIG/SAM Check');
    const reassign = evaluateReadiness(p, l, payer('medicare'), { today: TODAY, enrollment: { enrollment_action: 'Reassignment' } as never });
    expect(reassign.findings.map((f) => f.rule)).toContain('medicare.ptan');
    expect(rules(p, l, 'medicare')).toEqual([]);
  });
  it('TriWest / TRICARE: missing or expired COI blocks; CV, CSR, board cert, attestation are missing docs', () => {
    const { p, l } = clean();
    for (const id of ['triwest', 'tricare']) {
      expect(rules({ ...p, documents: [] }, l, id)).toEqual(expect.arrayContaining([
        'BLOCKER:doc.Malpractice COI', 'MISSING_DOC:doc.CV', 'MISSING_DOC:doc.State CSR', 'MISSING_DOC:doc.Board Cert', 'MISSING_DOC:doc.Signed Attestation',
      ]));
      const expired = p.documents.map((d) => (d.doc_type === 'Malpractice COI' ? { ...d, expires_on: addDays(TODAY, -1) } : d));
      expect(rules({ ...p, documents: expired }, l, id)).toContain('BLOCKER:doc.Malpractice COI');
    }
  });
  it('WellMed: PECOS must be Yes; PCP blank and 90-day attestation warn', () => {
    const { p, l } = clean();
    const r = evaluateReadiness({ ...p, pecos_enrolled: 'No', pcp_or_specialist: '', caqh_last_attest_date: addDays(TODAY, -100) }, l, payer('wellmed'), { today: TODAY });
    expect(r.status).toBe('BLOCKED');
    expect(r.findings.map((f) => f.rule)).toEqual(expect.arrayContaining(['wellmed.pecos', 'wellmed.pcp', 'wellmed.attest.90']));
    expect(rules({ ...p, documents: [] }, { ...l, documents: [] }, 'wellmed')).toEqual(expect.arrayContaining([
      'MISSING_DOC:doc.W-9', 'MISSING_DOC:doc.Malpractice COI', 'MISSING_DOC:doc.State License', 'MISSING_DOC:doc.OIG/SAM Check',
    ]));
  });
  it('custom payers get global rules only; MISSING_DOC alone rolls up to WARN; blockers sort first', () => {
    const { p, l } = clean();
    expect(rules({ ...p, documents: [] }, { ...l, documents: [] }, custom)).toEqual([]);
    expect(evaluateReadiness({ ...p, documents: p.documents.filter((d) => d.doc_type !== 'CV') }, l, payer('triwest'), { today: TODAY }).status).toBe('WARN');
    const r = evaluateReadiness({ ...p, caqh_last_attest_date: addDays(TODAY, -200), primary_license_exp: addDays(TODAY, -1) }, l, payer('aetna'), { today: TODAY });
    expect(r.findings[0].severity).toBe('BLOCKER');
  });
});
