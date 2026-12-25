import assert from 'node:assert/strict';
import test from 'node:test';
import { kkhuiLink, reportLines, syncAuthors } from '../scripts/lib/kkhui-sync.mjs';
import { projectFacets, withAuthorResources } from '../src/lib/authors.ts';
import { descriptionTabs } from '../src/lib/descriptions.ts';
import { validateChannels } from '../scripts/validate-data.mjs';

const now = '2026-12-22T12:00:00+02:00';
const before = '2026-12-01T10:00:00+02:00';
const author = (id, name, kkhuiDeveloper, links = []) => ({
  id, slug: id.slice(3), name, aliases: [], type: 'person', links, description: null, sourceDescriptions: [], avatar: null,
  kkhuiDeveloper, createdAt: before, updatedAt: before,
});
const project = (id, name, authorIds, urls) => ({ id, name, authorIds, links: urls.map(url => ({ platform: 'telegram', url })), sourceDescriptions: [] });
const dev = (slug, links, extra = {}) => ({
  slug, name: 'Сфен', aliases: [{ name: 'Sphenodaile', platform: 'tg' }],
  links: links.map(([url, label = 'Link', roles = ['other'], visible = true], i) => ({ id: `link-${i}`, url, label, roles, public: visible })), ...extra,
});

test('посилання KKHUI: наша платформа за адресою, https, підпис лише з уточненням у дужках, мерч — продаж, заборонене — ні', () => {
  assert.deepEqual(kkhuiLink({ url: 'http://sphenodaile.bsky.social/', label: 'BlueSky' }).link, { platform: 'bluesky', url: 'https://sphenodaile.bsky.social/' });
  assert.deepEqual(kkhuiLink({ url: 'https://x.com/a', label: 'Twitter (NSFW)' }).link, { platform: 'twitter', url: 'https://x.com/a', label: 'Twitter (NSFW)' });
  assert.equal(kkhuiLink({ url: 'https://www.redbubble.com/people/a/shop', label: 'Мерч' }).link.role, 'sales');
  assert.equal(kkhuiLink({ url: 'https://cults3d.com/en/users/A' }).link.platform, 'cults');
  assert.equal(kkhuiLink({ url: 'https://f95zone.to/threads/x.1/' }).skip, 'не за політикою посилань каталогу');
  assert.equal(kkhuiLink({ url: 'https://vk.com/a' }).skip, 'не за політикою посилань каталогу');
  assert.equal(kkhuiLink({ url: 'https://x.com/a', public: false }).skip, 'непублічне в KKHUI');
});

test('синхронізація: автор отримує нові ресурси й імена, проєктне лишається в проєкті, чуже — пропущено', () => {
  const authors = [
    { ...author('au-00000001', 'Сфен', 'sphenodaile', [{ platform: 'patreon', url: 'https://www.patreon.com/sphenodaile' }]),
      sourceDescriptions: [{ url: 'https://www.patreon.com/sphenodaile', language: 'en', observedOn: '2026-12-01', text: 'Наш текст.' }] },
    author('au-00000002', 'Інший', null, [{ platform: 'linktree', url: 'https://linktr.ee/other' }]),
    author('au-00000003', 'Зниклий', 'gone'),
  ];
  const channels = [
    project('ch-1', 'Крамничка Сфен', ['au-00000001'], ['https://t.me/sphenodaileNSFW']),
    project('ch-2', 'Чужий', [], ['https://t.me/foreign']),
    project('ch-3', 'Роад Фостер', [], ['https://t.me/RoadFoster_3dArt']),
  ];
  const developers = [
    dev('sphenodaile', [
      ['https://t.me/sphenodaileNSFW', 'Telegram', ['community']],
      ['https://www.patreon.com/sphenodaile', 'Patreon', ['support']],
      ['https://x.com/sphenodaile', 'Twitter (NSFW)'],
      ['https://sphenodaile.newgrounds.com/', 'Newgrounds', ['distribution']],
      ['https://linktr.ee/other'],
      ['https://t.me/foreign'],
      ['https://f95zone.to/threads/x.1/'],
      ['https://hidden.example.com/', 'Hidden', ['other'], false],
    ], {
      avatar: '/avatars/sphenodaile-1.jpg', type: 'studio',
      sourceDescriptions: [
        { linkId: 'link-1', language: 'en', text: 'Ours already.', observedOn: '2026-12-07' },
        { linkId: 'link-1', language: 'uk', text: 'Привіт, я Сфен.', observedOn: '2026-12-07' },
        { linkId: 'link-2', language: 'en', text: 'I live with a penguin.', observedOn: '2026-12-07' },
        { linkId: 'link-0', language: 'uk', text: 'Опис каналу проєкту.', observedOn: '2026-12-07' },
        { linkId: 'link-9', language: 'en', text: 'Unknown link.', observedOn: '2026-12-07' },
      ],
    }),
    { slug: 'road-foster', name: 'Road Foster', aliases: [], links: [{ url: 'https://t.me/RoadFoster_3dArt' }] },
  ];
  const result = syncAuthors(authors, channels, developers, { now });
  const [sfen, other, gone] = result.authors;
  // Ours first, KKHUI's after, in the order of platforms.ts; the address the project has stays with it.
  assert.deepEqual(sfen.links.map(link => link.url), [
    'https://x.com/sphenodaile', 'https://sphenodaile.newgrounds.com/', 'https://www.patreon.com/sphenodaile',
  ]);
  assert.deepEqual(sfen.aliases, ['Sphenodaile']);
  // Descriptions of the author's links only; ours for an address and language stays, the project's are not taken.
  assert.deepEqual(sfen.sourceDescriptions, [
    { url: 'https://www.patreon.com/sphenodaile', language: 'en', observedOn: '2026-12-01', text: 'Наш текст.' },
    { url: 'https://www.patreon.com/sphenodaile', language: 'uk', observedOn: '2026-12-07', text: 'Привіт, я Сфен.' },
    { url: 'https://x.com/sphenodaile', language: 'en', observedOn: '2026-12-07', text: 'I live with a penguin.' },
  ]);
  assert.equal(sfen.updatedAt, now);
  assert.equal(sfen.name, 'Сфен');
  assert.equal(other, authors[1]);
  // The project's own link keeps its address; its text from KKHUI goes to the project, without a new updatedAt.
  assert.deepEqual(result.channels[0].sourceDescriptions, [
    { url: 'https://t.me/sphenodaileNSFW', language: 'uk', observedOn: '2026-12-07', text: 'Опис каналу проєкту.' },
  ]);
  assert.equal(result.channels[1], channels[1]);
  assert.equal(gone, authors[2]);
  const [entry, missing] = result.report;
  assert.equal(entry.avatar, '/avatars/sphenodaile-1.jpg');
  assert.deepEqual(entry.skipped.map(item => item.reason), [
    'уже в проєкті «Крамничка Сфен»', 'уже в автора «Інший»', 'уже в проєкті «Чужий» іншого автора',
    'не за політикою посилань каталогу', 'непублічне в KKHUI',
  ]);
  assert.ok(missing.missing);
  assert.deepEqual(result.candidates.map(item => [item.project.name, item.developer.slug]), [['Роад Фостер', 'road-foster']]);
  const lines = reportLines(result).join('\n');
  for (const text of ['✓ «Сфен»', '+ Twitter (NSFW): https://x.com/sphenodaile', '+ інші імена: Sphenodaile',
    '✗ «Зниклий» (KKHUI: gone): такого розробника', '? Проєкт «Роад Фостер»',
    '+ опис (uk, 2026-12-07): https://www.patreon.com/sphenodaile', '! у KKHUI тип «Студія», у нас «Людина»',
    '+ опис для проєкту «Крамничка Сфен» (uk, 2026-12-07): https://t.me/sphenodaileNSFW'])
    assert.ok(lines.includes(text), text);

  // A second run adds nothing and leaves the record as it is.
  const again = syncAuthors(result.authors, result.channels, developers, { now: '2026-12-23T00:00:00+02:00' });
  assert.equal(again.authors[0], result.authors[0]);
  assert.equal(again.channels[0], result.channels[0]);
  assert.match(reportLines(again).join('\n'), /· «Сфен» \(KKHUI: sphenodaile\): нового немає/);
});

