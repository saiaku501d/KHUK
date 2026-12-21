// Collects the avatars of the projects' Telegram channels into a local archive, for review: npm run avatars:telegram.
// Meant both for a first pass and for regular upkeep. src/data/channels.json is not changed: a picture becomes a cover
// only when it is chosen in the panel.
//
//   npm run avatars:telegram                  # projects without a cover (none yet, or NSFW: the mark stays)
//   npm run avatars:telegram -- --all         # every project with Telegram, the ones with a cover too
//   npm run avatars:telegram -- --only a,b    # some projects (by slug)
//   npm run avatars:telegram -- --delay 3000  # pause between pages, ms (default 1500)
//
// The archive (data/avatars/telegram/, not in git, like public/covers/) holds the pictures, index.json — for each
// channel the current picture and every earlier one with the days it was seen — and index.html, a page to look them
// through. Every version is kept: the name carries the picture's hash, so the same one is stored once and a new
// avatar is a new file (docs/decisions.md). Outside public/, so nothing of it reaches the site's build.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { kyivNow, readChannels } from './lib/channel-editor.mjs';
import { coverStem, downloadImage } from './lib/covers.mjs';
import { escapeHtml } from './lib/editor-pages.mjs';
import { isMain } from './lib/is-main.mjs';
import { sleep } from './lib/link-sync.mjs';
import { parseTelegramPage, telegramTarget } from './lib/telegram.mjs';
import { fetchTelegramPage } from './sync-telegram.mjs';

const root = new URL('../', import.meta.url);
export const archiveDir = fileURLToPath(new URL('data/avatars/telegram/', root));
const dataFile = fileURLToPath(new URL('src/data/channels.json', root));

