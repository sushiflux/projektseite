// Projuvo front end: one shell for the overview, a project, its changelogs and its security findings, plus the about
// page. The library around every page is in rahmen.js, stage and shelves in buehne.js, the colours of a project in
// farben.js, the building blocks in teile.js. What belongs to security is in sicherheit.js, the arrangement of the overview
// in uebersicht.js, its numbers as cards or rings in zahlen.js. The version for a server has a sign-in and collects the
// projects from elsewhere; on the PC none of that shows.
// Everything that comes from the server is put into the page as text only.
(function () {
  'use strict';

  const doc = document, root = doc.documentElement, body = doc.body;
  const lib = doc.getElementById('lib'), main = doc.getElementById('main');
  const PAGE = body.dataset.page || 'shell';
  const POLL_MS = 15000, TIMEOUT_MS = 8000;
  const T = window.ProjuvoTeile(() => render());
  const { svg, icon, el, fixed, str, list, count, pad2, clock, hrefOf, byName, mini, stateSign, children, mockupNumbers, look, emblem, naming, branded, paintColours } = T;

  // ---------- small helpers ----------
  const safeDecode = (s) => { try { return decodeURIComponent(s); } catch (e) { return s; } };
  const norm = (s) => safeDecode(s).normalize('NFC').toLowerCase();

  // ---------- where we are ----------
  function route() {
    if (PAGE !== 'shell') return { view: PAGE };
    const parts = location.pathname.split('/').filter(Boolean);
    if (!parts.length) return { view: 'overview' };
    if (parts[0].startsWith('_') || parts[0].startsWith('.')) return { view: 'notfound' };
    // the settings and the page across all projects go before a project folder of the same name
    if (parts.length === 1 && norm(parts[0]) === 'einstellungen') return { view: 'settings' };
    if (parts.length === 1) return norm(parts[0]) === 'sicherheit' ? { view: 'allsec' } : { view: 'project', slug: norm(parts[0]) };
    if (parts.length === 2 && parts[1] === 'changelog') return { view: 'changelog', slug: norm(parts[0]) };
    if (parts.length === 2 && parts[1] === 'sicherheit') return { view: 'security', slug: norm(parts[0]) };
    if (parts.length === 2 && parts[1] === 'roadmap') return { view: 'roadmap', slug: norm(parts[0]) };
    return { view: 'notfound' };
  }

  // ---------- data ----------
  // extra: what a page asks for on top of the list of projects, by kind (see EXTRA): { for: pfad, json, text }
  const data = { projects: null, projectsText: '', extra: {}, failure: null, stale: null, since: null, signOut: null, unread: false };
  const EXTRA = {
    road: { url: '/_api/roadmap/', list: 'punkte', has: (p) => !!p.roadmap },
    log: { url: '/_api/changelog/', list: 'versionen', has: (p) => !!p.changelog },
    mock: { url: '/_api/mockups/', list: 'punkte', has: (p) => !!(p.mockups && p.mockups.zahlen) },
  };
  const WANTS = { overview: ['road'], changelog: ['log'], roadmap: ['road'], project: ['road', 'log', 'mock'] };
  /** What is known about one project, or null while it is on its way. */
  const got = (kind, p) => (data.extra[kind] && data.extra[kind].for === p.pfad ? data.extra[kind].json : null);
  let version = null;
  const findProject = (slug) => list(data.projects).find((p) => norm(str(p.pfad)) === slug) || null;
  const bare = (name) => ({ ordner: name, pfad: encodeURIComponent(name.normalize('NFC').toLowerCase()), mockups: null, changelog: null, roadmap: null, liste: null });
  /** The tiles plus what only the security check knows, in the order of the tiles. */
  const everyProject = () => {
    const known = new Set(list(data.projects).map((p) => str(p.ordner)));
    return [...list(data.projects), ...sec.names().filter((n) => !known.has(n)).map(bare)].sort(byName);
  };

  class Failure extends Error {
    constructor(kind, url, status, message) {
      super(message || kind);
      this.kind = kind; this.url = url; this.status = status || 0; this.detail = message || '';
    }
  }

  async function getJson(url) {
    let res, text;
    try {
      res = await fetch(url, { cache: 'no-store', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      text = await res.text();
    } catch (e) {
      throw new Failure('net', url, 0, str(e && e.message));
    }
    // the session is over: to the sign-in page, and from there back to here; the about page is open to everybody
    if (res.status === 401 && PAGE !== 'ueber') location.assign('/anmelden/?zurueck=' + encodeURIComponent(location.pathname + location.search));
    let json = null;
    try { json = JSON.parse(text); } catch (e) { json = null; }
    const kind = json && json.fehler === 'ordner' ? 'ordner' : json && json.fehler === 'ordner_fehlt' ? 'gone' : 'http';
    if (!res.ok) throw new Failure(kind, url, res.status, json ? str(json.text) : '');
    if (!json || typeof json !== 'object') throw new Failure('format', url, res.status, 'Die Antwort ist kein JSON.');
    return { json, text };
  }

  let busy = false, again = false, timer = 0;
  /** Settings, account and the about page need the projects for the library alone: there a failure is no news. */
  const aside = () => PAGE !== 'shell' || ['settings', 'notfound'].includes(route().view);
  async function refresh() {
    if (busy) { again = true; return; }
    busy = true;
    try {
      const got = await getJson('/_api/projekte');
      if (!Array.isArray(got.json.projekte)) throw new Failure('format', '/_api/projekte', 200, 'In der Antwort fehlt die Liste „projekte“.');
      data.projects = got.json.projekte;
      data.projectsText = got.text;
      data.unread = false;
      frame.remember(data.projects);
      if (!aside()) await fetchExtra(route());
      data.failure = null;
      data.stale = null;
      data.since = new Date();
      askAccount();
      ui.staleClosed = false;
    } catch (e) {
      const failure = e instanceof Failure ? e : new Failure('format', '', 0, str(e && e.message));
      // keep what is already on the screen; only a first load turns into a state of its own, and so does a folder that is gone
      if (aside()) data.unread = true;
      else if (hasContent() && failure.kind !== 'gone') data.stale = failure;
      else {
        data.failure = failure;
        data.stale = null;
      }
    } finally {
      busy = false;
    }
    render();
    if (again) { again = false; refresh(); }
  }

  /** The further lists of a page, at once and each on its own, so that one that fails leaves the others. */
  async function fetchExtra(at) {
    // the stage of the overview says what is done in the next step
    const p = WANTS[at.view] && (at.view === 'overview' ? ov && ov.onStage(data.projects) : findProject(at.slug));
    const kinds = p ? WANTS[at.view].filter((kind) => EXTRA[kind].has(p)) : [];
    for (const kind of Object.keys(data.extra)) if (!kinds.includes(kind)) delete data.extra[kind];
    // the page of a project is complete without its lists, so it does not wait for them
    if (at.view === 'project' && kinds.some((kind) => !got(kind, p))) render();
    const done = await Promise.allSettled(kinds.map(async (kind) => {
      const spec = EXTRA[kind], url = spec.url + p.pfad;
      const answer = await getJson(url);
      if (!Array.isArray(answer.json[spec.list])) throw new Failure('format', url, 200, 'In der Antwort fehlt die Liste „' + spec.list + '“.');
      data.extra[kind] = { for: p.pfad, json: answer.json, text: answer.text };
      // each tile of a project fills as soon as its own list is there
      if (at.view === 'project') render();
    }));
    const failed = done.find((x) => x.status === 'rejected');
    if (failed && at.view !== 'overview') throw failed.reason;
  }

  /** Is there something on screen for the current page that must stay when an update fails? */
  function hasContent() {
    const at = route();
    if (!data.projects) return false;
    return !waitsFor(at, findProject(at.slug));
  }
  /** Is the second request of a page, for its changelog or roadmap, still missing? */
  function waitsFor(at, p) {
    if (!p) return false;
    if (at.view === 'changelog') return !!p.changelog && !got('log', p);
    return at.view === 'roadmap' && !!p.roadmap && !got('road', p);
  }

  function schedule() {
    clearTimeout(timer);
    if (doc.visibilityState !== 'visible') return;
    timer = setTimeout(async () => { await refresh(); schedule(); }, POLL_MS);
  }

  // ---------- view state that is not part of the address ----------
  // twoMockups and the like: how much room the tiles keep, fixed once so that later news move nothing
  const ui = { popOpen: false, open: {}, shown: null, staleClosed: false, entered: false, twoMockups: false, twoSecurity: false, missRows: 0, missOpen: false, copied: '' };

  // ---------- project facts ----------
  const CHANNEL = { release: 'Release', beta: 'Beta β', nightly: 'Nightly α' };
  const CHANNEL_SHORT = { release: 'Release', beta: 'Beta', nightly: 'Nightly' };
  const ORDER = ['release', 'beta', 'nightly'];
  const channelName = (ch) => CHANNEL[ch] || str(ch);
  const channelShort = (ch) => CHANNEL_SHORT[ch] || str(ch);
  const niceDate = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(str(d)) ? d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4) : str(d));
  const versionName = (v) => (/^vNEXT/i.test(str(v)) ? 'Nächste Version' : str(v));
  const newestOf = (p) => (p.changelog && p.changelog.neueste) || null;

  // ---------- where a state comes from: only a server, which collects the projects, says so ----------
  const SOURCES = { pc: 'vom PC', github: 'von GitHub' };
  const OLD_MS = 86400000;
  const AT_PC = 'wartet auf dich, am PC bestätigen';
  /** An open list of a collected project is confirmed on the PC; there is no list to open here. */
  const atPc = (p) => !!(p.liste && p.herkunft);
  function since(t) {
    const minutes = Math.floor((Date.now() - t) / 60000);
    if (minutes < 1) return 'gerade eben';
    if (minutes < 60) return 'vor ' + count(minutes, 'Minute', 'Minuten');
    const day = (ms) => new Date(ms).setHours(0, 0, 0, 0);
    const days = Math.round((day(Date.now()) - day(t)) / OLD_MS);
    if (days <= 0) return 'vor ' + count(Math.floor(minutes / 60), 'Stunde', 'Stunden');
    return days === 1 ? 'gestern' : 'vor ' + days + ' Tagen';
  }
  /** null on the PC. "why" is set when the state may not be the latest: the last look failed or is older than a day. */
  function origin(p) {
    const h = p && p.herkunft;
    if (!h || typeof h !== 'object') return null;
    const stand = Date.parse(h.stand), looked = Date.parse(h.geprueft);
    const seen = Number.isNaN(looked) ? stand : looked;
    const text = (SOURCES[h.quelle] || 'Quelle unbekannt') + ', ' + (Number.isNaN(stand) ? 'Zeit unbekannt' : since(stand));
    const why = h.fehler ? 'Abgleich gescheitert' : Number.isNaN(seen) || Date.now() - seen > OLD_MS ? 'veraltet' : '';
    return { text, why, fehler: str(h.fehler) };
  }
  function originNote(p) {
    const o = origin(p);
    if (!o) return null;
    return el('small', { c: 'origin' + (o.why ? ' warnt' : ''), k: 'origin' }, [o.why ? icon('warn') : null, el('span', { t: (o.why ? o.why + ': ' : '') + o.text })]);
  }
  /** The same across the page of a project, with the whole reason of a failed look. */
  function originLine(p) {
    const o = origin(p);
    if (!o) return null;
    const line = el('p', { c: 'srchead', k: 'head' }, [o.why ? icon('warn') : null, el('span', { t: o.why ? o.why + ': Stand ' + o.text : 'Stand ' + o.text })]);
    const id = 'origin ' + str(p.pfad);
    return el('div', { c: 'source report' + (o.why ? ' warnframe' : ''), k: 'source' }, [line,
      o.fehler ? el('details', { k: 'details', a: { open: ui.open[id] ? '' : null, 'data-open': id } }, [el('summary', {}, [icon('chev'), 'Einzelheiten']), el('pre', { t: o.fehler })]) : null,
      o.fehler ? el('button', { c: 'btn swap', k: 'copy', a: { type: 'button', 'data-act': 'copy', 'data-head': 'Abgleich gescheitert: ' + str(p.ordner) + ', Stand ' + o.text } },
        [el('span', { c: 'l1', t: 'Kopieren' }), el('span', { c: 'l2', t: 'Kopiert', a: { 'aria-hidden': 'true' } })]) : null]);
  }

  // ---------- the account ----------
  // The sign-in page leaves a mark in the browser. Without it, or a project that was collected, there is nothing to ask.
  const MARK = 'projektseite-konto';
  const account = { on: false, asked: false };
  try { account.on = localStorage.getItem(MARK) === '1'; } catch (e) { /* storage refused */ }
  function setAccount(on) {
    account.on = on;
    try { if (on) localStorage.setItem(MARK, '1'); else localStorage.removeItem(MARK); } catch (e) { /* storage refused */ }
  }
  async function askAccount() {
    if (account.asked || (!account.on && PAGE !== 'konto' && !list(data.projects).some((p) => p.herkunft))) return;
    account.asked = true;
    try {
      const got = await getJson('/_api/konto/stand');
      setAccount(got.json.angemeldet === true);
    } catch (e) {
      if (e.status === 404) setAccount(false);
      else account.asked = false;
    }
    render();
  }
  /** Account and sign-out, one connected group. */
  const accountGroup = () => el('div', { c: 'acct', k: 'acct', a: { role: 'group', 'aria-label': 'Konto' } }, [
    el('a', { c: 'acctl', k: 'l', a: { href: '/_seite/konto.html', 'aria-label': 'Konto', title: 'Konto', 'aria-current': PAGE === 'konto' ? 'page' : null } }, [icon('user'), el('span', { t: 'Konto' })]),
    el('button', { c: 'acctx', k: 'x', a: { type: 'button', 'data-act': 'signout', 'aria-label': 'Abmelden', title: 'Abmelden' } }, [icon('out')])]);
  async function signOut() {
    let status = 0;
    try {
      status = (await fetch('/_api/konto/abmelden', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ueberall: false }), signal: AbortSignal.timeout(TIMEOUT_MS) })).status;
    } catch (e) { status = 0; }
    // 401: the session was over already
    if (status === 204 || status === 200 || status === 401) {
      setAccount(false);
      frame.forget();
      window.projuvoFarben.forget();
      location.assign('/anmelden/');
      return;
    }
    data.signOut = { id: 'signout', head: 'Abmelden hat nicht geklappt' + (status ? ' (Fehler ' + status + ')' : ''),
      detail: 'Du bist noch angemeldet. Bitte noch einmal versuchen.\n\nAnfrage: POST /_api/konto/abmelden' + (status ? '\nStatus: ' + status : '\nKeine Antwort.') };
    paintNotice();
  }

  /**
   * Bold, code and link marks of a changelog line, built from text nodes only. A changelog is foreign text: the lengths
   * in the patterns are bounded, and of an endless line only the start is read for marks, the rest stays as it is.
   */
  const MARKED_MAX = 10000;
  const INLINE = /(\*\*[^*]{1,2000}\*\*|`[^`]{1,2000}`|\[[^\]]{1,500}\]\([^)]{0,2000}\))/;
  function rich(text) {
    const all = str(text);
    const parts = all.slice(0, MARKED_MAX).split(INLINE);
    if (all.length > MARKED_MAX) parts.push(all.slice(MARKED_MAX));
    return parts.filter(Boolean).map((part) => {
      let m;
      if ((m = /^\*\*([^*]{1,2000})\*\*$/.exec(part))) return el('b', { t: m[1] });
      if ((m = /^`([^`]{1,2000})`$/.exec(part))) return el('code', { t: m[1] });
      if ((m = /^\[([^\]]{1,500})\]\([^)]{0,2000}\)$/.exec(part))) return doc.createTextNode(m[1]);
      return doc.createTextNode(part);
    });
  }
  const plain = (text) => rich(text).map((n) => n.textContent).join('');
  /** The small pictures in front of a line are left out, the words stay. */
  const calm = (text) => str(text).replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '');

  // ---------- numbers: one bar with the words below it, the same everywhere ----------
  // A part is { n, word, s }: s is the state, o open, b in progress, f done, r a total not told apart.
  function mockupParts(z) {
    if (z.building === null) return [{ n: z.open, word: 'offen', s: 'o' }, { n: z.all - z.open, shown: z.all, word: 'gesamt', s: 'r' }];
    return [{ n: z.open, word: 'offen', s: 'o' }, { n: z.building, word: 'in Arbeit', s: 'b' }, { n: z.done, word: 'fertig', s: 'f' }];
  }
  /** Open is a list that waits; done are the versions with a number. */
  const logParts = (p) => [{ n: p.liste ? 1 : 0, word: 'offen', s: 'o' }, { n: newestOf(p) ? 1 + list(p.changelog.davor).length : 0, word: 'fertig', s: 'f' }];
  const roadParts = (z) => [{ n: Number(z.offen) || 0, word: 'offen', s: 'o' }, { n: Number(z.arbeit) || 0, word: 'in Arbeit', s: 'b' }, { n: Number(z.fertig) || 0, word: 'fertig', s: 'f' }];

  /** The bar is decoration, the words below it carry every number. A zero steps back. */
  function numbers(parts) {
    const shares = parts.filter((x) => x.n > 0).map((x) => {
      const part = el('i', { c: 's-' + x.s });
      part.style.flexGrow = String(x.n);
      return part;
    });
    const words = parts.map((x) => {
      const n = x.shown === undefined ? x.n : x.shown;
      return el('span', { c: 'w s-' + x.s + (n ? '' : ' null') }, [el('i', { c: 'chip', a: { 'aria-hidden': 'true' } }), el('b', { t: String(n) }), ' ', el('span', { c: 'wd', t: x.word })]);
    });
    return el('span', { c: 'bars' }, [el('span', { c: 'shares', a: { 'aria-hidden': 'true' } }, shares), el('span', { c: 'words w' + parts.length }, words)]);
  }

  // ---------- shared pieces ----------

  const PRODUCT = 'Projuvo';
  /** The name of the product ends every window title. names: from the project down to this page. */
  function paintTitle(names) {
    const title = PAGE === 'ueber' ? 'Über ' + PRODUCT : [...names].reverse().concat(PRODUCT).join(' · ');
    if (doc.title !== title) doc.title = title;
  }
  /** The heading of a page with what belongs to it at the right. */
  const pageHead = (title, { of, note, kids } = {}) => el('header', { c: 'ahead', k: 'ahead' }, [
    el('h1', { k: 'title', t: title, a: { 'aria-label': of ? title + ' ' + of : null } }), note ? el('small', { k: 'note', t: note }) : null, ...(kids || [])]);
  const pageBox = (kids, cls) => el('div', { c: 'page' + (cls ? ' ' + cls : ''), k: 'page' }, kids.filter(Boolean));

  // ---------- problems ----------
  /** Headline, details behind an arrow and a button that copies everything. */
  function problem(p) {
    const en = p.en;
    const pre = el('pre', { t: p.detail });
    const details = el('details', { k: 'details', a: { open: ui.open[p.id] ? '' : null, 'data-open': p.id } }, [
      el('summary', {}, [icon('chev'), en ? 'Details' : 'Einzelheiten']), pre]);
    const copy = el('button', { c: 'btn swap', k: 'copy', a: { type: 'button', 'data-act': 'copy', 'data-head': p.head } },
      [el('span', { c: 'l1', t: en ? 'Copy' : 'Kopieren' }), el('span', { c: 'l2', t: en ? 'Copied' : 'Kopiert', a: { 'aria-hidden': 'true' } })]);
    const reload = el('button', { c: 'btn pri', k: 'reload', t: en ? 'Try again' : 'Neu laden', a: { type: 'button', 'data-act': 'reload' } });
    return el('section', { c: 'surface state problem', k: 'problem', a: { role: 'alert', lang: en ? 'en' : null } }, [
      icon('warn', 'mood'),
      el('h2', { t: p.head }), p.text ? el('p', { t: p.text }) : null, details,
      el('div', { c: 'acts' }, [copy, p.link ? el('a', { c: 'btn pri', k: 'go', t: p.link[0], a: { href: p.link[1] } }) : reload])]);
  }

  function describe(f) {
    const tech = 'Anfrage: ' + f.url + (f.status ? '\nStatus: ' + f.status : '') + (f.detail ? '\nMeldung: ' + f.detail : '');
    if (f.kind === 'gone') {
      return { id: 'gone', head: 'Dein Projekte-Ordner fehlt', text: f.detail, detail: tech, link: ['Einstellungen öffnen', '/einstellungen/'] };
    }
    if (f.kind === 'ordner') {
      return {
        id: 'ordner', head: 'Der Projektordner konnte nicht gelesen werden (Fehler ' + f.status + ')',
        detail: 'Der Webserver läuft, kommt aber nicht an deinen Projekte-Ordner heran.\n\nBitte prüfen:\n1. Gibt es den Ordner noch?\n2. Darf Docker auf das Laufwerk zugreifen?\n3. Danach neu starten: projektseite.ps1 restart\n\n' + tech,
      };
    }
    if (f.kind === 'net') {
      return {
        id: 'net', en: true, head: 'The Projuvo server is not reachable',
        text: 'This page keeps trying and comes back by itself.',
        detail: 'Please check:\n1. Is Docker running?\n2. Is the container "projektseite-web" running? Start it with: projektseite.ps1 start\n3. Then reload this page.\n\nRequest: ' + f.url + (f.detail ? '\nMessage: ' + f.detail : ''),
      };
    }
    return {
      id: 'http', en: true,
      head: f.kind === 'http' ? 'The page could not be loaded (error ' + f.status + ')' : 'The server sent an unreadable answer',
      detail: 'Please look at the log with: projektseite.ps1 logs\n\nRequest: ' + f.url + (f.status ? '\nStatus: ' + f.status : '') + (f.detail ? '\nMessage: ' + f.detail : ''),
    };
  }

  /** The update failed while something is on screen. */
  function staleNotice() {
    const f = data.stale;
    if (!f || ui.staleClosed) return null;
    const reason = f.kind === 'net' ? 'keine Verbindung zum Webserver' : f.kind === 'ordner' ? 'Projekte-Ordner nicht lesbar, Fehler ' + f.status : f.status && f.kind === 'http' ? 'Fehler ' + f.status : 'unlesbare Antwort';
    const head = 'Die Anzeige konnte nicht aktualisiert werden (' + reason + ')';
    const detail = 'Du siehst den Stand von ' + (data.since ? clock(data.since) : '?') + ' Uhr. Die Seite versucht es von selbst weiter.\n\nAnfrage: ' + f.url + (f.status ? '\nStatus: ' + f.status : '') + (f.detail ? '\nMeldung: ' + f.detail : '');
    return { id: 'stale', head, detail };
  }

  /** One notice laid over the page, so nothing moves: what the user just asked for goes first. */
  function paintNotice() {
    let box = doc.getElementById('stale');
    const at = route().view;
    const n = data.signOut || (PAGE !== 'shell' ? staleNotice() : at === 'settings' ? settings.notice() : sec.actionNotice() || staleNotice()
      // the security pages say it in their own place
      || (data.failure || data.stale || at === 'security' || at === 'allsec' || at === 'notfound' ? null : sec.loadNotice()));
    if (!n) { if (box) box.remove(); return; }
    const { id, head, detail } = n;
    const next = el('div', {}, [
      el('button', { c: 'corner', k: 'close', a: { type: 'button', 'data-act': 'dismiss', 'data-id': id, 'aria-label': 'Meldung schließen' } }, [icon('x')]),
      el('p', { c: 'head', k: 'head' }, [icon('warn'), el('span', { t: head })]),
      el('details', { k: 'details ' + id, a: { open: ui.open[id] ? '' : null, 'data-open': id } }, [el('summary', {}, [icon('chev'), 'Einzelheiten']), el('pre', { t: detail })]),
      el('button', { c: 'btn swap', k: 'copy', a: { type: 'button', 'data-act': 'copy', 'data-head': head } }, [el('span', { c: 'l1', t: 'Kopieren' }), el('span', { c: 'l2', t: 'Kopiert', a: { 'aria-hidden': 'true' } })]),
    ]);
    if (!box) { box = el('aside', { c: 'notice', a: { id: 'stale', role: 'alert' } }); body.append(box); }
    children(box, next);
  }

  // ---------- what waits for the user ----------
  /** What is urgent first, then open lists, open mockups and holes that can be closed, each in the order of the work. */
  function waiting(projects) {
    const lists = projects.filter((p) => p.liste).map((p) => ({ p, kind: 'changelog', s: 'offen', atPc: atPc(p), what: atPc(p) ? 'Liste am PC bestätigen' : 'Liste prüfen', label: 'Liste von ' + str(p.ordner) + ' prüfen' }));
    const mocks = projects.map((p) => [p, mockupNumbers(p)]).filter(([, z]) => z && z.open > 0)
      .map(([p, z]) => ({ p, kind: 'mockups', s: 'offen', what: z.open === 1 ? 'Mockup wählen' : z.open + ' Mockups wählen', label: (z.open === 1 ? 'Mockup' : z.open + ' Mockups') + ' von ' + str(p.ordner) + ' ansehen' }));
    return [...sec.urgent(everyProject()), ...lists, ...mocks, ...sec.holes(projects)];
  }

  // ---------- overview ----------
  const LABEL = { mockups: 'Mockups', changelog: 'Changelog', roadmap: 'Roadmap', sicherheit: 'Sicherheit' };
  const NONE = { mockups: 'Keine Mockups', changelog: 'Kein Changelog', roadmap: 'Keine Roadmap' };
  const exists = (kind, p) => (kind === 'changelog' ? !!(p.changelog || p.liste) : !!p[kind]);
  /** Number parts, the short note beside the label and whether something waits for the user. */
  function facts(kind, p) {
    if (kind === 'mockups') {
      const z = mockupNumbers(p);
      return { parts: z && mockupParts(z), note: z && z.building !== null ? z.all + ' gesamt' : '', waits: !!(z && z.open > 0) };
    }
    if (kind === 'changelog') {
      const newest = newestOf(p);
      return { parts: logParts(p), note: newest ? versionName(newest.v) : 'noch keine Version', waits: !!p.liste };
    }
    const z = p.roadmap.zahlen;
    // open roadmap items wait for nobody
    return { parts: z && roadParts(z), note: z ? (Number(z.alle) || 0) + ' gesamt' : '', waits: false };
  }
  /** The head of a tile. With pictures the folder name stays the accessible name and the tooltip. */
  function nameLink(p) {
    const parts = look(p), name = str(p.ordner), own = branded(parts) ? name : null;
    return el('a', { c: 'name' + (/[^\s-]{14}/.test(name) ? ' longword' : ''), a: { href: hrefOf(p), 'aria-label': own, title: own } }, [...emblem(p, parts, true), ...naming(parts, name)]);
  }
  /** One area of a project inside its row or tile. */
  function row(kind, p) {
    const cls = 'zl' + (kind === 'roadmap' ? ' road' : '');
    const label = () => el('span', { c: 'lbl', t: LABEL[kind] });
    if (!exists(kind, p)) {
      return el('span', { c: cls + ' leer', k: kind, a: { 'data-row': kind } }, [el('span', { c: 'zt' }, [el('b', {}, [label()])]),
        el('span', { c: 'viz' }, [el('span', { c: 'minus', t: '–', a: { role: 'img', 'aria-label': NONE[kind] } })])]);
    }
    const f = facts(kind, p), here = kind === 'changelog' && atPc(p);
    const note = f.waits ? (here ? AT_PC : 'wartet auf dich') : f.note;
    // a list without any version yet has no page to go to
    const link = !(here && !p.changelog);
    return el(link ? 'a' : 'span', { c: cls, k: kind, a: { href: link ? hrefOf(p) + kind + '/' : null, 'data-row': kind } }, [
      el('span', { c: 'zt' }, [el('b', {}, [label(), link ? icon('go') : null]), note ? el('small', { c: f.waits ? 'waits' : '', t: note }) : null]),
      el('span', { c: 'viz' }, [f.parts ? numbers(f.parts) : el('span', { c: 'nothing', t: 'keine Zahlen' })])]);
  }
  /** The step in progress or the next open one, named like in the lists: { title, brief, nummer, stand }. */
  function nextStep(p) {
    const n = p.naechstes;
    if (!n || !str(n.titel).trim()) return null;
    const json = got('road', p), all = json ? points(json) : [], x = all.find((y) => str(y.nummer) === str(n.nummer));
    return { nummer: str(n.nummer), stand: n.stand, title: x ? step_.title(x, step_.repeated(all)) : str(n.titel), brief: x ? step_.brief(x, firstSentence) : '' };
  }

  function overview() {
    const projects = [...data.projects].sort(byName);
    if (!projects.length) {
      return [el('section', { c: 'surface state', k: 'empty' }, [
        icon('folder', 'mood'),
        el('h2', { t: 'Noch kein Projekt' }),
        el('p', { t: 'Ein Projekt erscheint hier von selbst. Dafür reicht eine dieser beiden Sachen in seinem Ordner im Projekte-Ordner.' }),
        el('ul', {}, [el('li', {}, [el('b', { t: 'Mockups' }), el('code', { t: 'intern\\mockups\\index.html' })]), el('li', {}, [el('b', { t: 'Changelog' }), el('code', { t: 'CHANGELOG*.md' })])])])];
    }
    return ov.render(projects, waiting(stageOf.byWork(projects)));
  }

  /** Placeholders with the size of the real content. */
  const ph = (cls) => el('span', { c: 'ph ' + cls });
  function skeleton(view) {
    if (view === 'overview') return ov.skeleton();
    const block = () => el('div', { c: 'area ph-block' }, [ph('line w50'), ph('line w70'), ph('line w30')]);
    if (view === 'changelog') return [stageOf.bareStage('low'), pageBox([el('div', { c: 'rsplit skel', k: 'skel', a: { 'aria-hidden': 'true' } }, [block(), block()])])];
    if (view === 'roadmap') return [stageOf.bareStage('low'), pageBox([el('div', { c: 'skel', k: 'skel', a: { 'aria-hidden': 'true' } }, [block()])])];
    return [stageOf.bareStage('mid'), pageBox([el('div', { c: 'game skel', k: 'skel', a: { 'aria-hidden': 'true' } }, [el('div', { c: 'mainCol' }, [block(), block()]), el('div', { c: 'sideCol' }, [block(), block()])])])];
  }

  // ---------- one project: what is worked on in the wide column, the rest beside it ----------
  const enter = () => (ui.entered ? '' : ' enter');
  const lead = (big, small) => el('p', { c: 'lead', k: 'lead' }, [el('b', { t: big }), small ? el('small', { t: small }) : null]);
  const hint = (text) => el('p', { c: 'hint', k: 'hint', t: text });
  const tline = (text, cls, key) => el('p', { c: 'tline' + (cls ? ' ' + cls : ''), k: key || 'tline', t: text });
  /** The name of a tile. Its link covers the whole tile, only the fields, the lists and their entries lie above it. */
  const goLink = (kind, p, spoken, chosen) => el('a', { c: 'go', k: 'go', a: { href: hrefOf(p) + kind + '/' + (chosen || ''), 'aria-label': spoken || null } }, [LABEL[kind], icon('go')]);

  // ---------- the number fields, which narrow the list they stand above ----------
  /**
   * A number with its word. With a filter ({ name, chosen }) it is a button that shows only its kind; a second click
   * shows all again. A zero is not clickable. All fields of a row have the same size.
   */
  function field(filter, value, cls, n, word, drawing) {
    const none = !n || n === '–';
    return el(filter ? 'button' : 'span', { c: 'nc fld ' + cls + (none ? ' null' : ''), k: value, a: filter
      ? { type: 'button', 'data-act': 'pick', 'data-filter': filter.name, 'data-value': value, 'aria-pressed': String(filter.chosen === value), disabled: none ? '' : null } : null },
    [el('b', { t: String(n) }), el('span', { c: 'fw', a: { 'data-st': none || !drawing ? null : drawing.getAttribute('data-st') } }, [drawing || null, el('span', { c: 'wd' }, word)])]);
  }
  const fields = (row, cls) => el('span', { c: 'ncs nfields n' + row.length + (cls ? ' ' + cls : ''), k: 'ncs' }, [el('span', { c: 'ng', k: 'ng' }, row)]);
  /** The filter the address names, if it is one that has entries; anything else shows all. */
  function picked(name, counts) {
    const v = new URLSearchParams(location.search).get(name);
    return v && Object.prototype.hasOwnProperty.call(counts, v) && counts[v] > 0 ? v : '';
  }
  /** The choice stands in the address, so it survives reload and back. */
  function pick(button) {
    const { filter, value } = button.dataset;
    const q = new URLSearchParams(location.search);
    if (!value || button.getAttribute('aria-pressed') === 'true') q.delete(filter); else q.set(filter, value);
    // a chosen group of the roadmap shows unfolded
    if (route().view === 'roadmap') q.delete('auf');
    const s = q.toString();
    history.replaceState(Object.assign({}, history.state), '', location.pathname + (s ? '?' + s : '') + location.hash);
    render();
    // the new list starts at its top
    const tile = button.closest('.tile4'), list_ = tile && tile.querySelector('.tscroll');
    if (list_) list_.scrollTop = 0;
    fades();
  }
  const FIELD_STATE = { o: 'offen', b: 'arbeit', f: 'fertig' };
  const stateCounts = (parts) => Object.fromEntries(parts.map((x) => [FIELD_STATE[x.s], x.n]));
  /** One of the four areas. Without "go" there is no page to lead to. */
  function tile(kind, { go, note, noteClass, noteMore, act, cls, kids }) {
    return el('section', { c: 'area tile4 area-' + kind + (cls || '') + enter(), k: kind }, [
      el('div', { c: 'thead', k: 'thead' }, [el('h2', { k: 'h' }, [go || LABEL[kind]]), el('small', { c: noteClass || '', k: 'note' }, [note || '', noteMore || null]), act || null]),
      ...kids]);
  }
  const absent = (kind, text) => tile(kind, { cls: ' absent', kids: [lead('–', NONE[kind]), hint(text)] });
  const noChangelog = () => absent('changelog', 'Er erscheint von selbst, sobald eine Datei CHANGELOG.md im Projektordner liegt.');

  /** A list inside a tile. It scrolls there; on a narrow screen it grows instead, and a long one ends in a link. */
  function scrolling(label, content, more) {
    return el('div', { c: 'tbox', k: 'tbox' }, [
      el('div', { c: 'tscroll scroll', k: 'tscroll', a: { tabindex: '0', role: 'region', 'aria-label': label } }, [content]),
      more || null]);
  }
  function entries(label, items, limit, href) {
    items.forEach((li, i) => { if (i >= limit) li.classList.add('extra'); });
    return scrolling(label, el('ul', { c: 'tlist' }, items),
      items.length > limit ? el('a', { c: 'alle', k: 'alle', a: { href } }, [el('span', { t: 'Alle ' + items.length + ' anzeigen' }), icon('go')]) : null);
  }
  const stateWord = (state, word) => el('span', { c: 'is', a: { 'data-st': state } }, [stateSign(state), el('span', { t: word })]);

  /** The page of an area, at the entry a line of a tile stands for. */
  const entryHref = (p, area, hash) => hrefOf(p) + area + '/' + (hash ? '#' + hash : '');
  /** A line of a list in a tile: its state, then what it is called. */
  const line = (key, cls, href, chipNode, text) => el('li', { k: key, c: cls }, [el('a', { c: 'ti', a: { href } }, [chipNode, text])]);
  /** Says why a list is not there yet: still on its way, or the last look failed. */
  const pending = (what) => el('div', { c: 'tbox pend', k: 'tbox' }, [tline(data.stale ? what + ' konnten nicht geladen werden.' : what + ' werden gelesen.')]);
  /** How much room a list gets. It follows from the numbers, so nothing moves when the entries arrive. */
  const rows = (px) => ' rows-' + Math.min(6, Math.max(2, Math.ceil(px / 100)));
  /** Open entries stand large, finished ones in small lines below. */
  const roomFor = (z) => rows((z.open + z.busy) * 66 + (z.done ? 58 + 44 * z.done : 0) + (z.open + z.busy ? 0 : 88));

  // ---- security: the numbers, then every finding, the most urgent first
  function securityTile(p) {
    const chosen = picked('sicherheit', sec.counts(p.ordner));
    const s = sec.tile(p, chosen), query = chosen ? '?zeige=' + chosen : '';
    if (s.kind === 'none') {
      return tile('sicherheit', { cls: ' absent', kids: [lead('–', 'Nichts zu prüfen'), hint('In diesem Projekt gibt es keine Paketliste und kein Container-Image.')] });
    }
    const items = s.items.map((x) => line(x.key, '', entryHref(p, 'sicherheit', 'prog-' + encodeURIComponent(x.key)),
      stateWord(x.wait ? 'hersteller' : x.group, x.label),
      el('span', { c: 'tx stack' }, [el('b', { c: 'nam', t: x.name }), ...x.versions, x.text ? el('span', { c: 'say', t: x.text }) : null, x.todo ? el('span', { c: 'way', t: x.todo }) : null])));
    // the heading belongs to the first entry that waits, so that it is no entry of its own
    const first = s.items.findIndex((x) => x.wait);
    if (first >= 0) items[first].prepend(el('div', { c: 'vhead' }, [el('h3', { t: s.waits[0] }), el('p', { t: s.waits[1] })]));
    return tile('sicherheit', {
      // while it is being read its place is kept
      cls: s.kind === 'loading' ? ' awaits' : '', go: goLink('sicherheit', p, s.spoken, query), note: s.note.t, noteClass: s.note.warn ? 'warnt' : s.note.part ? 'part' : '',
      noteMore: s.vendor ? el('span', { c: 'vn', t: (s.note.t ? ' · ' : '') + s.vendor }) : null,
      kids: [num.plate('sicherheit', p, sec.row(p), { name: 'sicherheit', chosen }), s.line ? tline(s.line, s.doubt ? 'warnt' : '') : null,
        items.length ? entries('Sicherheit: was zu tun ist', items, 5, hrefOf(p) + 'sicherheit/' + query) : null,
        el('div', { c: 'secacts', k: 'secacts' }, [sec.copyRow(p), sec.head()])],
    });
  }

  // ---- mockups: the numbers, then every title: open, in progress, done
  const STATES = { offen: ['o', 'offen'], arbeit: ['b', 'in Arbeit'], fertig: ['f', 'fertig'] };
  const chipOf = (state) => stateWord(state, STATES[state][1]);
  /** Open before in progress before done; within a state the order of the server stays. */
  const inOrder = (items, stateOf) => Object.keys(STATES).flatMap((s) => items.filter((x) => stateOf(x) === s));
  /** A number column and the title, the same in both lists. */
  const titled = (num_, title, brief) => el('span', { c: 'tx num' }, [el('b', { t: num_ }), el('span', {}, named(title, brief))]);
  /** "Title: what is done there"; a title with a colon of its own gets a dash. */
  const named = (title, brief) => (brief ? [el('span', { c: 'hl', t: title + (title.includes(':') ? ' –' : ':') }), ' ', el('span', { c: 'bf', t: brief })] : [title]);
  /** "11.9" before "11.14": compared part by part. */
  function byNumber(a, b) {
    const x = str(a).split('.'), y = str(b).split('.');
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const d = (Number(x[i]) || 0) - (Number(y[i]) || 0);
      if (d) return d;
    }
    return 0;
  }
  const dated = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(str(d)) ? str(d) : '');
  /** Finished entries, newest first: by the date in the entry, then by number; what has no date comes last. */
  const newestFirst = (a, b) => dated(b.date).localeCompare(dated(a.date)) || byNumber(b.num, a.num);
  const shortDate = (d) => (dated(d) ? d.slice(8, 10) + '.' + d.slice(5, 7) + '.' : '');

  const allDone = (key) => el('div', { c: 'alldone', k: key }, [icon('done'), el('div', {}, [
    el('p', { c: 'agh', t: 'Alles fertig' }), el('p', { c: 'agt', t: 'Nichts ist offen oder in Arbeit.' })])]);

  /**
   * The list of a tile: what is open or in progress as large lines, then what is finished as small ones below.
   * items: { key, state, num, title, brief, date, href }. limit: how many lines of both lists together a narrow screen shows.
   * chosen: the one state the fields above narrow it to.
   */
  function staged(label, all, limit, href, waits, chosen) {
    const items = chosen ? all.filter((x) => x.state === chosen) : all;
    const big = items.filter((x) => x.state !== 'fertig');
    const done = items.filter((x) => x.state === 'fertig').sort(newestFirst);
    const top = big.length ? el('ul', { c: 'tlist big', k: 'big' }, big.map((x, i) => {
      const s = STATES[x.state][0];
      return line(x.key, 's-' + s + (waits && x.state === 'offen' ? ' waits' : '') + (i >= limit ? ' extra' : ''), x.href, chipOf(x.state), titled(x.num, x.title, x.brief));
    })) : chosen ? null : allDone('calm');
    if (!done.length) return big.length ? scrolling(label, el('div', { c: 'lists', k: 'lists' }, [top]), more(big.length > limit, items.length, href)) : top;
    // on a narrow screen the finished lines get what the large ones leave, four at most
    const room = chosen ? limit : Math.max(0, Math.min(4, limit - big.length));
    const small = el('ul', { c: 'tlist small' + (room ? '' : ' none'), k: 'small' }, done.map((x, i) => el('li', { k: x.key, c: 'done' + (i >= room ? ' extra' : '') }, [
      // the heading above says it to the eye, this word says it line by line to a screen reader
      el('a', { c: 'ti', a: { href: x.href } }, [el('span', { c: 'is sr', t: 'fertig' }), titled(x.num, x.title, x.brief), el('small', { t: shortDate(x.date) })])])));
    const head = el('p', { c: 'finh', k: 'finh' }, [stateSign('fertig'), el('span', { t: done.length + ' fertig' })]);
    return scrolling(label, el('div', { c: 'lists', k: 'lists' }, [top, head, small]), more(big.length > limit || done.length > room, items.length, href));
  }
  /** On a narrow screen a long list ends in this link. */
  const more = (long, total, href) => (long ? el('a', { c: 'alle', k: 'alle', a: { href } }, [el('span', { t: 'Alle ' + total + ' anzeigen' }), icon('go')]) : null);

  function mockupsTile(p) {
    if (!p.mockups) return absent('mockups', 'Sie erscheinen von selbst, sobald es intern\\mockups\\index.html gibt.');
    const z = mockupNumbers(p), waits = !!(z && z.open > 0);
    const parts = z ? partsOf('mockups', p) : [], chosen = picked('mockups', stateCounts(parts));
    // the Zentrale opens with the same filter; older ones, which do not tell the states apart, know none
    const query = chosen && !parts.some((x) => x.s === 'r') ? '#/stand&s=' + (chosen === 'arbeit' ? 'bau' : chosen) : '';
    const head = { cls: z ? roomFor({ open: z.building === null ? z.all : z.open, busy: z.building || 0, done: z.done || 0 }) : '', go: goLink('mockups', p, null, query), noteClass: waits ? 'waits' : '',
      note: z ? (waits ? count(z.open, 'wartet', 'warten') + ' auf dich · ' : '') + z.all + ' gesamt' : '' };
    if (!z) return tile('mockups', Object.assign(head, { kids: [lead('Keine Zahlen', 'Diese Mockup-Seite nennt keine.')] }));
    const json = got('mock', p);
    let body = pending('Die Mockups');
    if (json) {
      const known = list(json.punkte).filter((x) => x && typeof x === 'object');
      const stateOf = (x) => (x.stand === 'bau' ? 'arbeit' : x.stand);
      const items = inOrder(known, stateOf).map((x, i) => {
        const topic = str(x.thema);
        return { key: i + ' ' + topic, state: stateOf(x), num: Number(x.nr) ? String(Number(x.nr)) : '', title: str(x.name) || topic,
          date: x.datum, href: entryHref(p, 'mockups', topic ? encodeURIComponent(topic) : '') };
      });
      body = items.length || z.all ? staged('Alle Mockups', items, 5, hrefOf(p) + 'mockups/' + query, waits, chosen) : tline('Noch kein Mockup.');
    }
    return tile('mockups', Object.assign(head, { kids: [num.plate('mockups', p, null, { name: 'mockups', chosen }), body] }));
  }

  // ---- changelog: the numbers, then every version with what it brought, in short
  const KINDS = [['neu', 'neu'], ['geaendert', 'geändert'], ['behoben', 'behoben'], ['entfernt', 'entfernt']];
  const KIND_WORDS = { neu: 'neu', new: 'neu', added: 'neu', geändert: 'geaendert', verbessert: 'geaendert', changed: 'geaendert', improved: 'geaendert',
    behoben: 'behoben', korrigiert: 'behoben', fixed: 'behoben', entfernt: 'entfernt', removed: 'entfernt' };
  const LEAD_WORD = /^\P{L}{0,40}\*\*([^*:]{1,24})(?::\*\*|\*\*:)\s{0,20}(.*)$/u;
  /** The first sentence; abbreviations like "z. B." and numbers do not end it. */
  function firstSentence(text) {
    const s = str(text).trim();
    const end = /[.!?]["“”)]*(?=\s+[A-ZÄÖÜ„(]|$)/g;
    let m;
    while ((m = end.exec(s))) {
      // an abbreviation, or an ordinal number as in "am 3. Mai"
      if (/(?:(?:^|[\s(])\p{L}|\bca|\bvs|\bNr|\busw|\bbzw|\bvgl|\bevtl|\bggf|\binkl|\b(?:am|ab|bis|seit|vom|zum|zur|im|der|die|das|den|dem) \d{1,2})$/iu.test(s.slice(Math.max(0, m.index - 16), m.index))) continue;
      return s.slice(0, m.index + m[0].length);
    }
    return s;
  }
  /** A summary needs the start of an entry only; what is longer than this is no sentence to quote. */
  const QUOTED_MAX = 2000;
  const quoted = (text) => {
    const t = str(text);
    return plain(calm(t.length > QUOTED_MAX ? t.slice(0, QUOTED_MAX) + '…' : t));
  };
  /** The short text of a version: the one written for this page, else counted and quoted from its entries. */
  function summaryOf(v) {
    if (str(v.kurz).trim()) return str(v.kurz).trim();
    const blocks = list(v.blocks).filter(Boolean);
    const all = blocks.filter((b) => b.t === 'li' && !b.tief);
    if (!all.length) {
      const text = blocks.find((b) => b.t === 'p');
      return text ? firstSentence(quoted(text.s)) : 'Zu dieser Version steht noch nichts da.';
    }
    const seen = {};
    for (const b of all) {
      const m = LEAD_WORD.exec(str(b.s)), kind = m && KIND_WORDS[m[1].trim().toLowerCase()];
      if (kind) seen[kind] = (seen[kind] || 0) + 1;
    }
    const counts = KINDS.filter(([key]) => seen[key]).map(([key, word]) => seen[key] + ' ' + word).join(', ');
    const lead_ = LEAD_WORD.exec(str(all[0].s));
    let first = firstSentence(quoted(lead_ ? lead_[2] : all[0].s));
    if (first && !/[.!?…]["“”)]*$/.test(first)) first += '.';
    const rest = all.length - 1;
    return [counts ? counts + '.' : '', first, rest ? 'Und ' + count(rest, 'weitere Änderung', 'weitere Änderungen') + '.' : ''].filter(Boolean).join(' ');
  }
  function versionLine(p, v) {
    const next = /^vNEXT/i.test(str(v.v));
    const meta = [channelShort(v.kanal), next ? 'noch nicht veröffentlicht' : v.datum ? niceDate(v.datum) : ''].filter(Boolean).join(' · ');
    // with an open list the plain address leads to that list, so the version is shown without loading the page again
    const push_ = p.liste && !atPc(p) ? 'version' : null;
    return el('li', { k: idOf(v) }, [el('a', { c: 've', a: { href: logAddress(p, 'alle', idOf(v)), 'data-push': push_ } }, [
      el('span', { c: 'veh' }, [el('b', { t: versionName(v.v) }), el('span', { t: meta })]), el('span', { c: 'vek', t: summaryOf(v) })])]);
  }

  function changelogTile(p) {
    const open = !!p.liste && !atPc(p);
    if (atPc(p) && !p.changelog) return tile('changelog', { cls: ' absent', kids: [num.plate('changelog', p), lead('Noch keine Version', AT_PC)] });
    if (!p.changelog && !p.liste) return noChangelog();
    const json = got('log', p);
    let body = null;
    if (p.changelog) {
      if (!json) body = pending('Die Versionen');
      else {
        const items = list(json.versionen).filter(Boolean).map((v) => versionLine(p, v));
        body = items.length ? entries('Alle Versionen mit kurzer Zusammenfassung', items, 3, hrefOf(p) + 'changelog/') : null;
      }
    }
    const none = !newestOf(p) && !(json && list(json.versionen).length);
    return tile('changelog', {
      cls: rows((p.changelog ? Number(p.changelog.versionen) || 0 : 0) * 130), go: goLink('changelog', p),
      // the whole head leads there, this only says so; its room is kept, so that a new list moves nothing
      act: p.liste || p.changelog ? el('span', { c: 'act pri' + (open ? '' : ' unset'), k: 'act', t: 'Liste prüfen', a: { 'aria-hidden': 'true' } }) : null,
      note: open ? 'wartet auf dich' : '', noteClass: 'waits',
      kids: [num.plate('changelog', p),
        atPc(p) ? el('p', { c: 'atpc', k: 'atpc', t: 'Eine Liste ' + AT_PC + '.' }) : null,
        none ? lead('Noch keine Version', 'Die erste steht hier, sobald es sie gibt.') : body],
    });
  }

  // ---- roadmap: the numbers, then every step: open, in progress, done; each with a few words on what is done in it
  const step_ = window.projuvoPunkt;
  function roadmapTile(p) {
    if (!p.roadmap) return absent('roadmap', 'Sie erscheint von selbst, sobald es intern\\ROADMAP.md gibt.');
    const z = p.roadmap.zahlen, chosen = z ? picked('roadmap', stateCounts(partsOf('roadmap', p))) : '', query = chosen ? '?zeige=' + chosen : '';
    const head = { cls: z ? roomFor({ open: Number(z.offen) || 0, busy: Number(z.arbeit) || 0, done: Number(z.fertig) || 0 }) : '', go: goLink('roadmap', p, null, query), note: z ? (Number(z.alle) || 0) + ' gesamt' : '' };
    if (!z) return tile('roadmap', Object.assign(head, { kids: [lead('Keine Zahlen', 'Diese Roadmap lässt sich noch nicht zählen.')] }));
    const json = got('road', p);
    let body = pending('Die Punkte');
    if (json) {
      const twice = step_.repeated(points(json));
      const items = inOrder(points(json), (x) => x.stand).map((x, i) => ({ key: i + ' ' + str(x.nummer), state: x.stand, num: str(x.nummer),
        title: step_.title(x, twice), brief: step_.brief(x, firstSentence),
        date: x.datum, href: entryHref(p, 'roadmap', 'punkt-' + encodeURIComponent(str(x.nummer))) }));
      body = items.length || Number(z.alle) ? staged('Alle Punkte der Roadmap', items, 6, hrefOf(p) + 'roadmap/' + query, false, chosen) : tline('Noch kein Punkt.');
    }
    return tile('roadmap', Object.assign(head, { kids: [num.plate('roadmap', p, null, { name: 'roadmap', chosen }), body] }));
  }

  function project(p) {
    return [stageOf.midStage(p), pageBox([originLine(p), el('div', { c: 'game', k: 'game' }, [
      el('div', { c: 'mainCol', k: 'mainCol' }, [roadmapTile(p), mockupsTile(p)]),
      el('div', { c: 'sideCol', k: 'sideCol' }, [securityTile(p), changelogTile(p), stageOf.workCard(p)])])])];
  }

  /** The soft edge of a list in a tile shows that there is more above or below. */
  function fades() {
    for (const sc of main.querySelectorAll('.tscroll')) {
      const box = sc.parentElement, scrolls = getComputedStyle(sc).overflowY !== 'visible';
      sc.setAttribute('tabindex', scrolls && sc.scrollHeight > sc.clientHeight + 1 ? '0' : '-1');
      box.classList.toggle('more-up', scrolls && sc.scrollTop > 1);
      box.classList.toggle('more-down', scrolls && sc.scrollHeight - sc.clientHeight - sc.scrollTop > 1);
    }
  }
  main.addEventListener('scroll', fades, true);

  // ---------- the roadmap of a project: open first, then in progress, then done ----------
  const ROAD = [['offen', 'offen'], ['arbeit', 'in Arbeit'], ['fertig', 'fertig']];
  const points = (json) => list(json && json.punkte).filter((x) => x && typeof x === 'object' && STATES[x.stand]);
  const roadJson = () => (data.extra.road ? data.extra.road.json : null);
  /** The step the address points at, from a line in the tile. */
  const aimed = () => (location.hash.startsWith('#punkt-') ? safeDecode(location.hash.slice(7)) : '');
  const asked = (name) => new URLSearchParams(location.search).get(name);
  /** The unfolded groups of what is open and in progress: what the address says, else both. */
  function openGroups() {
    const set = asked('auf');
    return new Set(set !== null ? set.split(',') : ['offen', 'arbeit']);
  }
  /** The finished steps whose text is shown: what the address says, else the one a line of a tile pointed at. */
  function openLines() {
    const set = asked('zeile');
    return new Set(set !== null ? set.split(',').filter(Boolean) : aimed() ? [aimed()] : []);
  }
  /** What is unfolded stands in the address, so it survives reload and back. */
  function keepView(groups, lines) {
    const q = [];
    if (groups !== null) q.push('auf=' + ['offen', 'arbeit'].filter((k) => groups.has(k)).join(','));
    if (lines !== null) q.push('zeile=' + [...lines].map(encodeURIComponent).join(','));
    if (asked('zeige') !== null) q.push('zeige=' + encodeURIComponent(asked('zeige')));
    history.replaceState(Object.assign({}, history.state), '', location.pathname + (q.length ? '?' + q.join('&') : ''));
    render();
  }
  function showGroup(key, open) {
    const groups = openGroups();
    if (open) groups.add(key); else groups.delete(key);
    keepView(groups, asked('zeile') !== null || aimed() ? openLines() : null);
  }
  function showLine(num, open) {
    const lines = openLines();
    if (open) lines.add(num); else lines.delete(num);
    keepView(asked('auf') !== null ? openGroups() : null, lines);
  }

  /** Without "Phase 8:", numbers and marks: what a heading says. */
  const gist = (text) => str(text).toLowerCase().replace(/^\s*(?:phase\s+)?\d+(?:\.\d+)*\s*[:.)–-]?\s*/, '').replace(/[^\p{L}\p{N}]+/gu, '');
  const MARKS = { '✓': ['m-done', 'erledigt'], '○': ['m-open', 'offen'], '•': ['m-dot', ''], '-': ['m-dot', ''], '*': ['m-dot', ''] };
  /** The whole text of a step: paragraphs and bullet lines, as plain text. A first line that only repeats the title is left out. */
  function richStep(text, title) {
    const lines = str(text).split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length && gist(lines[0]) === gist(title)) lines.shift();
    const out = [];
    let items = null;
    for (const l of lines) {
      const m = /^([✓○•*-])\s+(.*)$/.exec(l);
      if (!m) { items = null; out.push(el('p', { t: l })); continue; }
      if (!items) out.push(items = el('ul'));
      const [cls, word] = MARKS[m[1]];
      items.append(el('li', { c: cls }, [word ? el('span', { c: 'mk', t: m[1], a: { role: 'img', 'aria-label': word } }) : null, el('span', { t: m[2] })]));
    }
    return out;
  }

  /** The phase a step belongs to, unless it says what the title says. */
  const phaseOf = (x) => (x.phase && gist(x.phase) !== gist(x.titel) ? str(x.phase) : '');
  /** An open step: its number, what it is called and what is done in it, and its whole text beside it. */
  function step(x, twice) {
    const num = str(x.nummer), brief = step_.brief(x, firstSentence), body = x.mehr ? richStep(x.mehr, x.titel) : [], phase = phaseOf(x);
    return el('li', { k: 'p' + num, c: 'rstep' + (aimed() === num ? ' aimed' : ''), a: { id: 'punkt-' + num, tabindex: '-1' } }, [
      el('span', { c: 'rnum', k: 'n', t: num }),
      el('div', { c: 'rhead', k: 'h' }, [el('h3', { c: 'rtt', t: step_.title(x, twice) }), brief ? el('p', { c: 'rbrief', t: brief }) : null,
        phase || x.datum ? el('p', { c: 'rsub' }, [phase ? el('span', { c: 'rph', t: phase }) : null, x.datum ? el('span', { c: 'rda', t: niceDate(str(x.datum)) }) : null]) : null]),
      body.length ? el('div', { c: 'rmore', k: 'm' }, body) : null]);
  }

  /** Small columns for the finished steps: as many as fit, none narrower than this. */
  const FIN_WIDTH = 424;
  function columnsFor(n) {
    const s = getComputedStyle(root), pad = parseFloat(s.getPropertyValue('--pad')) || 0;
    const room = Math.min(main.clientWidth - 2 * pad, 2640) - (matchMedia('(min-width: 1241px)').matches ? 192 : 0);
    return Math.max(1, Math.min(n || 1, Math.floor((room + 12) / (FIN_WIDTH + 12))));
  }
  /** A finished step: one small line; a click shows its whole text below. */
  function foldLine(x, open, twice) {
    const num = str(x.nummer), shown = open.has(num), phase = phaseOf(x);
    return el('li', { k: 'p' + num, c: 'fli' + (aimed() === num ? ' aimed' : ''), a: { id: 'punkt-' + num, tabindex: '-1' } }, [
      el('h3', { c: 'flh', k: 'h' }, [el('button', { c: 'fl', a: { type: 'button', 'data-act': 'line', 'data-line': num, 'aria-expanded': String(shown) } },
        [el('b', { c: 'rnum', t: num }), el('span', { c: 'ft' }, named(step_.title(x, twice), shown ? '' : step_.brief(x, firstSentence))), el('span', { c: 'rda', t: x.datum ? niceDate(str(x.datum)) : '' }), icon('chev')])]),
      shown ? el('div', { c: 'fm', k: 'm' }, [phase ? el('p', { c: 'fphase', t: phase }) : null, ...richStep(x.mehr, x.titel)]) : null]);
  }
  /** Columns of their own: an unfolded text only pushes down its own column. */
  function finished(items, twice) {
    const sorted_ = [...items].sort((a, b) => newestFirst({ date: a.datum, num: a.nummer }, { date: b.datum, num: b.nummer }));
    const open = openLines(), n = columnsFor(sorted_.length), per = Math.ceil(sorted_.length / n);
    return el('section', { c: 'bunch fin', k: 'rg-fertig', a: { id: 'rg-fertig', tabindex: '-1' } }, [
      el('h2', { c: 'sec', k: 'h', a: { 'data-st': 'fertig' } }, [stateSign('fertig'), el('span', { t: 'fertig' }), el('b', { t: String(items.length) })]),
      items.length ? el('div', { c: 'cols', k: 'cols' }, Array.from({ length: n }, (_, i) =>
        el('ul', { c: 'fcol', k: 'c' + i }, sorted_.slice(i * per, (i + 1) * per).map((x) => foldLine(x, open, twice)))))
        : el('p', { c: 'calm', k: 'calm', t: 'Noch ist nichts fertig.' })]);
  }

  function roadmap(p) {
    const card = (title, text) => [el('section', { c: 'surface state', k: 'noroad' }, [icon('folder', 'mood'), el('h2', { t: title }), el('p', { t: text })])];
    if (!p.roadmap) return card('Keine Roadmap', 'Sie erscheint von selbst, sobald es intern\\ROADMAP.md gibt.');
    const json = roadJson(), z = json.zahlen;
    if (!z) return card('Die Roadmap lässt sich noch nicht zählen', 'Deshalb gibt es hier keine Liste. Alles steht in intern\\ROADMAP.md.');
    const all = points(json), open = openGroups();
    const groups = ROAD.map(([key, word]) => ({ key, word, items: all.filter((x) => x.stand === key) })), twice = step_.repeated(all);
    const chosen = picked('zeige', Object.fromEntries(groups.map((g) => [g.key, g.items.length])));
    const large = groups.filter((g) => g.key !== 'fertig' && g.items.length && (!chosen || g.key === chosen));
    return [
      el('section', { c: 'rsum', k: 'rsum', a: { 'aria-label': 'Zahlen' } }, [
        el('div', { c: 'rfields', k: 'fields', a: { role: 'group', 'aria-label': 'Liste filtern' } },
          [fields([field({ name: 'zeige', chosen }, '', 'all', Number(z.alle) || 0, ['alle']), ...groups.map((g) => field({ name: 'zeige', chosen }, g.key, '', g.items.length, [g.word], stateSign(g.key)))])]),
        json.gekuerzt ? el('p', { c: 'rcut', k: 'cut', t: 'Gekürzt: Die Roadmap ist länger, als hier gezeigt wird. Alles steht in intern\\ROADMAP.md.' }) : null]),
      // only the states that have entries; with neither open nor in progress one calm card stands for both
      ...large.map((g) => el('section', { c: 'bunch rg', k: 'rg-' + g.key, a: { id: 'rg-' + g.key } }, [
        el('h2', { k: 'h' }, [el('button', { c: 'rgh', a: { type: 'button', 'data-act': 'group', 'data-group': g.key, 'aria-expanded': String(open.has(g.key)), 'data-st': g.key } },
          [stateSign(g.key), el('span', { t: g.word }), el('b', { t: String(g.items.length) }), icon('chev')])]),
        open.has(g.key) ? el('ul', { c: 'rl', k: 'rl' }, g.items.map((x) => step(x, twice))) : null])),
      large.length || chosen ? null : el('section', { c: 'allcalm', k: 'calm' }, [allDone('done')]),
      !chosen || chosen === 'fertig' ? finished(groups[2].items, twice) : null].filter(Boolean);
  }

  // ---------- changelogs: versions left, text right ----------
  /** The changes of a version, always below each other. "**Neu:** text" becomes a small heading with the text under it. */
  function notes(v) {
    const out = [];
    let items = null;
    for (const b of list(v.blocks)) {
      if (!b) continue;
      if (b.t === 'li') {
        if (!items) out.push(items = el('ul'));
        const m = LEAD_WORD.exec(str(b.s));
        items.append(el('li', { c: b.tief ? 'deep' : '' }, m
          ? [el('b', { c: 'cat', t: m[1].trim() }), el('p', {}, rich(m[2]))]
          : [el('p', {}, rich(calm(b.s)))]));
        continue;
      }
      items = null;
      const head = b.t === 'h' ? 'h3' : b.t === 'sub' ? 'h4' : null;
      out.push(el(head || 'p', {}, rich(head ? calm(b.s) : b.s)));
    }
    return out.length ? out : [el('p', { t: 'Zu dieser Version steht noch nichts da.' })];
  }
  const entryCount = (v) => list(v.blocks).filter((b) => b && b.t === 'li').length;
  const metaOf = (v) => [channelShort(v.kanal), v.datum ? niceDate(v.datum) : '', str(v.ziel)].filter(Boolean).join(' · ');
  const idOf = (v) => str(v.kanal) + ':' + str(v.v);

  function logAddress(p, channel, id) {
    const q = new URLSearchParams();
    if (channel !== 'alle') q.set('kanal', channel);
    if (id) q.set('v', id);
    const s = q.toString();
    return hrefOf(p) + 'changelog/' + (s ? '?' + s : '');
  }

  /** Content of the reading page. */
  function changelog(p) {
    // a list opened while reading: laid over the page, so nothing moves. A real page load, the address then is the list's.
    const due = p.liste ? el('div', { c: 'due', k: 'due', a: { role: 'status' } }, [
      el('p', { t: atPc(p) ? 'Für dieses Projekt wartet eine Liste auf dich, am PC bestätigen.' : 'Für dieses Projekt wartet eine Liste auf deine Bestätigung.' }),
      atPc(p) ? null : el('a', { c: 'btn pri', t: 'Liste prüfen', a: { href: hrefOf(p) + 'changelog/' } })]) : null;
    if (!p.changelog) return [noChangelog(), due].filter(Boolean);
    const all = list(data.extra.log && data.extra.log.json.versionen).filter(Boolean);
    if (!all.length) {
      return [el('section', { c: 'area absent', k: 'absent-version' }, [el('h2', { t: 'Noch keine Version' }), hint('Sobald im Changelog die erste Version steht, erscheint sie hier.')]), due].filter(Boolean);
    }

    const q = new URLSearchParams(location.search);
    const channels = ORDER.filter((c) => list(p.changelog.kanaele).includes(c) || all.some((v) => v.kanal === c));
    const channel = channels.includes(q.get('kanal')) ? q.get('kanal') : 'alle';
    const shown = all.filter((v) => channel === 'alle' || v.kanal === channel);
    // without a choice in the address the newest is shown and stays, also when a newer one arrives
    const wanted = q.get('v') || (ui.shown && ui.shown.channel === channel ? ui.shown.id : null);
    const chosen = shown.find((v) => idOf(v) === wanted) || shown[0] || null;
    ui.shown = chosen ? { channel, id: idOf(chosen) } : null;
    // on a phone the list and the text take turns
    const reading = q.has('v') && shown.length > 0;

    const filter = el('nav', { c: 'seg', k: 'filter', a: { 'aria-label': 'Kanal' } },
      [['alle', 'Alle'], ...channels.map((c) => [c, channelShort(c)])].map(([key, name]) =>
        el('a', { c: 'sg', k: key, t: name, a: { href: logAddress(p, key), 'data-push': 'filter', 'aria-current': key === channel ? 'true' : null } })));
    const versions = el('ul', { c: 'vlist', k: 'vlist', a: { 'aria-label': 'Versionen' } }, shown.map((v) =>
      el('li', { k: idOf(v) }, [el('a', { a: { href: logAddress(p, channel, idOf(v)), 'data-push': 'version', 'aria-current': v === chosen ? 'true' : null } }, [
        el('b', { t: versionName(v.v) }), el('small', { t: channelShort(v.kanal) + ' · ' + (v.datum ? niceDate(v.datum) : count(entryCount(v), 'Änderung', 'Änderungen')) })])])));
    const back = el('a', { c: 'back', k: 'back', a: { href: logAddress(p, channel), 'data-push': 'back' } }, [icon('left'), 'Alle Versionen']);
    const text = chosen
      ? el('article', { c: 'rtext', k: 'read ' + idOf(chosen) }, [back,
        el('header', { c: 'vh' }, [el('h2', { t: versionName(chosen.v), a: { tabindex: '-1' } }), el('p', { t: metaOf(chosen) })]),
        el('div', { c: 'body' }, notes(chosen))])
      : el('article', { c: 'rtext', k: 'read none' }, [el('p', { c: 'empty', t: 'Im Kanal ' + channelName(channel) + ' steht noch nichts.' })]);
    return [el('div', { c: 'rsplit' + (reading ? ' reading' : ''), k: 'split' }, [el('div', { c: 'side', k: 'side' }, [filter, versions]), text]), due].filter(Boolean);
  }

  // ---------- full page status screens (English) ----------
  function notFound() {
    return [el('section', { c: 'status', k: 'status', a: { lang: 'en' } }, [
      el('p', { c: 'code', t: '404' }),
      el('h1', { t: 'Page not found' }),
      el('p', { t: 'There is no project at this address. It appears by itself once it has mockups or a changelog.' }),
      el('p', { c: 'addr', t: safeDecode(location.pathname) }),
      el('a', { c: 'btn pri', t: 'Back to all projects', a: { href: '/' } })])];
  }

  function crashed(error) {
    const head = 'Something went wrong while showing this page';
    main.replaceChildren(pageBox([problem({ id: 'crash', en: true, head, detail: str(error && error.stack ? error.stack : error) }), el('p', { c: 'acts', k: 'home', a: { lang: 'en' } }, [el('a', { c: 'btn', t: 'Back to all projects', a: { href: '/' } })])]));
  }

  // ---------- painting ----------
  let lastSignature = null;
  function render() {
    try { draw(); } catch (e) { console.error(e); crashed(e); }
  }

  /** The library beside every page; only its content changes, never its place. */
  const paintFrame = (at, p) => frame.paint({ view: at.view, slug: at.slug, p, projects: data.projects, failed: data.unread || !!data.failure, account: account.on ? accountGroup() : null });

  function draw() {
    const at = route();
    // these pages keep their own content up to date; only the frame is painted here
    if (at.view === 'settings' || PAGE !== 'shell') {
      if (data.failure || data.stale) needVersion();
      paintNotice();
      paintTitle(at.view === 'settings' ? ['Einstellungen'] : ['Konto']);
      paintFrame(at, null);
      if (settings) settings.mount(main);
      bars.place();
      return;
    }
    // the choice of the overview completes the address before it is read
    if (at.view === 'overview') ov.state();
    const signature = [location.pathname, location.search, at.view === 'roadmap' && main.clientWidth, data.projectsText, ...Object.values(data.extra).map((x) => x.for + x.text), data.stale && 1, T.pictures(),
      data.failure && data.failure.kind + data.failure.status + data.failure.detail, data.unread, sec.signature(), account.on,
      // "vor 2 Minuten" grows older by itself
      list(data.projects).some((x) => x.herkunft) && Math.floor(Date.now() / 60000)].join('\u0001');
    if (data.failure || data.stale || sec.actionNotice() || sec.loadNotice()) needVersion();
    paintNotice();
    if (signature === lastSignature) return;
    lastSignature = signature;

    let nodes, ready = false;
    let p = at.slug !== undefined && data.projects ? findProject(at.slug) : null;
    // the security page also knows projects that have no tile, so it waits for the check before it says 404
    const secView = at.view === 'security', roadView = at.view === 'roadmap', logView = at.view === 'changelog';
    if (!p && secView && data.projects) p = sec.names().map(bare).find((x) => norm(x.pfad) === at.slug) || null;
    const missing = at.view === 'notfound' || (at.slug !== undefined && data.projects && !p && (!secView || sec.settled()));
    const area = secView ? 'Sicherheit' : roadView ? 'Roadmap' : logView ? 'Changelog' : '';

    // logos and wordmarks are there when a page is painted for the first time
    const pictured = !data.projects || ui.entered || T.picturesSettled(at.view === 'overview' || at.view === 'allsec' ? data.projects : p ? [p] : []);
    const low = (kids, cls) => [stageOf.lowStage(p, at.view), pageBox([pageHead(area, { of: 'von ' + str(p.ordner), kids: secView ? [sec.head()] : null }), ...kids], cls)];
    const allHead = () => pageHead('Sicherheit', { note: 'in allen Projekten', kids: [sec.head()] });

    if (missing) {
      nodes = notFound();
    } else if (data.failure) {
      nodes = [pageBox([problem(describe(data.failure))])];
    } else if (!data.projects || waitsFor(at, p) || !pictured
      // a moment for the check, so that the page is painted once; if it takes longer it is filled in later
      || (!logView && !roadView && !sec.settled())) {
      nodes = at.view === 'allsec' ? [pageBox([allHead(), ...sec.skeleton()])]
        : secView ? [stageOf.bareStage('low'), pageBox(sec.skeleton())] : skeleton(at.view);
    } else {
      ready = true;
      if (at.view === 'overview') nodes = overview();
      else if (at.view === 'project') nodes = project(p);
      else if (secView) nodes = low(sec.page(p));
      else if (at.view === 'allsec') nodes = [pageBox([allHead(), ...sec.all(everyProject())])];
      else if (roadView) nodes = low(roadmap(p));
      else nodes = low(changelog(p), 'log');
    }

    paintTitle(missing ? [] : at.view === 'allsec' ? ['Sicherheit aller Projekte'] : at.slug !== undefined ? [p ? str(p.ordner) : at.slug, area].filter(Boolean) : []);
    if (missing) doc.title = '404 Page not found';
    paintFrame(at, p);
    main.setAttribute('aria-busy', String(!ready && !missing && !data.failure));

    const focused = doc.activeElement;
    const focusKey = focused && focused !== body && focused !== main ? focusId(focused) : null;
    children(main, el('div', {}, nodes));
    num.sync();
    if (focusKey && (!doc.activeElement || doc.activeElement === body)) {
      const again = [...doc.querySelectorAll('a[href],button,summary')].find((n) => focusId(n) === focusKey);
      if (again) again.focus({ preventScroll: true });
    }
    fit();
    if (ready && !ui.entered) { ui.entered = true; showTab(); restoreScroll(); showCurrent(); jumpToTarget(); }
  }
  /** On a phone the tabs of a project scroll sideways: the one of this page is in sight from the start. */
  function showTab() {
    const tab = main.querySelector('.tab[aria-current]');
    if (tab) tab.parentElement.scrollLeft = tab.offsetLeft - (tab.parentElement.clientWidth - tab.offsetWidth) / 2;
  }
  const focusId = (n) => [n.tagName, n.getAttribute('href'), n.getAttribute('data-act'), n.getAttribute('data-line'), n.tagName === 'SUMMARY' ? n.parentElement.getAttribute('data-open') + n.textContent : ''].join(' ');

  // ---------- room that is fixed once ----------
  const narrow = () => matchMedia('(max-width: 759px)').matches;
  const linesOf = (nodes) => new Set([...nodes].filter((n) => !n.hidden).map((n) => n.offsetTop)).size;

  /** Words of a row that need two lines in one tile get that room in all of them, and keep it. */
  function fitTiles() {
    const grid = main.querySelector('.v-kacheln:not(.skel)');
    if (!grid) return;
    ui.twoMockups = ui.twoMockups || [...grid.querySelectorAll('[data-row="mockups"] .words')].some((w) => linesOf(w.children) > 1);
    ui.twoSecurity = ui.twoSecurity || [...grid.querySelectorAll('[data-row="sicherheit"] .words')].some((w) => linesOf(w.children) > 1);
    grid.classList.toggle('two-mockups', ui.twoMockups);
    grid.classList.toggle('two-security', ui.twoSecurity);
  }

  function fit() {
    frame.fit();
    fitTiles();
    sec.fit(main, narrow());
    fades();
    bars.place();
  }
  /** Another width, or the font has arrived for the first time: measure anew. */
  let width = innerWidth;
  function refit() {
    ui.twoMockups = false;
    ui.twoSecurity = false;
    ui.missRows = 0;
    fit();
  }

  /** A link from a tile names one entry of the page: after the first painting it is brought into view and marked. */
  function jumpToTarget() {
    const node = location.hash && doc.getElementById(safeDecode(location.hash.slice(1)));
    // coming back keeps the place where the page was left
    if (!node || typeof (history.state && history.state.y) === 'number') return;
    // it may be folded away with others of the same file
    for (let d = node.parentElement.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
    node.scrollIntoView({ block: 'start' });
    node.focus({ preventScroll: true });
  }

  function showCurrent() {
    const box = main.querySelector('.vlist');
    const cur = box && box.querySelector('[aria-current]');
    if (cur && box.scrollHeight > box.clientHeight) box.scrollTop += cur.getBoundingClientRect().top - box.getBoundingClientRect().top - 60;
  }

  // ---------- scroll position survives reload and back ----------
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  const keepScroll = () => { try { history.replaceState(Object.assign({}, history.state, { y: scrollY }), ''); } catch (e) { /* too many calls */ } };
  function restoreScroll() {
    const y = history.state && history.state.y;
    if (typeof y === 'number') scrollTo(0, y);
  }
  // also while scrolling: what is written during unload does not always reach the history entry
  let scrollTimer = 0;
  addEventListener('scroll', () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => { if (ui.entered) keepScroll(); }, 200);
  }, { passive: true });

  // the list of versions and every unfolded list of reports; a folded one has no thumb
  const bars = T.scrollbars(body, () => [...doc.querySelectorAll('#main .vlist, #main .scroll, #lib .scroll')].filter((box) => !box.closest('details:not([open])')));

  // ---------- actions ----------
  function setTheme(mode) {
    root.dataset.m = mode;
    frame.again();
  }

  /** http://projekte/ is not a secure context, there navigator.clipboard does not exist. */
  function legacyCopy(text) {
    const area = el('textarea', { c: 'off-screen', a: { 'aria-hidden': 'true', tabindex: '-1', readonly: '' } });
    area.value = text;
    body.append(area);
    area.select();
    let ok = false;
    try { ok = doc.execCommand('copy'); } catch (e) { ok = false; }
    area.remove();
    return ok;
  }
  async function writeClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* the old way below */ }
    }
    return legacyCopy(text);
  }

  async function copyProblem(button) {
    const holder = button.closest('.problem, .notice, .report');
    const pre = holder.querySelector('pre');
    const extra = holder.querySelector('.state > p');
    const text = [button.dataset.head, extra ? extra.textContent : '', pre.textContent,
      'Version: ' + (version || 'unbekannt') + '\nAdresse: ' + location.href + '\nZeit: ' + new Date().toISOString()].filter(Boolean).join('\n\n');
    const ok = await writeClipboard(text);
    button.focus({ preventScroll: true });
    if (ok) {
      button.classList.add('done');
      setTimeout(() => button.classList.remove('done'), 1800);
    } else {
      holder.querySelector('details').open = true;
      getSelection().selectAllChildren(pre);
    }
  }

  function setPop(on, focus) {
    ui.popOpen = on;
    const bar = main.querySelector('.waitline.on');
    const more = bar && bar.querySelector('.more');
    if (!more) return;
    bar.querySelector('.pop').hidden = !on;
    more.setAttribute('aria-expanded', String(on));
    if (focus) more.focus({ preventScroll: true });
  }

  /** A version or channel was chosen: a new history entry, without loading the page again. */
  function push(link) {
    const kind = link.dataset.push;
    const chosen = ui.shown && ui.shown.id;
    keepScroll();
    history.pushState({}, '', link.getAttribute('href'));
    ui.shown = null;
    render();
    if (narrow() && kind === 'version') {
      scrollTo(0, 0);
      const heading = main.querySelector('.rtext h2');
      if (heading) heading.focus({ preventScroll: true });
    } else if (narrow() && kind === 'back') {
      const entry = [...main.querySelectorAll('.vlist a')].find((a) => chosen && new URL(a.href).searchParams.get('v') === chosen) || main.querySelector('.vlist a');
      if (entry) { entry.focus(); }
    }
  }

  doc.addEventListener('click', (e) => {
    // before leaving: the way back shall come to the same spot, also right after scrolling
    if (ui.entered && e.target.closest('a[href]')) keepScroll();
    if (frame.click(e)) return;
    if (route().view === 'overview' && ov.click(e)) {
      if (ui.popOpen) setPop(false);
      return;
    }
    const button = e.target.closest('[data-act]');
    if (button) {
      const act = button.dataset.act;
      if (act === 'theme') {
        const mode = root.dataset.m === 'dark' ? 'light' : 'dark';
        doc.cookie = 'clr-mode=' + mode + '; path=/; max-age=31536000; SameSite=Strict';
        setTheme(mode);
      } else if (act === 'reload') location.reload();
      else if (act === 'copy') copyProblem(button);
      else if (act === 'copy-all' || act === 'copy-holes' || act === 'copy-updates') sec.copy(button);
      else if (act === 'more') setPop(!ui.popOpen);
      else if (act === 'dismiss') {
        if (button.dataset.id === 'signout') data.signOut = null;
        else if (button.dataset.id === 'stale') ui.staleClosed = true;
        else if (settings) settings.dismiss(button.dataset.id);
        else sec.dismiss(button.dataset.id);
        paintNotice();
      } else if (act.startsWith('set-')) settings.act(act, button);
      else if (act === 'check') sec.check();
      else if (act === 'signout') signOut();
      else if (act === 'group') showGroup(button.dataset.group, button.getAttribute('aria-expanded') !== 'true');
      else if (act === 'line') showLine(button.dataset.line, button.getAttribute('aria-expanded') !== 'true');
      else if (act === 'pick') pick(button);
      else if (act === 'missing') {
        ui.missOpen = !ui.missOpen;
        button.setAttribute('aria-expanded', String(ui.missOpen));
        fit();
      }
      return;
    }
    const link = e.target.closest('a[data-push]');
    if (link && e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      push(link);
      return;
    }
    // free room inside a list of a tile leads to the page of the tile, like the rest of it
    const free = e.target.closest('.tile4 .tbox');
    if (free && !e.target.closest('a, button, summary') && !String(getSelection())) {
      const go = free.closest('.tile4').querySelector('a.go');
      if (go) go.click();
    }
    if (ui.popOpen && !e.target.closest('.morebox')) setPop(false);
  });
  doc.addEventListener('keydown', (e) => {
    frame.keydown(e);
    ov.keydown(e);
    if (e.key === 'Escape' && ui.popOpen) setPop(false, true);
  });
  doc.addEventListener('focusout', (e) => {
    ov.focusout(e);
    if (ui.popOpen && e.target.closest('.morebox') && e.relatedTarget && !e.relatedTarget.closest('.morebox')) setPop(false);
  });
  // "toggle" does not bubble
  doc.addEventListener('toggle', (e) => { const id = e.target.dataset && e.target.dataset.open; if (id) ui.open[id] = e.target.open; bars.place(); }, true);
  addEventListener('popstate', () => { ui.shown = null; ov.forget(); render(); restoreScroll(); refresh(); });
  addEventListener('pagehide', keepScroll);
  addEventListener('pageshow', (e) => { if (e.persisted) { setTheme(cookieMode()); refresh(); schedule(); sec.refresh().then(sec.schedule); } });
  // only a new width that stays is measured anew: a phone changes the height alone while scrolling, and a capture of the
  // whole page changes the window for a moment
  let sizeTimer = 0;
  addEventListener('resize', () => {
    fades();
    bars.place();
    clearTimeout(sizeTimer);
    sizeTimer = setTimeout(() => {
      if (innerWidth === width) return;
      width = innerWidth;
      if (route().view === 'roadmap') render();
      refit();
    }, 150);
  });
  doc.fonts.addEventListener('loadingdone', refit, { once: true });
  const cookieMode = () => { const m = /(?:^|; )clr-mode=(light|dark)(?:;|$)/.exec(doc.cookie); return m ? m[1] : root.dataset.m; };
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible') {
      // the confirm list may have switched light and dark meanwhile
      if (cookieMode() !== root.dataset.m) setTheme(cookieMode());
      refresh();
      sec.refresh();
    }
    if (settings) settings.visible();
    schedule();
    sec.schedule();
  });

  // ---------- about page ----------
  async function loadVersion() {
    try {
      const res = await fetch('/_seite/version.json', { cache: 'no-store' });
      if (!res.ok) return null;
      const v = await res.json();
      return str(v.version || v.v) || null;
    } catch (e) { return null; }
  }
  let versionAsked = false;
  function needVersion() {
    if (versionAsked) return Promise.resolve();
    versionAsked = true;
    return loadVersion().then((v) => { version = v; });
  }
  async function aboutPage() {
    const where = doc.getElementById('where');
    if (where && account.on) where.textContent = 'Erreichbar ist sie nur mit Anmeldung.';
    const line = doc.getElementById('version');
    if (line) line.textContent = version ? version : 'Entwicklungsstand ohne Versionsnummer';
    for (const holder of doc.querySelectorAll('[data-licence]')) {
      const file = holder.dataset.licence;
      try {
        const res = await fetch('/_seite/anmelden/' + file);
        if (!res.ok) throw new Error(String(res.status));
        holder.textContent = await res.text();
      } catch (e) {
        holder.textContent = 'Der Lizenztext konnte nicht geladen werden (' + str(e.message) + '). Er liegt unter web/anmelden/' + file + '.';
      }
    }
  }

  // ---------- start ----------
  const shared = { el, svg, icon, fixed, str, list, count, children, hrefOf, byName, mini, stateSign, ui, pad2, clock, render };
  // security has its own request and its own rhythm; the library says on every page what it found
  const sec = window.ProjektSicherheit({ ...shared, verdict: T.verdict, mark: (p) => emblem(p, look(p), false), getJson, Failure, problem, writeClipboard, POLL_MS, TIMEOUT_MS, field, fields, picked });
  const frame = window.ProjuvoRahmen({ ...shared, lib, main, look: sec.look, waits: T.waitsOf, paint: paintColours, tool: T.toolButton, toolLink: T.toolLink, place: () => bars.place() });
  const views = PAGE === 'shell';
  const settingsView = views && route().view === 'settings';
  const stageOf = window.ProjuvoBuehne && window.ProjuvoBuehne({ ...shared, look: sec.look, picture: T.picture, sign: T.sign, paint: paintColours, nextStep, mockupNumbers, atPc });
  // the bar parts of one area, as the other displays of the numbers need them
  const partsOf = (kind, p) => facts(kind, p).parts;
  const num = views ? window.ProjektZahlen({ el, icon, str, sec, partsOf, field, fields, stateSign }) : null;
  // on a page without an overview there is nothing of it to act on
  const none = () => false;
  const ov = views ? window.ProjektUebersicht({ ...shared, sec, num, row, nameLink, mockupNumbers, nextStep, originNote, main, frame, stageOf, popOpen: () => ui.popOpen, enter: () => (ui.entered ? '' : 'enter') })
    : { keydown: none, focusout: none, forget: none };
  const settings = settingsView ? window.ProjektEinstellungen({
    el, fixed, svg, icon, str, list, count, since, children, ui, problem, paintNotice, needVersion, clock, pageHead,
    version: () => version, bars: () => bars.place(),
    // a server answers these pages only to someone signed in
    signedIn: () => { if (!account.on) { setAccount(true); render(); } },
  }) : null;
  frame.recall();
  render();
  if (settings) settings.start();
  refresh().then(schedule);
  sec.start();
  if (!views) askAccount().then(() => { if (PAGE === 'ueber') needVersion().then(aboutPage); });
})();
