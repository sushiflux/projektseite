// On the address of a project (see server/njs/adressen.js): what its mockup page has to do with the site. Light or dark and the
// design live on the site, in cookies that do not reach this address. Loaded before haus.js, and only there.
(function () {
  'use strict';
  const haupt = document.currentScript.getAttribute('data-haupt'), design = document.currentScript.getAttribute('data-design');
  const ERNEUT = 'projuvo-erneut';
  // below the same parent the two share their cookies with each other's requests; "http://projekte" is a place of its own
  const nah = location.hostname.endsWith('.' + new URL(haupt).hostname);
  // Single mockups look up light or dark where the Zentrale keeps it, and the page has just been given it from the cookie.
  const id = window.ZENTRALE_DATA && window.ZENTRALE_DATA.config && window.ZENTRALE_DATA.config.id, modus = document.documentElement.dataset.m;
  try { if (id && modus && !/[?&]m=/.test(location.search) && localStorage.getItem(id + '-mockup-m') !== modus) localStorage.setItem(id + '-mockup-m', modus); } catch (e) { /* storage refused */ }

  let filter = null;
  const taken = /(?:^|; )projuvo-filter=(alle|aktiv|wartet)(?:;|$)/.exec(document.cookie);
  if (taken) { filter = taken[1] === 'alle' ? '' : taken[1]; document.cookie = 'projuvo-filter=; path=/; max-age=0'; }

  /** Asks the site or tells it "light" or "dark". Nothing else can be said to it from here. */
  const reden = (modus) => fetch(haupt + '/_modus/' + (modus ? '?m=' + modus : ''), { method: modus ? 'POST' : 'GET', credentials: 'include', cache: 'no-store' });
  let gesagt = 0;
  const heim = window.projuvoHeim = {
    haupt,
    /** The filter of the library on the page before, or null. */
    filter,
    sagen(modus) { gesagt++; if (nah) reden(modus).catch(() => { /* the site is away; the next visit takes its choice again */ }); },
    /** Gives light or dark as chosen on the site, when that is known. Another design there loads this page anew, once. */
    fragen(dann) {
      const stand = gesagt;
      if (nah) reden().then((a) => (a.ok ? a.json() : null)).then((d) => {
        if (!d || stand !== gesagt) return;
        if (d.modus) dann(d.modus);
        let schon = '';
        try { schon = sessionStorage.getItem(ERNEUT); if (d.design === design) sessionStorage.removeItem(ERNEUT); else sessionStorage.setItem(ERNEUT, d.design); } catch (e) { return; }
        if (d.design !== design && schon !== d.design) location.replace(haupt + location.pathname + location.search + location.hash);
      }).catch(() => { /* the site is away */ });
    },
  };

  // A page of the site opened from here takes over the filter, and light or dark where it cannot be told otherwise. Also through
  // the open shadow trees of the frame. Another tab takes over nothing, as everywhere.
  window.addEventListener('click', (e) => {
    const link = e.composedPath().find((n) => n.tagName === 'A' && n.hasAttribute('href'));
    if (!link || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const was = link.getAttribute('href');
    if (!was.startsWith(haupt + '/') || was.includes('#') || (nah && heim.filter === null)) return;
    link.setAttribute('href', was + '#' + (heim.filter === null ? '' : 'bib=' + heim.filter + '.0') + (nah ? '' : document.documentElement.dataset.m === 'dark' ? '.dark' : '.light'));
    setTimeout(() => link.setAttribute('href', was));
  }, true);
})();
