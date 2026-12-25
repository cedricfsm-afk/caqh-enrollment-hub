import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { newRecoveryCode } from '../../src/core/crypto/recovery-code';
import { makeHqBackup, readHqBackup, restoreHqBackup } from '../../src/hq/backup';
import { blankCustomer } from '../../src/hq/customers';
import { hq } from '../../src/hq/db';
import { addMember, inviteFor, loadCustomers, loadMembers, loadOwnWork, openStatusFiles, removeMember, saveCustomer } from '../../src/hq/store';
import { changeHqPasscode, eraseHq, isHqOpen, isHqSetUp, lockHq, resetHqWithCode, setUpHq, unlockHq } from '../../src/hq/vault';
import { readInvite, sealStatus, type StatusPayload } from '../../src/team/status-file';

const code = newRecoveryCode();
const status = (member_id: string, made_at: string, providers = 1): StatusPayload => ({ v: 1, member_id, made_at, as_of: made_at.slice(0, 10), providers, with_payer: 0, tasks: [], missing: [] });
const file = (text: string, name = 'f.json') => new File([text], name);

beforeEach(async () => {
  await eraseHq();
  await hq.open();
  await setUpHq('hq pass one', code);
});

describe('HQ passcode', () => {
  it('locks, opens, changes and resets, with everything kept', async () => {
    await saveCustomer({ ...blankCustomer(), name: 'Dana Example' });
    lockHq();
    await expect(loadCustomers()).rejects.toThrow();
    expect(await unlockHq('wrong')).toBe(false);
    expect(await unlockHq('hq pass one')).toBe(true);
    expect(await changeHqPasscode('wrong', 'hq pass two')).toBe(false);
    expect(await changeHqPasscode('hq pass one', 'hq pass two')).toBe(true);
    lockHq();
    expect(await resetHqWithCode('AAAA', 'hq pass three')).toBe(false);
    expect(await resetHqWithCode(code.toLowerCase(), 'hq pass three')).toBe(true);
    expect((await loadCustomers())[0].name).toBe('Dana Example');
  });

  it('never sets up over an HQ that is there, and keeps names out of plain sight', async () => {
    await saveCustomer({ ...blankCustomer(), name: 'Dana Example' });
    await expect(setUpHq('another pass', newRecoveryCode())).rejects.toThrow();
    expect(JSON.stringify(await hq.customers.toArray())).not.toContain('Dana');
    expect(await unlockHq('hq pass one')).toBe(true);
  });
});

describe('status files', () => {
  it('updates the right person and keeps the newest file', async () => {
    const ben = await addMember(' Ben Sample ');
    const invite = (await readInvite(await inviteFor(ben)))!;
    expect(invite.name).toBe('Ben Sample');
    const older = await sealStatus(status(ben.member_id, '2026-12-20T10:00:00.000Z', 1), invite.hq);
    const newer = await sealStatus(status(ben.member_id, '2026-12-22T10:00:00.000Z', 2), invite.hq);
    const stranger = await sealStatus(status('someone', '2026-12-22T10:00:00.000Z'), invite.hq);
    const r = await openStatusFiles([file(newer), file(older), file(stranger), file('not json')]);
    expect(r.map((x) => x.ok)).toEqual([true, false, false, false]);
    expect(r[1].text).toContain('newer file');
    expect((await loadMembers())[0].status?.providers).toBe(2);
    await removeMember(ben.member_id);
    expect((await openStatusFiles([file(newer)]))[0].ok).toBe(false);
  });

  it('does not create the app’s database when the app was never opened here', async () => {
    expect(await loadOwnWork()).toBeNull();
    expect(await Dexie.exists('caqh-hub')).toBe(false);
  });
});

describe('HQ backup', () => {
  it('comes back on a new computer, and old invites still work', async () => {
    const ben = await addMember('Ben Sample');
    const invite = (await readInvite(await inviteFor(ben)))!;
    await saveCustomer({ ...blankCustomer(), name: 'Dana Example' });
    const text = await makeHqBackup();
    expect(text).not.toMatch(/Dana|Ben/);
    await eraseHq();
    await hq.open();
    expect(await isHqSetUp()).toBe(false);
    expect(await restoreHqBackup(readHqBackup(text)!, 'hq pass one')).toBe('open');
    expect((await loadCustomers()).map((c) => c.name)).toEqual(['Dana Example']);
    expect((await openStatusFiles([file(await sealStatus(status(ben.member_id, '2026-12-22T10:00:00.000Z'), invite.hq))]))[0].ok).toBe(true);
  });

  it('changes nothing with a wrong passcode or a damaged file', async () => {
    const b = readHqBackup(await makeHqBackup())!;
    await saveCustomer({ ...blankCustomer(), name: 'Kept' });
    expect(await restoreHqBackup(b, 'nope nope')).toBe('wrong');
    expect(await restoreHqBackup({ ...b, customers: [{ ...b.identity, ct: `AAAA${b.identity.ct.slice(4)}` }] }, 'hq pass one')).toBe('damaged');
    expect((await loadCustomers()).map((c) => c.name)).toEqual(['Kept']);
    for (const bad of ['', 'null', '{}', JSON.stringify({ ...b, members: [1] })]) expect(readHqBackup(bad)).toBeNull();
  });

  it('opened with the recovery code, asks for a new passcode', async () => {
    const b = readHqBackup(await makeHqBackup())!;
    expect(await restoreHqBackup(b, code)).toBe('locked');
    expect(isHqOpen()).toBe(false);
    expect(await resetHqWithCode(code, 'hq pass new')).toBe(true);
  });
});
