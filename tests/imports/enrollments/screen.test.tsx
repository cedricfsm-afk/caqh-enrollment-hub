import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { AuditLogView } from '../../../src/screens/audit/AuditLogView';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { upsert } from '../../../src/core/db/repo';
import { loadSampleData } from '../../../src/sample/sample-data';
import { EnrollImport } from '../../../src/imports/enrollments/EnrollImport';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('long enough');
  await seedPayers();
  await loadSampleData();
});

const paste = async (u: ReturnType<typeof userEvent.setup>, rows: string[][]) => {
  await u.click(screen.getByLabelText(/Or paste rows/));
  await u.paste(rows.map((r) => r.join('\t')).join('\n'));
  await u.click(screen.getByRole('button', { name: 'Use pasted rows' }));
};

it('paste, match a word and a payer, import, then undo from the Audit Log', async () => {
  const u = userEvent.setup();
  const p = (await db.providers.get('sample-prov-1'))!;
  const l = (await db.locations.get('sample-loc-1'))!;
  const before = JSON.stringify(await db.enrollments.toArray());
  const onClose = vi.fn();
  const view = render(<EnrollImport onClose={onClose} onAudit={() => undefined} />);
  await paste(u, [['NPI', 'Location', 'Payer', 'Status', 'Color'],
    [p.individual_npi, l.service_location_name, 'Cigna', 'Waiting', 'red'],
    [p.individual_npi, l.service_location_name, 'Lone Star Mutual', 'Draft', ''],
    [p.individual_npi, l.service_location_name, 'Aetna', 'Approved', '']]);
  expect(screen.getByText('Not imported: Color.')).toBeInTheDocument();
  await u.selectOptions(screen.getByLabelText(/Status "Waiting"/), 'In Review');
  await u.click(screen.getByRole('button', { name: 'Preview' }));

  const dialog = screen.getByRole('dialog', { name: 'Import existing enrollments' });
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'New 1' })).toBeInTheDocument());
  expect(within(dialog).getByRole('button', { name: 'Import 1 row' })).toBeEnabled(); // existing rows are skipped by default
  await u.click(within(dialog).getByRole('button', { name: 'Needs a match 1' }));
  await u.selectOptions(within(dialog).getByLabelText('Row 3 payer'), 'Molina');
  expect(within(dialog).getByLabelText('Row 3 payer')).toBeInTheDocument(); // still there to check or change
  await u.selectOptions(within(dialog).getByLabelText('If it already exists'), 'update');
  await u.click(within(dialog).getByRole('button', { name: 'Import 3 rows' }));
  await within(dialog).findByText(/Added 2 enrollments and updated 1\./);
  await u.click(within(dialog).getByRole('button', { name: 'Done' }));
  expect(onClose).toHaveBeenCalled();
  view.unmount();

  // A later edit makes the undo ask first.
  await upsert('enrollments', { ...(await db.enrollments.get(['sample-prov-1', 'sample-loc-1', 'cigna']))!, status: 'Approved' }, 'ui');
  render(<AuditLogView />);
  await u.click(await screen.findByRole('button', { name: /BULK_ENROLLMENT_IMPORT.*3 enrollments from pasted rows/ }));
  await screen.findByText(/Enrollment: SAMPLE-.* · Molina/);
  await u.click(screen.getByRole('button', { name: 'Undo whole import' }));
  expect(screen.getByRole('alertdialog')).toHaveTextContent('1 record was changed after this import');
  await u.click(screen.getByRole('button', { name: 'Undo anyway' }));
  await screen.findByText(/Undid the import of 3 enrollments/);
  expect(JSON.stringify(await db.enrollments.toArray())).toBe(before);
}, 20_000);

it('asks before closing with rows loaded, and blocks Preview until the needed columns are set', async () => {
  const u = userEvent.setup();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const onClose = vi.fn();
  render(<EnrollImport onClose={onClose} onAudit={() => undefined} />);
  await paste(u, [['Who', 'Payer'], ['SAMPLE-Rivera, Alicia', 'Cigna']]);
  expect(screen.getByRole('button', { name: 'Preview' })).toBeDisabled();
  await u.selectOptions(screen.getByLabelText('Provider name (one column)'), 'Who');
  expect(screen.getByRole('button', { name: 'Preview' })).toBeEnabled();
  await u.keyboard('{Escape}');
  expect(confirm).toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  confirm.mockRestore();
});
