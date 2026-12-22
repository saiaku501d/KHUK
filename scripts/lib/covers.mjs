// The catalog's own images: covers downloaded by the panel (a Telegram avatar and the like) are kept in public/covers/
// (not in git) and the data holds their path, «/covers/<name>-<hash>.<ext>». Locally Astro serves them from public/;
// for the published site they are to be uploaded to R2 in a batch (docs/roadmap.md), as in KKHUI.
import { createHash } from 'node:crypto';
import { access, mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EditProblem } from './channel-editor.mjs';

export const coversDir = fileURLToPath(new URL('../../public/covers/', import.meta.url));
export const maxCoverBytes = 5 * 1024 * 1024;
/** A local cover's path as the data holds it. */
export const localCoverPattern = /^\/covers\/[a-z0-9][a-z0-9_-]*\.(jpg|png|webp|gif)$/;

/** The kind of an image by its first bytes (not by what the server says): jpg, png, webp, gif or null. */
export function imageTypeOf(bytes) {
  const b = bytes;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => b[i] === byte)) return 'png';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (b.length >= 6 && /^GIF8[79]a$/.test(b.toString('latin1', 0, 6))) return 'gif';
  return null;
}

/** A file name's first part from a project's handle or name: latin letters, digits and dashes, at most 40. */
export function coverStem(name) {
  const stem = String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  return stem || 'cover';
}

/** Downloads an image into public/covers/ and returns its path for the data, «/covers/<file>» (see downloadImage). */
export async function saveCover(url, { name, dir = coversDir, fetcher = fetch, timeout = 20000 } = {}) {
  return `/covers/${await downloadImage(url, { name, dir, fetcher, timeout })}`;
}

/**
 * Downloads an image and keeps it in `dir` under a name made of `name` and the first characters of its SHA-256, so
 * the same picture is stored once and a changed one gets a new name. Returns the file name. `fetcher` is the network
 * (replaced in the tests).
 */
export async function downloadImage(url, { name, dir, fetcher = fetch, timeout = 20000 }) {
  const address = URL.parse(String(url ?? ''));
  if (!address || address.protocol !== 'https:') throw new EditProblem('Зображення: потрібна адреса https.');
  let response;
  try {
    response = await fetcher(address.href, { signal: AbortSignal.timeout(timeout), redirect: 'follow' });
  } catch (error) {
    // «fetch failed» alone says little: the cause (ECONNRESET, ENOTFOUND, a timeout) goes with it.
    const cause = error.cause?.code ?? error.cause?.message;
    throw new EditProblem(`Зображення не завантажилося: ${error.message}${cause ? ` (${cause})` : ''}`, { status: 502 });
  }
  if (!response.ok) throw new EditProblem(`Зображення не завантажилося: HTTP ${response.status}`, { status: 502 });
  const declared = Number(response.headers?.get?.('content-length'));
  if (declared > maxCoverBytes) throw new EditProblem('Зображення завелике (понад 5 МБ).', { status: 502 });
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > maxCoverBytes) throw new EditProblem('Зображення завелике (понад 5 МБ).', { status: 502 });
  return keepImage(bytes, { name, dir });
}

/** Keeps an image's bytes in `dir` under «<name>-<SHA-256, 10 characters>.<type>» and returns the file name. */
export async function keepImage(bytes, { name, dir = coversDir }) {
  if (bytes.length > maxCoverBytes) throw new EditProblem('Зображення завелике (понад 5 МБ).', { status: 502 });
  const type = imageTypeOf(bytes);
  if (!type) throw new EditProblem('За адресою не зображення JPEG, PNG, WebP чи GIF.', { status: 502 });
  const file = `${coverStem(name)}-${createHash('sha256').update(bytes).digest('hex').slice(0, 10)}.${type}`;
  const target = join(dir, file);
  const exists = await access(target).then(() => true, () => false);
  if (!exists) {
    await mkdir(dir, { recursive: true });
    const temporary = `${target}.${process.pid}.tmp`;
    await writeFile(temporary, bytes);
    await rename(temporary, target);
  }
  return file;
}
