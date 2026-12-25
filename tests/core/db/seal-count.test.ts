import { expect, it } from 'vitest';
import { db } from '../../../src/core/db/db';
import { countReadable } from '../../../src/core/db/seal-existing';
import { blankLocation } from '../../../src/core/model/factories';
import { unlocked } from '../../unlocked';

it('does not take records saved during the count for unencrypted ones', async () => {
  await unlocked();
  let counting = true;
  const saving = (async () => { for (let i = 0; counting; i++) await db.locations.add(blankLocation(`l${i}`)); })();
  const counts: number[] = [];
  for (let i = 0; i < 25; i++) counts.push(await countReadable());
  counting = false;
  await saving;
  expect(await db.locations.count()).toBeGreaterThan(0);
  expect(Math.max(...counts)).toBe(0);
});
