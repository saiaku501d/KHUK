// One-time: the pages of translators that manga libraries keep about them get the role `foreign`. It is an edit like an
// editor's: `updatedAt` changes and the history keeps it.
// Run: node scripts/migrations/2026-12-24-foreign-links.mjs. It refuses to run twice.
import { fileURLToPath } from 'node:url';
import { kyivNow, readChannels, writeChannels } from '../lib/channel-editor.mjs';
import { appendHistory, historyEntries } from '../lib/edit-history.mjs';
import { validateChannels } from '../validate-data.mjs';

/** The address → its caption. */
const chosen = new Map([
  ['https://nb-hentai.com/author/dzio', 'NN Hentai'],
  ['https://nb-hentai.com/author/madsu', 'NN Hentai'],
  ['https://mangashelter.com/account/translator/12/', 'MangaShelter'],
]);

const file = fileURLToPath(new URL('../../src/data/channels.json', import.meta.url));
const channels = await readChannels(file);
if (channels.some(channel => channel.links.some(link => link.role === 'foreign'))) throw new Error('Неофіційні ресурси вже позначено.');
const now = kyivNow();
const next = channels.map(channel => (channel.links.some(link => chosen.has(link.url))
  ? { ...channel, updatedAt: now, links: channel.links.map(link => (chosen.has(link.url) ? { platform: link.platform, url: link.url, label: chosen.get(link.url), role: 'foreign' } : link)) }
  : channel));
const problems = validateChannels(next);
if (problems.length) throw new Error(problems.join('\n'));
const entries = historyEntries({ channels }, { channels: next }, { origin: 'editor', appliedAt: now });
await writeChannels(file, next);
await appendHistory(entries);
for (const { name, changes } of entries) console.log(name, changes.map(change => change.field).join());
