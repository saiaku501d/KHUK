// Authors from the KKHUI catalog (docs/authors-and-projects.md, stage 4): every author with `kkhuiDeveloper` gets the
// developer's own resources, descriptions, other names and avatar that the author does not have yet
// (scripts/lib/kkhui-sync.mjs); the author's projects get the descriptions of their own links that they lack.
// Nothing is removed or rewritten: projects, categories, levels and what the author already has stay ours.
// And the devlogs: the news of games KKHUI's editors picked from the developers' channels go to src/data/materials.json
// when the channel is of a project here (scripts/lib/materials.mjs) — the title, the day and the game, not the text.
//
//   npm run sync:kkhui                               # KKHUI's data from GitHub, writes authors, projects and materials
//   npm run sync:kkhui -- --dry-run                  # shows what would be added, writes nothing
//   npm run sync:kkhui -- --kkhui ../KKHUI           # a local KKHUI folder: its data and its avatars
//
// KKHUI keeps its avatars outside git (public/avatars/), so the avatar comes only from a local KKHUI folder that has
// them (or from an https address KKHUI still keeps); it goes to public/covers/ like the projects' covers. An author
// that already has an avatar keeps it. A changed author gets `updatedAt`. The data is checked like before the build
// and written only when the check passes. In this cloud environment fetch needs NODE_USE_ENV_PROXY=1.
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { readAuthors } from './lib/author-editor.mjs';
import { kyivNow, readChannels, writeChannels } from './lib/channel-editor.mjs';
import { keepImage, saveCover } from './lib/covers.mjs';
import { appendHistory, historyEntries, readHistory } from './lib/edit-history.mjs';
import { isMain } from './lib/is-main.mjs';
import { kkhuiDevelopersUrl, reportLines, syncAuthors } from './lib/kkhui-sync.mjs';
import { materialsFile, readMaterials, readRemoved, withKkhuiNews } from './lib/materials.mjs';
import { validateChannels } from './validate-data.mjs';

const dataDir = fileURLToPath(new URL('../src/data/', import.meta.url));

async function kkhuiData(name, dir) {
  if (dir) return JSON.parse(await readFile(join(dir, `src/data/${name}.json`), 'utf8'));
  const response = await fetch(new URL(`${name}.json`, kkhuiDevelopersUrl), { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`Дані KKHUI не завантажилися: HTTP ${response.status}`);
  return response.json();
}

/** The developer's avatar kept in public/covers/: its path, or the reason it is not there. */
async function keepAvatar(avatar, { name, dir }) {
  if (/^https:\/\//.test(avatar)) return { path: await saveCover(avatar, { name, timeout: 30000 }) };
  const file = /^\/avatars\/([a-z0-9_./-]+)$/i.exec(avatar)?.[1];
  if (!file || file.includes('..')) return { reason: `невідома адреса аватара «${avatar}»` };
  if (!dir) return { reason: 'файл є лише в теці KKHUI (public/avatars/ не в git): запустіть із --kkhui <тека KKHUI>' };
  const bytes = await readFile(join(dir, 'public/avatars', file)).catch(() => null);
  if (!bytes) return { reason: `у ${join(dir, 'public/avatars')} немає ${file} (у KKHUI: npm run avatars:download)` };
  return { path: `/covers/${await keepImage(bytes, { name })}` };
}

async function syncDevlogs(dir, dryRun) {
  const [news, games, channels] = [await kkhuiData('game-news-manual', dir), await kkhuiData('games', dir), await readChannels(join(dataDir, 'channels.json'))];
  const before = await readMaterials();
  const { materials, added } = withKkhuiNews(before, news, games, channels, await readRemoved());
  console.log(added.length ? `\nНових девлоґів з KKHUI: ${added.length} — ${added.join('; ')}.` : '\nНових девлоґів у KKHUI немає.');
  if (dryRun || JSON.stringify(materials) === JSON.stringify(before)) return;
  await writeChannels(materialsFile, materials);
  console.log('Записано src/data/materials.json.');
}

async function main() {
  const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false }, kkhui: { type: 'string' } } });
  const dir = values.kkhui ? resolve(values.kkhui) : null;
  await syncAuthorsOf(dir, values['dry-run']);
  await syncDevlogs(dir, values['dry-run']);
}

async function syncAuthorsOf(dir, dryRun) {
  const developers = await kkhuiData('developers', dir);
  const read = async () => [await readAuthors(join(dataDir, 'authors.json')), await readChannels(join(dataDir, 'channels.json'))];
  const [authors, channels] = await read();
  const now = kyivNow();
  const result = syncAuthors(authors, channels, developers, { now });
  for (const line of reportLines(result)) console.log(line);

  let next = result.authors;
  for (const entry of result.report.filter(item => item.avatar)) {
    const { path, reason } = await keepAvatar(entry.avatar, { name: entry.author.slug, dir }).catch(error => ({ reason: error.message }));
    if (!path) {
      console.log(`  Аватар «${entry.author.name}» не взято: ${reason}.`);
      continue;
    }
    console.log(`  Аватар «${entry.author.name}»: ${path}`);
    next = next.map(author => author.id === entry.author.id ? { ...author, avatar: path, updatedAt: now } : author);
  }

  const changed = next.some((author, i) => author !== authors[i]);
  const channelsChanged = result.channels.some((channel, i) => channel !== channels[i]);
  const before = new Set(validateChannels(channels, undefined, authors));
  const problems = validateChannels(result.channels, undefined, next).filter(line => !before.has(line));
  if (problems.length) {
    console.error(`Дані не записано — нові помилки перевірки:\n${problems.map(line => `  - ${line}`).join('\n')}`);
    process.exitCode = 1;
    return;
  }
  if (!changed && !channelsChanged) console.log('\nНічого нового: дані не змінено.');
  else if (dryRun) console.log('\nПробний запуск: дані не змінено.');
  else {
    // The history is read first: a file broken by a merge stops the sync before anything is written.
    await readHistory();
    if (JSON.stringify(await read()) !== JSON.stringify([authors, channels])) throw new Error('Дані тим часом змінено в панелі, тож нічого не записано. Запустіть ще раз.');
    const entries = historyEntries({ authors, channels }, { authors: next, channels: result.channels }, { origin: 'kkhui', appliedAt: now });
    if (changed) await writeChannels(join(dataDir, 'authors.json'), next);
    if (channelsChanged) await writeChannels(join(dataDir, 'channels.json'), result.channels);
    await appendHistory(entries);
    console.log(`\nЗаписано ${[changed && 'src/data/authors.json', channelsChanged && 'src/data/channels.json'].filter(Boolean).join(' і ')}.`);
  }
}

if (isMain(import.meta.url)) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
