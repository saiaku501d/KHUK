// Visitors' suggestions of edits and of new projects: which fields can be suggested and how a suggestion is checked. The same
// rules run in the form (components/SuggestForm.astro), in the site's Worker (worker/suggestions.js) and in the local
// panel when it takes the suggestions. Nothing a visitor sends changes the catalog by itself: the moderator decides.
//
// A list goes as what to add and what to remove, not whole: the catalog may have changed since the page was built.
// Whether the values fit the project (its links, the dictionary of tags) is the panel's to know, not the Worker's.
import {
  activityDescriptions, activityLabels, categoryDescriptions, categoryOrder, kindDescriptions, kindLabels, originDescriptions, originLabels, sourcesDescriptions, sourcesLabels,
  commissionsNote, styleDescriptions, styleLabels, traitDescriptions, traitLabels,
} from './classification.ts';
import {
  depictedDescriptions, depictedLabels, explicitnessDescriptions, explicitnessLabels, interactionDescriptions, interactionLabels, levelDescriptions, levelLabels, levelNote,
  maxLevelNote, maxLevelOrder, paywallDescriptions, paywallLabels,
} from './channels.ts';
import { descriptionLimit, detectLanguage } from './descriptions.ts';
import { linkIssue } from './link-policy.ts';
import { isForeignPlatform, platformFromUrl } from './platforms.ts';

export type ListChange = { added: string[]; removed: string[] };
export type NewLink = { url: string; label?: string; private?: true };
/** Only what changes; an empty `label` takes the caption away, `inactive: null` — the link works again. */
export type LinkChange = { url: string; label?: string; private?: boolean; inactive?: { since?: string; note?: string } | null };
export type LinksChange = { added: NewLink[]; changed: LinkChange[]; removed: string[] };
export type SourceText = { url: string; text: string };
export type SuggestionChanges = Record<string, string | null | ListChange | LinksChange | SourceText[]>;
/** Of an edit to a project, or (`isNew`) of a project the catalog does not have: then the changes are from an empty record. */
export type Suggestion = { projectId?: string; isNew?: true; changes: SuggestionChanges; comment?: string; author?: string };

export type SuggestionOption = { value: string; label: string; description?: string };
export type SuggestionField = {
  label: string;
  /**
   * text — a line; names — other names, a list of the visitor's own; list — several of `options` (tags: of the dictionary
   * src/data/tags.json); choice — one of `options` or null; links; address — one address of the author's own; description — the catalog's own text; sources — texts of resources.
   */
  kind: 'text' | 'names' | 'list' | 'choice' | 'links' | 'address' | 'description' | 'sources';
  options?: SuggestionOption[];
  /** The name of «no value» of a choice. */
  none?: string;
  hint?: string;
  /** Its list in the guide: /guide/#<id>. */
  guide?: string;
};

const options = (labels: Record<string, string>, descriptions: Partial<Record<string, string>>, values = Object.keys(labels)): SuggestionOption[] =>
  values.map(value => ({ value, label: labels[value], description: descriptions[value] }));

