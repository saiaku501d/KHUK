// Takes away the form's bound («Підписників до», `subscribers.below`) of the links whose exact number is known. Nothing
// shown on the site changes, so it is not an edit: neither `updatedAt` nor the history. The sync and the panel do the same
// from now on. Run: node scripts/migrations/2026-12-26-subscriber-bounds.mjs; it may be run again, e.g. after a merge.
import { fileURLToPath } from 'node:url';
import { readChannels, writeChannels } from '../lib/channel-editor.mjs';
import { validateChannels } from '../validate-data.mjs';

const file = fileURLToPath(new URL('../../src/data/channels.json', import.meta.url));
const channels = await readChannels(file);
let taken = 0;
const next = channels.map(channel => ({ ...channel, links: channel.links.map(link => {
  if (!link.subscribers?.count || link.subscribers.below === undefined) return link;
  const { below, ...subscribers } = link.subscribers;
  taken += 1;
  return { ...link, subscribers };
}) }));
const problems = validateChannels(next);
if (problems.length) throw new Error(problems.join('\n'));
if (taken) await writeChannels(file, next);
console.log(`Прибрано меж: ${taken}.`);
