import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../src/core/db/db';
import { blankProvider } from '../../../src/core/model/factories';
import { DefaultsUsed } from '../../../src/forms/shared/DefaultsUsed';
import { DisclosuresCard } from '../../../src/screens/provider/DisclosuresCard';
import { EducationCard, ReferencesCard } from '../../../src/screens/provider/ApplicationLists';
import { unlocked } from '../../unlocked';

beforeEach(async () => { await unlocked(); await db.providers.add({ ...blankProvider('p'), legal_last_name: 'SAMPLE-Hand', no_caqh: true, medical_school: '', degree: 'MD' }); });
function Live({ of: Card }: { of: typeof ReferencesCard }) {
  const p = useLiveQuery(() => db.providers.get('p'), []);
  return p ? <Card provider={p} /> : null;
}
const saved = async () => (await db.providers.get('p'))!;

describe('typed-in application sections', () => {
  it('adds a reference, edits it, and needs a name', async () => {
    const u = userEvent.setup();
    render(<Live of={ReferencesCard} />);
    await u.click(await screen.findByRole('button', { name: 'Add reference' }));
    await u.click(screen.getByRole('button', { name: 'Save reference' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the name');
    await u.type(screen.getByLabelText(/^Name/), 'Dr. Pat Example');
    await u.type(screen.getByLabelText('State/country'), 'oh');
    await u.click(screen.getByRole('button', { name: 'Save reference' }));
    await u.click(await screen.findByRole('button', { name: 'Edit Dr. Pat Example' }));
    await u.type(screen.getByLabelText('Phone'), '555-0100');
    await u.click(screen.getByRole('button', { name: 'Save reference' }));
    await waitFor(async () => expect((await saved()).caqh_profile!.references).toMatchObject([{ name: 'Dr. Pat Example', phone: '555-0100', state: 'OH', manual: true }]));
  });

  it('adds a school and a residency, and fills the blank school and year boxes', async () => {
    const u = userEvent.setup();
    render(<Live of={EducationCard} />);
    await u.click(await screen.findByRole('button', { name: 'Add school' }));
    const box = () => within(screen.getByRole('dialog'));
    expect(box().getByLabelText('Degree')).toHaveValue('MD');
    await u.type(box().getByLabelText(/^School/), 'SAMPLE State');
    await u.type(box().getByLabelText('Start'), '08/2005');
    await u.type(box().getByLabelText('End'), '05/2001');
    await u.click(box().getByRole('button', { name: 'Save school' }));
    expect(box().getByRole('alert')).toHaveTextContent('before the start');
    await u.clear(box().getByLabelText('End'));
    await u.type(box().getByLabelText('End'), '5/2009');
    await u.click(box().getByRole('button', { name: 'Save school' }));
    expect(await screen.findByText('08/2005 to 05/2009')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Add training' }));
    await u.type(box().getByLabelText(/^Institution/), 'SAMPLE Hospital');
    await u.selectOptions(box().getByLabelText(/^Type/), 'Residency');
    await u.type(box().getByLabelText('End'), '06/2012');
    await u.selectOptions(box().getByLabelText('Finished'), 'Yes');
    await u.click(box().getByRole('button', { name: 'Save training' }));
    await waitFor(async () => expect(await saved()).toMatchObject({ medical_school: 'SAMPLE State', graduation_year: '2009', residency_completion_year: '2012' }));
  });

  it('starts on the clean-record default, marks it until confirmed, asks for an explanation, and sets adverse action', async () => {
    const u = userEvent.setup();
    render(<Live of={DisclosuresCard} />);
    await u.click(await screen.findByRole('button', { name: 'Review answers' }));
    const q = (n: number) => within(screen.getByRole('group', { name: `Question ${n}` }));
    expect(q(1).getByLabelText('No')).toBeChecked();
    expect(q(1).getByText('Default')).toBeInTheDocument();
    await u.click(q(1).getByRole('button', { name: 'Confirm question 1' }));
    expect(q(1).queryByText('Default')).toBeNull();
    await u.click(q(2).getByLabelText('Yes'));
    expect(screen.getByRole('status')).toHaveTextContent('21 of 23 still on the default');
    await u.click(screen.getByRole('button', { name: 'Save answers' }));
    expect(await screen.findByText(/Question 2 still needs an explanation/)).toBeInTheDocument();
    expect(await screen.findByText(/21 default "No" answers not reviewed/)).toBeInTheDocument();
    expect(Object.keys((await saved()).caqh_profile!.disclosures)).toHaveLength(2); // defaults are never stored as answers
    expect(await saved()).toMatchObject({ adverse_action_disclosed: 'Yes', caqh_profile: { disclosures: { 1: 'No', 2: 'Yes' } } });
    expect(await db.audit_log.count()).toBe(1);
    await u.click(screen.getByRole('button', { name: 'Review answers' }));
    await u.click(q(2).getByRole('button', { name: 'Reset question 2' }));
    await u.click(screen.getByRole('button', { name: 'Save answers' }));
    await waitFor(async () => expect((await saved()).adverse_action_disclosed).toBe(''));
    await u.click(screen.getByRole('button', { name: 'Review answers' }));
    await u.click(screen.getByRole('button', { name: 'Confirm all defaults' }));
    await u.click(screen.getByRole('button', { name: 'Save answers' }));
    expect(await screen.findByText(/All 23 reviewed\. No Yes answers/)).toBeInTheDocument();
    expect((await saved()).adverse_action_disclosed).toBe('No');
  });

  it('a form that prints default answers says whose they are', () => {
    const p = { ...blankProvider('q'), legal_last_name: 'SAMPLE-New' };
    const { rerender } = render(<DefaultsUsed keys={['caqh.q.1', 'caqh.q.2']} rows={[{ provider: p, location: null }]} />);
    expect(screen.getByRole('note')).toHaveTextContent(/Disclosure questions: No \(SAMPLE-New.*2 not reviewed\)/);
    rerender(<DefaultsUsed keys={['provider.legal_last_name']} rows={[{ provider: p, location: null }]} />);
    expect(screen.queryByRole('note')).toBeNull();
  });
});
