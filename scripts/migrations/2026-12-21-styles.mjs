// One-time: the style becomes a list (docs/decisions.md). In channels.json `style` gives way to `styles`, in its
// place: «real» and «anime» stay single, «mixed» becomes both; values the categories already mean are not stored.
// `updatedAt` stays. Run: node scripts/migrations/2026-12-21-styles.mjs. It refuses to run twice.
import { readFile, writeFile } from 'node:fs/promises';
import { styles, withoutImplied } from '../../src/lib/classification.ts';

const channelsFile = new URL('../../src/data/channels.json', import.meta.url);
const channels = JSON.parse(await readFile(channelsFile, 'utf8'));
if (channels.some(channel => 'styles' in channel)) throw new Error('Стилі вже списком.');

const asList = { real: ['real'], anime: ['anime'], mixed: ['real', 'anime'] };
const problems = [];
const migrated = channels.map(channel => {
  if (channel.style !== null && !asList[channel.style]) problems.push(`${channel.name}: стиль «${channel.style}»`);
  const list = styles.filter(style => (asList[channel.style] ?? []).includes(style));
  const { styles: kept } = withoutImplied({ ...channel, styles: list });
  return Object.fromEntries(Object.entries(channel).map(([key, value]) => key === 'style' ? ['styles', kept] : [key, value]));
});
if (problems.length) {
  console.error(`Не перенесено:\n${problems.join('\n')}`);
  process.exit(1);
}
await writeFile(channelsFile, `${JSON.stringify(migrated, null, 2)}\n`);
const counts = Object.groupBy(migrated, channel => channel.styles.join('+') || '—');
console.log(`Стилі перенесено: ${migrated.length} проєктів (${Object.entries(counts).map(([key, list]) => `${key}: ${list.length}`).join(', ')}).`);
