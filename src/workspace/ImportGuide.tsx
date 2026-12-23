import type { ReactNode } from 'react';

/** Where the user is in an import. */
export function ImportSteps({ steps, current }: { steps: readonly string[]; current: number }) {
  return (
    <ol className="imp-steps" aria-label="Import steps">
      {steps.map((s, i) => (
        <li key={s} className={i < current ? 'done' : ''} aria-current={i === current ? 'step' : undefined}><span aria-hidden="true">{i + 1}</span>{s}</li>
      ))}
    </ol>
  );
}

export interface GuideStep { title: string; text: ReactNode }

/** Instructions beside the file picker: what to do, in order, and what to know before starting. */
export function ImportGuide({ steps, notes }: { steps: GuideStep[]; notes: ReactNode[] }) {
  return (
    <section className="imp-guide" aria-label="How it works">
      <h3>How it works</h3>
      <ol>{steps.map((s, i) => <li key={s.title}><span className="setup-mark" aria-hidden="true">{i + 1}</span><span><b>{s.title}</b><span>{s.text}</span></span></li>)}</ol>
      <h3>Good to know</h3>
      <ul>{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
    </section>
  );
}

/** A made-up file, so the user sees the shape that works. */
export function ImportExample({ caption, headers, rows }: { caption: string; headers: string[]; rows: string[][] }) {
  return (
    <div className="imp-example">
      <table className="imp">
        <caption>{caption}</caption>
        <thead><tr>{headers.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.join('|')}>{r.map((c, i) => <td key={headers[i]}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
