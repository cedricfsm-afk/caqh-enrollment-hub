import { LockedError } from '../../core/crypto/keyring';
import { decryptSsn as decryptText, encryptSsn as encryptText } from '../../core/crypto/ssn-crypto';
import { remove, upsert, type Source } from '../../core/db/repo';
import { todayIso } from '../../core/model/dates';
import { newId } from '../../core/model/id';
import type { EncryptedValue } from '../../core/model/types';
import type { LoginSecret, LoginWho, ProviderLogin } from '../../core/model/login';

export interface LoginDraft extends LoginWho, LoginSecret { provider_id: string; site: string; url: string }
export const blankDraft = (provider_id = ''): LoginDraft => ({ provider_id, site: '', url: '', username: '', code_to: '', password: '', notes: '' });

const seal = async (o: object): Promise<EncryptedValue | null> => (Object.values(o).some(Boolean) ? encryptText(JSON.stringify(o)) : null);

/** Null when it cannot be opened: a login undone from a log that came from another computer. Being locked still throws. */
async function open<T>(e: EncryptedValue | null, blank: T): Promise<T | null> {
  if (!e) return blank;
  try {
    return { ...blank, ...JSON.parse(await decryptText(e)) as T };
  } catch (err) {
    if (err instanceof LockedError) throw err;
    return null;
  }
}
export const openWho = (l: ProviderLogin) => open<LoginWho>(l.who_encrypted, { username: '', code_to: '' });
export const openSecret = (l: ProviderLogin) => open<LoginSecret>(l.secret_encrypted, { password: '', notes: '' });

/** Adds a login, or saves changes to `old`. Only values that changed are encrypted again, so the log shows real changes only. */
export async function saveLogin(d: LoginDraft, old?: ProviderLogin, source: Source = 'ui', id = newId()): Promise<void> {
  const who: LoginWho = { username: d.username.trim(), code_to: d.code_to.trim() };
  const secret: LoginSecret = { password: d.password, notes: d.notes.trim() };
  const oldWho = old ? await openWho(old) : null;
  const oldSecret = old ? await openSecret(old) : null;
  const sameWho = !!old && !!oldWho && oldWho.username === who.username && oldWho.code_to === who.code_to;
  const sameSecret = !!old && !!oldSecret && oldSecret.password === secret.password && oldSecret.notes === secret.notes;
  await upsert('logins', {
    login_id: old?.login_id ?? id, provider_id: d.provider_id, site: d.site.trim(), url: d.url,
    who_encrypted: sameWho ? old.who_encrypted : await seal(who),
    secret_encrypted: sameSecret ? old.secret_encrypted : await seal(secret),
    has_password: !!secret.password, has_notes: !!secret.notes,
    password_set_on: !secret.password ? '' : old && oldSecret?.password === secret.password ? old.password_set_on : todayIso(),
  }, source);
}

/** The undo copy in the Audit Log keeps the encrypted values, so Revert brings the password back. */
export const deleteLogin = (id: string) => remove('logins', id, 'ui', 'DELETE', true);
