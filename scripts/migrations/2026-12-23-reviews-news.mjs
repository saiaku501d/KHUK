// One-time: the new categories «Огляди» (one's own word) and «Новини» (retelling others') for the projects that are
// plainly one of them. It is an edit like an editor's: `updatedAt` changes and the history keeps it.
// Run: node scripts/migrations/2026-12-23-reviews-news.mjs. It refuses to run twice.
import { fileURLToPath } from 'node:url';
import { withoutImplied } from '../../src/lib/classification.ts';
import { sortCategories } from '../../src/lib/categories.ts';
import { kyivNow, readChannels, writeChannels } from '../lib/channel-editor.mjs';
import { appendHistory, historyEntries } from '../lib/edit-history.mjs';
import { validateChannels } from '../validate-data.mjs';

const chosen = new Map([
  // Game reviews and let's plays: «Відео» only said that they are videos.
  ['ch-2a512ff7', channel => ({ categories: ['Огляди'], kinds: ['video', ...channel.kinds] })],
  // «Новини та стріми хтивих ігор»: the news are others', the streams the channel's own.
  ['ch-18b1ed6f', () => ({ categories: ['Новини'], origin: 'both' })],
  // NEKOGATARI, «новини зі світу фігурок»: announcements, preorders, releases; «Мерч» stays.
  ['ch-9e958f54', channel => ({ categories: sortCategories([...channel.categories, 'Новини']) })],
]);

const file = fileURLToPath(new URL('../../src/data/channels.json', import.meta.url));
const channels = await readChannels(file);
if (channels.some(channel => channel.categories.some(name => ['Огляди', 'Новини'].includes(name)))) throw new Error('Категорії вже проставлено.');
const now = kyivNow();
const next = channels.map(channel => chosen.has(channel.id)
  ? withoutImplied({ ...channel, ...chosen.get(channel.id)(channel), updatedAt: now }) : channel);
const problems = validateChannels(next);
if (problems.length) throw new Error(problems.join('\n'));
const entries = historyEntries({ channels }, { channels: next }, { origin: 'editor', appliedAt: now });
if (entries.length !== chosen.size) throw new Error(`Змінено ${entries.length} із ${chosen.size}: когось уже немає.`);
await writeChannels(file, next);
await appendHistory(entries);
for (const { name, changes } of entries) console.log(name, JSON.stringify(changes));
