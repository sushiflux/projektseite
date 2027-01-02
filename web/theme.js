// Earlier versions kept names and colours of the projects in the browser. The mockups of every project share that place, so
// it goes; nothing of this kind may be kept again.
(function () {
  // The browser tells every open page of the site which address has changed localStorage, an open mockup of another project
  // too, and most addresses name a project. So no page writes there itself: an empty frame does, which has no address.
  // value: null removes the key.
  window.projuvoMerke = function (key, value) {
    var frame = null;
    try {
      if (localStorage.getItem(key) === value) return;
      frame = document.createElement('iframe');
      document.documentElement.append(frame);
      var store = frame.contentWindow.localStorage;
      if (value === null) store.removeItem(key); else store.setItem(key, value);
    } catch (e) { /* storage refused */ }
    if (frame) frame.remove();
  };
  try {
    window.projuvoMerke('projuvo-farben', null);
    sessionStorage.removeItem('projuvo-projekte');
    for (var i = sessionStorage.length - 1; i >= 0; i--) { var key = sessionStorage.key(i); if (/^projuvo-mockups-/.test(key)) sessionStorage.removeItem(key); }
  } catch (e) { /* storage refused */ }
})();
// Sets light or dark before the first paint. The cookie is shared with the confirm list; on the very
// first visit the operating system decides once.
(function () {
  // from a mockup page at an address that cannot tell the site otherwise (heim.js); the rest is for the library (rahmen.js). Only
  // there: elsewhere nobody needs it, and any website could switch with a link
  var told = location.hostname === 'projekte' && /^#(bib=[a-z]*\.\d{1,6})?\.(light|dark)$/.exec(location.hash);
  if (told) {
    document.cookie = 'clr-mode=' + told[2] + '; path=/; max-age=31536000; SameSite=Strict';
    try { history.replaceState(history.state, '', location.pathname + location.search + (told[1] ? '#' + told[1] : '')); } catch (e) { /* too many calls */ }
  }
  // a design chosen earlier gets the attributes of design.js
  var design = location.hostname === 'projekte' && /(?:^|; )design=(modern|kachel)(?:;|$)/.exec(document.cookie);
  if (design) document.cookie = 'design=' + design[1] + '; path=/; max-age=31536000; SameSite=Lax';
  var found = /(?:^|; )clr-mode=(light|dark)(?:;|$)/.exec(document.cookie);
  var mode = found ? found[1] : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  if (!found) document.cookie = 'clr-mode=' + mode + '; path=/; max-age=31536000; SameSite=Strict';
  document.documentElement.dataset.m = mode;
})();
