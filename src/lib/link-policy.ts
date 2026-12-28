// Where links of the catalog may not lead (AGENTS.md, «Link policy»). The same check runs in the data validation, in the
// visitors' form, in the site's Worker and in the local panel.

import { danbooruTag, isDanbooru } from './addresses.ts';

/** Russian resources: their domains and services. */
export const russianHost = (url: string) =>
  /(^|\.)(ru|su|xn--p1ai|vk\.com|vk\.me|ok\.ru|dzen\.ru|yandex\.[a-z]+|mail\.ru)$/i.test(URL.parse(url)?.hostname ?? '');

/** Of Google's documents only tables and forms are linked: what people fill in and look through, not files. */
const googlePage = (url: URL) => url.hostname === 'docs.google.com' && /^\/(spreadsheets|forms)\//.test(url.pathname);

/** File hosts, piracy and forums with downloads (as in KKHUI). */
const blockedHosts = [
  'mega.nz', 'mega.io', 'mediafire.com', 'drive.google.com', 'docs.google.com', 'dropbox.com', '1fichier.com', 'gofile.io', 'pixeldrain.com', 'workupload.com',
  'uploadhaven.com', 'anonfiles.com', 'krakenfiles.com', 'nopy.to', 'lewdzone.com', 'rutracker.org', 'thepiratebay.org', '1337x.to', 'nyaa.si', 'f95zone.to',
];

/** Danbooru is linked by an artist's tag only, not by posts or other searches; null for that and for other sites. */
export const danbooruIssue = (url: string) =>
  (isDanbooru(url) && !danbooruTag(url) ? 'з Danbooru — лише тег художника: https://danbooru.donmai.us/posts?tags=імʼя' : null);

/** Why a visitor's address cannot be a link of the catalog; null when it can. */
export function linkIssue(value: string): string | null {
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.')) return 'потрібна адреса, що починається з https://';
  if (russianHost(value)) return 'російські ресурси не додаються';
  const host = url.hostname.toLowerCase();
  if (/torrent|crack|leak/.test(host) || !googlePage(url) && blockedHosts.some(item => host === item || host.endsWith(`.${item}`)))
    return 'файлообмінники, зливи й сторінки із завантаженнями не додаються';
  return danbooruIssue(value);
}
