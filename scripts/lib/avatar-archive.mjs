// The archive of Telegram avatars (npm run avatars:telegram): data/avatars/telegram/, not in git. The collecting
// script writes it; the panel shows a project's avatars from it in the «Обкладинка» section and takes one as the
// cover: the file is copied into public/covers/ and the form is saved with «/covers/<file>».
import { access, copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EditProblem, replaceChannel } from './channel-editor.mjs';
import { coversDir as defaultCoversDir } from './covers.mjs';
import { telegramTarget } from './telegram.mjs';

export const archiveDir = fileURLToPath(new URL('../../data/avatars/telegram/', import.meta.url));
/** A picture's name in the archive: the same as a local cover's, «<name>-<hash>.<ext>». */
export const archiveFilePattern = /^[a-z0-9][a-z0-9_-]*\.(jpg|png|webp|gif)$/;

/** The archive's index: { [t.me page, lower case]: entry }; empty when there is none yet. */
export async function readArchive(dir = archiveDir) {
  try {
    return JSON.parse(await readFile(join(dir, 'index.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

/**
 * The avatars of a project's Telegram channels in the archive, by its links (not by the project the archive noted,
 * so links moved between projects follow): each channel's current picture first, then its earlier ones, latest
 * seen first.
 */
export function archiveChoices(channel, archive) {
  const pages = [...new Set(channel.links.map(link => telegramTarget(link.url)?.page.toLowerCase()).filter(Boolean))];
  return pages.flatMap(page => {
    const entry = archive[page];
    if (!entry) return [];
    return [...entry.versions]
      .sort((a, b) => Number(b.file === entry.current) - Number(a.file === entry.current) || b.lastSeen.localeCompare(a.lastSeen))
      .filter(version => archiveFilePattern.test(version.file))
      .map(version => ({ ...version, page: entry.page, current: version.file === entry.current }));
  });
}

/** Copies a picture of the archive into public/covers/, unless it is there already. */
async function copyToCovers(file, { dir, coversDir }) {
  const target = join(coversDir, file);
  if (await access(target).then(() => true, () => false)) return;
  await mkdir(coversDir, { recursive: true });
  await copyFile(join(dir, file), target).catch(error => {
    throw new EditProblem(`Файл аватара не скопійовано: ${error.code === 'ENOENT' ? 'його вже немає в архіві' : error.message}.`);
  });
}

/** What the moderator has looked at on the page of avatars and left: { [project id]: [file] }, beside the archive. */
export const readKept = (dir = archiveDir) => readFile(join(dir, 'kept.json'), 'utf8').then(JSON.parse, error => (error.code === 'ENOENT' ? {} : Promise.reject(error)));
export async function writeKept(kept, dir = archiveDir) {
  const file = join(dir, 'kept.json');
  await writeFile(`${file}.tmp`, `${JSON.stringify(kept, null, 2)}\n`);
  await rename(`${file}.tmp`, file);
}

/**
 * The projects whose archive has something their cover is not: `cards` with the choices not looked at yet, `rest` — the others
 * with a cover. A project that already shows a channel's current avatar has nothing to choose.
 */
export function avatarReview(channels, archive, kept = {}) {
  const [cards, rest] = [[], []];
  for (const channel of channels.toSorted((a, b) => a.name.localeCompare(b.name, 'uk'))) {
    const all = archiveChoices(channel, archive);
    const isCover = choice => channel.cover === `/covers/${choice.file}`;
    const choices = all.some(choice => choice.current && isCover(choice)) ? [] : all.filter(choice => !isCover(choice) && !kept[channel.id]?.includes(choice.file));
    if (choices.length) cards.push({ channel, choices });
    else if (channel.cover) rest.push(channel);
  }
  return { cards, rest };
}

/**
 * What was chosen on the page of avatars: «take.<id>» — a file of the project's own choices or «keep», «nsfw.<id>» — the mark of
 * the picture taken, «same.<id>» — it is the same picture in a better quality. That one is not an edit, as a cover
 * moved from another site is not: `updatedAt` stays and `edited` (for the history) does not have it.
 */
export async function applyAvatars(channels, form, { archive, kept = {}, dir = archiveDir, coversDir = defaultCoversDir, ...rules }) {
  const next = { list: channels, edited: channels, kept: { ...kept }, taken: 0, left: 0 };
  for (const { channel, choices } of avatarReview(channels, archive, kept).cards) {
    const file = form.get(`take.${channel.id}`);
    if (!file) continue;
    if (file === 'keep') {
      next.kept[channel.id] = [...kept[channel.id] ?? [], ...choices.map(choice => choice.file)];
      next.left++;
      continue;
    }
    if (!choices.some(choice => choice.file === file)) throw new EditProblem(`«${channel.name}»: такого аватара вже немає серед вибору. Оновіть сторінку.`);
    await copyToCovers(file, { dir, coversDir });
    const index = channels.findIndex(item => item.id === channel.id);
    const result = replaceChannel(next.list, index, { ...channel, cover: `/covers/${file}`, coverNsfw: form.has(`nsfw.${channel.id}`) }, rules);
    const same = Boolean(channel.cover && form.get(`same.${channel.id}`) === file && result.channel.coverNsfw === channel.coverNsfw);
    next.list = same ? result.list.with(index, { ...result.channel, updatedAt: channel.updatedAt }) : result.list;
    if (!same) next.edited = next.edited.with(index, result.channel);
    // The rest of what was shown has been looked at too.
    next.kept[channel.id] = [...kept[channel.id] ?? [], ...choices.map(choice => choice.file).filter(name => name !== file)];
    next.taken++;
  }
  return next;
}

/**
 * The project's form with an archived avatar as its cover: the file (one of the project's own choices) is copied
 * into public/covers/ unless it is there already. The NSFW mark is about the picture, so it is set by the button that
 * took it («archiveFile» or «archiveNsfwFile») and not left from the cover before.
 */
export async function useArchiveAvatar(form, channel, { archive, dir = archiveDir, coversDir = defaultCoversDir }) {
  const nsfw = form.has('archiveNsfwFile');
  const file = form.get(nsfw ? 'archiveNsfwFile' : 'archiveFile');
  if (!archiveChoices(channel, archive).some(choice => choice.file === file))
    throw new EditProblem('Такого аватара немає в архіві цього проєкту: оновіть сторінку.');
  await copyToCovers(file, { dir, coversDir });
  const next = new URLSearchParams(form);
  next.delete('archiveFile');
  next.delete('archiveNsfwFile');
  next.set('cover', `/covers/${file}`);
  if (nsfw) next.set('coverNsfw', '1');
  else next.delete('coverNsfw');
  return { form: next, file, nsfw };
}
