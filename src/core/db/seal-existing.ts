import type { IndexableType } from 'dexie';
import { isSealed, openRow, sealRow } from '../crypto/row-crypto';
import { db } from './db';
import { isPlain } from './sealed';

const CHUNK = 100;

/** Same content. A field set to undefined counts as missing. */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Object.prototype.toString.call(a) !== Object.prototype.toString.call(b)) return false;
  const [x, y] = [a, b] as Record<string, unknown>[];
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => same(x[k], y[k]));
}

/** Ids of rows not encrypted yet, per table. Uses the index on the marker, so no row is read. */
async function readable(): Promise<{ table: string; ids: IndexableType[] }[]> {
  const out = [];
  for (const t of db.tables) {
    const done = new Set((await t.where('e').equals(1).primaryKeys()).map((k) => JSON.stringify(k)));
    const ids = (await t.toCollection().primaryKeys()).filter((k) => !done.has(JSON.stringify(k)) && !isPlain(t.name, k));
    if (ids.length) out.push({ table: t.name, ids });
  }
  return out;
}

/** In one transaction, so a record saved halfway through the count is not taken for an unencrypted one. */
export const countReadable = async (): Promise<number> =>
  (await db.transaction('r', db.tables, readable)).reduce((n, t) => n + t.ids.length, 0);

/**
 * Encrypts whatever was saved before encryption covered everything. One transaction, and each row is opened again
 * and compared before it replaces the old one: either all of it is done, or nothing changes. Gives the number of rows.
 */
export async function sealExisting(): Promise<number> {
  return db.transaction('rw', db.tables, async () => {
    let n = 0;
    for (const { table, ids } of await readable()) {
      for (let i = 0; i < ids.length; i += CHUNK) {
        const part = ids.slice(i, i + CHUNK);
        const rows = (await db.table(table).bulkGet(part)) as Record<string, unknown>[];
        rows.forEach((row, j) => {
          const sealed = sealRow(table, part[j], row, {});
          if (!isSealed(sealed) || !same(row, openRow(table, part[j], sealed))) throw new Error(`A saved record in ${table} did not come back the same.`);
        });
        await db.table(table).bulkPut(rows);
        n += rows.length;
      }
    }
    return n;
  });
}
