import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { makeSampleForm } from '../../../src/forms/pdf/sample-form';
import { loadSampleData } from '../../../src/sample/sample-data';
import { FormsHub, type FormChoice } from '../../../src/screens/forms/FormsHub';
import '../../../src/forms/sheet/SheetFormFiller'; // loaded up front, so the lazy import is not timed under load
import { makeRosterXlsx } from '../../forms/sheet/fixture';

function Hub(p: { onFix: () => void; closeSignal: number }) {
  const [choice, setChoice] = useState<FormChoice>('pdf');
  return <FormsHub choice={choice} onChoice={setChoice} {...p} />;
}

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('long enough');
  await seedPayers();
  await loadSampleData();
});
afterEach(() => vi.restoreAllMocks());

const choose = (u: ReturnType<typeof userEvent.setup>, name: string) =>
  u.click(within(screen.getByRole('group', { name: 'What to make' })).getByRole('button', { name }));

describe('Forms & Exports', () => {
  it('keeps the open form, location and providers when switching', async () => {
    const u = userEvent.setup();
    render(<Hub onFix={() => {}} closeSignal={0} />);
    const pdf = within(await screen.findByRole('region', { name: 'PDF form filler' }));
    expect(pdf.getByText(/original fillable PDF from the payer/)).toBeInTheDocument();
    await u.upload(pdf.getByText('Upload blank fillable PDF').querySelector('input')!, new File([await makeSampleForm() as BlobPart], 'SAMPLE_Form.pdf', { type: 'application/pdf' }));
    await u.selectOptions(await pdf.findByLabelText('Group / Facility'), 'sample-loc-1');
    await u.click(pdf.getByRole('button', { name: /^Providers:/ }));
    await u.click(pdf.getByRole('checkbox', { name: /SAMPLE-Rivera/ }));

    await choose(u, 'Payer Spreadsheets');
    expect(screen.queryByRole('region', { name: 'PDF form filler' })).toBeNull();
    const sheet = within(await screen.findByLabelText('Excel and CSV form filler', {}, { timeout: 4000 }));
    await u.upload(sheet.getByText('Upload payer Excel or CSV template').querySelector('input')!, new File([await makeRosterXlsx() as BlobPart], 'SAMPLE_Roster.xlsx'));
    expect(await sheet.findByRole('button', { name: /^Groups \/ Facilities: .*North Austin/ })).toBeInTheDocument();
    await u.click(sheet.getByRole('button', { name: /^Providers:/ }));
    expect(sheet.getByRole('checkbox', { name: /SAMPLE-Rivera/ })).toBeChecked();
    expect(sheet.getByRole('checkbox', { name: /SAMPLE-Okafor/ })).not.toBeChecked();
    await u.click(sheet.getByRole('checkbox', { name: /SAMPLE-Okafor/ }));

    await choose(u, 'PDF Forms');
    expect(screen.getByRole('table', { name: 'Field mapper' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Providers:.*SAMPLE-Okafor/ })).toBeInTheDocument();
  }, 20_000);

  it('Roster Export keeps its payer picks, and a tab click closes the layout editor', async () => {
    const u = userEvent.setup();
    const { rerender } = render(<Hub onFix={() => {}} closeSignal={0} />);
    await choose(u, 'Roster Export');
    const payers = async () => u.click(await screen.findByRole('button', { name: /^Payers:/ }));
    await payers();
    await u.click(await screen.findByRole('checkbox', { name: 'Cigna' }));
    await choose(u, 'PDF Forms');
    await choose(u, 'Roster Export');
    await payers();
    expect(screen.getByRole('checkbox', { name: 'Cigna' })).toBeChecked();

    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await u.click(screen.getByRole('button', { name: 'Edit layout: Aetna' }));
    await u.click(screen.getAllByRole('checkbox', { name: 'Required' })[0]);
    await u.keyboard('{Escape}');
    expect(ask).toHaveBeenCalledOnce();
    expect(screen.getByRole('dialog', { name: 'Edit export layout' })).toBeInTheDocument();
    rerender(<Hub onFix={() => {}} closeSignal={1} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    await payers();
    expect(screen.getByRole('checkbox', { name: 'Cigna' })).toBeChecked();
  });
});
