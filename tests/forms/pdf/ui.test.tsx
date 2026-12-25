import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PDFDocument } from 'pdf-lib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { PdfFormFiller } from '../../../src/forms/pdf/PdfFormFiller';
import { makeSampleForm } from '../../../src/forms/pdf/sample-form';
import { loadSampleData } from '../../../src/sample/sample-data';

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
    expect(screen.getByLabelText('Source for Group NPI')).toHaveAttribute('data-value', 'location.group_npi');
    expect(screen.getByLabelText('Source for SSN')).toHaveAttribute('data-value', '');

    expect(screen.getByLabelText('Source for Group NPI')).toHaveAttribute('data-value', 'location.group_npi');
    expect(screen.getByLabelText('Source for SSN')).toHaveAttribute('data-value', '');
    const auto = screen.getByRole('note', { name: 'Auto-suggested matches' });
    expect(auto).toHaveTextContent(/fields were matched automatically/);
    await u.click(screen.getByLabelText('Source for SSN'));
    await u.keyboard('ssn unmasked{Enter}');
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

  it('fills a form for a facility with no provider, and opens it that way next time', async () => {
    const u = userEvent.setup();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<PdfFormFiller />);
    await u.upload(uploadInput(), pdfFile(await makeSampleForm(), 'SAMPLE_Test_Form.pdf'));
    await screen.findByRole('table', { name: 'Field mapper' });
    await u.click(screen.getByRole('button', { name: 'Group / Facility only' }));
    expect(screen.queryByRole('button', { name: /^Providers:/ })).toBeNull();
    expect(screen.getByLabelText('Source for Provider Last Name')).toHaveAttribute('data-value', '');
    expect(screen.getByLabelText('Source for Group NPI')).toHaveAttribute('data-value', 'location.group_npi');
    await u.click(screen.getByLabelText('Source for SSN'));
    expect(screen.getByRole('option', { name: /Group NPI/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /SSN \(FULL/ })).toBeNull();
    await u.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'Generate PDF' })).toBeDisabled();
    await u.click(screen.getByRole('button', { name: 'Groups / Facilities: None' }));
    await u.click(await screen.findByRole('checkbox', { name: /North Austin/ }));
    await u.click(screen.getByRole('button', { name: 'Generate PDF' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/Generated 1 PDF: SAMPLE-.*North-Austin_SAMPLE-Test-Form_/));
    expect((await db.audit_log.toArray()).find((e) => e.action_type === 'PDF_FORM_GENERATE')?.changes[0]).toMatchObject({ field: 'facilities' });
    await u.click(screen.getByRole('button', { name: 'Save Template' }));
    const saved = await within(screen.getByRole('group', { name: 'Saved templates' })).findByRole('button', { name: 'SAMPLE Test Form' });
    expect((await db.pdf_templates.toArray())[0].fill_for).toBe('facility');
    await u.click(screen.getByRole('button', { name: 'Providers' }));
    expect(screen.getByLabelText('Source for Provider Last Name')).toHaveAttribute('data-value', 'provider.legal_last_name');
    await u.click(saved);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('It is set up for a group or facility only.'));
    expect(screen.getByRole('button', { name: 'Group / Facility only' })).toHaveAttribute('aria-pressed', 'true');
  });
});
