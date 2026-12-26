import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../../core/db/db';
import { upsert } from '../../core/db/repo';
import { fmtDate } from '../../core/model/dates';
import { newId } from '../../core/model/id';
import { digitsOnly } from '../../core/model/ssn';
import { BOARD_ACTION_STATUSES, CLAIM_STATUSES, COURSE_KINDS, PRIVILEGE_STATUSES, type BoardAction, type Course, type CourseGoal, type HospitalPrivilege, type MalpracticeClaim, type Provider } from '../../core/model/types';
import { DocFiles } from '../../credentialing/documents/DocFiles';
import { filesOf } from '../../credentialing/documents/store';
import { DEA_HOURS, courseRows, deaTraining } from '../../credentialing/verification/courses';
import { DateInput } from '../../ui/DateInput';
import { CardTitle } from '../../ui/topics';
import { EntryList, type ListSpec } from './ApplicationLists';
import { patchList } from './ProviderLists';

/** A new entry gets its id when it is saved. */
const withIds = <T extends { id: string }>(l: T[]): T[] => l.map((x) => (x.id ? x : { ...x, id: newId() }));

const HOSPITAL: ListSpec<HospitalPrivilege> = {
  what: 'hospital', name: (h) => h.hospital_name || 'hospital',
  blank: { id: '', hospital_name: '', hospital_npi: '', hospital_ein: '', hospital_address: '', status: '', start_date: '', reappointment_date: '' },
  items: [
    { field: 'hospital_name', label: 'Hospital name', needed: true }, { field: 'status', label: 'Status', options: PRIVILEGE_STATUSES },
    { field: 'start_date', label: 'Started', kind: 'date' }, { field: 'reappointment_date', label: 'Reappointment due', kind: 'date' },
    { field: 'hospital_npi', label: 'Hospital NPI', clean: (v) => digitsOnly(v).slice(0, 10) }, { field: 'hospital_ein', label: 'Hospital EIN', clean: (v) => digitsOnly(v).slice(0, 9) },
    { field: 'hospital_address', label: 'Hospital address' },
  ],
  columns: [['Hospital', (h) => h.hospital_name], ['Status', (h) => h.status ?? ''], ['Started', (h) => fmtDate(h.start_date ?? '')], ['Reappointment due', (h) => fmtDate(h.reappointment_date ?? '')], ['NPI', (h) => h.hospital_npi]],
};

export function HospitalPrivilegesCard({ provider: p }: { provider: Provider }) {
  const list = p.hospital_privileges ?? [];
  return (
    <section className="card" aria-label="Hospital privileges">
      <CardTitle title="Hospital / facility privileges" />
      <p className="hint">The reappointment date shows in Expirations, and on Today 90 days ahead.</p>
      <EntryList spec={HOSPITAL} list={list} onEdit={(fn) => patchList(p.provider_id, 'hospital_privileges', (l) => withIds(fn(l)))} />
      {list.some((h) => h.hospital_npi && h.hospital_npi.length !== 10) && <p className="hint warning">A hospital NPI should be 10 digits.</p>}
    </section>
  );
}

const CLAIM: ListSpec<MalpracticeClaim> = {
  what: 'claim', name: (c) => `claim ${fmtDate(c.filed_date || c.incident_date)}`.trim(),
  blank: { id: '', incident_date: '', filed_date: '', status: '', amount: '', carrier: '', description: '' },
  items: [
    { field: 'incident_date', label: 'Incident date', kind: 'date' }, { field: 'filed_date', label: 'Date filed', kind: 'date' }, { field: 'status', label: 'Status', options: CLAIM_STATUSES, needed: true },
    { field: 'amount', label: 'Amount paid' }, { field: 'carrier', label: 'Carrier' }, { field: 'description', label: 'What happened', needed: true },
  ],
  columns: [['Filed', (c) => fmtDate(c.filed_date)], ['Status', (c) => c.status], ['Paid', (c) => c.amount], ['Carrier', (c) => c.carrier], ['What happened', (c) => c.description]],
};
const ACTION: ListSpec<BoardAction> = {
  what: 'board action', name: (a) => `${a.state} ${a.action}`.trim(),
  blank: { id: '', date: '', state: '', action: '', status: '', description: '' },
  items: [
    { field: 'date', label: 'Date', kind: 'date' }, { field: 'state', label: 'State', kind: 'state' }, { field: 'action', label: 'Action', needed: true, hint: 'Reprimand, probation' },
    { field: 'status', label: 'Status', options: BOARD_ACTION_STATUSES }, { field: 'description', label: 'Details' },
  ],
  columns: [['Date', (a) => fmtDate(a.date)], ['State', (a) => a.state], ['Action', (a) => a.action], ['Status', (a) => a.status], ['Details', (a) => a.description]],
};

