// One-time: the description fields as in the KKHUI catalog. Every channel gets `description: null` (the catalog's own
// text) and `sourceDescriptions: []` (texts from its own resources), after `comment`. Nothing is filled in: the texts
// come from the panel and, later, from the t.me parser. `updatedAt` stays, the content of the records is the same.
// Run: node scripts/migrations/2026-12-17-descriptions.mjs. It refuses to run twice.
import { readFile, writeFile } from 'node:fs/promises';

const file = new URL('../../src/data/channels.json', import.meta.url);
const channels = JSON.parse(await readFile(file, 'utf8'));
if (channels.some(channel => 'description' in channel)) throw new Error('Поля опису вже є.');
const migrated = channels.map(channel => Object.fromEntries(Object.entries(channel).flatMap(([key, value]) =>
  key === 'comment' ? [[key, value], ['description', null], ['sourceDescriptions', []]] : [[key, value]])));
await writeFile(file, `${JSON.stringify(migrated, null, 2)}\n`);
console.log(`Поля опису додано до ${migrated.length} каналів.`);
