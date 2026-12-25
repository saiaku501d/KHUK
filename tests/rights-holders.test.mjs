import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { projectContact, rightsPath } from '../src/lib/project-contact.ts';

const file = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('правовласникам: сторінка є, до неї ведуть підвал, обкладинка й довідник', async () => {
  assert.match(await file(`src/pages${rightsPath.slice(0, -1)}.astro`), /projectContact \? [\s\S]*suggestionsOpen \? [\s\S]*Контакт зʼявиться/, 'без контакту — форма правки або чесно «зʼявиться»');
  for (const path of ['src/layouts/BaseLayout.astro', 'src/components/CoverViewer.astro', 'src/pages/guide/index.astro']) assert.match(await file(path), /href=\{rightsPath\}/, path);
  if (projectContact) assert.match(projectContact.url, /^(https:\/\/|mailto:)/);
});
