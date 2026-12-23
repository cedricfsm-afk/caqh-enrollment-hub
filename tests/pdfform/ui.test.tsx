import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PDFDocument } from 'pdf-lib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lock, setupPasscode } from '../../src/crypto/keyring';
import { db } from '../../src/db/db';
import { seedPayers } from '../../src/db/payers';
import { PdfFormFiller } from '../../src/pdfform/PdfFormFiller';
import { makeSampleForm } from '../../src/pdfform/sample-form';
import { loadSampleData } from '../../src/sample/sample-data';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await seedPayers();
  await setupPasscode('long enough');
  await loadSampleData();
});

const pdfFile = (bytes: Uint8Array, name: string) => new File([bytes as BlobPart], name, { type: 'application/pdf' });
const uploadInput = () => screen.getByText('Upload blank fillable PDF').querySelector('input')!;

describe('PDF form filler screen', () => {
  it('warns clearly on a flat PDF', async () => {
    const u = userEvent.setup();
    render(<PdfFormFiller />);
    const flat = await PDFDocument.create();
    flat.addPage();
    await u.upload(uploadInput(), pdfFile(await flat.save(), 'flat.pdf'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/no fillable fields/);
    expect(screen.queryByRole('table', { name: 'Field mapper' })).toBeNull();
  });

  it('upload → auto-suggest → save → generate a zip for 2 providers', async () => {
    const u = userEvent.setup();
    const created: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => { created.push(b as Blob); return 'blob:x'; });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<PdfFormFiller />);
    await u.upload(uploadInput(), pdfFile(await makeSampleForm(), 'SAMPLE_Test_Form.pdf'));
    expect(await screen.findByRole('status')).toHaveTextContent(/Found 23 fillable fields and auto-matched \d+/);
    // Auto-matched on upload by default; the full SSN never is.
    expect(screen.getByLabelText('Source for Group NPI')).toHaveValue('location.group_npi');
    expect(screen.getByLabelText('Source for SSN')).toHaveValue('');

    expect(screen.getByLabelText('Source for Group NPI')).toHaveValue('location.group_npi');
    expect(screen.getByLabelText('Source for SSN')).toHaveValue('');
    const auto = screen.getByRole('note', { name: 'Auto-suggested matches' });
    expect(auto).toHaveTextContent(/fields were matched automatically/);
    await u.selectOptions(screen.getByLabelText('Source for SSN'), 'provider.ssn_full');
    expect(screen.getByText(/FULL SSN/)).toBeInTheDocument();

    await u.click(screen.getByRole('button', { name: 'Save Template' }));
    const saved = within(screen.getByRole('group', { name: 'Saved templates' }));
    expect(await saved.findByRole('button', { name: 'SAMPLE Test Form' })).toBeInTheDocument();
    expect((await db.pdf_templates.toArray())[0].mapping.SSN).toBe('provider.ssn_full');

    const who = within(screen.getByRole('group', { name: 'Providers to generate' }));
    await u.click(who.getByLabelText(/SAMPLE-Rivera/));
    await u.click(who.getByLabelText(/SAMPLE-Nguyen/));
    expect(screen.getByRole('radio', { name: 'Keep Fields Editable' })).toBeChecked();
    await u.click(screen.getByRole('button', { name: 'Generate 2 PDFs (.zip)' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/Generated 2 PDFs: Batch_2_SAMPLE-Test-Form_.*\.zip/));
    expect(created.at(-1)?.type).toBe('application/zip');
  });
});
