import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateChannels } from '../scripts/validate-data.mjs';
import { createAuthor, deleteAuthor, sharedLinks, updateAuthor } from '../scripts/lib/author-editor.mjs';
import { deleteChannel, recordVersion, splitChannel, updateChannel } from '../scripts/lib/channel-editor.mjs';
import { authorPage, deletePage, editorPage, knownValues, splitPage } from '../scripts/lib/editor-pages.mjs';
import { createPanelServer } from '../scripts/editor-panel.mjs';
import { authorProjects, authorship, projectFacets } from '../src/lib/authors.ts';
import { facetValues } from '../src/lib/facet-values.ts';
import { searchTexts } from '../src/lib/search-texts.ts';

const tagGroups = [{ id: 'theme', label: 'Тематика', tags: ['Фурі'] }];
const now = '2026-12-19T12:00:00+02:00';
const project = {
  id: 'ch-00000001', slug: 'liiol', name: 'Лійоль', authorIds: [],
  links: [
    { platform: 'telegram', url: 'https://t.me/liyeolart', subscribers: { count: 105 } },
    { platform: 'telegram', url: 'https://t.me/LiyeolUaVtuber', subscribers: { count: 86 } },
    { platform: 'carrd', url: 'https://liyeol.carrd.co/' },
    { platform: 'patreon', url: 'https://www.patreon.com/cw/Liyeol' },
  ],
  categories: ['Арт'], kinds: [], origin: null, sources: null, ai: false, styles: [], selfDepicted: false, activities: [], explicitness: null, level: 'erotic', depicted: [], interactions: [], tags: ['Фурі'],
  comment: 'Арт і VTuber', description: 'Опис каталогу.',
  sourceDescriptions: [
    { url: 'https://t.me/LiyeolUaVtuber', language: 'uk', observedOn: '2026-12-17', text: 'VTuber-канал.' },
    { url: 'https://www.patreon.com/cw/Liyeol', language: 'en', observedOn: '2026-12-17', text: 'Support my art.' },
  ],
  cover: 'https://i.postimg.cc/a.jpg', coverNsfw: false, verified: true, submittedAt: '2026-09-01T10:00:00+03:00', updatedAt: '2026-12-01T10:00:00+02:00',
};
const author = {
  id: 'au-0000000a', slug: 'liiol', name: 'Лійоль', aliases: ['Liyeol'], type: 'person', links: [], description: null,
  sourceDescriptions: [], avatar: null, kkhuiDeveloper: null, createdAt: now, updatedAt: now,
};

/** The author's form as the panel shows it, with changes. */
function authorForm(record, changes = {}) {
  const form = new URLSearchParams({ name: record.name, slug: record.slug, aliases: record.aliases.join(', '), type: record.type,
    avatar: record.avatar ?? '', kkhuiDeveloper: record.kkhuiDeveloper ?? '', description: record.description ?? '' });
  if (record.id) { form.set('id', record.id); form.set('version', recordVersion(record)); }
  record.links.forEach((link, i) => { form.set(`link.${i}.url`, link.url); form.set(`link.${i}.platform`, link.platform); });
  record.sourceDescriptions.forEach((source, i) => {
    for (const key of ['url', 'language', 'observedOn', 'text']) form.set(`source.${i}.${key}`, source[key]);
  });
  for (const [key, value] of Object.entries(changes)) form.set(key, value);
  return form;
}

