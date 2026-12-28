// Whether the links of projects and authors still open (npm run check:links), as in KKHUI. A check only reports: a
// link is suspected after failing on several runs in a row, and the moderator marks it «не працює» in the panel —
// the channel may simply have a new address. The state between runs is in data/reports/link-check.json, not in git.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { telegramPost } from '../../src/lib/addresses.ts';
import { parseTelegramPage, telegramTarget } from './telegram.mjs';

export const linkReportFile = fileURLToPath(new URL('../../data/reports/link-check.json', import.meta.url));
/** Runs in a row a link must fail on: one failure is often a site's bad moment. */
export const deadAfter = 2;

const hostOf = url => URL.parse(url)?.hostname.replace(/^www\./, '').toLowerCase() ?? '';

/** Sites that answer the same for a missing page, or only after signing in: nothing can be told about them. */
const unverifiable = [
  [/^(x|twitter)\.com$/, 'X віддає сторінку й для неіснуючих профілів'],
  [/(^|\.)instagram\.com$/, 'Instagram вимагає входу'],
  [/^bsky\.app$/, 'Bluesky віддає сторінку й для неіснуючих профілів'],
  [/(^|\.)facebook\.com$/, 'Facebook вимагає входу'],
  [/(^|\.)tiktok\.com$/, 'TikTok віддає сторінку й для неіснуючих профілів'],
  [/^onlyfans\.com$/, 'OnlyFans віддає сторінку й для неіснуючих профілів'],
];

/** How a link is checked: skipped (with why), by its t.me page, through Discord's API for an invite, or by opening it. */
export function checkPlan(url) {
  const post = telegramPost(url);
  if (post) return { kind: 'post', request: `${post}?embed=1` };
  const telegram = telegramTarget(url);
  if (telegram) return { kind: 'telegram', request: telegram.page };
  const host = hostOf(url);
  if (host === 't.me' || host === 'telegram.me') return { skip: 'Не канал і не група Telegram' };
  const rule = unverifiable.find(([pattern]) => pattern.test(host));
  if (rule) return { skip: rule[1] };
  const path = URL.parse(url)?.pathname ?? '';
  const invite = host === 'discord.gg' ? path.split('/')[1] : host === 'discord.com' && path.startsWith('/invite/') ? path.split('/')[2] : null;
  if (invite) return { kind: 'discord', request: `https://discord.com/api/v10/invites/${encodeURIComponent(invite)}` };
  return { kind: 'page', request: url };
}

/** Pages of Google that are closed or taken away send to signing in, with a good answer. */
const signIn = url => hostOf(url) === 'accounts.google.com';

/** What an answer says: ok, dead (the page is gone) or unsure (403, 429, 5xx, a timeout: the site did not let us know). */
export function classify(plan, { status, html = '', url = '', error }) {
  if (error) {
    if ((error.code ?? error.cause?.code) === 'ENOTFOUND') return { result: 'dead', note: 'Домену не існує' };
    return { result: 'unsure', note: error.name === 'TimeoutError' ? 'Сайт не відповів вчасно' : 'Помилка зʼєднання' };
  }
  if (status === 404 || status === 410) return { result: 'dead', note: plan.kind === 'discord' ? 'Запрошення Discord недійсне' : `HTTP ${status}` };
  if (status < 200 || status >= 400) return { result: 'unsure', note: `HTTP ${status}` };
  if (signIn(url)) return { result: 'dead', note: 'Google просить увійти: доступ закрито' };
  if (plan.kind === 'post') {
    if (/Post not found|Channel with username/.test(html)) return { result: 'dead', note: 'Допису немає: його чи канал видалено' };
    return /tgme_widget_message_(text|date)/.test(html) && !/err_message/.test(html) ? { result: 'ok' } : { result: 'unsure', note: 'Telegram не показує допису без входу' };
  }
  // t.me answers for any name; a page of nobody has no title. Without its usual markup it is not that page at all.
  if (plan.kind === 'telegram' && !parseTelegramPage(html).title)
    return /tgme_page/.test(html) ? { result: 'dead', note: 'Telegram не знає такого каналу: назву змінено, канал видалено чи заблоковано' }
      : { result: 'unsure', note: 'Незвична відповідь Telegram' };
  return { result: 'ok' };
}

