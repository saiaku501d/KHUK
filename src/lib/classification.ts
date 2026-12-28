// What a project is, along separate axes (docs/classification.md). A category is what an editor picks and a visitor
// filters by; it means values of the other axes («Арт» → drawn, own work). Those values are not stored: filters and
// pages use the full set, the stored values with those of the categories.

export const kinds = ['drawn', 'comics', 'animation', '3d', 'photo', 'video', 'gif', 'text'] as const;
export type Kind = typeof kinds[number];
export const kindLabels: Record<Kind, string> = {
  drawn: 'Мальоване',
  comics: 'Комікси й манґа',
  animation: 'Анімація',
  '3d': '3D',
  photo: 'Фотографії',
  video: 'Відео',
  gif: 'Ґіф',
  text: 'Текст',
};
export const kindDescriptions: Record<Kind, string> = {
  drawn: 'Малюнки й арт — від руки чи цифрові. Історії в кадрах — «Комікси й манґа».',
  comics: 'Намальовані історії: комікси, манґа, манхва, додзінсі — власні, чужі чи в перекладі.',
  animation: 'Мальована чи компʼютерна анімація, що рухається. Зняте камерою — «Відео».',
  '3d': '3D-моделі й рендери, зокрема реалістичні.',
  photo: 'Фотознімки справжніх людей і речей. Намальоване — «Мальоване», рендери — «3D».',
  video: 'Зняті відео, зокрема відеоогляди й записи гри. Мальовані ролики — «Анімація».',
  gif: 'Короткі зациклені ролики без звуку.',
  text: 'Оповідання й інші тексти, де головне — написане.',
};

export const origins = ['own', 'others'] as const;
export type Origin = typeof origins[number];
export const originLabels: Record<Origin, string> = { own: 'Власне', others: 'Чуже' };
export const originDescriptions: Record<Origin, string> = {
  own: 'Вміст створює сам проєкт.',
  others: 'Проєкт публікує чужі роботи (зокрема в перекладі).',
};

/** The stored value: «both» is own and others' work in one project (an artist who translates too), when no category says it. */
export type StoredOrigin = Origin | 'both';
export const originsOf = (stored: StoredOrigin | null): Origin[] => (stored === 'both' ? [...origins] : stored ? [stored] : []);
export const storedOrigin = (values: readonly Origin[]): StoredOrigin | null => (values.length > 1 ? 'both' : values[0] ?? null);

/** The origins in words: «Власне», «Власне й чуже». */
export const originsText = (values: readonly Origin[]) =>
  values.map((origin, i) => i ? originLabels[origin].toLocaleLowerCase('uk') : originLabels[origin]).join(' й ');

/** For others' work only: whether the project names where it comes from. */
export const sourcesValues = ['with', 'without'] as const;
export type Sources = typeof sourcesValues[number];
export const sourcesLabels: Record<Sources, string> = { with: 'Із джерелами', without: 'Без джерел' };
export const sourcesDescriptions: Record<Sources, string> = {
  with: 'Чужі роботи — з посиланнями на авторів чи джерела.',
  without: 'Чужі роботи — без посилань на авторів чи джерела.',
};

/** How it looks: real people, or drawn and modelled; a project may have both (there is no «mixed» value). */
export const styles = ['real', 'anime'] as const;
export type Style = typeof styles[number];
export const styleLabels: Record<Style, string> = { real: 'Реальне', anime: 'Стилізоване' };
export const styleDescriptions: Record<Style, string> = {
  real: 'Справжні люди на фото й відео.',
  anime: 'Намальоване чи змодельоване: аніме, мультики, комікси, 3D — зокрема реалістичне.',
};

/** The styles in words, for the card: «Реальне», «Реальне й стилізоване». */
export function stylesText(values: readonly Style[]) {
  return values.map((style, i) => i ? styleLabels[style].toLocaleLowerCase('uk') : styleLabels[style]).join(' й ');
}