test('автори: перевірка даних — поля, існуючі автори в проєктах, одна адреса в одному місці', () => {
  assert.deepEqual(validateChannels([{ ...project, authorIds: [author.id] }], tagGroups, [author]), []);
  assert.match(validateChannels([{ ...project, authorIds: ['au-ffffffff'] }], tagGroups, [author]).join('\n'), /автора «au-ffffffff» немає/);
  assert.match(validateChannels([{ ...project, authorIds: [author.id, author.id] }], tagGroups, [author]).join('\n'), /authorIds: список id авторів без повторів/);
  const twice = validateChannels([project], tagGroups, [{ ...author, links: [{ platform: 'carrd', url: 'https://liyeol.carrd.co' }] }]);
  assert.match(twice.join('\n'), /уже є в авторі «Лійоль» — одна адреса має бути в одному місці/, 'адреса порівнюється без кінцевої «/»');
  assert.match(validateChannels([], tagGroups, [author, { ...author, id: 'au-0000000a', slug: 'inshyi' }]).join('\n'), /name «.+» уже є в authors #0/);
  const broken = validateChannels([], tagGroups, [{ ...author, id: 'x', type: 'robot', aliases: [''], avatar: 'http://a.png',
    links: [{ platform: 'telegram', url: 'https://t.me/a', level: 'none' }], kkhuiDeveloper: 'Not A Slug' }]).join('\n');
  for (const text of ['au-xxxxxxxx', 'type: person, group, studio', 'aliases', 'avatar', 'рівень мають лише ресурси проєкту', 'kkhuiDeveloper'])
    assert.ok(broken.includes(text), text);
  assert.deepEqual(validateChannels([{ ...project }, { ...project, id: 'ch-00000002', slug: 'b', links: [{ platform: 'telegram', url: 'https://T.me/liyeolart/' }] }], tagGroups, [])
    .filter(line => line.includes('одна адреса')).length, 1, 'і між проєктами');
});

test('автори: створення з проєкту — автор приєднаний, спільні посилання й їхні описи переходять до нього', () => {
  assert.deepEqual(sharedLinks(project.links).map(link => link.platform), ['carrd', 'patreon'], 'Patreon і збірки — автору за замовчуванням');
  const page = authorPage(null, { token: 't', channels: [project], from: project });
  assert.match(page, /name="link\.0\.url" value="https:\/\/liyeol\.carrd\.co\/"/);
  assert.match(page, /name="link\.1\.url" value="https:\/\/www\.patreon\.com\/cw\/Liyeol"/);
  assert.match(page, /name="from" value="ch-00000001"/);
  assert.doesNotMatch(page, /aria-label="Рівень ресурсу"/, 'у посилань автора немає рівня');
  assert.match(page, /name="avatar" value="https:\/\/i\.postimg\.cc\/a\.jpg"/, 'обкладинка проєкту стає аватаром');

  const form = authorForm({ ...author, id: '', slug: '', links: sharedLinks(project.links) }, { from: project.id });
  const result = createAuthor([], [project], form, { tagGroups, now, makeId: () => 'au-0000000b' });
  assert.equal(result.author.id, 'au-0000000b');
  assert.equal(result.author.slug, 'liiol');
  assert.deepEqual(result.author.links.map(link => link.url), ['https://liyeol.carrd.co/', 'https://www.patreon.com/cw/Liyeol']);
  assert.deepEqual(result.author.sourceDescriptions.map(source => source.text), ['Support my art.']);
  const [moved] = result.channels;
  assert.deepEqual(moved.authorIds, ['au-0000000b']);
  assert.deepEqual(moved.links.map(link => link.url), ['https://t.me/liyeolart', 'https://t.me/LiyeolUaVtuber']);
  assert.deepEqual(moved.sourceDescriptions.map(source => source.text), ['VTuber-канал.']);
  assert.equal(moved.updatedAt, now);
  assert.equal(result.channelsChanged, true);
  assert.deepEqual(validateChannels(result.channels, tagGroups, result.authors), []);
  assert.deepEqual(authorProjects(result.author, result.channels).map(item => item.name), ['Лійоль']);

  assert.throws(() => createAuthor([], [project], authorForm({ ...author, id: '', links: project.links }, { from: project.id }), { tagGroups, now }),
    /не лишиться жодного посилання/);
  assert.throws(() => createAuthor([], [project], authorForm({ ...author, id: '', links: [project.links[2]] }), { tagGroups, now }),
    error => error.problems.some(line => line.includes('одна адреса')), 'чужий проєкт посилання не віддає');
});

test('автори: зміна, незмінена форма нічого не пише, видалення лише без проєктів', () => {
  const channels = [{ ...project, authorIds: [author.id] }];
  const same = updateAuthor([author], channels, authorForm(author), { tagGroups, now: '2026-12-20T10:00:00+02:00' });
  assert.equal(same.changed, false);
  const renamed = updateAuthor([author], channels, authorForm(author, { aliases: 'Liyeol, Лійолька', type: 'group' }), { tagGroups, now });
  assert.deepEqual(renamed.author.aliases, ['Liyeol', 'Лійолька']);
  assert.equal(renamed.author.type, 'group');
  assert.equal(renamed.channelsChanged, false);
  // A link of the author's own project typed into the author's form moves there.
  const grown = updateAuthor([author], channels, authorForm(author, { 'link.0.url': 'https://www.patreon.com/cw/Liyeol' }), { tagGroups, now });
  assert.equal(grown.channelsChanged, true);
  assert.equal(grown.channels[0].links.some(link => link.platform === 'patreon'), false);
  assert.throws(() => updateAuthor([author], channels, authorForm({ ...author, name: 'Інше' }), { tagGroups, now }), /Запис змінився/);

  assert.throws(() => deleteAuthor([author], channels, authorForm(author)), /відʼєднайте автора від проєктів: «Лійоль»/);
  assert.deepEqual(deleteAuthor([author], [project], authorForm(author)).authors, []);
});

test('проєкт: автори у формі, винесення частини посилань в окремий проєкт', () => {
  const channels = [{ ...project, authorIds: [author.id] }];
  const html = editorPage(channels[0], { token: 't', tagGroups, known: knownValues(channels), authors: [author, { ...author, id: 'au-0000000c', name: 'Інший' }] });
  assert.match(html, /name="authorIds" value="au-0000000a" checked/);
  assert.match(html, /<option value="au-0000000c">Інший<\/option>/);
  assert.match(html, /href="\/authors\/new\?from=ch-00000001"/);
  assert.match(html, /href="\/split\?id=ch-00000001"/);

  const form = new URLSearchParams({ id: project.id, version: recordVersion(channels[0]), name: 'Лійоль — VTuber', move: 'https://t.me/LiyeolUaVtuber' });
  assert.match(splitPage(channels[0], { token: 't' }), /name="move" value="https:\/\/t\.me\/LiyeolUaVtuber"/);
  const { list, channel: created, original } = splitChannel(channels, form, { tagGroups, authors: [author], now });
  assert.equal(list.length, 2);
  assert.equal(created.slug, 'liiol-vtuber');
  assert.match(created.id, /^ch-[0-9a-f]{8}$/);
  assert.deepEqual(created.links.map(link => link.url), ['https://t.me/LiyeolUaVtuber']);
  assert.deepEqual(created.sourceDescriptions.map(source => source.text), ['VTuber-канал.']);
  assert.deepEqual(created.authorIds, [author.id], 'автори — ті самі');
  assert.deepEqual([created.categories, created.level, created.tags], [project.categories, project.level, project.tags]);
  assert.deepEqual([created.description, created.comment], [null, null]);
  assert.deepEqual([created.cover, created.coverNsfw], [project.cover, project.coverNsfw], 'обкладинка переходить разом з проєктом');
  assert.equal(created.submittedAt, project.submittedAt);
  assert.deepEqual(Object.keys(created), Object.keys(project));
  assert.equal(original.links.length, 3);
  assert.equal(original.sourceDescriptions.length, 1);
  assert.equal(original.updatedAt, now);
  assert.deepEqual(validateChannels(list, tagGroups, [author]), []);

  assert.throws(() => splitChannel(channels, new URLSearchParams({ id: project.id, version: recordVersion(channels[0]), name: 'Усе' }), { tagGroups, now }), /Позначте посилання/);
  const all = new URLSearchParams({ id: project.id, version: recordVersion(channels[0]), name: 'Усе' });
  for (const link of project.links) all.append('move', link.url);
  assert.throws(() => splitChannel(channels, all, { tagGroups, now }), /хоча б одне посилання/);

  // Detaching an author is unticking it; adding one is the select.
  const detach = updateChannel(channels, formOfProject(channels[0], []), { tagGroups, authors: [author], now });
  assert.deepEqual(detach.channel.authorIds, []);
  const attach = updateChannel([project], formOfProject(project, [], author.id), { tagGroups, authors: [author], now });
  assert.deepEqual(attach.channel.authorIds, [author.id]);
});

/** A project's form untouched except for its authors. */
function formOfProject(record, authorIds, authorAdd = '') {
  const form = new URLSearchParams({ id: record.id, version: recordVersion(record), name: record.name, slug: record.slug, level: record.level ?? '',
    explicitness: record.explicitness ?? '', comment: record.comment ?? '', description: record.description ?? '', cover: '', authorAdd });
  if (record.verified) form.set('verified', '1');
  if (record.coverNsfw) form.set('coverNsfw', '1');
  for (const name of ['categories', 'tags']) for (const value of record[name]) form.append(name, value);
  for (const id of authorIds) form.append('authorIds', id);
  record.links.forEach((link, i) => {
    form.set(`link.${i}.url`, link.url);
    form.set(`link.${i}.count`, String(link.subscribers?.count ?? ''));
  });
  record.sourceDescriptions.forEach((source, i) => {
    for (const key of ['url', 'language', 'observedOn', 'text']) form.set(`source.${i}.${key}`, source[key]);
  });
  return form;
}

test('панель: автори через сервер — створення з проєкту записує обидва файли', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-authors-'));
  const dataFile = join(dir, 'channels.json');
  const tagsFile = join(dir, 'tags.json');
  await writeFile(dataFile, `${JSON.stringify([project], null, 2)}\n`);
  await writeFile(tagsFile, JSON.stringify(tagGroups));
  const server = createPanelServer({ dataFile, tagsFile });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.match(await (await fetch(`${base}/authors`)).text(), /Авторів ще немає/, 'файла авторів ще немає — порожній список');
    const page = await (await fetch(`${base}/authors/new?from=${project.id}`)).text();
    const token = /name="token" value="([0-9a-f]+)"/.exec(page)[1];
    const form = authorForm({ ...author, id: '', slug: '', links: sharedLinks(project.links) }, { from: project.id, token });
    const saved = await fetch(`${base}/authors/new`, { method: 'POST', redirect: 'manual', body: form,
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base } });
    assert.equal(saved.status, 303);
    assert.match(decodeURIComponent(saved.headers.get('location').replaceAll('+', ' ')), /^\/author\?id=au-[0-9a-f]{8}&notice=Автора додано\. Спільні посилання перенесено/);
    const authors = JSON.parse(await readFile(join(dir, 'authors.json'), 'utf8'));
    const channels = JSON.parse(await readFile(dataFile, 'utf8'));
    assert.equal(authors.length, 1);
    assert.deepEqual(channels[0].authorIds, [authors[0].id]);
    assert.equal(channels[0].links.length, 2);
    assert.match(await (await fetch(`${base}/authors`)).text(), /Лійоль/);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test('проєкт: видалення — з підтвердженням, за бажанням з перенесенням посилань в інший проєкт', () => {
  const channels = [{ ...project, authorIds: [author.id] }];
  const split = splitChannel(channels, new URLSearchParams({ id: project.id, version: recordVersion(channels[0]), name: 'Лійоль — VTuber',
    move: 'https://t.me/LiyeolUaVtuber' }), { tagGroups, authors: [author], now });
  const vtuber = split.channel;
  const form = (changes = {}) => new URLSearchParams({ id: vtuber.id, version: recordVersion(vtuber), confirm: '1', ...changes });

  const page = deletePage(vtuber, split.list, { token: 't' });
  assert.match(page, /<optgroup label="Того самого автора"><option value="ch-00000001">Лійоль<\/option><\/optgroup>/, 'спершу проєкти того самого автора');
  assert.match(page, /name="confirm" value="1" required/);
  assert.match(editorPage(vtuber, { token: 't', tagGroups, known: knownValues(split.list), authors: [author] }), new RegExp(`href="/delete\\?id=${vtuber.id}"`));

  assert.throws(() => deleteChannel(split.list, form({ confirm: '' }), { tagGroups, authors: [author], now }), /Підтвердьте видалення/);
  assert.throws(() => deleteChannel(split.list, form({ version: 'old' }), { tagGroups, authors: [author], now }), /Запис змінився/);
  assert.throws(() => deleteChannel(split.list, form({ moveTo: 'ch-ffffffff' }), { tagGroups, authors: [author], now }), /не знайдено/);

  const gone = deleteChannel(split.list, form(), { tagGroups, authors: [author], now });
  assert.deepEqual(gone.list.map(item => item.name), ['Лійоль']);
  assert.equal(gone.target, null);
  assert.equal(gone.list[0].links.length, 3, 'посилання видалено разом із проєктом');

  // Undoing the split: the links and their descriptions go back.
  const back = deleteChannel(split.list, form({ moveTo: project.id }), { tagGroups, authors: [author], now });
  assert.equal(back.list.length, 1);
  assert.deepEqual(back.target.links.map(link => link.url), project.links.map(link => link.url), 'у порядку платформ');
  assert.deepEqual(back.target.sourceDescriptions.map(source => source.text).toSorted(), project.sourceDescriptions.map(source => source.text).toSorted());
  assert.equal(back.target.updatedAt, now);
  assert.deepEqual(validateChannels(back.list, tagGroups, [author]), []);

  // A resource level must stay milder than the receiving project's level, else it goes.
  const levelled = { ...vtuber, links: [{ ...vtuber.links[0], level: 'erotic' }], level: 'explicit' };
  const list = split.list.with(1, levelled);
  const softer = deleteChannel(list, new URLSearchParams({ id: vtuber.id, version: recordVersion(levelled), confirm: '1', moveTo: project.id }), { tagGroups, now });
  assert.equal(softer.target.links.find(link => link.url === 'https://t.me/LiyeolUaVtuber').level, undefined, 'рівень, що збігається з проєктом, прибрано');
});

test('панель: видалення проєкту через сервер', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-delete-'));
  const dataFile = join(dir, 'channels.json');
  const tagsFile = join(dir, 'tags.json');
  const other = { ...project, id: 'ch-00000002', slug: 'inshyi', name: 'Інший', links: [{ platform: 'telegram', url: 'https://t.me/inshyi' }], sourceDescriptions: [] };
  await writeFile(dataFile, `${JSON.stringify([project, other], null, 2)}\n`);
  await writeFile(tagsFile, JSON.stringify(tagGroups));
  const server = createPanelServer({ dataFile, tagsFile });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = body => fetch(`${base}/delete`, { method: 'POST', redirect: 'manual', body,
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base } });
  try {
    const page = await (await fetch(`${base}/delete?id=${other.id}`)).text();
    const token = /name="token" value="([0-9a-f]+)"/.exec(page)[1];
    const unconfirmed = await post(new URLSearchParams({ token, id: other.id, version: recordVersion(other) }));
    assert.equal(unconfirmed.status, 422);
    assert.match(await unconfirmed.text(), /Підтвердьте видалення/);
    const deleted = await post(new URLSearchParams({ token, id: other.id, version: recordVersion(other), confirm: '1', moveTo: project.id }));
    assert.equal(deleted.status, 303);
    assert.match(decodeURIComponent(deleted.headers.get('location').replaceAll('+', ' ')), /^\/channel\?id=ch-00000001&notice=Проєкт «Інший» видалено, його посилання перенесено сюди\./);
    const channels = JSON.parse(await readFile(dataFile, 'utf8'));
    assert.deepEqual(channels.map(item => item.id), [project.id]);
    assert.ok(channels[0].links.some(link => link.url === 'https://t.me/inshyi'));
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test('автори на сайті: авторство на сторінці, фільтр — лише для кількох проєктів, пошук за іменем', () => {
  const many = { ...author, name: 'Кілька' };
  const single = { ...author, id: 'au-00000009', name: 'Kotyk', aliases: ['Котик'] };
  const [first, second, own, other] = [
    { ...project, authorIds: [many.id] }, { ...project, id: 'ch-00000002', name: 'Другий', authorIds: [many.id] },
    { ...project, id: 'ch-00000003', name: 'Котик', authorIds: [single.id] }, { ...project, id: 'ch-00000004', name: 'Крамничка', authorIds: [single.id] },
  ];
  const authors = [many, single];
  assert.deepEqual(authorship(first, authors, [first, second, own]), [{ name: 'Кілька', count: 2 }]);
  assert.deepEqual(authorship(own, authors, [first, second, own]), [], 'імʼя повторює назву єдиного проєкту');
  assert.deepEqual(authorship(other, authors, [other]), [{ name: 'Kotyk', count: 1 }]);
  assert.deepEqual(authorship(own, authors, [own, other]), [{ name: 'Kotyk', count: 2 }], 'є й інші проєкти');
  assert.deepEqual(authorship(project, authors, [project]), []);
  const facets = [first, second, own].map(item => projectFacets(item, authors));
  assert.deepEqual(facets.map(item => item.author), [['Кілька'], ['Кілька'], ['Kotyk']]);
  assert.deepEqual(facetValues('author', facets, []).map(item => [item.value, item.count]), [['Кілька', 2]]);
  assert.match(searchTexts(first, [], ['Кілька']).names, /Кілька/);
});
