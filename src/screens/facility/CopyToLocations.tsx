import { locationName } from '../../core/model/names';
import { useState } from 'react';
import type { Location } from '../../core/model/types';
import { Modal } from '../../ui/Modal';
import { copyGroupFields, groupFieldLabel, groupFieldText, type CopyTarget } from './copy-group';

/** After a group-level edit: offers to copy it to the other locations with the same Tax ID, with a before/after preview. */
export function CopyToLocations({ saved, targets, onClose }: { saved: Location; targets: CopyTarget[]; onClose: () => void }) {
  const [off, setOff] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const picked = targets.filter((t) => !off.has(t.location.location_id));
  const copy = async () => {
    setBusy(true);
    try {
      await copyGroupFields(saved, picked);
      onClose();
    } catch {
      setError('Could not copy. The other locations were not changed.');
      setBusy(false);
    }
  };
  return (
    <Modal label="Copy to other locations" onClose={onClose} className="wide">
      <h2>Copy to your other {targets.length === 1 ? 'location' : `${targets.length} locations`}?</h2>
      <p className="hint">{locationName(saved)} is saved. {targets.length === 1 ? 'The location below has' : 'The locations below have'} the same Tax ID and different details.</p>
      <table>
        <thead><tr><th>Location</th><th>Field</th><th>Now</th><th>After copying</th></tr></thead>
        <tbody>
          {targets.flatMap((t) => t.fields.map((f, i) => (
            <tr key={`${t.location.location_id}:${f}`}>
              {i === 0 && (
                <td rowSpan={t.fields.length}>
                  <label className="inline"><input type="checkbox" checked={!off.has(t.location.location_id)} onChange={() => setOff((c) => {
                    const n = new Set(c);
                    if (n.has(t.location.location_id)) n.delete(t.location.location_id); else n.add(t.location.location_id);
                    return n;
                  })} />{locationName(t.location)}</label>
                </td>
              )}
              <td>{groupFieldLabel(f)}</td>
              <td>{groupFieldText(f, t.location) || <i>blank</i>}</td>
              <td>{groupFieldText(f, saved) || <i>blank</i>}</td>
            </tr>
          )))}
        </tbody>
      </table>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="row-actions">
        <button type="button" onClick={onClose}>Do not copy</button>
        <button type="button" className="primary" disabled={busy || !picked.length} onClick={() => void copy()}>
          Copy to {picked.length} location{picked.length === 1 ? '' : 's'}
        </button>
      </div>
    </Modal>
  );
}
