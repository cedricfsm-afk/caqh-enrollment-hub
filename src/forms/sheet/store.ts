import { db } from '../../core/db/db';
import { newId } from '../../core/model/id';
import type { SheetTemplate } from '../../core/model/types';

export const listSheetTemplates = (): Promise<SheetTemplate[]> => db.sheet_templates.toArray().then((all) => all.sort((a, b) => a.name.localeCompare(b.name)));

export type SheetTemplateInput = Omit<SheetTemplate, 'template_id' | 'created_at' | 'updated_at'> & { template_id?: string };

export async function saveSheetTemplate(t: SheetTemplateInput): Promise<string> {
  const now = new Date().toISOString();
  const prev = t.template_id ? await db.sheet_templates.get(t.template_id) : undefined;
  const row: SheetTemplate = {
    ...t, template_id: t.template_id ?? newId(), name: t.name.trim() || 'Untitled roster',
    created_at: prev?.created_at ?? now, updated_at: now,
  };
  await db.sheet_templates.put(row);
  return row.template_id;
}

export const deleteSheetTemplate = (id: string): Promise<void> => db.sheet_templates.delete(id);
