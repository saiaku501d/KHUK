// A new project from one address: the panel reads the public page of a Telegram channel or group (t.me/<name>) and
// fills in what it says — the name, the link with the number of subscribers, the channel's description and the
// avatar, downloaded into public/covers/. The draft is only shown in the form; nothing is written until it is saved.
import { EditProblem } from './channel-editor.mjs';
import { warnOfCandidate } from './candidates.mjs';
import { saveCover } from './covers.mjs';
import { applyTelegram, parseTelegramPage, telegramTarget } from './telegram.mjs';

/** The project or the author that already has this Telegram channel, whatever form its address takes. */
export function telegramTwin(page, channels, authors = []) {
  const key = page.toLowerCase();
  const has = record => record.links.some(link => telegramTarget(link.url)?.page.toLowerCase() === key);
  const channel = channels.find(has);
  if (channel) return { channel };
  const author = authors.find(has);
  return author ? { author } : null;
}

/**
 * Reads a Telegram address and returns `{ draft, notes }`: the draft of a new project for the form and what could
 * not be filled in. `fetchPage` reads a t.me page, `fetcher` downloads the avatar (both are the network, replaced in
 * the tests); `candidates` are warned about unless `confirmed` (their ids); `today` is the day the numbers and the description were read.
 */
export async function lookupTelegram(url, { channels, authors = [], candidates = [], confirmed = [], fetchPage, fetcher, coversDir, today }) {
  const target = telegramTarget(url);
  if (!target) throw new EditProblem('Це не адреса каналу чи групи Telegram (t.me/назва або запрошення t.me/+…).');
  const twin = telegramTwin(target.page, channels, authors);
  if (twin?.channel) throw new EditProblem(`Цей канал уже є в проєкті «${twin.channel.name}».`, { status: 409, twin: twin.channel });
  if (twin?.author) throw new EditProblem(`Цей канал уже є серед посилань автора «${twin.author.name}».`, { status: 409 });
  warnOfCandidate([{ url: target.page }], candidates, confirmed, 'Заповнити');

  let html;
  try {
    html = await fetchPage(target.page);
  } catch (error) {
    throw new EditProblem(`Сторінка ${target.page} не відкрилася: ${error.message}`, { status: 502 });
  }
  const page = parseTelegramPage(html);
  if (!page.title) throw new EditProblem(`На ${target.page} немає каналу чи групи: назву ніхто не має або посилання застаріло.`, { status: 404 });

  const notes = [];
  let cover = null;
  if (page.image) {
    try {
      cover = await saveCover(page.image, { name: target.name ?? page.title, dir: coversDir, fetcher });
    } catch (error) {
      notes.push(`Аватар не збережено: ${error.message}`);
    }
  } else notes.push('Аватара на сторінці t.me немає: його немає або Telegram приховує його (так буває з каналами, позначеними як відверті).');
  if (page.count === null) notes.push('Сторінка не показує кількості підписників (особистий профіль, бот чи закрите запрошення).');
  if (!page.description) notes.push('Опису на сторінці немає.');

  const empty = {
    id: '', slug: '', name: page.title, authorIds: [], links: [{ platform: 'telegram', url: target.page }],
    categories: [], kinds: [], origin: null, sources: null, ai: false, styles: [], selfDepicted: false, activities: [],
    explicitness: null, level: null, depicted: [], interactions: [], tags: [], comment: null, description: null,
    sourceDescriptions: [], cover, coverNsfw: false, verified: true, submittedAt: null, updatedAt: null,
  };
  // The number on the link and the description beside it, the same way npm run sync:telegram puts them.
  const { channel: draft } = applyTelegram(empty, target.page, page, { today });
  return { draft, notes };
}
