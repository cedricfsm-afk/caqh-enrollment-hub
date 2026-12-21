import type { Location } from '../model/types';
import { CopyButton } from '../ui/CopyButton';
import { applySameAsService } from './caqh-fill';
import { LOCATION_FIELDS, LOCATION_SECTIONS } from './fields';

const text = (v: unknown): string => (Array.isArray(v) ? v.join(', ') : String(v ?? ''));

/** Facility/Group Details workspace: every facility/group field with its own Copy button. */
export function FacilityDetails({ location, onEdit }: { location: Location | undefined; onEdit: () => void }) {
  if (!location) return <section className="facility" aria-label="Facility/Group details"><p className="empty">No Facility/Group yet. Add one with + Add Location.</p></section>;
  const l = applySameAsService(location);
  const listed = new Set(LOCATION_SECTIONS.flatMap((s) => s.fields));
  const sections = [...LOCATION_SECTIONS, { title: 'Other', fields: LOCATION_FIELDS.map((f) => f.field).filter((f) => !listed.has(f)) }];
  const label = new Map(LOCATION_FIELDS.map((f) => [f.field, f.label]));
  return (
    <section className="facility" aria-label="Facility/Group details">
      <header className="exp-head">
        <h2>Facility/Group Details: {l.service_location_name || l.group_name || 'Untitled location'}</h2>
        <div className="actions"><button type="button" onClick={onEdit}>Edit Facility/Group</button></div>
      </header>
      <div className="cards">
        {sections.filter((s) => s.fields.length).map((s) => (
          <section className="card" key={s.title} aria-label={s.title}>
            <h3>{s.title}</h3>
            <dl className="copy-list">
              {s.fields.map((f) => {
                const name = label.get(f) ?? f;
                return (
                  <div key={f} className="copy-row" data-testid={`facility-${f}`}>
                    <dt>{name}</dt>
                    <dd><CopyButton label={name} value={text(l[f])} /></dd>
                  </div>
                );
              })}
            </dl>
          </section>
        ))}
      </div>
    </section>
  );
}
