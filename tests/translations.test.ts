import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseAst } from 'rolldown/parseAst';
import { TRANSLATIONS } from '../src/lib/translations.ts';
import { installTranslations, interpolate, setActiveLanguage, t } from '../src/lib/i18n.ts';

/**
 * Every English text the screens pass to t() (or mark with i18nKey()) must have a French
 * and a Portuguese line, with the same {placeholders}. A missing line would show English
 * to a French or Portuguese shopper; a line no screen uses any more is dead weight.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) && entry.name !== 'translations.ts' ? [full] : [];
  });
}

type Node = { type: string; [key: string]: unknown };

function textsInSource(): Map<string, string> {
  const found = new Map<string, string>();
  for (const file of sourceFiles(path.join(root, 'src'))) {
    const source = fs.readFileSync(file, 'utf8');
    if (!/\b(t|i18nKey)\(/.test(source)) continue;
    const ast = parseAst(source, { lang: file.endsWith('.tsx') ? 'tsx' : 'ts' }) as unknown as Node;
    const visit = (node: unknown) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) return node.forEach(visit);
      const n = node as Node;
      if (n.type === 'CallExpression') {
        const callee = n.callee as Node;
        const first = (n.arguments as Node[])[0];
        if (callee.type === 'Identifier' && (callee.name === 't' || callee.name === 'i18nKey') && first?.type === 'Literal' && typeof first.value === 'string') {
          found.set(first.value, path.relative(root, file));
        }
      }
      for (const [key, value] of Object.entries(n)) {
        if (key !== 'type' && value && typeof value === 'object') visit(value);
      }
    };
    visit(ast);
  }
  return found;
}

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('every shop text has a French and a Portuguese translation', () => {
  const dictionary = new Map(TRANSLATIONS.map(([en, fr, pt]) => [en, { fr, pt }]));
  const missing = [...textsInSource()].filter(([text]) => !dictionary.has(text)).map(([text, file]) => `${file}: ${text}`);
  assert.deepEqual(missing, [], `${missing.length} texts have no translation`);
});

test('no translation is left over from text the screens no longer use', () => {
  const used = textsInSource();
  const stale = TRANSLATIONS.map(([en]) => en).filter((en) => !used.has(en));
  assert.deepEqual(stale, []);
});

test('translations keep every placeholder and are written once', () => {
  const seen = new Set<string>();
  const problems: string[] = [];
  for (const [en, fr, pt] of TRANSLATIONS) {
    if (seen.has(en)) problems.push(`twice: ${en}`);
    seen.add(en);
    if (!fr.trim() || !pt.trim()) problems.push(`empty: ${en}`);
    if (placeholders(fr) !== placeholders(en)) problems.push(`fr placeholders: ${en}`);
    if (placeholders(pt) !== placeholders(en)) problems.push(`pt placeholders: ${en}`);
  }
  assert.deepEqual(problems, []);
});

test('t() shows the active language and falls back to English', () => {
  installTranslations([['Add to cart', 'Ajouter au panier', 'Adicionar ao carrinho']]);
  try {
    setActiveLanguage('fr');
    assert.equal(t('Add to cart'), 'Ajouter au panier');
    assert.equal(t('Not in the dictionary'), 'Not in the dictionary');
    setActiveLanguage('pt');
    assert.equal(t('Add to cart'), 'Adicionar ao carrinho');
    assert.equal(interpolate('{count} items to {destination}', { count: 3, destination: 'Bo' }), '3 items to Bo');
  } finally {
    setActiveLanguage('en');
    installTranslations(TRANSLATIONS);
  }
});
