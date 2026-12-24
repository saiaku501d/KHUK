// The upkeep of the catalog, shown on the page of the community (src/pages/edits/index.astro) from src/data/maintenance.json:
// when each regular check last went over the whole catalog (`runs`, written by the scripts themselves) and the works
// planned ahead (`planned`, written in the local panel).
export const maintenanceTasks = {
  telegram: { label: 'Telegram', description: 'Підписники, описи каналів і дати останніх дописів — за ними видно, чи активний проєкт.' },
  youtube: { label: 'YouTube', description: 'Підписники й описи каналів.' },
  videos: { label: 'Відео', description: 'Нові відео каналів YouTube: сторінки проєктів і тематичні кутки.' },
  links: { label: 'Посилання', description: 'Чи відкриваються сторінки проєктів і авторів.' },
} as const;
export type MaintenanceTask = keyof typeof maintenanceTasks;

/** `at` is a day when only the day is known; `checked` — how many pages answered. */
export type MaintenanceRun = { at: string; checked: number };
export type PlannedWork = { id: string; from: string; to?: string; text: string };
export type Maintenance = { planned: PlannedWork[]; runs: Partial<Record<MaintenanceTask, MaintenanceRun>> };

export const plannedTextLimit = 300;

const day = 86_400_000;
/** When a planned work leaves the page; without an end of its own — a day after it began. */
export const plannedUntil = ({ from, to }: Pick<PlannedWork, 'from' | 'to'>) => (to ? Date.parse(to) : Date.parse(from) + day);

/** What is still ahead or going on, the nearest first. */
export const upcoming = (planned: readonly PlannedWork[], now = Date.now()) =>
  planned.filter(work => plannedUntil(work) > now).sort((a, b) => Date.parse(a.from) - Date.parse(b.from));

const format = (options: Intl.DateTimeFormatOptions) => (iso: string) =>
  new Intl.DateTimeFormat('uk-UA', { ...options, timeZone: 'Europe/Kyiv' }).format(new Date(iso)).replace(/\s*р\./, '');
const [date, time] = [format({ day: 'numeric', month: 'long', year: 'numeric' }), format({ hour: '2-digit', minute: '2-digit' })];

/** «28 грудня 2026, 10:00–12:00», «28 грудня 2026, 22:00 — 29 грудня 2026, 02:00». */
export function plannedWhen({ from, to }: Pick<PlannedWork, 'from' | 'to'>) {
  const start = `${date(from)}, ${time(from)}`;
  return !to ? start : date(from) === date(to) ? `${start}–${time(to)}` : `${start} — ${date(to)}, ${time(to)}`;
}

/** «22 грудня 2026», with the time when it is known. */
export const runWhen = ({ at }: Pick<MaintenanceRun, 'at'>) => (at.includes('T') ? `${date(at)}, ${time(at)}` : date(at));

const isTime = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value));

/** Problems of the file, for validate:data and the panel. */
export function maintenanceProblems(data: any): string[] {
  const where = 'maintenance.json';
  if (!Array.isArray(data?.planned) || typeof data.runs !== 'object' || data.runs === null) return [`${where}: має бути { planned: […], runs: {…} }`];
  const problems: string[] = [];
  data.planned.forEach((work: any, index: number) => {
    const problem = (text: string) => problems.push(`${where}, planned[${index}]: ${text}`);
    if (typeof work?.id !== 'string' || !work.id) problem('id: непорожній рядок');
    if (!isTime(work?.from)) problem('from: дата й час ISO');
    if (work?.to !== undefined && !isTime(work.to)) problem('to: дата й час ISO або без поля');
    else if (work?.to !== undefined && Date.parse(work.to) <= Date.parse(work.from)) problem('to: кінець має бути пізніше за початок');
    if (typeof work?.text !== 'string' || !work.text.trim() || work.text.length > plannedTextLimit) problem(`text: від 1 до ${plannedTextLimit} знаків`);
  });
  for (const [task, run] of Object.entries<any>(data.runs)) {
    if (!Object.hasOwn(maintenanceTasks, task)) problems.push(`${where}, runs.${task}: ${Object.keys(maintenanceTasks).join(', ')}`);
    else if (!(isTime(run?.at) || /^\d{4}-\d{2}-\d{2}$/.test(run?.at ?? '')) || Number.isNaN(Date.parse(run.at)) || !Number.isInteger(run.checked) || run.checked < 1)
      problems.push(`${where}, runs.${task}: at — дата ISO, checked — додатне ціле`);
  }
  return problems;
}
