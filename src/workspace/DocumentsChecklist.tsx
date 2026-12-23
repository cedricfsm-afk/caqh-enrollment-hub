import { DateInput } from '../ui/DateInput';
import type { ReactNode } from 'react';
import type { DocItem } from '../model/types';
import { CardTitle } from '../ui/topics';

/** Checklist for a fixed set of document types; missing rows are treated as not on file. */
export function DocumentsChecklist({ types, docs, onChange, title, tagFor, head, foot }: {
  types: readonly string[]; docs: DocItem[]; onChange: (docs: DocItem[]) => void; title: string;
  /** "Needed" and the like, next to a document. */
  tagFor?: (doc: string) => string; head?: ReactNode; foot?: ReactNode;
}) {
  const get = (t: string): DocItem => docs.find((d) => d.doc_type === t) ?? { doc_type: t, file_present: false, expires_on: null, verified_at: null };
  const set = (t: string, patch: Partial<DocItem>) => {
    const next = { ...get(t), ...patch };
    onChange([...docs.filter((d) => d.doc_type !== t), next]);
  };
  return (
    <section className="card" aria-label={title}>
      <CardTitle title={title} />
      {head}
      <table>
        <thead><tr><th>Document</th><th>Expires</th><th>Verified</th></tr></thead>
        <tbody>
          {types.map((t) => {
            const d = get(t);
            return (
              <tr key={t}>
                <td><label><input type="checkbox" checked={d.file_present} onChange={(e) => set(t, { file_present: e.target.checked })} aria-label={`${t} on file`} /> {t}</label>{tagFor?.(t) && <span className={tagFor(t).startsWith('Needed') && !d.file_present ? 'badge warn' : 'badge'}>{tagFor(t)}</span>}</td>
                <td><DateInput aria-label={`${t} expires`} value={d.expires_on ?? ''} onChange={(v) => set(t, { expires_on: v || null })} /></td>
                <td><DateInput aria-label={`${t} verified`} value={d.verified_at ?? ''} onChange={(v) => set(t, { verified_at: v || null })} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {foot}
    </section>
  );
}
