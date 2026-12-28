// Sets light or dark before the first paint. The cookie is shared with the confirm list; on the very
// first visit the operating system decides once.
(function () {
  var found = /(?:^|; )clr-mode=(light|dark)(?:;|$)/.exec(document.cookie);
  var mode = found ? found[1] : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  if (!found) document.cookie = 'clr-mode=' + mode + '; path=/; max-age=31536000; SameSite=Strict';
  document.documentElement.dataset.m = mode;
})();
