import { fmtDate } from '../../core/model/dates';
import type { Provider } from '../../core/model/types';
import { CardTitle } from '../../ui/topics';

const d = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? fmtDate(s) : s);
const usd = (s: string) => (/^\d+$/.test(s) ? `$${Number(s).toLocaleString('en-US')}` : s);

/** Read-only list from the last CAQH import: the latest malpractice policy and the one before it. */
export function CaqhCredentialsCard({ provider }: { provider: Provider }) {
  const policies = provider.malpractice_policies ?? [];
  if (!policies.length) return null;
  return (
    <section className="card" aria-label="CAQH malpractice">
      <CardTitle title="Malpractice policies in CAQH" />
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
    </section>
  );
}
