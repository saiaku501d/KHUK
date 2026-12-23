// Refreshes src/data/videos.json: the latest videos of the projects' YouTube channels, for the corners of the site
// (src/lib/corners.ts). Meant to be run again and again: npm run sync:videos.
//
//   npm run sync:videos                # every published project with YouTube
//   npm run sync:videos -- --dry-run   # only the report
//
// The key is the one of sync:youtube (YOUTUBE_API_KEY, see there). The file is replaced whole: a video that is gone from
// YouTube goes from it too; the ones of a channel that could not be read stay as they were.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isWorking } from '../src/lib/activity.ts';
import { publishedChannels } from '../src/lib/channels.ts';
import { isShort, videosProblems } from '../src/lib/videos.ts';
import { readChannels, writeChannels } from './lib/channel-editor.mjs';
import { isMain } from './lib/is-main.mjs';
import { recordRun } from './lib/maintenance.mjs';
import { readVideos, youtubeTarget } from './lib/youtube.mjs';
import { fetchYoutube } from './sync-youtube.mjs';

const [dataFile, videosFile] = ['channels', 'videos'].map(name => fileURLToPath(new URL(`../src/data/${name}.json`, import.meta.url)));
/** How many of a channel are kept: of the usual videos and of the short ones, so that neither pushes the other out. */
const perKind = 10;

/** The videos of the channels, the newest first, and what happened to each channel. `fetchJson` is the network. */
export async function syncVideos(channels, before, { fetchJson, log = () => {} }) {
  const [videos, report] = [[], { read: 0, failed: 0 }];
  for (const channel of publishedChannels(channels)) {
    for (const link of channel.links.filter(item => item.platform === 'youtube' && isWorking(item))) {
      const target = youtubeTarget(link.url);
      if (!target) { log(`? ${channel.name} · ${link.url}: не адреса каналу`); continue; }
      try {
        const found = await readVideos(target, fetchJson);
        if (!found) throw new Error('каналу немає');
        const kept = [found.filter(video => !isShort(video)), found.filter(isShort)].flatMap(list => list.slice(0, perKind));
        videos.push(...kept.map(({ id, ...video }) => ({ id, project: channel.id, ...video })));
        report.read++;
        log(`✓ ${channel.name}: ${kept.length}, найновіше ${found[0]?.publishedAt.slice(0, 10) ?? '—'}`);
      } catch (error) {
        report.failed++;
        videos.push(...before.filter(video => video.project === channel.id && !videos.some(item => item.id === video.id)));
        log(`✕ ${channel.name} · ${link.url}: ${error.message}`);
      }
    }
  }
  const unique = [...new Map(videos.map(video => [video.id, video])).values()];
  return { videos: unique.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id)), report };
}

async function main() {
  const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false } } });
  const before = JSON.parse(await readFile(videosFile, 'utf8'));
  const { videos, report } = await syncVideos(await readChannels(dataFile), before, { fetchJson: url => fetchYoutube(url), log: line => console.log(line) });
  const problems = videosProblems(videos);
  if (problems.length) throw new Error(`Не записано — помилки перевірки:\n${problems.join('\n')}`);
  const known = new Set(before.map(video => video.id));
  console.log(`\nПрочитано каналів: ${report.read}, не вдалося: ${report.failed}. Відео: ${videos.length}, нових: ${videos.filter(video => !known.has(video.id)).length}.`);
  if (values['dry-run']) console.log('Пробний запуск: файл не змінено.');
  else {
    if (JSON.stringify(videos) !== JSON.stringify(before)) {
      await writeChannels(videosFile, videos);
      console.log('Записано src/data/videos.json.');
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
