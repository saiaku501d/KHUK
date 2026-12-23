// The history of a project for its side panel (components/EditHistory.astro): entries of src/data/edit-history.jsonl
// (written by scripts/lib/edit-history.mjs) in words, the newest first.
//
// What is public: values of closed lists (levels, categories, tags…) are shown whole, before and after. Free text —
// names, addresses, descriptions, comments — is shown only while it is still on the page: what an author asked to
// remove, or a moderator took away, must not come back through the history. Authors are not shown on the site yet, so
// edits of them are left out; deleted and unpublished projects have no page and so no history.
import {
  activities, activityLabels, categoryOrder, implied, kindLabels, kinds, originsOf, originsText, origins, sourcesLabels, styleLabels, styles, traitLabels,
  type StoredOrigin,
} from './classification.ts';
import {
  depictedLabels, explicitnessLabels, formatDate, interactionLabels, levelLabels, linkRoles, paywallLabels, privateLinkLabel, type Channel, type ChannelLink, type Inactive,
  type SourceDescription,
} from './channels.ts';
import { platformFromUrl, platformName } from './platforms.ts';

type Change = { field: string; before?: unknown; after?: unknown };
export type HistoryEntry = {
  id: string;
  subject: { kind: 'project' | 'author'; id: string };
  name: string;
  appliedAt: string;
  origin: string;
  action: 'created' | 'updated' | 'deleted';
  changes?: Change[];
  relation?: { splitFrom?: string; movedTo?: string };
};

/** One changed thing: values added and removed, «from → to», or a few words. */
export type HistoryLine = { label: string; added?: string[]; removed?: string[]; from?: string; to?: string; text?: string };
export type HistoryRow = { key: string; at: string; origin: string; title?: string; source?: { name: string; href?: string }; lines: HistoryLine[] };

const originLabels: Record<string, string> = { editor: 'Редактор', kkhui: 'Дані з KKHUI', import: 'Таблиця каналів' };

/** Every field an edit may have, with its caption; null: not public. */
export const historyFieldLabels: Record<string, string | null> = {
  name: 'Назва', aliases: 'Інші назви', slug: 'Адреса сторінки', links: 'Посилання',
  categories: 'Категорії', kinds: 'Вид вмісту', origin: 'Походження', sources: 'Джерела', ai: traitLabels.ai, styles: 'Стиль',
  selfDepicted: traitLabels.self, activities: 'Діяльність', tags: 'Теги',
  explicitness: 'Частка відвертого', paywall: 'Платний доступ', level: 'Рівень відвертості', maxLevel: 'Найвідвертіше',
  depicted: 'Хто зображений', interactions: 'Взаємодії',
  comment: 'Коментар', description: 'Опис каталогу', sourceDescriptions: 'Описи з ресурсів', cover: 'Обкладинка', coverNsfw: 'Позначка NSFW на обкладинці',
  inactive: 'Неактивність', verified: 'Перевірено', inRussian: 'Ведеться російською', authorIds: null,
};

const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);
const word = (labels: Record<string, string>, value: unknown) => (value === null || value === undefined ? undefined : labels[String(value)] ?? String(value));

/** Added and removed values of a list; null when nothing differs. */
function listLine(label: string, before: Iterable<string>, after: Iterable<string>, order: readonly string[] = [], labels: Record<string, string> = {}): HistoryLine | null {
  const [old, next] = [new Set(before), new Set(after)];
  const rank = (value: string) => (order.includes(value) ? order.indexOf(value) : order.length);
  const only = (values: Set<string>, others: Set<string>) => [...values].filter(value => !others.has(value)).sort((a, b) => rank(a) - rank(b)).map(value => labels[value] ?? value);
  const [added, removed] = [only(next, old), only(old, next)];
  return added.length || removed.length ? { label, ...(added.length ? { added } : {}), ...(removed.length ? { removed } : {}) } : null;
}

const valueLine = (label: string, from: string | undefined, to: string | undefined): HistoryLine | null =>
  (from === to ? null : to === undefined ? { label, removed: [from!] } : from === undefined ? { label, added: [to] } : { label, from, to });
const markLine = (label: string, before: unknown, after: unknown): HistoryLine | null =>
  (Boolean(before) === Boolean(after) ? null : { label, text: after ? 'поставлено' : 'знято' });
