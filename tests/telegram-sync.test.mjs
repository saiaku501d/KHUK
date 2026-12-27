import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTelegram, htmlText, parseLastPost, parseTelegramPage, postsPage, telegramTarget } from '../scripts/lib/telegram.mjs';
import { syncTelegram } from '../scripts/sync-telegram.mjs';
import { validateChannels } from '../scripts/validate-data.mjs';

// The blocks of t.me pages as Telegram writes them (December 2026), with made-up content.
const page = ({ title = 'Котики | 18+', extra, description }) => `<!DOCTYPE html><html><body><div class="tgme_page">
<div class="tgme_page_title" dir="auto">
  <span dir="auto">${title}</span>
</div>
${extra === undefined ? '' : `<div class="tgme_page_extra">${extra}</div>`}
${description === undefined ? '' : `<div class="tgme_page_description" dir="auto">${description}</div>`}
<div class="tgme_page_action"><a class="tgme_action_button_new" href="tg://resolve?domain=kotyky">View in Telegram</a></div>
</div></body></html>`;
const missing = `<div class="tgme_page"><div class="tgme_page_description">
  If you have <strong>Telegram</strong>, you can contact <a class="tgme_username_link" href="tg://resolve?domain=nikhto">@nikhto</a> right away.
</div></div>`;

test('telegram: адреса сторінки для публічного каналу, допису, t.me/s/ і запрошення; решта — ні', () => {
  assert.deepEqual(telegramTarget('https://t.me/Kotyky/'), { kind: 'public', name: 'Kotyky', page: 'https://t.me/Kotyky' });
  assert.equal(telegramTarget('https://t.me/s/kotyky').page, 'https://t.me/kotyky');
  assert.equal(telegramTarget('https://t.me/kotyky/123?single').page, 'https://t.me/kotyky');
  assert.equal(telegramTarget('http://telegram.me/@kotyky').page, 'https://t.me/kotyky');
  assert.deepEqual(telegramTarget('https://t.me/+AbC-12_x'), { kind: 'invite', page: 'https://t.me/+AbC-12_x' });
  assert.equal(telegramTarget('https://t.me/joinchat/AbC12').page, 'https://t.me/joinchat/AbC12');
  for (const url of ['https://t.me/c/123/45', 'https://t.me/addstickers/kotyky', 'https://t.me/a', 'https://x.com/kotyky', 'не адреса'])
    assert.equal(telegramTarget(url), null, url);
});

test('telegram: з сторінки — назва, підписники каналу чи учасники групи, опис з рядками', () => {
  assert.deepEqual(parseTelegramPage(page({ extra: '9 687 896 subscribers', description: 'Прайс: https://x.example<br/>Ще &amp; ще &#127800; <a href="https://x">тут</a>' })), {
    title: 'Котики | 18+', kind: 'channel', count: 9687896, description: 'Прайс: https://x.example\nЩе & ще 🌸 тут', image: null,
  });
  assert.deepEqual(parseTelegramPage(page({ extra: '1 subscriber' })), { title: 'Котики | 18+', kind: 'channel', count: 1, description: null, image: null });
  assert.equal(parseTelegramPage(page({ extra: '776 members, 93 online' })).count, 776);
  assert.equal(parseTelegramPage(page({ extra: '776 members, 93 online' })).kind, 'group');
  assert.equal(parseTelegramPage(page({ extra: '12\u00a0345 subscribers' })).count, 12345);
  assert.equal(parseTelegramPage(page({ extra: '@kotyky' })).count, null, 'людина чи бот');
  assert.deepEqual(parseTelegramPage(missing), { title: null, kind: null, count: null, description: null, image: null }, 'назви ніхто не має');
  const photo = '<div class="tgme_page_photo"><img class="tgme_page_photo_image" src="https://cdn4.telesco.pe/file/Ab-c_1.jpg?x=1&amp;y=2"></div>';
  assert.equal(parseTelegramPage(page({ extra: '5 subscribers' }) + photo).image, 'https://cdn4.telesco.pe/file/Ab-c_1.jpg?x=1&y=2');
  // Without an avatar (or when Telegram hides it) the page has a generated placeholder with the initials.
  const initials = '<img class="tgme_page_photo_image" src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4%3D">';
  assert.equal(parseTelegramPage(page({ extra: '5 subscribers' }) + initials).image, null);
  assert.equal(htmlText('a&nbsp;b &lt;i&gt; &unknown;'), 'a b <i> &unknown;');
});

