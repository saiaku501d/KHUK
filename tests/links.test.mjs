import test from 'node:test';
import assert from 'node:assert/strict';
import { projectActivity } from '../src/lib/activity.ts';
import { channelFacets, primarySubscribers } from '../src/lib/channels.ts';
import { sortName } from '../src/lib/catalog-filter.ts';
import { normalizeSearch } from '../src/lib/catalog-search.ts';
import { recordVersion, splitChannel, updateChannel } from '../scripts/lib/channel-editor.mjs';
import { editorPage, listPage } from '../scripts/lib/editor-pages.mjs';
import { checkPlan, checkTargets, classify, linkTargets, nextReport, suspectLinks } from '../scripts/lib/link-check.mjs';
import { syncTelegram } from '../scripts/sync-telegram.mjs';
import { validateChannels } from '../scripts/validate-data.mjs';

const now = '2026-12-22T15:00:00+02:00';
const dead = { since: '2026-12-01', note: 'Заблоковано' };
const channel = {
  id: 'ch-00000001', slug: 'kotyky', name: 'Котики', authorIds: [],
  links: [{ platform: 'telegram', url: 'https://t.me/kotyky', subscribers: { count: 9000 }, inactive: dead }, { platform: 'twitter', url: 'https://x.com/kotyky', subscribers: { count: 50 } }],
  categories: ['Арт'], kinds: [], origin: null, sources: null, ai: false, styles: [], selfDepicted: false,
  activities: [], explicitness: null, level: null, depicted: [], interactions: [], tags: [], comment: null, description: null, sourceDescriptions: [], cover: null, coverNsfw: false,
  verified: true, submittedAt: '2026-11-01T10:00:00+02:00', updatedAt: '2026-11-01T10:00:00+02:00',
};

test('неробоче посилання: у даних лишається, але не дає підписників, платформи й активності, і не синхронізується', async () => {
  assert.deepEqual(validateChannels([channel], undefined, []), []);
  assert.equal(primarySubscribers(channel).count, 50);
  assert.deepEqual(channelFacets(channel).platform, ['twitter']);
  assert.equal(projectActivity(channel).state, 'unknown');
  const gone = { ...channel, links: [channel.links[0]] };
  assert.deepEqual([projectActivity(gone).state, projectActivity(gone).since], ['inactive', '2026-12-01']);
  const { report } = await syncTelegram([channel], { today: '2026-12-22', fetchPage: async () => assert.fail('не читається') });
  assert.equal(report.read, 0);
  for (const inactive of [{}, { since: 'торік' }, { since: '2026-12-01', note: '' }, null])
    assert.ok(validateChannels([{ ...channel, links: [{ ...channel.links[0], inactive }] }], undefined, []).some(line => line.includes('inactive')), JSON.stringify(inactive));
});

const formOf = (record, changes) => new URLSearchParams({ id: record.id, version: recordVersion(record), name: record.name, slug: record.slug, categories: 'Арт', verified: '1',
  'link.0.url': 'https://t.me/kotyky', 'link.0.count': '9000', 'link.1.url': 'https://x.com/kotyky', 'link.1.count': '50', ...changes });
const save = (record, changes) => updateChannel([record], formOf(record, changes), { tagGroups: [], now });

test('панель: «не працює» ставиться від сьогодні, якщо дати немає, і знімається', () => {
  const mark = { 'link.0.inactive': '1', 'link.0.inactiveSince': '2026-12-01', 'link.0.inactiveNote': 'Заблоковано' };
  assert.equal(save(channel, mark).changed, false);
  assert.deepEqual(save(channel, { ...mark, 'link.0.inactiveSince': '', 'link.0.inactiveNote': '' }).channel.links[0].inactive, { since: '2026-12-22' });
  assert.equal(save(channel, { ...mark, 'link.0.inactive': '' }).channel.links[0].inactive, undefined);
  const suspects = new Map([['https://x.com/kotyky', { note: 'HTTP 404', since: '2026-12-20' }]]);
  const html = editorPage(channel, { token: 't', tagGroups: [], known: { categories: ['Арт'] }, suspects });
  assert.match(html, /name="link\.0\.inactive" value="1" checked/);
  assert.match(html, /Не відкриваються: https:\/\/x\.com\/kotyky \(HTTP 404, з 20 грудня 2026\)/);
  assert.match(listPage([channel], { view: 'suspects', suspects }), /Знайдено: 1 із 1/);
  assert.match(listPage([channel], { view: 'suspects' }), /Знайдено: 0 із 1/);
});

