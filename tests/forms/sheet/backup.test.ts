import { beforeEach, describe, expect, it } from 'vitest';
import { exportBackup, restoreBackup } from '../../../src/backup/backup';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { db } from '../../../src/core/db/db';
import { saveSheetTemplate } from '../../../src/forms/sheet/store';

const fresh = async (pass = 'long enough') => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode(pass);
};
beforeEach(() => fresh());

describe('backup: Excel/CSV templates', () => {
  it('round-trips saved sheet templates', async () => {
    const bytes = new TextEncoder().encode('Last Name,NPI\r\n');
    await saveSheetTemplate({
      name: 'Roster A', file_name: 'a.csv', kind: 'csv', file_bytes: bytes, sheet_name: '', header_row: 1, first_data_row: 2,
      row_mode: 'provider', mapping: { A: 'provider.legal_last_name' },
    });
    const blob = await exportBackup('backup phrase');
    await fresh('second passcode');
    expect((await restoreBackup(blob, 'backup phrase')).ok).toBe(true);
    const [t] = await db.sheet_templates.toArray();
    expect(t).toMatchObject({ name: 'Roster A', kind: 'csv', row_mode: 'provider', mapping: { A: 'provider.legal_last_name' } });
    expect(Array.from(new Uint8Array(t.file_bytes))).toEqual(Array.from(bytes));
  });
});
