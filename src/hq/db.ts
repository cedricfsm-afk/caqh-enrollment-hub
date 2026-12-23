import Dexie, { type EntityTable } from 'dexie';

/** A record encrypted with HQ's data key (see vault.ts). */
export interface SealedRow { id: string; iv: string; ct: string }

/** Admin HQ's own database, apart from the app's. Clearing one never touches the other. */
export class HqDB extends Dexie {
  meta!: EntityTable<{ key: string; value: unknown }, 'key'>;
  members!: EntityTable<SealedRow, 'id'>;
  customers!: EntityTable<SealedRow, 'id'>;

  constructor() {
    super('providerkeep-hq');
    this.version(1).stores({ meta: 'key', members: 'id', customers: 'id' });
  }
}

export const hq = new HqDB();