/** What a credentialing file must explain. Most providers have none. */
export function ClaimsCard({ provider: p }: { provider: Provider }) {
  return (
    <section className="card" aria-label="Claims and board actions">
      <CardTitle title="Claims & board actions" />
      <div className="state-list">
        <h4>Malpractice claims</h4>
        <p className="hint">Leave empty if there are none. Log the lookup itself under Verification log.</p>
        <EntryList spec={CLAIM} list={p.claims ?? []} onEdit={(fn) => patchList(p.provider_id, 'claims', (l) => withIds(fn(l)))} />
      </div>
      <div className="state-list">
        <h4>License board actions</h4>
        <EntryList spec={ACTION} list={p.board_actions ?? []} onEdit={(fn) => patchList(p.provider_id, 'board_actions', (l) => withIds(fn(l)))} />
      </div>
    </section>
  );
}

const COURSE: ListSpec<Course> = {
  what: 'course', name: (c) => c.title,
  blank: { id: '', title: '', kind: 'CME / CE', date: '', hours: '', state: '' },
  items: [
    { field: 'title', label: 'Course', needed: true }, { field: 'kind', label: 'Type', options: COURSE_KINDS, needed: true }, { field: 'date', label: 'Date done', kind: 'date', needed: true },
    { field: 'hours', label: 'Hours', needed: true, hint: 'e.g. 8', clean: (v) => v.replace(/[^\d.]/g, '') }, { field: 'state', label: 'Only for state', kind: 'state', hint: 'Blank = every license' },
  ],
  columns: [['Course', (c) => c.title], ['Type', (c) => c.kind], ['Date', (c) => fmtDate(c.date)], ['Hours', (c) => c.hours], ['State', (c) => c.state || 'All']],
};
export const CERTIFICATE = 'CME Certificate';

/** Hours done against what each license wants, and the one-time DEA training. */
export function CoursesCard({ provider: p }: { provider: Provider }) {
  const [problem, setProblem] = useState('');
  const files = (useLiveQuery(() => filesOf(p.provider_id), [p.provider_id]) ?? []).filter((f) => f.doc_type === CERTIFICATE);
  const rows = courseRows(p);
  const dea = deaTraining(p);
  const goal = (state: string, patch: Partial<CourseGoal>) => void patchList(p.provider_id, 'course_goals', (l) => {
    const cur = l.find((g) => g.state === state) ?? { state, hours: '', since: '' };
    return [...l.filter((g) => g.state !== state), { ...cur, ...patch }];
  });
  const setDea = async (dea_training: '' | 'Done' | 'Exempt') => { const cur = await db.providers.get(p.provider_id); if (cur) await upsert('providers', { ...cur, dea_training }, 'ui'); };
  return (
    <section className="card courses-card" aria-label="Training and CME">
      <CardTitle title="Training & CME" />
      {rows.length > 0 && (
        <table aria-label="Hours by license">
          <thead><tr><th>License</th><th>Hours needed</th><th>Count from</th><th>Done</th><th>License expires</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.state}>
              <th scope="row">{r.state}</th>
              <td><input key={r.hours} inputMode="decimal" defaultValue={r.hours} aria-label={`Hours ${r.state} needs`} onBlur={(e) => { const v = e.target.value.replace(/[^\d.]/g, ''); if (v !== r.hours) goal(r.state, { hours: v }); else e.target.value = v; }} /></td>
              <td><DateInput value={r.since} aria-label={`Count ${r.state} hours from`} onChange={(v) => goal(r.state, { since: v })} /></td>
              <td>{r.short === null ? r.done : <span className={r.short ? 'badge warn' : 'badge ok'}>{r.short ? `${r.done}, ${r.short} to go` : `${r.done}, complete`}</span>}</td>
              <td>{fmtDate(r.exp)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <p className="hint">Each state board sets its own hours. Type in what the board asks for this renewal.</p>
      <EntryList spec={COURSE} list={p.courses ?? []} onEdit={(fn) => patchList(p.provider_id, 'courses', (l) => withIds(fn(l)))} />
      {(dea.state !== 'none' || p.dea_training) && (
        <div className="detail-row dea-training">
          <label>DEA {DEA_HOURS}-hour training<select value={p.dea_training ?? ''} onChange={(e) => void setDea(e.target.value as '' | 'Done' | 'Exempt')}>
            <option value="">From the courses above</option><option>Done</option><option>Exempt</option></select></label>
          <span className={dea.state === 'short' ? 'badge warn' : 'badge ok'}>{dea.state === 'exempt' ? 'Exempt' : dea.state === 'done' ? 'Done' : `${dea.hours} of ${DEA_HOURS} hours`}</span>
          <span className="hint">Asked once, when a DEA registration is new or renewed.</span>
        </div>
      )}
      <div className="letter-row"><span>Certificates</span><DocFiles owner={{ owner_type: 'provider', owner_id: p.provider_id }} doc={CERTIFICATE} files={files} onProblem={setProblem} /></div>
      {problem && <p role="alert" className="error">{problem}</p>}
    </section>
  );
}
