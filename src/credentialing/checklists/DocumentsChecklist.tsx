import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { DocFiles } from '../documents/DocFiles';
import { filesOf, type FileOwner } from '../documents/store';
import { DateInput } from '../../ui/DateInput';
import type { ReactNode } from 'react';
import type { DocItem } from '../../core/model/types';
import { CardTitle } from '../../ui/topics';

/** Checklist for a fixed set of document types; missing rows are treated as not on file. */
export function DocumentsChecklist({ types, docs, onChange, title, owner, unsaved = false, tagFor, head, foot }: {
  types: readonly string[]; docs: DocItem[]; onChange: (docs: DocItem[]) => void; title: string;
  /** Whose documents these are: lets files be attached. Leave out for a record that is not saved yet. */
  owner?: FileOwner;
  /** The ticks here are a draft, so an attached file must tick its box in the draft too. */
  unsaved?: boolean;
  /** "Needed" and the like, next to a document. */
  tagFor?: (doc: string) => string; head?: ReactNode; foot?: ReactNode;
}) {
  const get = (t: string): DocItem => docs.find((d) => d.doc_type === t) ?? { doc_type: t, file_present: false, expires_on: null, verified_at: null };
  const set = (t: string, patch: Partial<DocItem>) => {
    const next = { ...get(t), ...patch };
    onChange([...docs.filter((d) => d.doc_type !== t), next]);
  };
  const files = useLiveQuery(() => (owner ? filesOf(owner.owner_id) : []), [owner?.owner_id]) ?? [];
  const [problem, setProblem] = useState('');
  return (
    <section className="card" aria-label={title}>
      <CardTitle title={title} />
      {head}
      <table>
        <thead><tr><th>Document</th><th>Expires</th><th>Verified</th>{owner && <th>File</th>}</tr></thead>
        <tbody>
          {types.map((t) => {
            const d = get(t);
            return (
              <tr key={t}>
                <td><label><input type="checkbox" checked={d.file_present} onChange={(e) => set(t, { file_present: e.target.checked })} aria-label={`${t} on file`} /> {t}</label>{tagFor?.(t) && <span className={tagFor(t).startsWith('Needed') && !d.file_present ? 'badge warn' : 'badge'}>{tagFor(t)}</span>}</td>
                <td><DateInput aria-label={`${t} expires`} value={d.expires_on ?? ''} onChange={(v) => set(t, { expires_on: v || null })} /></td>
                <td><DateInput aria-label={`${t} verified`} value={d.verified_at ?? ''} onChange={(v) => set(t, { verified_at: v || null })} /></td>
                {owner && <td><DocFiles owner={owner} doc={t} files={files.filter((f) => f.doc_type === t)} onProblem={setProblem} onAttached={unsaved ? () => set(t, { file_present: true }) : undefined} /></td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      {problem && <p role="alert" className="error">{problem}</p>}
      {foot}
    </section>
  );
}
