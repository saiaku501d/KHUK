// The latest videos of the projects' YouTube channels (src/data/videos.json, written by npm run sync:videos): the title,
// the day and the length, nothing of the video itself. Corners show them (src/lib/corners.ts).
import { isWorking } from './activity.ts';
import { publishedChannels, type Channel } from './channels.ts';

/** `project` — the id of the project whose channel it is on. */
export type Video = { id: string; project: string; title: string; publishedAt: string; seconds: number };

/** YouTube does not say which videos are Shorts; since October 2024 they last up to three minutes. */
export const shortSeconds = 180;
export const isShort = (video: Pick<Video, 'seconds'>) => video.seconds <= shortSeconds;

export const videoUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
/** YouTube's own picture of the video, 320×180: shown from there, not kept here. */
export const videoThumbnail = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

/** The title without the hashtags at its end; a title of hashtags alone stays. */
export const videoTitle = (title: string) => title.replace(/(\s*#[\p{L}\p{N}_]+)+\s*$/u, '').trim() || title.trim();

/** «1:29», «1:06:34». */
export function videoLength(seconds: number) {
  const [hours, minutes, rest] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  const two = (value: number) => String(value).padStart(2, '0');
  return hours ? `${hours}:${two(minutes)}:${two(rest)}` : `${minutes}:${two(rest)}`;
}

/** Whether the project is on the site with a YouTube channel that works. */
export const hasYoutube = (channel: Channel) => channel.links.some(link => link.platform === 'youtube' && isWorking(link));

/** The videos of the given projects, the newest first, each with its project; what is not published has none. */
export function videosOf(channels: readonly Channel[], videos: readonly Video[]) {
  const projects = new Map(publishedChannels([...channels]).filter(hasYoutube).map(channel => [channel.id, channel]));
  return videos
    .flatMap(video => { const channel = projects.get(video.project); return channel ? [{ ...video, channel }] : []; })
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
}

/** The first of a list for a row of `size`: at most three of one project while others have something to show. */
export function videoRow<T extends Pick<Video, 'project'>>(videos: readonly T[], size: number, perProject = 3): T[] {
  const counts = new Map<string, number>();
  const extra = new Set(videos.filter(({ project }) => {
    counts.set(project, (counts.get(project) ?? 0) + 1);
    return counts.get(project)! > perProject;
  }));
  const chosen = new Set([...videos.filter(video => !extra.has(video)), ...extra].slice(0, size));
  return videos.filter(video => chosen.has(video));
}

export function videosProblems(videos: unknown): string[] {
  if (!Array.isArray(videos)) return ['videos.json: потрібен список'];
  const seen = new Set<string>();
  return videos.flatMap((video: Partial<Video>, index) => {
    const where = `videos.json[${index}]`;
    const problems: string[] = [];
    if (!/^[\w-]{11}$/.test(video?.id ?? '')) problems.push(`${where}: id відео YouTube`);
    else if (seen.has(video.id!)) problems.push(`${where}: ${video.id} двічі`);
    seen.add(video?.id ?? '');
    if (!/^ch-[0-9a-f]{8}$/.test(video?.project ?? '')) problems.push(`${where}: project — id проєкту`);
    if (typeof video?.title !== 'string' || !video.title.trim()) problems.push(`${where}: title`);
    if (Number.isNaN(Date.parse(video?.publishedAt ?? ''))) problems.push(`${where}: publishedAt`);
    if (!Number.isInteger(video?.seconds) || video.seconds! <= 0) problems.push(`${where}: seconds`);
    return problems;
  });
}
