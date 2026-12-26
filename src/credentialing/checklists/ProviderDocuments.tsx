import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { upsert } from '../../core/db/repo';
import { DOC_TYPES, GROUP_DOC_TYPES, type Provider } from '../../core/model/types';
import { filesOf } from '../documents/store';
import { WelcomeLetters } from '../documents/WelcomeLetters';
import { DocumentsChecklist } from './DocumentsChecklist';
import { ChecklistEditor } from './ChecklistEditor';
import { PROVIDER_TYPES, guessType } from './catalog';
import { checklistOf, loadChecklistEdits } from './store';

const STANDARD = DOC_TYPES.filter((t) => !(GROUP_DOC_TYPES as readonly string[]).includes(t));

/** The provider's documents, led by what their profession needs. */
export function ProviderDocuments({ provider: p }: { provider: Provider }) {
  const edits = useLiveQuery(loadChecklistEdits, []) ?? {};
  const [editing, setEditing] = useState(false);
  const [all, setAll] = useState(false);
  const list = checklistOf(p, edits);
  const guess = list ? undefined : PROVIDER_TYPES.find((t) => t.id === guessType(p.degree, '', p.primary_specialty));
  const setType = (id: string) => void upsert('providers', { ...p, provider_type: id }, 'ui');
  const items = list?.items ?? [];
  const listed = [...items].sort((a, b) => Number(a.need !== 'required') - Number(b.need !== 'required'));
  const names = listed.map((i) => i.doc);
  const attached = useLiveQuery(() => filesOf(p.provider_id), [p.provider_id]) ?? [];
  const onFile = [...p.documents.filter((d) => d.file_present || d.expires_on), ...attached].map((d) => d.doc_type);
  const rest = [...new Set([...STANDARD, ...onFile])].filter((d) => !names.includes(d));
  const tucked = list ? rest.filter((d) => !onFile.includes(d)) : [];
  const shown = [...names, ...rest.filter((d) => all || !tucked.includes(d))];
  const tag = (doc: string) => {
    const i = items.find((x) => x.doc === doc);
    return i ? `${i.need === 'required' ? 'Needed' : 'If it applies'}${i.states?.length ? ` in ${i.states.join(', ')}` : ''}` : '';
  };
  return (
    <>
      <DocumentsChecklist title="Provider documents" owner={{ owner_type: 'provider', owner_id: p.provider_id }} types={shown} docs={p.documents} tagFor={list ? tag : undefined}
        onChange={(documents) => void upsert('providers', { ...p, documents }, 'ui')}
        head={(
          <div className="detail-row">
            <label>Provider type<select value={list?.id ?? ''} onChange={(e) => setType(e.target.value)}>
              <option value="">Not set</option>{PROVIDER_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
            {guess && <button type="button" onClick={() => setType(guess.id)}>Use {guess.label}</button>}
            {list && <button type="button" onClick={() => setEditing(true)}>Edit checklist</button>}
            {!list && <span className="hint">Set the type to see which documents this provider needs.</span>}
          </div>
        )}
        foot={<>{tucked.length > 0 && <button type="button" className="quiet" aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? 'Hide other documents' : `Show ${tucked.length} other documents`}</button>}<WelcomeLetters providerId={p.provider_id} /></>} />
      {editing && list && <ChecklistEditor type={list} onClose={() => setEditing(false)} />}
    </>
  );
}
