// The local panel's script (served as /panel.js). The forms work without it; it adds rows (links, descriptions
// from resources), fills in the platform and the caption of a pasted address, locks what the ticked categories mean
// and keeps a draft of what is typed (/drafts.js); a form without drafts asks before it is left with unsaved changes.
import { draftStore, dropSaved, keepDraft, listDrafts } from './drafts.js';

const store = draftStore();
dropSaved(store);

const toasts = Object.assign(document.createElement('div'), { className: 'toasts' });
toasts.setAttribute('role', 'status');
document.body.append(toasts);
let toastTimer;
/**
 * A notice over the page, seen wherever it is scrolled; one at a time. `go`: { label, action } — a click on it does that.
 * It goes away by itself after `time` ms, or stays until closed. Returns what closes this very notice.
 */
function toast(text, { bad = false, go = null, time = 0 } = {}) {
  clearTimeout(toastTimer);
  const item = Object.assign(document.createElement('div'), { className: bad ? 'toast bad' : 'toast' });
  const close = () => item.remove();
  const body = Object.assign(document.createElement(go ? 'button' : 'span'), { textContent: text });
  if (go) {
    body.type = 'button';
    body.append(Object.assign(document.createElement('strong'), { textContent: go.label }));
    body.addEventListener('click', () => { close(); go.action(); });
  }
  const cross = Object.assign(document.createElement('button'), { type: 'button', className: 'close', textContent: '×', ariaLabel: 'Закрити сповіщення' });
  cross.addEventListener('click', close);
  item.append(body, cross);
  toasts.replaceChildren(item);
  if (time) toastTimer = setTimeout(close, time);
  return close;
}
const scrollStyle = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

for (const place of document.querySelectorAll('[data-drafts]')) listDrafts(place, store);

for (const form of document.querySelectorAll('form[data-editor]')) {
  const addRow = (kind, index) => {
    const rows = form.querySelector(`[data-rows="${kind}"]`);
    const template = form.querySelector(`template[data-row="${kind}"]`);
    if (!rows || !template) return null;
    const target = rows.querySelector('tbody') ?? rows;
    target.insertAdjacentHTML('beforeend', template.innerHTML.replaceAll('__index__', String(index)));
    return target.lastElementChild;
  };
  for (const add of form.querySelectorAll('[data-add]')) {
    const kind = add.dataset.add;
    add.hidden = false;
    add.addEventListener('click', () => {
      const used = [...form.querySelectorAll(`[name^="${kind}."]`)].map(input => Number(input.name.split('.')[1]));
      const row = addRow(kind, Math.max(-1, ...used) + 1);
      if (kind === 'source') sources?.suggest(row);
      row?.querySelector('input[type=url], textarea')?.focus();
    });
  }

  linkAutofill(form);
  const sources = sourceLinks(form);
  foldedBlocks(form);
  coverMark(form);
  for (const box of form.querySelectorAll('[data-picture]')) pictureInput(form, box);
  categoryMeanings(form);

  if (form.dataset.draft) {
    keepDraft(form, { store, addRow });
    continue;
  }
  let dirty = false;
  form.addEventListener('input', () => { dirty = true; });
  form.addEventListener('change', () => { dirty = true; });
  form.addEventListener('submit', () => { dirty = false; });
  window.addEventListener('beforeunload', event => {
    if (dirty) event.preventDefault();
  });
}

/**
 * A pasted or typed address picks its platform (as platformFromUrl in src/lib/platforms.ts does: by the host, an
 * unknown one is a site) and the caption — the platform's name. A platform chosen by hand and a caption written by
 * hand stay as they are. So do the role and the level of the resource the platform gives by itself (linkDefaults): an
 * unofficial resource, a link hub.
 */
