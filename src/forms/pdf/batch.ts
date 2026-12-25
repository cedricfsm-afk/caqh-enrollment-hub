import { locationName } from '../../core/model/names';
import JSZip from 'jszip';
import { decryptSsn } from '../../core/crypto/ssn-crypto';
import { db } from '../../core/db/db';
import { todayIso } from '../../core/model/dates';
import type { Location, PdfTemplate } from '../../core/model/types';
import { facilityFileName, fillPdf, outputFileName } from './pdf';
import { SSN_FULL } from './sources';
import { matchCaqhLocation } from './caqh-sources';

export interface GenerateOptions {
  providerIds: string[];
  locationId: string; // '' = no location (location/assignment fields left blank)
  flatten: boolean;
  today?: string;
}

export interface GeneratedFile { name: string; bytes: Uint8Array }

export const usesFullSsn = (t: Pick<PdfTemplate, 'mapping'>): boolean => Object.values(t.mapping).includes(SSN_FULL);

/** Names that collide get " (2)", " (3)"… */
function uniqueNames(): (name: string) => string {
  const seen = new Map<string, number>();
  return (name) => {
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return n > 1 ? name.replace(/\.pdf$/, ` (${n}).pdf`) : name;
  };
}

/** One filled PDF per facility or group, with no provider in it. */
export async function generateFacilityFiles(t: PdfTemplate, o: { locationIds: string[]; flatten: boolean; today?: string }): Promise<GeneratedFile[]> {
  const today = o.today ?? todayIso();
  const locations = (await db.locations.bulkGet(o.locationIds)).filter((l): l is Location => !!l);
  const unique = uniqueNames();
  const out: GeneratedFile[] = [];
  for (const location of locations) {
    const bytes = await fillPdf(t.pdf_bytes, t.mapping, { provider: null, location, assignment: null, ssnFull: '', today }, o.flatten);
    out.push({ name: unique(facilityFileName(locationName(location), t.name, today)), bytes });
  }
  return out;
}

/** One filled PDF per provider. */
export async function generateFiles(t: PdfTemplate, o: GenerateOptions): Promise<GeneratedFile[]> {
  const today = o.today ?? todayIso();
  const location = o.locationId ? (await db.locations.get(o.locationId)) ?? null : null;
  const needSsn = usesFullSsn(t);
  const unique = uniqueNames();
  const out: GeneratedFile[] = [];
  for (const id of o.providerIds) {
    const provider = await db.providers.get(id);
    if (!provider) continue;
    const assignment = location ? (await db.assignments.get([id, location.location_id])) ?? null : null;
    const ssnFull = needSsn && provider.ssn_encrypted ? await decryptSsn(provider.ssn_encrypted) : '';
    const bytes = await fillPdf(t.pdf_bytes, t.mapping, { provider, location, assignment, caqhLocation: matchCaqhLocation(provider, location), ssnFull, today }, o.flatten);
    out.push({ name: unique(outputFileName(provider.legal_last_name, provider.legal_first_name, t.name, today)), bytes });
  }
  return out;
}

/** One file → the PDF itself; several → a .zip of PDFs. */
export async function packageFiles(files: GeneratedFile[], templateName: string, today = todayIso()): Promise<{ name: string; blob: Blob }> {
  if (files.length === 1) return { name: files[0].name, blob: new Blob([files[0].bytes as BlobPart], { type: 'application/pdf' }) };
  const zip = new JSZip();
  for (const f of files) zip.file(f.name, f.bytes);
  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
  return { name: `${outputFileName('Batch', String(files.length), templateName, today).replace(/\.pdf$/, '.zip')}`, blob };
}
