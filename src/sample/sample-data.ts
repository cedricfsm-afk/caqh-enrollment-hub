import { encryptSsn } from '../core/crypto/ssn-crypto';
import { db } from '../core/db/db';
import { upsert } from '../core/db/repo';
import { saveLogin } from '../credentialing/logins/store';
import { addDays, todayIso } from '../core/model/dates';
import { blankAssignment, blankEnrollment, blankLocation, blankProvider } from '../core/model/factories';
import type { DocItem, Enrollment, Location, Provider } from '../core/model/types';

// Entirely fictional. NPIs pass the CMS Luhn check but are not real providers.
// SSNs are in the 900 series, which the SSA never issues.

const doc = (doc_type: string, expires_on: string | null = null): DocItem => ({
  doc_type, file_present: true, expires_on, verified_at: todayIso(),
});

function locations(): Location[] {
  return [
    {
      ...blankLocation('sample-loc-1'), group_name: 'SAMPLE Lone Star Family Clinic PLLC',
      dba_name: 'Lone Star Family Clinic', group_npi: '1333444556', ein_tin: '991234567',
      service_location_name: 'SAMPLE Lone Star – North Austin', service_address_1: '1200 Example Pkwy',
      service_address_2: 'Suite 210', service_city: 'Austin', service_state: 'TX', service_zip: '78758', service_county: 'Travis',
      service_phone: '(512) 555-0100', service_fax: '(512) 555-0101', billing_address_same: 'Yes',
      billing_address_1: '1200 Example Pkwy', billing_city: 'Austin', billing_state: 'TX', billing_zip: '78758',
      correspondence_address_1: '1200 Example Pkwy', correspondence_city: 'Austin', correspondence_state: 'TX',
      correspondence_zip: '78758', payto_address_1: 'PO Box 9000', payto_city: 'Austin', payto_state: 'TX',
      payto_zip: '78701', after_hours_access: 'Yes', handicap_accessible: 'Yes', cultural_competency: 'Yes',
      documents: [doc('W-9'), doc('IRS CP-575/147C'), doc('EFT / Voided Check'), doc('5%+ Ownership Disclosure')],
      group_type: 'Group', authorized_signer_name: 'SAMPLE Pat Example', authorized_signer_title: 'Practice Administrator',
      cred_contact_name: 'SAMPLE Casey Cred', cred_contact_title: 'Credentialing Coordinator', cred_contact_phone: '(512) 555-0102',
      cred_contact_fax: '(512) 555-0103', cred_contact_email: 'credentialing@example.invalid',
      schedule: {
        Mon: { open: true, start: '08:00', end: '17:00' }, Tue: { open: true, start: '08:00', end: '17:00' },
        Wed: { open: true, start: '08:00', end: '17:00' }, Thu: { open: true, start: '08:00', end: '17:00' },
        Fri: { open: true, start: '08:00', end: '12:00' }, Sat: { open: false, start: '', end: '' }, Sun: { open: false, start: '', end: '' },
      },
      group_license_number: 'SAMPLE-FAC-0001', group_license_state: 'TX', group_license_type: 'Clinic',
      group_license_effective_date: '2024-01-01', group_license_exp_date: '2027-12-31',
      group_malpractice_carrier: 'SAMPLE Mutual Group Liability', group_malpractice_policy_no: 'SAMPLE-GL-1234',
      group_malpractice_effective_date: '2026-01-01', group_malpractice_exp_date: addDays(todayIso(), 75),
      group_malpractice_per_claim: '1000000', group_malpractice_aggregate: '3000000',
    },
    {
      ...blankLocation('sample-loc-2'), group_name: 'SAMPLE Gulf Coast Specialty Group PA',
      group_npi: '1888777665', ein_tin: '997654321', service_location_name: 'SAMPLE Gulf Coast – Houston Medical Center',
      service_address_1: '6500 Sample Blvd', service_city: 'Houston', service_state: 'TX', service_zip: '77030', service_county: 'Harris',
      service_phone: '(713) 555-0200', service_fax: '(713) 555-0201', billing_address_same: 'No',
      billing_address_1: '400 Billing Ln', billing_city: 'Houston', billing_state: 'TX', billing_zip: '77002',
      correspondence_address_1: '400 Billing Ln', correspondence_city: 'Houston', correspondence_state: 'TX',
      correspondence_zip: '77002', payto_address_1: '400 Billing Ln', payto_city: 'Houston', payto_state: 'TX',
      payto_zip: '77002', after_hours_access: 'No', handicap_accessible: 'Yes', cultural_competency: 'Yes',
      documents: [doc('W-9'), doc('IRS CP-575/147C')],
    },
  ];
}