function linkAutofill(form) {
  const table = form.querySelector('[data-platforms]');
  if (!table) return;
  const list = JSON.parse(table.dataset.platforms);
  const nameOf = key => list.find(platform => platform.key === key)?.name ?? '';
  const detect = value => {
    let url;
    try { url = new URL(value.trim()); } catch { return null; }
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (!/^https?:$/.test(url.protocol) || !host.includes('.')) return null;
    return list.find(platform => platform.hosts.some(item => host === item || host.endsWith(`.${item}`)))?.key ?? 'website';
  };
  const parts = row => ({
    url: row.querySelector('input[name$=".url"]'),
    platform: row.querySelector('select[name$=".platform"]'),
    label: row.querySelector('input[name$=".label"]'),
  });
  // The caption follows the platform while it is empty or still the name of the previous platform; so do the defaults.
  const follow = (row, before, after) => {
    const { label } = parts(row);
    const caption = label.value.trim();
    if (!caption || caption === nameOf(before)) label.value = nameOf(after);
    for (const name of ['role', 'level']) {
      const select = row.querySelector(`select[name$=".${name}"]`);
      const given = key => list.find(platform => platform.key === key)?.[name] ?? '';
      if (select?.value === given(before)) select.value = given(after);
    }
  };
  const remember = () => {
    for (const row of form.querySelectorAll('[data-link]')) {
      row.dataset.detected = detect(parts(row).url.value) ?? '';
      row.dataset.platform = parts(row).platform.value;
    }
  };
  remember();
  form.addEventListener('draft-restored', remember);

  const update = input => {
    const row = input.closest('[data-link]');
    const key = detect(input.value);
    if (!row || !key) return;
    const { platform } = parts(row);
    // Only an empty choice or the one the address itself gave follows a new address.
    if (!platform.value || platform.value === row.dataset.detected) {
      platform.value = key;
      follow(row, row.dataset.platform ?? '', key);
      row.dataset.platform = key;
    }
    row.dataset.detected = key;
  };
  form.addEventListener('input', event => {
    if (event.target.matches('[data-link] input[name$=".url"]')) update(event.target);
  });
  form.addEventListener('change', event => {
    const target = event.target;
    // «t.me/kotyky» without the scheme becomes an address.
    if (target.matches('[data-link] input[name$=".url"]') && /^[\w-]+(\.[\w-]+)+(\/|$)/.test(target.value.trim())) {
      target.value = `https://${target.value.trim()}`;
      update(target);
    }
    if (target.matches('[data-link] select[name$=".platform"]')) {
      const row = target.closest('[data-link]');
      follow(row, row.dataset.platform ?? '', target.value);
      row.dataset.platform = target.value;
    }
  });
}

/**
 * The links a description may come from are those of the form as it is now, saved or not: a link just added can be
 * chosen at once, and a corrected address stays chosen. After linkAutofill: it completes the address first.
 */
function sourceLinks(form) {
  const rows = form.querySelector('[data-rows="source"]');
  if (!rows) return null;
  const selects = () => [...rows.querySelectorAll('select[name$=".url"]')];
  const links = () => [...form.querySelectorAll('[data-link]')].map(row => ({ row, url: row.querySelector('input[name$=".url"]').value.trim(),
    platform: row.querySelector('select[name$=".platform"]'), label: row.querySelector('input[name$=".label"]').value.trim() })).filter(link => link.url);
  const refresh = () => {
    const list = links();
    for (const select of selects()) {
      const chosen = select.value;
      const options = list.map(({ url, label, platform }) => new Option(`${label || platform.selectedOptions[0]?.textContent || ''} · ${url}`, url));
      if (chosen && !list.some(link => link.url === chosen)) options.push(new Option(`немає серед посилань · ${chosen}`, chosen));
      if (!options.length) options.push(new Option('Спершу додайте посилання', ''));
      select.replaceChildren(...options);
      select.value = chosen || options[0].value;
    }
  };
  const remember = () => { for (const row of form.querySelectorAll('[data-link]')) row.dataset.url = row.querySelector('input[name$=".url"]').value.trim(); };
  form.addEventListener('change', event => {
    const row = event.target.closest('[data-link]');
    if (!row) return;
    const [before, after] = [row.dataset.url, row.querySelector('input[name$=".url"]').value.trim()];
    if (before && after && before !== after) for (const select of selects()) if (select.value === before) {
      select.add(new Option(after, after));
      select.value = after;
    }
    row.dataset.url = after;
    refresh();
  });
  form.addEventListener('draft-restored', () => { remember(); refresh(); });
  remember();
  return {
    /** A new description: from the first link that has none yet. */
    suggest(row) {
      const select = row?.querySelector('select[name$=".url"]');
      if (!select) return;
      refresh();
      const taken = new Set(selects().filter(item => item !== select).map(item => item.value));
      const free = links().find(link => !taken.has(link.url));
      if (free) select.value = free.url;
    },
  };
}

/**
 * A picture for the cover (or an author's avatar) from a file, the clipboard or dropped on the block. The panel keeps
 * it in public/covers/ and answers with its address, which goes into the field as if typed: the record changes only
 * when the form is saved. Telegram hides the avatars of explicit channels, so these are added by hand:
 * a notice says that the picture was not filled in (data-missing — why) and leads here. Ctrl+V works anywhere on the
 * page, so it scrolls here and its notice leads back.
 */
