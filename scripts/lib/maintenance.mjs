// src/data/maintenance.json: the scripts put here when they last went over the whole catalog, the panel («Обслуговування»)
// — the works planned ahead. The page of the community shows both (src/lib/maintenance.ts). No HTML here.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { cleanLine } from '../../src/lib/suggestions.ts';
import { maintenanceProblems, plannedTextLimit, plannedUntil } from '../../src/lib/maintenance.ts';
import { EditProblem, kyivNow, writeChannels } from './channel-editor.mjs';
import { parseTimestamp } from './sheet-import.mjs';

export const maintenanceFile = fileURLToPath(new URL('../../src/data/maintenance.json', import.meta.url));

/** A broken file (a trace of a merge) stops the edit; no file yet is an empty one. */
export async function readMaintenance(file = maintenanceFile) {
  let data;
  try {
    data = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return { planned: [], runs: {} };
    if (!(error instanceof SyntaxError)) throw error;
  }
  const problems = data ? maintenanceProblems(data) : ['не JSON'];
  if (problems.length) throw new EditProblem(`Файл ${file} з помилками: ${problems.join('; ')}.`);
  return data;
}

/** A check that has gone over the whole catalog: not a trial, not of some projects only. */
export async function recordRun(task, checked, { file = maintenanceFile, now = kyivNow() } = {}) {
  const data = await readMaintenance(file);
  await writeChannels(file, { ...data, runs: { ...data.runs, [task]: { at: now, checked } } });
}

/** «2026-12-28T10:00» of the form, by the clock of Kyiv. */
const kyivMoment = value => {
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(value ?? '');
  return parts ? parseTimestamp(`${parts[3]}.${parts[2]}.${parts[1]} ${parts[4]}:00`) : null;
};

export function addPlanned(data, form, { now = Date.now() } = {}) {
  const [from, to, text] = [kyivMoment(form.get('from')), kyivMoment(form.get('to')), cleanLine(form.get('text'))];
  if (!from) throw new EditProblem('Вкажіть, коли роботи починаються.');
  if (form.get('to') && !to) throw new EditProblem('Кінець робіт: дата й час.');
  if (to && Date.parse(to) <= Date.parse(from)) throw new EditProblem('Кінець робіт має бути пізніше за початок.');
  if (!text || text.length > plannedTextLimit) throw new EditProblem(`Напишіть, що планується: до ${plannedTextLimit} знаків.`);
  const work = { id: randomUUID(), from, ...(to ? { to } : {}), text };
  if (plannedUntil(work) <= now) throw new EditProblem('Ці роботи вже минули: на сайті їх не буде видно.');
  return { ...data, planned: [...data.planned, work].sort((a, b) => Date.parse(a.from) - Date.parse(b.from)) };
}

export const removePlanned = (data, id) => ({ ...data, planned: data.planned.filter(work => work.id !== id) });
