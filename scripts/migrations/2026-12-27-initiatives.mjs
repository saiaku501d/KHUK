// The category «Сайти» is called «Ініціативи» (docs/decisions.md). Only the name changes, so neither `updatedAt` nor the
// history. Safe to run again, e.g. after a merge of older data. Run: node scripts/migrations/2026-12-27-initiatives.mjs
import { fileURLToPath } from 'node:url';
import { renamedCategories } from '../../src/lib/classification.ts';
import { readChannels, writeChannels } from '../lib/channel-editor.mjs';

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
