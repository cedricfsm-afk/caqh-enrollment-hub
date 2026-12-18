import type { DocItem } from '../model/types';

/** Checklist for a fixed set of document types; missing rows are treated as not on file. */
export function DocumentsChecklist({ types, docs, onChange, title }: {
  types: readonly string[]; docs: DocItem[]; onChange: (docs: DocItem[]) => void; title: string;
}) {
  const get = (t: string): DocItem => docs.find((d) => d.doc_type === t) ?? { doc_type: t, file_present: false, expires_on: null, verified_at: null };
  const set = (t: string, patch: Partial<DocItem>) => {
    const next = { ...get(t), ...patch };
    onChange([...docs.filter((d) => d.doc_type !== t), next]);
  };
  return (
    <section className="card" aria-label={title}>
      <h3>{title}</h3>
      <table>
        <thead><tr><th>Document</th><th>Expires</th><th>Verified</th></tr></thead>
        <tbody>
          {types.map((t) => {
            const d = get(t);
            return (
              <tr key={t}>
                <td><label><input type="checkbox" checked={d.file_present} onChange={(e) => set(t, { file_present: e.target.checked })} aria-label={`${t} on file`} /> {t}</label></td>
                <td><input type="date" aria-label={`${t} expires`} value={d.expires_on ?? ''} onChange={(e) => set(t, { expires_on: e.target.value || null })} /></td>
                <td><input type="date" aria-label={`${t} verified`} value={d.verified_at ?? ''} onChange={(e) => set(t, { verified_at: e.target.value || null })} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
