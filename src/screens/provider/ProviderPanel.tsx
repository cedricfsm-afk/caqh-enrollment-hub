import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../core/db/db';
import { upsert } from '../../core/db/repo';
import { withoutCaqh, type Location, type Provider } from '../../core/model/types';
import { defaultText, isProviderDefault, providerDefaultValue } from '../../core/model/defaults';
import { AssignmentsCard } from './AssignmentsCard';
import { CaqhCredentialsCard } from './CaqhCredentialsCard';
import { CaqhLocationsCard } from './CaqhLocationsCard';
import { ProviderDocuments } from '../../credentialing/checklists/ProviderDocuments';
import { ExclusionHistory } from '../../credentialing/checks/ExclusionHistory';
import { ContactCard } from './ContactCard';
import { StateLicenses } from './StateLicenses';
import { FieldCard } from './FieldCard';
import { fieldApplies, PROVIDER_CARDS } from '../../core/model/fields';
import { cleanState, licensesOf } from '../../core/model/credentials';
import { flaggedFields } from './missing';
import type { ReadinessStatus } from '../../credentialing/readiness/types';
import { SsnField } from './SsnField';
import { DisclosuresCard } from './DisclosuresCard';
import { EducationCard, ReferencesCard } from './ApplicationLists';
import { WorkHistoryEditor } from './WorkHistoryEditor';
import { ProviderActions } from './ProviderActions';
import { TaxonomiesEditor } from './ProviderLists';
import { ClaimsCard, CoursesCard, HospitalPrivilegesCard } from './RecordLists';
import { NPI_REGISTRY_URL } from '../../core/model/links';
import { VerificationCard } from '../../credentialing/verification/VerificationCard';
import { ExternalIcon } from '../../ui/icons';
import { Avatar, CardTitle } from '../../ui/topics';
import { SectionNav, type StopGroup } from '../../ui/SectionNav';

const READY_TEXT: Record<ReadinessStatus, string> = { READY: 'Ready', WARN: 'Has warnings', BLOCKED: 'Blocked' };

/** The jump menus. The cards further down the page follow the same order. */
const SECTIONS: StopGroup[] = [
  { label: 'Profile', stops: ['Identity', 'IDs', 'Contact', 'Directory', 'Taxonomies'] },
  { label: 'Locations', stops: ['Locations', 'Hospitals', 'CAQH locations'] },
  { label: 'Licenses & coverage', stops: ['License & DEA', 'State licenses', 'Board', 'Medicare & Medicaid', 'Malpractice', 'CAQH policies'] },
  { label: 'Documents & checks', stops: ['Documents', 'Verification', 'Exclusion checks'] },
  { label: 'Education & work', stops: ['Education', 'CME', 'Work history', 'References'] },
  { label: 'Disclosures', stops: ['Disclosures', 'Claims'] },
];

export function ProviderPanel({ provider, locations, readiness, onLogins }: {
  provider: Provider; locations: Location[];
  /** Worst readiness across this provider's enrollments. */
  readiness?: ReadinessStatus;
  /** Opens this provider's saved logins. */
  onLogins?: () => void;
}) {
  const flagged = flaggedFields(provider);
  const save = (field: string, value: unknown) => void upsert('providers', {
    ...provider, [field]: value, field_confidence: { ...provider.field_confidence, [field]: 'confirmed' },
  }, 'ui');
  const confirm = (field: string) => void upsert('providers', {
    ...provider,
    // A blank default takes the value forms already print for it.
    ...(isProviderDefault(provider, field) && !String(provider[field] ?? '') ? { [field]: providerDefaultValue(field) } : {}), field_confidence: { ...provider.field_confidence, [field]: 'confirmed' },
  }, 'ui');

  const assigned = useLiveQuery(() => db.assignments.where('provider_id').equals(provider.provider_id).toArray(), [provider.provider_id]) ?? [];
  const clinics = locations.filter((l) => assigned.some((a) => a.location_id === l.location_id));
  const states = new Set([provider.primary_license_state, ...licensesOf(provider).map((l) => l.state), ...clinics.map((l) => l.service_state)].map(cleanState));

  // Shown here in plain text, not in the provider list, so the list stays quiet.
  const state = [readiness && `Enrollments: ${READY_TEXT[readiness]}`, flagged.size > 0 && `${flagged.size} missing`, withoutCaqh(provider) && 'No CAQH profile'].filter(Boolean).join(' · ');

  return (
    <section className="provider has-jump" aria-label="Provider details">
      <header className="provider-head jump-head">
        <div className="provider-id"><Avatar first={provider.legal_first_name} last={provider.legal_last_name} /><div><h2>{[provider.legal_last_name, provider.legal_first_name].filter(Boolean).join(', ') || 'New provider'}{provider.degree ? `, ${provider.degree}` : ''}</h2>{state && <p className="provider-state" data-testid="provider-state">{state}</p>}</div></div>
        <ProviderActions provider={provider} onLogins={onLogins} />
        <SectionNav key={provider.provider_id} label="Jump to a section" groups={SECTIONS} />
      </header>
      <div className="cards packed">
        {PROVIDER_CARDS.map((card) => (
          <section className="card" key={card.title} aria-label={card.title}>
            <CardTitle title={card.title} />
            {card.fields.filter((def) => fieldApplies(def, provider, states)).filter((def) => !withoutCaqh(provider) || !def.field.startsWith('caqh_')).map((def) => (
              <div key={`${provider.provider_id} ${def.field}`} className="field-wrap">
                <FieldCard def={def} value={provider[def.field]} flagged={flagged.has(def.field)}
                  onSave={(v) => save(def.field, v)} onConfirm={() => confirm(def.field)}
                  defaultValue={isProviderDefault(provider, def.field) ? defaultText(`provider.${def.field}`) : undefined} />
                {def.field === 'individual_npi' && (
                  <a className="npi-lookup" href={NPI_REGISTRY_URL} target="_blank" rel="noopener noreferrer"
                    title="Opens the CMS NPI Registry in a new tab. Nothing is sent from this app: copy the NPI and paste it there.">
                    Lookup NPI Registry <ExternalIcon />
                  </a>
                )}
              </div>
            ))}
            {card.title === 'IDs & CAQH' && !provider.caqh_id.trim() && (
              <label className="inline no-caqh"><input type="checkbox" checked={!!provider.no_caqh} onChange={(e) => save('no_caqh', e.target.checked)} />No CAQH profile</label>
            )}
            {card.title === 'Identity' && <SsnField key={provider.provider_id} provider={provider} flagged={flagged.has('ssn')} />}
          </section>
        ))}
        <ContactCard key={provider.provider_id} provider={provider} />
      </div>
      <TaxonomiesEditor provider={provider} />
      <AssignmentsCard provider={provider} locations={locations} />
      <HospitalPrivilegesCard provider={provider} />
      <CaqhLocationsCard provider={provider} locations={locations} />
      <StateLicenses key={`lic-${provider.provider_id}`} provider={provider} />
      <CaqhCredentialsCard provider={provider} />
      <ProviderDocuments key={`doc-${provider.provider_id}`} provider={provider} />
      <VerificationCard key={`ver-${provider.provider_id}`} provider={provider} />
      <ExclusionHistory checks={provider.exclusion_checks} />
      <EducationCard provider={provider} />
      <CoursesCard key={`ce-${provider.provider_id}`} provider={provider} />
      <WorkHistoryEditor provider={provider} />
      <ReferencesCard provider={provider} />
      <DisclosuresCard provider={provider} />
      <ClaimsCard provider={provider} />
    </section>
  );
}
