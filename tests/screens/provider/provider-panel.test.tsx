import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { upsert } from '../../../src/core/db/repo';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { decryptSsn } from '../../../src/core/crypto/ssn-crypto';
import { blankLocation, blankProvider } from '../../../src/core/model/factories';
import type { CaqhPracticeLocation } from '../../../src/core/model/types';
import type { ImportPlanItem } from '../../../src/imports/caqh/import-batch';
import { loadSampleData } from '../../../src/sample/sample-data';
import { ImportReviewModal } from '../../../src/imports/caqh/ImportReviewModal';
import { LocationEditor } from '../../../src/screens/facility/LocationEditor';
import { ProviderPanel } from '../../../src/screens/provider/ProviderPanel';
import { REVEAL_MS } from '../../../src/screens/provider/SsnField';

beforeEach(async () => {
  await db.transaction('rw', db.tables, () => undefined); // lets the last test's saves finish before the key goes
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('long enough');
  await seedPayers();
  await loadSampleData();
});
afterEach(() => vi.useRealTimers());

async function renderPanel(id = 'sample-prov-1') {
  const provider = (await db.providers.get(id))!;
  const locations = await db.locations.toArray();
  const utils = render(<ProviderPanel provider={provider} locations={locations} />);
  return { ...utils, rerenderFresh: async (pid = id) => utils.rerender(
    <ProviderPanel provider={(await db.providers.get(pid))!} locations={await db.locations.toArray()} />) };
}

describe('fields only Texas asks for', () => {
  it('show with a Texas license, clinic or saved value, and stay hidden otherwise', async () => {
    const base = { ...blankProvider('p-fl'), legal_last_name: 'SAMPLE-Fl', legal_first_name: 'Ana', primary_license_state: 'FL', primary_license_number: 'FL1' };
    const { rerender } = render(<ProviderPanel provider={base} locations={await db.locations.toArray()} />);
    expect(screen.queryByText('Texas specialty type')).toBeNull();
    expect(screen.queryByText('TMHP PEMS enrollment type')).toBeNull();
    expect(screen.getByText('Medicaid ID')).toBeTruthy();
    rerender(<ProviderPanel provider={{ ...base, texas_specialty_type: 'Pediatrics' }} locations={[]} />);
    expect(screen.getByText('Texas specialty type')).toBeTruthy();
    expect(screen.queryByText('TMHP PEMS enrollment type')).toBeNull();
    rerender(<ProviderPanel provider={{ ...base, primary_license_state: 'TX' }} locations={[]} />);
    expect(screen.getByText('TMHP PEMS enrollment type')).toBeTruthy();
  });
});

describe('field cards', () => {
  it('flags missing/uncertain fields and clears them on edit or confirm', async () => {
    await upsert('providers', {
      ...blankProvider('p-new'), legal_last_name: 'SAMPLE-New', legal_first_name: 'Nia', dob: '1990-01-01',
      gender: 'Female', field_confidence: { gender: 'uncertain', dob: 'parsed', middle_name: 'missing' },
    }, 'ui');
    const u = userEvent.setup();
    const { rerenderFresh } = await renderPanel('p-new');
    const gender = screen.getByTestId('field-gender');
    expect(gender).toHaveClass('needs-review');
    expect(within(gender).getByText('Needs Review')).toBeInTheDocument();
    expect(screen.getByTestId('field-dob')).not.toHaveClass('needs-review');

    await u.click(within(gender).getByRole('button', { name: 'Confirm' }));
    await waitFor(async () => expect((await db.providers.get('p-new'))!.field_confidence.gender).toBe('confirmed'));

    await rerenderFresh('p-new');
    expect(screen.getByTestId('field-gender')).not.toHaveClass('needs-review');
    const middle = within(screen.getByTestId('field-middle_name')).getByRole('textbox');
    await u.type(middle, 'Q');
    await u.tab();
    await waitFor(async () => {
      const p = (await db.providers.get('p-new'))!;
      expect(p.middle_name).toBe('Q');
      expect(p.field_confidence.middle_name).toBe('confirmed');
    });
  });
});

