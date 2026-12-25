import { providerName } from '../../core/model/names';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState, type ReactNode } from 'react';
import { db } from '../../core/db/db';
import { fmtDate } from '../../core/model/dates';
import { isTerminated, type Provider } from '../../core/model/types';
import { CopyButton } from '../../ui/CopyButton';
import { ExternalIcon, PlusIcon } from '../../ui/icons';
import { useRemembered } from '../../ui/remember';
import { EmptyState } from '../../ui/topics';
import { REVEAL_MS } from '../provider/SsnField';
import { LoginDialog } from './LoginDialog';
import { cleanUrl } from './sites';
import { blankDraft, openSecret, openWho, type LoginDraft } from '../../credentialing/logins/store';
import type { LoginSecret, LoginWho, ProviderLogin } from '../../core/model/login';

export const LOGINS_PROVIDER = 'logins.provider';
export const LOGINS_SEARCH = 'logins.search';
interface Opened { login: ProviderLogin; who: LoginWho | null }
const COLUMNS = 6;

function LoginRow({ login, who, onEdit }: Opened & { onEdit: () => void }) {
  const [shown, setShown] = useState<LoginSecret | null>(null);
  const [bad, setBad] = useState(who === null);
  // A saved change closes what was open.
  useEffect(() => { setShown(null); setBad(who === null); }, [login, who]);
  useEffect(() => {
    if (!shown) return;
    const t = setTimeout(() => setShown(null), REVEAL_MS);
    return () => clearTimeout(t);
  }, [shown]);
  const reveal = async () => {
    const s = await openSecret(login);
    if (s) setShown(s); else setBad(true);
  };
  const url = cleanUrl(login.url);
  /** Dots until Show is pressed. Copy works either way. */
  const hidden = (what: string, has: boolean, open: ReactNode, load: () => Promise<string>) => (!has ? <span className="muted">None</span> : (
    <span className="login-value">
      {open || <span className="dots" role="img" aria-label="Hidden">••••••••</span>}
      <CopyButton label={`${login.site} ${what}`} value="hidden" load={load} onBlocked={() => void reveal()} />
    </span>
  ));
  return (
    <>
      <tr>
        <th scope="row">{url ? <a href={url} target="_blank" rel="noopener noreferrer" title="Opens the site in a new tab">{login.site} <ExternalIcon /></a> : login.site}</th>
        {bad ? <td colSpan={2} className="warning">Locked on another computer. Edit to type it again.</td> : (
          <>
            <td>{hidden('username', !!who?.username, shown && <span className="copy-value">{who?.username}</span>, async () => who!.username)}</td>
            <td>{hidden('password', login.has_password, shown && <code>{shown.password}</code>, async () => { const s = shown ?? await openSecret(login); if (!s) throw new Error('unreadable'); return s.password; })}</td>
          </>
        )}
        <td>{who?.code_to}</td>
        <td className="saved">{login.password_set_on && fmtDate(login.password_set_on)}</td>
        <td className="end">
          {!bad && <button type="button" className="quiet" aria-expanded={!!shown} aria-label={`${shown ? 'Hide' : login.has_notes ? 'Show with notes:' : 'Show'} ${login.site} login`}
            onClick={() => (shown ? setShown(null) : void reveal())}>{shown ? 'Hide' : login.has_notes ? 'Show with notes' : 'Show'}</button>}
          <button type="button" aria-label={`Edit ${login.site} login`} onClick={onEdit}>Edit</button>
        </td>
      </tr>
      {shown?.notes && <tr className="login-notes"><td /><td colSpan={COLUMNS - 1}><b>Notes</b> {shown.notes}</td></tr>}
    </>
  );
}

