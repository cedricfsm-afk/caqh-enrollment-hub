import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { PROVIDER_TYPES, guessType } from '../../../src/credentialing/checklists/catalog';
import { ProviderDocuments } from '../../../src/credentialing/checklists/ProviderDocuments';
import { loadChecklistEdits, requiredDocs } from '../../../src/credentialing/checklists/store';
import { db } from '../../../src/core/db/db';
import { blankProvider } from '../../../src/core/model/factories';
import { unlocked } from '../../unlocked';

beforeEach(unlocked);

describe('specialty checklists', () => {
  it('guesses the type from the degree', () => {
    for (const [d, id] of [['M.D.', 'physician'], ['APRN, FNP-C', 'np'], ['PA-C', 'pa'], ['LCSW', 'lcsw'], ['BCBA-D', 'bcba'], ['DDS', 'dentist'], ['DPT', 'pt'], ['PMHNP-BC', 'np']]) expect(guessType(d), d).toBe(id);
    expect(guessType('')).toBeNull();
    expect(new Set(PROVIDER_TYPES.map((t) => t.id)).size).toBe(PROVIDER_TYPES.length);
  });

  it('needs nothing until the type is set, and respects states', () => {
    expect(requiredDocs({}, 'TX', {})).toEqual([]);
    const edits = { np: [{ doc: 'A', need: 'required' as const, states: ['FL'] }, { doc: 'B', need: 'if_applies' as const }] };
    expect(requiredDocs({ provider_type: 'np' }, 'TX', edits)).toEqual([]);
    expect(requiredDocs({ provider_type: 'np' }, 'FL', edits)).toEqual(['A']);
  });

  it('offers the guess, then edits the list', async () => {
    const u = userEvent.setup();
    const p = { ...blankProvider('p'), degree: 'NP' };
    await db.providers.put(p);
    const { rerender } = render(<ProviderDocuments provider={p} />);
    await u.click(await screen.findByRole('button', { name: /^Use Nurse practitioner/ }));
    const saved = (await db.providers.get('p'))!;
    expect(saved.provider_type).toBe('np');
    rerender(<ProviderDocuments provider={saved} />);
    await u.click(await screen.findByRole('button', { name: 'Edit checklist' }));
    const box = screen.getByRole('dialog', { name: 'Edit checklist' });
    await u.type(within(box).getByLabelText('Add a document'), 'TB Test{Enter}');
    await u.type(within(box).getByLabelText('TB Test states'), 'fl');
    await u.click(within(box).getByRole('button', { name: 'Remove CV' }));
    await u.click(within(box).getByRole('button', { name: 'Save checklist' }));
    expect(await screen.findByText('Needed in FL')).toBeInTheDocument();
    const list = (await loadChecklistEdits()).np;
    expect(list).toContainEqual({ doc: 'TB Test', need: 'required', states: ['FL'] });
    expect(list.some((i) => i.doc === 'CV')).toBe(false);
  });
});
