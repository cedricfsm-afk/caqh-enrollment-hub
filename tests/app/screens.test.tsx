import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/core/db/db';
import { seedPayers } from '../../src/core/db/payers';
import { lock, setupPasscode } from '../../src/core/crypto/keyring';
import { loadSampleData } from '../../src/sample/sample-data';
import { Workspace } from '../../src/app/Workspace';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('long enough');
  await seedPayers();
  await loadSampleData();
});

afterEach(() => vi.restoreAllMocks());

const screens = () => within(screen.getByRole('navigation', { name: 'Screens' }));
async function open() {
  const u = userEvent.setup();
  render(<Workspace />);
  const bar = await screen.findByRole('banner');
  await within(bar).findByRole('option', { name: /North Austin/ });
  return { u, bar };
}

describe('screens and menus', () => {
  it('has one row of seven tabs, with Provider Info as home', async () => {
    await open();
    expect(screens().getAllByRole('button').map((b) => b.textContent!.replace(/\d+$/, ''))).toEqual(['Today', 'Facility Info', 'Provider Info', 'Logins', 'Expirations', 'Payers', 'Forms & Exports']);
    expect(screens().getByRole('button', { name: 'Provider Info' })).toHaveAttribute('aria-current', 'page');
  });

  it('Facility Info shows every facility field with a Copy button', async () => {
    const { u, bar } = await open();
    await u.selectOptions(within(bar).getByLabelText('Facility/Group Name'), 'sample-loc-1');
    await u.click(screens().getByRole('button', { name: 'Facility Info' }));
    const view = await screen.findByRole('region', { name: 'Facility/Group details' });
    expect(within(view).getByTestId('copy-Group legal name')).toHaveTextContent('SAMPLE Lone Star Family Clinic PLLC');
    expect(within(view).getByRole('button', { name: 'Copy Group NPI' })).toBeEnabled();
    expect(within(view).getByTestId('facility-service_zip')).toBeInTheDocument();
    await u.click(screens().getByRole('button', { name: 'Provider Info' }));
    expect(await screen.findByRole('navigation', { name: 'Provider roster' })).toBeInTheDocument();
  });

  it('shows the location bar only where a location matters', async () => {
    const { u, bar } = await open();
    for (const [tab, shown] of [['Expirations', false], ['Facility Info', true], ['Forms & Exports', false], ['Provider Info', true]] as const) {
      await u.click(screens().getByRole('button', { name: tab }));
      expect(within(bar).queryByLabelText('Facility/Group Name') !== null).toBe(shown);
    }
  });

  it('opens Audit Log from the Data menu, dated MM-DD-YYYY, and marks Data as current', async () => {
    const { u, bar } = await open();
    await u.click(within(bar).getByRole('button', { name: 'Data' }));
    expect(within(bar).getByRole('button', { name: 'Restore Backup' })).toBeInTheDocument();
    await u.click(within(bar).getByRole('button', { name: 'Audit Log' }));
    const log = await screen.findByRole('region', { name: 'Audit log' });
    expect((await within(log).findAllByText(/^\d{2}-\d{2}-\d{4} \d{1,2}:\d{2}:\d{2} [AP]M$/)).length).toBeGreaterThan(0);
    expect(within(bar).getByRole('button', { name: 'Data' }).parentElement).toHaveClass('menu-current');
    expect(screens().queryAllByRole('button', { current: 'page' })).toEqual([]);
  });

  it('Import explains CAQH PDFs before the file picker', async () => {
    const { u, bar } = await open();
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    await u.click(within(bar).getByRole('button', { name: 'Import' }));
    await u.click(within(bar).getByRole('button', { name: /CAQH PDFs/ }));
    const win = screen.getByRole('dialog', { name: 'Import CAQH PDFs' });
    expect(within(within(win).getByRole('region', { name: 'How it works' })).getByText('Get the PDF from CAQH')).toBeInTheDocument();
    await u.click(within(win).getByRole('button', { name: 'Choose CAQH PDFs' }));
    expect(click).toHaveBeenCalledOnce();
  });
});