export const activities = ['community', 'contributions', 'commissions', 'merch', 'translations', 'reviews', 'news', 'blog', 'streams', 'vtubing', 'education', 'events', 'official'] as const;
export type Activity = typeof activities[number];
export const activityLabels: Record<Activity, string> = {
  community: 'Чат',
  contributions: 'Спільне наповнення',
  commissions: 'Замовлення',
  merch: 'Мерч і продаж',
  translations: 'Переклади',
  reviews: 'Огляди',
  news: 'Новини',
  blog: 'Блог',
  streams: 'Стріми',
  vtubing: 'Вітубінг',
  education: 'Просвітництво',
  events: 'Заходи',
  official: 'Офіційний канал проєкту',
};
/** The catalog knows only that an author takes commissions at all: nothing can tell it when they open or close. */
export const commissionsNote = 'Каталог не гарантує достовірності цієї інформації, уточнюйте в ресурсах автора.';
/** What an author of the category makes to order, for «Можна замовити …». */
const madeToOrder: Partial<Record<string, string>> = { Арт: 'малюнок', '3D моделі та анімації': '3D-модель чи анімацію', Переклад: 'переклад', Косплей: 'косплей' };
export const orderedWork = (categories: readonly string[]) => categories.map(name => madeToOrder[name]).find(Boolean) ?? 'роботу';
export const activityDescriptions: Record<Activity, string> = {
  community: 'Є де поспілкуватися: чат, група чи сервер Discord.',
  contributions: 'Вміст доповнюють самі користувачі: власними роботами й перекладами, через анкету, вікі чи пропозиції. Коментарі й опитування не рахуються.',
  commissions: `Автор створює роботи на замовлення («комішки»). ${commissionsNote}`,
  merch: 'Продаж товарів чи речей: наліпки, друк, костюми. Малюнок на замовлення — це «Замовлення».',
  translations: 'Переклад чужих робіт українською, розміщення чи облік таких перекладів.',
  reviews: 'Огляди, відгуки й летсплеї: ігри, аніме, товари.',
  news: 'Новини певної теми: анонси, релізи, оновлення.',
  blog: 'Особистий блог: думки, життя, спілкування з читачами.',
  streams: 'Прямі ефіри.',
  vtubing: 'Автор сам виступає як вітубер — з віртуальним аватаром. Роботи про вітуберів — тег «Вітубери».',
  education: 'Просвіта: стосунки, здоровʼя, безпека практик.',
  events: 'Організація чи анонси подій.',
  official: 'Канал сайту, студії чи іншого більшого проєкту.',
};

/** Marks a project may have besides the axes: generated images; the owner in their own photos and videos. */
export const traits = ['ai', 'self'] as const;
export type Trait = typeof traits[number];
export const traitLabels: Record<Trait, string> = { ai: 'ШІ-генерація', self: 'Автор у кадрі' };
export const traitDescriptions: Record<Trait, string> = {
  ai: 'Помітна частина вмісту згенерована нейромережами.',
  self: 'Власник сам на своїх фото й відео, хай і без відвертого: ведучий у кадрі теж рахується, сам голос — ні.',
};

/** What a category means. Tags are names of src/data/tags.json. */
export type Meaning = {
  kinds?: Kind[];
  origin?: Origin;
  styles?: Style[];
  selfDepicted?: true;
  activities?: Activity[];
  tags?: string[];
};

/** Categories renamed since they were first stored: old edits of the history keep the old name, pages show the new one. */
export const renamedCategories: Partial<Record<string, string>> = { 'Сайти': 'Ініціативи' };
/** The same for tags. */
export const renamedTags: Partial<Record<string, string>> = { 'Аніме': 'Аніме й манґа' };

/**
 * The categories, in the order of the categories page, the home page and a project's list (as the owner set it:
 * animation, 3D, art first, then from the most unique content to the least), with what each means. The list is closed:
 * a new category is added here with its meaning.
 */
export const categoryMeanings: Record<string, Meaning> = {
  'Анімації': { kinds: ['animation'], origin: 'own' },
  '3D моделі та анімації': { kinds: ['3d'], origin: 'own' },
  // Channels of artists only: others' art is «Добірки» with the kind «Мальоване».
  'Арт': { kinds: ['drawn'], origin: 'own' },
  'Проза': { kinds: ['text'], origin: 'own' },
  'Косплей': { kinds: ['photo'], origin: 'own', styles: ['real'], selfDepicted: true, tags: ['Косплей'] },
  // The owners post their own explicit photos or videos (an OnlyFans of sorts on other platforms); which of the two — apart.
  'Приватне': { origin: 'own', styles: ['real'], selfDepicted: true },
  'Відео': { kinds: ['video'], origin: 'own' },
  // One's own word about others' games, anime and the like; retelling and reposting — «Новини».
  'Огляди': { origin: 'own', activities: ['reviews'] },
  // The main thing of the project; beside something else it is the activity alone.
  'Просвіта': { origin: 'own', activities: ['education'] },
  'Переклад': { origin: 'others', activities: ['translations'] },
  'Мерч': { activities: ['merch'] },
  // Something done for the community; what it publishes and whose — apart: a wiki, a library of translations and an event differ.
  'Ініціативи': {},
  'Новини': { origin: 'others', activities: ['news'] },
  'Добірки': { origin: 'others' },
};

export const categoryOrder = Object.keys(categoryMeanings);

/** What a category is: a hint beside it on the site and in the panel, and its line in the guide. */
export const categoryDescriptions: Partial<Record<string, string>> = {
  'Анімації': 'Автор чи студія створює власну анімацію.',
  '3D моделі та анімації': 'Автор створює власні 3D-моделі, рендери чи 3D-анімацію.',
  'Арт': 'Канал художника з власними малюнками.',
  'Проза': 'Власні оповідання й інші тексти.',
  'Косплей': 'Косплеєр чи косплеєрка у власних образах.',
  'Приватне': 'Власники викладають власні відверті фото чи відео.',
  'Відео': 'Власні зняті відео. Відеоогляди й летсплеї — «Огляди».',
  'Огляди': 'Автор сам розповідає про ігри, аніме, манґу чи товари: огляди, відгуки, летсплеї.',
  'Просвіта': 'Автор сам розповідає про сексуальність: здоровʼя, стосунки, згоду, безпеку практик.',
  'Переклад': 'Автор чи команда перекладає чужі роботи українською: манґу, комікси, ігри. Читанка з перекладами різних команд — «Ініціативи».',
  'Мерч': 'Продаж товарів: наліпки, друк, костюми.',
  'Ініціативи': 'Справа для спільноти, а не власний вміст: читанка, вікі, каталог, подія чи збір. Рубрика чи серія дописів — частина свого каналу.',
  'Новини': 'Переказує чи передруковує новини певної теми: анонси, релізи, оновлення. Власна думка автора — «Огляди».',
  'Добірки': 'Канал збирає й публікує чужі роботи. Сайт чи перелік для спільноти — «Ініціативи».',
};

