import { db } from '../../core/db/db';
import { upsert } from '../../core/db/repo';
import { encryptSsn } from '../../core/crypto/ssn-crypto';
import { newId } from '../../core/model/id';
import { blankProvider } from '../../core/model/factories';
import { keepTyped } from '../../core/model/caqh-profile';
import { withCaqhCds } from '../../core/model/credentials';
import { maskSsn } from '../../core/model/ssn';
import type { Provider } from '../../core/model/types';
import { extractLines, type PdfjsLike } from '../../files/extract';
import { NOT_CAQH, parseCaqh, type ParseResult } from './parser/parse-caqh';

type Parsed = Extract<ParseResult, { ok: true }>;

export interface FieldDiff { field: string; current: unknown; incoming: unknown; userEdited: boolean }

export interface ImportPlanItem {
  /** Unique per item; two files can share a name. */
  id: string;
  fileName: string;
  kind: 'new' | 'update' | 'error';
  providerId?: string;
  diff?: FieldDiff[];
  error?: string;
  parsed?: Parsed;
}

const matches = (a: Partial<Provider>, b: Partial<Provider>) =>
  (!!a.individual_npi && a.individual_npi === b.individual_npi) || (!!a.caqh_id && a.caqh_id === b.caqh_id);

function diffAgainst(current: Partial<Provider>, parsed: Parsed): FieldDiff[] {
  const out: FieldDiff[] = [];
  const conf = current.field_confidence ?? {};
  for (const [field, incoming] of Object.entries(parsed.provider)) {
    if (field === 'ssn_last4' || incoming === '' || incoming === undefined) continue;
    const cur = (current as Record<string, unknown>)[field] ?? '';
    if (cur !== incoming) out.push({ field, current: cur, incoming, userEdited: conf[field] === 'confirmed' });
  }
  if (parsed.ssnPlain && parsed.provider.ssn_last4 !== current.ssn_last4) {
    out.push({
      field: 'ssn', current: maskSsn(current.ssn_last4 ?? ''), incoming: maskSsn(parsed.provider.ssn_last4 ?? ''),
      userEdited: conf.ssn === 'confirmed',
    });
  }
  return out;
}

export const NOT_PDF = 'Not a PDF. Save or export the CAQH summary as a PDF and try again.';
const isPdf = (f: File) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');

export async function planImport(files: File[], lib?: PdfjsLike): Promise<ImportPlanItem[]> {
  const items: ImportPlanItem[] = [];
  const pending: Array<{ id: string; provider: Partial<Provider> }> = [];
  for (const f of files) {
    if (!isPdf(f)) {
      items.push({ id: newId(), fileName: f.name, kind: 'error', error: NOT_PDF });
      continue;
    }
    let parsed: ParseResult;
    try {
      parsed = parseCaqh(await extractLines(await f.arrayBuffer(), lib));
    } catch {
      parsed = { ok: false, error: NOT_CAQH };
    }
    if (!parsed.ok) {
      items.push({ id: newId(), fileName: f.name, kind: 'error', error: parsed.error });
      continue;
    }
    const inBatch = pending.find((p) => matches(p.provider, parsed.provider));
    const existing = inBatch
      ? undefined
      : await findSaved(parsed.provider);
    if (inBatch || existing) {
      const id = inBatch?.id ?? existing!.provider_id;
      const current = inBatch ? { ...inBatch.provider, field_confidence: {} } : existing!;
      items.push({ id: newId(), fileName: f.name, kind: 'update', providerId: id, diff: diffAgainst(current, parsed), parsed });
    } else {
      const id = newId();
      pending.push({ id, provider: parsed.provider });
      items.push({ id: newId(), fileName: f.name, kind: 'new', providerId: id, parsed });
    }
  }
  return items;
}

/** The saved provider with this NPI, or else with this CAQH ID. */
async function findSaved({ individual_npi, caqh_id }: Partial<Provider>): Promise<Provider | undefined> {
  const saved = await db.providers.toArray();
  return (individual_npi && saved.find((p) => p.individual_npi === individual_npi)) || (caqh_id && saved.find((p) => p.caqh_id === caqh_id)) || undefined;
}