describe('going back', () => {
  const back = (to: string) => screen.findByRole('button', { name: `Back to ${to}` });

  it('returns to the same provider and the same filters', async () => {
    const { u } = await open();
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    const roster = await screen.findByRole('navigation', { name: 'Provider roster' });
    await u.click((await within(roster).findAllByRole('button', { name: /SAMPLE-Rivera/ }))[0]);
    await u.click(screens().getByRole('button', { name: 'Expirations' }));
    await u.type(await screen.findByLabelText('Search'), 'Okafor');
    await u.click(screens().getByRole('button', { name: 'Facility Info' }));
    await u.click(await back('Expirations'));
    expect(await screen.findByLabelText('Search')).toHaveValue('Okafor');
    await u.click(await back('Provider Info: SAMPLE-Rivera, Alicia'));
    expect(await screen.findByRole('heading', { name: /SAMPLE-Rivera, Alicia/ })).toBeInTheDocument();
    await u.click(await screen.findByRole('button', { name: 'Forward to Expirations' }));
    expect(await screen.findByLabelText('Search')).toHaveValue('Okafor');
  });

  it('keeps Forms & Exports as it was left', async () => {
    const { u } = await open();
    await u.click(screens().getByRole('button', { name: 'Forms & Exports' }));
    await u.click(screen.getByRole('button', { name: 'Roster Export' }));
    const statuses = () => screen.findByRole('button', { name: /^Statuses/ });
    await u.click(await statuses());
    await u.click(screen.getByLabelText(/no enrollment/i));
    await u.click(screens().getByRole('button', { name: 'Provider Info' }));
    expect(screen.queryByRole('region', { name: 'Forms & Exports' })).toBeNull();
    await u.click(await back('Forms & Exports: Roster Export'));
    if (!screen.queryByLabelText(/no enrollment/i)) await u.click(await statuses());
    expect(screen.getByLabelText(/no enrollment/i)).not.toBeChecked();
    await u.click(await back('Forms & Exports: PDF Forms'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'PDF Forms' })).toHaveAttribute('aria-pressed', 'true'));
  });

  it('closes an open dialog first and stays on the screen', async () => {
    const { u, bar } = await open();
    await u.click(screens().getByRole('button', { name: 'Facility Info' }));
    await u.click(within(bar).getByRole('button', { name: 'Add Location' }));
    window.history.back();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screens().getByRole('button', { name: 'Facility Info' })).toHaveAttribute('aria-current', 'page');
    await u.click(await screen.findByRole('button', { name: /^Back to Provider Info/ }));
    await waitFor(() => expect(screens().getByRole('button', { name: 'Provider Info' })).toHaveAttribute('aria-current', 'page'));
  });
});

describe('closing a dialog', () => {
  const dialog = () => screen.queryByRole('dialog', { name: 'Edit location' });

  it('a tab closes an untouched dialog without asking', async () => {
    const { u, bar } = await open();
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await u.click(within(bar).getByRole('button', { name: 'Add Location' }));
    expect(dialog()).toBeInTheDocument();
    await u.click(screens().getByRole('button', { name: 'Provider Info' }));
    expect(dialog()).toBeNull();
    expect(ask).not.toHaveBeenCalled();
  });

  it('unsaved edits ask first on a tab, a menu item, Esc and Cancel', async () => {
    const { u, bar } = await open();
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await u.click(within(bar).getByRole('button', { name: 'Add Location' }));
    await u.type(within(dialog()!).getByLabelText('Facility/Group type'), 'FQHC');
    await u.keyboard('{Escape}');
    await u.click(within(dialog()!).getByRole('button', { name: 'Cancel' }));
    await u.click(screens().getByRole('button', { name: 'Expirations' }));
    await u.click(within(bar).getByRole('button', { name: 'Settings' }));
    expect(ask).toHaveBeenCalledTimes(4);
    expect(within(dialog()!).getByLabelText('Facility/Group type')).toHaveValue('FQHC');

    ask.mockReturnValue(true);
    await u.click(screens().getByRole('button', { name: 'Expirations' }));
    expect(dialog()).toBeNull();
    // Nothing is unsaved any more, so the next tab does not ask.
    await u.click(screens().getByRole('button', { name: 'Provider Info' }));
    expect(ask).toHaveBeenCalledTimes(5);
  });

  it('saving does not ask', async () => {
    const { u, bar } = await open();
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await u.click(within(bar).getByRole('button', { name: 'Add Location' }));
    await u.type(within(dialog()!).getByLabelText('Facility/Group type'), 'FQHC');
    await u.click(within(dialog()!).getByRole('button', { name: 'Save location' }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(ask).not.toHaveBeenCalled();
  });
});
