import { useState } from 'react';
import type { ImportPlanItem } from '../import/import-batch';
import { providerFieldLabel } from './fields';

const show = (v: unknown) => (Array.isArray(v) ? v.join(', ') : String(v ?? '')) || '(blank)';

export function ImportReviewModal({ plan, onCancel, onApply }: {
  plan: ImportPlanItem[]; onCancel: () => void; onApply: (accepted: Record<string, string[]>) => Promise<void>;
}) {
  const [checked, setChecked] = useState<Record<string, Set<string>>>(() => Object.fromEntries(
    plan.filter((p) => p.kind === 'update').map((p) => [p.fileName, new Set((p.diff ?? []).filter((d) => !d.userEdited).map((d) => d.field))]),
  ));
  const [busy, setBusy] = useState(false);
  const toggle = (file: string, field: string) => setChecked((c) => {
    const s = new Set(c[file]);
    if (s.has(field)) s.delete(field); else s.add(field);
    return { ...c, [file]: s };
  });

  async function apply() {
    setBusy(true);
    const accepted: Record<string, string[]> = {};
    for (const p of plan) if (p.kind === 'update') {
      accepted[p.fileName] = (p.diff ?? []).map((d) => d.field).filter((f) => checked[p.fileName]?.has(f));
    }
    await onApply(accepted);
  }

  return (
    <div className="modal wide" role="dialog" aria-label="Review CAQH import">
      <h2>Review CAQH import</h2>
      {plan.map((p) => (
        <section key={p.fileName} className="import-item">
          {p.kind === 'error' && <p className="error">{p.fileName}: {p.error}</p>}
          {p.kind === 'new' && (
            <p><b>{p.fileName}</b>: new provider {p.parsed?.provider.legal_last_name}, {p.parsed?.provider.legal_first_name}
              {Object.values(p.parsed?.confidence ?? {}).some((c) => c !== 'parsed') && ' (some fields need review)'}</p>
          )}
          {p.kind === 'update' && (
            <>
              <p><b>{p.fileName}</b>: updates an existing provider{p.diff?.length ? '' : ' (no changes)'}</p>
              {!!p.diff?.length && (
                <table>
                  <thead><tr><th>Use</th><th>Field</th><th>Current</th><th>From PDF</th></tr></thead>
                  <tbody>
                    {p.diff.map((d) => (
                      <tr key={d.field}>
                        <td><input type="checkbox" aria-label={`${providerFieldLabel(d.field)}`} checked={!!checked[p.fileName]?.has(d.field)} onChange={() => toggle(p.fileName, d.field)} /></td>
                        <td>{providerFieldLabel(d.field)}{d.userEdited && <span className="badge"> you edited this</span>}</td>
                        <td>{show(d.current)}</td>
                        <td>{show(d.incoming)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </section>
      ))}
      <div className="row-actions">
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="button" disabled={busy || plan.every((p) => p.kind === 'error')} onClick={() => void apply()}>Apply</button>
      </div>
    </div>
  );
}
