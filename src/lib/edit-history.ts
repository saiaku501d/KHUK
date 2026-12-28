// The history of a project: rows of its side panel (components/EditHistory.astro) and the pages of single edits
// (/edits/<id>/), from src/data/edit-history.jsonl (written by scripts/lib/edit-history.mjs).
//
// What is public: values of closed lists (levels, categories, tags…) are shown whole, before and after. Free text —
// names, addresses, descriptions, comments — is shown only while it is still on the page of the project: what an author
// asked to remove, or a moderator took away, must not come back through the history. Authors are not shown on the site
// yet, so edits of them are left out; deleted and unpublished projects have no page and so no history.
import { shortAddress } from './addresses.ts';
import {
  activities, activityLabels, categoryOrder, implied, kindLabels, kinds, originLabels as ownershipLabels, originsOf, origins, renamedCategories, renamedTags, sourcesLabels, styleLabels, styles, traitLabels,
  type StoredOrigin,
} from './classification.ts';
import {
  depictedLabels, explicitnessLabels, formatDate, interactionLabels, levelLabels, linkRoles, paywallLabels, privateLinkLabel, skipVideosLabel, subscribersLabel, type Channel,
  type ChannelLink, type Inactive, type SourceDescription,
} from './channels.ts';
import { corners } from './corners.ts';
import { kyivTime, type EditKind } from './community.ts';
import { descriptionLanguages } from './descriptions.ts';
import { platformFromUrl, platformName } from './platforms.ts';

type Change = { field: string; before?: unknown; after?: unknown };
export type HistoryEntry = {
  id: string;
  subject: { kind: 'project' | 'author'; id: string };
  name: string;
  appliedAt: string;
  origin: string;
  /** The signature of the visitor whose suggestion it was. */
  author?: string;
  /** Its number (src/lib/community.ts). */
  ref?: string;
  action: 'created' | 'updated' | 'deleted';
  changes?: Change[];
  relation?: { splitFrom?: string; movedTo?: string };
  /** Restored from git: may join several saves made before that commit. */
  commit?: string;
};

/** A changed field: its values in words before and after, a line for each; none is «—». */
export type HistoryField = { field: string; label: string; before: string[]; after: string[] };
export type HistoryRow = {
  key: string; at: string; origin: string;
  /** A visitor's signature. */
  author?: string;
  /** Suggested by a visitor. */
  byVisitor?: true;
  /** The number of the visitor's suggestion. */
  ref?: string;
  /** What kind of record it is, for its sign. */
  kind: EditKind;
  /** What happened, when it is not a change of fields: the project submitted, its page created. */
  title?: string;
  /** The project this one was split from. */
  source?: { name: string; href: string };
  fields: HistoryField[];
  restored?: true;
  /** The page of the edit. */
  id: string;
};

const originLabels: Record<string, string> = { editor: 'Редактор', kkhui: 'Дані з KKHUI', import: 'Таблиця каналів', community: 'Пропозиція відвідувача' };

/** Every field an edit may have, with its caption; null: not public. */
export const historyFieldLabels: Record<string, string | null> = {
  name: 'Назва', aliases: 'Інші назви', slug: 'Адреса сторінки', links: 'Посилання',
  categories: 'Категорії', kinds: 'Вид вмісту', origin: 'Походження', sources: 'Джерела', ai: traitLabels.ai, styles: 'Стиль',
  selfDepicted: traitLabels.self, activities: 'Діяльність', commissionsUrl: 'Умови замовлення', tags: 'Теги',
  explicitness: 'Частка відвертого', paywall: 'Платний доступ', level: 'Рівень відвертості', maxLevel: 'Найвідвертіше',
  depicted: 'Хто зображений', interactions: 'Взаємодії',
  comment: 'Коментар', description: 'Опис каталогу', sourceDescriptions: 'Описи з ресурсів', cover: 'Обкладинка', coverNsfw: 'Позначка NSFW на обкладинці',
  inactive: 'Неактивність', verified: 'Перевірено', notInCorners: 'Не в кутках', inRussian: 'Ведеться російською', authorIds: null,
};

/** The badge of a field in the panel, where its caption is long. */
const shortLabels: Record<string, string> = {
  level: 'Рівень', explicitness: 'Частка', sourceDescriptions: 'Описи', description: 'Опис', coverNsfw: 'NSFW', inRussian: 'Російською', slug: 'Адреса',
};
export const historyBadge = ({ field, label }: Pick<HistoryField, 'field' | 'label'>) => shortLabels[field] ?? label;

const historyFieldsOrder = Object.keys(historyFieldLabels);
/** Instead of a text that is not on the page any more. */
export const goneText = 'на сторінці цього вже немає, тому не показано';

const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);
const words = (labels: Record<string, string>, value: unknown) => (value === null || value === undefined ? [] : [labels[String(value)] ?? String(value)]);
const mark = (value: unknown) => [value ? 'Так' : 'Ні'];
const named = (order: readonly string[], labels: Record<string, string>, values: Iterable<string>) => {
  const rank = (value: string) => (order.includes(value) ? order.indexOf(value) : order.length);
  return [...new Set(values)].sort((a, b) => rank(a) - rank(b)).map(value => labels[value] ?? value);
};

