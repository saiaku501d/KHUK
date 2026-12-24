// Reading YouTube channels through the official YouTube Data API v3 (channels.list, one unit of the daily quota per
// link): the number of subscribers, the channel's description and its avatar; and the videos of a channel. Used by
// scripts/sync-youtube.mjs, scripts/sync-videos.mjs and the panel; no network here.
// The API, not the youtube.com page: the page hides behind a cookie consent and changes its markup often.

// First parts of youtube.com addresses that are not a channel.
const servicePaths = new Set([
  'watch', 'playlist', 'shorts', 'results', 'feed', 'embed', 'live', 'hashtag', 'post', 'redirect', 'account', 'premium',
  'gaming', 'music', 'kids', 'about', 't', 'signin', 'logout', 'upload', 'channel', 'user', 'c',
]);

/**
 * How to ask the API about a YouTube link: by the handle (youtube.com/@name), the id (/channel/UC…) or the old user
 * name (/user/name). An old custom address (/c/name, /name) is asked as a handle: they usually match. null for videos,
 * playlists, youtu.be and anything else that is not a channel.
 */
export function youtubeTarget(url) {
  const page = URL.parse(String(url ?? '').trim());
  if (!page || !/^((www|m)\.)?youtube\.com$/i.test(page.hostname)) return null;
  const parts = page.pathname.split('/').filter(Boolean).map(part => {
    try { return decodeURIComponent(part); } catch { return part; }
  });
  const [first = '', second = ''] = parts;
  if (first.startsWith('@') && first.length > 1) return { by: 'forHandle', value: first };
  if (first === 'channel' && /^UC[\w-]{22}$/.test(second)) return { by: 'id', value: second };
  if (first === 'user' && second) return { by: 'forUsername', value: second };
  if (first === 'c' && second) return { by: 'forHandle', value: `@${second}` };
  if (parts.length === 1 && !servicePaths.has(first.toLowerCase()) && /^[\p{L}\p{N}._-]{3,}$/u.test(first)) return { by: 'forHandle', value: `@${first}` };
  return null;
}

/** The channel's plain address, without a tab («/videos») and a query; null for what is not a channel. */
export function youtubePage(url) {
  if (!youtubeTarget(url)) return null;
  const parts = URL.parse(String(url).trim()).pathname.split('/').filter(Boolean);
  return `https://www.youtube.com/${parts.slice(0, ['channel', 'user', 'c'].includes(parts[0]) ? 2 : 1).join('/')}`;
}

/** The request of channels.list for a target; the key goes in the X-Goog-Api-Key header, not in the address. */
export function youtubeRequest(target) {
  const query = new URLSearchParams({ part: 'snippet,statistics', [target.by]: target.value });
  return `https://www.googleapis.com/youtube/v3/channels?${query}`;
}

/**
 * What channels.list says: the title, the number of subscribers, the description. `count` is null when the channel
 * hides it or is not found. YouTube gives the number rounded to three significant digits above a thousand.
 */
export function parseYoutubeResponse(json) {
  const item = json?.items?.[0];
  if (!item) return { title: null, count: null, description: null, found: false };
  const subscribers = item.statistics?.hiddenSubscriberCount ? NaN : Number(item.statistics?.subscriberCount);
  const description = String(item.snippet?.description ?? '').replace(/\r\n?/g, '\n').trim();
  return {
    title: item.snippet?.title ?? null,
    count: Number.isInteger(subscribers) && subscribers > 0 ? subscribers : null,
    description: description || null,
    found: true,
    // The avatar, and the channel's addresses: by its name and by its id.
    image: ['high', 'medium', 'default'].map(size => item.snippet?.thumbnails?.[size]?.url).find(Boolean) ?? null,
    pages: [item.snippet?.customUrl, item.id && `channel/${item.id}`].filter(Boolean).map(path => `https://www.youtube.com/${path}`),
  };
}

/** What a YouTube link says; `fetchJson` is the network. */
export const readYoutube = async (target, fetchJson) => parseYoutubeResponse(await fetchJson(youtubeRequest(target)));

const api = (method, params) => `https://www.googleapis.com/youtube/v3/${method}?${new URLSearchParams(params)}`;

/** «PT1H6M34S» → 3994; 0 for a stream that has not ended. */
export function videoSeconds(duration) {
  const parts = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(duration ?? '');
  if (!parts) return 0;
  const [days, hours, minutes, seconds] = parts.slice(1).map(part => Number(part ?? 0));
  return ((days * 24 + hours) * 60 + minutes) * 60 + seconds;
}

/** What videos.list says of a video that is public and can be watched; null for the rest. */
const videoOf = video => (video?.status?.privacyStatus === 'public' && video.snippet?.liveBroadcastContent === 'none' && videoSeconds(video.contentDetails?.duration)
  ? { id: video.id, title: video.snippet.title, publishedAt: video.snippet.publishedAt, seconds: videoSeconds(video.contentDetails.duration) } : null);

/**
 * All the public videos of a channel, the newest first: what is ended and can be watched. One unit of the quota for the
 * channel and two for every 50 videos (the search method, which finds the same, costs a hundred). null — there is no
 * such channel.
 */
export async function readVideos(target, fetchJson) {
  const channel = (await fetchJson(api('channels', { part: 'contentDetails,statistics', [target.by]: target.value })))?.items?.[0];
  if (!channel) return null;
  const uploads = channel.contentDetails?.relatedPlaylists?.uploads;
  // The playlist of a channel without videos is not found (404), like one that is gone.
  if (!uploads || channel.statistics?.videoCount === '0') return [];
  const videos = [];
  for (let page = ''; page !== null;) {
    const list = await fetchJson(api('playlistItems', { part: 'contentDetails', playlistId: uploads, maxResults: '50', ...(page ? { pageToken: page } : {}) }));
    const ids = (list?.items ?? []).map(item => item.contentDetails?.videoId).filter(Boolean);
    if (ids.length) videos.push(...(await fetchJson(api('videos', { part: 'snippet,contentDetails,status', id: ids.join(',') })))?.items ?? []);
    page = list?.nextPageToken ?? null;
  }
  return videos.map(videoOf).filter(Boolean).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

/** Some videos by their ids: id → what is known of it, null for one that is gone or closed. */
export async function readVideosById(ids, fetchJson) {
  const found = new Map(ids.map(id => [id, null]));
  for (let start = 0; start < ids.length; start += 50) {
    const answer = await fetchJson(api('videos', { part: 'snippet,contentDetails,status', id: ids.slice(start, start + 50).join(',') }));
    for (const item of answer?.items ?? []) found.set(item.id, videoOf(item));
  }
  return found;
}

/** One video by its id, with the addresses of its channel (`pages`). */
export async function readVideo(id, fetchJson) {
  const item = (await fetchJson(api('videos', { part: 'snippet,contentDetails,status', id })))?.items?.[0];
  const video = videoOf(item);
  if (!video) throw new Error('відео немає, воно закрите або ще триває.');
  const channel = parseYoutubeResponse(await fetchJson(youtubeRequest({ by: 'id', value: item.snippet.channelId })));
  return { ...video, channel: channel.title, pages: channel.pages ?? [] };
}
