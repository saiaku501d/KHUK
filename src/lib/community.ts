// The page of the community (src/pages/edits/index.astro): what of a visitor's suggestion everybody may see. The Worker
// (worker/suggestions.js) gives it, the page shows it, so the rules are here once. Never public: the suggested values, the
// comment, the signature and the address of a new project — those are for the moderator. Imported by the page's script: keep it light.

export const communityPath = '/edits/';
/** The page with the visitor's own suggestion found and marked. */
export const followPath = (ref: string) => `${communityPath}?ref=${ref}`;

/** Kinds of records in the lists of edits and suggestions, in words; the sign of each is in components/EditIcon.astro. */
export const editKinds = {
  added: 'Новий проєкт', split: 'Виокремлено', submitted: 'Запропоновано', edit: 'Правка', cover: 'Обкладинка',
  inactive: 'Неактивний', active: 'Знову активний', comment: 'Коментар',
} as const;
export type EditKind = keyof typeof editKinds;

/** How long the site shows a suggestion after the moderator's decision. */
export const decidedDays = 30;
/** …and one that waits for the decision: a queue nobody opens must not grow for ever. */
export const waitingDays = 180;

/** `new` — on the site; `taken` — in the moderator's queue. */
export type SuggestionStatus = 'new' | 'taken' | 'accepted' | 'rejected';
export type PublicSuggestion = {
  ref: string;
  createdAt: string;
  status: SuggestionStatus;
  /** The project an edit is of… */
  projectId?: string;
  /** …or where a suggested project is. */
  platform?: string;
  /** Names of the fields, without their values. */
  fields: string[];
};

/** The number a visitor is given: the beginning of the suggestion's id. */
export const suggestionRef = (id: string) => (/^[0-9a-f]{8}-/.test(id) ? id.slice(0, 8).toUpperCase() : undefined);
export const isRef = (value: unknown): value is string => typeof value === 'string' && /^[0-9A-F]{8}$/.test(value);

/** «06.12.2026, 14:05» in Kyiv time. */
export const kyivTime = (iso: string) => new Intl.DateTimeFormat('uk-UA', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv',
}).format(new Date(iso));

type Names = { projects: Record<string, [name: string, slug: string]>; fields: Record<string, string>; platforms: Record<string, string> };

/** The words of a row. A project that is not published is not named: visitors do not learn of those. */
export function suggestionRow({ projectId, platform, fields, status }: PublicSuggestion, names: Names) {
  const project = projectId && Object.hasOwn(names.projects, projectId) ? names.projects[projectId] : null;
  const label = (key: string) => (Object.hasOwn(names.fields, key) ? names.fields[key] : null);
  const asked = fields.map(label).filter(name => name !== null);
  const state = {
    new: { label: 'Отримано', tone: 'waiting' },
    taken: { label: 'На перевірці', tone: 'waiting' },
    // A comment alone changes nothing on the site, so nothing is to appear.
    accepted: fields.length || !projectId ? { label: 'Прийнято', tone: 'accepted', note: 'зʼявиться після оновлення сайту' } : { label: 'Опрацьовано', tone: 'accepted' },
    rejected: { label: 'Відхилено', tone: 'rejected' },
  }[status] as { label: string; tone: string; note?: string };
  return {
    kind: (!projectId ? 'added' : fields.length ? 'edit' : 'comment') as EditKind,
    subject: project ? project[0] : projectId ? 'Проєкт каталогу' : 'Проєкт, якого ще немає в каталозі',
    href: project ? `/projects/${project[1]}/` : null,
    what: projectId ? asked.join(', ') || (fields.length ? 'Зміни в полях' : 'Без змін у полях') : names.platforms[platform ?? ''] ?? 'Сайт',
    ...state,
  };
}
