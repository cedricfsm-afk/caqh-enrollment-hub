import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../src/core/db/db';
import { DOC_TYPES, GROUP_DOC_TYPES } from '../../../src/core/model/types';
import { unlocked } from '../../unlocked';

beforeEach(async () => {
  await unlocked();
});

describe('IndexedDB schema', () => {
  it('opens with all stores', () => {
    expect(db.tables.map((t) => t.name).sort()).toEqual(
      ['assignments', 'audit_log', 'doc_blobs', 'doc_files', 'enrollments', 'locations', 'logins', 'meta', 'payers', 'pdf_templates', 'providers', 'sheet_templates'],
    );
  });

  it('uses compound keys for assignments and enrollments', async () => {
    await db.assignments.put({
      provider_id: 'p1', location_id: 'l1', is_primary_location: true, office_hours: '',
      accepting_new_patients: 'Yes', location_effective_date: '', location_status: 'Active',
    });
    expect((await db.assignments.get(['p1', 'l1']))?.provider_id).toBe('p1');

    await db.enrollments.put({
      provider_id: 'p1', location_id: 'l1', payer_id: 'aetna', enrollment_action: 'Initial',
      effective_date_requested: '', packet_ready: false, missing_items_note: '', submission_channel: '',
      date_submitted: '', tracking_ref_no: '', status: 'Draft', effective_date_actual: '',
      owner_analyst: '', termination_reason: '',
    });
    expect((await db.enrollments.get(['p1', 'l1', 'aetna']))?.status).toBe('Draft');
  });

  it('defines 16 document types, 4 of them group-level', () => {
    expect(DOC_TYPES).toHaveLength(16);
    expect(GROUP_DOC_TYPES).toEqual(['W-9', 'IRS CP-575/147C', 'EFT / Voided Check', '5%+ Ownership Disclosure']);
    for (const g of GROUP_DOC_TYPES) expect(DOC_TYPES).toContain(g);
  });
});
