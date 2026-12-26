// What the sync scripts share (npm run sync:telegram, npm run sync:youtube): walking the links of one platform,
// putting what was read on its link and running the command line. Each platform only says how to find its page and
// what the page says: { title, count, description, lastPost? }.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { activityStateLabels, isOwn, projectActivity } from '../../src/lib/activity.ts';
import { detectLanguage } from '../../src/lib/descriptions.ts';
import { kyivNow, readChannels, writeRefreshed } from './channel-editor.mjs';
import { recordRun } from './maintenance.mjs';
import { validateChannels } from '../validate-data.mjs';

const dataFile = fileURLToPath(new URL('../../src/data/channels.json', import.meta.url));
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Applies what was read to a channel: the exact number on the link (with the day it was read; the form's bound
 * stays), and the description of that link among sourceDescriptions — replaced only when its text changed, so the
 * day it was taken stays true. The day of the last post stays as it was when the page shows none: it may have been
 * typed in the panel. `updatedAt` is not touched: these are the link's own figures with their own dates.
 */
export function applyLinkReading(channel, url, page, { today, descriptions = true }) {
  const changes = [];
  let touched = false;
  const links = channel.links.map(link => {
    if (link.url !== url || !page.lastPost) return link;
    touched = true;
    return { ...link, lastPost: { date: page.lastPost, checkedAt: today } };
  }).map(link => {
    if (link.url !== url || page.count === null) return link;
    const before = link.subscribers?.count;
    if (before !== page.count) changes.push({ field: 'subscribers', before: before ?? null, after: page.count });
    touched = true;
    // The exact number takes the place of the form's bound (`below`).
    return { ...link, subscribers: { count: page.count, checkedAt: today } };
  });
  let sources = channel.sourceDescriptions ?? [];
  if (descriptions && page.description) {
    const current = sources.find(source => source.url === url);
    if (current?.text !== page.description) {
      const next = { url, language: detectLanguage(page.description) || 'other', observedOn: today, text: page.description };
      sources = current ? sources.map(source => (source === current ? next : source)) : [...sources, next];
      changes.push({ field: 'description', before: current?.text ?? null, after: page.description });
    }
  }
  // Nothing read for this link: the record stays the very same object.
  if (!touched && sources === (channel.sourceDescriptions ?? [])) return { channel, changes };
  return { channel: { ...channel, links, sourceDescriptions: sources }, changes };
}

/**
 * Reads every link of `platform` of the given channels and returns the refreshed list with a report. `target` turns
 * a link into what `read` needs (null: the link leads to no channel); `read` is the network (replaced in the tests).
 */
export async function syncLinks(channels, { platform, target, read, today, descriptions = true, only = null, delay = 0, log = () => {} }) {
  const report = { read: 0, changed: [], unchanged: 0, activity: [], noCount: [], failed: [], skipped: [] };
  const result = [];
  let first = true;
  for (const channel of channels) {
    let next = channel;
    if (!only || only.has(channel.slug)) {
      for (const link of channel.links.filter(item => item.platform === platform && !item.inactive && isOwn(item))) {
        const where = target(link.url);
        if (!where) { report.skipped.push({ channel: channel.name, url: link.url }); continue; }
        if (!first && delay) await sleep(delay);
        first = false;
        let page;
        try {
          page = await read(where);
        } catch (error) {
          report.failed.push({ channel: channel.name, url: link.url, reason: error.message });
          log(`✕ ${channel.name} · ${link.url}: ${error.message}`);
          continue;
        }
        report.read++;
        if (page.postsError) report.failed.push({ channel: channel.name, url: link.url, reason: `дописи: ${page.postsError}` });
        if (page.count === null) {
          report.noCount.push({ channel: channel.name, url: link.url, title: page.title });
          log(`? ${channel.name} · ${link.url}: немає кількості підписників`);
        }
        const applied = applyLinkReading(next, link.url, page, { today, descriptions });
        next = applied.channel;
        if (applied.changes.length) {
          report.changed.push({ channel: channel.name, slug: channel.slug, url: link.url, changes: applied.changes });
          log(`✓ ${channel.name} · ${link.url}: ${applied.changes.map(change => change.field === 'subscribers'
            ? `${change.before ?? '—'} → ${change.after}` : 'новий опис').join(', ')}`);
        } else if (page.count !== null) report.unchanged++;
      }
    }
    const [was, now] = [projectActivity(channel), projectActivity(next)];
    if (was.state !== now.state) report.activity.push({ channel: channel.name, before: was.state, after: now.state, since: now.since });
    result.push(next);
  }
  return { channels: result, report };
}

