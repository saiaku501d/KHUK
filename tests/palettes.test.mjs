import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { defaultPalette, palettes } from '../src/lib/palettes.ts';
import { categoryOrder, categoryTones } from '../src/lib/categories.ts';
import { levelOrder } from '../src/lib/channels.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const css = file('src/styles/palettes.css');

/** The palettes of palettes.css: the id of each block, whether it is the bare :root, its variables. */
const blocks = [...css.matchAll(/((?::root,\s*)?):root\[data-palette='([a-z-]+)'\]\s*\{([^}]*)\}/g)].map(([, bare, id, body]) => ({
  id, bare: Boolean(bare), vars: Object.fromEntries([...body.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()])),
}));

/** The badges' colours: one bare :root block, the same in every palette. */
const shared = Object.fromEntries([...css.matchAll(/(?:^|\})\s*(?:\/\*[^*]*(?:\*(?!\/)[^*]*)*\*\/\s*)?:root\s*\{([^}]*)\}/g)]
  .flatMap(([, body]) => [...body.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()])));

const luminance = hex => {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? [...value].map(c => c + c).join('') : value.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('палітри: кожна з перемикача є в palettes.css і визначає всі змінні типової', () => {
  assert.deepEqual(blocks.map(block => block.id).sort(), palettes.map(palette => palette.id).sort());
  const base = blocks.find(block => block.id === defaultPalette);
  assert.ok(base?.bare, 'типова — це й голий :root');
  assert.equal(blocks.filter(block => block.bare).length, 1);
  for (const block of blocks)
    assert.deepEqual(Object.keys(block.vars).sort(), Object.keys(base.vars).sort(), `«${block.id}»: ті самі змінні`);
});

test('палітри: текст читається на своєму тлі', () => {
  // Pairs of text and background; 4.5 is WCAG AA for ordinary text.
  const pairs = [
    ['--text', '--bg'], ['--text', '--panel'], ['--text-soft', '--panel'], ['--muted', '--bg'],
    ['--on-accent', '--accent'], ['--selected-text', '--selected-bg'], ['--active-text', '--active-bg'], ['--excluded-text', '--excluded-bg'],
    ['--kind-text', '--kind-bg'], ['--tag-text', '--tag-bg'], ['--neutral-text', '--neutral-bg'],
  ];
  const low = blocks.flatMap(block => pairs.map(([text, background]) => [block.id, text, background, contrast(block.vars[text], block.vars[background])])
    .filter(([, , , ratio]) => ratio < 4.5).map(([id, text, background, ratio]) => `«${id}»: ${text} на ${background} — ${ratio.toFixed(2)}`));
  assert.deepEqual(low, []);
});

test('бейджі: рівні й категорії — свої кольори, однакові в усіх палітрах, текст читається', () => {
  const badges = [...levelOrder.map(level => `level-${level}`), ...new Set(Object.values(categoryTones))].map(name =>
    name.startsWith('level-') ? name : `category-${name}`);
  for (const badge of badges) {
    const ratio = contrast(shared[`--${badge}-text`], shared[`--${badge}-bg`]);
    assert.ok(ratio >= 4.5, `${badge}: ${ratio.toFixed(2)}`);
    for (const block of blocks) assert.ok(!(`--${badge}-bg` in block.vars), `«${block.id}» не перевизначає ${badge}`);
  }
  for (const side of ['before', 'after']) assert.ok(contrast(shared[`--${side}-text`], shared[`--${side}-bg`]) >= 4.5, side);
  // Each a hue of its own: no two badge fills alike.
  const fills = badges.map(badge => shared[`--${badge}-bg`]);
  assert.equal(new Set(fills).size, fills.length);
  for (const category of categoryOrder) assert.ok(categoryTones[category], `категорія «${category}» має колір`);
});

test('палітри: кожна змінна, яку беруть компоненти, визначена', () => {
  const defined = new Set([...Object.keys(blocks.find(block => block.id === defaultPalette).vars), ...Object.keys(shared)]);
  const sources = ['src/components', 'src/pages', 'src/pages/projects', 'src/pages/corners', 'src/pages/edits', 'src/pages/projects/[slug]', 'src/pages/guide', 'src/layouts']
    .flatMap(dir => readdirSync(new URL(`../${dir}`, import.meta.url)).filter(name => name.endsWith('.astro')).map(name => `${dir}/${name}`));
  // Layout variables and those a component sets itself.
  const own = ['--brand', '--icon', '--platform-icon', '--header-height', '--page-width', '--block-gap', '--first-gap', '--facets-top', '--cols'];
  for (const source of sources) {
    const used = [...file(source).matchAll(/var\((--[a-z0-9-]+)/g)].map(([, name]) => name).filter(name => !own.includes(name));
    assert.deepEqual([...new Set(used)].filter(name => !defined.has(name)), [], source);
  }
});

test('палітри: компоненти й сторінки не пишуть кольорів, лише змінні', () => {
  // Allowed: a platform's own colour with dark text on it, masks and the faint stripes of the NSFW placeholder.
  const allowed = new Set(['#111318', '#000', '#fff']);
  const sources = ['src/components', 'src/pages', 'src/pages/projects', 'src/pages/corners', 'src/pages/edits', 'src/pages/projects/[slug]', 'src/pages/guide', 'src/layouts']
    .flatMap(dir => readdirSync(new URL(`../${dir}`, import.meta.url)).filter(name => name.endsWith('.astro')).map(name => `${dir}/${name}`));
  for (const source of sources) {
    const colours = [...file(source).matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map(([hex]) => hex).filter(hex => !allowed.has(hex));
    assert.deepEqual(colours, [], source);
  }
});
