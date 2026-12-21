import { upsert } from '../db/repo';
import { blankLocation } from '../model/factories';
import { newId } from '../model/id';
import { DOC_TYPES, GROUP_DOC_TYPES, type Location, type Provider } from '../model/types';
import { AssignmentsCard } from './AssignmentsCard';
import { CaqhCredentialsCard } from './CaqhCredentialsCard';
import { DocumentsChecklist } from './DocumentsChecklist';
import { FieldCard } from './FieldCard';
import { PROVIDER_CARDS } from './fields';
import { flaggedFields } from './missing';
import { SsnField } from './SsnField';
import { WorkHistoryEditor } from './WorkHistoryEditor';

const PROVIDER_DOC_TYPES = DOC_TYPES.filter((t) => !(GROUP_DOC_TYPES as readonly string[]).includes(t));

export function ProviderPanel({ provider, locations }: { provider: Provider; locations: Location[] }) {
  const flagged = flaggedFields(provider);
  const save = (field: string, value: unknown) => void upsert('providers', {
    ...provider, [field]: value, field_confidence: { ...provider.field_confidence, [field]: 'confirmed' },
  }, 'ui');
  const confirm = (field: string) => void upsert('providers', {
    ...provider, field_confidence: { ...provider.field_confidence, [field]: 'confirmed' },
  }, 'ui');

  async function createLocation(i: number) {
    const c = provider.caqh_practice_locations[i];
    await upsert('locations', {
      ...blankLocation(newId()), service_location_name: c.name, service_address_1: c.address_1,
      service_address_2: c.address_2, service_city: c.city, service_state: c.state || 'TX', service_zip: c.zip,
      service_phone: c.phone,
    }, 'ui');
  }

  return (
    <section className="provider" aria-label="Provider details">
      <h2>{[provider.legal_last_name, provider.legal_first_name].filter(Boolean).join(', ') || 'New provider'}{provider.degree ? `, ${provider.degree}` : ''}</h2>
      <div className="cards">
        {PROVIDER_CARDS.map((card) => (
          <section className="card" key={card.title} aria-label={card.title}>
            <h3>{card.title}</h3>
            {card.fields.map((def) => (
              <FieldCard key={def.field} def={def} value={provider[def.field]} flagged={flagged.has(def.field)}
                onSave={(v) => save(def.field, v)} onConfirm={() => confirm(def.field)} />
            ))}
            {card.title === 'Identity' && <SsnField key={provider.provider_id} provider={provider} flagged={flagged.has('ssn')} />}
          </section>
        ))}
      </div>
      <CaqhCredentialsCard provider={provider} />
      <AssignmentsCard provider={provider} locations={locations} />
      {provider.caqh_practice_locations.length > 0 && (
        <section className="card" aria-label="CAQH practice locations">
          <h3>Practice locations in CAQH</h3>
          <ul>
            {provider.caqh_practice_locations.map((c, i) => (
              <li key={i}>
                {c.name} — {c.address_1}{c.address_2 ? `, ${c.address_2}` : ''}, {c.city}, {c.state} {c.zip}{' '}
                <button type="button" aria-label={`Create location from ${c.name}`} onClick={() => void createLocation(i)}>Create location from this</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <WorkHistoryEditor provider={provider} />
      <DocumentsChecklist title="Provider documents" types={PROVIDER_DOC_TYPES} docs={provider.documents}
        onChange={(documents) => void upsert('providers', { ...provider, documents }, 'ui')} />
    </section>
  );
}
