import test from 'node:test';
import { existsSync } from 'node:fs';
import { linkDefaults, platformFromUrl, platformIcon, platformList, platformName } from '../src/lib/platforms.ts';
import { withCandidateLinks } from '../scripts/lib/candidates.mjs';
import { danbooruTag, shortAddress, urlKey } from '../src/lib/addresses.ts';
import { linkIssue } from '../src/lib/link-policy.ts';
import { handlesOf } from '../src/lib/search-texts.ts';
import { checkSuggestion } from '../src/lib/suggestions.ts';
import { linksFromForm } from '../scripts/lib/channel-editor.mjs';
import { withSuggestion } from '../scripts/lib/suggestions.mjs';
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
  assert.deepEqual(checkPlan('https://t.me/s/kotyky'), { kind: 'telegram', request: 'https://t.me/kotyky' });
  const post = checkPlan('https://t.me/s/kotyky/5');
  assert.deepEqual(post, { kind: 'post', request: 'https://t.me/kotyky/5?embed=1' });
  const shown = html => classify(post, { status: 200, html }).result;
  assert.deepEqual(['<div class="tgme_widget_message_text">Анкета</div>', '<div class="err_message"><div class="tgme_widget_message_error">Post not found</div></div>', 'Технічні роботи'].map(shown), ['ok', 'dead', 'unsure']);
  const table = checkPlan('https://docs.google.com/spreadsheets/d/abc/edit');
  assert.equal(classify(table, { status: 200, url: 'https://accounts.google.com/v3/signin' }).result, 'dead', 'таблицю закрито');
  assert.equal(classify(table, { status: 200, url: 'https://docs.google.com/spreadsheets/d/abc/edit' }).result, 'ok');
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

test('Danbooru: лише тег художника й завжди неофіційний ресурс', () => {
  const page = 'https://danbooru.donmai.us/posts?tags=kotyk_(artist)';
  assert.equal(danbooruTag(page), 'kotyk_(artist)');
  assert.equal(linkIssue(page), null);
  for (const wrong of ['/posts/12345', '/posts', '/posts?tags=kotyk+1girl', '/posts?tags=rating:e', '/posts?tags=-kotyk', '/'])
    assert.match(linkIssue(`https://danbooru.donmai.us${wrong}`), /лише тег художника/, wrong);
  assert.equal(linkIssue('https://example.com/posts/1'), null);
  // The query is all that tells one artist from another.
  assert.notEqual(urlKey(page), urlKey('https://danbooru.donmai.us/posts?tags=inshyi'));
  assert.equal(urlKey(page), urlKey('https://danbooru.donmai.us/posts?tags=Kotyk_(artist)&z=5'));
  assert.equal(shortAddress(page), 'danbooru.donmai.us · kotyk_(artist)');
  assert.deepEqual(handlesOf(page), ['kotyk']);

  const form = new FormData();
  form.set('link.0.url', page);
  assert.deepEqual(linksFromForm(form), [{ platform: 'danbooru', url: page, role: 'foreign' }]);
  const with_ = link => validateChannels([{ ...channel, links: [...channel.links, link] }], undefined, []);
  assert.deepEqual(with_({ platform: 'danbooru', url: page, role: 'foreign' }), []);
  assert.match(with_({ platform: 'danbooru', url: page }).join(), /завжди неофіційний/);
  assert.match(with_({ platform: 'danbooru', url: 'https://danbooru.donmai.us/posts/1', role: 'foreign' }).join(), /лише тег художника/);

  const links = { added: [{ url: page, private: true }], changed: [], removed: [] };
  assert.deepEqual(withSuggestion(channel, { changes: { links } }, { tagGroups: [] }).links.at(-1), { platform: 'danbooru', url: page, role: 'foreign' });
  assert.match(checkSuggestion({ isNew: true, changes: { name: 'Нові котики', links } }).error, /власний ресурс/);
});

test('нове посилання: роль і рівень за платформою', () => {
  assert.deepEqual(['linktree', 'carrd', 'danbooru', 'nnhentai', 'telegram', 'website'].map(linkDefaults), [{ level: 'none' }, { level: 'none' }, { role: 'foreign' }, { role: 'foreign' }, {}, {}]);
  // The panel's script fills the form in from the same list.
  assert.equal(platformList().find(item => item.key === 'linktree').level, 'none');
  assert.equal(platformList().find(item => item.key === 'danbooru').role, 'foreign');
  const suggested = level => withSuggestion({ ...channel, level }, { changes: { links: { added: [{ url: 'https://linktr.ee/kotyky' }], changed: [], removed: [] } } }, { tagGroups: [] })
    .links.find(link => link.platform === 'linktree');
  assert.deepEqual(suggested('erotic'), { platform: 'linktree', url: 'https://linktr.ee/kotyky', level: 'none' });
  assert.equal(suggested('none').level, undefined, 'як у проєкту');
  assert.equal(withCandidateLinks({ name: '', links: [] }, { name: 'Котики', links: [{ platform: 'carrd', url: 'https://kotyky.carrd.co/' }] }).links[0].level, 'none');
});

test('платформи: кожна впізнається за адресою, а її значок є серед файлів', () => {
  for (const { key, name, hosts } of platformList()) {
    for (const host of hosts) assert.equal(platformFromUrl(`https://${host}/kotyky`), key, host);
    assert.ok(name && existsSync(new URL(`../public/platform-icons/${platformIcon(key)}.svg`, import.meta.url)), key);
  }
  assert.equal(platformName('twitter'), 'Twitter');
});

test('TikTok не визначає аудиторії проєкту', () => {
  const links = [{ platform: 'telegram', url: 'https://t.me/kotyky', subscribers: { count: 500 } }, { platform: 'tiktok', url: 'https://www.tiktok.com/@kotyky', subscribers: { count: 200000 } }];
  assert.equal(primarySubscribers({ links }).count, 500);
  assert.equal(primarySubscribers({ links: links.slice(1) }), null);
  assert.deepEqual(channelFacets({ ...channel, links }).subscribers, channelFacets({ ...channel, links: links.slice(0, 1) }).subscribers);
});