/** The stored classification of a project: what its categories do not already say. */
export type StoredClassification = {
  categories: string[];
  kinds: Kind[];
  origin: StoredOrigin | null;
  sources: Sources | null;
  ai: boolean;
  styles: Style[];
  selfDepicted: boolean;
  activities: Activity[];
  tags: string[];
};

const inOrder = <T extends string>(order: readonly T[], values: Iterable<T>) => {
  const set = new Set(values);
  return order.filter(value => set.has(value));
};

/** What the categories mean together; `from` names a category behind each value, for messages. */
export function implied(categories: readonly string[]) {
  const result = {
    kinds: new Map<Kind, string>(),
    origins: new Map<Origin, string>(),
    styles: new Map<Style, string>(),
    selfDepicted: null as string | null,
    activities: new Map<Activity, string>(),
    tags: new Map<string, string>(),
  };
  for (const category of categories) {
    const meaning = categoryMeanings[category];
    if (!meaning) continue;
    for (const kind of meaning.kinds ?? []) if (!result.kinds.has(kind)) result.kinds.set(kind, category);
    if (meaning.origin && !result.origins.has(meaning.origin)) result.origins.set(meaning.origin, category);
    for (const style of meaning.styles ?? []) if (!result.styles.has(style)) result.styles.set(style, category);
    if (meaning.selfDepicted && !result.selfDepicted) result.selfDepicted = category;
    for (const activity of meaning.activities ?? []) if (!result.activities.has(activity)) result.activities.set(activity, category);
    for (const tag of meaning.tags ?? []) if (!result.tags.has(tag)) result.tags.set(tag, category);
  }
  return result;
}

/** The full classification of a project: the stored values with those its categories mean. */
export function classification(project: StoredClassification) {
  const meant = implied(project.categories);
  const full = inOrder(origins, [...meant.origins.keys(), ...originsOf(project.origin)]);
  return {
    kinds: inOrder(kinds, [...meant.kinds.keys(), ...project.kinds]),
    origins: full,
    sources: full.includes('others') ? project.sources : null,
    styles: inOrder(styles, [...meant.styles.keys(), ...project.styles]),
    traits: inOrder(traits, [...(project.ai ? ['ai' as const] : []), ...(project.selfDepicted || meant.selfDepicted ? ['self' as const] : [])]),
    activities: inOrder(activities, [...meant.activities.keys(), ...project.activities]),
    /** Stored tags first, in their dictionary order; those of the categories after. */
    tags: [...new Set([...project.tags, ...meant.tags.keys()])],
  };
}

/** The stored values without those the categories already mean: what the panel writes. */
export function withoutImplied<T extends StoredClassification>(project: T): T {
  const meant = implied(project.categories);
  return {
    ...project,
    kinds: project.kinds.filter(kind => !meant.kinds.has(kind)),
    origin: storedOrigin(originsOf(project.origin).filter(origin => !meant.origins.has(origin))),
    styles: project.styles.filter(style => !meant.styles.has(style)),
    selfDepicted: project.selfDepicted && !meant.selfDepicted,
    activities: project.activities.filter(activity => !meant.activities.has(activity)),
    tags: project.tags.filter(tag => !meant.tags.has(tag)),
  };
}

/** Repetitions and contradictions between the categories and the stored values, each a line for validate-data. */
export function classificationProblems(project: StoredClassification) {
  const problems: string[] = [];
  const meant = implied(project.categories);
  const extra = (field: string, value: string, category: string) =>
    problems.push(`${field}: «${value}» зайве — випливає з категорії «${category}»`);
  for (const kind of project.kinds) if (meant.kinds.has(kind)) extra('kinds', kind, meant.kinds.get(kind)!);
  for (const style of project.styles) if (meant.styles.has(style)) extra('styles', style, meant.styles.get(style)!);
  for (const activity of project.activities) if (meant.activities.has(activity)) extra('activities', activity, meant.activities.get(activity)!);
  for (const tag of project.tags) if (meant.tags.has(tag)) extra('tags', tag, meant.tags.get(tag)!);
  if (project.selfDepicted && meant.selfDepicted) extra('selfDepicted', 'true', meant.selfDepicted);
  for (const origin of originsOf(project.origin)) if (meant.origins.has(origin)) extra('origin', origin, meant.origins.get(origin)!);
  if (project.sources && ![...meant.origins.keys(), ...originsOf(project.origin)].includes('others'))
    problems.push('sources: лише для чужого вмісту (походження «Чуже»)');
  return problems;
}
