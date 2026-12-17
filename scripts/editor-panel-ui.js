// The local panel's only script (served as /panel.js). The forms work without it; it adds rows of links and asks
// before leaving a form with unsaved changes.
for (const form of document.querySelectorAll('form[data-editor]')) {
  const body = form.querySelector('[data-links] tbody');
  const template = form.querySelector('template[data-link-row]');
  const add = form.querySelector('[data-add-link]');
  if (body && template && add) {
    add.hidden = false;
    add.addEventListener('click', () => {
      const used = [...form.querySelectorAll('[name^="link."]')].map(input => Number(input.name.split('.')[1]));
      const index = Math.max(-1, ...used) + 1;
      body.insertAdjacentHTML('beforeend', template.innerHTML.replaceAll('__index__', String(index)));
      body.lastElementChild?.querySelector('input[type=url]')?.focus();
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
