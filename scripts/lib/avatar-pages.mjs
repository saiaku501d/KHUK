// The panel's page of avatars: the covers beside what the archive of Telegram has for the same projects, to go through all of
// them at once. The panel's script (reviewAvatars in scripts/editor-panel-ui.js) measures the pictures, finds the same one in a better
// quality and marks it beforehand; nothing changes until the form is sent.
import { attr, escapeHtml, layout, noticeBlock } from './editor-pages.mjs';

const channelLink = channel => `<a href="/channel?id=${encodeURIComponent(channel.id)}" target="_blank">${escapeHtml(channel.name)}</a>`;
const picture = (src, extra = '') => `<img src="${attr(src)}" alt="" referrerpolicy="no-referrer"${extra}>`;

function card({ channel, choices }) {
  const several = new Set(choices.map(choice => choice.page)).size > 1;
  const option = (value, image, caption) => `<label class="option"><input type="radio" name="take.${attr(channel.id)}" value="${attr(value)}">${image}<span>${escapeHtml(caption)}</span><span class="muted" data-size></span></label>`;
  return `<fieldset class="avatar-card" data-card>
      <legend>${channelLink(channel)}</legend>
      <div class="options">
        ${option('keep', channel.cover ? picture(channel.cover, ' data-cover') : '<div class="none">Немає</div>', channel.cover ? 'Лишити як є' : 'Лишити без обкладинки')}
        ${choices.map(choice => option(choice.file, picture(`/archive/${encodeURIComponent(choice.file)}`, ' data-choice'),
    [several && choice.page.replace('https://t.me/', '@'), choice.current ? 'поточний' : `був до ${choice.lastSeen}`].filter(Boolean).join(' · '))).join('')}
      </div>
      <label class="mark"><input type="checkbox" name="nsfw.${attr(channel.id)}" value="1"${channel.coverNsfw ? ' checked' : ''}> узяте зображення — NSFW</label>
      <input type="hidden" name="same.${attr(channel.id)}" value="" data-same>
    </fieldset>`;
}

/** `cards` — projects with something to choose from, `rest` — the other ones with a cover (only small ones are shown). */
export function avatarsPage({ cards, rest }, { token, notice = '' }) {
  return layout('Аватари', `
    <h1>Аватари</h1>
    <p class="muted">Обкладинки поруч з аватарами з архіву Telegram. Зібрати нові: «Архів аватарів» на сторінці «Керування» або <code>npm run avatars:telegram -- --all</code>. Натисніть зображення, яке має бути обкладинкою; без вибору нічого не зміниться.</p>
    ${noticeBlock(notice)}
    ${cards.length ? `<form method="post" action="/avatars" data-avatars>
      <input type="hidden" name="token" value="${attr(token)}">
      <section data-group="better" hidden><h2>Те саме, кращої якості: <span data-count></span></h2><p class="muted">Уже позначено взяти. Перегляньте, чи справді те саме.</p><div class="avatar-cards"></div></section>
      <section data-group="other"><h2>Інші зображення: <span data-count>${cards.length}</span></h2><div class="avatar-cards">${cards.map(card).join('')}</div></section>
      <section data-group="same" hidden><h2>Те саме, не кращої якості: <span data-count></span></h2><p class="muted">Уже позначено лишити: тут вони більше не зʼявляться, доки в каналі не буде нового аватара.</p><div class="avatar-cards"></div></section>
      <p class="apply"><button type="submit">Застосувати вибір</button> <span class="muted" data-chosen></span></p>
    </form>` : '<p>Вибирати нема з чого: нових аватарів в архіві немає.</p>'}
    <section data-small hidden><h2>Малі обкладинки без заміни: <span data-count></span></h2>
      <p class="muted">Менші за 300 пікселів, а в архіві іншого немає. Відкрийте проєкт і вставте зображення з буфера (Ctrl+V).</p>
      <div class="avatar-cards">${rest.map(channel => `<figure data-rest>${picture(channel.cover, ' data-cover')}<figcaption>${channelLink(channel)} <span class="muted" data-size></span></figcaption></figure>`).join('')}</div>
    </section>`);
}
