// The local panel's only script (served as /panel.js). The forms work without it; it adds rows (links, descriptions
// from resources) and asks before leaving a form with unsaved changes.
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

  let dirty = false;
  form.addEventListener('input', () => { dirty = true; });
  form.addEventListener('change', () => { dirty = true; });
  form.addEventListener('submit', () => { dirty = false; });
  window.addEventListener('beforeunload', event => {
    if (dirty) event.preventDefault();
  });
}
