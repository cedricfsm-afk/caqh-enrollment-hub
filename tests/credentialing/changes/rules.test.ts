import { describe, expect, it } from 'vitest';
import { blankEnrollment, blankLocation, blankProvider } from '../../../src/core/model/factories';
import type { Enrollment, Location, Payer } from '../../../src/core/model/types';
import { CHANGE_KINDS, changeInEdit, changeRows, openChanges, whoToTell } from '../../../src/credentialing/changes/rules';

const payers = ['aetna', 'cigna', 'medicare'].map((id, i) => ({ payer_id: id, name: id, category: 'Commercial', sort_order: i, ...(id === 'cigna' ? { change_days: 10 } : {}) }) as Payer);
const p = { ...blankProvider('p'), legal_last_name: 'SAMPLE-A', legal_first_name: 'B', individual_npi: '1', caqh_id: '9' };
const l: Location = { ...blankLocation('l'), group_name: 'SAMPLE Group', ein_tin: '99', group_npi: '2', service_address_1: '1 Old St', service_phone: '512 555 0100' };
const l2: Location = { ...blankLocation('l2'), ein_tin: '99' };
const en = (loc: string, payer: string, more: Partial<Enrollment>) => ({ ...blankEnrollment('p', loc, payer), ...more });
const approved = { status: 'Approved', effective_date_actual: '2025-01-01' } as const;

describe('changeInEdit', () => {
  it('ignores blanks being filled in, spacing and unrelated fields', () => {
    expect(changeInEdit(l, { ...l, dba_name: 'New DBA', service_fax: '1', service_phone: '(512) 555-0100', clia_number: 'x' })).toBeNull();
  });
  it('lists every change and takes the strictest kind', () => {
    const c = changeInEdit(l, { ...l, service_phone: '713 555 0100', service_address_1: '2 New St' })!;
    expect(c.kind).toBe('address');
    expect(c.what).toContain('1 Old St → 2 New St');
    expect(c.what).toContain('713 555 0100');
  });
  it('sees a new owner, but not the first owner typed in', () => {
    const o = (full_name: string) => ({ id: full_name, full_name, address: '', ownership_pct: '100', interest_type: '', relationship: '', ssn_encrypted: null, ssn_last4: '' });
    expect(changeInEdit(l, { ...l, ownership_interests: [o('SAMPLE X')] })).toBeNull();
    expect(changeInEdit({ ...l, ownership_interests: [o('SAMPLE X')] }, { ...l, ownership_interests: [o('SAMPLE Y')] })).toMatchObject({ kind: 'owner', what: 'Owners: SAMPLE X → SAMPLE Y' });
  });
});

describe('whoToTell', () => {
  const data = { providers: [p], locations: [l, l2], payers, enrollments: [en('l', 'medicare', approved), en('l2', 'cigna', approved), en('l', 'aetna', { status: 'Draft' })] };
  it('gives Medicare 30 or 90 days and other payers their own number', () => {
    expect(whoToTell({ location: l }, 'address', '2026-12-01', data).map((n) => [n.id, n.due])).toEqual([['medicare', '2026-12-31'], ['nppes', '2026-12-31']]);
    expect(whoToTell({ location: l }, 'phone', '2026-12-01', data).find((n) => n.id === 'medicare')!.due).toBe('2027-03-01');
    // A group change also reaches the payers of its other locations.
    expect(whoToTell({ location: l }, 'owner', '2026-12-01', data).map((n) => [n.id, n.due])).toEqual([['cigna', '2026-12-11'], ['medicare', '2026-12-31']]);
  });
  it('covers every location of a provider, and CAQH', () => {
    expect(whoToTell({ provider: p }, 'name', '2026-12-01', data).map((n) => n.id).sort()).toEqual(['caqh', 'cigna', 'medicare', 'nppes']);
    expect(whoToTell({ provider: { ...p, no_caqh: true, caqh_id: '' } }, 'name', '2026-12-01', data).map((n) => n.id)).not.toContain('caqh');
  });
  it('leaves out payers the provider left', () => {
    expect(whoToTell({ provider: p }, 'other', '2026-12-01', { ...data, enrollments: [en('l', 'cigna', { ...approved, enrollment_action: 'Termination' })] }).map((n) => n.id)).toEqual(['caqh']);
  });
});

it('lists the strictest kinds first and puts finished changes last', () => {
  expect(CHANGE_KINDS.map((k) => k.medicare)).toEqual([...CHANGE_KINDS.map((k) => k.medicare)].sort((a, b) => a - b));
  const n = (told_on: string, due: string) => ({ id: due, name: due, due, told_on, reference: '' });
  const c = (id: string, ...notices: ReturnType<typeof n>[]) => ({ id, kind: 'address', what: '', happened_on: '2026-01-01', notices });
  const at = { ...l, changes: [c('done', n('2026-01-02', '2026-01-31')), c('open', n('', '2026-03-01'), n('', '2026-02-01'))] };
  expect(changeRows([], [at]).map((r) => [r.change.id, r.due])).toEqual([['open', '2026-02-01'], ['done', '']]);
  expect(openChanges([{ ...p, status: 'Terminated', changes: at.changes }], [{ ...at, status: 'Terminated' }])).toHaveLength(1);
});
