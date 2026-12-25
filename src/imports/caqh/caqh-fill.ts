import { digitsOnly } from '../../core/model/ssn';
import type { Assignment, CaqhAddress, CaqhPracticeLocation, Location, YesNo } from '../../core/model/types';
import { normalizeAddress, sameAddress } from '../../credentialing/readiness/hygiene';
import { locationFieldLabel } from '../../core/model/fields';

type Patch = Partial<Record<keyof Location, string>>;
export interface FillConflict { field: keyof Location; label: string; current: string; incoming: string }
export interface FillPlan { updates: Patch; conflicts: FillConflict[] }

const street = (a: CaqhAddress) => [a.address_1, a.address_2].map((s) => s.trim()).filter(Boolean).join(', ');
const county = (s: string) => s.replace(/\s+county\s*$/i, '').trim();
const serviceOf = (c: CaqhPracticeLocation) => ({ a1: c.address_1, city: c.city, zip: c.zip });

/** Every Location field a CAQH practice location can fill. Only fields CAQH has a value for are included. */
export function locationPatch(c: CaqhPracticeLocation): Patch {
  const d = c.details;
  const p: Patch = {
    service_location_name: c.name, service_address_1: c.address_1, service_address_2: c.address_2,
    service_city: c.city, service_state: c.state.toUpperCase(), service_zip: c.zip, service_phone: c.phone,
  };
  if (d) {
    const legal = d.w9_name || d.group_name || c.name;
    Object.assign(p, {
      group_name: legal,
      dba_name: c.name && normalizeAddress(c.name) !== normalizeAddress(legal) ? c.name : '',
      group_npi: d.group_npi, ein_tin: digitsOnly(d.tax_id), service_county: county(d.county), service_fax: d.fax,
      service_email: d.email, group_medicaid_number: d.group_medicaid_number, group_medicare_number: d.group_medicare_number,
      office_manager_name: d.office_manager.name, office_manager_phone: d.office_manager.phone,
      office_manager_fax: d.office_manager.fax, office_manager_email: d.office_manager.email,
      handicap_accessible: d.handicap_accessible,
    });
    const covered = d.phone_24_7 === 'Yes' || (!!d.phone_coverage_type && !/^none$/i.test(d.phone_coverage_type));
    p.after_hours_access = covered ? 'Yes' : d.phone_24_7 === 'No' ? 'No' : '';
    if (d.mailing) {
      const m = d.mailing;
      Object.assign(p, {
        correspondence_address_same: sameAddress(serviceOf(c), { a1: m.address_1, city: m.city, zip: m.zip }) ? 'Yes' : 'No',
        correspondence_address_1: street(m), correspondence_city: m.city, correspondence_state: m.state, correspondence_zip: m.zip,
      });
    } else if (d.correspondence_here === 'Yes') {
      Object.assign(p, {
        correspondence_address_same: 'Yes', correspondence_address_1: street(c as CaqhAddress), correspondence_city: c.city,
        correspondence_state: c.state.toUpperCase(), correspondence_zip: c.zip,
      });
    }
    if (d.billing) {
      const b = d.billing;
      Object.assign(p, {
        billing_address_same: sameAddress(serviceOf(c), { a1: b.address_1, city: b.city, zip: b.zip }) ? 'Yes' : 'No',
        billing_address_1: street(b), billing_city: b.city, billing_state: b.state, billing_zip: b.zip,
      });
    }
    if (d.payee) {
      const y = d.payee;
      Object.assign(p, { payto_address_1: street(y), payto_city: y.city, payto_state: y.state, payto_zip: y.zip });
    }
  }
  for (const k of Object.keys(p) as Array<keyof Location>) if (!String(p[k] ?? '').trim()) delete p[k];
  return p;
}

/** Address groups: while a group's street line is blank, its other fields ("same" flags) are only defaults. */
export const ADDRESS_GROUPS: Array<{ street: keyof Location; fields: Array<keyof Location> }> = [
  { street: 'service_address_1', fields: ['service_address_2', 'service_city', 'service_state', 'service_zip', 'service_county'] },
  { street: 'billing_address_1', fields: ['billing_address_same', 'billing_city', 'billing_state', 'billing_zip'] },
  { street: 'correspondence_address_1', fields: ['correspondence_address_same', 'correspondence_city', 'correspondence_state', 'correspondence_zip'] },
  { street: 'payto_address_1', fields: ['payto_city', 'payto_state', 'payto_zip'] },
];
const str = (v: unknown) => String(v ?? '').trim();
const norm = (v: unknown) => str(v).toLowerCase().replace(/[^a-z0-9@]/g, '');

/** Fill blank fields; a field that already holds a different value becomes a conflict for the user to decide. */
export function planFill(current: Location, patch: Patch): FillPlan {
  const defaults = new Set<keyof Location>(ADDRESS_GROUPS.filter((g) => !str(current[g.street])).flatMap((g) => g.fields));
  const updates: Patch = {};
  const conflicts: FillConflict[] = [];
  for (const [k, v] of Object.entries(patch) as Array<[keyof Location, string]>) {
    const cur = str(current[k]);
    if (!cur || defaults.has(k)) { if (cur !== v) updates[k] = v; } else if (norm(cur) !== norm(v)) {
      conflicts.push({ field: k, label: locationFieldLabel(k), current: cur, incoming: v });
    }
  }
  return { updates, conflicts };
}

/** The per-provider details CAQH lists for this location (office hours, new patients). Blank fields only. */
export function assignmentPatch(a: Assignment, c: CaqhPracticeLocation): Partial<Assignment> {
  const out: Partial<Assignment> = {};
  if (!a.office_hours.trim() && c.details?.office_hours) out.office_hours = c.details.office_hours;
  if (!a.accepting_new_patients && c.details?.accepting_new_patients) out.accepting_new_patients = c.details.accepting_new_patients as YesNo;
  return out;
}

/** The saved location at the same street + ZIP, if any. */
export function matchLocation(locations: Location[], c: CaqhPracticeLocation): Location | undefined {
  if (!c.address_1.trim()) return undefined;
  return locations.find((l) => normalizeAddress(l.service_address_1) === normalizeAddress(c.address_1)
    && l.service_zip.slice(0, 5) === c.zip.slice(0, 5));
}

/**
 * "Same as service" boxes: copy the service address into correspondence / billing before saving.
 * Billing gets street line 1 only (no billing suite field; the billing check ignores suites).
 */
export function applySameAsService(l: Location): Location {
  const out = { ...l };
  const svc = [l.service_address_1, l.service_address_2].map((s) => s.trim()).filter(Boolean).join(', ');
  if (l.correspondence_address_same === 'Yes') {
    Object.assign(out, { correspondence_address_1: svc, correspondence_city: l.service_city, correspondence_state: l.service_state, correspondence_zip: l.service_zip });
  }
  if (l.billing_address_same === 'Yes') {
    Object.assign(out, { billing_address_1: l.service_address_1, billing_city: l.service_city, billing_state: l.service_state, billing_zip: l.service_zip });
  }
  return out;
}