/** A text is never quoted: only that it appeared, changed or went away. */
const textLine = (label: string, before: unknown, after: unknown): HistoryLine => ({ label, text: !after ? 'прибрано' : before ? 'змінено' : 'додано' });

const address = (url: string) => {
  const parsed = URL.parse(url);
  return parsed ? `${parsed.host.replace(/^www\./, '')}${parsed.pathname.replace(/\/$/, '')}` : url;
};

function linkLines(before: ChannelLink[], after: ChannelLink[], channel: Channel): HistoryLine[] {
  const label = historyFieldLabels.links!;
  const shown = new Set(channel.links.map(link => link.url));
  const name = (link: ChannelLink) => (shown.has(link.url) ? `${platformName(link.platform)} — ${address(link.url)}` : platformName(link.platform));
  const old = new Map(before.map(link => [link.url, link]));
  const next = new Set(after.map(link => link.url));
  const added = after.filter(link => !old.has(link.url)).map(name);
  // Without the address, even one that is back by now: the row says what went away, not where it led.
  const removed = before.filter(link => !next.has(link.url)).map(link => platformName(link.platform));
  const lines: HistoryLine[] = added.length || removed.length ? [{ label, ...(added.length ? { added } : {}), ...(removed.length ? { removed } : {}) }] : [];
  for (const link of after) {
    const was = old.get(link.url);
    if (!was) continue;
    const differs = (key: keyof ChannelLink) => JSON.stringify(was[key]) !== JSON.stringify(link[key]);
    const words = [
      differs('inactive') && (link.inactive ? (was.inactive ? 'уточнено, відколи не працює' : 'не працює') : 'знову працює'),
      differs('private') && (link.private ? privateLinkLabel.toLocaleLowerCase('uk') : 'більше не приватне'),
      differs('role') && (link.role ? `роль — ${linkRoles[link.role].toLocaleLowerCase('uk')}` : 'без окремої ролі'),
      differs('level') && (link.level ? `рівень — ${levelLabels[link.level].toLocaleLowerCase('uk')}` : 'рівень — як у проєкту'),
      differs('label') && 'підпис',
      differs('subscribers') && 'підписники',
    ].filter(Boolean);
    if (words.length) lines.push({ label: `${label}: ${name(link)}`, text: words.join(', ') });
  }
  return lines.length ? lines : [{ label, text: 'змінено порядок' }];
}

