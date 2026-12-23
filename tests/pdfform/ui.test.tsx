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
  await setupPasscode('long enough');
  await seedPayers();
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

  it('has the facility, providers and Generate above the field list, and the pickers before any form is open', async () => {
    const u = userEvent.setup();
    render(<PdfFormFiller />);
    const place = await screen.findByLabelText('Group / Facility');
    await u.click(screen.getByRole('button', { name: 'Providers: None' }));
    await u.click(await screen.findByLabelText(/SAMPLE-Rivera/));
    expect(screen.getByRole('button', { name: /^Providers: SAMPLE-Rivera/ })).toBeInTheDocument();
    await u.upload(uploadInput(), pdfFile(await makeSampleForm(), 'SAMPLE_Test_Form.pdf'));
    const table = await screen.findByRole('table', { name: 'Field mapper' });
    const above = (el: HTMLElement) => !!(el.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(above(place)).toBe(true);
    expect(above(screen.getByRole('button', { name: 'Generate PDF' }))).toBe(true);
  });

  it('picks everyone at the chosen facility, and finds a provider by name', async () => {
    const u = userEvent.setup();
    render(<PdfFormFiller />);
    await screen.findByRole('option', { name: /North Austin/ });
    await u.selectOptions(screen.getByLabelText('Group / Facility'), 'sample-loc-1');
    await u.click(screen.getByRole('button', { name: 'Providers: None' }));
    await u.click(await screen.findByRole('button', { name: 'Everyone at this facility' }));
    expect(screen.getByRole('checkbox', { name: /SAMPLE-Rivera/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /SAMPLE-Okafor/ })).not.toBeChecked();
    await u.type(screen.getByRole('searchbox', { name: 'Find a provider' }), 'okaf');
    expect(screen.queryByRole('checkbox', { name: /SAMPLE-Rivera/ })).toBeNull();
    expect(screen.getByRole('checkbox', { name: /SAMPLE-Okafor/ })).toBeInTheDocument();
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

    await u.click(screen.getByRole('button', { name: 'Providers: None' }));
    const who = within(screen.getByRole('group', { name: 'Providers' }));
    await u.click(who.getByLabelText(/SAMPLE-Rivera/));
    await u.click(who.getByLabelText(/SAMPLE-Nguyen/));
    expect(screen.getByRole('radio', { name: 'Keep Fields Editable' })).toBeChecked();
    await u.click(screen.getByRole('button', { name: 'Generate 2 PDFs (.zip)' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/Generated 2 PDFs: Batch_2_SAMPLE-Test-Form_.*\.zip/));
    expect(created.at(-1)?.type).toBe('application/zip');
  });
});
