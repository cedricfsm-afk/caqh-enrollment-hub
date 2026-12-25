import { describe, expect, it } from 'vitest';
import { confirmLocationDefault, defaultsUsed, isLocationDefault, isProviderDefault } from '../../../src/core/model/defaults';
import { blankLocation, blankProvider } from '../../../src/core/model/factories';

const names = { provider: (p: { provider_id: string }) => p.provider_id, location: (l: { location_id: string }) => l.location_id };

describe('unconfirmed defaults', () => {
  it('flags default and blank values until they are confirmed, imported or changed', () => {
    const p = blankProvider('p1');
    expect(isProviderDefault(p, 'ethnicity')).toBe(true);
    expect(isProviderDefault({ ...p, ethnicity: '' }, 'ethnicity')).toBe(true);
    expect(isProviderDefault({ ...p, ethnicity: 'Hispanic' }, 'ethnicity')).toBe(false);
    expect(isProviderDefault({ ...p, field_confidence: { languages: 'parsed' } }, 'languages')).toBe(false);
    expect(isProviderDefault(p, 'legal_last_name')).toBe(false);
  });

  it('confirming a blank location field stores the value forms already print', () => {
    const l = { ...blankLocation('l1'), handicap_accessible: '' as const };
    expect(isLocationDefault(l, 'handicap_accessible')).toBe(true);
    const c = confirmLocationDefault(l, 'handicap_accessible');
    expect(c.handicap_accessible).toBe('Yes');
    expect(isLocationDefault(c, 'handicap_accessible')).toBe(false);
    expect(isLocationDefault(c, 'practice_limitations')).toBe(true);
  });

  it('lists only mapped defaults, once per provider or location', () => {
    const provider = blankProvider('p1');
    const location = blankLocation('l1');
    const rows = [{ provider, location }, { provider, location }];
    expect(defaultsUsed(['location.ada', 'location.handicap_accessible', 'provider.ethnicity', 'provider.legal_last_name'], rows, names)).toEqual([
      { key: 'location.handicap_accessible', value: 'Yes', who: ['l1'] },
      { key: 'provider.ethnicity', value: 'N/A', who: ['p1'] },
    ]);
    expect(defaultsUsed(['location.ada'], [{ provider, location: confirmLocationDefault(location, 'handicap_accessible') }], names)).toEqual([]);
  });
});
