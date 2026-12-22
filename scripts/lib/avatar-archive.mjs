// The archive of Telegram avatars (npm run avatars:telegram): data/avatars/telegram/, not in git. The collecting
// script writes it; the panel shows a project's avatars from it in the «Обкладинка» section and takes one as the
// cover: the file is copied into public/covers/ and the form is saved with «/covers/<file>».
import { access, copyFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EditProblem } from './channel-editor.mjs';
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
  const target = join(coversDir, file);
  if (!(await access(target).then(() => true, () => false))) {
    await mkdir(coversDir, { recursive: true });
    await copyFile(join(dir, file), target).catch(error => {
      throw new EditProblem(`Файл аватара не скопійовано: ${error.code === 'ENOENT' ? 'його вже немає в архіві' : error.message}.`);
    });
  }
  const next = new URLSearchParams(form);
  next.delete('archiveFile');
  next.delete('archiveNsfwFile');
  next.set('cover', `/covers/${file}`);
  if (nsfw) next.set('coverNsfw', '1');
  else next.delete('coverNsfw');
  return { form: next, file, nsfw };
}
