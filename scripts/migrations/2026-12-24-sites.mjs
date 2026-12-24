// One-time: the new category «Сайти» for the projects that are sites and had no category. It is an edit like an
// editor's: `updatedAt` changes and the history keeps it.
// Run: node scripts/migrations/2026-12-24-sites.mjs. It refuses to run twice.
import { fileURLToPath } from 'node:url';
import { kyivNow, readChannels, writeChannels } from '../lib/channel-editor.mjs';
import { appendHistory, historyEntries } from '../lib/edit-history.mjs';
import { validateChannels } from '../validate-data.mjs';

// На Бандерштаті, Сховище манґи, Хентайукр, Ігри Kosmic91.
const chosen = new Set(['ch-fb94bdb6', 'ch-cc42821f', 'ch-05772df7', 'ch-1bde80ee']);

const file = fileURLToPath(new URL('../../src/data/channels.json', import.meta.url));
const channels = await readChannels(file);
if (channels.some(channel => channel.categories.includes('Сайти'))) throw new Error('Категорію вже проставлено.');
const now = kyivNow();
const next = channels.map(channel => (chosen.has(channel.id) && !channel.categories.length ? { ...channel, categories: ['Сайти'], updatedAt: now } : channel));
const problems = validateChannels(next);
if (problems.length) throw new Error(problems.join('\n'));
const entries = historyEntries({ channels }, { channels: next }, { origin: 'editor', appliedAt: now });
if (entries.length !== chosen.size) throw new Error(`Змінено ${entries.length} із ${chosen.size}: когось уже немає.`);
await writeChannels(file, next);
await appendHistory(entries);
for (const { name, changes } of entries) console.log(name, JSON.stringify(changes));
