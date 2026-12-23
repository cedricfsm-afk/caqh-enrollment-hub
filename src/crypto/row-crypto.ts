import { gcm } from '@noble/ciphers/aes.js';
import { fromB64, randomBytes, toB64 } from './b64';
import { IV_BYTES } from './kdf';

export class LockedError extends Error {
  constructor() {
    super('The app is locked. Enter your passcode to continue.');
    this.name = 'LockedError';
  }
}

/**
 * The data key as bytes, in memory only while the app is unlocked. Records use a plain-JavaScript AES-GCM because
 * the browser's own is asynchronous, and waiting for it inside an IndexedDB transaction would commit the transaction early.
 */
let rowKey: Uint8Array | null = null;
export function setRowKey(raw: Uint8Array | null): void {
  rowKey?.fill(0);
  rowKey = raw;
}

type Row = Record<string, unknown>;
/** On disk: the fields the database looks rows up by, a marker that is indexed, and everything (those fields too) encrypted. */
interface Sealed extends Row { e: 1; iv: Uint8Array; ct: Uint8Array }

export const isSealed = (r: unknown): r is Sealed =>
  !!r && (r as Row).e === 1 && ArrayBuffer.isView((r as Row).iv) && ArrayBuffer.isView((r as Row).ct);

/** Ties a record to its table and id, so one can't be passed off as another. */
const place = (table: string, id: unknown) => new TextEncoder().encode(`${table}|${JSON.stringify(id)}`);

/** `lookup` is what stays readable: ids and sort fields. File bytes at the top level of a row are kept as base64. */
export function sealRow(table: string, id: unknown, row: Row, lookup: Row): Sealed {
  if (!rowKey) throw new LockedError();
  const data: Row = {};
  const bytes: Record<string, string> = {};
  for (const [k, v] of Object.entries(row)) {
    if (ArrayBuffer.isView(v)) bytes[k] = toB64(v as Uint8Array);
    else data[k] = v;
  }
  const iv = randomBytes(IV_BYTES);
  const ct = gcm(rowKey, iv, place(table, id)).encrypt(new TextEncoder().encode(JSON.stringify({ data, bytes })));
  return { ...lookup, e: 1, iv, ct };
}

export function openRow(table: string, id: unknown, row: Sealed): Row {
  if (!rowKey) throw new LockedError();
  const text = new TextDecoder().decode(gcm(rowKey, row.iv, place(table, id)).decrypt(row.ct));
  const { data, bytes } = JSON.parse(text) as { data: Row; bytes: Record<string, string> };
  for (const [k, v] of Object.entries(bytes)) data[k] = fromB64(v);
  return data;
}
