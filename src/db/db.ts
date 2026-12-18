import Dexie, { type EntityTable, type Table } from 'dexie';
import type {
  Assignment, AuditEntry, Enrollment, Location, MetaRow, Payer, Provider,
} from '../model/types';

export class HubDB extends Dexie {
  providers!: EntityTable<Provider, 'provider_id'>;
  locations!: EntityTable<Location, 'location_id'>;
  assignments!: Table<Assignment, [string, string]>;
  enrollments!: Table<Enrollment, [string, string, string]>;
  payers!: EntityTable<Payer, 'payer_id'>;
  audit_log!: EntityTable<AuditEntry, 'log_id'>;
  meta!: EntityTable<MetaRow, 'key'>;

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
  }
}

export const db = new HubDB();
