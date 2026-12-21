import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/db/db';
import { seedPayers } from '../../src/db/payers';
import { lock, setupPasscode } from '../../src/crypto/keyring';
import { RosterExportDialog } from '../../src/export/RosterExportDialog';
import { loadSampleData } from '../../src/sample/sample-data';

type U = ReturnType<typeof userEvent.setup>;

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await seedPayers();
  await setupPasscode('long enough');
  await loadSampleData();
});

const mockClipboard = () => {
  const write = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
  return write;
};
/** Opens the dialog with only these payers ticked. */
async function open(u: U, payers: string[], noEnrollment = true) {
  render(<RosterExportDialog onClose={() => {}} />);
  await u.click(await screen.findByRole('button', { name: 'Clear payers' }));
  for (const p of payers) await u.click(screen.getByRole('checkbox', { name: p }));
  if (!noEnrollment) await u.click(screen.getByRole('checkbox', { name: 'No enrollment' }));
}
const rows = () => within(screen.getByRole('table', { name: 'Roster preview' })).getAllByRole('row');

describe('roster export dialog', () => {
  it('starts with the payers you have enrollments with, one table each', async () => {
    render(<RosterExportDialog onClose={() => {}} />);
    await screen.findAllByRole('table', { name: /^Roster preview: / });
    for (const p of ['Aetna', 'Medicare', 'Superior (TX)', 'TMHP (TX)', 'UHC', 'Wellmed']) {
      expect(screen.getByRole('checkbox', { name: p })).toBeChecked();
    }
    expect(screen.getByRole('checkbox', { name: 'Cigna' })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Copy for Sheets (TSV)' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Export \d+ CSVs \(zip\)$/ })).toBeEnabled();
  });

  it('previews one payer in its own layout with yellow blank-required cells', async () => {
    const u = userEvent.setup();
    await open(u, ['Superior (TX)'], false);
    await waitFor(() => expect(rows()).toHaveLength(2));
    const table = screen.getByRole('table', { name: 'Roster preview' });
    expect(within(table).getAllByRole('columnheader')[1]).toHaveTextContent('Action_Type');
    expect(table.querySelectorAll('td.blank-required').length).toBeGreaterThan(0);
    await u.click(screen.getByRole('checkbox', { name: 'In Review' }));
    expect(await screen.findByText(/No enrollments match/)).toBeInTheDocument();
  });

  it('copies TSV with a header row', async () => {
    const u = userEvent.setup();
    const write = mockClipboard();
    await open(u, ['Aetna'], false);
    await waitFor(() => expect(rows()).toHaveLength(2));
    await u.click(screen.getByRole('button', { name: 'Copy for Sheets (TSV)' }));
    const tsv = write.mock.calls[0][0] as string;
    expect(tsv.split('\n')[0].split('\t')[0]).toBe('Update_Type');
    expect(tsv.split('\n')).toHaveLength(2);
    expect(await screen.findByRole('status')).toHaveTextContent('Copied 1 rows');
  });

  it('asks for a payer when none is ticked', async () => {
    const u = userEvent.setup();
    await open(u, []);
    expect(await screen.findByText('Tick one or more payers above.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeDisabled();
  });

  it('No enrollment rows keep the payer name and blank the action, regardless of status', async () => {
    const u = userEvent.setup();
    const write = mockClipboard();
    await open(u, ['Aetna']);
    // Rivera is enrolled; Okafor and both Nguyen assignments have no Aetna enrollment.
    await waitFor(() => expect(rows()).toHaveLength(5));
    for (const st of ['Draft', 'Submitted', 'In Review', 'Approved']) await u.click(screen.getByRole('checkbox', { name: st }));
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(within(screen.getByRole('table', { name: 'Roster preview' })).getByRole('rowheader', { name: /SAMPLE-Okafor.*No enrollment/ }))
      .toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Copy for Sheets (TSV)' }));
    const lines = (write.mock.calls.at(-1)![0] as string).split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[1].split('\t')[0]).toBe('');
  });

  it('picks locations and providers at each location; only those rows export', async () => {
    const u = userEvent.setup();
    const write = mockClipboard();
    await open(u, ['Superior (TX)', 'TMHP (TX)'], false);
    await waitFor(() => expect(screen.getAllByRole('table', { name: /^Roster preview: / })).toHaveLength(2));
    const north = screen.getByRole('group', { name: 'SAMPLE Lone Star – North Austin' });
    expect(within(north).getByRole('checkbox', { name: /SAMPLE-Rivera, Alicia/ })).toBeChecked();
    expect(within(north).getByText(/no matching enrollments/)).toBeInTheDocument(); // Nguyen

    // Untick Houston: Superior (Okafor) has no rows left, so only TMHP shows.
    await u.click(screen.getByRole('checkbox', { name: 'SAMPLE Gulf Coast – Houston Medical Center' }));
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(screen.getByText('No rows for: Superior (TX).')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Copy for Sheets (TSV)' }));
    const anyway = screen.queryByRole('button', { name: 'Export Anyway (Flagged)' });
    if (anyway) await u.click(anyway);
    await waitFor(() => expect(write).toHaveBeenCalled());
    const tsv = write.mock.calls.at(-1)![0] as string;
    expect(tsv).toContain('SAMPLE-Rivera');
    expect(tsv).not.toContain('SAMPLE-Okafor');

    await u.click(within(north).getByRole('checkbox', { name: /SAMPLE-Rivera, Alicia/ }));
    expect(await screen.findByText(/No enrollments match/)).toBeInTheDocument();
  });

  it('edits a payer layout: remove, reorder, add a column, mark required, reset', async () => {
    const u = userEvent.setup();
    await open(u, ['Aetna'], false);
    await waitFor(() => expect(rows()).toHaveLength(2));
    await u.click(screen.getByRole('button', { name: 'Edit layout: Aetna' }));
    const ed = screen.getByRole('region', { name: 'Export layout: Aetna' });
    await u.click(within(ed).getByRole('button', { name: 'Remove Update_Type' }));
    await u.click(within(ed).getByRole('button', { name: 'Move Termination_Reason up' }));
    await u.selectOptions(within(ed).getByLabelText('Add column'), 'Medicare_PTAN');
    await u.click(within(ed).getByRole('button', { name: 'Add' }));
    await u.click(within(ed).getByRole('button', { name: 'Save layout' }));

    await waitFor(async () => expect((await db.payers.get('aetna'))?.layout?.columns.slice(0, 2)).toEqual(['Termination_Reason', 'Effective_Date']));
    const aetna = (await db.payers.get('aetna'))!;
    expect(aetna.layout!.columns.at(-1)).toBe('Medicare_PTAN');
    expect(aetna.layout!.columns).not.toContain('Update_Type');
    expect((await db.payers.get('bcbs'))?.layout).toBeUndefined(); // other payers untouched
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Roster preview' })).getAllByRole('columnheader')[1])
      .toHaveTextContent('Termination_Reason'));

    await u.click(screen.getByRole('button', { name: 'Edit layout: Aetna' }));
    await u.click(screen.getByRole('button', { name: 'Reset to template' }));
    await u.click(screen.getByRole('button', { name: 'Save layout' }));
    await waitFor(async () => expect((await db.payers.get('aetna'))?.layout?.columns[0]).toBe('Update_Type'));
  });
});
