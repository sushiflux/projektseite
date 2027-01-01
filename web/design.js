// The choice between the two designs on the settings page, used by both of them. The choice is a cookie, like light or
// dark; the web server reads it and sends every page in that design, so choosing only writes the cookie and loads again.
window.projuvoDesign = function (current) {
  'use strict';
  const DESIGNS = [['modern', 'Modern', 'Liste links, große Bühne, Cover'], ['kachel', 'Kachel', 'Kopfleiste oben, Kacheln darunter']];
  const FOCUS = 'projektseite-design';
  const node = (tag, attributes, text) => {
    const e = document.createElement(tag);
    for (const name of Object.keys(attributes)) e.setAttribute(name, attributes[name]);
    if (text) e.textContent = text;
    return e;
  };
  const group = node('div', { class: 'dwahl', role: 'group', 'aria-label': 'Design' });
  const buttons = DESIGNS.map(([id, name]) => {
    const button = node('button', { type: 'button', 'data-design': id, 'aria-pressed': String(id === current), 'aria-describedby': 'design-' + id }, name);
    button.addEventListener('click', () => {
      if (id === current) return;
      // same attributes as the cookie of light and dark
      document.cookie = 'design=' + id + '; path=/; max-age=31536000; SameSite=Strict';
      try { sessionStorage.setItem(FOCUS, id); } catch (e) { /* storage refused */ }
      location.reload();
    });
    return button;
  });
  group.append(...buttons, ...DESIGNS.map(([id, , says]) => node('p', { id: 'design-' + id }, says)));

  // after the reload the keyboard stands where it was
  let chosen = '';
  try { chosen = sessionStorage.getItem(FOCUS) || ''; sessionStorage.removeItem(FOCUS); } catch (e) { /* storage refused */ }
  if (chosen === current) requestAnimationFrame(() => buttons.find((b) => b.getAttribute('data-design') === current).focus({ preventScroll: true }));
  return group;
};