test('інші назви: через кому, без повторів і самої назви; порожньо — без поля; шукаються в панелі', () => {
  const named = save({ ...channel, links: channel.links }, { aliases: 'Kotyky, Коти,Kotyky, Котики' }).channel;
  assert.deepEqual(named.aliases, ['Kotyky', 'Коти']);
  assert.deepEqual(Object.keys(named).slice(0, 4), ['id', 'slug', 'name', 'aliases']);
  assert.deepEqual(validateChannels([named], undefined, []), []);
  assert.equal(Object.hasOwn(save(named, { aliases: '' }).channel, 'aliases'), false);
  assert.match(listPage([named], { query: 'коти kotyky' }), /Знайдено: 1 із 1/);
  assert.ok(validateChannels([{ ...channel, aliases: [] }], undefined, []).some(line => line.includes('aliases')));
  const split = splitChannel([named], new URLSearchParams({ id: named.id, version: recordVersion(named), move: 'https://x.com/kotyky', name: 'Інші' }), { tagGroups: [], now });
  assert.equal(split.channel.aliases, undefined, 'новому проєкту чужі назви не переходять');
});

test('назви: емоджі не впливають на порядок, оздоблені літери шукаються як звичайні', () => {
  assert.deepEqual(['✨Космічна', 'Лис', '«Арт»', '🇺🇦Берег'].toSorted((a, b) => sortName(a).localeCompare(sortName(b), 'uk')), ['«Арт»', '🇺🇦Берег', '✨Космічна', 'Лис']);
  assert.equal(sortName('🐾'), '🐾');
  assert.equal(normalizeSearch('𝕿𝖍𝖊 𝕴𝖓𝖐'), 'the ink');
});

test('перевірка посилань: що означає відповідь і що не перевіряється', () => {
  assert.deepEqual(checkPlan('https://t.me/s/kotyky/5'), { kind: 'telegram', request: 'https://t.me/kotyky' });
  assert.match(checkPlan('https://x.com/kotyky').skip, /X віддає/);
  assert.equal(checkPlan('https://discord.gg/abc').request, 'https://discord.com/api/v10/invites/abc');
  const [telegram, page] = [{ kind: 'telegram' }, { kind: 'page' }];
  assert.equal(classify(telegram, { status: 200, html: '<div class="tgme_page"><div class="tgme_page_title"><span>Котики</span></div></div>' }).result, 'ok');
  assert.equal(classify(telegram, { status: 200, html: '<div class="tgme_page"></div>' }).result, 'dead');
  assert.equal(classify(telegram, { status: 200, html: 'Технічні роботи' }).result, 'unsure');
  assert.deepEqual([200, 404, 410, 403, 429, 503].map(status => classify(page, { status }).result), ['ok', 'dead', 'dead', 'unsure', 'unsure', 'unsure']);
  assert.equal(classify(page, { error: Object.assign(new Error(), { cause: { code: 'ENOTFOUND' } }) }).result, 'dead');
  assert.equal(classify(page, { error: new Error('proxy') }).result, 'unsure');
});

test('перевірка посилань: підозра — після двох невдач поспіль; збій мережі не враховується; позначені не перевіряються', async () => {
  const site = { platform: 'website', url: 'https://kotyky.example/' };
  const targets = linkTargets([{ ...channel, links: [...channel.links, site] }], []);
  assert.deepEqual(targets.map(target => target.url), ['https://x.com/kotyky', site.url]);
  const run = status => checkTargets(targets, { gap: 0, fetcher: async () => ({ status, body: null }) });
  const first = nextReport({ links: {} }, await run(404), '2026-12-20').report;
  assert.equal(suspectLinks(first).size, 0);
  const unsure = nextReport(first, await run(503), '2026-12-21').report;
  const second = nextReport(unsure, await run(404), '2026-12-22').report;
  assert.deepEqual([...suspectLinks(second)].map(([url, { since, failures }]) => [url, since, failures]), [[site.url, '2026-12-20', 2]]);
  assert.equal(suspectLinks(nextReport(second, await run(200), '2026-12-23').report).size, 0, 'знову відкрилося');
  const many = new Map(Array.from({ length: 6 }, (_, i) => [`https://a${i}.example`, { result: 'dead' }]));
  assert.deepEqual(nextReport(second, many, '2026-12-23'), { report: second, broken: true });
});
