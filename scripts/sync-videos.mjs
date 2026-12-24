// Refreshes the videos in src/data/materials.json: all the public videos of the projects' YouTube channels — the title,
// the day and the length. What the moderator chose in the panel («Матеріали») stays. Meant to be run again and again:
//
//   npm run sync:videos                # every published project with YouTube
//   npm run sync:videos -- --dry-run   # only the report
//
// A link marked «не збирати відео» in the panel (`skipVideos`) is passed by. The key is the one of sync:youtube (YOUTUBE_API_KEY, see there). A video that is gone from YouTube is marked so, not
// deleted; the videos of a channel that could not be read stay as they were. What was taken out in the panel
// (src/data/materials-removed.json) is not brought back.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isOwn, isWorking } from '../src/lib/activity.ts';
import { publishedChannels } from '../src/lib/channels.ts';
import { videoUrl, youtubeId } from '../src/lib/materials.ts';
import { kyivNow, readChannels, writeChannels } from './lib/channel-editor.mjs';
import { isMain } from './lib/is-main.mjs';
import { recordRun } from './lib/maintenance.mjs';
import { materialsFile, readMaterials, readRemoved, withVideos } from './lib/materials.mjs';
import { readVideos, readVideosById, youtubeTarget } from './lib/youtube.mjs';
import { fetchYoutube } from './sync-youtube.mjs';

const dataFile = fileURLToPath(new URL('../src/data/channels.json', import.meta.url));

/** The videos of the projects' channels: a project's id → its videos. A project whose channel failed is left out; `partial` — the ids of those with a channel passed by. `fetchJson` is the network. */
export async function readProjectVideos(channels, { fetchJson, log = () => {} }) {
  const [found, partial, report] = [new Map(), new Set(), { read: 0, failed: 0, skipped: 0 }];
  for (const channel of publishedChannels(channels)) {
    const own = channel.links.filter(link => link.platform === 'youtube' && isOwn(link));
    const targets = own.filter(link => isWorking(link) && !link.skipVideos).map(link => youtubeTarget(link.url)).filter(Boolean);
    if (own.some(link => link.skipVideos)) {
      report.skipped++;
      log(`– ${channel.name}: відео не збираємо`);
    }
    if (targets.length < own.length) partial.add(channel.id);
    if (!targets.length) continue;
    try {
      const videos = [];
      for (const target of targets) {
        const list = await readVideos(target, fetchJson);
        if (!list) throw new Error(`каналу ${target.value} немає`);
        videos.push(...list);
        report.read++;
      }
      found.set(channel.id, videos);
      log(`✓ ${channel.name}: ${videos.length}, найновіше ${videos[0]?.publishedAt.slice(0, 10) ?? '—'}`);
    } catch (error) {
      report.failed++;
      log(`✕ ${channel.name}: ${error.message}`);
    }
  }
  return { found, partial, report };
}

/** The videos of authors out of the catalog, only those that were added: address → the video, null when it is gone. Nothing when YouTube does not answer. */
export async function readGuestVideos(materials, { fetchJson, log = () => {} }) {
  const ids = materials.flatMap(material => (material.author && youtubeId(material.url)) || []);
  try {
    const guests = new Map([...await readVideosById(ids, fetchJson)].map(([id, video]) => [videoUrl(id), video]));
    if (ids.length) log(`✓ Автори поза каталогом: перевірено відео — ${ids.length}`);
    return guests;
  } catch (error) {
    log(`✕ Автори поза каталогом: ${error.message}`);
    return new Map();
  }
}

async function main() {
  const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false } } });
  const { found, partial, report } = await readProjectVideos(await readChannels(dataFile), { fetchJson: url => fetchYoutube(url), log: line => console.log(line) });
  const guests = await readGuestVideos(await readMaterials(), { fetchJson: url => fetchYoutube(url), log: line => console.log(line) });
  // Read after the network: the panel may have saved choices meanwhile.
  const before = await readMaterials();
  const materials = withVideos(before, found, { today: kyivNow().slice(0, 10), out: await readRemoved(), partial, guests });
  const gone = materials.filter(item => item.gone && !before.some(old => old.url === item.url && old.gone));
  console.log(`\nПрочитано каналів: ${report.read}, не вдалося: ${report.failed}, пропущено: ${report.skipped}. Нових відео: ${materials.length - before.length}, зникло: ${gone.length}.`);
  for (const item of gone) console.log(`Немає на YouTube: ${item.title} · ${item.url}`);
  if (materials.length > before.length) console.log('Нові відео чекають у панелі: «Матеріали» → «Нерозібрані».');
  if (values['dry-run']) console.log('Пробний запуск: файл не змінено.');
  else {
    if (JSON.stringify(materials) !== JSON.stringify(before)) {
      await writeChannels(materialsFile, materials);
      console.log('Записано src/data/materials.json.');
    }
    if (report.read > report.failed) await recordRun('videos', report.read);
  }
  if (!report.read && report.failed) process.exitCode = 1;
}

if (isMain(import.meta.url)) {
  // The same .env the panel reads; a value set in the terminal wins.
  try { process.loadEnvFile(new URL('../.env', import.meta.url)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!process.env.YOUTUBE_API_KEY) {
    console.error('Немає ключа: задайте YOUTUBE_API_KEY (ключ проєкту Google Cloud з увімкненим YouTube Data API v3).');
    process.exitCode = 1;
  } else main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
