// Builds docs/tags-proposal.md from data/review/tags-draft.json (the draft of tags taken from the comments).
// node scripts/render-tags-proposal.mjs — also checks that the draft covers every comment and names only known tags.
import { readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const draft = JSON.parse(await readFile(new URL('data/review/tags-draft.json', root), 'utf8'));
if (draft.appliedAt) {
  console.error(`Теги занесено в дані ${draft.appliedAt}: пропозиція — історичний документ. Теги тепер правляться в src/data/tags.json і channels.json.`);
  process.exit(1);
}
const channels = JSON.parse(await readFile(new URL('src/data/channels.json', root), 'utf8'));
const bySlug = new Map(channels.map(channel => [channel.slug, channel]));

const problems = [];
const known = new Map(draft.groups.flatMap(group => group.tags.map(tag => [tag, group])));
for (const [slug, entry] of Object.entries(draft.channels)) {
  if (!bySlug.has(slug)) problems.push(`немає каналу ${slug}`);
  for (const tag of entry.tags ?? []) if (!known.has(tag)) problems.push(`${slug}: тег «${tag}» не в жодній групі`);
}
for (const channel of channels) if (channel.comment && !draft.channels[channel.slug]) problems.push(`${channel.slug}: коментар не розібрано`);
const used = new Map();
for (const [slug, entry] of Object.entries(draft.channels)) for (const tag of entry.tags ?? []) used.set(tag, [...(used.get(tag) ?? []), slug]);
for (const tag of known.keys()) if (!used.has(tag)) problems.push(`тег «${tag}» нікому не призначено`);
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}

const name = slug => bySlug.get(slug).name.replaceAll('|', '\\|');
// Plain names: the file is read on GitHub, where the site's own addresses do not open.
const link = slug => name(slug);
const cell = text => String(text ?? '').replaceAll('|', '\\|').replaceAll('\n', ' / ');
const entries = Object.entries(draft.channels);
const withTags = entries.filter(([, entry]) => entry.tags?.length);

const lines = [
  '# Теги з коментарів — пропозиція на затвердження',
  '',
  '> Згенеровано з `data/review/tags-draft.json` (`node scripts/render-tags-proposal.mjs`). Правки — у JSON, потім перегенерувати.',
  '',
  `Коментар є у ${entries.length} каналів із ${channels.length}. З них теги отримують ${withTags.length}; ` +
    `${known.size} тегів у ${draft.groups.length} групах. Частина коментарів описує формат — його пропоную перенести в поле ` +
    '«Формат», а не в теги. Рівень відвертості, неактивність, «Хто зображений» і «Взаємодії» вже перенесено в дані ' +
    '(див. `docs/auto-assigned.md`).',
  '',
  '## Теги за групами',
  '',
];
for (const group of draft.groups) {
  lines.push(`### ${group.label}`, '', '| Тег | Каналів | Канали |', '| --- | ---: | --- |');
  for (const tag of group.tags) lines.push(`| ${tag} | ${used.get(tag).length} | ${used.get(tag).map(link).join(', ')} |`);
  lines.push('');
}

lines.push('## Не теги: що переходить в інші поля', '');
const moved = (label, pick) => {
  const rows = entries.filter(([slug, entry]) => pick(entry, bySlug.get(slug)));
  if (!rows.length) return;
  lines.push(`### ${label}`, '', '| Канал | Зараз у полі | Стане | Коментар зараз |', '| --- | --- | --- | --- |');
  for (const [slug, entry] of rows) {
    const channel = bySlug.get(slug);
    const [before, after] = pick(entry, channel);
    lines.push(`| ${link(slug)} | ${cell(before) || '—'} | ${cell(after)} | ${cell(channel.comment)} |`);
  }
  lines.push('');
};
moved('Формат', (entry, channel) => entry.format && [channel.format.join(', '), entry.format.join(', ')]);

lines.push('## Що лишається в коментарі', '', '| Канал | Коментар зараз | Лишається |', '| --- | --- | --- |');
for (const [slug, entry] of entries.filter(([, entry]) => entry.remainder))
  lines.push(`| ${link(slug)} | ${cell(bySlug.get(slug).comment)} | ${cell(entry.remainder)} |`);
lines.push('', 'В усіх інших каналах коментар після перенесення стає порожнім.', '');

lines.push('## Усі канали з коментарем', '', '| Канал | Категорія | Коментар зараз | Теги | Інше |', '| --- | --- | --- | --- | --- |');
for (const [slug, entry] of entries) {
  const channel = bySlug.get(slug);
  const other = [
    entry.format && `формат: ${entry.format.join(', ')}`,
  ].filter(Boolean).join('; ');
  lines.push(`| ${link(slug)} | ${cell(channel.category ?? channel.categories?.join(', '))} | ${cell(channel.comment)} | ${(entry.tags ?? []).join(', ') || '—'} | ${other || '—'} |`);
}
lines.push('');

lines.push('## Ухвалені рішення', '', ...(draft.decisions ?? []).map(decision => `- ${decision}`), '');
lines.push('## Питання до затвердження', '', ...(draft.questions.length
  ? draft.questions.map((question, i) => `${i + 1}. ${question}`)
  : ['Відкритих питань немає: пропозиція готова до занесення в дані.']), '');

await writeFile(new URL('docs/tags-proposal.md', root), `${lines.join('\n')}\n`);
console.log(`docs/tags-proposal.md: ${known.size} тегів, ${withTags.length} каналів з тегами.`);