/**
 * The command line of a sync script (`task` — its name in src/lib/maintenance.ts): --dry-run, --no-descriptions, --only slug,slug, --delay ms. The data is checked
 * like before the build and written only when the check passes; nothing read at all is an error, not a quiet day.
 */
export async function runSyncCli({ task, sync, delay = 0, noCountNote = '' }) {
  const { values } = parseArgs({
    options: {
      'dry-run': { type: 'boolean', default: false },
      'no-descriptions': { type: 'boolean', default: false },
      only: { type: 'string' },
      delay: { type: 'string', default: String(delay) },
    },
  });
  const channels = await readChannels(dataFile);
  const only = values.only ? new Set(values.only.split(',').map(slug => slug.trim()).filter(Boolean)) : null;
  const unknown = only ? [...only].filter(slug => !channels.some(channel => channel.slug === slug)) : [];
  if (unknown.length) throw new Error(`Немає каналів: ${unknown.join(', ')}`);
  const { channels: next, report } = await sync(channels, {
    today: kyivNow().slice(0, 10), only, descriptions: !values['no-descriptions'],
    delay: Number(values.delay) || 0, log: line => console.log(line),
  });

  console.log(`\nПрочитано сторінок: ${report.read}. Змінилося: ${report.changed.length}, без змін: ${report.unchanged}.`);
  // The first run finds almost every project active: only the count of those.
  const [awake, silent] = [report.activity.filter(item => item.before === 'unknown' && item.after === 'active'), report.activity.filter(item => item.before !== 'unknown' || item.after !== 'active')];
  if (awake.length) console.log(`Активність уперше встановлено: ${awake.length} — активні.`);
  for (const item of silent) console.log(`Активність · ${item.channel}: ${activityStateLabels[item.before]} → ${activityStateLabels[item.after]}${item.since ? `, останній допис ${item.since}` : ''}`);
  const marks = next.filter(channel => projectActivity(channel).outdatedMark).map(channel => channel.name);
  if (marks.length) console.log(`Позначка «неактивний» застаріла, є новіші дописи: ${marks.join(', ')}.`);
  const gone = report.noCount.filter(item => !item.title);
  if (gone.length) console.log(`Каналу за адресою немає (знайдіть нову або позначте в панелі «не працює»): ${gone.map(item => `${item.channel} · ${item.url}`).join('; ')}.`);
  if (report.noCount.length) console.log(`Без кількості підписників${noCountNote}: ${report.noCount.length}.`);
  if (report.skipped.length) console.log(`Пропущено посилань, які не ведуть на канал: ${report.skipped.length}.`);
  if (report.failed.length) console.log(`Не вдалося прочитати: ${report.failed.length}.`);

  const before = new Set(validateChannels(channels));
  const problems = validateChannels(next).filter(line => !before.has(line));
  if (problems.length) {
    console.error(`Дані не записано — нові помилки перевірки:\n${problems.map(line => `  - ${line}`).join('\n')}`);
    process.exitCode = 1;
    return;
  }
  if (values['dry-run']) console.log('Пробний запуск: файл не змінено.');
  else if (JSON.stringify(next) !== JSON.stringify(channels)) {
    const kept = await writeRefreshed(dataFile, channels, next);
    console.log('Записано src/data/channels.json.');
    if (kept.length) console.log(`Тим часом змінено в панелі, тож лишилися без нових чисел: ${kept.join(', ')}.`);
  }
  // Shown on the page of the community; a trial, some projects only or a failure of the network is not a check of the catalog.
  if (!values['dry-run'] && !only && report.read > report.failed.length) await recordRun(task, report.read);
  if (report.read === 0 && report.failed.length) process.exitCode = 1;
}