export async function checkUrl(plan, { fetcher = fetch, timeout = 15000 } = {}) {
  try {
    const response = await fetcher(plan.request, {
      redirect: 'follow', signal: AbortSignal.timeout(timeout),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LinkCheck/1.0)', 'Accept-Language': 'en' },
    });
    if (['telegram', 'post'].includes(plan.kind)) return classify(plan, { status: response.status, html: await response.text() });
    await response.body?.cancel().catch(() => {});
    return classify(plan, { status: response.status, url: response.url });
  } catch (error) {
    return classify(plan, { error });
  }
}

/** The links not yet marked «не працює», each with its project or author. */
export function linkTargets(channels, authors) {
  const of = (kind, list) => list.flatMap(record => record.links.filter(link => !link.inactive).map(link => ({ url: link.url, kind, id: record.id, name: record.name })));
  const commissions = channels.filter(record => record.commissionsUrl).map(record => ({ url: record.commissionsUrl, kind: 'channel', id: record.id, name: `${record.name} (умови замовлення)` }));
  return [...of('channel', channels), ...commissions, ...of('author', authors)];
}

/** Checks the targets: one request at a time per site with a pause, a few sites at once. */
export async function checkTargets(targets, { fetcher = fetch, gap = 500, sites = 4, onResult = () => {} } = {}) {
  const results = new Map();
  const byHost = new Map();
  for (const target of targets) {
    const plan = checkPlan(target.url);
    if (plan.skip) { results.set(target.url, { result: 'skipped', note: plan.skip }); continue; }
    const host = hostOf(plan.request);
    byHost.set(host, [...(byHost.get(host) ?? []), { target, plan }]);
  }
  const queues = [...byHost.values()];
  async function worker() {
    for (let queue = queues.shift(); queue; queue = queues.shift()) {
      for (const [index, { target, plan }] of queue.entries()) {
        if (index && gap) await new Promise(done => setTimeout(done, gap));
        const outcome = await checkUrl(plan, { fetcher });
        results.set(target.url, outcome);
        onResult(target, outcome);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(sites, queues.length) }, worker));
  return results;
}

/**
 * The state after a run. When too many links fail at once it is the network of this machine, not the sites: `broken`
 * is true and the state stays as it was. Links no longer in the data leave it.
 */
export function nextReport(previous, results, today, { share = 0.3, minimum = 5 } = {}) {
  const checked = [...results.values()].filter(outcome => outcome.result !== 'skipped');
  const dead = checked.filter(outcome => outcome.result === 'dead').length;
  if (dead >= minimum && dead > checked.length * share) return { report: previous, broken: true };
  const links = {};
  for (const [url, { result, note }] of results) {
    const before = previous.links?.[url];
    // An unsure answer neither confirms nor clears a failure seen before.
    if (result === 'unsure' && before?.result === 'dead') { links[url] = before; continue; }
    links[url] = { result, ...(note ? { note } : {}), ...(result === 'dead'
      ? { failures: (before?.failures ?? 0) + 1, since: before?.since ?? today } : {}) };
  }
  return { report: { checkedAt: today, links }, broken: false };
}

/** The links to look at by hand: address → what is wrong and since when. */
export const suspectLinks = report => new Map(Object.entries(report.links ?? {})
  .filter(([, entry]) => entry.result === 'dead' && entry.failures >= deadAfter));

/** The state of the last run; none yet, or a broken file, is an empty one: the next run makes it again. */
export async function readLinkReport(file = linkReportFile) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return { links: {} };
  }
}

export async function writeLinkReport(report, file = linkReportFile) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(report, null, 2)}\n`);
}
