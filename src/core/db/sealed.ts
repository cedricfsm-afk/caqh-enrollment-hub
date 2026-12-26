import type { DBCore, DBCoreCursor, DBCoreTable, Middleware } from 'dexie';
import { isSealed, openRow, sealRow } from '../crypto/row-crypto';

/**
 * `meta` rows that must be readable while locked, or can't be turned into text (the folder handle).
 * None holds provider details. Everything else in the database is encrypted.
 */
export const PLAIN_META: ReadonlySet<string> = new Set([
  'keyring', 'recovery', 'username', 'terms', 'persisted', 'auto_backup', 'auto_backup_dir', 'hq_key', 'hq_status',
]);
export const isPlain = (table: string, id: unknown): boolean => table === 'meta' && PLAIN_META.has(id as string);

type Row = Record<string, unknown>;
const at = (row: Row, path: string | string[] | null | undefined): unknown =>
  (Array.isArray(path) ? path.map((p) => row[p]) : row[path as string]);

function sealedTable(down: DBCoreTable): DBCoreTable {
  const { name, schema } = down;
  const idPath = schema.primaryKey.keyPath;
  const lookups = [...new Set([idPath, ...schema.indexes.map((i) => i.keyPath)].flat())].filter((f): f is string => !!f && f !== 'e');
  const seal = (row: Row) => {
    const id = at(row, idPath);
    return isPlain(name, id) ? row : sealRow(name, id, row, Object.fromEntries(lookups.filter((f) => f in row).map((f) => [f, row[f]])));
  };
  // Rows saved before encryption, until sealExisting() gets to them, come through as they are.
  const open = (row: unknown) => (isSealed(row) ? openRow(name, at(row, idPath), row) : row);

  return {
    ...down,
    mutate: (req) => {
      // A database version upgrade runs while locked. What it rewrites is encrypted at the next unlock.
      const upgrading = (req.trans as unknown as IDBTransaction).mode === 'versionchange';
      return down.mutate(!upgrading && (req.type === 'add' || req.type === 'put') ? { ...req, values: req.values.map(seal) } : req);
    },
    get: (req) => down.get(req).then(open),
    getMany: (req) => down.getMany(req).then((rows) => rows.map(open)),
    query: (req) => down.query(req).then((r) => (req.values ? { ...r, result: r.result.map(open) } : r)),
    openCursor: (req) => down.openCursor(req).then((c) => (c && req.values ? sealedCursor(c, open) : c)),
  };
}

function sealedCursor(cursor: DBCoreCursor, open: (row: unknown) => unknown): DBCoreCursor {
  let raw: unknown, opened: unknown;
  return Object.create(cursor, {
    continue: { value: (key?: unknown) => (key === undefined ? cursor.continue() : cursor.continue(key)) },
    continuePrimaryKey: { value: (key: unknown, id: unknown) => cursor.continuePrimaryKey(key, id) },
    key: { get: () => cursor.key },
    primaryKey: { get: () => cursor.primaryKey },
    value: {
      get: () => {
        if (raw !== cursor.value) {
          raw = cursor.value;
          opened = open(raw);
        }
        return opened;
      },
    },
  }) as DBCoreCursor;
}

/** Encrypts on the way to disk and decrypts on the way back, below everything else Dexie does. */
export const sealedMiddleware: Middleware<DBCore> = {
  stack: 'dbcore', name: 'sealed', level: -10,
  create: (down) => ({ ...down, table: (name) => sealedTable(down.table(name)) }),
};
