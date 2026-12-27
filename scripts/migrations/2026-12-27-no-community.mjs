// The category «Спільнота» is gone (docs/decisions.md): what is done for the community is «Ініціативи», the rest goes by its
// content, a place to talk is the activity «Чат» (`community`). It is an edit like an editor's: `updatedAt` changes and the
// history keeps it. Safe to run again, e.g. after a merge of older data: only projects that still have the category change.
// Run: node scripts/migrations/2026-12-27-no-community.mjs
import { fileURLToPath } from 'node:url';
import { kyivNow, readChannels, settled, writeChannels } from '../lib/channel-editor.mjs';
import { appendHistory, historyEntries } from '../lib/edit-history.mjs';
import { validateChannels } from '../validate-data.mjs';

/** By what their pages on t.me showed on 27.12.2026; a project not named here keeps the meaning: «Чат». */
const chosen = {
  'ch-100a9a48': { category: 'Ініціативи' }, // Kinbaku Україна
  'ch-4abff247': { category: 'Ініціативи' }, // Надія на SEX
  'ch-3725e245': {}, // Хтива ігротека
  'ch-657f7d00': {}, // Місце без назви
  'ch-ab20ce6f': { category: 'Просвіта', chat: true }, // Shibari_ua
  'ch-5433157b': { category: 'Просвіта', chat: true }, // Розумна Кловер
  'ch-a925e299': { chat: true }, // AleksaPsi & MaryLDevis
  'ch-2a512ff7': { chat: true }, // Boberma Games
  'ch-33ca12b4': {}, // МАРУ•МОТУЗКИ: the category is still to be chosen
  'ch-2cc9778c': {}, // Astra_shibari: the same
};
const gone = 'Спільнота';
const unique = list => [...new Set(list)];

const file = fileURLToPath(new URL('../../src/data/channels.json', import.meta.url));
const channels = await readChannels(file);
const now = kyivNow();
/** Projects whose Discord server is their link: the activity was not marked. */
const withServer = channel => channel.links.some(link => link.platform === 'discord' && link.role === 'community' && !link.inactive);
const first = channels.some(channel => channel.categories.includes(gone));
const next = !first ? channels : channels.map(channel => {
  const had = channel.categories.includes(gone);
  if (!had && (!withServer(channel) || channel.activities.includes('community'))) return channel;
  const { category, chat = false } = had ? chosen[channel.id] ?? { chat: true } : { chat: true };
  return settled({
    ...channel, updatedAt: now,
    categories: unique([...channel.categories.filter(name => name !== gone), ...(category ? [category] : [])]),
    activities: unique([...(chat ? ['community'] : []), ...channel.activities]),
  });
});
const problems = validateChannels(next);
if (problems.length) throw new Error(problems.join('\n'));
const entries = historyEntries({ channels }, { channels: next }, { origin: 'editor', appliedAt: now });
if (entries.length) {
  await writeChannels(file, next);
  await appendHistory(entries);
}
for (const { name, changes } of entries) console.log(name, JSON.stringify(changes));
console.log(`Змінено проєктів: ${entries.length}.`);
