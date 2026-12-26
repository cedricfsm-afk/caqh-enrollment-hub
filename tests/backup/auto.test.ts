// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTO_KEY, EVERY_MS, autoFileName, chooseFolder, dirStore, loadAuto, runAuto, setAutoOn, toKeep, type AutoFile, type AutoState } from '../../src/backup/auto';
import { buildPayload, readBackup } from '../../src/backup/backup';
import * as keyring from '../../src/core/crypto/keyring';
import { attachFile } from '../../src/credentialing/documents/store';
import { db } from '../../src/core/db/db';
import { upsert } from '../../src/core/db/repo';
import { blankProvider } from '../../src/core/model/factories';
import { loadSampleData } from '../../src/sample/sample-data';
import { FakeDir } from './fake-dir';

let dir: FakeDir;
let held: FakeDir | undefined;
const T0 = new Date(2026, 11, 23, 9, 14);
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
const names = () => [...dir.files.keys()].sort();
const edit = (id: string) => upsert('providers', { ...blankProvider(id), legal_last_name: 'SAMPLE-New' }, 'ui');

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: T0 });
  held = undefined;
  dir = new FakeDir();
  // IndexedDB can't copy a fake folder, so it is held here.
  vi.spyOn(dirStore, 'get').mockImplementation(async () => held?.dir);
  vi.spyOn(dirStore, 'set').mockImplementation(async (d) => { held = d as unknown as FakeDir; });
  keyring.lock();
  await db.delete();
  await db.open();
  await keyring.setupPasscode('first passcode');
  await loadSampleData();
  await chooseFolder(dir.dir);
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('saving', () => {
  it('saves at once after a folder is picked, and the file opens with the app passcode', async () => {
    expect(await runAuto()).toBe('saved');
    expect(names()).toEqual(['providerkeep-auto-backup-2026-12-23-0914.enc.json']);
    const r = await readBackup(dir.files.get(names()[0])!, 'first passcode');
    expect(r.ok && r.payload.providers.length).toBe(await db.providers.count());
    expect(await loadAuto()).toMatchObject({ on: true, folder: 'Hub Backups', error: null, lastSavedAt: T0.toISOString() });
  });

  it('waits 12 hours, then saves only if something changed', async () => {
    await runAuto();
    await edit('n1');
    later(EVERY_MS - 1000);
    expect(await runAuto()).toBe('not_due');
    later(1000);
    expect(await runAuto()).toBe('saved');
    later(EVERY_MS);
    expect(await runAuto()).toBe('unchanged');
    expect(await runAuto()).toBe('not_due');
    expect(names()).toHaveLength(2);
  });

  it('before the app locks, saves early if something changed', async () => {
    await runAuto();
    later(60_000);
    expect(await runAuto({ early: true })).toBe('unchanged');
    await edit('n1');
    expect(await runAuto()).toBe('not_due');
    expect(await runAuto({ early: true })).toBe('saved');
    expect(names()).toHaveLength(2);
  });

  it('notices a change the edit counter does not count', async () => {
    await runAuto();
    await db.pdf_templates.add({ template_id: 't', name: 'SAMPLE', file_name: 's.pdf', pdf_bytes: new Uint8Array([1]), mapping: {}, created_at: '', updated_at: '' });
    later(EVERY_MS);
    expect(await runAuto()).toBe('saved');
  });

  it('saves at once after a passcode change', async () => {
    await runAuto();
    await keyring.changePasscode('first passcode', 'second passcode');
    later(60_000);
    expect(await runAuto()).toBe('saved');
    expect((await readBackup(dir.files.get(names()[1])!, 'second passcode')).ok).toBe(true);
  });

  it('is due when the clock was set back', async () => {
    await runAuto();
    await edit('n1');
    later(-48 * 3_600_000);
    expect(await runAuto()).toBe('saved');
  });

  it('saves again when the latest file was deleted, even with no change', async () => {
    await runAuto();
    dir.files.clear();
    later(EVERY_MS);
    expect(await runAuto()).toBe('saved');
  });

  it('never overwrites a file it finds in the folder', async () => {
    dir.files.set(autoFileName(T0), new Blob(['someone else']));
    expect(await runAuto()).toBe('saved');
    expect(await dir.files.get(autoFileName(T0))!.text()).toBe('someone else');
    expect(names()).toContain('providerkeep-auto-backup-2026-12-23-0914-2.enc.json');
  });

  it('does nothing when off or locked, and shows no error', async () => {
    await setAutoOn(false);
    expect(await runAuto()).toBe('off');
    await setAutoOn(true);
    keyring.lock();
    expect(await runAuto()).toBe('locked');
    expect(names()).toEqual([]);
    expect((await loadAuto())!.error).toBeNull();
  });

  it('locking part way through saves nothing and is not an error', async () => {
    const rows = await db.providers.toArray();
    vi.spyOn(db.providers, 'toArray').mockImplementation((async () => { keyring.lock(); return rows; }) as never);
    expect(await runAuto()).toBe('locked');
    expect(names()).toEqual([]);
    expect(await loadAuto()).toMatchObject({ error: null, lastSavedAt: null });
  });

  it('keeps its settings out of the backup', async () => {
    await runAuto();
    expect((await buildPayload()).meta!.map((m) => m.key)).not.toContain(AUTO_KEY);
  });
});

