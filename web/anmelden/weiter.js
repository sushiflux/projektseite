// A step between the library beside a mockup and every other page. The library stands in a frame without an origin, and a
// browser sends the session along only when a page of the site itself leads on. So this page, which needs no session, does:
// "/anmelden/weiter.html#/a/path/". Without a session the way ends at the sign-in, as from everywhere else.
(function () {
  'use strict';
  document.documentElement.style.background = 'var(--ground)';
  var wanted = location.hash.slice(1), to = new URL('/', location.origin);
  // only a path of this site, never another address
  if (/^\/(?![/\\])[^\\\u0000-\u001f]*$/.test(wanted)) {
    var u = new URL(wanted, location.origin);
    if (u.origin === location.origin && u.pathname.slice(0, 2) !== '//') to = u;
  }
  location.replace(to.pathname + to.search + to.hash);
})();