describe('SSN field', () => {
  it('is masked, reveals for 30 seconds, then re-masks', async () => {
    await renderPanel();
    // Fake timers that still advance with real time, so async decryption and polling work.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const ssn = screen.getByTestId('ssn-field');
    expect(ssn).toHaveTextContent('***-**-2222');
    expect(ssn).not.toHaveTextContent('900112222');
    await u.click(within(ssn).getByRole('button', { name: 'Reveal' }));
    expect(await within(ssn).findByText('900-11-2222')).toBeInTheDocument();
    expect(REVEAL_MS).toBe(30_000);
    await act(async () => {}); // let the re-mask timer start before moving the clock
    act(() => vi.advanceTimersByTime(REVEAL_MS - 1000));
    expect(within(ssn).getByText('900-11-2222')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1001));
    expect(within(ssn).queryByText('900-11-2222')).toBeNull();
    expect(ssn).toHaveTextContent('***-**-2222');
  });

  it('re-masks when the provider changes', async () => {
    const u = userEvent.setup();
    const { rerenderFresh } = await renderPanel();
    await u.click(within(screen.getByTestId('ssn-field')).getByRole('button', { name: 'Reveal' }));
    await screen.findByText('900-11-2222');
    await rerenderFresh('sample-prov-2');
    expect(screen.queryByText('900-11-2222')).toBeNull();
    expect(screen.getByTestId('ssn-field')).toHaveTextContent('***-**-4444');
  });

  it('rejects a malformed SSN and saves a valid one encrypted', async () => {
    const u = userEvent.setup();
    await renderPanel();
    const ssn = screen.getByTestId('ssn-field');
    await u.click(within(ssn).getByRole('button', { name: 'Change' }));
    await u.type(within(ssn).getByLabelText('New SSN'), '12-345');
    await u.click(within(ssn).getByRole('button', { name: 'Save SSN' }));
    expect(within(ssn).getByRole('alert')).toHaveTextContent('Enter a 9-digit SSN');
    expect((await db.providers.get('sample-prov-1'))!.ssn_last4).toBe('2222');
    await u.clear(within(ssn).getByLabelText('New SSN'));
    await u.type(within(ssn).getByLabelText('New SSN'), '123 45 6789');
    await u.click(within(ssn).getByRole('button', { name: 'Save SSN' }));
    await waitFor(async () => expect((await db.providers.get('sample-prov-1'))!.ssn_last4).toBe('6789'));
    expect(await decryptSsn((await db.providers.get('sample-prov-1'))!.ssn_encrypted!)).toBe('123456789');
  });
});

describe('copy button', () => {
  it('falls back to selecting the text when the clipboard is unavailable', async () => {
    const u = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: () => Promise.reject(new Error('denied')) },
    });
    await renderPanel();
    await u.click(screen.getByRole('button', { name: 'Copy Individual NPI' }));
    expect(await screen.findByRole('button', { name: 'Copy Individual NPI' })).toHaveTextContent('Press Ctrl+C');
    // The visible field input is focused with its whole value selected (a hidden node can't be copied in Chrome).
    const input = within(screen.getByTestId('field-individual_npi')).getByRole('textbox') as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, '1987654328'.length]);
  });

  it('shows Copied! on success', async () => {
    const u = userEvent.setup();
    await renderPanel();
    await u.click(screen.getByRole('button', { name: 'Copy Individual NPI' }));
    expect(screen.getByRole('button', { name: 'Copy Individual NPI' })).toHaveTextContent('Copied!');
    expect(await navigator.clipboard.readText()).toBe('1987654328');
  });
});