describe('attached files', () => {
  const add = (name: string) => attachFile({ owner_type: 'provider', owner_id: 'sample-prov-1' }, 'CV', name, new Uint8Array(40).fill(1));
  const packs = () => names().filter((n) => n.startsWith('providerkeep-documents-'));

  it('saves each file once, in a file of its own, and never in the regular backup', async () => {
    await add('a.pdf');
    expect(await runAuto()).toBe('saved');
    expect(packs()).toHaveLength(1);
    const main = await readBackup(dir.files.get(names().find((n) => n.includes('auto-backup'))!)!, 'first passcode');
    expect(main.ok && [main.payload.doc_files!.length, main.payload.doc_blobs]).toEqual([1, undefined]);
    later(EVERY_MS);
    expect(await runAuto()).toBe('unchanged');
    await add('b.pdf');
    later(EVERY_MS);
    expect(await runAuto()).toBe('saved');
    expect(packs()).toHaveLength(2);
    const second = await readBackup(dir.files.get(packs()[1])!, 'first passcode');
    expect(second.ok && second.payload.doc_blobs!.length).toBe(1);
  });

  it('saves them again after a passcode change, then clears the ones with the old passcode', async () => {
    await add('a.pdf');
    await runAuto();
    const old = packs()[0];
    await keyring.changePasscode('first passcode', 'second passcode');
    later(60_000);
    expect(await runAuto()).toBe('saved');
    expect(packs()).toHaveLength(1);
    expect(packs()[0]).not.toBe(old);
    expect((await readBackup(dir.files.get(packs()[0])!, 'second passcode')).ok).toBe(true);
  });

  it('saves them again when the document backup was deleted from the folder', async () => {
    await add('a.pdf');
    await runAuto();
    dir.files.delete(packs()[0]);
    later(EVERY_MS);
    await runAuto();
    expect(packs()).toHaveLength(1);
  });
});

describe('failures', () => {
  it('removes a file that does not read back, and clears no old copies', async () => {
    await runAuto();
    await edit('n1');
    later(EVERY_MS);
    dir.corrupt = true;
    expect(await runAuto()).toBe('failed');
    expect(names()).toHaveLength(1);
    expect(await loadAuto()).toMatchObject({ error: 'write', lastSavedAt: T0.toISOString() });
  });

  it('tells a missing folder, a full disk and a lost permission apart', async () => {
    dir.gone = true;
    await runAuto({ ask: true });
    expect((await loadAuto())!.error).toBe('missing');
    dir.gone = false;
    dir.failWrite = 'QuotaExceededError';
    await runAuto({ ask: true });
    expect((await loadAuto())!.error).toBe('write');
    expect(names()).toEqual([]);
    dir.failWrite = null;
    dir.access = 'prompt';
    await runAuto();
    expect((await loadAuto())!.error).toBe('permission');
    expect(dir.asked).toBe(0);
    expect(await runAuto({ ask: true })).toBe('saved');
    expect(dir.asked).toBe(1);
    expect((await loadAuto())!.error).toBeNull();
  });

  it('waits 15 minutes before trying again by itself', async () => {
    dir.failWrite = 'QuotaExceededError';
    await runAuto();
    dir.failWrite = null;
    later(60_000);
    expect(await runAuto()).toBe('failed');
    later(15 * 60_000);
    expect(await runAuto()).toBe('saved');
  });
});

describe('old copies', () => {
  const day = (n: number): AutoFile => ({ name: `d${n}`, at: new Date(2026, 11, 23 - n, 12).toISOString() });

  it('keeps the newest 14 and the newest of each of 8 weeks', () => {
    const kept = toKeep(Array.from({ length: 100 }, (_, i) => day(i))).map((f) => f.name);
    // 12-23-2026 is a Wednesday: Sundays, the newest of each past week, are 3, 10, 17 ... days back.
    expect(kept).toEqual([...Array.from({ length: 14 }, (_, i) => `d${i}`), 'd17', 'd24', 'd31', 'd38', 'd45']);
  });

  it('a weekly copy survives as time passes', () => {
    let files: AutoFile[] = [];
    for (let i = 200; i >= 0; i--) files = toKeep([...files, day(i), { ...day(i), name: `d${i}b`, at: new Date(2026, 11, 23 - i, 23).toISOString() }]);
    const oldest = Math.min(...files.map((f) => Date.parse(f.at)));
    expect((T0.getTime() - oldest) / 86_400_000).toBeGreaterThan(42);
    expect(files.length).toBeLessThanOrEqual(22);
  });

  it('clears only its own files, and a new folder starts a new list', async () => {
    const files = Array.from({ length: 100 }, (_, i) => day(i + 1));
    for (const f of files) dir.files.set(f.name, new Blob(['x']));
    dir.files.set('taxes.pdf', new Blob(['mine']));
    await db.meta.put({ key: AUTO_KEY, value: { ...(await loadAuto()), files } as AutoState });
    await chooseFolder(dir.dir); // same folder: list kept
    await runAuto();
    expect((await loadAuto())!.files.length).toBeLessThanOrEqual(22);
    expect(dir.files.size).toBe((await loadAuto())!.files.length + 1);
    expect(dir.files.has('taxes.pdf')).toBe(true);
    const before = dir.files.size;
    const other = new FakeDir('Other');
    await chooseFolder(other.dir);
    expect((await loadAuto())!.files).toEqual([]);
    await runAuto();
    expect(other.files.size).toBe(1);
    expect(dir.files.size).toBe(before);
  });
});
