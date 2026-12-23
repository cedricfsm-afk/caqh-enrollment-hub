import Dexie, { type EntityTable, type Table } from 'dexie';
import type { ProviderLogin } from '../logins/types';
import type {
  Assignment, AuditEntry, Enrollment, Location, MetaRow, Payer, PdfTemplate, Provider, SheetTemplate,
} from '../model/types';

export class HubDB extends Dexie {
  providers!: EntityTable<Provider, 'provider_id'>;
  locations!: EntityTable<Location, 'location_id'>;
  assignments!: Table<Assignment, [string, string]>;
  enrollments!: Table<Enrollment, [string, string, string]>;
  payers!: EntityTable<Payer, 'payer_id'>;
  audit_log!: EntityTable<AuditEntry, 'log_id'>;
  meta!: EntityTable<MetaRow, 'key'>;
  /** Phase 5: blank fillable forms + their field mappings (no provider data). */
  pdf_templates!: EntityTable<PdfTemplate, 'template_id'>;
  /** Blank Excel/CSV roster templates + their column mappings (no provider data). */
  sheet_templates!: EntityTable<SheetTemplate, 'template_id'>;

  /** Website logins. Usernames, passwords and notes are encrypted (src/logins). */
  logins!: EntityTable<ProviderLogin, 'login_id'>;

  // The app is called ProviderKeep now. This name must stay: changing it would hide everyone's saved data.
  constructor(name = 'caqh-hub') {
    super(name);
    this.version(1).stores({
      providers: 'provider_id, individual_npi, caqh_id, legal_last_name',
      locations: 'location_id',
      assignments: '[provider_id+location_id], provider_id, location_id',
      enrollments: '[provider_id+location_id+payer_id], provider_id, location_id, payer_id',
      payers: 'payer_id, sort_order',
      audit_log: 'log_id, timestamp, entity_id',
      meta: 'key',
    });
    this.version(2).stores({ pdf_templates: 'template_id, name' });
    this.version(3).stores({ sheet_templates: 'template_id, name' });
    // v4: Tax IDs are kept digits only. Same stores; only strips dashes/spaces from saved EINs (no data lost).
    this.version(4).stores({}).upgrade((tx) => tx.table('locations').toCollection().modify((l: Location) => {
      if (typeof l.ein_tin === 'string' && /\D/.test(l.ein_tin) && /^[\d\s-]+$/.test(l.ein_tin)) l.ein_tin = l.ein_tin.replace(/\D/g, '');
    }));
    this.version(5).stores({ logins: 'login_id, provider_id' });
  }
}

export const db = new HubDB();
