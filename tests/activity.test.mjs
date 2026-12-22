import test from 'node:test';
import assert from 'node:assert/strict';
import { monthsBetween, needsActivityCheck, projectActivity } from '../src/lib/activity.ts';
import { channelFacets, silenceLabel, topChannels } from '../src/lib/channels.ts';
import { updateChannel } from '../scripts/lib/channel-editor.mjs';
import { editorPage, listViews } from '../scripts/lib/editor-pages.mjs';

const tg = (date, { checkedAt = '2026-12-22', ...rest } = {}) =>
  ({ platform: 'telegram', url: 'https://t.me/kotyky', ...(date ? { lastPost: { date, checkedAt } } : {}), ...rest });
const state = (links, inactive) => projectActivity({ links, inactive }).state;

test('активність: повні місяці тиші — 3 затишшя, 6 неактивний, рахуючи до дня перевірки', () => {
  assert.equal(monthsBetween('2026-09-22', '2026-12-22'), 3);
  assert.equal(monthsBetween('2026-09-23', '2026-12-22'), 2);
  assert.equal(monthsBetween('2025-12-31', '2026-02-28'), 1);
  assert.equal(state([tg('2026-09-23')]), 'active');
  assert.equal(state([tg('2026-09-22')]), 'quiet');
  assert.equal(state([tg('2026-06-23')]), 'quiet');
  assert.equal(state([tg('2026-06-22')]), 'inactive');
  // An old check says nothing about the time after it.
  assert.equal(state([tg('2026-06-22', { checkedAt: '2026-07-01' })]), 'active');
  assert.equal(needsActivityCheck({ links: [tg('2026-06-22', { checkedAt: '2026-07-01' })] }, '2026-12-22'), true);
  assert.equal(needsActivityCheck({ links: [tg('2026-12-20')] }, '2026-12-22'), false);
});

test('активність: досить одного живого ресурсу, а тиша — лише коли відомі всі, де проєкт публікує', () => {
  const twitter = { platform: 'twitter', url: 'https://x.com/kotyky' };
  assert.equal(state([tg()]), 'unknown');
  assert.equal(state([tg('2026-01-01'), twitter]), 'unknown');
  assert.equal(state([tg('2026-12-01'), twitter]), 'active');
  assert.equal(state([tg('2026-01-01'), { ...twitter, lastPost: { date: '2026-12-10', checkedAt: '2026-12-22' } }]), 'active');
  assert.equal(state([tg('2026-01-01'), { ...twitter, role: 'announcements' }, { platform: 'patreon', url: 'https://www.patreon.com/kotyky' },
    { platform: 'linktree', url: 'https://linktr.ee/kotyky' }]), 'inactive');
});

test('активність: позначка модератора діє, доки пізніший допис не покаже, що проєкт живий', () => {
  const mark = { since: '2026-09-07', note: 'Закрито' };
  assert.equal(state([tg()], mark), 'inactive');
  assert.equal(state([tg('2026-09-01')], mark), 'inactive');
  const back = projectActivity({ links: [tg('2026-12-20')], inactive: mark });
  assert.deepEqual([back.state, back.outdatedMark], ['active', true]);
  assert.equal(silenceLabel({ links: [tg('2026-12-20')], inactive: mark }), null);
  assert.deepEqual(silenceLabel({ links: [tg()], inactive: mark }), { state: 'inactive', name: 'Неактивний', text: 'Неактивний з 7 вересня 2026', detail: 'Закрито' });
  assert.deepEqual(silenceLabel({ links: [tg('2026-08-13')] }), { state: 'quiet', name: 'Затишшя', text: 'Затишшя з 13 серпня 2026', detail: 'Останній допис; перевірено 22 грудня 2026' });
});

const channel = {
  id: 'ch-00000001', slug: 'kotyky', name: 'Котики', authorIds: [], links: [tg('2026-08-13')], categories: ['Арт'], kinds: [], origin: null, sources: null, ai: false,
  styles: [], selfDepicted: false, activities: [], explicitness: null, level: null, depicted: [], interactions: [], tags: [], comment: null, description: null,
  sourceDescriptions: [], cover: null, coverNsfw: false, verified: true, submittedAt: '2026-11-01T10:00:00+02:00', updatedAt: '2026-11-01T10:00:00+02:00',
};

test('активність: фільтр «Стан» і порядок у категоріях працюють від порахованого стану', () => {
  assert.deepEqual(channelFacets(channel).status, ['quiet']);
  const silent = { ...channel, name: 'А', links: [tg('2026-01-01', { subscribers: { count: 9000 } })] };
  assert.deepEqual(channelFacets(silent).status, ['inactive']);
  assert.deepEqual(topChannels([silent, channel]).map(item => item.name), ['Котики', 'А']);
  assert.ok(listViews.quiet.test(channel) && listViews.inactive.test(silent));
});

test('активність: у панелі дата допису вписується вручну, день перевірки ставиться сам', () => {
  const html = editorPage(channel, { token: 't', tagGroups: [], known: { categories: ['Арт'] } });
  assert.match(html, /name="link\.0\.lastPost" value="2026-08-13"/);
  assert.match(html, /Зараз: <b>Затишшя<\/b>/);
  const version = /name="version" value="([^"]+)"/.exec(html)[1];
  const save = (date, checked) => {
    const form = new FormData();
    for (const [name, value] of Object.entries({ id: channel.id, version, name: 'Котики', slug: 'kotyky', categories: 'Арт', verified: '1',
      'link.0.url': 'https://t.me/kotyky', 'link.0.lastPost': date, 'link.0.lastPostChecked': checked })) form.set(name, value);
    return updateChannel([channel], form, { tagGroups: [], now: '2027-02-01T10:00:00+02:00' });
  };
  assert.equal(save('2026-08-13', '2026-12-22').changed, false, 'незмінена форма нічого не змінює');
  assert.deepEqual(save('2027-01-15', '2026-12-22').channel.links[0].lastPost, { date: '2027-01-15', checkedAt: '2027-02-01' });
  assert.deepEqual(save('2026-08-13', '2027-01-30').channel.links[0].lastPost, { date: '2026-08-13', checkedAt: '2027-01-30' });
  assert.deepEqual(save('2026-08-13', '').channel.links[0].lastPost, { date: '2026-08-13', checkedAt: '2027-02-01' });
  assert.equal(save('', '2026-12-22').channel.links[0].lastPost, undefined);
});
