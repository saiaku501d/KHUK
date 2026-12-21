import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  assignSlugs, clean, importChannels, mergeDuplicates, parseCover, parseCsv, parseTimestamp, slugify, splitList, splitUrls,
  urlHandle, urlKey,
} from '../scripts/lib/sheet-import.mjs';

const config = JSON.parse(readFileSync(new URL('../config/sheet-import.json', import.meta.url), 'utf8'));
const header = Object.values(config.columns).map(name => `"${name}"`).join(',');
const row = values => Object.keys(config.columns).map(field => `"${String(values[field] ?? '').replaceAll('"', '""')}"`).join(',');

test('CSV: лапки, коми й переноси рядків усередині клітинки', () => {
  assert.deepEqual(parseCsv('a,b\n"1, 2","x\ny"\n"he said ""hi""",\n'), [['a', 'b'], ['1, 2', 'x\ny'], ['he said "hi"', '']]);
  assert.deepEqual(parseCsv('\uFEFFa\r\nb'), [['a'], ['b']]);
});

test('клітинки: пробіли, списки й адреси', () => {
  assert.equal(clean('  a \n b '), 'a b');
  assert.equal(clean('   '), null);
  assert.deepEqual(splitList('Фото, Ґіф;Відео\nМеми'), ['Фото', 'Ґіф', 'Відео', 'Меми']);
  assert.deepEqual(splitUrls('https://a.com/#\nhttps://b.com  not-a-url'), ['https://a.com/#', 'https://b.com']);
});

test('адреси порівнюються без регістру, www і косої риски в кінці', () => {
  assert.equal(urlKey('https://t.me/Jolibond1488/'), urlKey('http://t.me/jolibond1488'));
  assert.equal(urlKey('https://www.instagram.com/berg.cos'), 'instagram.com/berg.cos');
  assert.equal(urlHandle('https://t.me/kutochoksonc'), 'kutochoksonc');
  assert.equal(urlHandle('https://t.me/+s31ZXv2OfVNkYjky'), '', 'запрошення — не ім’я профілю');
  assert.equal(urlHandle('https://www.youtube.com/@Bobermaa'), 'Bobermaa');
});

test('адреса сторінки: офіційна транслітерація і стилізовані літери', () => {
  assert.equal(slugify('Куточок Софійки'), 'kutochok-sofiiky');
  assert.equal(slugify('Хтивий жовтень'), 'khtyvyi-zhovten');
  assert.equal(slugify('Юлія Єрмак'), 'yuliia-yermak');
  assert.equal(slugify('Згорани'), 'zghorany');
  assert.equal(slugify('𝕿𝖍𝖊 𝕴𝖓𝖐 𝕮𝖔𝖉𝖊'), 'the-ink-code');
  assert.equal(slugify('PRO Любов'), 'pro-liubov');
  assert.equal(slugify('★★★'), '');
});

test('декоративна назва дає адресу з імені профілю; однакові адреси розводяться', () => {
  const [weird, a, b] = assignSlugs([
    { id: 'ch-1', name: 'ɐ̛̺u̗̼ʎ̪ͅʌ̦̝o̫ɹ̼͢ʎ̙s̻͘ɹo̝͘ʇ͍̗ʌ̦̱', url: 'https://t.me/euhvodhcdomv' },
    { id: 'ch-2', name: 'Арт', url: 'https://t.me/one' },
    { id: 'ch-3', name: 'Арт', url: 'https://t.me/two' },
  ]);
  assert.equal(weird.slug, 'euhvodhcdomv');
  assert.equal(a.slug, 'art');
  assert.equal(b.slug, 'art-two');
});

test('час форми — київський, з поясом', () => {
  assert.equal(parseTimestamp('14.12.2026 15:26:38'), '2026-12-14T15:26:38+02:00');
  assert.equal(parseTimestamp('05.09.2026 20:52:34'), '2026-09-05T20:52:34+03:00');
  assert.equal(parseTimestamp('вчора'), null);
});

test('обкладинка: адреса, позначка NSFW або нічого', () => {
  assert.deepEqual(parseCover('https://i.postimg.cc/x/a.png'), { cover: 'https://i.postimg.cc/x/a.png', coverNsfw: false });
  assert.deepEqual(parseCover('NSFW'), { cover: null, coverNsfw: true });
  assert.deepEqual(parseCover(''), { cover: null, coverNsfw: false });
});

test('повторні відповіді форми про одну адресу — один канал з найновішими полями', () => {
  const [merged] = mergeDuplicates([
    { id: 'a', url: 'https://t.me/Vohikemae', name: 'Вохік', category: 'Публікація', links: ['https://x.com/v'], submittedAt: '2026-09-05T20:52:34+03:00' },
    { id: 'a', url: 'https://t.me/vohikemae', name: 'Вохік', category: 'Арт', links: [], submittedAt: '2026-11-24T19:53:22+02:00' },
  ]);
  assert.equal(merged.category, 'Арт');
  assert.equal(merged.submittedAt, '2026-09-05T20:52:34+03:00');
  assert.equal(merged.updatedAt, '2026-11-24T19:53:22+02:00');
  assert.deepEqual(merged.links, ['https://x.com/v']);
});

test('імпорт: порожні рядки пропускаються, поля перекладаються в коди', () => {
  const csv = [
    header,
    row({ submittedAt: '14.12.2026 15:26:38', name: 'Куточок Софійки', url: 'https://t.me/kutochoksonc', category: 'Арт',
      subscribersBelow: '200', explicitness: 'Повністю', cover: 'NSFW', format: 'Фото', comment: 'Фурі;\n Ґеї ', verified: 'TRUE',
      level: 'Еротика', links: 'https://t.me/kutochoksonc\nhttps://linktr.ee/x\nhttps://discord.gg/y\nhttps://www.patreon.com/x' }),
    row({ verified: 'FALSE' }),
  ].join('\n');
  const channels = importChannels(csv, config);
  assert.equal(channels.length, 1);
  const [channel] = channels;
  assert.match(channel.id, /^ch-[0-9a-f]{8}$/);
  assert.equal(channel.slug, 'kutochok-sofiiky');
  assert.equal(channel.explicitness, 'full');
  assert.deepEqual(channel.categories, ['Арт'], 'категорія форми — першою в списку');
  assert.equal(channel.level, 'erotic', 'рівень — кодом');
  assert.deepEqual(channel.depicted, []);
  assert.equal(channel.coverNsfw, true);
  assert.equal(channel.verified, true);
  assert.equal(channel.comment, 'Фурі;\nҐеї');
  assert.deepEqual(channel.kinds, ['photo'], 'формат форми — видом вмісту');
  assert.equal('format' in channel, false);
  assert.deepEqual(channel.authorIds, []);
  // Links in the display order (Telegram, link hubs, …, Discord last); the main one is not repeated; the form's
  // subscriber bound belongs to the main link.
  assert.deepEqual(channel.links, [
    { platform: 'telegram', url: 'https://t.me/kutochoksonc', subscribers: { below: 200 } },
    { platform: 'linktree', url: 'https://linktr.ee/x' },
    { platform: 'patreon', url: 'https://www.patreon.com/x' },
    { platform: 'discord', url: 'https://discord.gg/y' },
  ]);
  assert.equal('url' in channel, false);
});
