import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SearchSelect, searchOptions } from '../../src/ui/SearchSelect';

const GROUPS = [
  { label: '', options: [{ value: '', label: '(leave blank)' }] },
  { label: 'Provider', options: [{ value: 'p.npi', label: 'Individual NPI' }, { value: 'p.city', label: 'Home city' }] },
  { label: 'Location', options: [{ value: 'l.npi', label: 'Group NPI' }, { value: 'l.bcity', label: 'Billing city' }, { value: 'l.city', label: 'City' }] },
];
const textOf = (v: string) => GROUPS.flatMap((g) => g.options).find((o) => o.value === v)!.label;
function Box({ onPick }: { onPick: (v: string) => void }) {
  const [v, setV] = useState('p.npi');
  return <><SearchSelect label="Source" value={v} text={textOf(v)} groups={() => GROUPS} onChange={(x) => { setV(x); onPick(x); }} /><button>Next</button></>;
}

describe('SearchSelect', () => {
  it('finds by any word, in any order, group name included', () => {
    const hits = (t: string) => searchOptions(GROUPS, t).flatMap((g) => g.options.map((o) => o.value));
    expect(hits('npi group')).toEqual(['l.npi']);
    expect(hits('location city')).toEqual(['l.bcity', 'l.city']);
    expect(hits('zzz')).toEqual([]);
  });

  it('types to narrow, and Enter takes the name that starts with the text', async () => {
    const u = userEvent.setup();
    const onPick = vi.fn();
    render(<Box onPick={onPick} />);
    const box = screen.getByRole('combobox', { name: 'Source' });
    await u.click(box);
    expect(screen.getAllByRole('option')).toHaveLength(6);
    await u.keyboard('city');
    expect(box).toHaveValue('city');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Home city', 'Billing city', 'City']);
    await u.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledWith('l.city');
    expect(box).toHaveValue('City');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('works with arrows and clicks, and keeps the choice on Esc, no match or leaving', async () => {
    const u = userEvent.setup();
    const onPick = vi.fn();
    render(<Box onPick={onPick} />);
    const box = screen.getByRole('combobox', { name: 'Source' });
    await u.click(box);
    await u.keyboard('group{Escape}');
    expect(box).toHaveValue('Individual NPI');
    await u.keyboard('zzz{Enter}');
    expect(screen.getByText(/Nothing matches/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Next' }));
    expect(box).toHaveValue('Individual NPI');
    expect(onPick).not.toHaveBeenCalled();
    await u.click(box);
    await u.keyboard('{ArrowDown}{Enter}');
    expect(onPick).toHaveBeenLastCalledWith('p.city');
    await u.click(box);
    await u.click(screen.getByRole('option', { name: '(leave blank)' }));
    expect(onPick).toHaveBeenLastCalledWith('');
  });
});