function linesOf(changes: Change[], channel: Channel): HistoryLine[] {
  // What categories mean is not stored: a value that moves between «chosen» and «meant by a category» has not changed.
  const categories = changes.find(change => change.field === 'categories');
  const meant = { before: implied(list(categories?.before)), after: implied(list(categories?.after)) };
  const axis = (change: Change, key: 'kinds' | 'styles' | 'activities' | 'tags', order: readonly string[], labels: Record<string, string> = {}) =>
    listLine(historyFieldLabels[key]!, [...list(change.before), ...meant.before[key].keys()], [...list(change.after), ...meant.after[key].keys()], order, labels);

  return changes.flatMap((change): (HistoryLine | null)[] => {
    const { field, before, after } = change;
    const label = Object.hasOwn(historyFieldLabels, field) ? historyFieldLabels[field] : null;
    if (label === null) return [];
    switch (field) {
      case 'categories': return [listLine(label, list(before), list(after), categoryOrder)];
      case 'kinds': return [axis(change, 'kinds', kinds, kindLabels)];
      case 'styles': return [axis(change, 'styles', styles, styleLabels)];
      case 'activities': return [axis(change, 'activities', activities, activityLabels)];
      case 'tags': return [axis(change, 'tags', [])];
      case 'depicted': return [listLine(label, list(before), list(after), Object.keys(depictedLabels), depictedLabels)];
      case 'interactions': return [listLine(label, list(before), list(after), Object.keys(interactionLabels), interactionLabels)];
      case 'origin': {
        const full = (stored: unknown, side: 'before' | 'after') => {
          const values = new Set([...originsOf((stored ?? null) as StoredOrigin | null), ...meant[side].origins.keys()]);
          return originsText(origins.filter(origin => values.has(origin))) || undefined;
        };
        return [valueLine(label, full(before, 'before'), full(after, 'after'))];
      }
      case 'selfDepicted': return [markLine(label, before || meant.before.selfDepicted, after || meant.after.selfDepicted)];
      case 'sources': return [valueLine(label, word(sourcesLabels, before), word(sourcesLabels, after))];
      case 'level': case 'maxLevel': return [valueLine(label, word(levelLabels, before), word(levelLabels, after))];
      case 'explicitness': return [valueLine(label, word(explicitnessLabels, before), word(explicitnessLabels, after))];
      case 'paywall': return [valueLine(label, word(paywallLabels, before), word(paywallLabels, after))];
      case 'ai': case 'coverNsfw': case 'verified': case 'inRussian': return [markLine(label, before, after)];
      case 'name': return [{ label, text: after === channel.name ? `змінено на «${after}»` : 'змінено' }];
      case 'aliases': {
        const line = listLine(label, list(before), list(after));
        const added = (line?.added ?? []).filter(name => channel.aliases?.includes(name));
        return [added.length ? { label, added } : { label, text: 'змінено' }];
      }
      case 'links': return linkLines(list(before), list(after), channel);
      case 'sourceDescriptions': {
        const [old, next] = [list(before), list(after)].map(texts => new Map((texts as SourceDescription[]).map(item => [item.url, item.text])));
        const names = (urls: string[]) => [...new Set(urls.map(url => platformName(platformFromUrl(url))))];
        const [added, removed] = [names([...next.keys()].filter(url => !old.has(url))), names([...old.keys()].filter(url => !next.has(url)))];
        return [added.length || removed.length
          ? { label, ...(added.length ? { added } : {}), ...(removed.length ? { removed } : {}) } : { label, text: 'змінено' }];
      }
      case 'inactive': return [{ label, text: after ? `з ${formatDate((after as Inactive).since)}` : 'знято' }];
      default: return [textLine(label, before, after)];
    }
  }).filter(line => line !== null);
}

/**
 * The rows of a project's panel, the newest first. Two dates of its beginning are told apart: when it was submitted
 * (for the projects of the sheet, the answer of the form) and when its page appeared; the same moment is one row.
 * `projects`: the published ones, to name the project it was split from.
 */
export function projectHistory(entries: readonly HistoryEntry[], channel: Channel, projects: readonly Pick<Channel, 'id' | 'name' | 'slug'>[] = []): HistoryRow[] {
  const rows: HistoryRow[] = [];
  let created = false;
  for (const entry of entries) {
    if (entry.subject.kind !== 'project' || entry.subject.id !== channel.id) continue;
    const row = { key: entry.id, at: entry.appliedAt, origin: originLabels[entry.origin] ?? entry.origin, lines: [] };
    if (entry.action === 'created') {
      created = true;
      const from = entry.relation?.splitFrom && projects.find(project => project.id === entry.relation!.splitFrom);
      const same = !channel.submittedAt || Math.abs(Date.parse(channel.submittedAt) - Date.parse(entry.appliedAt)) < 60_000;
      rows.push({ ...row, title: same ? 'Проєкт додано до каталогу' : 'Створено сторінку',
        ...(from ? { source: { name: from.name, href: `/projects/${from.slug}/` } } : {}) });
      if (!same) rows.push({ key: `${channel.id}-submitted`, at: channel.submittedAt!, origin: originLabels.import, title: 'Проєкт запропоновано до каталогу', lines: [] });
    } else if (entry.action === 'updated') {
      const lines = linesOf(entry.changes ?? [], channel);
      if (lines.length) rows.push({ ...row, lines });
    }
  }
  if (!created && channel.submittedAt) rows.push({ key: `${channel.id}-submitted`, at: channel.submittedAt, origin: originLabels.import, title: 'Проєкт запропоновано до каталогу', lines: [] });
  return rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** The lines of edit-history.jsonl. */
export const parseHistory = (text: string): HistoryEntry[] => text.split('\n').filter(line => line.trim()).map(line => JSON.parse(line));

/** «06.12.2026, 14:05» in Kyiv time. */
export const historyTime = (iso: string) => new Intl.DateTimeFormat('uk-UA', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv',
}).format(new Date(iso));