function pictureInput(form, box) {
  const field = box.querySelector(`[name="${box.dataset.picture}"]`);
  const tools = box.querySelector('[data-picture-tools]');
  const [file, status, preview] = [tools.querySelector('input[type=file]'), tools.querySelector('[role=status]'), box.querySelector('[data-preview]')];
  const images = list => [...list ?? []].filter(item => item.type.startsWith('image/'));
  const nameFor = () => form.querySelector('[name=slug]')?.value.trim()
    || form.querySelector('[data-link] input[name$=".url"]')?.value.trim().split('/').filter(Boolean).pop() || '';
  const show = () => {
    if (!preview) return;
    const address = field.value.trim();
    preview.hidden = !address || !field.checkValidity();
    if (!preview.hidden && preview.getAttribute('src') !== address) preview.src = address;
  };
  const place = box.dataset.picture === 'avatar' ? 'аватар' : 'обкладинка';
  const reveal = () => {
    box.closest('details')?.setAttribute('open', '');
    box.scrollIntoView({ block: 'center', behavior: scrollStyle() });
    box.classList.remove('flash');
    void box.offsetWidth; // the animation starts anew
    box.classList.add('flash');
  };
  const inView = () => {
    const { top, bottom, height } = box.getBoundingClientRect();
    return height > 0 && top >= 0 && bottom <= innerHeight;
  };
  /** `tell(text, bad)` says it once more where it will be seen: the picture may have come from another end of the page. */
  const take = async (picture, tell = () => {}) => {
    box.closest('details')?.setAttribute('open', '');
    const fail = text => { status.textContent = text; tell(text, true); };
    if (picture.size > 5 * 1024 * 1024) return fail('Зображення завелике (понад 5 МБ).');
    status.textContent = 'Зберігаю зображення…';
    try {
      const response = await fetch(`/covers?name=${encodeURIComponent(nameFor())}`, { method: 'POST', body: picture,
        headers: { 'content-type': picture.type, 'x-panel-token': form.querySelector('[name=token]').value } });
      const answer = await response.json();
      if (!response.ok) throw new Error(answer.error);
      field.value = answer.cover;
      for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }));
      status.textContent = 'Зображення додано. Не забудьте зберегти форму.';
      tell(`Зображення вставлено: ${place}. Не забудьте зберегти форму.`);
    } catch (error) {
      fail(error instanceof TypeError ? 'Панель не відповідає: чи вона запущена?' : error.message);
    }
  };

  tools.hidden = false;
  tools.querySelector('[data-pick]').addEventListener('click', () => file.click());
  // The chosen file is sent at once: it is not a field of the form.
  file.addEventListener('change', event => { event.stopPropagation(); if (file.files[0]) take(file.files[0]); file.value = ''; });
  file.addEventListener('input', event => event.stopPropagation());
  tools.querySelector('[data-paste]').addEventListener('click', async () => {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find(name => name.startsWith('image/'));
        if (type) return await take(await item.getType(type));
      }
      status.textContent = 'У буфері немає зображення.';
    } catch {
      status.textContent = 'Браузер не дав прочитати буфер: натисніть Ctrl+V.';
    }
  });
  document.addEventListener('paste', event => {
    const [picture] = images(event.clipboardData?.files);
    const typing = event.target.closest?.('input, textarea');
    if (!picture) {
      if (!typing) toast('У буфері немає зображення.', { bad: true, time: 5000 });
      return;
    }
    // Text copied together with its picture goes where it is pasted.
    if (typing && event.clipboardData.types.includes('text/plain')) return;
    event.preventDefault();
    const [from, away] = [scrollY, !inView()];
    if (away) reveal();
    const back = away ? { label: 'Повернутися назад', action: () => scrollTo({ top: from, behavior: scrollStyle() }) } : null;
    take(picture, (text, bad = false) => toast(text, { bad, go: back, time: bad ? 0 : 8000 }));
  });
  if (box.dataset.missing) {
    const close = toast(`Фото не підтягнулося. ${box.dataset.missing.replace(/\.?$/, '.')} Скопіюйте його й натисніть Ctrl+V будь-де на сторінці.`, { bad: true, go: { label: 'До обкладинки', action: reveal } });
    // Added or brought back by a draft: nothing to remind of.
    const added = () => { if (field.value.trim()) close(); };
    field.addEventListener('change', added);
    form.addEventListener('draft-restored', added);
  }
  box.addEventListener('dragover', event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    box.classList.add('drop');
  });
  box.addEventListener('dragleave', () => box.classList.remove('drop'));
  box.addEventListener('drop', event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    box.classList.remove('drop');
    const [picture] = images(event.dataTransfer.files);
    if (picture) take(picture);
    else status.textContent = 'Це не зображення.';
  });
  field.addEventListener('change', show);
  form.addEventListener('draft-restored', show);
}

