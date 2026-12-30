// «Соло» says whose it is: «Жіноче соло» or «Чоловіче соло» (docs/decisions.md). Named by itself where the pictures are focused on women only or on
// men only; the rest wait for the moderator (the panel's view «Соло не уточнено»). Nothing new is said of a project, so neither
// `updatedAt` nor the history. Safe to run again, e.g. after a merge of older data.
// Run: node scripts/migrations/2026-12-28-solo.mjs
import { fileURLToPath } from 'node:url';
import { namedSolo } from '../../src/lib/channels.ts';
import { readChannels, writeChannels } from '../lib/channel-editor.mjs';

const file = fileURLToPath(new URL('../../src/data/channels.json', import.meta.url));
const before = await readChannels(file);
const after = before.map(channel => ({ ...channel, interactions: namedSolo(channel.interactions, channel.depicted) }));
const count = (list, value) => list.filter(channel => channel.interactions.includes(value)).length;
if (count(before, 'solo') > count(after, 'solo')) await writeChannels(file, after);
console.log(`Уточнено: ${count(before, 'solo') - count(after, 'solo')}. Лишилося «Соло»: ${count(after, 'solo')}.`);
