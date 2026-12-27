// «Бере замовлення»: a value of «Діяльність» with an optional address of the terms, from the form and the panel to the site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { linkTargets } from '../scripts/lib/link-check.mjs';
import { listViews, editorPage, knownValues } from '../scripts/lib/editor-pages.mjs';
import { settled } from '../scripts/lib/channel-editor.mjs';
import { withSuggestion } from '../scripts/lib/suggestions.mjs';
import { validateChannels } from '../scripts/validate-data.mjs';
import { channelFacets } from '../src/lib/channels.ts';
import { commissionsNote, orderedWork } from '../src/lib/classification.ts';
import { changedFields } from '../src/lib/edit-history.ts';
import { searchTexts } from '../src/lib/search-texts.ts';
import { checkSuggestion } from '../src/lib/suggestions.ts';

const terms = 'https://kotyky.carrd.co/#terms';
const base = settled({
  id: 'ch-00000001', slug: 'kotyky', name: 'Котики', authorIds: [], links: [{ platform: 'telegram', url: 'https://t.me/kotyky' }],
  categories: ['Арт'], kinds: [], origin: null, sources: null, ai: false, styles: [], selfDepicted: false, activities: [], explicitness: null, level: 'erotic', depicted: [], interactions: [], tags: [],
  comment: null, description: null, sourceDescriptions: [], cover: null, coverNsfw: false, verified: true, submittedAt: null, updatedAt: null,
});
const open = settled({ ...base, activities: ['commissions'], commissionsUrl: terms });
const suggest = changes => checkSuggestion({ projectId: base.id, changes });

test('дані: посилання лише разом із перемикачем і за правилами посилань', () => {
  assert.deepEqual([validateChannels([open], undefined, []), validateChannels([{ ...base, activities: ['commissions'] }], undefined, [])], [[], []]);
  assert.match(validateChannels([{ ...base, commissionsUrl: terms }], undefined, []).join(), /лише разом/);
  for (const url of ['http://a.example/', 'https://vk.com/kotyky', 'https://mega.nz/x', '', null, 1])
    assert.match(validateChannels([{ ...open, commissionsUrl: url }], undefined, []).join(), /commissionsUrl/, String(url));
  assert.equal(Object.hasOwn(settled({ ...open, activities: [] }), 'commissionsUrl'), false, 'без перемикача посилання не лишається');
});

test('сайт: фільтр, пошук, перевірка посилань; старе посилання в історії не показується', () => {
  assert.deepEqual(channelFacets(open).activity, ['commissions']);
  assert.match(searchTexts(open).about, /Замовлення комішки/);
  assert.match(searchTexts(open).links, /kotyky\.carrd\.co/);
  assert.deepEqual(linkTargets([open], []).map(target => target.url), ['https://t.me/kotyky', terms]);
  const [field] = changedFields([{ field: 'commissionsUrl', before: 'https://staryi.example/', after: terms }], open);
  assert.equal(field.label, 'Умови замовлення');
  assert.deepEqual([field.after, JSON.stringify(field.before).includes('staryi')], [[terms], false]);
});

test('пропозиція: посилання саме вмикає перемикач, порожнє прибирає лише посилання', () => {
  const added = withSuggestion(base, suggest({ commissionsUrl: terms }).suggestion, { tagGroups: [] });
  assert.deepEqual([added.activities, added.commissionsUrl], [['commissions'], terms]);
  const cleared = withSuggestion(open, suggest({ commissionsUrl: null }).suggestion, { tagGroups: [] });
  assert.deepEqual([cleared.activities, cleared.commissionsUrl], [['commissions'], undefined]);
  const closed = withSuggestion(open, suggest({ activities: { added: [], removed: ['commissions'] } }).suggestion, { tagGroups: [] });
  assert.deepEqual([closed.activities, closed.commissionsUrl], [[], undefined]);
  assert.match(suggest({ commissionsUrl: 'https://vk.com/a' }).error, /Умови замовлення: російські/);
  assert.ok(suggest({ commissionsUrl: 5 }).error);
});

test('панель: поле у формі й добірка тих, хто згадує замовлення', () => {
  assert.match(editorPage(open, { token: 't', tagGroups: [], known: knownValues() }), /name="commissionsUrl" value="https:\/\/kotyky\.carrd\.co\/#terms"/);
  assert.match(editorPage(null, { token: 't', tagGroups: [], known: knownValues() }), /name="commissionsUrl" value=""/, 'новий проєкт');
  const found = record => listViews.commissions.test({ ...base, ...record });
  const says = text => ({ sourceDescriptions: [{ url: 'https://t.me/kotyky', language: 'uk', observedOn: '2026-12-23', text }] });
  for (const text of ['Комішки відкриті', 'За замовленнями писати сюди', 'Прайс: carrd', 'Commission post']) assert.ok(found(says(text)), text);
  assert.ok(found({ links: [{ platform: 'vgen', url: 'https://vgen.co/kotyky' }] }));
  assert.equal(found(says('Анонси й передзамовлення фігурок')), false);
  assert.equal(found({ ...says('Комішки'), activities: ['commissions'] }), false);
});

test('застереження є скрізь, де видно замовлення', async () => {
  const file = name => readFile(new URL(`../src/${name}`, import.meta.url), 'utf8');
  for (const name of ['components/CommissionCard.astro', 'components/CatalogList.astro', 'lib/suggestions.ts']) assert.match(await file(name), /commissionsNote/, name);
  assert.match(commissionsNote, /уточнюйте в ресурсах автора/);
  assert.match(await file('pages/projects/[slug].astro'), /commissions && <CommissionCard /);
  assert.deepEqual([['Арт'], ['Ініціативи', 'Переклад'], ['Добірки'], []].map(orderedWork), ['малюнок', 'переклад', 'роботу', 'роботу']);
});
