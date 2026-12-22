// Drafts of the panel's forms (served as /drafts.js, used by scripts/editor-panel-ui.js): what is typed is kept in
// this browser's localStorage until the server has saved it. The idea is KKHUI's scripts/form-drafts.js; two things
// differ. A draft goes away only by the id the server sends back after saving («saved» in the address), so a reload
// never drops one. And a draft of a record that changed meanwhile (sync:telegram, another tab) is carried over field
// by field: a draft keeps the form as it was opened (`base`) beside what was typed (`now`).
const prefix = 'khuk-panel:draft:';
const same = (a, b) => (a ?? '') === (b ?? '');
const keysOf = (...states) => [...new Set(states.flatMap(state => Object.keys(state)))];
const rowOf = key => /^(link|source)\.(\d+)\.(.+)$/.exec(key);

/** The field a row is about: without it the row is blank and is not saved. */
const mainOf = row => `${row[1]}.${row[2]}.${row[1] === 'link' ? 'url' : 'text'}`;

/** Whether the form is as it was: an absent field and an empty one are the same, and a blank row changes nothing. */
export const unchanged = (base, now) => keysOf(base, now).every(key => {
  if (same(base[key], now[key])) return true;
  const row = rowOf(key);
  return Boolean(row) && same(base[mainOf(row)], '') && same(now[mainOf(row)], '');
});

/**
 * What to put into the form to bring a draft back: `set` — field → value, `conflicts` — fields the record has
 * otherwise by now, left as they are. `whole` (a new record): the form becomes the draft. Otherwise only what was
 * changed in the draft goes in; a new row whose place is taken goes to a free one.
 */
export function restorePlan({ base, now }, current, { whole = false } = {}) {
  const [set, conflicts] = [{}, []];
  if (whole) {
    for (const key of keysOf(current, now)) if (!same(current[key], now[key])) set[key] = now[key] ?? '';
    return { set, conflicts };
  }
  let free = Math.max(-1, ...keysOf(base, now, current).map(key => Number(rowOf(key)?.[2] ?? -1))) + 1;
  const moved = new Map();
  for (const key of keysOf(base, now)) {
    if (same(base[key], now[key])) continue;
    const row = rowOf(key);
    if (row) {
      const at = `${row[1]}.${row[2]}.`;
      const main = mainOf(row);
      if (same(base[main], '') && same(now[main], '')) continue;
      if (same(base[main], '') && !same(current[main], '') && !same(current[main], now[main])) {
        if (!moved.has(at)) {
          moved.set(at, `${row[1]}.${free++}.`);
          for (const [name, value] of Object.entries(now)) if (name.startsWith(at)) set[moved.get(at) + name.slice(at.length)] = value;
        }
        continue;
      }
      // Another link stands in this row now: nothing of the old one belongs to it.
      if (!same(base[`${at}url`], current[`${at}url`]) && !same(current[key], now[key])) {
        conflicts.push({ key, value: now[key] ?? '' });
        continue;
      }
    }
    if (same(current[key], now[key])) continue;
    if (same(current[key], base[key])) set[key] = now[key] ?? '';
    else conflicts.push({ key, value: now[key] ?? '' });
  }
  return { set, conflicts };
}

/** The drafts in a storage; every call survives a storage that is full or turned off. */
export function draftStore(getStorage = () => localStorage) {
  const attempt = (action, otherwise) => {
    try { return action(getStorage()); } catch { return otherwise; }
  };
  const get = id => attempt(storage => {
    const draft = JSON.parse(storage.getItem(prefix + id));
    return draft?.schema === 1 && draft.base && draft.now ? draft : null;
  }, null);
  return {
    get,
    put: draft => attempt(storage => { storage.setItem(prefix + draft.id, JSON.stringify({ schema: 1, ...draft })); return true; }, false),
    remove: id => attempt(storage => { storage.removeItem(prefix + id); return true; }, false),
    /** The latest first. */
    list: wanted => attempt(storage => Array.from({ length: storage.length }, (_, i) => storage.key(i)), [])
      .filter(key => key?.startsWith(prefix)).map(key => get(key.slice(prefix.length)))
      .filter(draft => draft && wanted(draft)).sort((a, b) => b.savedAt.localeCompare(a.savedAt)),
  };
}

