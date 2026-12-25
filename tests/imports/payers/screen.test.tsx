import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { PayerImport } from '../../../src/imports/payers/PayerImport';
import { unlocked } from '../../unlocked';

beforeEach(async () => {
  await unlocked();
  await seedPayers();
});

it('paste a list, settle a look-alike, add', async () => {
  const u = userEvent.setup();
  const onClose = vi.fn();
  render(<PayerImport onClose={onClose} onAudit={() => undefined} />);
  await u.click(screen.getByLabelText(/Or paste a list/));
  await u.paste('Wellpoint\nAmbetter\nAetna Better Health');
  await u.click(screen.getByRole('button', { name: 'Use pasted rows' }));
  expect(await screen.findByRole('button', { name: 'Add 1 payer' })).toBeEnabled();
  expect(screen.getByText('Already in the app as Amerigroup (Wellpoint).')).toBeInTheDocument();
  await u.selectOptions(screen.getByLabelText('Row 3 decision'), 'add');
  await u.click(screen.getByRole('button', { name: 'Add 2 payers' }));
  await screen.findByText(/^Added 2 payers\./);
  await u.click(screen.getByRole('button', { name: 'Done' }));
  expect(onClose).toHaveBeenCalled();
  expect(await db.payers.count()).toBe(16);
});
