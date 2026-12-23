import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYoutubeResponse, youtubePage, youtubeRequest, youtubeTarget } from '../scripts/lib/youtube.mjs';
import { syncYoutube } from '../scripts/sync-youtube.mjs';
import { validateChannels } from '../scripts/validate-data.mjs';

test('youtube: канал за @назвою, id, старим іменем чи власною адресою; відео й youtu.be — ні', () => {
  assert.deepEqual(youtubeTarget('https://www.youtube.com/@Bobermaa'), { by: 'forHandle', value: '@Bobermaa' });
  assert.deepEqual(youtubeTarget('https://m.youtube.com/@kotyky/videos?view=0'), { by: 'forHandle', value: '@kotyky' });
  assert.deepEqual(youtubeTarget('https://youtube.com/%40%D0%BA%D0%BE%D1%82%D0%B8%D0%BA%D0%B8'), { by: 'forHandle', value: '@котики' });
  assert.deepEqual(youtubeTarget('https://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw'), { by: 'id', value: 'UC_x5XG1OV2P6uZZ5FSM9Ttw' });
  assert.deepEqual(youtubeTarget('https://www.youtube.com/user/kotyky'), { by: 'forUsername', value: 'kotyky' });
  assert.deepEqual(youtubeTarget('https://www.youtube.com/c/Kotyky'), { by: 'forHandle', value: '@Kotyky' });
  assert.deepEqual(youtubeTarget('https://www.youtube.com/Kotyky'), { by: 'forHandle', value: '@Kotyky' });
  for (const url of ['https://www.youtube.com/watch?v=abc', 'https://youtu.be/abc', 'https://www.youtube.com/playlist?list=x',
    'https://www.youtube.com/channel/abc', 'https://www.youtube.com/', 'https://x.com/kotyky', 'не адреса'])
    assert.equal(youtubeTarget(url) ?? youtubePage(url), null, url);
  assert.equal(youtubePage('https://m.youtube.com/@kotyky/videos?view=0'), 'https://www.youtube.com/@kotyky');
  assert.equal(youtubePage('https://youtube.com/c/Kotyky/about'), 'https://www.youtube.com/c/Kotyky');
  const request = new URL(youtubeRequest({ by: 'forHandle', value: '@котики' }));
  assert.equal(request.origin + request.pathname, 'https://www.googleapis.com/youtube/v3/channels');
  assert.equal(request.searchParams.get('forHandle'), '@котики');
  assert.equal(request.searchParams.get('part'), 'snippet,statistics');
  assert.equal(request.searchParams.has('key'), false, 'ключ — у заголовку, не в адресі');
});

const answer = (statistics, description = 'Анімації про котиків.\r\nНові щотижня.') => ({
  kind: 'youtube#channelListResponse',
  items: [{ id: 'UC_x5XG1OV2P6uZZ5FSM9Ttw', snippet: { title: 'Котики', description }, statistics }],
});

test('youtube: з відповіді API — назва, підписники, опис; прихована кількість і невідомий канал — без числа', () => {
  assert.deepEqual(parseYoutubeResponse(answer({ subscriberCount: '1230', hiddenSubscriberCount: false })),
    { title: 'Котики', count: 1230, description: 'Анімації про котиків.\nНові щотижня.', found: true, image: null, pages: ['https://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw'] });
  assert.equal(parseYoutubeResponse(answer({ subscriberCount: '0', hiddenSubscriberCount: true })).count, null);
  assert.equal(parseYoutubeResponse(answer({ subscriberCount: '5' }, '  ')).description, null);
  assert.deepEqual(parseYoutubeResponse({ kind: 'youtube#channelListResponse', pageInfo: { totalResults: 0 } }),
    { title: null, count: null, description: null, found: false });
});

test('youtube: обхід посилань — число й опис на своєму посиланні, помилки API у звіті, updatedAt не змінюється', async () => {
  const channel = {
    id: 'ch-00000001', slug: 'kotyky', name: 'Котики', authorIds: [],
    links: [
      { platform: 'telegram', url: 'https://t.me/kotyky' },
      { platform: 'youtube', url: 'https://www.youtube.com/@kotyky', subscribers: { below: 3000 } },
      { platform: 'youtube', url: 'https://www.youtube.com/watch?v=abc' },
    ],
    categories: ['Анімації'], kinds: [], origin: null, sources: null, ai: false, styles: [], selfDepicted: false, activities: [], explicitness: null, level: null, depicted: [], interactions: [], tags: [], comment: null,
    description: null, sourceDescriptions: [], cover: null, coverNsfw: false, verified: true,
    submittedAt: '2026-11-01T10:00:00+02:00', updatedAt: '2026-11-01T10:00:00+02:00',
  };
  const other = { ...channel, id: 'ch-00000002', slug: 'inshi', name: 'Інші', links: [{ platform: 'youtube', url: 'https://www.youtube.com/@nikhto' }] };
  const asked = [];
  const fetchJson = async url => {
    asked.push(new URL(url).searchParams.get('forHandle'));
    if (url.includes('nikhto')) throw new Error('HTTP 403: The request cannot be completed because you have exceeded your quota.');
    return answer({ subscriberCount: '1230' });
  };
  const { channels: next, report } = await syncYoutube([channel, other], { fetchJson, today: '2026-12-18' });
  assert.deepEqual(asked, ['@kotyky', '@nikhto'], 'Telegram і відео не читаються');
  assert.deepEqual(next[0].links[1].subscribers, { below: 3000, count: 1230, checkedAt: '2026-12-18' });
  assert.deepEqual(next[0].sourceDescriptions, [{ url: 'https://www.youtube.com/@kotyky', language: 'uk', observedOn: '2026-12-18', text: 'Анімації про котиків.\nНові щотижня.' }]);
  assert.equal(next[0].updatedAt, channel.updatedAt);
  assert.equal(next[1], other);
  assert.equal(report.read, 1);
  assert.match(report.failed[0].reason, /quota/);
  assert.deepEqual(report.skipped.map(item => item.url), ['https://www.youtube.com/watch?v=abc']);
  assert.deepEqual(validateChannels(next), []);
});
