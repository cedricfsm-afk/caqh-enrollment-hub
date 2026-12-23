import { liveQuery } from 'dexie';
import { expect, it } from 'vitest';
import { saveUsername } from '../../src/app/username';
import { db } from '../../src/db/db';
import { loadOwnWork } from '../../src/hq/store';
import { upsert } from '../../src/db/repo';
import { blankProvider } from '../../src/model/factories';

it('shows your own work live, from the app’s database in this browser', async () => {
  await db.open();
  await saveUsername('Lead Sample');
  await upsert('providers', { ...blankProvider('p'), legal_last_name: 'SAMPLE-A' }, 'ui');
  db.close({ disableAutoOpen: false });
  const own = await new Promise((resolve, reject) => { const s = liveQuery(loadOwnWork).subscribe({ next: (v) => { resolve(v); setTimeout(() => s.unsubscribe()); }, error: reject }); });
  expect(own).toMatchObject({ name: 'Lead Sample (you)', status: { providers: 1 } });
});