/** The links that differ, each a line; when only their order does, all of them. */
function linkValues(before: ChannelLink[], after: ChannelLink[], channel: Channel, reveal: boolean) {
  const current = new Map(channel.links.map(link => [link.url, link]));
  const line = (link: ChannelLink, other?: ChannelLink) => {
    const now = current.get(link.url);
    const name = link.label && (reveal || link.label === now?.label) ? link.label : platformName(link.platform);
    const notes = [
      link.role && linkRoles[link.role].toLocaleLowerCase('uk'),
      link.private && privateLinkLabel.toLocaleLowerCase('uk'),
      link.skipVideos && skipVideosLabel.toLocaleLowerCase('uk'),
      link.level && levelLabels[link.level].toLocaleLowerCase('uk'),
      link.inactive && `не працює з ${formatDate(link.inactive.since)}`,
      other && JSON.stringify([link.subscribers?.count, link.subscribers?.below]) !== JSON.stringify([other.subscribers?.count, other.subscribers?.below])
        && (subscribersLabel(link.subscribers) || 'підписників не вказано'),
    ].filter(Boolean);
    return `${name} — ${reveal ? link.url : now ? shortAddress(link.url) : goneText}${notes.length ? ` (${notes.join(', ')})` : ''}`;
  };
  const side = (links: ChannelLink[], others: ChannelLink[]) => links.flatMap(link => {
    const other = others.find(item => item.url === link.url);
    return other && line(link, other) === line(other, link) ? [] : [line(link, other)];
  });
  const result = { before: side(before, after), after: side(after, before) };
  return result.before.length || result.after.length ? result : { before: before.map(link => line(link)), after: after.map(link => line(link)) };
}

/** The texts that differ, each with its resource; a text is given while the page shows it (never a Russian one). */
function descriptionValues(before: SourceDescription[], after: SourceDescription[], channel: Channel, reveal: boolean) {
  const line = (item: SourceDescription) => {
    const shown = reveal || item.language !== 'ru' && channel.sourceDescriptions.some(now => now.url === item.url && now.text === item.text);
    return `${platformName(platformFromUrl(item.url))} (${descriptionLanguages[item.language] ?? item.language}): ${shown ? item.text : goneText}`;
  };
  const side = (items: SourceDescription[], others: SourceDescription[]) =>
    items.filter(item => !others.some(other => other.url === item.url && other.text === item.text && other.language === item.language)).map(line);
  return { before: side(before, after), after: side(after, before) };
}

/** The public view of changes; `reveal` — the moderator's, with every text as it is (the panel's queue of suggestions). */
export function changedFields(changes: Change[], channel: Channel, { reveal = false } = {}): HistoryField[] {
  // What categories mean is not stored: a value that moves between «chosen» and «meant by a category» has not changed.
  const categories = changes.find(change => change.field === 'categories');
  const meant = { before: implied(list(categories?.before)), after: implied(list(categories?.after)) };
  const visible = (shown: readonly unknown[]) => (value: unknown) => (value ? [reveal || shown.includes(value) ? String(value) : goneText] : []);
  const values = ({ field, before, after }: Change): { before: string[]; after: string[]; always?: boolean } => {
    const both = (show: (value: unknown, side: 'before' | 'after') => string[]) => ({ before: show(before, 'before'), after: show(after, 'after') });
    /** A text: hidden on both sides, it still has changed. */
    const text = (show: (value: unknown) => string[]) => ({ ...both(show), always: true });
    const axis = (key: 'kinds' | 'styles' | 'activities' | 'tags', order: readonly string[], labels: Record<string, string> = {}) =>
      both((value, side) => named(order, labels, [...list(value), ...meant[side][key].keys()]));
    switch (field) {
      case 'categories': return both(value => named(categoryOrder, {}, list(value).map(name => renamedCategories[String(name)] ?? name)));
      case 'kinds': return axis('kinds', kinds, kindLabels);
      case 'styles': return axis('styles', styles, styleLabels);
      case 'activities': return axis('activities', activities, activityLabels);
      case 'tags': return axis('tags', [], renamedTags as Record<string, string>);
      case 'depicted': return both(value => named(Object.keys(depictedLabels), depictedLabels, list(value)));
      case 'interactions': return both(value => named(Object.keys(interactionLabels), interactionLabels, list(value)));
      case 'notInCorners': return both(value => corners.filter(corner => list(value).includes(corner.id)).map(corner => corner.name));
      case 'origin': return both((value, side) => named(origins, ownershipLabels, [...originsOf((value ?? null) as StoredOrigin | null), ...meant[side].origins.keys()]));
      case 'selfDepicted': return both((value, side) => mark(value || meant[side].selfDepicted));
      case 'sources': return both(value => words(sourcesLabels, value));
      case 'level': case 'maxLevel': return both(value => words(levelLabels, value));
      case 'explicitness': return both(value => words(explicitnessLabels, value));
      case 'paywall': return both(value => words(paywallLabels, value));
      case 'ai': case 'coverNsfw': case 'verified': case 'inRussian': return both(mark);
      case 'name': case 'slug': return text(visible([channel.name, channel.slug, ...(channel.aliases ?? [])]));
      case 'aliases': return text(value => list(value).flatMap(visible([channel.name, ...(channel.aliases ?? [])])));
      case 'commissionsUrl': return text(visible([channel.commissionsUrl]));
      case 'comment': return text(visible([channel.comment]));
      case 'description': return text(visible([channel.description]));
      case 'cover': return text(value => (value ? [value === channel.cover ? 'Нинішня обкладинка' : 'Інша обкладинка'] : []));
      case 'links': return linkValues(list(before), list(after), channel, reveal);
      case 'sourceDescriptions': return descriptionValues(list(before), list(after), channel, reveal);
      case 'inactive': return both(value => (value ? [[`з ${formatDate((value as Inactive).since)}`,
        (value as Inactive).note === channel.inactive?.note && channel.inactive?.note].filter(Boolean).join(' · ')] : []));
      default: return text(visible([]));
    }
  };
  return changes.flatMap(change => {
    const label = Object.hasOwn(historyFieldLabels, change.field) ? historyFieldLabels[change.field] : null;
    if (label === null) return [];
    const { before, after, always } = values(change);
    return always || JSON.stringify(before) !== JSON.stringify(after) ? [{ field: change.field, label, before, after }] : [];
  }).sort((a, b) => historyFieldsOrder.indexOf(a.field) - historyFieldsOrder.indexOf(b.field));
}

