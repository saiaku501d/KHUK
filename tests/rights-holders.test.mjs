import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { aboutPath, projectContact, projectGroup, projectRepository, rightsPath } from '../src/lib/project-contact.ts';

const file = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('правовласникам: сторінка є, до неї ведуть підвал, обкладинка й довідник', async () => {
  assert.match(await file(`src/pages${rightsPath.slice(0, -1)}.astro`), /projectContact \? [\s\S]*suggestionsOpen \? [\s\S]*Контакт зʼявиться/, 'без контакту — форма правки або чесно «зʼявиться»');
  for (const path of ['src/layouts/BaseLayout.astro', 'src/components/CoverViewer.astro', 'src/pages/guide/index.astro']) assert.match(await file(path), /href=\{rightsPath\}/, path);
  if (projectContact) assert.match(projectContact.url, /^(https:\/\/|mailto:)/);
});

test('про каталог: сторінка є, до неї й до ресурсів каталогу ведуть підвал і сама сторінка; пошук — у шапці, на головній і на 404', async () => {
  const [layout, about, home, missing] = await Promise.all(['src/layouts/BaseLayout.astro', `src/pages${aboutPath.slice(0, -1)}.astro`, 'src/pages/index.astro', 'src/pages/404.astro'].map(file));
  for (const [name, page] of Object.entries({ layout, about })) assert.ok(page.includes('projectGroup.url') && page.includes('projectRepository.url'), name);
  for (const [name, page] of Object.entries({ layout, home })) assert.match(page, /href=\{aboutPath\}/, name);
  for (const [name, page] of Object.entries({ layout, home, missing })) assert.match(page, /<SearchForm id=/, name);
  for (const { url } of [projectGroup, projectRepository]) assert.match(url, /^https:\/\//);
});