function providers(today: string): Array<Provider & { ssn: string }> {
  const base = (id: string): Provider => ({
    ...blankProvider(id), primary_license_state: 'TX', languages: ['English'], directory_display: 'Yes',
    oig_sam_cleared: 'Yes', adverse_action_disclosed: 'No', caqh_status: 'Re-Attestation',
  });
  return [
    {
      ...base('sample-prov-1'), ssn: '900112222', legal_last_name: 'SAMPLE-Rivera', legal_first_name: 'Alicia',
      middle_name: 'M', degree: 'MD', gender: 'Female', dob: '1979-04-12', ssn_last4: '2222',
      individual_npi: '1987654328', taxonomy_primary: '207Q00000X', primary_specialty: 'Family Medicine',
      texas_specialty_type: 'Family Practice', primary_specialty_cms: '08', caqh_id: '90000001',
      caqh_last_attest_date: addDays(today, -45), primary_license_number: 'S9001',
      primary_license_effective: '2008-07-01', primary_license_exp: addDays(today, 200), dea_number: 'FR9000001',
      dea_exp: addDays(today, 400), dea_tx_address_match: 'Yes', board_certified: 'Yes',
      board_name: 'ABFM', board_cert_exp: '2031-12-31', malpractice_carrier: 'Sample Mutual Insurance',
      malpractice_policy_no: 'SMI-0001', malpractice_per_claim: '1000000', malpractice_aggregate: '3000000',
      malpractice_exp: addDays(today, 150), hospital_affiliation: 'SAMPLE St. Example Hospital',
      languages: ['English', 'Spanish'], telehealth_available: 'Yes', medical_school: 'Sample University School of Medicine',
      graduation_year: '2005', residency_completion_year: '2008', pecos_enrolled: 'Yes', ptan_medicare: 'S00001',
      medicaid_tpi_api: '9000001-01', pcp_or_specialist: 'PCP', age_range_served: 'All ages',
      work_history: [
        { id: 'w1', organization: 'SAMPLE Residency Program', role: 'Resident', start_date: '2005-07', end_date: '2008-06', gap_explanation: '' },
        { id: 'w2', organization: 'SAMPLE Lone Star Family Clinic', role: 'Physician', start_date: '2008-07', end_date: 'Present', gap_explanation: '' },
      ],
      documents: [doc('Photo ID'), doc('CAQH Summary'), doc('State License'), doc('DEA Certificate'), doc('Board Cert'), doc('Malpractice COI'), doc('CV')],
    },
    {
      ...base('sample-prov-2'), ssn: '900334444', legal_last_name: 'SAMPLE-Okafor', legal_first_name: 'Daniel',
      degree: 'DO', gender: 'Male', dob: '1984-09-30', ssn_last4: '4444', individual_npi: '1456789019',
      taxonomy_primary: '207RC0000X', primary_specialty: 'Cardiovascular Disease', primary_specialty_cms: '06',
      caqh_id: '90000002', caqh_last_attest_date: addDays(today, -130), primary_license_number: 'S9002',
      primary_license_effective: '2013-01-15', primary_license_exp: addDays(today, 20), dea_number: 'BO9000002',
      dea_exp: addDays(today, 90), dea_tx_address_match: 'No', board_certified: 'Yes', board_name: 'ABIM',
      malpractice_carrier: 'Sample Physicians Trust', malpractice_policy_no: 'SPT-0002',
      malpractice_per_claim: '1000000', malpractice_aggregate: '3000000', malpractice_exp: addDays(today, 25),
      medical_school: 'Sample College of Osteopathic Medicine', graduation_year: '2010', residency_completion_year: '2013',
      pecos_enrolled: 'No', pcp_or_specialist: 'Specialist',
      // 2015-03 → 2015-11 is a 7-month gap with no explanation.
      work_history: [
        { id: 'w1', organization: 'SAMPLE Heart Institute', role: 'Fellow', start_date: '2013-07', end_date: '2015-03', gap_explanation: '' },
        { id: 'w2', organization: 'SAMPLE Gulf Coast Specialty Group', role: 'Cardiologist', start_date: '2015-11', end_date: 'Present', gap_explanation: '' },
      ],
      documents: [doc('Photo ID'), doc('State License'), doc('Malpractice COI')],
    },
    {
      ...base('sample-prov-3'), ssn: '900556666', legal_last_name: 'SAMPLE-Nguyen', legal_first_name: 'Grace',
      degree: 'NP', gender: 'Female', dob: '1990-02-18', ssn_last4: '6666', individual_npi: '1765432103',
      taxonomy_primary: '363LF0000X', primary_specialty: 'Nurse Practitioner – Family', caqh_id: '90000003',
      caqh_last_attest_date: addDays(today, -10), primary_license_number: 'AP9003',
      primary_license_effective: '2016-05-01', primary_license_exp: addDays(today, 50), dea_number: 'MN9000003',
      dea_exp: addDays(today, 300), dea_tx_address_match: 'Yes', board_certified: 'Yes', board_name: 'AANP',
      malpractice_carrier: 'Sample Mutual Insurance', malpractice_policy_no: 'SMI-0003',
      malpractice_per_claim: '1000000', malpractice_aggregate: '3000000', malpractice_exp: addDays(today, 365),
      languages: ['English', 'Vietnamese'], pecos_enrolled: 'Yes', pcp_or_specialist: 'PCP',
      work_history: [
        { id: 'w1', organization: 'SAMPLE Community Health', role: 'RN', start_date: '2012-06', end_date: '2016-04', gap_explanation: '' },
        { id: 'w2', organization: 'SAMPLE Lone Star Family Clinic', role: 'Nurse Practitioner', start_date: '2016-05', end_date: 'Present', gap_explanation: '' },
      ],
      documents: [doc('Photo ID'), doc('State License'), doc('Malpractice COI'), doc('CV')],
    },
  ];
}