const channel = {
  id: 'ch-00000001', slug: 'kotyky', name: 'Котики', authorIds: [],
  links: [{ platform: 'telegram', url: 'https://t.me/kotyky', subscribers: { below: 500 } }, { platform: 'telegram', url: 'https://t.me/+AbC12' }],
  categories: ['Арт'], kinds: [], origin: null, sources: null, ai: false, styles: [], selfDepicted: false, activities: [], explicitness: null, level: null, depicted: [], interactions: [], tags: [], comment: null,
  description: null, sourceDescriptions: [], cover: null, coverNsfw: false, verified: true,
  submittedAt: '2026-11-01T10:00:00+02:00', updatedAt: '2026-11-01T10:00:00+02:00',
};

test('telegram: число стає на своє посилання з датою, межу з форми воно замінює; опис замінюється лише зміненим', () => {
  const read = { count: 412, description: 'Тут живуть котики й їхні історії.' };
  const first = applyTelegram(channel, 'https://t.me/kotyky', read, { today: '2026-12-17' });
  assert.deepEqual(first.channel.links[0].subscribers, { count: 412, checkedAt: '2026-12-17' });
  assert.equal(first.channel.links[1], channel.links[1]);
  assert.deepEqual(first.channel.sourceDescriptions, [{ url: 'https://t.me/kotyky', language: 'uk', observedOn: '2026-12-17', text: 'Тут живуть котики й їхні історії.' }]);
  assert.equal(first.channel.updatedAt, channel.updatedAt, 'updatedAt не змінюється');
  assert.deepEqual(first.changes.map(change => change.field), ['subscribers', 'description']);

  const again = applyTelegram(first.channel, 'https://t.me/kotyky', read, { today: '2026-12-24' });
  assert.equal(again.channel.links[0].subscribers.checkedAt, '2026-12-24', 'дата перевірки — щоразу нова');
  assert.equal(again.channel.sourceDescriptions[0].observedOn, '2026-12-17', 'той самий текст — та сама дата');
  assert.deepEqual(again.changes, []);

  const renamed = applyTelegram(first.channel, 'https://t.me/kotyky', { count: 413, description: 'Cats live here.' }, { today: '2026-12-24' });
  assert.deepEqual(renamed.channel.sourceDescriptions, [{ url: 'https://t.me/kotyky', language: 'en', observedOn: '2026-12-24', text: 'Cats live here.' }]);
  const numbersOnly = applyTelegram(channel, 'https://t.me/kotyky', read, { today: '2026-12-17', descriptions: false });
  assert.deepEqual(numbersOnly.channel.sourceDescriptions, []);
  const nothing = applyTelegram(channel, 'https://t.me/kotyky', { count: null, description: null }, { today: '2026-12-17' });
  assert.deepEqual(nothing.channel.links, channel.links);
});

test('telegram: обхід усіх посилань — звіт про змінені, без числа й недоступні; дані проходять перевірку', async () => {
  const other = { ...channel, id: 'ch-00000002', slug: 'inshi', name: 'Інші', links: [
    { platform: 'telegram', url: 'https://t.me/nikhto' }, { platform: 'telegram', url: 'https://t.me/c/1/2' }, { platform: 'patreon', url: 'https://www.patreon.com/inshi' },
  ] };
  const pages = {
    'https://t.me/kotyky': page({ extra: '412 subscribers', description: 'Тут живуть котики й їхні історії.' }),
    'https://t.me/+AbC12': page({ extra: '117 subscribers' }),
    'https://t.me/nikhto': missing,
  };
  const asked = [];
  const fetchPage = async url => {
    asked.push(url);
    if (url === 'https://t.me/+AbC12' && asked.filter(item => item === url).length === 1) throw new Error('HTTP 500');
    return pages[url];
  };
  const { channels: next, report } = await syncTelegram([channel, other], { fetchPage, today: '2026-12-17' });
  assert.deepEqual(asked, ['https://t.me/kotyky', 'https://t.me/s/kotyky', 'https://t.me/+AbC12', 'https://t.me/nikhto', 'https://t.me/s/nikhto'], 'patreon і t.me/c/ не читаються, у запрошень дописів не видно');
  assert.equal(report.read, 2);
  assert.deepEqual(report.changed.map(item => item.url), ['https://t.me/kotyky']);
  assert.deepEqual(report.failed, [{ channel: 'Котики', url: 'https://t.me/+AbC12', reason: 'HTTP 500' }]);
  assert.deepEqual(report.noCount.map(item => item.url), ['https://t.me/nikhto']);
  assert.deepEqual(report.skipped.map(item => item.url), ['https://t.me/c/1/2']);
  assert.equal(next[0].links[0].subscribers.count, 412);
  assert.equal(next[1], other, 'канал без прочитаних чисел лишається тим самим');
  assert.deepEqual(validateChannels(next), []);

  const only = await syncTelegram([channel, other], { fetchPage: async url => pages[url], today: '2026-12-17', only: new Set(['inshi']) });
  assert.equal(only.channels[0], channel);
});

