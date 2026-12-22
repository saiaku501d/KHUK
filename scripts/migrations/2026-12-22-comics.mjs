// One-time: the new kind «Комікси й манґа» for the projects whose name, description, comment or links say so. It is an
// edit like an editor's: `updatedAt` changes and the history keeps it.
// Run: node scripts/migrations/2026-12-22-comics.mjs. It refuses to run twice.
import { fileURLToPath } from 'node:url';
import { kinds } from '../../src/lib/classification.ts';
import { kyivNow, readChannels, writeChannels } from '../lib/channel-editor.mjs';
import { appendHistory, historyEntries } from '../lib/edit-history.mjs';
import { validateChannels } from '../validate-data.mjs';

const chosen = new Map([
  ['ch-14c6aeb8', 'PRO Любов: посилання на групу перекладачів у MangaDex'],
  ['ch-7b98b1f6', 'Dzio: «hentai_manga» в адресі'],
  ['ch-669d8177', 'Мрія: «Запропонувати якусь мангу/комікс»'],
  ['ch-03998f5d', 'Хтивий жовтень: «Також переклад манґи» в таблиці'],
  ['ch-1e8a91aa', 'Клан Хтивості: «переклади манґ/манхв»'],
  ['ch-21e40a5b', 'Сховище Бандери: «Фрейми манґи»'],
  ['ch-fb94bdb6', 'На Бандерштаті: «популяризує хтиву манґу українською»'],
  ['ch-cc42821f', 'Сховище манґи: назва'],
  ['ch-0bd715d6', 'Fujiartist: «ілюстраторка українського коміксу»'],
]);

const file = fileURLToPath(new URL('../../src/data/channels.json', import.meta.url));
const channels = await readChannels(file);
if (channels.some(channel => channel.kinds.includes('comics'))) throw new Error('Вид «Комікси й манґа» вже проставлено.');
const now = kyivNow();
const next = channels.map(channel => chosen.has(channel.id)
  ? { ...channel, kinds: kinds.filter(kind => kind === 'comics' || channel.kinds.includes(kind)), updatedAt: now } : channel);
const problems = validateChannels(next);
if (problems.length) throw new Error(problems.join('\n'));
const entries = historyEntries({ channels }, { channels: next }, { origin: 'editor', appliedAt: now });
if (entries.length !== chosen.size) throw new Error(`Змінено ${entries.length} із ${chosen.size}: когось уже немає.`);
await writeChannels(file, next);
await appendHistory(entries);
console.log(`«Комікси й манґа»: ${entries.map(entry => entry.name).join(', ')}.`);