/** Saved website logins, grouped by provider. Usernames and passwords are shown one login at a time and hide again by themselves. */
export function LoginsView({ onOpenProvider, onAddProvider }: { onOpenProvider: (providerId: string) => void; onAddProvider?: () => void }) {
  const providers = useLiveQuery(async () => (await db.providers.toArray()).sort((a, b) => providerName(a).localeCompare(providerName(b))), []);
  const rows = useLiveQuery(() => db.logins.toArray(), []);
  const [opened, setOpened] = useState<Opened[] | null>(null);
  const [providerId, setProviderId] = useRemembered(LOGINS_PROVIDER, '');
  const [search, setSearch] = useRemembered(LOGINS_SEARCH, '');
  const [editing, setEditing] = useState<{ start: LoginDraft; login?: ProviderLogin; unreadable?: boolean } | null>(null);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!rows) return;
    let alive = true;
    void Promise.all(rows.map(async (login) => ({ login, who: await openWho(login) })))
      .then((all) => { if (alive) setOpened(all); })
      .catch(() => undefined); // Locked in the meantime: the lock screen takes over.
    return () => { alive = false; };
  }, [rows]);

  if (!providers || !opened) return null;
  const picked = providers.some((p) => p.provider_id === providerId) ? providerId : '';
  const known = new Map<string, Provider>(providers.map((p) => [p.provider_id, p]));
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = opened.filter(({ login, who }) => {
    if (picked && login.provider_id !== picked) return false;
    const p = known.get(login.provider_id);
    const text = `${p ? providerName(p) : ''} ${login.site} ${who?.username ?? ''}`.toLowerCase();
    return words.every((w) => text.includes(w));
  }).sort((a, b) => a.login.site.localeCompare(b.login.site));
  const groups = [
    ...providers.map((p) => ({ provider: p as Provider | undefined, items: shown.filter((x) => x.login.provider_id === p.provider_id) })),
    // A restore or an undo can leave a login without its provider: keep it in sight, so it can be moved or deleted.
    { provider: undefined, items: shown.filter((x) => !known.has(x.login.provider_id)) },
  ].filter((g) => g.items.length);

  const add = (id = picked) => { setMsg(''); setEditing({ start: blankDraft(id) }); };
  const edit = async ({ login, who }: Opened) => {
    const secret = await openSecret(login);
    setMsg('');
    setEditing({
      login, unreadable: !who || !secret,
      start: { ...blankDraft(known.has(login.provider_id) ? login.provider_id : ''), site: login.site, url: login.url, ...who, ...secret },
    });
  };
  const addButton = <button type="button" className="primary" onClick={() => add()}><PlusIcon />Add login</button>;
  const pickedName = picked ? providerName(known.get(picked)!) : '';

  return (
    <section className="logins" aria-label="Logins">
      <header className="exp-head">
        <h2>Logins</h2>
        {providers.length > 0 && <div className="actions">{addButton}</div>}
      </header>
      <p className="hint logins-note">Encrypted with your passcode, and kept only in this browser and your encrypted backups. Usernames and passwords stay hidden until you press Show, and hide again after 30 seconds. A copied one stays on your clipboard until you copy something else.</p>
      {opened.length > 0 && (
        <div className="exp-filters">
          <label>Provider
            <select value={picked} onChange={(e) => setProviderId(e.target.value)}>
              <option value="">All providers</option>
              {providers.map((p) => <option key={p.provider_id} value={p.provider_id}>{providerName(p)}</option>)}
            </select>
          </label>
          <label>Search<input type="search" placeholder="Site, name or username" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
          {(picked || search) && <button type="button" onClick={() => { setProviderId(''); setSearch(''); }}>Show all</button>}
        </div>
      )}
      <p role="status" className={msg ? 'exp-msg' : 'sr-only'}>{msg}</p>
      {!providers.length && !opened.length ? (
        <EmptyState icon="key" title="Add a provider first" actions={onAddProvider && <button type="button" className="primary" onClick={onAddProvider}><PlusIcon />Add Provider</button>}>
          Each login belongs to a provider. Add one, then save their logins here.
        </EmptyState>
      )
        : !opened.length ? <EmptyState icon="key" title="No logins yet">Save a provider's CAQH, PECOS or payer portal login once, then copy it from here when you need it.</EmptyState>
        : !groups.length ? (
          <EmptyState icon="key" title={search ? 'No login matches' : `No logins for ${pickedName}`}>
            {search ? 'Try a shorter word, or choose Show all.' : 'Choose Add login to save the first one.'}
          </EmptyState>
        ) : (
          <div className="login-table">
            <table aria-label="Saved logins">
              <thead><tr><th scope="col">Site</th><th scope="col">Username</th><th scope="col">Password</th><th scope="col">Sign-in code goes to</th><th scope="col" className="saved">Password saved</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              {groups.map(({ provider: p, items }) => (
                <tbody key={p?.provider_id ?? 'none'}>
                  <tr className="login-group">
                    <th scope="rowgroup" colSpan={COLUMNS}>
                      <div>
                        {p ? <button type="button" className="link" title="Open this provider" onClick={() => onOpenProvider(p.provider_id)}>{providerName(p)}</button> : 'Provider no longer in the app'}
                        {p && isTerminated(p) && <span className="muted">Terminated</span>}
                        {p && <button type="button" className="quiet" aria-label={`Add login for ${providerName(p)}`} onClick={() => add(p.provider_id)}><PlusIcon />Add</button>}
                      </div>
                    </th>
                  </tr>
                  {items.map((x) => <LoginRow key={x.login.login_id} {...x} onEdit={() => void edit(x)} />)}
                </tbody>
              ))}
            </table>
          </div>
        )}
      {editing && <LoginDialog {...editing} providers={providers} onClose={() => setEditing(null)} onSaved={setMsg} />}
    </section>
  );
}