const post = (time, kind = 'text_not_supported_wrap js-widget_message') => `<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message ${kind}" data-post="kotyky/1">
<div class="tgme_widget_message_text js-message_text" dir="auto">Няв</div><time datetime="2030-01-01T00:00:00+00:00">чуже</time>
<a class="tgme_widget_message_date" href="https://t.me/kotyky/1"><time datetime="${time}" class="time">10:00</time></a></div></div>`;

test('telegram: останній допис — найновіший зі сторінки дописів, без службових; закритий канал — нічого', () => {
  assert.equal(postsPage(telegramTarget('https://t.me/kotyky/5')), 'https://t.me/s/kotyky');
  assert.equal(postsPage(telegramTarget('https://t.me/+AbC12')), null);
  const feed = post('2026-08-13T10:00:00+00:00') + post('2026-08-01T10:00:00+00:00') + post('2026-12-20T10:00:00+00:00', 'service_message js-widget_message');
  assert.equal(parseLastPost(feed), '2026-08-13T10:00:00+00:00');
  assert.equal(parseLastPost(page({ extra: '412 subscribers' })), null);
  assert.equal(parseLastPost(undefined), null);
});

test('telegram: дата допису стає на посилання за Києвом; коли дописів не видно, лишається попередня', async () => {
  const typed = { ...channel, links: [{ ...channel.links[0], lastPost: { date: '2026-05-01', checkedAt: '2026-12-01' } }] };
  const run = posts => syncTelegram([typed], { today: '2026-12-22', fetchPage: async url => {
    if (!url.includes('/s/')) return page({ extra: '412 subscribers' });
    if (posts instanceof Error) throw posts;
    return posts;
  } });
  const seen = await run(post('2026-12-20T22:30:00+00:00'));
  assert.deepEqual(seen.channels[0].links[0].lastPost, { date: '2026-12-21', checkedAt: '2026-12-22' });
  assert.equal(seen.channels[0].updatedAt, channel.updatedAt);
  assert.deepEqual(seen.report.activity, [{ channel: 'Котики', before: 'inactive', after: 'active', since: '2026-12-21' }]);
  assert.deepEqual(validateChannels(seen.channels), []);

  const closed = await run(page({ extra: '412 subscribers' }));
  assert.deepEqual(closed.channels[0].links[0].lastPost, typed.links[0].lastPost);
  assert.deepEqual(closed.report.activity, []);

  const broken = await run(new Error('HTTP 500'));
  assert.equal(broken.channels[0].links[0].subscribers.count, 412, 'решта сторінки не губиться');
  assert.deepEqual(broken.report.failed.map(item => item.reason), ['дописи: HTTP 500']);
});

test('синхронізація: допис-посилання не отримує чисел каналу', async () => {
  const project = { name: 'Анкета', slug: 'anketa', links: [{ platform: 'telegram', url: 'https://t.me/kotyky/15' }], sourceDescriptions: [] };
  const { channels: [next], report } = await syncTelegram([project], { fetchPage: async () => assert.fail('читати нічого'), today: '2026-12-27' });
  assert.deepEqual(next.links, project.links);
  assert.deepEqual([report.read, report.skipped.length], [0, 1]);
});
