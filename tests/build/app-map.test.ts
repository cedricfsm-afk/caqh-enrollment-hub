import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TABS } from '../../src/app/TopBar';
import { db } from '../../src/core/db/db';
import { FORM_CHOICES } from '../../src/screens/forms/FormsHub';

const map = readFileSync('docs/APP-MAP.md', 'utf8');
const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = `${dir}/${f}`;
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const code = walk('src').filter((f) => /\.tsx?$/.test(f));

/**
 * Lower number = closer to the ground. A file may only use folders with a lower number, or its own.
 * This keeps the parts apart, so changing a screen can't break the data underneath it.
 */
const LEVEL: Record<string, number> = {
  core: 0, ui: 1, files: 1, credentialing: 2, imports: 3, forms: 3, sample: 3, team: 3, screens: 4, backup: 4, app: 5, hq: 6,
};

/** `import x from './y'`, `export … from './y'` and `import('./y')`. */
const usedBy = (file: string): string[] => [...readFileSync(file, 'utf8').matchAll(/(?:from|import\(|import)\s*'(\.[^']+)'/g)]
  .map((m) => normalize(join(dirname(file), m[1])).replace(/\\/g, '/'));
const partOf = (path: string) => (path.split('/').length > 2 ? path.split('/')[1] : '');

describe('the app map (docs/APP-MAP.md)', () => {
  it('lists every code folder', () => {
    const folders = [...new Set(code.map((f) => dirname(f)))].filter((d) => d !== 'src');
    expect(folders.filter((d) => !map.includes(`\`${d}/\``)), 'add these folders to docs/APP-MAP.md').toEqual([]);
  });

  it.each(['docs/APP-MAP.md', 'docs/HANDOVER.md', 'docs/credentialing-hub-spec-v4.1.md', 'README.md'])('%s names only files and folders that exist', (doc) => {
    const named = [...readFileSync(doc, 'utf8').matchAll(/`((?:src|tests|e2e|docs|public|scripts|hq|\.github)\/[^`\s*]*)`/g)].map((m) => m[1]);
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((p) => !existsSync(p)), `fix these paths in ${doc}`).toEqual([]);
  });

  it('lists every tab, every Forms & Exports choice and every database table', () => {
    const names = [...TABS.map((t) => `**${t.label}**`), ...FORM_CHOICES.map((c) => `**${c.label}**`), ...db.tables.map((t) => `\`${t.name}\``)];
    expect(names.filter((n) => !map.includes(n)), 'add these to docs/APP-MAP.md').toEqual([]);
  });
});

describe('code structure', () => {
  it('gives every top folder a level', () => {
    expect([...new Set(code.map(partOf))].filter((p) => p && !(p in LEVEL))).toEqual([]);
  });

  it('only uses folders on a lower level', () => {
    const wrong = code.flatMap((f) => usedBy(f).flatMap((to) => {
      const [a, b] = [partOf(f), partOf(to)];
      return a && b && a !== b && LEVEL[a] <= LEVEL[b] ? [`${f} uses ${to}`] : [];
    }));
    expect(wrong).toEqual([]);
  });
});