test('синхронізація на справжніх даних: результат проходить перевірку', async () => {
  const { readFile } = await import('node:fs/promises');
  const read = async file => JSON.parse(await readFile(new URL(`../src/data/${file}`, import.meta.url), 'utf8'));
  const [authors, channels] = [await read('authors.json'), await read('channels.json')];
  const developers = authors.filter(item => item.kkhuiDeveloper).map(item => ({
    slug: item.kkhuiDeveloper, name: item.name, aliases: [],
    links: [{ url: 'https://www.kickstarter.com/profile/sync-test', roles: ['support'] }, { url: 'http://sync-test.bsky.social/' }],
  }));
  const { authors: next } = syncAuthors(authors, channels, developers.slice(0, 1), { now });
  assert.deepEqual(validateChannels(channels, undefined, next).filter(line => !validateChannels(channels, undefined, authors).includes(line)), []);
});

test('ресурси автора видно на сторінках його проєктів, а дані, аудиторія й активність — лише свої', () => {
  const link = { platform: 'telegram', url: 'https://t.me/a', subscribers: { count: 300, checkedAt: '2026-12-20' }, lastPost: { date: '2026-12-19', checkedAt: '2026-12-20' } };
  const channel = { ...project('ch-1', 'Крамничка', ['au-00000001'], []), links: [link], categories: [], kinds: [], styles: [], activities: [], depicted: [], interactions: [], tags: [],
    sourceDescriptions: [{ url: link.url, language: 'uk', observedOn: '2026-12-07', text: 'Канал.' }] };
  const authors = [
    { ...author('au-00000001', 'Сфен', null, [{ platform: 'linktree', url: 'https://linktr.ee/a' }, { platform: 'youtube', url: 'https://www.youtube.com/@a', subscribers: { count: 9000, checkedAt: '2026-12-20' } }]),
      sourceDescriptions: [{ url: 'https://www.youtube.com/@a', language: 'en', observedOn: '2026-12-07', text: 'No porn here.' }] },
    author('au-00000002', 'Інший', null, [{ platform: 'patreon', url: 'https://www.patreon.com/b' }]),
  ];
  const shown = withAuthorResources(channel, authors);
  assert.deepEqual(shown.links.map(item => item.platform), ['telegram', 'linktree', 'youtube']);
  assert.deepEqual(descriptionTabs(shown).map(tab => tab.text), ['Канал.', 'No porn here.']);
  assert.equal(channel.links.length, 1, 'запис проєкту не змінено');
  const facets = projectFacets(channel, authors);
  assert.deepEqual(facets.platform, ['telegram', 'linktree', 'youtube']);
  assert.deepEqual(facets.subscribers, ['500'], 'аудиторія — самого проєкту');
  assert.equal(withAuthorResources({ ...channel, authorIds: [] }, authors).links.length, 1);
});
