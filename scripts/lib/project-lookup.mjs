// A new project from one address: the panel reads the public page of a Telegram channel or group (t.me/<name>) or a
// YouTube channel (through its API) and fills in what it says — the name, the link with the number of subscribers and
// the day of the last post (Telegram), the channel's description and the avatar, downloaded into public/covers/.
// The draft is only shown in the form; nothing is written until it is saved.
import { telegramPost } from '../../src/lib/addresses.ts';
import { platformName } from '../../src/lib/platforms.ts';
import { ownerOf, postOwner, warnOfCandidate } from './candidates.mjs';
import { channelAt, readChannel } from './channel-readers.mjs';
import { EditProblem, emptyChannel } from './channel-editor.mjs';
import { saveCover } from './covers.mjs';
import { applyLinkReading } from './link-sync.mjs';

/** Refuses a channel the catalog has: `pages` are its addresses. */
function checkFree(pages, { channels, authors }) {
  const links = pages.map(url => ({ url }));
  const channel = ownerOf(links, channels);
  if (channel) throw new EditProblem(`Цей канал уже є в проєкті «${channel.name}».`, { status: 409, twin: channel });
  const author = ownerOf(links, authors);
  if (author) throw new EditProblem(`Цей канал уже є серед посилань автора «${author.name}».`, { status: 409 });
}

/**
 * Reads an address and returns `{ draft, notes, noPicture, source }`: the draft of a new project for the form, what could
 * not be filled in and, apart, why there is no avatar (null when there is one). `fetchPage` reads a t.me page, `fetchJson` asks the YouTube API, `fetcher` downloads the avatar (all are
 * the network, replaced in the tests); `candidates` are warned about unless `confirmed` (their ids); `today` is the day
 * the numbers and the description were read. A post of a channel the catalog has is the beginning of a project of its own
 * (an initiative): only the post and the channel's authors are put in, and `source` is null.
 */
export async function lookupChannel(url, { channels, authors = [], candidates = [], confirmed = [], fetchPage, fetchJson, fetcher, coversDir, today }) {
  const found = channelAt(url);
  if (!found) throw new EditProblem('Це не адреса каналу чи групи Telegram (t.me/назва або запрошення t.me/+…) і не адреса каналу YouTube (youtube.com/@назва).');
  const post = telegramPost(url);
  const poster = post && postOwner([{ url: post }], channels);
  if (poster) {
    checkFree([post], { channels, authors });
    const draft = { ...emptyChannel(), authorIds: [...poster.authorIds], links: [{ platform: 'telegram', url: post }] };
    return { draft, noPicture: null, source: null, notes: [`Це допис проєкту «${poster.name}», тож він стане посиланням окремого проєкту. Якщо це лише рубрика каналу, не додавайте.${
      poster.authorIds.length ? '' : ' Щоб повʼязати обидва проєкти, вкажіть їм спільного автора.'}`] };
  }
  checkFree([found.page], { channels, authors });
  warnOfCandidate([{ url: found.page }], candidates, confirmed, 'Заповнити');

  let page;
  try {
    page = await readChannel(found, { fetchPage, fetchJson });
  } catch (error) {
    if (error instanceof EditProblem) throw error;
    throw new EditProblem(`Сторінка ${found.page} не відкрилася: ${error.message}`, { status: 502 });
  }
  if (!page.title) throw new EditProblem(`На ${found.page} немає каналу чи групи: назву ніхто не має або посилання застаріло.`, { status: 404 });
  // A YouTube channel has several addresses; the others are known only now.
  if (page.pages) {
    checkFree(page.pages, { channels, authors });
    warnOfCandidate(page.pages.map(other => ({ url: other })), candidates, confirmed, 'Заповнити');
  }

  const notes = [];
  const telegram = found.platform === 'telegram';
  let [cover, noPicture] = [null, null];
  if (page.image) {
    try {
      cover = await saveCover(page.image, { name: found.handle ?? page.title, dir: coversDir, fetcher });
    } catch (error) {
      noPicture = `Аватар не збережено: ${error.message}`;
    }
  } else noPicture = telegram ? 'Аватара на сторінці t.me немає: його немає або Telegram приховує його (так буває з каналами, позначеними як відверті).' : 'Аватара YouTube не дав.';
  if (noPicture) notes.push(noPicture);
  if (page.count === null) notes.push(telegram ? 'Сторінка не показує кількості підписників (особистий профіль, бот чи закрите запрошення).' : 'Канал приховав кількість підписників.');
  if (page.postsError) notes.push(`Дату останнього допису не прочитано: ${page.postsError}.`);
  if (!page.description) notes.push('Опису на сторінці немає.');

  const empty = {
    id: '', slug: '', name: page.title, authorIds: [], links: [{ platform: found.platform, url: found.page }],
    categories: [], kinds: [], origin: null, sources: null, ai: false, styles: [], selfDepicted: false, activities: [],
    explicitness: null, level: null, depicted: [], interactions: [], tags: [], comment: null, description: null,
    sourceDescriptions: [], cover, coverNsfw: false, verified: true, submittedAt: null, updatedAt: null,
  };
  // The figures on the link and the description beside it, the same way the sync scripts put them.
  const { channel: draft } = applyLinkReading(empty, found.page, page, { today });
  return { draft, notes, noPicture, source: platformName(found.platform) };
}
