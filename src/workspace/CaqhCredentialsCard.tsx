import { fmtDate } from '../model/dates';
import type { Provider } from '../model/types';

const d = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? fmtDate(s) : s);
const usd = (s: string) => (/^\d+$/.test(s) ? `$${Number(s).toLocaleString('en-US')}` : s);

/** Read-only lists from the last CAQH import: all active licenses and the latest + prior malpractice policy. */
export function CaqhCredentialsCard({ provider }: { provider: Provider }) {
  const licenses = provider.licenses ?? [];
  const policies = provider.malpractice_policies ?? [];
  if (!licenses.length && !policies.length) return null;
  return (
    <section className="card" aria-label="CAQH licenses and malpractice">
      <h3>Licenses and malpractice in CAQH</h3>
      {licenses.length > 0 && (
        <table aria-label="Active licenses">
          <thead><tr><th>Type</th><th>State</th><th>Number</th><th>Status</th><th>Issued</th><th>Expires</th></tr></thead>
          <tbody>
            {licenses.map((l, i) => (
              <tr key={`${l.state}|${l.number}|${i}`}>
                <td>{l.type}{i === 0 ? ' (main)' : ''}</td><td>{l.state}</td><td>{l.number}</td><td>{l.status}</td>
                <td>{d(l.issue_date)}</td><td>{d(l.exp_date)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {policies.length > 0 && (
        <table aria-label="Malpractice policies">
          <thead><tr><th>Which</th><th>Carrier</th><th>Policy</th><th>Per claim</th><th>Aggregate</th><th>Effective</th><th>Expires</th></tr></thead>
          <tbody>
            {policies.map((m, i) => (
              <tr key={`${m.policy_no}|${i}`}>
                <td>{i === 0 ? 'Latest' : 'Prior'}</td><td>{m.carrier}</td><td>{m.policy_no}</td><td>{usd(m.per_claim)}</td>
                <td>{usd(m.aggregate)}</td><td>{d(m.effective_date)}</td><td>{d(m.exp_date)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
