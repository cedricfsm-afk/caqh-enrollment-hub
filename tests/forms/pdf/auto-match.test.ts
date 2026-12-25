import { describe, expect, it } from 'vitest';
import { autoMatch, dropAuto, savedMatches, setMatch } from '../../../src/forms/pdf/auto-match';

const suggest = (cur: Record<string, string>) => ({ npi: 'provider.individual_npi', city: 'location.service_city', ...Object.fromEntries(Object.entries(cur).filter(([, v]) => v)) });

describe('automatic matches', () => {
  it('an older saved form gains matches, keeps its own, and says which are new', () => {
    const m = autoMatch(savedMatches({ mapping: { npi: 'location.group_npi', city: '' } }), suggest);
    expect(m.mapping).toEqual({ npi: 'location.group_npi', city: 'location.service_city' });
    expect(m.auto).toEqual(['city']);
  });
  it('a box blanked by hand stays blank, until the user picks something', () => {
    const cleared = setMatch(autoMatch(savedMatches({ mapping: {} }), suggest), 'npi', '');
    expect(cleared).toMatchObject({ auto: ['city'], left_blank: ['npi'] });
    expect(autoMatch(cleared, suggest).mapping.npi).toBe('');
    expect(setMatch(cleared, 'npi', 'location.group_npi')).toMatchObject({ mapping: { npi: 'location.group_npi' }, left_blank: [] });
  });
  it('new headers drop only the automatic matches', () => {
    const m = setMatch(autoMatch(savedMatches({ mapping: {} }), suggest), 'npi', 'location.group_npi');
    expect(dropAuto(m)).toMatchObject({ mapping: { npi: 'location.group_npi' }, auto: [] });
  });
});