/**
 * Applies a plan in order. For updates, `accepted[item.id]` lists the fields to take;
 * without an entry, every changed field the user has not confirmed/edited is taken.
 */
export async function applyImport(items: ImportPlanItem[], accepted: Record<string, string[]>): Promise<void> {
  for (const item of items) {
    if (item.kind === 'error' || !item.parsed || !item.providerId) continue;
    const { parsed } = item;
    const ssn_encrypted = parsed.ssnPlain ? await encryptSsn(parsed.ssnPlain) : null;
    if (item.kind === 'new') {
      await upsert('providers', {
        ...blankProvider(item.providerId), ...parsed.provider, ssn_encrypted,
        ssn_last4: parsed.provider.ssn_last4 ?? '', field_confidence: parsed.confidence,
        caqh_practice_locations: parsed.practiceLocations,
        licenses: parsed.licenses, malpractice_policies: parsed.malpracticePolicies,
        ...(parsed.profile ? { caqh_profile: parsed.profile } : {}),
        work_history: parsed.workHistory.map((w) => ({ ...w, id: newId() })),
      }, 'import');
      continue;
    }
    const current = await db.providers.get(item.providerId);
    if (!current) continue;
    const take = new Set(accepted[item.id] ?? (item.diff ?? []).filter((d) => !d.userEdited).map((d) => d.field));
    const next: Provider = { ...current, field_confidence: { ...current.field_confidence } };
    for (const d of item.diff ?? []) {
      if (!take.has(d.field)) continue;
      if (d.field === 'ssn') {
        next.ssn_encrypted = ssn_encrypted;
        next.ssn_last4 = parsed.provider.ssn_last4 ?? '';
      } else {
        (next as unknown as Record<string, unknown>)[d.field] = d.incoming;
      }
      next.field_confidence[d.field] = parsed.confidence[d.field] ?? 'parsed';
    }
    next.caqh_practice_locations = parsed.practiceLocations;
    // Keep what CAQH does not know: licenses added by hand and the compact mark.
    const old = current.licenses ?? [];
    const lic = (l: { state: string; number: string }) => `${l.state}|${l.number.trim().toUpperCase()}`;
    const got = new Set(parsed.licenses.map(lic));
    next.licenses = [
      ...parsed.licenses.map((l) => { const was = old.find((o) => lic(o) === lic(l)); return was?.compact ? { ...l, compact: was.compact } : l; }),
      ...old.filter((o) => o.manual && !got.has(lic(o))),
    ];
    next.cds_registrations = withCaqhCds(current.cds_registrations, parsed.profile?.cds ?? null, newId());
    if (!next.cds_registrations) delete next.cds_registrations;
    next.malpractice_policies = parsed.malpracticePolicies;
    if (parsed.profile) next.caqh_profile = keepTyped(parsed.profile, current.caqh_profile);
    // Add CAQH jobs not already listed; never drop or change what the user has (only blank address details are filled in).
    const jobKey = (w: { organization: string; start_date: string }) => `${w.organization.trim().toLowerCase()}|${w.start_date}`;
    const incoming = new Map(parsed.workHistory.map((w) => [jobKey(w), w]));
    const have = new Set(current.work_history.map(jobKey));
    const extra = ['address_1', 'address_2', 'city', 'state', 'zip', 'phone', 'fax', 'reason_left'] as const;
    const filled = current.work_history.map((w) => {
      const src = incoming.get(jobKey(w));
      if (!src) return w;
      const out = { ...w };
      for (const f of extra) if (!out[f]?.trim() && src[f]) out[f] = src[f];
      return out;
    });
    next.work_history = [...filled, ...parsed.workHistory.filter((w) => !have.has(jobKey(w))).map((w) => ({ ...w, id: newId() }))];
    await upsert('providers', next, 'import', 'PDF_IMPORT_OVERWRITE');
  }
}
