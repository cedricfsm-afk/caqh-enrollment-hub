import { liveQuery } from 'dexie';
import { beforeEach, expect, it } from 'vitest';
import { saveUsername } from '../../src/core/db/username';
import { lock } from '../../src/core/crypto/keyring';
import { upsert } from '../../src/core/db/repo';
import { hq } from '../../src/hq/db';
import { askApp, loadOwnWork } from '../../src/hq/store';
import { eraseHq, setUpHq } from '../../src/hq/vault';
import { blankProvider } from '../../src/core/model/factories';
import { loadStatus } from '../../src/team/build-status';
import { answerShare, loadHqKey, loadOwnSealed, loadShare, putOwnSealed } from '../../src/team/own-status';
import { sealStatus } from '../../src/team/status-file';
import { unlocked } from '../unlocked';

const CODE = 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ23';
const share = async () => putOwnSealed((await loadHqKey())!, await sealStatus(await loadStatus('me'), (await loadHqKey())!));

beforeEach(async () => {
  await unlocked();
  await saveUsername('Lead Sample');
  await upsert('providers', { ...blankProvider('p'), legal_last_name: 'SAMPLE-A' }, 'ui');
  await hq.delete();
  await hq.open();
  await setUpHq('hq passcode', CODE);
});

it('shows your own work after a yes in the app, also while the app is locked', async () => {
  expect(await loadOwnWork()).toBe('waiting');
  expect(await loadShare()).toBeNull();
  await askApp();
  const { hq: key, answer } = (await loadShare())!;
  expect(answer).toBe('ask');
  await share();
  expect(await loadOwnSealed()).toBeUndefined(); // nothing is handed over before the yes
  await answerShare(key, true);
  await share();
  lock();
  const own = await new Promise((resolve, reject) => { const s = liveQuery(loadOwnWork).subscribe({ next: (v) => { resolve(v); setTimeout(() => s.unsubscribe()); }, error: reject }); });
  expect(own).toMatchObject({ name: 'Lead Sample (you)', status: { providers: 1 } });
  expect(JSON.stringify(await loadOwnSealed())).not.toContain('SAMPLE');
});

it('a No removes what was shared and stops the asking', async () => {
  await askApp();
  const key = (await loadHqKey())!;
  await answerShare(key, true);
  await share();
  await answerShare(key, false);
  await share();
  expect(await loadOwnWork()).toBeNull();
  expect((await loadShare())!.answer).toBe('no');
});

it('a new HQ gets nothing until the app’s user agrees again', async () => {
  await askApp();
  await answerShare((await loadHqKey())!, true);
  await share();
  await eraseHq();
  await hq.open();
  await setUpHq('someone else', CODE);
  await askApp();
  expect((await loadShare())!.answer).toBe('ask');
  await share();
  expect(await loadOwnWork()).toBe('waiting');
});
