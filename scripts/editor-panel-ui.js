// The local panel's only script (served as /panel.js). The forms work without it; it adds rows (links, descriptions
// from resources), fills in the platform and the caption of a pasted address and asks before leaving a form with
// unsaved changes.
for (const form of document.querySelectorAll('form[data-editor]')) {
  for (const add of form.querySelectorAll('[data-add]')) {
    const kind = add.dataset.add;
    const rows = form.querySelector(`[data-rows="${kind}"]`);
    const template = form.querySelector(`template[data-row="${kind}"]`);
    if (!rows || !template) continue;
    add.hidden = false;
    add.addEventListener('click', () => {
      const used = [...form.querySelectorAll(`[name^="${kind}."]`)].map(input => Number(input.name.split('.')[1]));
      const index = Math.max(-1, ...used) + 1;
      const target = rows.querySelector('tbody') ?? rows;
      target.insertAdjacentHTML('beforeend', template.innerHTML.replaceAll('__index__', String(index)));
      target.lastElementChild?.querySelector('input[type=url], textarea')?.focus();
    });
  }

  linkAutofill(form);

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
 * hand stay as they are.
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
  // The caption follows the platform while it is empty or still the name of the previous platform.
  const follow = (row, before, after) => {
    const { label } = parts(row);
    const caption = label.value.trim();
    if (!caption || caption === nameOf(before)) label.value = nameOf(after);
  };
  for (const row of form.querySelectorAll('[data-link]')) {
    row.dataset.detected = detect(parts(row).url.value) ?? '';
    row.dataset.platform = parts(row).platform.value;
  }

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
