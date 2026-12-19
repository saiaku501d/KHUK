// One-time: projects get `authorIds` (after `name`), the authors of src/data/authors.json. Every project starts without
// an author: authors are made in the panel where a person has several projects or shared resources
// (docs/authors-and-projects.md). `updatedAt` stays, the content of the records is the same.
// Run: node scripts/migrations/2026-12-19-authors.mjs. It refuses to run twice.
import { readFile, writeFile } from 'node:fs/promises';

const file = new URL('../../src/data/channels.json', import.meta.url);
const channels = JSON.parse(await readFile(file, 'utf8'));
if (channels.some(channel => 'authorIds' in channel)) throw new Error('Поле authorIds уже є.');
const migrated = channels.map(channel => Object.fromEntries(Object.entries(channel).flatMap(([key, value]) =>
  key === 'name' ? [[key, value], ['authorIds', []]] : [[key, value]])));
await writeFile(file, `${JSON.stringify(migrated, null, 2)}\n`);
console.log(`Поле authorIds додано до ${migrated.length} проєктів.`);
