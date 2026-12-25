import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../../src/core/db/db';
import { blankLocation, blankProvider } from '../../../src/core/model/factories';
import { globalFindings } from '../../../src/credentialing/readiness/engine';
import { AddProvider } from '../../../src/screens/provider/AddProvider';
import { ContactCard } from '../../../src/screens/provider/ContactCard';
import { ProviderImport } from '../../../src/imports/providers/ProviderImport';
import { unlocked } from '../../unlocked';

const loc = { ...blankLocation('a'), service_location_name: 'SAMPLE North' };
beforeEach(async () => { await unlocked(); await db.locations.add(loc); });

describe('Add Provider', () => {
  const open = () => {
    const calls = { onClose: vi.fn(), onAdded: vi.fn(), onImport: vi.fn() };
    render(<AddProvider locations={[loc]} locationId="" {...calls} />);
    return { u: userEvent.setup(), ...calls };
  };

  it('needs a name, then saves a provider without CAQH at the ticked location', async () => {
    const { u, onAdded, onClose } = open();
    await u.click(screen.getByRole('button', { name: 'Save provider' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the last name');
    await u.type(screen.getByLabelText(/^Last name/), 'SAMPLE-Santos');
    await u.type(screen.getByLabelText(/^First name/), 'Maria');
    await u.type(screen.getByLabelText('Degree'), 'LCSW');
    await u.click(screen.getByRole('button', { name: /^Use / }));
    await u.type(screen.getByLabelText('Email'), 'maria@sample.invalid');
    await u.click(screen.getByLabelText('SAMPLE North'));
    await u.click(screen.getByRole('button', { name: 'Save provider' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const [p] = await db.providers.toArray();
    expect(onAdded).toHaveBeenCalledWith(p.provider_id);
    expect(p).toMatchObject({ legal_last_name: 'SAMPLE-Santos', no_caqh: true, caqh_profile: { email: 'maria@sample.invalid' } });
    expect(p.provider_type).toBeTruthy();
    expect(await db.assignments.toArray()).toMatchObject([{ location_id: 'a', is_primary_location: true }]);
  });

  it('stops a wrong NPI and one that is already in the app', async () => {
    await db.providers.add({ ...blankProvider('p1'), legal_last_name: 'SAMPLE-Rivera', legal_first_name: 'Alicia', individual_npi: '1234567893' });
    const { u } = open();
    await u.type(screen.getByLabelText(/^Last name/), 'Other');
    await u.type(screen.getByLabelText(/^First name/), 'Person');
    const npi = screen.getByLabelText('Individual NPI');
    await u.type(npi, '1234567890');
    await u.click(screen.getByRole('button', { name: 'Save provider' }));
    expect(screen.getByRole('alert')).toHaveTextContent('not valid');
    await u.clear(npi);
    await u.type(npi, '1234567893');
    await u.click(screen.getByRole('button', { name: 'Save provider' }));
    expect(screen.getByRole('alert')).toHaveTextContent('already in the app');
    expect(await db.providers.count()).toBe(1);
  });

  it('adds one after another', async () => {
    const { u, onClose } = open();
    for (const last of ['SAMPLE-One', 'SAMPLE-Two']) {
      await u.type(screen.getByLabelText(/^Last name/), last);
      await u.type(screen.getByLabelText(/^First name/), 'Test');
      await u.click(screen.getByRole('button', { name: 'Save and add another' }));
      expect(await screen.findByText(new RegExp(`Saved ${last}`))).toBeInTheDocument();
    }
    expect(onClose).not.toHaveBeenCalled();
    expect(await db.providers.count()).toBe(2);
  });
});

it('imports a pasted list, step by step', async () => {
  const u = userEvent.setup();
  const onOpen = vi.fn();
  render(<ProviderImport onClose={vi.fn()} onAudit={vi.fn()} onAddOne={vi.fn()} onOpen={onOpen} />);
  await u.click(await screen.findByLabelText(/Or paste rows/));
  await u.paste('Provider\tNPI\tFacility\nSAMPLE-Santos, Maria, LCSW\t1987654328\tSAMPLE North\nSAMPLE-Bad, Npi\t123\t');
  await u.click(screen.getByRole('button', { name: 'Use pasted rows' }));
  expect(await screen.findByLabelText('Name (one column)')).toHaveValue('0');
  await u.click(screen.getByRole('button', { name: 'Preview' }));
  expect(await screen.findByText(/NPI 123 is not a valid NPI/)).toBeInTheDocument();
  await u.click(screen.getByRole('button', { name: 'Add 1 provider' }));
  await u.click(await screen.findByRole('button', { name: 'Open the first one' }));
  const [p] = await db.providers.toArray();
  expect(p).toMatchObject({ legal_last_name: 'SAMPLE-Santos', degree: 'LCSW', no_caqh: true });
  expect(onOpen).toHaveBeenCalledWith(p.provider_id);
});

it('readiness asks nothing about CAQH, and the contact card saves', async () => {
  const p = { ...blankProvider('p1'), legal_last_name: 'SAMPLE-A', no_caqh: true };
  const caqh = (x: typeof p) => globalFindings(x, loc, '2026-12-23').filter((f) => f.rule.startsWith('caqh.'));
  expect(caqh(p)).toEqual([]);
  expect(caqh({ ...p, caqh_id: '12345678' })).toHaveLength(1);
  await db.providers.add(p);
  const u = userEvent.setup();
  render(<ContactCard provider={p} />);
  const card = within(screen.getByRole('region', { name: 'Contact' }));
  await u.click(card.getByLabelText('Email'));
  await u.keyboard('a@sample.invalid{Enter}');
  await waitFor(async () => expect((await db.providers.get('p1'))?.caqh_profile?.email).toBe('a@sample.invalid'));
});
