import Dexie, { type EntityTable, type Table } from 'dexie';
import type { ProviderLogin } from '../model/login';
import type {
  Assignment, AuditEntry, Enrollment, Location, MetaRow, Payer, PdfTemplate, Provider, SheetTemplate, StoredBlob, StoredFile,
} from '../model/types';
import { sealedMiddleware } from './sealed';

/** Every row is encrypted on disk except ids, sort fields and a few `meta` rows: see sealed.ts. */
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

  /** Website logins. Usernames, passwords and notes are encrypted (src/credentialing/logins). */
  logins!: EntityTable<ProviderLogin, 'login_id'>;

  /** Files attached to a provider or facility: what they are. */
  doc_files!: EntityTable<StoredFile, 'file_id'>;
  /** The files themselves, apart so that a list never has to open them. */
  doc_blobs!: EntityTable<StoredBlob, 'file_id'>;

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
    // v6: rows are encrypted. Indexes on names and numbers go, because an index keeps its values readable.
    // `e` marks encrypted rows; the rows themselves are encrypted after the next unlock (seal-existing.ts).
    this.version(6).stores({
      providers: 'provider_id, e',
      locations: 'location_id, e',
      assignments: '[provider_id+location_id], provider_id, location_id, e',
      enrollments: '[provider_id+location_id+payer_id], provider_id, location_id, payer_id, e',
      payers: 'payer_id, sort_order, e',
      audit_log: 'log_id, timestamp, e',
      meta: 'key, e',
      pdf_templates: 'template_id, e',
      sheet_templates: 'template_id, e',
      logins: 'login_id, provider_id, e',
    });
    this.version(7).stores({ doc_files: 'file_id, owner_id, e', doc_blobs: 'file_id, e' });
    this.use(sealedMiddleware);
  }
}

export const db = new HubDB();
