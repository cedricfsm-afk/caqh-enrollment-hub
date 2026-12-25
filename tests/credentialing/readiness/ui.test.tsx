import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { upsert } from '../../../src/core/db/repo';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { RosterExport } from '../../../src/forms/roster/RosterExport';
import { loadSampleData } from '../../../src/sample/sample-data';
import { Workspace } from '../../../src/app/Workspace';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('long enough');
  await seedPayers();
  await loadSampleData();
});

describe('readiness pills', () => {
  it('the open provider shows its worst status; the list has no badges', async () => {
    const u = userEvent.setup();
    render(<Workspace />);
    const roster = await screen.findByRole('navigation', { name: 'Provider roster' });
    for (const [name, text] of [[/SAMPLE-Rivera/, 'Ready'], [/SAMPLE-Okafor/, 'Blocked'], [/SAMPLE-Nguyen/, 'Has warnings']] as const) {
      await u.click((await within(roster).findAllByRole('button', { name }))[0]);
      await waitFor(() => expect(screen.getByTestId('provider-state')).toHaveTextContent(text));
    }
    expect(within(roster).queryByTestId('readiness-pill')).toBeNull();
  });

  it('matrix pill opens findings with fixes', async () => {
    const u = userEvent.setup();
    render(<Workspace />);
    const roster = await screen.findByRole('navigation', { name: 'Provider roster' });
    await u.click(await within(roster).findByRole('button', { name: /SAMPLE-Okafor/ }));
    await u.selectOptions(screen.getByLabelText('Facility/Group Name'), 'sample-loc-2');
    const matrix = await screen.findByRole('complementary', { name: 'Payer enrollment matrix' });
    const row = (await within(matrix).findByRole('rowheader', { name: /Superior/ })).closest('tr')!;
    await u.click(await within(row).findByRole('button', { name: /Readiness BLOCKED/ }));
    const list = await within(matrix).findByRole('list', { name: 'Superior readiness issues' });
    expect(list).toHaveTextContent('DEA address does not match');
    expect(list).toHaveTextContent('Fix:');
  });

  it('duplicate banner opens the merge window and merging removes the copy', async () => {
    const u = userEvent.setup();
    const rivera = (await db.providers.get('sample-prov-1'))!;
    await upsert('providers', { ...rivera, provider_id: 'dup-1', caqh_id: '', legal_first_name: 'Alicia' }, 'ui');
    render(<Workspace />);
    await u.click(await screen.findByRole('button', { name: /1 possible duplicate/ }));
    const dlg = await screen.findByRole('dialog', { name: 'Resolve duplicates' });
    expect(dlg).toHaveTextContent('Same NPI 1987654328');
    await u.click(within(dlg).getByRole('button', { name: /Merge into SAMPLE-Rivera/ }));
    await waitFor(() => expect(within(dlg).getByText('No duplicates left.')).toBeInTheDocument());
    expect(await db.providers.count()).toBe(3);
  });
});

describe('pre-export gate', () => {
  it('blocked rows ask Fix First vs Export Anyway (Flagged)', async () => {
    const u = userEvent.setup();
    const write = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    const onClose = vi.fn();
    render(<RosterExport onFix={onClose} />);
    await u.click(await screen.findByRole('button', { name: /^Payers:/ }));
    await u.click(await screen.findByRole('button', { name: 'Clear payers' }));
    await u.click(screen.getByRole('checkbox', { name: 'Superior (TX)' }));
    await waitFor(() => expect(screen.getAllByTestId('readiness-pill').length).toBe(1));
    await u.click(screen.getByRole('button', { name: 'Copy for Sheets (TSV)' }));
    const gate = await screen.findByRole('alertdialog', { name: 'Pre-export gate' });
    expect(gate).toHaveTextContent('1 row is BLOCKED');
    expect(write).not.toHaveBeenCalled();
    await u.click(within(gate).getByRole('button', { name: 'Export Anyway (Flagged)' }));
    expect(write).toHaveBeenCalledOnce();
    expect(await screen.findByRole('status')).toHaveTextContent('1 flagged BLOCKED');
    const log = await db.audit_log.filter((e) => e.action_type === 'BULK_ROSTER_EXPORT').first();
    expect(log?.changes).toContainEqual({ field: 'blocked_rows', before: null, after: 1 });

    await u.click(screen.getByRole('button', { name: 'Export CSV' }));
    await u.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Fix First' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('no gate when nothing is blocked', async () => {
    const u = userEvent.setup();
    const write = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    render(<RosterExport onFix={() => {}} />);
    await u.click(await screen.findByRole('button', { name: /^Payers:/ }));
    await u.click(await screen.findByRole('button', { name: 'Clear payers' }));
    await u.click(screen.getByRole('checkbox', { name: 'Aetna' }));
    await screen.findByTestId('readiness-pill');
    await u.click(screen.getByRole('button', { name: 'Copy for Sheets (TSV)' }));
    expect(write).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
