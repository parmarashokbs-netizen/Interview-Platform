/**
 * Builds an element. Text always goes in as text, never as HTML, so nothing a student, an admin or
 * the AI writes can run as code.
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
    else if (name === 'value') el.value = value;
    else el.setAttribute(name, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== undefined && c !== null && c !== false));
  return el;
}

export const formatDate = (value) =>
  new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export const score = (value) => (value === null || value === undefined ? '–' : String(Math.round(value * 10) / 10));

export const heading = (title, intro) => h('div', { class: 'heading' }, h('h1', {}, title), intro && h('p', {}, intro));

export const errorBox = () => h('p', { class: 'error', role: 'alert' });

let ids = 0;
/** A label with its input. `hint` is read out together with the input. */
export function field(label, input, hint) {
  const id = `f${++ids}`;
  input.id = id;
  if (hint) input.setAttribute('aria-describedby', `${id}-hint`);
  return h('div', { class: 'field' }, h('label', { for: id }, label), input, hint && h('small', { id: `${id}-hint` }, hint));
}

/** Runs `action` once at a time, with the button off meanwhile, and shows what went wrong. */
export async function run(button, error, action) {
  if (button.disabled) return;
  button.disabled = true;
  error.textContent = '';
  try {
    await action();
  } catch (err) {
    error.textContent = err.message;
  } finally {
    button.disabled = false;
  }
}

/** A form with an error line and one button. `action` gets the fields by name. */
export function form(label, fields, action) {
  const button = h('button', { class: 'primary' }, label);
  const error = errorBox();
  const onsubmit = (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.target));
    return run(button, error, () => action(values, event.target));
  };
  return h('form', { onsubmit }, fields, error, button);
}

export function actionButton(label, action, props = {}) {
  const error = errorBox();
  const button = h('button', { type: 'button', ...props, onclick: () => run(button, error, action) }, label);
  return h('span', { class: 'action' }, button, error);
}

/** Asks before something that cannot be undone. Resolves to true or false. */
export function ask(question, yes) {
  return new Promise((resolve) => {
    const dialog = h(
      'dialog',
      { 'aria-label': question },
      h('p', {}, question),
      h('form', { method: 'dialog', class: 'row' }, h('button', { value: 'yes', class: 'danger' }, yes), h('button', { value: '' }, 'Cancel')),
    );
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(dialog.returnValue === 'yes');
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

/** A list that loads page by page. */
export async function pagedList(load, renderItem, empty) {
  const list = h('ul', { class: 'list' });
  const more = actionButton('Show more', () => addPage());
  let cursor;
  async function addPage() {
    const page = await load(cursor ? `&cursor=${encodeURIComponent(cursor)}` : '');
    list.append(...page.items.map((item) => h('li', {}, renderItem(item))));
    cursor = page.nextCursor;
    more.hidden = !cursor;
  }
  await addPage();
  return list.children.length ? h('div', {}, list, more) : h('p', { class: 'empty' }, empty);
}
