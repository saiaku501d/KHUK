// One-time import of the spreadsheet «Сирі дані» into src/data/channels.json.
//   npm run import:sheet                          — reads the sheet from Google (docs.google.com)
//   npm run import:sheet -- --file path/to.csv    — reads a CSV downloaded by hand (Файл → Завантажити → CSV)
//   … --save-raw                                  — also keeps the downloaded CSV in data/raw/ (not committed)
//   … --dry-run                                   — prints the summary, writes nothing
// The import replaces the file: edits made in channels.json after it would be lost, so run it only on purpose.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { importChannels } from './lib/sheet-import.mjs';

const root = new URL('../', import.meta.url);
const args = process.argv.slice(2);
const option = name => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const config = JSON.parse(await readFile(new URL('config/sheet-import.json', root), 'utf8'));

let csv;
const file = option('--file');
if (file) {
  csv = await readFile(file, 'utf8');
} else {
  // The gviz endpoint answers from docs.google.com itself (the export link redirects to another host).
  const url = `https://docs.google.com/spreadsheets/d/${config.spreadsheetId}/gviz/tq?tqx=out:csv&gid=${config.gid}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Таблиця не завантажилася: HTTP ${response.status} (${url})`);
  csv = await response.text();
  if (args.includes('--save-raw')) {
    await mkdir(new URL('data/raw/', root), { recursive: true });
    await writeFile(new URL('data/raw/sheet.csv', root), csv);
  }
}

const header = csv.split('\n', 1)[0];
const missing = Object.values(config.columns).filter(name => !header.includes(`"${name}"`) && !header.split(',').includes(name));
if (missing.length) throw new Error(`У таблиці немає колонок: ${missing.join(', ')}. Оновіть config/sheet-import.json.`);
// Old values of the form that have no place in the new classification (docs/classification.md) are reported.
const dictionary = JSON.parse(await readFile(new URL('src/data/tags.json', root), 'utf8')).flatMap(group => group.tags);
const channels = importChannels(csv, config, {
  dictionary, onUnmapped: (name, values) => console.warn(`${name}: не перенесено — ${values.join(', ')}`),
});

const count = (pred) => channels.filter(pred).length;
console.log(`Каналів: ${channels.length} (перевірених ${count(c => c.verified)}, з обкладинкою ${count(c => c.cover)}, NSFW-заглушка ${count(c => c.coverNsfw)}).`);
if (args.includes('--dry-run')) process.exit(0);
await writeFile(new URL('src/data/channels.json', root), `${JSON.stringify(channels, null, 2)}\n`);
console.log('Записано src/data/channels.json. Перевірка: npm run validate:data');
