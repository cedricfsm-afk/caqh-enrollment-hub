import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLiveQuery } from 'dexie-react-hooks';
import { beforeEach, describe, expect, it } from 'vitest';
import { PROVIDER_TYPES } from '../../../src/credentialing/checklists/catalog';
import { FACILITY_TYPES, guessFacility } from '../../../src/credentialing/checklists/facilities';
import { FacilityChecklist, blankFacts } from '../../../src/credentialing/checklists/FacilityChecklist';
import { facilityChecklistOf, facilityDocs, loadChecklistEdits } from '../../../src/credentialing/checklists/store';
import { db } from '../../../src/core/db/db';
import { collectMissingDocs, sourceOf } from '../../../src/credentialing/expirations/items';
import { markDocOnFile } from '../../../src/credentialing/expirations/store';
import { blankLocation } from '../../../src/core/model/factories';
import { unlocked } from '../../unlocked';

const lab = { ...blankLocation('l'), service_location_name: 'SAMPLE Lab', service_state: 'OH', facility_type: 'fac_lab' };
beforeEach(async () => { await unlocked(); });
const none = { byEnrollment: new Map() };

describe('facility checklists', () => {
  it('ids are unique across providers and facilities, and no list names a document twice', () => {
    const ids = [...PROVIDER_TYPES, ...FACILITY_TYPES].map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of FACILITY_TYPES) expect(new Set(t.items.map((i) => i.doc)).size, t.label).toBe(t.items.length);
    expect(guessFacility('FQHC')).toBe('fac_fqhc');
    expect(guessFacility('Group')).toBeNull();
  });

  it('a facility with no type needs nothing; one with a type shows its gaps without any enrollment', async () => {
    expect(facilityDocs(blankLocation('x'), {})).toEqual([]);
    const items = collectMissingDocs([], [blankLocation('x'), lab], [], none);
    expect(items.map((i) => i.detail)).toEqual(['CLIA Certificate', 'W-9', '5%+ Ownership Disclosure', 'Professional Liability COI', 'General Liability COI']);
    expect(sourceOf(items[0])).toEqual({ kind: 'location_doc', doc_type: 'CLIA Certificate' });
    await db.locations.add(lab);
    await markDocOnFile(items[0]);
    const now = (await db.locations.get('l'))!;
    expect(collectMissingDocs([], [now], [], none).map((i) => i.detail)).not.toContain('CLIA Certificate');
    const edits = { fac_lab: [{ doc: 'X', need: 'required' as const, states: ['TX'] }] };
    expect(collectMissingDocs([], [lab], [], none, edits)).toEqual([]);
  });

  it('lists the blanks that matter for the type', () => {
    expect(blankFacts(lab, facilityChecklistOf(lab, {})!)).toContain('CLIA number');
    expect(blankFacts(lab, facilityChecklistOf(lab, {})!)).not.toContain('license number');
    expect(blankFacts(lab, facilityChecklistOf({ facility_type: 'fac_hospital' }, {})!)).toContain('license number');
  });

  it('pick a type, tick a document, edit the list', async () => {
    const u = userEvent.setup();
    await db.locations.add({ ...lab, facility_type: undefined, group_type: 'FQHC' });
    const Live = () => { const l = useLiveQuery(() => db.locations.get('l'), []); return l ? <FacilityChecklist location={l} /> : null; };
    render(<Live />);
    await u.click(await screen.findByRole('button', { name: /^Use Community health center/ }));
    expect(await screen.findByText(/0 of 5 needed documents on file\. Medicare form: CMS-855A/)).toBeInTheDocument();
    await u.click(screen.getByLabelText('W-9 on file'));
    expect(await screen.findByText(/1 of 5 needed/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Edit checklist' }));
    expect(screen.getByText(/Applies to every facility of this type/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Remove General Liability COI' }));
    await u.click(screen.getByRole('button', { name: 'Save checklist' }));
    expect(await screen.findByText(/1 of 4 needed/)).toBeInTheDocument();
    await waitFor(async () => expect((await loadChecklistEdits()).fac_fqhc).toBeTruthy());
  });
});
