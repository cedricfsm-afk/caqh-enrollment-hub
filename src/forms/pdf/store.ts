import { db } from '../../core/db/db';
import { newId } from '../../core/model/id';
import type { PdfTemplate } from '../../core/model/types';
import type { Mapping } from './pdf';

export const listTemplates = (): Promise<PdfTemplate[]> => db.pdf_templates.toArray().then((all) => all.sort((a, b) => a.name.localeCompare(b.name)));

export async function saveTemplate(t: { template_id?: string; name: string; file_name: string; pdf_bytes: Uint8Array; mapping: Mapping; auto_matched?: string[]; left_blank?: string[]; fill_for?: PdfTemplate['fill_for'] }): Promise<string> {
  const now = new Date().toISOString();
  const prev = t.template_id ? await db.pdf_templates.get(t.template_id) : undefined;
  const row: PdfTemplate = {
    template_id: t.template_id ?? newId(), name: t.name.trim() || 'Untitled form', file_name: t.file_name,
    pdf_bytes: t.pdf_bytes, mapping: t.mapping, auto_matched: t.auto_matched ?? [], left_blank: t.left_blank ?? [], fill_for: t.fill_for ?? prev?.fill_for ?? 'provider', created_at: prev?.created_at ?? now, updated_at: now,
  };
  await db.pdf_templates.put(row);
  return row.template_id;
}

export const deleteTemplate = (id: string): Promise<void> => db.pdf_templates.delete(id);