/** The NSFW mark is about the picture it was put on: another address starts without it, the former one gets it back. */
function coverMark(form) {
  const [cover, mark] = [form.querySelector('[name=cover]'), form.querySelector('[name=coverNsfw]')];
  if (!cover || !mark) return;
  // No picture yet: the mark is about the avatar to be added, so it stays with it.
  let marked = { cover: cover.value.trim(), nsfw: mark.checked };
  mark.addEventListener('change', () => { marked = { cover: cover.value.trim(), nsfw: mark.checked }; });
  form.addEventListener('draft-restored', () => { marked = { cover: cover.value.trim(), nsfw: mark.checked }; });
  cover.addEventListener('change', () => {
    const now = cover.value.trim();
    if (!marked.cover) marked.cover = now;
    else mark.checked = now === marked.cover && marked.nsfw;
  });
}

/**
 * Blocks of the form. What the person folds or opens by hand stays so in the next forms; a block with a field the
 * browser will not send opens, so the field can be seen, and all are open while the form shows a mistake.
 */
function foldedBlocks(form) {
  const key = 'khuk-panel:blocks';
  const read = () => { try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; } };
  const failed = document.querySelector('.error') !== null;
  const chosen = read();
  for (const block of form.querySelectorAll('details[data-block]')) {
    const { block: id } = block.dataset;
    if (!failed && Object.hasOwn(chosen, id)) block.open = chosen[id] === true;
    block.querySelector('summary').addEventListener('click', () => {
      try { localStorage.setItem(key, JSON.stringify({ ...read(), [id]: !block.open })); } catch { /* only not remembered */ }
    });
    const changed = () => { block.querySelector('[data-state]').textContent = 'змінено'; };
    block.addEventListener('input', changed);
    block.addEventListener('change', changed);
  }
  form.addEventListener('invalid', event => { event.target.closest('details')?.setAttribute('open', ''); }, true);
}

/**
 * What the ticked categories mean (docs/classification.md) is chosen and locked, with the category beside it, as the
 * server draws it: each category's checkbox carries its meaning in data-means. Locked inputs are not sent; unlocked
 * again, an input gets back what the editor had chosen (data-explicit). Sources apply to others' work only.
 */
function categoryMeanings(form) {
  const categories = [...form.querySelectorAll('input[name="categories"][data-means]')];
  if (!categories.length) return;
  const lockBox = (input, from) => {
    if (!input) return;
    const label = input.closest('label');
    if (from) {
      if (!input.disabled) input.dataset.explicit = input.checked ? '1' : '0';
      input.checked = true;
      input.disabled = true;
      label.dataset.from = from;
    } else {
      if (input.disabled) {
        input.checked = input.dataset.explicit === '1';
        input.disabled = false;
      }
      delete label.dataset.from;
    }
  };
  const apply = () => {
    const meant = { kinds: new Map(), activities: new Map(), tags: new Map(), origin: new Map(), styles: new Map(), selfDepicted: null };
    for (const input of categories.filter(item => item.checked)) {
      const meaning = JSON.parse(input.dataset.means || '{}');
      const category = input.value;
      for (const key of ['kinds', 'styles', 'activities', 'tags']) for (const value of meaning[key] ?? []) if (!meant[key].has(value)) meant[key].set(value, category);
      if (meaning.origin && !meant.origin.has(meaning.origin)) meant.origin.set(meaning.origin, category);
      if (meaning.selfDepicted) meant.selfDepicted ??= category;
    }
    for (const key of ['kinds', 'origin', 'styles', 'activities', 'tags'])
      for (const input of form.querySelectorAll(`input[type="checkbox"][name="${key}"]`)) lockBox(input, meant[key].get(input.value));
    lockBox(form.querySelector('input[name="selfDepicted"]'), meant.selfDepicted);
    // Sources: only when the project has others' work, chosen or meant; the choice waits while it has not.
    const others = form.querySelector('input[name="origin"][value="others"]')?.checked;
    for (const radio of form.querySelectorAll('[data-axis="sources"] input')) radio.disabled = !others;
  };
  form.addEventListener('change', event => {
    if (event.target.name === 'categories' || event.target.name === 'origin') apply();
  });
  form.addEventListener('draft-restored', apply);
  apply();
}

