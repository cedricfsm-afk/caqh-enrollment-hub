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
    await screen.findByRole('table', { name: 'Roster preview' });
    await u.click(screen.getByRole('checkbox', { name: 'Submitted' }));
    expect(await screen.findByText(/No enrollments match/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeDisabled();
  });
});
