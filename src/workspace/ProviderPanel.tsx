import { upsert } from '../db/repo';
import { DOC_TYPES, GROUP_DOC_TYPES, type Location, type Provider } from '../model/types';
import { AssignmentsCard } from './AssignmentsCard';
import { CaqhCredentialsCard } from './CaqhCredentialsCard';
import { CaqhLocationsCard } from './CaqhLocationsCard';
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
      <CaqhLocationsCard provider={provider} locations={locations} />
      <WorkHistoryEditor provider={provider} />
      <DocumentsChecklist title="Provider documents" types={PROVIDER_DOC_TYPES} docs={provider.documents}
        onChange={(documents) => void upsert('providers', { ...provider, documents }, 'ui')} />
    </section>
  );
}
