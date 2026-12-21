import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/db/db';
import { seedPayers } from '../../src/db/payers';
import { lock, setupPasscode } from '../../src/crypto/keyring';
import { RosterExportDialog } from '../../src/export/RosterExportDialog';
import { loadSampleData } from '../../src/sample/sample-data';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await seedPayers();
  await setupPasscode('long enough');
  await loadSampleData();
});

describe('roster export dialog', () => {
  it('previews rows with yellow blank-required cells and switches presets', async () => {
    const u = userEvent.setup();
    render(<RosterExportDialog onClose={() => {}} />);
    await u.click(await screen.findByRole('checkbox', { name: 'No enrollment' }));
    const table = await screen.findByRole('table', { name: 'Roster preview' });
    expect(within(table).getAllByRole('row')).toHaveLength(2); // header + Aetna
    expect(table.querySelectorAll('td.blank-required').length).toBeGreaterThan(0);
    await u.selectOptions(screen.getByLabelText('Preset'), 'tx_medicaid');
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Roster preview' })).getAllByRole('row')).toHaveLength(3));
    await u.click(screen.getByRole('checkbox', { name: 'Approved' }));
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Roster preview' })).getAllByRole('row')).toHaveLength(2));
  });

  it('copies TSV with a header row', async () => {
    const u = userEvent.setup();
    const write = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    render(<RosterExportDialog onClose={() => {}} />);
    await u.click(await screen.findByRole('checkbox', { name: 'No enrollment' }));
    await screen.findByRole('table', { name: 'Roster preview' });
    await u.click(screen.getByRole('button', { name: 'Copy for Sheets (TSV)' }));
    expect(write).toHaveBeenCalledOnce();
    const tsv = write.mock.calls[0][0] as string;
    expect(tsv.split('\n')[0].split('\t')[0]).toBe('Update_Type');
    expect(tsv.split('\n')).toHaveLength(2);
    expect(await screen.findByRole('status')).toHaveTextContent('Copied 1 rows');
  });

  it('disables export when no rows match', async () => {
    const u = userEvent.setup();
    render(<RosterExportDialog onClose={() => {}} />);
    await u.click(await screen.findByRole('checkbox', { name: 'No enrollment' }));
    await screen.findByRole('table', { name: 'Roster preview' });
    await u.click(screen.getByRole('checkbox', { name: 'Submitted' }));
    expect(await screen.findByText(/No enrollments match/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeDisabled();
  });

  it('picks locations and providers at each location; only those rows export', async () => {
    const u = userEvent.setup();
    const write = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    render(<RosterExportDialog onClose={() => {}} />);
    await u.click(await screen.findByRole('checkbox', { name: 'No enrollment' }));
    await screen.findByRole('table', { name: 'Roster preview' });
    await u.selectOptions(screen.getByLabelText('Preset'), 'tx_medicaid');
    const rows = () => within(screen.getByRole('table', { name: 'Roster preview' })).getAllByRole('row');
    await waitFor(() => expect(rows()).toHaveLength(3));

    const north = screen.getByRole('group', { name: 'SAMPLE Lone Star – North Austin' });
    // Providers come from assignments: Nguyen is assigned here but has no TX Medicaid enrollment.
    expect(within(north).getByRole('checkbox', { name: /SAMPLE-Rivera, Alicia/ })).toBeChecked();
    expect(within(north).getByText(/no matching enrollments/)).toBeInTheDocument();

    // Untick the Houston location: its rows leave the preview.
    await u.click(screen.getByRole('checkbox', { name: 'SAMPLE Gulf Coast – Houston Medical Center' }));
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(screen.getByRole('table', { name: 'Roster preview' })).toHaveTextContent('SAMPLE-Rivera');
    expect(screen.getByRole('table', { name: 'Roster preview' })).not.toHaveTextContent('SAMPLE-Okafor');

    await u.click(screen.getByRole('button', { name: 'Copy for Sheets (TSV)' }));
    const anyway = screen.queryByRole('button', { name: 'Export Anyway (Flagged)' });
    if (anyway) await u.click(anyway);
    await waitFor(() => expect(write).toHaveBeenCalled());
    const tsv = write.mock.calls.at(-1)![0] as string;
    expect(tsv.split('\n')).toHaveLength(2);
    expect(tsv).toContain('SAMPLE-Rivera');
    expect(tsv).not.toContain('SAMPLE-Okafor');

    // Untick the only remaining provider: nothing to export.
    await u.click(within(north).getByRole('checkbox', { name: /SAMPLE-Rivera, Alicia/ }));
    expect(await screen.findByText(/No enrollments match/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeDisabled();
  });

  it('No enrollment adds assigned providers with blank payer cells, so a location exports regardless of status', async () => {
    const u = userEvent.setup();
    const write = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    render(<RosterExportDialog onClose={() => {}} />);
    const table = await screen.findByRole('table', { name: 'Roster preview' });
    expect(screen.getByRole('checkbox', { name: 'No enrollment' })).toBeChecked();
    // Commercial: Rivera·Aetna plus Okafor and Nguyen, who are assigned but have no commercial enrollment.
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(4));
    expect(within(table).getByRole('rowheader', { name: /SAMPLE-Okafor.*No enrollment/ })).toBeInTheDocument();
    // Even with every status unticked, the location's assigned providers still export.
    for (const st of ['Draft', 'Submitted', 'In Review', 'Approved']) await u.click(screen.getByRole('checkbox', { name: st }));
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Roster preview' })).getAllByRole('row')).toHaveLength(3));
    await u.click(screen.getByRole('button', { name: 'Copy for Sheets (TSV)' }));
    const lines = (write.mock.calls.at(-1)![0] as string).split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[1].split('\t')[0]).toBe(''); // Update_Type blank: no enrollment
  });

  it('picks payers within a preset and can export all presets at once', async () => {
    const u = userEvent.setup();
    render(<RosterExportDialog onClose={() => {}} />);
    await u.click(await screen.findByRole('checkbox', { name: 'No enrollment' }));
    await u.selectOptions(screen.getByLabelText('Preset'), 'tx_medicaid');
    const rows = () => within(screen.getByRole('table', { name: 'Roster preview' })).getAllByRole('row');
    await waitFor(() => expect(rows()).toHaveLength(3));
    await u.click(screen.getByRole('checkbox', { name: /^Superior/ }));
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(screen.getByRole('table', { name: 'Roster preview' })).not.toHaveTextContent('SAMPLE-Okafor');

    await u.selectOptions(screen.getByLabelText('Preset'), 'all');
    const tables = await screen.findAllByRole('table', { name: /^Roster preview: / });
    expect(tables).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Copy for Sheets (TSV)' })).toBeDisabled();
    expect(screen.getAllByRole('button', { name: 'Copy this layout (TSV)' })).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Export CSVs (zip)' })).toBeEnabled();
  });
});
