// Short ways to the elements of the page.
export const $ = (id) => document.getElementById(id);
/** Shows a text, or nothing at all if it is empty. */
export function tell(id, text) {
  if ($(id).textContent !== text) $(id).textContent = text;
  $(id).hidden = !text;
}
/** A new element with properties and children. A child can be a text. */
export function make(tag, properties = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(properties)) {
    if (name in element) element[name] = value; else element.setAttribute(name, value);
  }
  element.append(...children);
  return element;
}
export const press = (element, on) => element.setAttribute('aria-pressed', String(on));
