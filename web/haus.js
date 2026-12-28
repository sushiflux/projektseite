// Puts the way back onto the Mockup-Zentrale when the Projektseite serves it: the house to all projects and the step
// back to this project, at the start of its top bar, in the colours of the Zentrale. The web server adds this file to
// the page; the Zentrale itself is not changed and still works from disk. No dependencies, no key handling of its own.
(function () {
  'use strict';
  if (window.projektseiteHaus) return;
  window.projektseiteHaus = true;
  // inside a frame, or as a view within a question, the Zentrale around it already has the house
  if (window.top !== window.self || new URLSearchParams(location.search).get('zentrale') === '1') return;
  const at = /^\/([^/]+)\/mockups(\/|$)/.exec(location.pathname);
  if (!at) return;

  const svg = (d) => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter">' + d + '</svg>';
  const HOUSE = svg('<path d="M3 11.5L12 4l9 7.500"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5h4v5"/>');
  const LEFT = svg('<path d="M19 12H6M11 6.5L5.5 12l5.5 5.5"/>');

  // The bar of the Zentrale has a fixed height (--top). Where the window is narrow the house gets a line of its own and
  // the bar grows by it. The house stands as far from the left as on every page of the Projektseite.
  const STYLE = '#app>.top{padding-left:20px}'
    + '#app>.top>.ps-haus{display:flex;flex:none;align-items:center;gap:12px;min-width:0}'
    + '.ps-haus a{display:flex;align-items:center;min-height:48px;border-radius:4px;text-decoration:none}'
    + '.ps-haus .ps-home{flex:none;justify-content:center;width:48px;height:48px;background:var(--accbg,#eaf2f8);color:var(--acc,#1f5f8f)}'
    + '.ps-haus .ps-home:hover{background:var(--acc,#1f5f8f);color:var(--onacc,#fff)}'
    + '.ps-haus .ps-home svg{width:22px;height:22px}'
    + '.ps-haus .ps-project{gap:8px;min-width:48px;max-width:220px;color:var(--mu,#4c5661);font-weight:500;line-height:1.2;overflow-wrap:anywhere}'
    + '.ps-haus .ps-project:hover{color:var(--acc,#1f5f8f)}'
    + '.ps-haus .ps-project svg{width:18px;height:18px}'
    // the name stands in the step back now; the logo stays as the way to the overview of the Zentrale
    + '#app>.top>.ps-haus~.brand span{display:none}'
    + '#app>.top>.ps-haus~.brand:not(:has(img)){display:none}'
    + '@media(max-width:959px){'
    + '#app>.top{flex-wrap:wrap;align-content:center;row-gap:0}'
    + '#app>.top>.ps-haus{order:-1;flex:1 0 100%;min-height:56px}'
    + '#app.p-dash,#app.p-mockup,#app.p-frage,#app.p-gross,#app.p-ansicht{--top:120px}'
    + '}'
    // the Zentrale gives its search a line of its own up to 700 px; above that it shares the second line
    + '@media(min-width:701px) and (max-width:959px){#app>.top>.sbox{flex:1 1 160px}}'
    + '@media(max-width:759px){#app>.top{padding-left:16px}}'
    + '@media(max-width:700px){'
    + '#app.p-dash,#app.p-mockup{--top:180px}'
    + '.ps-haus .ps-project{max-width:none}'
    + '}';

  function projectName() {
    const data = window.ZENTRALE_DATA;
    const name = data && data.config && data.config.name;
    if (typeof name === 'string' && name.trim()) return name;
    let slug = at[1];
    try { slug = decodeURIComponent(slug); } catch (e) { /* keep it as it is */ }
    return slug.charAt(0).toUpperCase() + slug.slice(1);
  }

  function link(cls, href, drawing, attributes) {
    const a = document.createElement('a');
    a.className = cls;
    a.href = href;
    for (const name of Object.keys(attributes || {})) a.setAttribute(name, attributes[name]);
    const holder = document.createElement('template');
    holder.innerHTML = drawing; // fixed drawings of this file only
    a.appendChild(holder.content.firstChild);
    return a;
  }

  let box = null;
  function build() {
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.appendChild(style);
    const wrap = document.createElement('div');
    wrap.className = 'ps-haus';
    // data-tip is the tooltip the Zentrale draws itself
    wrap.appendChild(link('ps-home', '/', HOUSE, { 'aria-label': 'Alle Projekte', 'data-tip': 'Alle Projekte' }));
    const project = link('ps-project', '/' + at[1] + '/', LEFT);
    const name = document.createElement('span');
    name.textContent = projectName();
    project.appendChild(name);
    wrap.appendChild(project);
    return wrap;
  }

  /** The Zentrale empties its bar on every step, so the same nodes are put back to the front. */
  function place() {
    const bar = document.querySelector('#app > header.top');
    if (!bar) return;
    if (!box) box = build();
    if (bar.firstChild !== box) bar.insertBefore(box, bar.firstChild);
  }

  new MutationObserver(place).observe(document.documentElement, { childList: true, subtree: true });
  place();
})();
