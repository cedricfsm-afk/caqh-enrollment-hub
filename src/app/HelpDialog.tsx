import { Modal } from '../ui/Modal';
import { ProblemReport } from './ProblemReport';

export function HelpDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal label="Help" className="reading" onClose={onClose}>
      <h2>Help</h2>
      <h3>Common questions</h3>
      <dl className="faq">
        <dt>My records are gone</dt>
        <dd>Check that you are in the same browser, the same browser profile and the same web address as before. Each one keeps its own records. If they are still missing, use Data, then Restore Backup.</dd>
        <dt>I have a new computer</dt>
        <dd>On the old one, use Data, then Export Encrypted Backup. On the new one, set up ProviderKeep, then use Data, then Restore Backup.</dd>
        <dt>I forgot my passcode</dt>
        <dd>On the lock screen, choose Forgot passcode? and enter your recovery code. Without both, no one can open your records.</dd>
      </dl>
      <h3>Report a problem</h3>
      <p>Send this report to the person who gave you ProviderKeep, with a line about what you were doing. It holds counts and technical details only, and nothing is sent until you send it.</p>
      <ProblemReport />
      <p className="warning">Never send a backup, a passcode, a recovery code or a real provider’s PDF.</p>
      <div className="row-actions"><button type="button" onClick={onClose}>Close</button></div>
    </Modal>
  );
}
