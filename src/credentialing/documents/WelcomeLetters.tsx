import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { db } from '../../core/db/db';
import { fmtDateTime } from '../../core/model/dates';
import { locationName } from '../../core/model/names';
import type { StoredFile } from '../../core/model/types';
import { FilePreview } from './FilePreview';
import { lettersOf } from './store';

/** Every welcome letter of a provider in one place, also those whose enrollment was removed. */
export function WelcomeLetters({ providerId }: { providerId: string }) {
  const [open, setOpen] = useState<StoredFile | null>(null);
  const rows = useLiveQuery(async () => {
    const letters = await lettersOf(providerId);
    if (!letters.length) return [];
    const [payers, locations] = await Promise.all([db.payers.toArray(), db.locations.toArray()]);
    return letters.map((f) => {
      const l = locations.find((x) => x.location_id === f.enrollment!.location_id);
      return { f, payer: payers.find((x) => x.payer_id === f.enrollment!.payer_id)?.name ?? 'Deleted payer', where: l ? locationName(l) : 'Deleted facility' };
    });
  }, [providerId]) ?? [];
  if (!rows.length) return null;
  return (
    <>
      <table aria-label="Welcome letters">
        <thead><tr><th>Welcome letter from</th><th>Facility</th><th>Added</th><th>File</th></tr></thead>
        <tbody>{rows.map(({ f, payer, where }) => (
          <tr key={f.file_id}><td>{payer}</td><td>{where}</td><td>{fmtDateTime(f.added_at)}</td>
            <td><span className="doc-files"><button type="button" className="link" title={f.file_name} aria-label={`Open ${payer} welcome letter ${f.file_name}`} onClick={() => setOpen(f)}>{f.file_name}</button></span></td></tr>
        ))}</tbody>
      </table>
      {open && createPortal(<FilePreview file={open} onClose={() => setOpen(null)} />, document.querySelector('.workspace') ?? document.body)}
    </>
  );
}
