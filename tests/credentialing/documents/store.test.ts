// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { pruneOlderThan, revertEntry } from '../../../src/credentialing/audit/audit';
import { applyRestore, exportFiles, exportBackup, readBackup, restoreBackup, restoreFiles } from '../../../src/backup/backup';
import { db } from '../../../src/core/db/db';
import { deleteLocation, deleteProvider } from '../../../src/core/db/repo';
import { MAX_FILE, attachFile, fileBytes, fileProblem, filesOf, lettersOf, mimeOf, missingFiles, purgeFiles, removeFile } from '../../../src/credentialing/documents/store';
import { blankEnrollment, blankLocation, blankProvider } from '../../../src/core/model/factories';
import { mergeProviders } from '../../../src/credentialing/readiness/merge';
import { unlocked } from '../../unlocked';

const P = { owner_type: 'provider' as const, owner_id: 'p' };
const L = { owner_type: 'location' as const, owner_id: 'l' };
const bytes = (n: number, fill = 7) => new Uint8Array(n).fill(fill);
const lastLog = async (type: string, action = 'DELETE') => (await db.audit_log.orderBy('timestamp').reverse().toArray()).find((e) => e.entity_type === type && e.action_type === action)!;

beforeEach(async () => {
  await unlocked();
  await db.providers.bulkAdd([{ ...blankProvider('p'), legal_last_name: 'SAMPLE-One' }, { ...blankProvider('q'), legal_last_name: 'SAMPLE-Two' }]);
  await db.locations.add({ ...blankLocation('l'), service_location_name: 'SAMPLE Clinic' });
});

describe('attached files', () => {
  it('keeps the file, ticks its document and logs it with a name', async () => {
    const f = await attachFile(P, 'State License', 'SAMPLE.PDF', bytes(3000));
    expect(f).toMatchObject({ mime: 'application/pdf', size: 3000 });
    expect(await fileBytes(f.file_id)).toEqual(bytes(3000));
    expect((await db.providers.get('p'))!.documents).toMatchObject([{ doc_type: 'State License', file_present: true }]);
    expect((await lastLog('doc_files', 'CREATE')).entity_label).toBe('State License, SAMPLE-One');
    await attachFile(L, 'W-9', 'w9.png', bytes(10));
    expect((await db.locations.get('l'))!.documents).toMatchObject([{ doc_type: 'W-9', file_present: true }]);
    expect((await lastLog('doc_files', 'CREATE')).entity_label).toBe('W-9, SAMPLE Clinic');
  });

  it('refuses empty and oversized files, and only trusts three endings', async () => {
    expect(fileProblem({ name: 'a.pdf', size: 0 })).toMatch(/empty/);
    expect(fileProblem({ name: 'a.pdf', size: MAX_FILE + 1 })).toMatch(/limit is 20.0 MB/);
    expect(mimeOf('x.html')).toBe('application/octet-stream');
    expect(mimeOf('x.svg')).toBe('application/octet-stream');
    await expect(attachFile(P, 'CV', 'a.pdf', bytes(0))).rejects.toThrow(/empty/);
    expect(await db.doc_files.count()).toBe(0);
  });

  it('a removed file comes back with Revert, and is erased once the log entry is gone', async () => {
    const f = await attachFile(P, 'CV', 'cv.pdf', bytes(20));
    await removeFile(f.file_id);
    expect(await filesOf('p')).toEqual([]);
    expect(await purgeFiles()).toBe(0);
    await revertEntry((await lastLog('doc_files')).log_id);
    expect(await filesOf('p')).toHaveLength(1);
    await removeFile(f.file_id);
    await pruneOlderThan(90, new Date(Date.now() + 200 * 86_400_000));
    expect(await fileBytes(f.file_id)).toBeNull();
  });

  it('pruning never erases a file that is still on a list', async () => {
    const f = await attachFile(P, 'CV', 'cv.pdf', bytes(20));
    await pruneOlderThan(90, new Date(Date.now() + 200 * 86_400_000));
    expect(await fileBytes(f.file_id)).toEqual(bytes(20));
  });

  it.each([['provider', 'providers', () => deleteProvider('p'), P], ['facility', 'locations', () => deleteLocation('l'), L]] as const)('deleting a %s takes its files, and one Revert brings all back', async (_n, table, del, owner) => {
    await attachFile(owner, 'W-9', 'a.pdf', bytes(5));
    await attachFile(owner, 'W-9', 'b.pdf', bytes(6));
    await del();
    expect(await db.doc_files.count()).toBe(0);
    await revertEntry((await lastLog(table)).log_id);
    expect(await filesOf(owner.owner_id)).toHaveLength(2);
    expect(await missingFiles()).toBe(0);
  });

  it('merging two providers keeps the files of both', async () => {
    await attachFile(P, 'CV', 'a.pdf', bytes(5));
    await attachFile({ ...P, owner_id: 'q' }, 'CV', 'b.pdf', bytes(6));
    await mergeProviders((await db.providers.get('p'))!, (await db.providers.get('q'))!, {});
    expect((await filesOf('p')).map((f) => f.file_name).sort()).toEqual(['a.pdf', 'b.pdf']);
  });

  it('a welcome letter belongs to its enrollment: on no checklist, not among the documents, and it follows a merge', async () => {
    await db.enrollments.bulkAdd([{ ...blankEnrollment('p', 'l', 'aetna'), plans: ['HMO'] }, { ...blankEnrollment('q', 'l', 'aetna'), plans: ['hmo', 'PPO'] }]);
    const enrollment = { location_id: 'l', payer_id: 'aetna' };
    await attachFile({ ...P, owner_id: 'q', enrollment }, 'Welcome Letter', 'welcome.pdf', bytes(5));
    expect((await db.providers.get('q'))!.documents).toEqual([]);
    expect(await filesOf('q')).toEqual([]);
    await mergeProviders((await db.providers.get('p'))!, (await db.providers.get('q'))!, {});
    expect(await lettersOf('p')).toMatchObject([{ file_name: 'welcome.pdf', enrollment }]);
    expect((await db.enrollments.get(['p', 'l', 'aetna']))!.plans).toEqual(['HMO', 'PPO']);
  });
});