describe('location assignments', () => {
  it('checking and unchecking locations creates and deletes assignments', async () => {
    const u = userEvent.setup();
    const { rerenderFresh } = await renderPanel('sample-prov-2');
    const box = screen.getByRole('checkbox', { name: /North Austin/ });
    expect(box).not.toBeChecked();
    await u.click(box);
    await waitFor(async () => expect(await db.assignments.get(['sample-prov-2', 'sample-loc-1'])).toBeTruthy());
    await rerenderFresh('sample-prov-2');
    await u.click(await screen.findByRole('radio', { name: /Primary: .*North Austin/ }));
    await waitFor(async () => {
      expect((await db.assignments.get(['sample-prov-2', 'sample-loc-1']))!.is_primary_location).toBe(true);
      expect((await db.assignments.get(['sample-prov-2', 'sample-loc-2']))!.is_primary_location).toBe(false);
    });
    await u.click(screen.getByRole('checkbox', { name: /North Austin/ }));
    await waitFor(async () => expect(await db.assignments.get(['sample-prov-2', 'sample-loc-1'])).toBeUndefined());
  });

  it('a location ticked before the assignments load does not become a second primary', async () => {
    await renderPanel('sample-prov-2');
    fireEvent.click(screen.getByRole('checkbox', { name: /North Austin/ })); // right after the first render
    await waitFor(async () => expect(await db.assignments.get(['sample-prov-2', 'sample-loc-1'])).toBeTruthy());
    const rows = await db.assignments.where('provider_id').equals('sample-prov-2').toArray();
    expect(rows.filter((r) => r.is_primary_location).map((r) => r.location_id)).toEqual(['sample-loc-2']);
  });

  it('will not unassign a location that still has enrollments', async () => {
    const u = userEvent.setup();
    await renderPanel('sample-prov-1');
    const box = await screen.findByRole('checkbox', { name: /North Austin/ });
    await waitFor(() => expect(box).toBeChecked());
    await u.click(box);
    expect(await screen.findByRole('alert')).toHaveTextContent('Remove the 2 enrollments at this location first.');
    expect(await db.assignments.get(['sample-prov-1', 'sample-loc-1'])).toBeTruthy();
  });

  it('creates a location from a CAQH practice location', async () => {
    const p = (await db.providers.get('sample-prov-1'))!;
    await upsert('providers', { ...p, caqh_practice_locations: [
      { name: 'SAMPLE From CAQH', address_1: '1 Parsed St', address_2: '', city: 'Waco', state: 'TX', zip: '76701', phone: '(254) 555-0000' },
    ] }, 'ui');
    const u = userEvent.setup();
    await renderPanel();
    await u.click(screen.getByRole('button', { name: 'Create location from SAMPLE From CAQH' }));
    await waitFor(async () => {
      const l = (await db.locations.toArray()).find((x) => x.service_location_name === 'SAMPLE From CAQH');
      expect(l).toMatchObject({ service_address_1: '1 Parsed St', service_city: 'Waco', service_zip: '76701' });
    });
  });

  it('fills all CAQH clinic details, assigns the provider and copies office hours', async () => {
    await upsert('providers', { ...blankProvider('pc-new'), legal_last_name: 'SAMPLE-New', caqh_practice_locations: [CAQH_LOC] }, 'ui');
    const u = userEvent.setup();
    await renderPanel('pc-new');
    await u.click(screen.getByRole('button', { name: 'Create location from SAMPLE Fill Clinic' }));
    let id = '';
    await waitFor(async () => {
      const l = (await db.locations.toArray()).find((x) => x.service_location_name === 'SAMPLE Fill Clinic')!;
      expect(l).toMatchObject({
        group_name: 'SAMPLE Fill Group LLC', group_npi: '1987654328', ein_tin: '900000001', service_fax: '254-555-0001',
        office_manager_name: 'Pat Example', correspondence_address_same: 'Yes', correspondence_address_1: '9 Fill St',
        billing_address_same: 'Yes', billing_address_1: '9 Fill St',
      });
      id = l.location_id;
    });
    expect(await db.assignments.get(['pc-new', id])).toMatchObject({ office_hours: 'Mon 8:00 AM-5:00 PM', accepting_new_patients: 'Yes', is_primary_location: true });
  });

  it('fills a matching saved location and asks before replacing typed values', async () => {
    const p = (await db.providers.get('sample-prov-1'))!;
    const before = (await db.locations.get('sample-loc-1'))!;
    await upsert('locations', { ...before, office_manager_name: '' }, 'ui');
    await upsert('providers', { ...p, caqh_practice_locations: [{ ...CAQH_LOC, address_1: before.service_address_1, zip: before.service_zip }] }, 'ui');
    const u = userEvent.setup();
    await renderPanel();
    await u.click(await screen.findByRole('button', { name: 'Fill location from SAMPLE Fill Clinic' }));
    const box = await screen.findByRole('checkbox', { name: 'Replace Group legal name' });
    await waitFor(async () => expect((await db.locations.get('sample-loc-1'))!.office_manager_name).toBe('Pat Example'));
    expect((await db.locations.get('sample-loc-1'))!.group_name).toBe(before.group_name);
    await u.click(box);
    await u.click(screen.getByRole('button', { name: 'Replace ticked' }));
    await waitFor(async () => expect((await db.locations.get('sample-loc-1'))!.group_name).toBe('SAMPLE Fill Group LLC'));
    expect((await db.locations.get('sample-loc-1'))!.group_npi).toBe(before.group_npi); // not ticked: kept
  });
});