export const suggestionFields: Record<string, SuggestionField> = {
  name: { label: 'Назва', kind: 'text' },
  aliases: { label: 'Інші назви', kind: 'names', hint: 'Через кому: стара назва, скорочення. Транслітерація не потрібна: її знає пошук.' },
  categories: { label: 'Категорії', kind: 'list', options: options(Object.fromEntries(categoryOrder.map(name => [name, name])), categoryDescriptions), guide: 'category',
    hint: 'Головне про проєкт; можна кілька.' },
  links: { label: 'Посилання', kind: 'links' },
  level: { label: 'Рівень відвертості', kind: 'choice', none: 'Не визначено', options: options(levelLabels, levelDescriptions), guide: 'level', hint: levelNote },
  maxLevel: { label: 'Найвідвертіше', kind: 'choice', none: 'Не визначено', options: options(levelLabels, levelDescriptions, [...maxLevelOrder]), guide: 'maxlevel', hint: maxLevelNote },
  explicitness: { label: 'Частка відвертого', kind: 'choice', none: 'Не вказано', options: options(explicitnessLabels, explicitnessDescriptions), guide: 'explicitness' },
  paywall: { label: 'Платний доступ', kind: 'choice', none: 'Немає', options: options(paywallLabels, paywallDescriptions), guide: 'paywall',
    hint: 'Донати, замовлення й мерч не рахуються.' },
  depicted: { label: 'У центрі уваги', kind: 'list', options: options(depictedLabels, depictedDescriptions), guide: 'depicted', hint: 'На кому зосереджено кадр, а не всі, хто в ньому є.' },
  interactions: { label: 'Взаємодії', kind: 'list', options: options(interactionLabels, interactionDescriptions), guide: 'interactions', hint: 'Що відбувається в кадрі. Ч — чоловік, Ж — жінка.' },
  kinds: { label: 'Вид вмісту', kind: 'list', options: options(kindLabels, kindDescriptions), guide: 'kind' },
  origin: { label: 'Походження', kind: 'list', options: options(originLabels, originDescriptions), guide: 'origin', hint: 'Обидва, якщо є і власне, і чуже.' },
  sources: { label: 'Джерела', kind: 'choice', none: 'Не вказано', options: options(sourcesLabels, sourcesDescriptions), guide: 'sources', hint: 'Лише для чужого вмісту.' },
  styles: { label: 'Стиль', kind: 'list', options: options(styleLabels, styleDescriptions), guide: 'style' },
  traits: { label: 'Особливості', kind: 'list', options: options(traitLabels, traitDescriptions), guide: 'trait' },
  activities: { label: 'Діяльність', kind: 'list', options: options(activityLabels, activityDescriptions), guide: 'activity', hint: 'Що проєкт робить, крім самого вмісту.' },
  commissionsUrl: { label: 'Умови замовлення', kind: 'address', hint: `Необовʼязково: сторінка з умовами й цінами, допис або контакт автора. ${commissionsNote}` },
  tags: { label: 'Теги', kind: 'list', guide: 'tags' },
  description: { label: 'Опис каталогу', kind: 'description', hint: 'Власними словами, українською. Абзаци — через порожній рядок.' },
  sourceDescriptions: { label: 'Описи з ресурсів', kind: 'sources' },
};

/**
 * The blocks of the form, as in the local panel: what is corrected most often is open, the rest is folded and says in
 * its heading what it holds now. Every field is in exactly one block (a test checks it).
 */
export const suggestionGroups: { id: string; title: string; open: boolean; fields: string[] }[] = [
  { id: 'main', title: 'Основне', open: true, fields: ['name', 'aliases', 'categories'] },
  { id: 'links', title: 'Посилання', open: true, fields: ['links'] },
  { id: 'level', title: 'Відвертість і хто в кадрі', open: true, fields: ['level', 'maxLevel', 'explicitness', 'paywall', 'depicted', 'interactions'] },
  { id: 'content', title: 'Що публікує й чиє це', open: false, fields: ['kinds', 'origin', 'sources', 'styles', 'traits', 'activities', 'commissionsUrl'] },
  { id: 'tags', title: 'Теги', open: false, fields: ['tags'] },
  { id: 'descriptions', title: 'Описи', open: false, fields: ['description', 'sourceDescriptions'] },
];

/** Of a new project: the links first, they are all it needs; texts of its resources wait until it is in the catalog. */
const notForNew = ['sourceDescriptions'];
export const newProjectGroups: typeof suggestionGroups = ['links', 'main', 'level', 'content', 'tags', 'descriptions'].map(id => {
  const group = suggestionGroups.find(item => item.id === id)!;
  return { ...group, fields: group.fields.filter(field => !notForNew.includes(field)) };
});

export const suggestionLimits = { name: 200, names: 20, url: 500, label: 100, note: 200, links: 10, values: 100, texts: 5, comment: 2000, author: 60 };
/** The whole request: room for the descriptions and everything else. */
export const suggestionSizeLimit = 64_000;

type Checked<T> = { value: T; error?: undefined } | { error: string; value?: undefined };

