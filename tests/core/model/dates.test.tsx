import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { fmtDate, parseDate } from '../../../src/core/model/dates';
import { blankLocation, blankProvider } from '../../../src/core/model/factories';
import { digitsOnly } from '../../../src/core/model/ssn';
import { resolveText, type FillContext } from '../../../src/forms/pdf/sources';
import { DateInput } from '../../../src/ui/DateInput';
import { confirmDiscard } from '../../../src/ui/unsaved';

describe('MM-DD-YYYY', () => {
  it('formats ISO dates as MM-DD-YYYY', () => {
    expect(fmtDate('2026-01-31')).toBe('01-31-2026');
    expect(fmtDate('')).toBe('');
    expect(fmtDate('Present')).toBe('Present');
  });

  it('parses MM-DD-YYYY, MM/DD/YYYY and ISO; rejects impossible dates', () => {
    expect(parseDate('01-31-2026')).toBe('2026-01-31');
    expect(parseDate('1/5/2026')).toBe('2026-01-05');
    expect(parseDate('2026-01-31')).toBe('2026-01-31');
    expect(parseDate(' ')).toBe('');
    expect(parseDate('02-30-2026')).toBeNull();
    expect(parseDate('13-01-2026')).toBeNull();
    expect(parseDate('Jan 5')).toBeNull();
  });

  it('DateInput shows MM-DD-YYYY and saves ISO on blur; bad text is not saved', async () => {
    const u = userEvent.setup();
    const save = vi.fn();
    render(<DateInput aria-label="When" value="2026-03-04" onChange={save} />);
    const box = screen.getByLabelText('When');
    expect(box).toHaveValue('03-04-2026');
    await u.clear(box);
    await u.type(box, '12/25/2026');
    await u.tab();
    expect(save).toHaveBeenLastCalledWith('2026-12-25');
    expect(box).toHaveValue('12-25-2026');
    await u.clear(box);
    await u.type(box, 'soon');
    await u.tab();
    expect(save).toHaveBeenCalledTimes(1);
    expect(box).toHaveAttribute('aria-invalid', 'true');
  });

  it('a bad date says so, blocks its form and asks before leaving; fixing it clears all three', async () => {
    const u = userEvent.setup();
    const save = vi.fn();
    const send = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { unmount } = render(<form onSubmit={send}><DateInput aria-label="When" value="2026-03-04" onChange={save} /><button>Save</button></form>);
    const box = screen.getByLabelText('When');
    await u.clear(box);
    await u.type(box, '13-45-2027');
    await u.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Not saved. Use MM-DD-YYYY.');
    expect(box).toHaveAccessibleDescription('Not saved. Use MM-DD-YYYY.');
    expect(send).not.toHaveBeenCalled();
    expect(confirmDiscard()).toBe(false);

    await u.clear(box);
    await u.type(box, '12-05-2027');
    expect(screen.queryByRole('alert')).toBeNull();
    await u.click(screen.getByRole('button', { name: 'Save' }));
    expect(save).toHaveBeenLastCalledWith('2027-12-05');
    expect(send).toHaveBeenCalledTimes(1);
    ask.mockClear();
    expect(confirmDiscard()).toBe(true);
    expect(ask).not.toHaveBeenCalled();

    // Leaving takes the mark away.
    await u.clear(box);
    await u.type(box, 'x');
    await u.tab();
    unmount();
    expect(confirmDiscard()).toBe(true);
    ask.mockRestore();
  });
});

describe('dashes and defaults', () => {
  it('strips dashes from Tax ID and SSN', () => {
    expect(digitsOnly('99-1234567')).toBe('991234567');
    expect(digitsOnly('900-11-2222')).toBe('900112222');
  });

  it('new records get English / Yes / None / N/A', () => {
    const p = blankProvider('p');
    const l = blankLocation('l');
    expect(p).toMatchObject({ languages: ['English'], ethnicity: 'N/A', provider_limitations: 'None' });
    expect(l).toMatchObject({ languages: ['English'], handicap_accessible: 'Yes', practice_limitations: 'None' });
    p.languages.push('Spanish');
    expect(blankProvider('q').languages).toEqual(['English']);
  });

  it('forms fall back to the defaults when an older record is blank', () => {
    const c: FillContext = {
      provider: { ...blankProvider('p'), languages: [], ethnicity: undefined, provider_limitations: '' },
      location: { ...blankLocation('l'), handicap_accessible: '', ein_tin: '99-1234567', languages: undefined },
      assignment: null, ssnFull: '900-11-2222', today: '2026-12-21',
    };
    expect(resolveText('provider.languages', c)).toBe('English');
    expect(resolveText('provider.ethnicity', c)).toBe('N/A');
    expect(resolveText('provider.provider_limitations', c)).toBe('None');
    expect(resolveText('location.handicap_accessible', c)).toBe('Yes');
    expect(resolveText('location.languages', c)).toBe('English');
    expect(resolveText('location.ein_tin', c)).toBe('991234567');
    expect(resolveText('provider.ssn_full', c)).toBe('900112222');
    expect(resolveText('today_date', c)).toBe('12-21-2026');
  });
});
