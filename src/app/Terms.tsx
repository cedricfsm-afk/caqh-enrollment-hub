import { TERMS_DATE, acceptTerms, useTermsAccepted } from '../core/db/terms';
import { fmtDate } from '../core/model/dates';
import { Modal } from '../ui/Modal';

/** The terms and the privacy page. A new version needs a new TERMS_DATE in src/core/db/terms.ts. */
export function TermsDialog({ onClose, ask = false }: { onClose: () => void; /** Offers I agree to people who have not agreed yet. */ ask?: boolean }) {
  const accepted = useTermsAccepted();
  return (
    <Modal label="Terms and privacy" className="reading" onClose={onClose}>
      <h2>Terms and privacy</h2>
      <p className="hint">Version of {fmtDate(TERMS_DATE)}. “We” means the owner of ProviderKeep.</p>

      <h3>Privacy</h3>
      <ul>
        <li><b>Your records stay on your computer.</b> They are encrypted in this browser and open only with your passcode or recovery code. We can’t see them, and we can’t recover them for you.</li>
        <li><b>The app sends your records to no one.</b> It has no tracking and no ads.</li>
        <li><b>Files leave only when you move them.</b> That covers backups, forms, letters, rosters, status files and problem reports. If you pick a cloud folder for backups, that cloud service stores the encrypted file.</li>
        <li><b>The web host sees ordinary visits.</b> When the app loads or updates, the company that hosts it receives your internet address and browser type, as any website does.</li>
        <li><b>Links open other websites.</b> Those sites have their own privacy rules.</li>
        <li><b>Deleting:</b> Settings has Clear All Data. Backups and files you saved elsewhere are yours to delete.</li>
      </ul>

      <h3>Your part</h3>
      <ul>
        <li>Enter only information you are allowed to have and use. If you work for a client or employer, you need their permission to keep their providers’ details and logins here, including from the country you work in.</li>
        <li>Enter provider and facility details only. Do not enter patient information.</li>
        <li>Keep your passcode and recovery code safe. Without both, your records can’t be opened by anyone.</li>
        <li>Keep backups. The browser can lose data, and a lost computer takes its records with it.</li>
        <li>Check every form, roster, date and deadline before you rely on it or send it.</li>
      </ul>

      <h3>What the app does not promise</h3>
      <ul>
        <li>Ready, warnings, checklists, required fields and due dates are a guide. The payer, the state and the law decide. A “Ready” enrollment can still be rejected or delayed.</li>
        <li>ProviderKeep is not legal advice, and is not connected with or endorsed by CAQH, DataSpring, any payer or any government agency.</li>
        <li>The app is provided as it is. As far as the law allows, we give no warranty and are not responsible for losses from using it, such as lost records, late enrollments or unpaid claims.</li>
      </ul>

      <h3>Using ProviderKeep</h3>
      <ul>
        <li>You may use the app for your own work. You may not copy, resell or share its code, or build another product from it.</li>
        <li>We may change, update or stop offering the app. You can export your records in a backup while it runs.</li>
        <li>If ProviderKeep gets a new owner, these terms move to them.</li>
        <li>If these terms change in a way that matters, the app asks you again.</li>
        <li>Nothing here takes away rights the law gives you.</li>
      </ul>
      <p>Questions: ask the person who gave you ProviderKeep.</p>
      <div className="row-actions">
        {ask && accepted === false && <button type="button" className="primary" onClick={() => void acceptTerms().then(onClose)}>I agree</button>}
        <button type="button" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}

/** For people who set up before there were terms, or before this version of them. */
export function TermsNotice({ onRead }: { onRead: () => void }) {
  if (useTermsAccepted() !== false) return null;
  return (
    <div className="notice backup-banner" role="status" aria-label="Terms and privacy">
      <span><b>Please read the terms and privacy page.</b> It says what stays on your computer and what you agree to.</span>
      <button type="button" className="primary" onClick={onRead}>Read and agree</button>
    </div>
  );
}