/** The archive's index: { [t.me page, lower case]: entry }; empty when there is none yet. */
export async function readArchive(dir) {
  try {
    return JSON.parse(await readFile(join(dir, 'index.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

async function writeText(file, text) {
  await writeFile(`${file}.tmp`, text);
  await rename(`${file}.tmp`, file);
}

/** Which projects are read: without a cover (the NSFW ones included), or all with --all; `only` limits it to slugs. */
export function selectProjects(channels, { all = false, only = null } = {}) {
  return channels.filter(channel => (only ? only.has(channel.slug) : all || channel.cover === null)
    && channel.links.some(link => link.platform === 'telegram'));
}

/**
 * Reads the Telegram links of the selected projects and keeps their avatars in `dir`. Returns the new index and a
 * report. `fetchPage` and `fetcher` are the network (replaced in the tests); a page that cannot be read leaves its
 * entry as it was.
 */
export async function collectAvatars(channels, { archive = {}, dir, fetchPage, fetcher, today, all = false, only = null, delay = 0, log = () => {} }) {
  const next = structuredClone(archive);
  const report = { read: 0, added: [], changed: [], unchanged: 0, noAvatar: [], failed: [], skipped: [] };
  let first = true;
  for (const channel of selectProjects(channels, { all, only })) {
    for (const link of channel.links.filter(item => item.platform === 'telegram')) {
      const target = telegramTarget(link.url);
      if (!target) { report.skipped.push({ channel: channel.name, url: link.url }); continue; }
      if (!first && delay) await sleep(delay);
      first = false;
      const key = target.page.toLowerCase();
      const before = next[key];
      const entry = { page: target.page, project: channel.id, name: channel.name, checkedAt: before?.checkedAt ?? null,
        current: before?.current ?? null, note: before?.note ?? null, versions: before?.versions ?? [] };
      try {
        const page = parseTelegramPage(await fetchPage(target.page));
        report.read++;
        if (!page.image) {
          // For some channels t.me shows only a placeholder with initials: the channel has no avatar, or Telegram hides
          // it (channels marked as sensitive); the public page does not tell which.
          Object.assign(entry, { checkedAt: today, current: null, note: page.title ? 'На t.me немає або приховано' : 'Сторінка без каналу' });
          report.noAvatar.push({ channel: channel.name, url: target.page });
          log(`· ${channel.name} · ${target.page}: аватара на сторінці немає`);
        } else {
          const file = await downloadImage(page.image, { name: target.name ?? channel.slug, dir, fetcher });
          const seen = entry.versions.find(version => version.file === file);
          entry.versions = seen
            ? entry.versions.map(version => (version === seen ? { ...version, lastSeen: today } : version))
            : [...entry.versions, { file, firstSeen: today, lastSeen: today }];
          const was = entry.current;
          Object.assign(entry, { checkedAt: today, current: file, note: null });
          if (!before?.versions?.length) { report.added.push({ channel: channel.name, url: target.page, file }); log(`+ ${channel.name} · ${target.page}`); }
          else if (!seen || was !== file) { report.changed.push({ channel: channel.name, url: target.page, file }); log(`✓ ${channel.name} · ${target.page}: новий аватар`); }
          else report.unchanged++;
        }
      } catch (error) {
        report.failed.push({ channel: channel.name, url: target.page, reason: error.message });
        log(`✕ ${channel.name} · ${target.page}: ${error.message}`);
        if (!before) continue;
      }
      next[key] = entry;
    }
  }
  return { archive: next, report };
}

const coverState = channel => (!channel ? 'Проєкту вже немає' : channel.cover ? 'Є обкладинка' : channel.coverNsfw ? 'NSFW' : 'Без обкладинки');

/** A page to look the archive through: the current avatar of each channel, the earlier ones smaller, by state. */
export function archivePage(archive, channels, { panel = 'http://127.0.0.1:4311' } = {}) {
  const byId = new Map(channels.map(channel => [channel.id, channel]));
  const groups = new Map(['NSFW', 'Без обкладинки', 'Є обкладинка', 'Проєкту вже немає'].map(state => [state, []]));
  for (const entry of Object.values(archive).sort((a, b) => a.name.localeCompare(b.name, 'uk')))
    groups.get(coverState(byId.get(entry.project))).push(entry);
  const card = entry => `<figure>
      ${entry.current ? `<img src="${escapeHtml(entry.current)}" alt="" loading="lazy">` : `<div class="none">${escapeHtml(entry.note ?? 'Немає')}</div>`}
      <figcaption><a href="${escapeHtml(`${panel}/channel?id=${encodeURIComponent(entry.project)}`)}">${escapeHtml(entry.name)}</a><br>
        <a href="${escapeHtml(entry.page)}">${escapeHtml(entry.page.replace('https://', ''))}</a><br>
        <span>перевірено ${escapeHtml(entry.checkedAt ?? '—')}${entry.current ? ` · ${escapeHtml(entry.current)}` : ''}</span></figcaption>
      ${entry.versions.length > 1 ? `<div class="old">${entry.versions.filter(version => version.file !== entry.current).map(version =>
        `<img src="${escapeHtml(version.file)}" alt="" loading="lazy" title="${escapeHtml(`${version.firstSeen} — ${version.lastSeen}`)}">`).join('')}</div>` : ''}
    </figure>`;
  return `<!DOCTYPE html>
<html lang="uk"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Аватари Telegram</title>
<style>
  body { font: 14px/1.4 system-ui, sans-serif; background: #141218; color: #e8e4ee; margin: 24px; }
  a { color: #f08ab0; } h2 { margin-top: 32px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 16px; }
  figure { margin: 0; background: #1e1b24; border: 1px solid #332e3b; border-radius: 10px; padding: 10px; }
  figure > img, .none { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 8px; display: grid; place-items: center; background: #26222d; color: #9a93a6; }
  figcaption { margin-top: 8px; word-break: break-all; } figcaption span { color: #9a93a6; font-size: 12px; }
  .old { display: flex; gap: 4px; margin-top: 6px; } .old img { width: 40px; height: 40px; object-fit: cover; border-radius: 4px; opacity: .8; }
</style></head><body>
<h1>Аватари Telegram</h1>
<p>Локальний архів <code>npm run avatars:telegram</code>: на сайт нічого з нього не потрапляє. Обкладинкою аватар стає лише в панелі. Менші зображення — попередні аватари каналу (дати — у підказці).</p>
${[...groups].filter(([, entries]) => entries.length).map(([state, entries]) => `<h2>${escapeHtml(state)} · ${entries.length}</h2>
<div class="grid">${entries.map(card).join('')}</div>`).join('\n')}
</body></html>
`;
}

async function main() {
  const { values } = parseArgs({
    options: { all: { type: 'boolean', default: false }, only: { type: 'string' }, delay: { type: 'string', default: '1500' } },
  });
  const channels = await readChannels(dataFile);
  const only = values.only ? new Set(values.only.split(',').map(slug => slug.trim()).filter(Boolean)) : null;
  const unknown = only ? [...only].filter(slug => !channels.some(channel => channel.slug === slug)) : [];
  if (unknown.length) throw new Error(`Немає проєктів: ${unknown.join(', ')}`);
  await mkdir(archiveDir, { recursive: true });
  const { archive, report } = await collectAvatars(channels, {
    archive: await readArchive(archiveDir), dir: archiveDir, fetchPage: page => fetchTelegramPage(page), fetcher: fetch,
    today: kyivNow().slice(0, 10), all: values.all, only, delay: Number(values.delay) || 0, log: line => console.log(line),
  });
  await writeText(join(archiveDir, 'index.json'), `${JSON.stringify(archive, null, 2)}\n`);
  await writeText(join(archiveDir, 'index.html'), archivePage(archive, channels));
  console.log(`\nПрочитано сторінок: ${report.read}. Нових каналів в архіві: ${report.added.length}, нових аватарів: ${report.changed.length}, без змін: ${report.unchanged}.`);
  if (report.noAvatar.length) console.log(`Без аватара на t.me (його немає або Telegram приховує його в каналів, позначених як відверті): ${report.noAvatar.length}.`);
  if (report.skipped.length) console.log(`Пропущено посилань, які не ведуть на канал: ${report.skipped.length}.`);
  if (report.failed.length) console.log(`Не вдалося: ${report.failed.length}.`);
  console.log(`Переглянути: ${join(archiveDir, 'index.html')}`);
  if (report.read === 0 && report.failed.length) process.exitCode = 1;
}

if (isMain(import.meta.url)) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