describe('files in backups', () => {
  it('one backup file holds everything while it is small', async () => {
    const f = await attachFile(P, 'CV', 'a.pdf', bytes(500, 3));
    const out = await exportFiles('backup phrase');
    expect(out).toHaveLength(1);
    await unlocked();
    expect((await restoreBackup(out[0].blob, 'backup phrase')).ok).toBe(true);
    expect(await fileBytes(f.file_id)).toEqual(bytes(500, 3));
    expect(await missingFiles()).toBe(0);
  });

  it('splits when large; the parts can come later, change no records and never repeat a file', async () => {
    for (let i = 0; i < 5; i++) await attachFile(P, 'CV', `${i}.pdf`, bytes(100, i));
    const out = await exportFiles('backup phrase', new Date(2026, 11, 24), 250);
    expect(out.map((o) => o.name)).toEqual(['caqh-roster-backup-2026-12-24.enc.json', ...[1, 2, 3].map((n) => `providerkeep-documents-2026-12-24-${n}-of-3.enc.json`)]);
    await unlocked();
    await restoreBackup(out[0].blob, 'backup phrase');
    expect(await missingFiles()).toBe(5);
    let added = 0;
    for (const o of [...out.slice(1), out[1]]) {
      const r = await readBackup(o.blob, 'backup phrase');
      if (!r.ok) throw new Error(r.error);
      expect(r.payload.part).toBe('documents');
      added += await restoreFiles(r.payload);
    }
    expect(added).toBe(5);
    expect(await missingFiles()).toBe(0);
    expect(await db.providers.count()).toBe(2);
  });

  it('a backup from before files existed leaves the files here alone, and merge brings new ones', async () => {
    const f = await attachFile(P, 'CV', 'a.pdf', bytes(50));
    const r = await readBackup(await exportBackup('backup phrase'), 'backup phrase');
    if (!r.ok) throw new Error(r.error);
    const { doc_files: _f, doc_blobs: _b, ...old } = r.payload;
    void [_f, _b];
    expect((await applyRestore(old, 'replace')).ok).toBe(true);
    expect(await filesOf('p')).toHaveLength(1);
    await unlocked();
    expect((await applyRestore(r.payload, 'merge')).ok).toBe(true);
    expect(await fileBytes(f.file_id)).toEqual(bytes(50));
  });
});
