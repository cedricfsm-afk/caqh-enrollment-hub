import { describe, expect, it } from 'vitest';
import { blankEnrollment } from '../../../src/core/model/factories';
import { addPlans, otherPlans, readPlans } from '../../../src/credentialing/enrollments/plans';

describe('plans covered', () => {
  it('reads several names at once and keeps each once', () => {
    expect(readPlans(' HMO, Choice  POS II;hmo\nPPO,, ')).toEqual(['HMO', 'Choice POS II', 'PPO']);
    expect(addPlans(['HMO'], ['hmo ', 'EPO'])).toEqual(['HMO', 'EPO']);
    expect(addPlans(undefined, [])).toEqual([]);
  });

  it('offers what others with the same payer have', () => {
    const e = { ...blankEnrollment('p', 'l', 'aetna'), plans: ['HMO'] };
    const list = [e, { ...blankEnrollment('q', 'l', 'aetna'), plans: ['hmo', 'PPO'] }, { ...blankEnrollment('p', 'm', 'aetna'), plans: ['EPO'] }, { ...blankEnrollment('q', 'l', 'cigna'), plans: ['OAP'] }];
    expect(otherPlans(e, list)).toEqual({ here: ['PPO'], all: ['EPO', 'PPO'] });
  });
});
