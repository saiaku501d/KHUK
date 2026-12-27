// Whether a project is still alive, from the date of the last post of its links. The state is worked out, never
// stored: when a silent channel posts again, the next sync turns it back by itself (docs/decisions.md).
import type { Channel, ChannelLink } from './channels.ts';
import { telegramPost } from './addresses.ts';
import { platformGroup } from './platforms.ts';

/** Months without posts after which a project is «затишшя», then «неактивний». */
export const quietMonths = 3;
export const inactiveMonths = 6;

/** The last post of a link: read by the sync, or typed in the panel where Telegram does not show posts. */
export type LastPost = {
  /** The day of the post (YYYY-MM-DD). */
  date: string;
  /** The day it was looked up: the silence is known up to this day only. */
  checkedAt: string;
};

export type ActivityState = 'active' | 'quiet' | 'inactive' | 'unknown';
export const activityStateLabels = { active: 'Активний', quiet: 'Затишшя', inactive: 'Неактивний', unknown: 'Не перевірено' } satisfies Record<ActivityState, string>;
/** The states worth telling a visitor about; both are the values of the filter «Стан». */
export const silentStateLabels: Record<string, string> = { quiet: 'Затишшя', inactive: 'Неактивні' };

export type ProjectActivity = {
  state: ActivityState;
  /** The last known activity; null when unknown. */
  since: string | null;
  /** Up to when the silence is known; null for the moderator's own mark. */
  checkedAt: string | null;
  note?: string;
  /** The moderator's mark that a later post has overridden. */
  outdatedMark: boolean;
};

/** A link marked «не працює» stays in the data as history: nothing that needs a living resource uses it. */
export const isWorking = (link: Pick<ChannelLink, 'inactive'>) => !link.inactive;
/** Of the project or its author, not a page others keep about it. */
export const isOwn = (link: Pick<ChannelLink, 'role'>) => link.role !== 'foreign';

/** Whole months between two days (YYYY-MM-DD). */
export function monthsBetween(from: string, to: string) {
  const [[y1, m1, d1], [y2, m2, d2]] = [from, to].map(day => day.slice(0, 10).split('-').map(Number));
  return (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
}

/** Links where the project itself publishes: not a chat, a shop, a spare channel, a link hub, a site, a support page or one post. */
const publishes = (link: ChannelLink) => !link.role && !telegramPost(link.url) && !['hub', 'site', 'support', 'community'].includes(platformGroup(link.platform));

/**
 * The state of a project. One link with a fresh post makes it active; silence counts only when the last post of every
 * link where it publishes is known, since the author may simply have moved to another network. The moderator's mark
 * (`inactive`) stands until a post later than its date shows the project active.
 */
export function projectActivity(channel: Pick<Channel, 'links' | 'inactive'>): ProjectActivity {
  const own = channel.links.filter(isOwn);
  const links = own.filter(isWorking);
  const known = links.flatMap(link => (link.lastPost ? [link.lastPost] : []));
  const last = known.map(post => post.date).sort().at(-1) ?? null;
  const checkedAt = known.map(post => post.checkedAt).sort()[0] ?? null;
  const active = known.some(post => monthsBetween(post.date, post.checkedAt) < quietMonths);
  const mark = channel.inactive;
  const outdatedMark = Boolean(mark && active && last! > mark.since.slice(0, 10));
  if (mark && !outdatedMark) return { state: 'inactive', since: mark.since, checkedAt: null, ...(mark.note ? { note: mark.note } : {}), outdatedMark };
  if (own.length && !links.length)
    return { state: 'inactive', since: own.map(link => link.inactive!.since).sort().at(-1)!, checkedAt: null, note: 'Жодне посилання не працює.', outdatedMark };
  if (active) return { state: 'active', since: last, checkedAt, outdatedMark };
  if (!last || links.some(link => publishes(link) && !link.lastPost)) return { state: 'unknown', since: last, checkedAt, outdatedMark };
  return { state: monthsBetween(last, checkedAt!) >= inactiveMonths ? 'inactive' : 'quiet', since: last, checkedAt, outdatedMark };
}

/** Nothing tells whether the project is alive, or the answer is older than the shortest silence that counts. */
export function needsActivityCheck(channel: Pick<Channel, 'links' | 'inactive'>, today = new Date().toISOString().slice(0, 10)) {
  const { state, checkedAt } = projectActivity(channel);
  return state === 'unknown' || (checkedAt !== null && monthsBetween(checkedAt, today) >= quietMonths);
}
