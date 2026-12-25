import { isoDate, fmtDate } from '../core/model/dates';
import { CopyButton } from '../ui/CopyButton';
import { downloadText } from '../ui/download';

const sheet = (code: string, name: string, product: string) => [
  `${product} recovery code`, '', code, '',
  ...(name ? [`Username: ${name}`] : []), `Made: ${fmtDate(isoDate(new Date()))}`, '',
  'If you forget your passcode, choose "Forgot passcode?" on the lock screen and type this code.',
  'It also opens backups made after this date. Keep it private, and not next to your backups.', '',
].join('\n');

/** Shows a new code with every way to keep it, and the tick that says it was kept. The caller stores it after that. */
export function RecoveryCode({ code, name, saved, onSaved, product = 'ProviderKeep' }: { code: string; name: string; product?: string; saved: boolean; onSaved: (v: boolean) => void }) {
  return (
    <div className="recovery-code">
      <div className="recovery-value"><CopyButton label="recovery code" value={code} /></div>
      <div className="recovery-actions">
        <button type="button" onClick={() => downloadText(sheet(code, name, product), `${product.toLowerCase().replace(/ /g, '-')}-recovery-code.txt`, 'text/plain')}>Save as a file</button>
        <button type="button" onClick={() => window.print()}>Print</button>
      </div>
      <p className="hint">Keep it somewhere other than this computer. Anyone who has it can open your data here and your backups.</p>
      <label className="inline"><input type="checkbox" checked={saved} onChange={(e) => onSaved(e.target.checked)} /> I saved my recovery code</label>
      <pre className="print-sheet" aria-hidden="true">{sheet(code, name, product)}</pre>
    </div>
  );
}
