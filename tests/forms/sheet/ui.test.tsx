import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { loadSampleData } from '../../../src/sample/sample-data';
import { SheetFormFiller } from '../../../src/forms/sheet/SheetFormFiller';
import { inspectXlsx } from '../../../src/files/xlsx';
import { makeRosterXlsx } from './fixture';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('long enough');
  await seedPayers();
  await loadSampleData();
});

const uploadInput = () => screen.getByText('Upload payer Excel or CSV template').querySelector('input')!;

describe('Excel / CSV form filler screen', () => {
  it('rejects old .xls files with a clear message', async () => {
    const u = userEvent.setup({ applyAccept: false });
    render(<SheetFormFiller />);
    await u.upload(uploadInput(), new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])], 'old.xls'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Save As → Excel Workbook \(\.xlsx\)/);
  });

  it('upload xlsx → suggested columns → save → pick location + providers → download filled workbook', async () => {
    const u = userEvent.setup();
    const created: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => { created.push(b as Blob); return 'blob:x'; });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<SheetFormFiller />);
    const file = new File([await makeRosterXlsx() as BlobPart], 'SAMPLE_Payer_Roster.xlsx');
    await u.upload(uploadInput(), file);
    expect(await screen.findByRole('status')).toHaveTextContent('Found 14 columns on sheet "Roster & Locations"');
    expect(screen.getByLabelText('Sheet to fill')).toHaveValue('Roster & Locations');
    expect(screen.getByLabelText('Header row')).toHaveValue(2);
    expect(screen.getByLabelText('First row to fill')).toHaveValue(4);
    expect(screen.getByRole('radio', { name: 'One row per provider at each location' })).toBeChecked();
    expect(screen.getByLabelText('Source for column E')).toHaveAttribute('data-value', 'provider.legal_first_name');
    expect(screen.getByLabelText('Source for column I')).toHaveAttribute('data-value', ''); // SSN never suggested
    await u.click(screen.getByLabelText('Source for column I'));
    await u.keyboard('ssn unmasked{Enter}');
    expect(screen.getByText(/FULL SSN/)).toBeInTheDocument();
    expect(screen.getByRole('note', { name: 'Auto-suggested matches' })).toHaveTextContent(/columns were matched automatically/);

    await u.click(screen.getByRole('button', { name: 'Save Template' }));
    const saved = within(screen.getByRole('group', { name: 'Saved spreadsheet templates' }));
    expect(await saved.findByRole('button', { name: 'SAMPLE Payer Roster' })).toBeInTheDocument();
    const [t] = await db.sheet_templates.toArray();
    expect(t).toMatchObject({ kind: 'xlsx', header_row: 2, first_data_row: 4, row_mode: 'provider_location' });
    expect(t.mapping.I).toBe('provider.ssn_full');

    await u.click(screen.getByRole('button', { name: 'Groups / Facilities: None' }));
    await u.click(await screen.findByLabelText(/North Austin/));
    await u.click(screen.getByRole('button', { name: 'Providers: None' }));
    await u.click(screen.getByRole('button', { name: 'Everyone at this facility' }));
    const download = screen.getByRole('button', { name: 'Download filled Excel file' });
    expect(download.compareDocumentPosition(screen.getByRole('table', { name: 'Column mapper' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await u.click(screen.getByRole('button', { name: 'Download filled Excel file' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/Filled 2 rows: SAMPLE-Payer-Roster_.*\.xlsx/));
    const r = await inspectXlsx(new Uint8Array(await created.at(-1)!.arrayBuffer()));
    if (!r.ok) throw new Error('bad output');
    const head = r.sheets[1].head;
    expect([head[3][4], head[3][6], head[3][8]]).toEqual(['Grace', 'SAMPLE-Nguyen', '900556666']);
    expect([head[4][4], head[4][9]]).toEqual(['Alicia', 'Y']);
    expect((await db.audit_log.toArray()).some((e) => e.action_type === 'SHEET_FORM_GENERATE' && e.changes[1].after === 'Yes')).toBe(true);
  });
});
