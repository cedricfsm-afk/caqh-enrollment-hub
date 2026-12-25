import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { blankAssignment, blankLocation, blankProvider } from '../../../src/core/model/factories';
import { fillPdf, inspectPdf, outputFileName } from '../../../src/forms/pdf/pdf';
import { makeSampleForm, SAMPLE_FORM_FIELDS } from '../../../src/forms/pdf/sample-form';
import { resolveText, type FillContext } from '../../../src/forms/pdf/sources';

const ctx = (): FillContext => ({
  provider: { ...blankProvider('p'), legal_last_name: 'SAMPLE-Test', legal_first_name: 'Ana', degree: 'MD', dob: '1980-01-31',
    individual_npi: '1234567893', gender: 'Female', languages: ['English', 'Spanish'], ssn_last4: '1111' },
  location: { ...blankLocation('l'), group_npi: '1999999992', service_address_1: '1 Test Way', service_city: 'Austin', service_state: 'TX', service_zip: '78701' },
  assignment: { ...blankAssignment('p', 'l'), accepting_new_patients: 'Yes', office_hours: 'M-F 8-5' },
  ssnFull: '900111111',
  today: '2026-12-19',
});

describe('inspectPdf', () => {
  it('lists the sample form fields with types', async () => {
    const r = await inspectPdf(await makeSampleForm());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const n = SAMPLE_FORM_FIELDS.text.length + SAMPLE_FORM_FIELDS.checkbox.length + 1;
    expect(r.fields).toHaveLength(n);
    expect(r.fields.find((f) => f.name === 'Gender')).toEqual({ name: 'Gender', type: 'dropdown', options: ['Female', 'Male', 'Other'] });
    expect(r.fields.find((f) => f.name === 'Accepting New Patients')?.type).toBe('checkbox');
  });

  it('flags a flat PDF and a non-PDF', async () => {
    const flat = await PDFDocument.create();
    flat.addPage();
    expect(await inspectPdf(await flat.save())).toEqual({ ok: false, reason: 'flat' });
    expect(await inspectPdf(new TextEncoder().encode('hello'))).toEqual({ ok: false, reason: 'not_pdf' });
  });
});

describe('resolveText', () => {
  it('formats dates, lists, SSN and composed values', () => {
    const c = ctx();
    expect(resolveText('provider.dob', c)).toBe('01-31-1980');
    expect(resolveText('today_date', c)).toBe('12-19-2026');
    expect(resolveText('provider.languages', c)).toBe('English, Spanish');
    expect(resolveText('provider.ssn_full', c)).toBe('900111111');
    expect(resolveText('provider.ssn_last4', c)).toBe('***-**-1111');
    expect(resolveText('provider.full_name', c)).toBe('Ana SAMPLE-Test, MD');
    expect(resolveText('location.service_full_address', c)).toBe('1 Test Way, Austin, TX 78701');
    expect(resolveText('location.group_npi', { ...c, location: null })).toBe('');
  });
});

describe('fillPdf', () => {
  const mapping = {
    'Provider Last Name': 'provider.legal_last_name', 'Date of Birth': 'provider.dob', SSN: 'provider.ssn_full',
    'Group NPI': 'location.group_npi', Gender: 'provider.gender', 'Accepting New Patients': 'assignment.accepting_new_patients',
    'Signature Date': 'today_date', City: '',
  };

  it('fills text, dropdown and checkbox and keeps fields editable', async () => {
    const out = await PDFDocument.load(await fillPdf(await makeSampleForm(), mapping, ctx(), false));
    const form = out.getForm();
    expect(form.getTextField('Provider Last Name').getText()).toBe('SAMPLE-Test');
    expect(form.getTextField('Date of Birth').getText()).toBe('01-31-1980');
    expect(form.getTextField('SSN').getText()).toBe('900111111');
    expect(form.getTextField('Group NPI').getText()).toBe('1999999992');
    expect(form.getTextField('Signature Date').getText()).toBe('12-19-2026');
    expect(form.getTextField('City').getText()).toBeUndefined();
    expect(form.getDropdown('Gender').getSelected()).toEqual(['Female']);
    expect(form.getCheckBox('Accepting New Patients').isChecked()).toBe(true);
  });

  it('flatten removes all fields', async () => {
    const out = await PDFDocument.load(await fillPdf(await makeSampleForm(), mapping, ctx(), true));
    expect(out.getForm().getFields()).toHaveLength(0);
  });

  it('skips characters Helvetica cannot draw instead of throwing', async () => {
    const c = ctx();
    c.provider!.legal_last_name = 'Nguyễn–Lê 李';
    const out = await PDFDocument.load(await fillPdf(await makeSampleForm(), mapping, c, false));
    expect(out.getForm().getTextField('Provider Last Name').getText()).toBe('Nguyen-Lê');
  });
});

describe('outputFileName', () => {
  it('uses Last_First_Template_Date and strips unsafe characters', () => {
    expect(outputFileName('SAMPLE-Rivera', 'Alicia', 'Superior Add Provider', '2026-12-19'))
      .toBe('SAMPLE-Rivera_Alicia_Superior-Add-Provider_12-19-2026.pdf');
    expect(outputFileName("O'Brien", '', 'x/y', '2026-12-19')).toBe('O-Brien_Unknown_x-y_12-19-2026.pdf');
  });
});
