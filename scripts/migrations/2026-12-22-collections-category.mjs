// One-time: the category «Публікація (чужого) контенту» is called «Добірки» (docs/decisions.md). Only the name
// changes, so `updatedAt` stays. Safe to run again. Run: node scripts/migrations/2026-12-22-collections-category.mjs
import { fileURLToPath } from 'node:url';
import { readChannels, writeChannels } from '../lib/channel-editor.mjs';
import { renamedCategories } from '../lib/legacy-classification.mjs';

const file = fileURLToPath(new URL('../../src/data/channels.json', import.meta.url));
const channels = await readChannels(file);
let renamed = 0;
const next = channels.map(channel => {
  if (!channel.categories.some(category => renamedCategories[category])) return channel;
  renamed += 1;
  return { ...channel, categories: channel.categories.map(category => renamedCategories[category] ?? category) };
});
if (renamed) await writeChannels(file, next);
console.log(`Категорію перейменовано: ${renamed} проєктів.`);
