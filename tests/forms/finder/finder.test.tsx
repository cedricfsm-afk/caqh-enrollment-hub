import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FormFinder } from '../../../src/forms/finder/FormFinder';

const rows = () => within(screen.getByRole('table', { name: 'Payer forms' })).getAllByRole('row').slice(1).map((r) => r.textContent ?? '');

describe('Find a Form', () => {
  it('narrows by payer, state, who and specialty, and clears', async () => {
    const u = userEvent.setup();
    render(<FormFinder onFill={() => {}} />);
    const all = rows().length;
    await u.type(screen.getByLabelText('Payer or form name'), 'superior');
    await u.selectOptions(screen.getByLabelText('State'), 'TX');
    await u.selectOptions(screen.getByLabelText('Form is for'), 'individual');
    await u.selectOptions(screen.getByLabelText('Specialty'), 'bh');
    expect(rows().every((r) => r.includes('Superior HealthPlan') && r.includes('Individual / Provider'))).toBe(true);
    expect(rows()[0]).toContain('Behavioral Health');
    await u.click(screen.getByRole('button', { name: 'Clear' }));
    expect(rows()).toHaveLength(all);
  });

  it('opens links in a new tab, and offers Fill it only for files this app can fill', async () => {
    const u = userEvent.setup();
    const onFill = vi.fn();
    render(<FormFinder onFill={onFill} />);
    const box = screen.getByLabelText('Payer or form name');
    await u.type(box, '855I');
    const link = screen.getByRole('link', { name: /^Get form: Medicare, CMS-855I/ });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await u.click(screen.getByRole('button', { name: /^Fill it: Medicare, CMS-855I/ }));
    expect(onFill).toHaveBeenLastCalledWith('pdf');
    await u.clear(box);
    await u.type(box, 'triwest roster');
    await u.click(screen.getByRole('button', { name: /^Fill it: TriWest/ }));
    expect(onFill).toHaveBeenLastCalledWith('sheet');
    await u.clear(box);
    await u.type(box, 'BCBSND ambulance credentialing'); // password-protected
    expect(screen.getAllByText(/Password-protected/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Fill it/ })).toBeNull();
    await u.clear(box);
    await u.type(box, 'tmhp');
    expect(screen.getByRole('link', { name: /^Open page: Texas Medicaid/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Fill it/ })).toBeNull();
  });

  it('says so when nothing matches', async () => {
    const u = userEvent.setup();
    render(<FormFinder onFill={() => {}} />);
    await u.type(screen.getByLabelText('Payer or form name'), 'no such payer');
    expect(screen.getByText(/No form in the list matches/)).toBeInTheDocument();
  });
});
