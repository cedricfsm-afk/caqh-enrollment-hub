import { FacilityChecklist } from '../../credentialing/checklists/FacilityChecklist';
import { GroupDocuments } from '../../credentialing/documents/GroupDocuments';
import { ExclusionHistory } from '../../credentialing/checks/ExclusionHistory';
import { upsert } from '../../core/db/repo';
import { confirmLocationDefault, defaultText, isLocationDefault } from '../../core/model/defaults';
import { fmtDate } from '../../core/model/dates';
import { digitsOnly, maskSsn } from '../../core/model/ssn';
import { formatSchedule, to12h } from '../../core/model/schedule';
import { WEEK_DAYS, type Location } from '../../core/model/types';
import { CopyButton } from '../../ui/CopyButton';
import { DefaultTag } from '../../ui/DefaultTag';
import { applySameAsService } from '../../imports/caqh/caqh-fill';
import { LOCATION_FIELDS, LOCATION_SECTIONS } from '../../core/model/fields';
import { PlusIcon } from '../../ui/icons';
import { CardTitle, EmptyState } from '../../ui/topics';
import { FacilityActions } from './FacilityActions';
import { SectionNav } from '../../ui/SectionNav';

const text = (v: unknown): string => (Array.isArray(v) ? v.join(', ') : String(v ?? ''));

/** Facility Info screen: every facility/group field with its own Copy button. */
export function FacilityDetails({ location, onAdd, onImport }: { location: Location | undefined; onAdd?: () => void; onImport?: () => void }) {
  if (!location) {
    return (
      <section className="facility none" aria-label="Facility/Group details">
        <h2 className="sr-only">Facility Info</h2>
        <EmptyState icon="building" title="No Facility/Group yet" actions={(
          <>
            {onAdd && <button type="button" className="primary" onClick={onAdd}><PlusIcon />Add Facility/Group</button>}
            {onImport && <button type="button" onClick={onImport}>Import a list</button>}
          </>
        )}>
          Type one in, or import many from Excel, CSV or a pasted list. Its details then fill your forms and rosters.
        </EmptyState>
      </section>
    );
  }
  const l = applySameAsService(location);
  const listed = new Set(LOCATION_SECTIONS.flatMap((s) => s.fields));
  const sections = [...LOCATION_SECTIONS, { title: 'Other', fields: LOCATION_FIELDS.map((f) => f.field).filter((f) => !listed.has(f)) }];
  const label = new Map(LOCATION_FIELDS.map((f) => [f.field, f.label]));
  const kind = new Map(LOCATION_FIELDS.map((f) => [f.field, f.kind]));
  return (
    <section className="facility has-jump" aria-label="Facility/Group details">
      <header className="exp-head jump-head">
        <h2>{l.service_location_name || l.group_name || 'Untitled location'}</h2>
        <FacilityActions key={l.location_id} location={location} />
        <SectionNav label="Jump to a section" />
      </header>
      <div className="cards packed">
        {sections.filter((s) => s.fields.length).map((s) => (
          <section className="card" key={s.title} aria-label={s.title}>
            <CardTitle title={s.title} />
            <dl className="copy-list">
              {s.fields.map((f) => {
                const name = label.get(f) ?? f;
                return (
                  <div key={f} className="copy-row" data-testid={`facility-${f}`}>
                    <dt>{name}</dt>
                    <dd><CopyButton label={name} value={kind.get(f) === 'date' ? fmtDate(text(l[f])) : f === 'ein_tin' ? digitsOnly(text(l[f])) : text(l[f])} />
                      {isLocationDefault(location, f) && (
                        <DefaultTag label={name} value={defaultText(`location.${f}`)} blank={!text(l[f])}
                          onConfirm={() => void upsert('locations', confirmLocationDefault(location, f), 'ui')} />
                      )}</dd>
                  </div>
                );
              })}
            </dl>
          </section>
        ))}
        <section className="card" aria-label="Location schedule">
          <CardTitle title="Location schedule" />
          <dl className="copy-list">
            <div className="copy-row"><dt>All open days</dt><dd><CopyButton label="Schedule" value={formatSchedule(l.schedule)} /></dd></div>
            {WEEK_DAYS.map((d) => {
              const h = l.schedule?.[d];
              const v = h?.open && h.start && h.end ? `${to12h(h.start)}-${to12h(h.end)}` : 'Closed';
              return <div key={d} className="copy-row"><dt>{d}</dt><dd><CopyButton label={`${d} hours`} value={v} /></dd></div>;
            })}
          </dl>
        </section>
        <section className="card" aria-label="Ownership and control interests">
          <CardTitle title="Ownership & control interests" />
          {!(l.ownership_interests ?? []).length && <p className="hint">None entered.</p>}
          {(l.ownership_interests ?? []).map((o, i) => (
            <dl className="copy-list owner" key={o.id}>
              <div className="copy-row"><dt>Owner {i + 1} name</dt><dd><CopyButton label={`Owner ${i + 1} name`} value={o.full_name} /></dd></div>
              <div className="copy-row"><dt>Address</dt><dd><CopyButton label={`Owner ${i + 1} address`} value={o.address} /></dd></div>
              <div className="copy-row"><dt>Ownership %</dt><dd><CopyButton label={`Owner ${i + 1} ownership %`} value={o.ownership_pct} /></dd></div>
              <div className="copy-row"><dt>Interest type</dt><dd><CopyButton label={`Owner ${i + 1} interest type`} value={o.interest_type} /></dd></div>
              <div className="copy-row"><dt>Relationship</dt><dd><CopyButton label={`Owner ${i + 1} relationship`} value={o.relationship} /></dd></div>
              <div className="copy-row"><dt>SSN</dt><dd>{maskSsn(o.ssn_last4) || '—'}</dd></div>
            </dl>
          ))}
        </section>
      </div>
      <GroupDocuments key={`docs-${l.location_id}`} location={location} />
      <FacilityChecklist key={`list-${l.location_id}`} location={location} />
      <ExclusionHistory key={l.location_id} checks={l.exclusion_checks} />
    </section>
  );
}
