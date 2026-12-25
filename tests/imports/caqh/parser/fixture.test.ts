// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { fixture, textItemCount } from './pdf-node';

describe('CAQH fixtures', () => {
  for (const f of ['caqh_sample_a.pdf', 'caqh_sample_b.pdf', 'caqh_missing_fields.pdf', 'not_caqh.pdf']) {
    it(`${f} has text`, async () => {
      expect(await textItemCount(fixture(f))).toBeGreaterThan(3);
    });
  }
  it('caqh_scanned.pdf has no text', async () => {
    expect(await textItemCount(fixture('caqh_scanned.pdf'))).toBe(0);
  });
});
