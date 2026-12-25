import { providerName } from '../../core/model/names';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { db } from '../../core/db/db';
import { isTerminated, type Provider } from '../../core/model/types';
import { useFieldError } from '../../ui/field-error';
import { Modal } from '../../ui/Modal';
import { confirmDiscard, useUnsaved } from '../../ui/unsaved';
import { KNOWN_SITES, cleanUrl, knownSite } from './sites';
import { deleteLogin, saveLogin, type LoginDraft } from '../../credentialing/logins/store';
import type { ProviderLogin } from '../../core/model/login';

/** Add or change one login. `start` holds the opened values of `login`, or a blank draft. */
export function LoginDialog({ start, login, providers, unreadable, onClose, onSaved }: {
  start: LoginDraft; login?: ProviderLogin; providers: Provider[];
  /** The saved values could not be opened, so they have to be typed again. */
  unreadable?: boolean;
  onClose: () => void; onSaved: (message: string) => void;
}) {
  const [d, setD] = useState(start);
  const [show, setShow] = useState(false);
  const [asking, setAsking] = useState(false);
  const { fail, clear, mark, message } = useFieldError();
  const [busy, setBusy] = useState(false);
  const payers = useLiveQuery(() => db.payers.orderBy('sort_order').toArray(), []) ?? [];
  useUnsaved(JSON.stringify(d) !== JSON.stringify(start));

  const set = (patch: Partial<LoginDraft>) => { setD((c) => ({ ...c, ...patch })); clear(); };
  const setSite = (site: string) => {
    // Fills in the link of a known site, but never replaces one the user typed.
    const ours = !d.url || d.url === knownSite(d.site)?.url;
    set({ site, ...(ours ? { url: knownSite(site)?.url ?? '' } : {}) });
  };
  const close = () => { if (confirmDiscard()) onClose(); };
  const run = async (job: () => Promise<void>, message: string) => {
    setBusy(true);
    try {
      await job();
      onSaved(message);
      onClose();
    } catch (err) {
      fail(`Could not save: ${err instanceof Error ? err.message : String(err)}`);
      setBusy(false);
    }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!d.provider_id) return fail('Pick the provider.', 'provider');
    if (!d.site.trim()) return fail('Enter the site, such as CAQH.', 'site');
    if (!d.username.trim() && !d.password) return fail('Enter the username or the password.', 'username', 'password');
    const url = cleanUrl(d.url);
    if (d.url.trim() && !url) return fail('This link is not a web address. Check it, or leave it blank.', 'link');
    void run(() => saveLogin({ ...d, url }, login), `Saved the ${d.site.trim()} login.`);
  };

  return (
    <Modal label={login ? 'Edit login' : 'Add login'} onClose={close} onSubmit={save} className="login-dialog">
      <h2>{login ? 'Edit Login' : 'Add Login'}</h2>
      {unreadable && <p className="warning">The saved username and password were locked on another computer and cannot be opened here. Type them again.</p>}
      <div className="form-section">
        <label>Provider
          <select {...mark('provider')} value={d.provider_id} onChange={(e) => set({ provider_id: e.target.value })}>
            <option value="">Pick a provider</option>
            {providers.map((p) => <option key={p.provider_id} value={p.provider_id}>{providerName(p)}{isTerminated(p) ? ' (terminated)' : ''}</option>)}
          </select>
        </label>
        <label>Site<input {...mark('site')} list="login-sites" autoComplete="off" placeholder="CAQH, PECOS, a payer portal" value={d.site} onChange={(e) => setSite(e.target.value)} /></label>
        <datalist id="login-sites">
          {KNOWN_SITES.map((s) => <option key={s.name} value={s.name} />)}
          {payers.map((p) => <option key={p.payer_id} value={`${p.name} portal`} />)}
        </datalist>
        {knownSite(d.site)?.medicare && (
          <p className="hint beside">Medicare does not allow shared accounts. If you have surrogate access, save your own login here instead of the provider's.</p>
        )}
        <label>Link<input {...mark('link')} inputMode="url" autoComplete="off" spellCheck={false} value={d.url} onChange={(e) => set({ url: e.target.value })} /></label>
        <label>Username<input {...mark('username')} autoComplete="off" autoCapitalize="off" spellCheck={false} value={d.username} onChange={(e) => set({ username: e.target.value })} /></label>
        {/* Not type=password: Chrome would offer to save it to the user's Google account. */}
        <div className="pass-row">
          <label>Password<input {...mark('password')} className={show ? undefined : 'masked'} autoComplete="off" autoCapitalize="off" spellCheck={false} value={d.password} onChange={(e) => set({ password: e.target.value })} /></label>
          <button type="button" aria-pressed={show} aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow((v) => !v)}>{show ? 'Hide' : 'Show'}</button>
        </div>
        <label>Sign-in code goes to<input autoComplete="off" placeholder="Phone or email that gets the code" value={d.code_to} onChange={(e) => set({ code_to: e.target.value })} /></label>
        <label className="tall">Notes<textarea className="follow-note" rows={3} spellCheck={false} placeholder="Security questions, PIN" value={d.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
      </div>
      {message}
      {asking ? (
        <div className="row-actions" role="alertdialog" aria-label="Confirm delete">
          <p>Delete this login? You can undo it in Data, Audit Log.</p>
          <button type="button" autoFocus onClick={() => setAsking(false)}>Keep</button>
          <button type="button" className="danger" disabled={busy} onClick={() => void run(() => deleteLogin(login!.login_id), `Deleted the ${login!.site} login.`)}>Delete</button>
        </div>
      ) : (
        <div className="row-actions">
          {login && <button type="button" className="danger-quiet" onClick={() => setAsking(true)}>Delete login</button>}
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>Save login</button>
        </div>
      )}
    </Modal>
  );
}