const CAQH_LOC: CaqhPracticeLocation = {
  name: 'SAMPLE Fill Clinic', address_1: '9 Fill St', address_2: '', city: 'Waco', state: 'TX', zip: '76701', phone: '254-555-0000',
  details: {
    office_type: 'Primary Practice', county: 'Sample County', email: '', fax: '254-555-0001', correspondence_here: 'Yes', mailing: null,
    group_npi: '1987654328', group_medicaid_number: '', group_medicare_number: '', w9_name: 'SAMPLE Fill Group LLC', group_name: '',
    tax_id: '900000001', tax_id_type: 'Group', phone_24_7: '', phone_coverage_type: '', handicap_accessible: 'Yes',
    accepting_new_patients: 'Yes', office_hours: 'Mon 8:00 AM-5:00 PM',
    office_manager: { name: 'Pat Example', phone: '', fax: '', email: '' }, billing: null, payee: null, check_payable_to: '',
  },
};

describe('location editor', () => {
  it('fills from a CAQH practice location and copies service address when "same as service" is ticked', async () => {
    await upsert('providers', { ...blankProvider('pc-new'), legal_last_name: 'SAMPLE-New', caqh_practice_locations: [CAQH_LOC] }, 'ui');
    const u = userEvent.setup();
    const onClose = vi.fn();
    render(<LocationEditor location={{ ...blankLocation('L-new'), group_name: 'Typed Name' }} onClose={onClose} />);
    const pick = await screen.findByLabelText('Fill from CAQH practice location');
    await waitFor(() => expect(within(pick).getAllByRole('option')).toHaveLength(2));
    await u.selectOptions(pick, within(pick).getAllByRole('option')[1]);
    expect(screen.getByLabelText('Service address 1')).toHaveValue('9 Fill St');
    expect(screen.getByLabelText('Group legal name')).toHaveValue('Typed Name');
    expect(screen.getByRole('checkbox', { name: 'Replace Group legal name' })).not.toBeChecked();
    await u.click(screen.getByRole('button', { name: 'Keep mine' }));
    const corr = screen.getByRole('checkbox', { name: 'Correspondence same as service location' });
    expect(corr).toBeChecked();
    await u.click(corr);
    await u.clear(screen.getByLabelText('Correspondence address'));
    await u.type(screen.getByLabelText('Correspondence address'), 'PO Box 5');
    await u.click(screen.getByRole('button', { name: 'Save location' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(await db.locations.get('L-new')).toMatchObject({
      group_name: 'Typed Name', service_address_1: '9 Fill St', correspondence_address_same: 'No', correspondence_address_1: 'PO Box 5',
      billing_address_same: 'Yes', billing_address_1: '9 Fill St', group_npi: '1987654328',
    });
  });

  it('edits a location and its group documents', async () => {
    const u = userEvent.setup();
    const loc = (await db.locations.get('sample-loc-2'))!;
    render(<LocationEditor location={loc} onClose={() => {}} />);
    const county = screen.getByLabelText('Service county');
    await u.clear(county);
    await u.type(county, 'Fort Bend');
    await u.click(screen.getByRole('checkbox', { name: 'EFT / Voided Check on file' }));
    await u.click(screen.getByRole('button', { name: 'Save location' }));
    await waitFor(async () => {
      const l = (await db.locations.get('sample-loc-2'))!;
      expect(l.service_county).toBe('Fort Bend');
      expect(l.documents.find((d) => d.doc_type === 'EFT / Voided Check')?.file_present).toBe(true);
    });
  });
});

describe('import review modal', () => {
  it('lists per-file diffs; user-edited fields start unchecked', async () => {
    const plan: ImportPlanItem[] = [
      { id: 'u1', fileName: 'a.pdf', kind: 'update', providerId: 'sample-prov-1', diff: [
        { field: 'legal_first_name', current: 'Ally', incoming: 'Alicia', userEdited: true },
        { field: 'primary_license_number', current: 'S0', incoming: 'S9001', userEdited: false },
      ] },
      { id: 'e1', fileName: 'b.pdf', kind: 'error', error: 'No readable CAQH text found' },
    ];
    const onApply = vi.fn(async () => {});
    const u = userEvent.setup();
    render(<ImportReviewModal plan={plan} onCancel={() => {}} onApply={onApply} />);
    expect(screen.getByText('b.pdf: No readable CAQH text found')).toBeInTheDocument();
    const first = screen.getByRole('checkbox', { name: /legal_first_name|First name/ });
    const lic = screen.getByRole('checkbox', { name: /License number/ });
    expect(first).not.toBeChecked();
    expect(lic).toBeChecked();
    await u.click(first);
    await u.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onApply).toHaveBeenCalledWith({ u1: ['legal_first_name', 'primary_license_number'] });
  });
});

describe('license and malpractice lists', () => {
  it('lists the licenses and the latest + prior policy', async () => {
    const p = {
      ...blankProvider('pc1'), legal_last_name: 'SAMPLE-Card', primary_license_state: 'TX', primary_license_number: 'AP1', primary_license_exp: '2031-06-30',
      licenses: [
        { state: 'TX', number: 'AP1', type: 'APN', status: '', issue_date: '2015-03-01', exp_date: '2031-06-30' },
        { state: 'TX', number: 'RN2', type: 'RN', status: 'Active', issue_date: '', exp_date: '2031-06-30' },
      ],
      malpractice_policies: [
        { carrier: 'SAMPLE Mutual', policy_no: 'P-2', per_claim: '1000000', aggregate: '3000000', effective_date: '2026-01-01', exp_date: '2027-01-01' },
        { carrier: 'SAMPLE Old', policy_no: 'P-1', per_claim: '1000000', aggregate: '3000000', effective_date: '2025-01-01', exp_date: '2026-01-01' },
      ],
    };
    render(<ProviderPanel provider={p} locations={[]} />);
    const lic = screen.getByRole('table', { name: 'State licenses' });
    expect(within(lic).getAllByRole('row')).toHaveLength(3);
    expect(lic).toHaveTextContent('APN Main');
    expect(within(lic).getByLabelText('License number 1')).toHaveValue('RN2');
    const pol = screen.getByRole('table', { name: 'Malpractice policies' });
    expect(pol).toHaveTextContent(/Latest.*SAMPLE Mutual.*\$1,000,000/);
    expect(pol).toHaveTextContent(/Prior.*SAMPLE Old/);
  });
});
