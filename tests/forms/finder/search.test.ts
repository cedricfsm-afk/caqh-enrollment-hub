import { describe, expect, it } from 'vitest';
import { FORM_CATALOG } from '../../../src/forms/finder/catalog';
import { searchForms, type FormQuery } from '../../../src/forms/finder/search';
import { US_STATES } from '../../../src/core/model/states';
import type { PayerForm } from '../../../src/forms/finder/types';
import { SEED_PAYERS } from '../../../src/core/db/payers';

const q = (p: Partial<FormQuery>): FormQuery => ({ text: '', state: '', who: '', specialty: '', file: '', ...p });
const form = (p: Partial<PayerForm>): PayerForm => ({
  payer: 'Acme Health', states: [], title: 'Application', who: ['individual'], specialty: [], file: 'pdf', url: 'https://acme.example/a.pdf', ...p,
});

describe('searchForms', () => {
  it('matches a payer by its other names', () => {
    const f = [form({ payer: 'Wellpoint Texas', payer_id: 'amerigroup' }), form({})];
    expect(searchForms(f, q({ text: 'amerigroup' }))).toEqual([f[0]]);
  });
  it('needs every word, ignoring case and punctuation', () => {
    const f = [form({ payer: 'Baylor Scott & White', title: 'Roster' })];
    expect(searchForms(f, q({ text: 'scott and white roster' }))).toHaveLength(1);
    expect(searchForms(f, q({ text: 'scott facility' }))).toHaveLength(0);
  });
  it('keeps all-state forms for any state picked', () => {
    const f = [form({ title: 'All' }), form({ title: 'Ohio', states: ['OH'] }), form({ title: 'Texas', states: ['TX'] })];
    expect(searchForms(f, q({ state: 'TX' })).map((x) => x.title)).toEqual(['All', 'Texas']);
  });
  it('treats facilities as part of group', () => {
    const f = [form({ title: 'F', who: ['facility'] }), form({ title: 'G', who: ['group'] }), form({ title: 'I' })];
    expect(searchForms(f, q({ who: 'group' })).map((x) => x.title)).toEqual(['F', 'G']);
    expect(searchForms(f, q({ who: 'individual' })).map((x) => x.title)).toEqual(['I']);
  });
  it('puts forms made for the specialty first, then the general ones', () => {
    const f = [form({ title: 'A general' }), form({ title: 'Z dental', specialty: ['dental'] }), form({ title: 'Lab', specialty: ['lab'] })];
    expect(searchForms(f, q({ specialty: 'dental' })).map((x) => x.title)).toEqual(['Z dental', 'A general']);
  });
});

describe('FORM_CATALOG', () => {
  it('has clean, unique https links', () => {
    for (const f of FORM_CATALOG) expect(f.url, f.title).toMatch(/^https:\/\/[^\s"'`()<>\\]+$/);
    expect(new Set(FORM_CATALOG.map((f) => f.url)).size).toBe(FORM_CATALOG.length);
  });
  it('uses real states and pre-loaded payer ids', () => {
    const states = new Set(US_STATES.map(([c]) => c));
    const ids = new Set(SEED_PAYERS.map((p) => p.payer_id));
    for (const f of FORM_CATALOG) {
      expect(f.states.every((s) => states.has(s)), f.title).toBe(true);
      expect(!f.payer_id || ids.has(f.payer_id), f.title).toBe(true);
      expect(f.who.length, f.title).toBeGreaterThan(0);
    }
  });
  it('has something of its own for every state and every pre-loaded payer', () => {
    for (const [c, name] of US_STATES) expect(FORM_CATALOG.some((f) => f.states.includes(c) && f.states.length < 20), name).toBe(true);
    for (const p of SEED_PAYERS) expect(FORM_CATALOG.some((f) => f.payer_id === p.payer_id), p.name).toBe(true);
  });
});
