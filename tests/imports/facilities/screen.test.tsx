import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { db } from '../../../src/core/db/db';
import { blankLocation } from '../../../src/core/model/factories';
import { LocationImport } from '../../../src/imports/facilities/LocationImport';
import { unlocked } from '../../unlocked';

it('imports a pasted list, step by step', async () => {
  await unlocked();
  await db.locations.add({ ...blankLocation('n'), service_location_name: 'SAMPLE North', service_phone: '1' });
  const u = userEvent.setup();
  const onOpen = vi.fn();
  render(<LocationImport onClose={vi.fn()} onAudit={vi.fn()} onAddOne={vi.fn()} onOpen={onOpen} />);
  await u.click(await screen.findByLabelText(/Or paste rows/));
  await u.paste('Clinic\tPhone\tCLIA\nSAMPLE North\t2\t45D\nSAMPLE East\t3\t');
  await u.click(screen.getByRole('button', { name: 'Use pasted rows' }));
  expect(await screen.findByLabelText('CLIA number')).toHaveValue('2');
  expect(screen.queryByLabelText('Office manager')).toBeNull();
  await u.selectOptions(screen.getByLabelText('CLIA number'), '');
  expect(screen.getByLabelText('CLIA number')).toBeInTheDocument();
  await u.click(screen.getByRole('button', { name: /^Show \d+ more fields$/ }));
  expect(screen.getByLabelText('Office manager')).toBeInTheDocument();
  await u.click(screen.getByRole('button', { name: 'Preview' }));
  expect(await screen.findByRole('button', { name: 'Add 1 location' })).toBeInTheDocument();
  await u.selectOptions(screen.getByLabelText('Row 2 decision'), 'replace');
  await u.click(screen.getByRole('button', { name: 'Add 1 location, update 1' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Added 1 location. Updated 1 location.');
  await u.click(screen.getByRole('button', { name: 'Open the first one' }));
  expect(onOpen).toHaveBeenCalledWith('n');
  expect((await db.locations.get('n'))?.service_phone).toBe('2');
});

const w9 = vi.hoisted(() => ({ readW9: vi.fn() }));
vi.mock('../../../src/imports/w9/read', async (real) => ({ ...(await real<object>()), readW9: w9.readW9 }));

it('reads W-9 PDFs, lets the user correct them, and saves', async () => {
  await unlocked();
  await db.locations.add({ ...blankLocation('n'), service_location_name: 'SAMPLE North', group_name: 'SAMPLE Old LLC', ein_tin: '991234567' });
  const values = { name: 'SAMPLE Group LLC', dba: '', tax_class: 'S corporation', ein: '991234567', street: '9 Tower Rd', city: 'Austin', state: 'TX', zip: '78701' };
  w9.readW9.mockResolvedValueOnce({ ok: true, values, notes: [] })
    .mockResolvedValueOnce({ ok: true, values: { ...values, name: 'SAMPLE New LLC', ein: '' }, notes: ['The Tax ID could not be read in full. Type it in.'] })
    .mockResolvedValueOnce({ ok: false, error: 'This PDF is a picture.' });
  const u = userEvent.setup();
  const onOpen = vi.fn();
  render(<LocationImport onClose={vi.fn()} onAudit={vi.fn()} onAddOne={vi.fn()} onOpen={onOpen} />);
  await u.upload(await screen.findByLabelText('W-9 files'), ['a.pdf', 'b.pdf', 'c.pdf'].map((n) => new File(['x'], n, { type: 'application/pdf' })));
  expect(await screen.findByRole('alert')).toHaveTextContent('c.pdf: This PDF is a picture.');
  const [a, b] = screen.getAllByRole('group', { name: /pdf$/ });
  expect(within(a).getByLabelText('Save to')).toHaveValue('n');
  expect(within(a).getByText(/yours is/)).toHaveTextContent('Group legal name: yours is SAMPLE Old LLC, the W-9 has SAMPLE Group LLC.');
  await u.click(within(a).getByLabelText('Use the W-9 for these'));
  await u.type(within(b).getByLabelText('Tax ID/EIN'), '12');
  expect(within(b).getByText('A Tax ID has 9 digits.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Update 1 location' })).toBeEnabled();
  await u.type(within(b).getByLabelText('Tax ID/EIN'), '-3456789');
  await u.selectOptions(within(b).getByLabelText('The address is'), 'service');
  await u.click(screen.getByRole('button', { name: 'Add 1 location, update 1' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Added 1 location. Updated 1 location.');
  expect((await db.locations.get('n'))?.group_name).toBe('SAMPLE Group LLC');
  expect((await db.locations.toArray()).find((l) => l.ein_tin === '123456789')).toMatchObject({ group_name: 'SAMPLE New LLC', service_address_1: '9 Tower Rd' });
});

it('stays on the first step when no W-9 could be read', async () => {
  await unlocked();
  w9.readW9.mockResolvedValueOnce({ ok: false, error: 'This is not a W-9 the app can read.' });
  const u = userEvent.setup();
  render(<LocationImport onClose={vi.fn()} onAudit={vi.fn()} onAddOne={vi.fn()} onOpen={vi.fn()} />);
  await u.upload(await screen.findByLabelText('W-9 files'), new File(['x'], 'a.pdf', { type: 'application/pdf' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('a.pdf: This is not a W-9 the app can read.');
  expect(screen.getByRole('heading', { name: 'How it works' })).toBeInTheDocument();
});
