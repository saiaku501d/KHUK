// One-time: links kept as «Сайт» get the platforms the registry has learnt since (their captions that repeat the name go),
// and link hubs without a level of their own get «Без відвертого», as new ones do. The platforms are a rename, not an
// edit; the levels are edits like an editor's: `updatedAt` changes and the history keeps them.
// Run: node scripts/migrations/2026-12-24-platforms.mjs. A second run changes nothing.
import { fileURLToPath } from 'node:url';
import { linkDefaults, platformFromUrl, platformName, sortLinks } from '../../src/lib/platforms.ts';
import { kyivNow, readChannels, writeChannels } from '../lib/channel-editor.mjs';
import { appendHistory, historyEntries } from '../lib/edit-history.mjs';
import { validateChannels } from '../validate-data.mjs';

const path = name => fileURLToPath(new URL(`../../src/data/${name}.json`, import.meta.url));
const channels = await readChannels(path('channels'));
const now = kyivNow();

const named = channels.map(channel => ({ ...channel, links: sortLinks(channel.links.map(({ platform: old, url, label, ...rest }) => {
  const platform = old === 'website' ? platformFromUrl(url) : old;
  return { platform, url, ...(label && label !== platformName(platform) ? { label } : {}), ...rest };
})) }));
const next = named.map(channel => {
  const links = channel.links.map(link => {
    const { level } = linkDefaults(link.platform);
    return level && !link.level && !link.role && level !== channel.level ? { ...link, level } : link;
  });
  return links.some((link, i) => link !== channel.links[i]) ? { ...channel, links, updatedAt: now } : channel;
});
const problems = validateChannels(next);
if (problems.length) throw new Error(problems.join('\n'));
const entries = historyEntries({ channels: named }, { channels: next }, { origin: 'editor', appliedAt: now });
await writeChannels(path('channels'), next);
await appendHistory(entries);
channels.forEach((channel, i) => channel.links.forEach(link => {
  const after = next[i].links.find(item => item.url === link.url);
  if (after.platform !== link.platform || after.level !== link.level) console.log(channel.name, link.platform, '→', after.platform, after.level ?? '');
}));
