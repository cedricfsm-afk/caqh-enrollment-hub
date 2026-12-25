import { db } from '../../core/db/db';
import { upsert } from '../../core/db/repo';
import { blankCaqhProfile } from '../../core/model/factories';
import type { CaqhProfile, Provider } from '../../core/model/types';
import { CardTitle } from '../../ui/topics';
import { FieldCard } from './FieldCard';

interface ContactField { field: string; label: string; get: (c: CaqhProfile) => string; put: (c: CaqhProfile, v: string) => CaqhProfile }
const home = (k: 'address_1' | 'address_2' | 'city' | 'state' | 'zip', label: string): ContactField =>
  ({ field: `home_${k}`, label, get: (c) => c.home[k], put: (c, v) => ({ ...c, home: { ...c.home, [k]: v } }) });
const FIELDS: ContactField[] = [
  { field: 'contact_email', label: 'Email', get: (c) => c.email, put: (c, v) => ({ ...c, email: v }) },
  { field: 'cell_phone', label: 'Cell phone', get: (c) => c.cell_phone, put: (c, v) => ({ ...c, cell_phone: v }) },
  { field: 'home_phone', label: 'Home phone', get: (c) => c.home_phone, put: (c, v) => ({ ...c, home_phone: v }) },
  home('address_1', 'Home address'), home('address_2', 'Address line 2'), home('city', 'City'), home('state', 'State'), home('zip', 'ZIP'),
];

/** Email, phone and home address. A CAQH import fills them; for everyone else they are typed here. */
export function ContactCard({ provider }: { provider: Provider }) {
  const profile = provider.caqh_profile ?? blankCaqhProfile();
  const save = async (f: ContactField, v: string) => {
    const p = await db.providers.get(provider.provider_id);
    if (p) await upsert('providers', { ...p, caqh_profile: f.put(p.caqh_profile ?? blankCaqhProfile(), v) }, 'ui');
  };
  return (
    <section className="card" aria-label="Contact">
      <CardTitle title="Contact" />
      {FIELDS.map((f) => (
        <div key={f.field} className="field-wrap">
          <FieldCard def={{ field: f.field as never, label: f.label }} value={f.get(profile) ?? ''} flagged={false} onSave={(v) => void save(f, String(v))} onConfirm={() => undefined} />
        </div>
      ))}
    </section>
  );
}