// Control characters and those that turn the direction of the text around: invisible, they would only mislead.
const invisible = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;
export const cleanLine = (value: unknown) => (typeof value === 'string' ? value.normalize('NFC').replace(invisible, '').replace(/\s+/g, ' ').trim() : '');
export const cleanText = (value: unknown) => (typeof value === 'string'
  ? value.normalize('NFC').replace(/\r\n?/g, '\n').replace(invisible, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() : '');

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toJSON()?.slice(0, 10) === value;
const wrongValue = 'неправильне значення. Оновіть сторінку й спробуйте ще раз.';
const wrong = { error: 'Неправильне значення. Оновіть сторінку й спробуйте ще раз.' };
const hasAddress = (value: string) => /https?:|www\.|[<>]/i.test(value);

function checkList(field: SuggestionField, raw: unknown, own: boolean): Checked<ListChange> {
  if (!isObject(raw) || !Array.isArray(raw.added) || !Array.isArray(raw.removed)) return wrong;
  if (raw.added.length + raw.removed.length > suggestionLimits.values) return wrong;
  const [added, removed] = [raw.added.map(cleanLine), raw.removed.map(cleanLine)];
  const all = [...added, ...removed];
  if (!all.length || all.some(value => !value) || new Set(all).size !== all.length) return wrong;
  if (field.options && all.some(value => !field.options!.some(option => option.value === value))) return wrong;
  if (all.some(value => value.length > suggestionLimits.name)) return { error: `${field.label}: не довше ${suggestionLimits.name} символів.` };
  if (own && added.length > suggestionLimits.names) return { error: `${field.label}: до ${suggestionLimits.names} за раз.` };
  if (own && added.some(hasAddress)) return { error: `${field.label}: без посилань.` };
  return { value: { added, removed } };
}

function checkLinks(raw: unknown): Checked<LinksChange> {
  if (!isObject(raw) || ![raw.added, raw.changed, raw.removed].every(Array.isArray)) return wrong;
  const [added, changed, removed] = [raw.added, raw.changed, raw.removed] as unknown[][];
  if (!added.length && !changed.length && !removed.length) return wrong;
  if (added.length > suggestionLimits.links) return { error: `Посилання: до ${suggestionLimits.links} нових за раз.` };
  if (changed.length + removed.length > suggestionLimits.values) return wrong;
  const result: LinksChange = { added: [], changed: [], removed: [] };
  const seen = new Set<string>();
  const once = (url: string) => !seen.has(url) && Boolean(seen.add(url));
  const label = (value: unknown): Checked<string> => {
    const text = cleanLine(value);
    return text.length > suggestionLimits.label || hasAddress(text) ? { error: `Посилання: підпис — до ${suggestionLimits.label} символів, без адрес.` } : { value: text };
  };
  for (const item of added) {
    if (!isObject(item)) return wrong;
    const url = cleanLine(item.url);
    const issue = url.length > suggestionLimits.url ? 'адреса задовга' : linkIssue(url);
    if (issue) return { error: `Посилання: ${url.slice(0, 80) || 'порожня адреса'} — ${issue}.` };
    if (!once(url)) return { error: `Посилання: ${url} — двічі.` };
    const caption = label(item.label);
    if (caption.error !== undefined) return caption;
    result.added.push({ url, ...(caption.value ? { label: caption.value } : {}), ...(item.private === true ? { private: true as const } : {}) });
  }
  // Links of the project are named by their addresses, whatever those are: some are older than the policy.
  const known = (url: unknown): url is string => typeof url === 'string' && url.length <= 1000 && /^https?:\/\//.test(url) && once(url);
  for (const item of changed) {
    if (!isObject(item) || !known(item.url)) return wrong;
    const next: LinkChange = { url: item.url };
    if (item.label !== undefined) {
      const caption = label(item.label);
      if (caption.error !== undefined) return caption;
      next.label = caption.value;
    }
    if (typeof item.private === 'boolean') next.private = item.private;
    if (item.inactive === null) next.inactive = null;
    else if (item.inactive !== undefined) {
      if (!isObject(item.inactive)) return wrong;
      const [since, note] = [cleanLine(item.inactive.since), cleanLine(item.inactive.note)];
      if (since && !isDay(since)) return { error: 'Посилання: з якого часу не працює — повна дата або порожньо.' };
      if (note.length > suggestionLimits.note) return { error: `Посилання: примітка — до ${suggestionLimits.note} символів.` };
      next.inactive = { ...(since ? { since } : {}), ...(note ? { note } : {}) };
    }
    if (Object.keys(next).length < 2) return wrong;
    result.changed.push(next);
  }
  for (const url of removed) {
    if (!known(url)) return wrong;
    result.removed.push(url);
  }
  return { value: result };
}

function checkSources(field: SuggestionField, raw: unknown): Checked<SourceText[]> {
  if (!Array.isArray(raw) || !raw.length) return wrong;
  if (raw.length > suggestionLimits.texts) return { error: `${field.label}: до ${suggestionLimits.texts} за раз.` };
  const result: SourceText[] = [];
  for (const item of raw) {
    if (!isObject(item) || typeof item.url !== 'string' || !/^https?:\/\//.test(item.url) || item.url.length > 1000 || result.some(entry => entry.url === item.url)) return wrong;
    const text = cleanText(item.text);
    if (!text) return { error: `${field.label}: порожній текст. Якщо опис треба прибрати, напишіть про це в коментарі.` };
    if (text.length > descriptionLimit) return { error: `${field.label}: не довше ${descriptionLimit} символів.` };
    if (detectLanguage(text) === 'ru') return { error: `${field.label}: російськомовні тексти не приймаються.` };
    result.push({ url: item.url, text });
  }
  return { value: result };
}

function checkField(key: string, raw: unknown): Checked<SuggestionChanges[string]> {
  if (!Object.hasOwn(suggestionFields, key)) return wrong;
  const field = suggestionFields[key];
  switch (field.kind) {
    case 'text': {
      const value = cleanLine(raw);
      if (!value) return { error: `${field.label}: не може бути порожньою.` };
      return value.length > suggestionLimits.name || hasAddress(value) ? { error: `${field.label}: до ${suggestionLimits.name} символів, без посилань.` } : { value };
    }
    case 'names': return checkList(field, raw, true);
    case 'list': return checkList(field, raw, false);
    case 'choice': return raw === null || field.options!.some(option => option.value === raw) ? { value: raw as string | null } : wrong;
    case 'links': return checkLinks(raw);
    case 'sources': return checkSources(field, raw);
    case 'address': {
      if (raw === null) return { value: null };
      const value = cleanLine(raw);
      const issue = value.length > suggestionLimits.url ? 'адреса задовга' : linkIssue(value);
      return issue ? { error: `${field.label}: ${issue}.` } : { value };
    }
    case 'description': {
      if (typeof raw !== 'string') return wrong;
      const value = cleanText(raw);
      if (value.length > descriptionLimit) return { error: `${field.label}: не довше ${descriptionLimit} символів.` };
      // The catalog writes in Ukrainian; a text too short to tell passes, the moderator reads it.
      return ['uk', ''].includes(detectLanguage(value)) ? { value } : { error: `${field.label}: лише українською.` };
    }
  }
}

/**
 * A suggestion as the form sends it, clean, or `error` in words for the visitor. Without changes it needs a comment: a
 * request the fields have no place for (the project stopped, the page should go). A new project needs a link.
 */
export function checkSuggestion(input: unknown): { suggestion: Suggestion; error?: undefined } | { error: string; suggestion?: undefined } {
  if (!isObject(input)) return wrong;
  const isNew = input.isNew === true;
  if (!isNew && (typeof input.projectId !== 'string' || !/^ch-[0-9a-f]{8}$/.test(input.projectId))) return { error: 'Невідомий проєкт.' };
  if (input.changes !== undefined && !isObject(input.changes)) return wrong;
  const changes: SuggestionChanges = {};
  for (const [key, raw] of Object.entries(input.changes ?? {})) {
    const checked = checkField(key, raw);
    // Which field: the visitor may have changed several.
    if (checked.error !== undefined) return { error: checked === wrong && Object.hasOwn(suggestionFields, key) ? `${suggestionFields[key].label}: ${wrongValue}` : checked.error };
    changes[key] = checked.value;
  }
  if (isNew) {
    if (Object.keys(changes).some(key => notForNew.includes(key))) return wrong;
    if (!(changes.links as LinksChange | undefined)?.added.length) return { error: 'Додайте посилання на проєкт: канал, сторінку чи сайт.' };
    if ((changes.links as LinksChange).added.every(link => isForeignPlatform(platformFromUrl(link.url)))) return { error: 'Додайте й власний ресурс проєкту: канал, сторінку чи сайт.' };
    // There is nothing to take away or to correct yet.
    if (Object.values(changes).some(value => isObject(value) && ((value.removed as unknown[]).length || (value as LinksChange).changed?.length))) return wrong;
  }
  const comment = cleanText(input.comment);
  if (comment.length > suggestionLimits.comment) return { error: `Коментар: не довше ${suggestionLimits.comment} символів.` };
  if (!Object.keys(changes).length && !comment) return { error: 'Змініть хоча б одне поле або напишіть коментар.' };
  const author = cleanLine(input.author);
  if (author.length > suggestionLimits.author || hasAddress(author)) return { error: `Підпис: до ${suggestionLimits.author} символів, без посилань.` };
  return { suggestion: { ...(isNew ? { isNew: true as const } : { projectId: input.projectId as string }), changes, ...(comment ? { comment } : {}), ...(author ? { author } : {}) } };
}