const when = iso => new Date(iso).toLocaleString('uk-UA', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const element = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const deleteButton = (store, draft, after) => element('button', {
  type: 'button', className: 'secondary', textContent: 'Видалити чернетку',
  onclick: () => { if (confirm(`Видалити чернетку «${draft.title}» від ${when(draft.savedAt)}?`)) { store.remove(draft.id); after(); } },
});

/** The draft the server has just saved is not needed any more; its id leaves the address, so a reload is harmless. */
export function dropSaved(store) {
  const url = new URL(location.href);
  if (!url.searchParams.has('saved')) return;
  store.remove(url.searchParams.get('saved'));
  url.searchParams.delete('saved');
  history.replaceState(history.state, '', url);
}

/** «Незбережені чернетки» on the lists of projects and authors. */
export function listDrafts(place, store) {
  const drafts = store.list(draft => draft.key.startsWith(`${place.dataset.drafts}:`));
  place.replaceChildren(...(drafts.length ? [element('section', { className: 'box' },
    element('h2', { textContent: `Незбережені чернетки (${drafts.length})` }),
    ...drafts.map(draft => element('p', { className: 'draft' },
      element('a', { href: draft.url, textContent: draft.title }), element('span', { className: 'muted', textContent: when(draft.savedAt) }), deleteButton(store, draft, () => listDrafts(place, store)))))] : []));
}

const kept = control => control.name && control.type !== 'hidden' && control.matches('input, select, textarea');
const keyOf = control => (control.type === 'checkbox' ? `${control.name}=${control.value}` : control.name);
/** The axis whose value the categories have locked: the editor's own choice waits in data-explicit. */
const lockedAxis = control => {
  const axis = control.closest('[data-axis]');
  return axis?.querySelector('label[data-from]') ? axis : null;
};

/** What the form holds, by the editor's own choice: what the categories only lock is not a change. */
function snapshot(form) {
  const state = {};
  for (const control of [...form.elements].filter(kept)) {
    const key = keyOf(control);
    if (control.type === 'checkbox') state[key] = (control.disabled ? control.dataset.explicit === '1' : control.checked) ? '1' : '';
    else if (control.type === 'radio') {
      const axis = lockedAxis(control);
      if (axis) state[key] = axis.dataset.explicit ?? '';
      else if (control.checked) state[key] = control.value;
      else state[key] ??= '';
    } else state[key] = control.value;
  }
  return state;
}

/** Puts values into the form, adding rows where needed; returns what has no place in it. */
function fill(form, set, addRow) {
  for (const key of Object.keys(set)) {
    const row = rowOf(key);
    if (row && !form.elements.namedItem(key.replace(/=.*$/s, ''))) addRow(row[1], Number(row[2]));
  }
  const left = new Set(Object.keys(set).filter(key => set[key]));
  for (const control of [...form.elements].filter(kept)) {
    const key = keyOf(control);
    if (!Object.hasOwn(set, key)) continue;
    left.delete(key);
    control.closest('details')?.setAttribute('open', '');
    if (control.type === 'checkbox') {
      if (control.disabled) control.dataset.explicit = set[key] ? '1' : '0';
      else control.checked = Boolean(set[key]);
    } else if (control.type === 'radio') {
      const axis = lockedAxis(control);
      if (axis) axis.dataset.explicit = set[key];
      else control.checked = control.value === set[key];
    } else {
      // A text taken from a link the form did not know yet when it was opened.
      if (control.matches('select[name^="source."][name$=".url"]') && set[key] && ![...control.options].some(option => option.value === set[key]))
        control.add(new Option(set[key], set[key]));
      control.value = set[key];
      if (control.matches('textarea')) control.rows = Math.min(14, Math.max(control.rows, set[key].split('\n').length + 1));
    }
  }
  return [...left];
}

/** A field in words: «Посилання · Адреса» would need the whole page, its own caption is enough beside its value. */
function captionOf(form, key) {
  const control = [...form.elements].find(item => kept(item) && keyOf(item) === key);
  const label = control?.closest('label');
  const own = control?.getAttribute('aria-label') || (label?.querySelector('span') ?? label)?.textContent.trim();
  if (control?.type !== 'radio') return own || key;
  return control.closest('fieldset')?.querySelector('legend')?.textContent.trim() || key;
}

/**
 * Keeps the form's draft as it is edited and offers the drafts left from before. `addRow(kind, index)` adds a row of
 * links or descriptions. The server puts the draft's id back into the form when it could not save it.
 */
export function keepDraft(form, { store, addRow }) {
  const { draft: key, draftUrl: url } = form.dataset;
  const idField = form.elements.namedItem('draft');
  const version = form.elements.namedItem('version')?.value ?? null;
  const returned = idField.value ? store.get(idField.value) : null;
  const base = returned?.base ?? snapshot(form);
  let id = idField.value || crypto.randomUUID();
  idField.value = id;
  let [timer, dirty, safe] = [null, false, true];

  const status = element('span', { className: 'muted draft-status' });
  form.querySelector('.actions')?.append(status);
  const persist = () => {
    clearTimeout(timer);
    timer = null;
    const now = snapshot(form);
    if (unchanged(base, now)) {
      store.remove(id);
      [dirty, safe, status.textContent] = [false, true, ''];
      return;
    }
    const savedAt = new Date().toISOString();
    safe = store.put({ id, key, url, version, title: now.name?.trim() || form.dataset.draftTitle, savedAt, base, now });
    status.textContent = safe ? `Чернетку збережено о ${new Date(savedAt).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })}`
      : 'Браузер не зберігає чернетку: не закривайте форму без збереження';
  };
  const edited = () => {
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(persist, 400);
  };
  const flush = () => { if (timer) persist(); };
  form.addEventListener('input', edited);
  form.addEventListener('change', edited);
  let leaving = false;
  form.addEventListener('submit', () => { leaving = true; if (dirty) persist(); });
  window.addEventListener('pageshow', () => { leaving = false; });
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  // Asked only when the draft could not be kept.
  window.addEventListener('beforeunload', event => {
    flush();
    if (dirty && !safe && !leaving) event.preventDefault();
  });

  const offers = element('div');
  form.before(offers);
  const restore = draft => {
    flush();
    const { set, conflicts } = restorePlan(draft, snapshot(form), { whole: version === null });
    const homeless = fill(form, set, addRow).map(name => ({ key: name, value: set[name] }));
    const lost = [...conflicts, ...homeless];
    form.dispatchEvent(new Event('draft-restored'));
    // The restored draft goes on as this form's one; with something left out it stays whole until deleted.
    if (!lost.length) {
      if (version !== null) store.remove(id);
      id = draft.id;
      idField.value = id;
    }
    dirty = true;
    persist();
    if (lost.length) offer(lost); else offer();
    if (!lost.length) offers.prepend(element('p', { className: 'notice', role: 'status', textContent: `Чернетку від ${when(draft.savedAt)} відновлено. Перевірте й збережіть.` }));
  };
  /** The drafts left from before; `lost`: fields the last restored one could not bring back. */
  function offer(lost = []) {
    const drafts = store.list(draft => draft.key === key && draft.id !== id);
    offers.replaceChildren(
      ...(lost.length ? [element('div', { className: 'error', role: 'alert' },
        element('strong', { textContent: 'Чернетку відновлено, але не всю: ці поля в записі вже інші. Перенесіть потрібне вручну, а тоді видаліть чернетку.' }),
        element('ul', {}, ...lost.map(({ key: name, value }) => element('li', { className: 'draft-text',
          textContent: `${captionOf(form, name)}: у чернетці — ${name.includes('=') ? (value ? 'позначено' : 'не позначено') : value ? `«${value}»` : 'порожньо'}` }))))] : []),
      ...drafts.map(draft => element('div', { className: 'notice draft' },
        element('span', { textContent: `Незбережена чернетка${draft.title ? ` «${draft.title}»` : ''} від ${when(draft.savedAt)}.${draft.version !== version
          ? ' Запис відтоді змінився: перенесуться лише ваші правки.' : ''}` }),
        element('button', { type: 'button', textContent: 'Відновити чернетку', onclick: () => restore(draft) }), deleteButton(store, draft, () => offer(lost)))));
  }
  offer();
}
