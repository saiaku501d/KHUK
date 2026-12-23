// Whether the links of the catalog still open: npm run check:links. Changes no project: it names the links to look at,
// and the day of the check goes to src/data/maintenance.json; the panel shows them too («Перевірити посилання»). See scripts/lib/link-check.mjs.
//   npm run check:links -- --delay 1500   # pause between pages of one site, ms (default 500)
// In the cloud environment Node's fetch needs NODE_USE_ENV_PROXY=1; blocked hosts come out as «не вдалося зʼясувати».
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { readAuthors } from './lib/author-editor.mjs';
import { kyivNow, readChannels } from './lib/channel-editor.mjs';
import { checkTargets, deadAfter, linkTargets, nextReport, readLinkReport, suspectLinks, writeLinkReport } from './lib/link-check.mjs';
import { recordRun } from './lib/maintenance.mjs';

const data = name => fileURLToPath(new URL(`../src/data/${name}.json`, import.meta.url));
const { values } = parseArgs({ options: { delay: { type: 'string', default: '500' } } });
const targets = linkTargets(await readChannels(data('channels')), await readAuthors(data('authors')));
console.log(`Перевіряю посилань: ${targets.length}…`);
const results = await checkTargets(targets, { gap: Number(values.delay) || 0, onResult: (target, { result, note }) => { if (result !== 'ok') console.log(`${result === 'dead' ? '✕' : '?'} ${target.name} · ${target.url}: ${note}`); } });
const { report, broken } = nextReport(await readLinkReport(), results, kyivNow().slice(0, 10));
const count = result => [...results.values()].filter(outcome => outcome.result === result).length;
console.log(`\nВідкриваються: ${count('ok')}. Не відкриваються: ${count('dead')}. Не вдалося зʼясувати: ${count('unsure')}. Не перевіряються (сайт не дає відрізнити): ${count('skipped')}.`);
if (broken) {
  console.error('Забагато невдач за один запуск — схоже на збій мережі, результат не враховано.');
  process.exitCode = 1;
} else {
  await writeLinkReport(report);
  await recordRun('links', count('ok') + count('dead'));
  const suspects = suspectLinks(report);
  const list = targets.filter(target => suspects.has(target.url));
  if (list.length) console.log(`\nПереглянути й, якщо нової адреси немає, позначити «не працює»:\n${list.map(target =>
    `  ${target.name} · ${target.url} — http://127.0.0.1:4311/${target.kind}?id=${target.id}`).join('\n')}`);
  const waiting = count('dead') - list.length;
  if (waiting > 0) console.log(`\nЩе ${waiting} не відкрилися вперше: до переліку потраплять після ${deadAfter} запусків поспіль.`);
}