/** The page of avatars: how large the pictures are, which are the same one, and what to take by that. */
const avatarForm = document.querySelector('form[data-avatars]');
const small = document.querySelector('[data-small]');
const ready = image => image.decode().then(() => image, () => null);
const widthOf = image => Math.min(image.naturalWidth, image.naturalHeight);
const showSize = (image, place) => { if (place) place.textContent = image ? `${image.naturalWidth}×${image.naturalHeight}` : 'не відкрилося'; };

/** A picture as 16×16 colours; null when the page may not read it (another site's). */
function thumbprint(image) {
  const side = 16;
  const canvas = Object.assign(document.createElement('canvas'), { width: side, height: side });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const width = widthOf(image);
  context.imageSmoothingQuality = 'high';
  context.fillRect(0, 0, side, side);
  context.drawImage(image, (image.naturalWidth - width) / 2, (image.naturalHeight - width) / 2, width, width, 0, 0, side, side);
  try { return context.getImageData(0, 0, side, side).data; } catch { return null; }
}
/** The same picture in another size or quality: close on the whole and nowhere really different. */
function samePicture(a, b) {
  const [one, two] = [thumbprint(a), thumbprint(b)];
  if (!one || !two) return false;
  let [sum, far] = [0, 0];
  for (let i = 0; i < one.length; i += 4) {
    const difference = (Math.abs(one[i] - two[i]) + Math.abs(one[i + 1] - two[i + 1]) + Math.abs(one[i + 2] - two[i + 2])) / 3;
    sum += difference;
    if (difference > 40) far += 1;
  }
  return sum / 256 < 9 && far <= 6;
}

async function reviewCard(card) {
  const cover = card.querySelector('[data-cover]');
  const old = cover && await ready(cover);
  if (cover) showSize(old, cover.closest('.option').querySelector('[data-size]'));
  const choices = await Promise.all([...card.querySelectorAll('[data-choice]')].map(async image => {
    const option = image.closest('.option');
    const loaded = await ready(image);
    showSize(loaded, option.querySelector('[data-size]'));
    return { input: option.querySelector('input'), width: loaded ? widthOf(loaded) : 0, same: Boolean(old && loaded && samePicture(old, loaded)) };
  }));
  const better = choices.filter(choice => choice.same && choice.width > widthOf(old)).sort((a, b) => b.width - a.width)[0];
  const group = better ? 'better' : choices.every(choice => choice.same) ? 'same' : 'other';
  // A choice made while the pictures were loading stays.
  if (group !== 'other' && !card.querySelector('.option :checked')) (better?.input ?? card.querySelector('[value="keep"]')).checked = true;
  if (better) card.querySelector('[data-same]').value = better.input.value;
  return group;
}

if (avatarForm) {
  const count = () => {
    const chosen = [...avatarForm.querySelectorAll('.option :checked')];
    const taken = chosen.filter(input => input.value !== 'keep').length;
    avatarForm.querySelector('[data-chosen]').textContent = `Взяти: ${taken}, лишити: ${chosen.length - taken}.`;
  };
  avatarForm.addEventListener('change', count);
  void (async () => {
    const cards = [...avatarForm.querySelectorAll('[data-card]')];
    const groups = await Promise.all(cards.map(reviewCard));
    cards.forEach((card, i) => { if (groups[i] !== 'other') avatarForm.querySelector(`[data-group="${groups[i]}"] .avatar-cards`).append(card); });
    for (const section of avatarForm.querySelectorAll('[data-group]')) {
      const { length } = section.querySelectorAll('[data-card]');
      section.hidden = !length;
      section.querySelector('[data-count]').textContent = length;
    }
    count();
  })();
}
if (small) void (async () => {
  let shown = 0;
  await Promise.all([...small.querySelectorAll('[data-rest]')].map(async item => {
    const image = await ready(item.querySelector('img'));
    showSize(image, item.querySelector('[data-size]'));
    if (image && widthOf(image) >= 300) item.remove();
    else shown += 1;
  }));
  small.hidden = !shown;
  small.querySelector('[data-count]').textContent = shown;
})();
