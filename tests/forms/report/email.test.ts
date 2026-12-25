import { describe, expect, it } from 'vitest';
import { blankEnrollment, blankLocation, blankProvider } from '../../../src/core/model/factories';
import type { Payer } from '../../../src/core/model/types';
import { emailBlocks, emailHtml, emailSubject, emailText, recipients } from '../../../src/forms/report/email';
import { buildReport } from '../../../src/forms/report/status';
import { collectExpirations } from '../../../src/credentialing/expirations/items';

const T = '2026-12-23';
const p = { ...blankProvider('p'), legal_last_name: 'SAMPLE-Rivera', legal_first_name: 'Alicia', degree: 'MD', primary_license_state: 'TX', primary_license_number: 'LIC777', primary_license_exp: '2027-01-10' };
const l = { ...blankLocation('l'), service_location_name: 'SAMPLE Clinic & Co <1>', office_manager_name: 'SAMPLE Olive', office_manager_email: 'olive@example.invalid', cred_contact_name: 'SAMPLE Casey' };
const payers = [{ payer_id: 'aetna', name: 'Aetna', category: 'Commercial', sort_order: 1 }] as Payer[];
const e = { ...blankEnrollment('p', 'l', 'aetna'), status: 'Submitted' as const, date_submitted: '2026-12-01' };
const r = buildReport({ providers: [p], locations: [l], enrollments: [e], payers, items: collectExpirations([p], [l], [e], T, payers) }, { kind: 'location', id: 'l' }, { needs: true, notes: false }, T);

describe('email report', () => {
  it('full: greeting, table without the repeated location or empty columns, and what is needed', () => {
    const b = emailBlocks(r, 'full', 'Olive', true);
    expect(b[0]).toEqual({ kind: 'p', text: 'Hello Olive,' });
    expect(b.find((x) => x.kind === 'table')).toEqual({ kind: 'table', head: ['Payer', 'Request', 'Status', 'Submitted'], rows: [['Aetna', 'Initial', 'Submitted', '12-01-2026']] });
    expect(emailText(b)).toContain('- Aetna: Request Initial; Status Submitted; Submitted 12-01-2026');
    expect(emailText(b)).toContain('- TX License: expires 01-10-2027');
    expect(emailText(b)).not.toContain('LIC777');
    expect(emailSubject(r, 'full')).toBe('Enrollment status for SAMPLE Clinic & Co <1>, 12-23-2026');
  });

  it('follow-up: only what is needed, no table', () => {
    const b = emailBlocks(r, 'needs', '', true);
    expect(b[0]).toEqual({ kind: 'p', text: 'Hello,' });
    expect(b.some((x) => x.kind === 'table')).toBe(false);
    expect(emailText(b)).toContain('TX License');
    expect(emailText(emailBlocks({ ...r, groupNeeds: [], sections: r.sections.map((s) => ({ ...s, needs: [] })) }, 'needs', '', true))).toContain('Nothing is needed');
  });

  it('escapes names in the pasted HTML', () => {
    const h = emailHtml(emailBlocks(r, 'full', '<img src=x>', true));
    expect(h).toContain('SAMPLE Clinic &amp; Co &lt;1&gt;');
    expect(h).not.toContain('<img');
  });

  it('offers the people on file', () => {
    const at = recipients({ kind: 'location', id: 'l' }, [p], [l], []);
    expect(at.map((x) => [x.label, x.email])).toEqual([['Office manager: SAMPLE Olive', 'olive@example.invalid'], ['Credentialing contact: SAMPLE Casey', '']]);
    expect(recipients({ kind: 'provider', id: 'p' }, [p], [l], [{ provider_id: 'p', location_id: 'l' }]).map((x) => x.name)).toEqual(['Alicia SAMPLE-Rivera', 'SAMPLE Olive', 'SAMPLE Casey']);
  });
});
