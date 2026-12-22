// One-time: the tag «Вітубери» stood for artists who are VTubers themselves; that is what a project does, so it becomes
// the activity «Вітубінг». The tag stays in the dictionary for works about VTubers. `updatedAt` stays.
// Run: node scripts/migrations/2026-12-22-vtubing.mjs. It refuses to run twice.
import { readFile, writeFile } from 'node:fs/promises';
import { activities } from '../../src/lib/classification.ts';

const channelsFile = new URL('../../src/data/channels.json', import.meta.url);
const channels = JSON.parse(await readFile(channelsFile, 'utf8'));
if (channels.some(channel => channel.activities.includes('vtubing'))) throw new Error('Вітубінг уже перенесено.');
const moved = [];
const migrated = channels.map(channel => {
  if (!channel.tags.includes('Вітубери')) return channel;
  moved.push(channel.name);
  return { ...channel, tags: channel.tags.filter(tag => tag !== 'Вітубери'), activities: activities.filter(value => value === 'vtubing' || channel.activities.includes(value)) };
});
await writeFile(channelsFile, `${JSON.stringify(migrated, null, 2)}\n`);
console.log(`«Вітубери» → «Вітубінг»: ${moved.length} (${moved.join(', ')}).`);
