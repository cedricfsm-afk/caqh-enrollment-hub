import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { beforeEach, describe, expect, it } from 'vitest';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { generateFiles, packageFiles } from '../../../src/forms/pdf/batch';
import { makeSampleForm } from '../../../src/forms/pdf/sample-form';
import { deleteTemplate, listTemplates, saveTemplate } from '../../../src/forms/pdf/store';
import { loadSampleData } from '../../../src/sample/sample-data';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('long enough');
  await seedPayers();
  await loadSampleData();
});

const ids = ['sample-prov-1', 'sample-prov-2', 'sample-prov-3'];
const mapping = { 'Provider Last Name': 'provider.legal_last_name', SSN: 'provider.ssn_full', 'Group NPI': 'location.group_npi', 'Office Hours': 'assignment.office_hours' };

describe('templates + batch generate', () => {
  it('saves and reloads template bytes and mapping', async () => {
    const bytes = await makeSampleForm();
    const id = await saveTemplate({ name: 'Test Form', file_name: 't.pdf', pdf_bytes: bytes, mapping });
    const [t] = await listTemplates();
    expect(t.template_id).toBe(id);
    expect(t.mapping).toEqual(mapping);
    expect(new Uint8Array(t.pdf_bytes)).toEqual(bytes);
    await saveTemplate({ template_id: id, name: 'Renamed', file_name: 't.pdf', pdf_bytes: bytes, mapping: {} });
    expect((await listTemplates()).map((x) => x.name)).toEqual(['Renamed']);
    await deleteTemplate(id);
    expect(await listTemplates()).toEqual([]);
  });

  it('fills one PDF per provider with full SSN and location data, zipped', async () => {
    const id = await saveTemplate({ name: 'Test Form', file_name: 't.pdf', pdf_bytes: await makeSampleForm(), mapping });
    const t = (await db.pdf_templates.get(id))!;
    const files = await generateFiles(t, { providerIds: ids, locationId: 'sample-loc-1', flatten: false, today: '2026-12-19' });
    expect(files.map((f) => f.name)).toEqual([
      'SAMPLE-Rivera_Alicia_Test-Form_12-19-2026.pdf', 'SAMPLE-Okafor_Daniel_Test-Form_12-19-2026.pdf', 'SAMPLE-Nguyen_Grace_Test-Form_12-19-2026.pdf',
    ]);
    const form = (await PDFDocument.load(files[0].bytes)).getForm();
    expect(form.getTextField('SSN').getText()).toBe('900112222');
    expect(form.getTextField('Group NPI').getText()).toBe((await db.locations.get('sample-loc-1'))!.group_npi);

    const zip = await packageFiles(files, t.name, '2026-12-19');
    expect(zip.name).toBe('Batch_3_Test-Form_12-19-2026.zip');
    const names = Object.keys((await JSZip.loadAsync(await zip.blob.arrayBuffer())).files);
    expect(names.sort()).toEqual(files.map((f) => f.name).sort());

    const single = await packageFiles(files.slice(0, 1), t.name);
    expect(single.name).toBe(files[0].name);
    expect(single.blob.type).toBe('application/pdf');
  });

  it('does not open the SSN when no field maps the full SSN', async () => {
    const id = await saveTemplate({ name: 'No SSN', file_name: 't.pdf', pdf_bytes: await makeSampleForm(), mapping: { SSN: 'provider.ssn_last4' } });
    await db.providers.update('sample-prov-1', { ssn_encrypted: { iv: 'AAAA', ct: 'AAAA' } }); // opening it would fail
    const [f] = await generateFiles((await db.pdf_templates.get(id))!, { providerIds: ['sample-prov-1'], locationId: '', flatten: true });
    expect((await PDFDocument.load(f.bytes)).getForm().getFields()).toHaveLength(0);
  });

  it('suffixes colliding file names', async () => {
    const id = await saveTemplate({ name: 'Dup', file_name: 't.pdf', pdf_bytes: await makeSampleForm(), mapping: {} });
    const p = (await db.providers.get('sample-prov-1'))!;
    await db.providers.put({ ...p, provider_id: 'clone' });
    const files = await generateFiles((await db.pdf_templates.get(id))!, { providerIds: ['sample-prov-1', 'clone'], locationId: '', flatten: false, today: '2026-12-19' });
    expect(files.map((f) => f.name)).toEqual(['SAMPLE-Rivera_Alicia_Dup_12-19-2026.pdf', 'SAMPLE-Rivera_Alicia_Dup_12-19-2026 (2).pdf']);
  });
});