/** Of an edit: its only subject when it has one worth telling apart — the activity of the project, its cover. */
function editKind(fields: readonly HistoryField[]): EditKind {
  const activity = fields.find(({ field }) => field === 'inactive');
  if (activity) return activity.after.length ? 'inactive' : 'active';
  return fields.every(({ field }) => field === 'cover' || field === 'coverNsfw') ? 'cover' : 'edit';
}

/**
 * The rows of a project's panel, the newest first. Two dates of its beginning are told apart: when it was submitted
 * (for the projects of the sheet, the answer of the form) and when its page appeared; the same moment is one row.
 * `projects`: the published ones, to name the project it was split from.
 */
export function projectHistory(entries: readonly HistoryEntry[], channel: Channel, projects: readonly Pick<Channel, 'id' | 'name' | 'slug'>[] = []): HistoryRow[] {
  const rows: HistoryRow[] = [];
  for (const entry of entries) {
    if (entry.subject.kind !== 'project' || entry.subject.id !== channel.id) continue;
    const id = entry.id.replace(/^history-/, '');
    const row: HistoryRow = {
      key: entry.id, id, at: entry.appliedAt, origin: originLabels[entry.origin] ?? entry.origin, ...(entry.author ? { author: entry.author } : {}), ...(entry.origin === 'community' ? { byVisitor: true as const } : {}), ...(entry.ref ? { ref: entry.ref } : {}), kind: 'edit', fields: [], ...(entry.commit && entry.action === 'updated' ? { restored: true } : {}),
    };
    if (entry.action === 'created') {
      const from = projects.find(project => project.id === entry.relation?.splitFrom);
      const same = !channel.submittedAt || Math.abs(Date.parse(channel.submittedAt) - Date.parse(entry.appliedAt)) < 60_000;
      const source = from ? { source: { name: from.name, href: `/projects/${from.slug}/` } } : {};
      rows.push({ ...row, kind: from ? 'split' : 'added', title: same ? 'Додано до каталогу' : 'Створено сторінку', ...source });
      // The same page tells of both.
      if (!same) rows.push({ ...row, kind: 'submitted', key: `${entry.id}-submitted`, at: channel.submittedAt!, origin: originLabels.import, title: 'Запропоновано до каталогу' });
    } else if (entry.action === 'updated') {
      const fields = changedFields(entry.changes ?? [], channel);
      if (fields.length) rows.push({ ...row, kind: editKind(fields), fields });
    }
  }
  return rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/**
 * The edits of the whole catalog for the page of the community, the newest first. The first import of the sheet is not
 * here: more than a hundred records of one moment. Only published projects have a history to show.
 */
export function catalogHistory(entries: readonly HistoryEntry[], projects: readonly Channel[]) {
  const own = Map.groupBy(entries, entry => entry.subject.id);
  return projects.flatMap(channel => projectHistory(own.get(channel.id) ?? [], channel, projects)
    .filter(row => row.origin !== originLabels.import).map(row => ({ ...row, project: channel })))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export const editPath = ({ id }: Pick<HistoryRow, 'id'>) => `/edits/${id}/`;

/** The lines of edit-history.jsonl. */
export const parseHistory = (text: string): HistoryEntry[] => text.split('\n').filter(line => line.trim()).map(line => JSON.parse(line));

export const historyTime = kyivTime;