export async function loadSampleData(): Promise<void> {
  const today = todayIso();
  for (const l of locations()) {
    if (l.location_id === 'sample-loc-1') {
      l.ownership_interests = [{
        id: 'sample-owner-1', full_name: 'SAMPLE Pat Example', address: '1200 Example Pkwy, Austin, TX 78758', ownership_pct: '100',
        interest_type: 'Owner', relationship: 'Managing member', ssn_encrypted: await encryptSsn('900778888'), ssn_last4: '8888',
      }];
    }
    await upsert('locations', l, 'sample');
  }
  for (const { ssn, ...p } of providers(today)) {
    await upsert('providers', { ...p, ssn_encrypted: await encryptSsn(ssn) }, 'sample');
  }
  const assign = [
    { ...blankAssignment('sample-prov-1', 'sample-loc-1'), is_primary_location: true, office_hours: 'Mon–Fri 8–5', accepting_new_patients: 'Yes' as const },
    { ...blankAssignment('sample-prov-2', 'sample-loc-2'), is_primary_location: true, office_hours: 'Mon–Thu 7–4', accepting_new_patients: 'Yes' as const },
    { ...blankAssignment('sample-prov-3', 'sample-loc-1'), is_primary_location: true, office_hours: 'Mon–Fri 9–6', accepting_new_patients: 'Yes' as const },
    { ...blankAssignment('sample-prov-3', 'sample-loc-2'), office_hours: 'Sat 9–1', accepting_new_patients: 'No' as const },
  ];
  for (const a of assign) await upsert('assignments', a, 'sample');
  const enr: Enrollment[] = [
    { ...blankEnrollment('sample-prov-1', 'sample-loc-1', 'tmhp'), status: 'Approved', date_submitted: addDays(today, -120), effective_date_actual: addDays(today, -60) },
    { ...blankEnrollment('sample-prov-1', 'sample-loc-1', 'aetna'), status: 'Submitted', date_submitted: addDays(today, -14), tracking_ref_no: 'SAMPLE-AET-1', next_follow_up: addDays(today, 3), owner_analyst: 'SAMPLE Casey',
      follow_ups: [{ id: 'sample-fu-1', date: addDays(today, -11), method: 'Portal', contact: '', reference: 'SAMPLE-1001', note: 'Portal shows the application was received.' }] },
    { ...blankEnrollment('sample-prov-2', 'sample-loc-2', 'medicare'), status: 'Draft' },
    { ...blankEnrollment('sample-prov-2', 'sample-loc-2', 'superior'), status: 'In Review', date_submitted: addDays(today, -30), next_follow_up: addDays(today, -2), owner_analyst: 'SAMPLE Casey',
      follow_ups: [{ id: 'sample-fu-2', date: addDays(today, -16), method: 'Phone', contact: 'SAMPLE Robin', reference: 'SAMPLE-2002', note: 'In committee review. Call back in two weeks.' }] },
    { ...blankEnrollment('sample-prov-3', 'sample-loc-1', 'wellmed'), status: 'Draft' },
    { ...blankEnrollment('sample-prov-3', 'sample-loc-2', 'uhc'), status: 'Denied', date_submitted: addDays(today, -90) },
  ];
  for (const e of enr) await upsert('enrollments', e, 'sample');
  const logins = [
    { id: 'sample-login-1', provider_id: 'sample-prov-1', site: 'CAQH', url: 'https://proview.caqh.org/Login?Type=PO', username: 'sample.arivera', code_to: 'Text to (512) 555-0199', password: 'Sample-Only-1!', notes: 'Security question: first pet. Answer: SAMPLE Biscuit' },
    { id: 'sample-login-2', provider_id: 'sample-prov-1', site: 'Availity', url: 'https://www.availity.com/Essentials', username: 'sample_rivera_md', code_to: '', password: 'Sample-Only-2!', notes: '' },
    { id: 'sample-login-3', provider_id: 'sample-prov-2', site: 'CAQH', url: 'https://proview.caqh.org/Login?Type=PO', username: 'sample.dokafor', code_to: 'Email to dokafor@example.invalid', password: 'Sample-Only-3!', notes: '' },
  ];
  for (const { id, ...l } of logins) await saveLogin(l, await db.logins.get(id), 'sample', id);
}
