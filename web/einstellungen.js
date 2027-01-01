// The settings page: the projects folder, the connection to Unraid and GitHub; on a server the PC that sends to it
// and GitHub. The whole state lies on the server (GET /_api/einstellungen), so a reload shows the same again: running
// jobs, a preview, a code and the errors. Everything from the server goes into the page as text only, and a link from
// there is only taken when it leads to github.com.
window.ProjektEinstellungen = function (H) {
  'use strict';
  const { el, fixed, svg, icon, str, list, count, since, children } = H;
  const F = window.ProjektFeld;
  const doc = document, root = doc.documentElement;
  const BASE = '/_api/einstellungen';
  // without this header the server refuses every change; a foreign page cannot send it without being asked first
  const HEAD = { 'X-Projektseite': 'einstellungen' };
  const IDLE_MS = 15000, RUN_MS = 1000, FIRST_MS = 3000;
  // while the folder is switched the web server is away for some seconds
  const SWITCH_MS = 120000, SETTLE_MS = 15000;
  const SWITCHING = 'projektseite-wechsel', ADDRESS = 'projektseite-unraid-adresse';
  const ACCESS = 'Zuletzt abgerufen ';

  // ---------- drawings, fixed strings only ----------
  const DRAW = {
    look: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11"/>',
    folder: '<path d="M5 5h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/>',
    server: '<rect x="4" y="4" width="16" height="7" rx="1"/><rect x="4" y="13" width="16" height="7" rx="1"/><path d="M8 7.5h.01M8 16.5h.01" stroke-width="2.8"/>',
    branch: '<circle cx="7" cy="6" r="2.2"/><circle cx="7" cy="18" r="2.2"/><circle cx="17" cy="8" r="2.2"/><path d="M7 8.5v7M17 10.5c0 3.5-4 4-10 5"/>',
    spin: '<path d="M12 4a8 8 0 1 1-8 8"/>',
  };
  const draw = (name, cls) => {
    const node = fixed(svg(DRAW[name]));
    if (cls) node.setAttribute('class', cls);
    return node;
  };
  const spinner = () => draw('spin', 'spin');

  // ---------- what came from the server, made safe to work with ----------
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
  const num = (v) => Math.max(0, Math.floor(Number(v)) || 0);
  const one = (v, all, other) => (all.includes(v) ? v : other);
  const time = (v) => { const t = Date.parse(v); return Number.isNaN(t) ? 0 : t; };
  const trouble = (v) => (obj(v) ? { fehler: str(v.fehler), kopf: str(v.kopf) || 'Das hat nicht geklappt', text: str(v.text) } : null);
  const github = (url) => (typeof url === 'string' && url.startsWith('https://github.com/') ? url : null);

  function clean(j) {
    const h = obj(j.helfer), o = obj(j.ordner), a = obj(j.auftrag), v = a && obj(a.vorschau), u = obj(j.unraid), p = obj(j.pc), g = obj(j.github), an = obj(g.anmeldung);
    return {
      ort: one(j.ort, ['pc', 'unraid'], 'pc'),
      helfer: h && { laeuft: h.laeuft === true, text: str(h.text) },
      ordner: o && { pfad: str(o.pfad), da: o.da === true, projekte: num(o.projekte) },
      auftrag: a && {
        id: str(a.id), was: one(a.was, ['waehlen', 'wechseln', 'verbinden', 'trennen'], ''), stand: one(a.stand, ['laeuft', 'fertig', 'fehler'], 'fehler'),
        vorschau: v && { pfad: str(v.pfad), gleich: v.gleich === true, projekte: num(v.projekte), namen: list(v.namen).map(str).slice(0, 200) },
        seit: time(a.seit), pfad: str(a.pfad), abgebrochen: a.abgebrochen === true, fehler: trouble(a.fehler),
      },
      unraid: u && { stand: one(u.stand, ['aus', 'an'], 'aus'), adresse: str(u.adresse), bekannt: u.bekannt === true, gesendet: time(u.gesendet), fehler: str(u.fehler) },
      pc: p && { stand: one(p.stand, ['aus', 'an', 'defekt'], 'defekt'), code: str(p.code), projekte: num(p.projekte), kontakt: time(p.kontakt) },
      github: {
        stand: one(g.stand, ['vorbereiten', 'aus', 'an', 'abgelaufen'], 'aus'), kennung: str(g.kennung), vorbereiten: github(g.vorbereiten),
        anmeldung: an && { code: str(an.code), adresse: github(an.adresse), bis: time(an.bis), stand: one(an.stand, ['wartet', 'bestaetigt'], 'wartet') },
        fehler: trouble(g.fehler), konto: str(g.konto), abgerufen: time(g.abgerufen), meldung: str(g.meldung), auswaehlen: github(g.auswaehlen),
        repos: list(g.repos).filter(obj).map((r) => ({ repo: str(r.repo), projekt: str(r.projekt), art: one(r.art, ['ordner', 'pc', 'github', 'privat'], 'github') })),
      },
    };
  }

  // ---------- state ----------
  const store = {
    get(key) { try { return sessionStorage.getItem(key) || ''; } catch (e) { return ''; } },
    set(key, value) { try { if (value) sessionStorage.setItem(key, value); else sessionStorage.removeItem(key); } catch (e) { /* storage refused */ } },
  };
  const S = {
    data: null, fail: null, since: null, staleClosed: false,
    // a change of the folder is under way: since when, and whether it takes too long
    switching: 0, lost: false,
    // results the user has seen; what is being sent right now
    seen: new Set(), sent: '', notice: null, ghSeen: false,
    // the choice at GitHub was opened: after the return the page asks to look again
    chose: false, quickUntil: 0,
  };
  const running = () => !!S.switching || !!(S.data && ((S.data.auftrag && S.data.auftrag.stand === 'laeuft') || S.data.github.anmeldung));
  const job = (...was) => {
    const a = S.data && S.data.auftrag;
    return a && was.includes(a.was) ? a : null;
  };
  const busyWith = (...was) => { const a = job(...was); return !!a && a.stand === 'laeuft'; };

  function setSwitching(at) {
    S.switching = at;
    S.lost = false;
    store.set(SWITCHING, at ? String(at) : '');
  }

  // ---------- the server ----------
  const signIn = () => location.assign('/anmelden/?zurueck=' + encodeURIComponent(location.pathname));
  let seq = 0, inflight = false, again = false, timer = 0;

  async function poll() {
    if (inflight) { again = true; return; }
    inflight = true;
    clearTimeout(timer);
    const mine = seq;
    const r = await F.call(BASE, undefined, undefined, 8000);
    inflight = false;
    // something was sent in the meantime: this answer tells the state from before
    if (mine === seq) {
      take(r);
      paint();
    }
    if (again || mine !== seq) { again = false; poll(); } else schedule();
  }
  function schedule() {
    clearTimeout(timer);
    let wait = IDLE_MS;
    if (running()) wait = RUN_MS;
    else if (doc.visibilityState !== 'visible') return;
    else if (!S.data || Date.now() < S.quickUntil || (S.data.github.stand === 'an' && !S.data.github.abgerufen && !S.data.github.meldung)) wait = FIRST_MS;
    timer = setTimeout(poll, wait);
  }

  function take(r) {
    if (r.status === 401) { signIn(); return; }
    if (r.status === 200 && r.json && obj(r.json.github)) {
      const data = clean(r.json), a = data.auftrag, switches = !!a && a.was === 'wechseln' && a.stand === 'laeuft';
      S.data = data;
      S.fail = null;
      S.since = new Date();
      S.staleClosed = false;
      if (switches) { if (!S.switching) setSwitching(Date.now()); }
      // the answer may be empty for a moment while the services start again
      else if (S.switching && ((a && a.was === 'wechseln') || Date.now() - S.switching > SETTLE_MS)) setSwitching(0);
      if (data.ort === 'unraid') H.signedIn();
      if (!data.github.fehler) S.ghSeen = false;
      after(data);
    } else if (!(S.switching && [0, 502, 503].includes(r.status))) {
      S.fail = r;
    }
    if (S.switching && Date.now() - S.switching > SWITCH_MS) S.lost = true;
  }

  /** What an answer asks of the page once. */
  function after(data) {
    const a = data.auftrag;
    if (!a || S.seen.has(a.id)) return;
    // the window of Windows was closed without a choice: nothing to show
    if (a.was === 'waehlen' && a.stand === 'fertig' && (a.abgebrochen || !a.vorschau)) close(a.id);
    else if (a.was === 'verbinden' && a.stand === 'fertig') {
      S.seen.add(a.id);
      unraid.done();
    } else if (a.was === 'verbinden' && a.stand === 'fehler' && a.fehler) unraid.refused(a);
  }
  function close(id) {
    S.seen.add(id);
    send('auftrag/schliessen', { id });
  }

  async function send(path, body) {
    seq++;
    const r = await F.call(BASE + '/' + path, body || {}, HEAD, 35000);
    seq++;
    if (r.status === 401) signIn();
    return r;
  }
  const fine = (r) => r.status >= 200 && r.status < 300;
  /** Headline and details of a refused change; the server's own words where it has some. */
  function problemOf(r, what) {
    if (r.json && r.json.kopf && r.json.text) {
      return { head: str(r.json.kopf), detail: str(r.json.text) + '\n\nAnfrage: POST ' + r.url + '\nStatus: ' + r.status + (r.json.fehler ? '\nKennung: ' + str(r.json.fehler) : '') };
    }
    return F.failure(r, what);
  }
  function tell(problem) {
    S.notice = { id: 'set-action', head: problem.head, detail: problem.detail };
    H.paintNotice();
  }
  /** A button of a card: busy while the request runs, then the new state or the reason laid over the page. */
  async function change(key, path, body, what, was) {
    if (S.sent) return;
    S.sent = key;
    S.notice = null;
    paint();
    const r = await send(path, body);
    S.sent = '';
    if (!fine(r)) tell(problemOf(r, what));
    else if (S.data && r.json && r.json.id) S.data.auftrag = { id: str(r.json.id), was, stand: 'laeuft', vorschau: null, pfad: '', abgebrochen: false, fehler: null };
    paint();
    poll();
  }

  /** The dialog that the address asks for, so that a reload keeps it open. */
  const asked = () => new URLSearchParams(location.search).get('dialog') || '';
  function ask(name) {
    if (asked() === name) return;
    history.replaceState(Object.assign({}, history.state), '', location.pathname + (name ? '?dialog=' + name : ''));
  }

  // ---------- small pieces ----------
  const p = (cls, text, k) => el('p', { c: cls, k, t: text });
  const tag = (text, state, warn) => el('span', { c: 'tag' + (warn ? ' warnt' : '') }, [el('i', { c: 'chip ' + state, a: { 'aria-hidden': 'true' } }), text]);
  const warning = (text, k) => el('p', { c: 'warnline', k }, [icon('warn'), el('span', { t: text })]);
  /** Lines that take turns in one place: the room of the longest is always kept. */
  const turns = (options, on, k) => el('div', { c: 'turns', k }, options.map((kids, i) => el('div', { c: i === on ? 'on' : '', k: 't' + i, a: { 'aria-hidden': i === on ? null : 'true' } }, kids)));
  function button(text, cls, act) {
    return el('button', { c: 'btn' + (cls ? ' ' + cls : ''), t: text, k: act, a: { type: 'button', 'data-act': act } });
  }
  /** A button that turns a wheel over its own words while it works, so it keeps its size. Without "act" it submits its form. */
  function working(text, cls, act, busy, off) {
    return el('button', { c: 'btn swap' + (cls ? ' ' + cls : '') + (busy ? ' busy' : ''), k: act,
      a: { type: act ? 'button' : 'submit', 'data-act': act || null, 'aria-busy': busy ? 'true' : null, disabled: off ? '' : null } },
    [el('span', { c: 'l1', t: text }), el('span', { c: 'l2', a: { 'aria-hidden': 'true' } }, [spinner()])]);
  }
  const outside = (text, url, cls, act) => el('a', { c: 'btn' + (cls ? ' ' + cls : ''), t: text, k: act || 'out', a: { href: url, target: '_blank', rel: 'noopener noreferrer', 'data-act': act || null } });
  /** A button that copies a fixed text and says so for a moment. */
  function copying(text, label) {
    const node = F.copyButton(() => node.getAttribute('data-copy'), label);
    node.setAttribute('data-k', 'copy ' + label);
    node.setAttribute('data-copy', text);
    node.setAttribute('data-act', 'set-copy');
    return node;
  }
  /** The box for something that is wrong as a state of a card; it stays until the state changes. */
  function standing(id, head, detail) {
    return el('div', { c: 'problembox report', k: 'problem', a: { role: 'alert' } }, [
      el('p', { c: 'phead', k: 'head', t: head }),
      el('details', { k: 'details', a: { open: H.ui.open[id] ? '' : null, 'data-open': id } }, [el('summary', {}, [icon('chev'), 'Einzelheiten']), el('pre', { t: detail })]),
      el('button', { c: 'btn swap', k: 'copy', a: { type: 'button', 'data-act': 'copy', 'data-head': head } },
        [el('span', { c: 'l1', t: 'Kopieren' }), el('span', { c: 'l2', t: 'Kopiert', a: { 'aria-hidden': 'true' } })])]);
  }
  function card(name, title, drawing, text) {
    const content = el('div', { c: 'sbody' });
    const lead = el('p', { t: text });
    const node = el('section', { c: 'scard', a: { 'aria-labelledby': 'h-' + name, 'data-card': name } }, [el('div', { c: 'srow' }, [
      el('div', { c: 'shead' }, [el('span', { c: 'smark' }, [draw(drawing)]), el('div', {}, [el('h2', { t: title, a: { id: 'h-' + name } }), lead])]),
      content])]);
    return { node, content, lead };
  }
  /** Brings the content of a card up to date, keeping the nodes that stay, and only when something changed. */
  function put(it, signature, make) {
    const next = signature + JSON.stringify(H.ui.open);
    if (it.signature === next) return;
    it.signature = next;
    children(it.content, el('div', {}, make()));
  }
  /** Both states of a card lie in one place, so it is as high as the higher one and nothing below moves. */
  const stack = (states, current) => el('div', { c: 'stack', k: 'stack' }, states.map(([name, kids]) =>
    el('div', { c: 'st' + (name === current ? ' on' : ''), k: 'st-' + name, a: { 'data-state': name, inert: name === current ? null : '' } }, kids)));
  const minute = () => Math.floor(Date.now() / 60000);

  // ---------- projects folder (PC) ----------
  const folder = card('ordner', 'Projekte-Ordner', 'folder', 'Aus diesem Ordner liest die Seite deine Projekte. Ein Wechsel ändert keine Dateien.');
  function paintFolder() {
    const d = S.data, o = d.ordner, a = d.auftrag;
    const off = !o || !(d.helfer && d.helfer.laeuft);
    const waiting = busyWith('waehlen') || S.sent === 'choose';
    // good news grows old: after ten minutes the card shows the folder as always
    const switched = !!job('wechseln') && a.stand === 'fertig' && !(Date.now() - a.seit > 600000);
    put(folder, JSON.stringify([o, d.helfer, waiting, switched]), () => {
      const found = o ? count(o.projekte, 'Projekt', 'Projekte') + ' gefunden' : '';
      const open = () => [spinner(), el('span', { t: 'Das Fenster von Windows ist offen. Siehst du es nicht, liegt es hinter dem Browser.' })];
      const kids = [p('huge path', o ? o.pfad : 'Noch nicht bekannt', 'path')];
      if (o && !o.da) {
        kids.push(standing('set-gone', 'Diesen Ordner gibt es nicht mehr',
          'Die Seite findet den Ordner ' + o.pfad + ' nicht. Vielleicht ist er verschoben oder umbenannt.\n\nWähle den neuen Ordner. An deinen Dateien ändert sich nichts.'));
        if (waiting) kids.push(el('p', { c: 'waiting', k: 'window' }, open()));
      } else if (o) {
        kids.push(turns([[el('span', { t: found })], open(), [icon('check'), el('span', { t: 'Ordner gewechselt, ' + found })]],
          waiting ? 1 : switched ? 2 : 0, 'found'));
      }
      if (d.helfer && d.helfer.text) kids.push(warning(d.helfer.text, 'helper'));
      else if (!o) kids.push(warning('Das Hilfsprogramm hat sich noch nicht gemeldet. Dieser Befehl im Ordner von Projuvo startet es: .\\projektseite.ps1 start', 'helper'));
      kids.push(el('div', { c: 'acts2', k: 'acts' }, [o && !o.da ? working('Neuen Ordner wählen', 'pri', 'set-choose', waiting, off) : working('Ordner ändern', '', 'set-choose', waiting, off)]));
      return kids;
    });
  }
  function choose() {
    if (busyWith('waehlen')) return;
    change('choose', 'ordner/waehlen', {}, 'Das Fenster ließ sich nicht öffnen', 'waehlen');
  }

  // ---------- the connection to Unraid (PC) ----------
  const unraid = (function () {
    const it = card('unraid', 'Verbindung zu Unraid', 'server', 'Läuft die Seite auch auf deinem Unraid-Server, schickt dieser PC ihr seinen Stand.');
    const known = () => !!(S.data && S.data.unraid && S.data.unraid.bekannt);
    function fieldNode(id, label, attrs) {
      return el('div', { c: 'field' }, [el('label', { t: label, a: { for: id } }),
        el('input', { c: attrs.cls, a: Object.assign({ id, name: id, type: 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-describedby': id + '-msg' }, attrs.a) }),
        el('p', { c: 'msg', a: { id: id + '-msg', 'aria-live': 'polite' } })]);
    }
    const adrNode = fieldNode('adresse', 'Adresse auf Unraid', { a: { placeholder: 'zum Beispiel 192.0.2.10:8080', inputmode: 'url' } });
    const codeNode = fieldNode('pccode', 'PC-Code', { cls: 'code', a: { placeholder: 'XXXX-XXXX-XXXX-XXXX', maxlength: '40' } });
    const adr = F.field(adrNode, addressRule), code = F.field(codeNode, codeRule(known));
    const hint = el('div', {}), submit = el('div', { c: 'acts2' });
    const form = el('form', { c: 'st on', a: { method: 'post', novalidate: '', 'data-state': 'off' } }, [el('div', { c: 'fields' }, [adrNode, codeNode]), hint, submit]);
    const connected = el('div', { c: 'st', a: { 'data-state': 'on' } });
    it.content.append(el('div', { c: 'stack' }, [form, connected]));
    adr.input.addEventListener('input', () => store.set(ADDRESS, adr.value()));
    if (store.get(ADDRESS)) {
      adr.input.value = store.get(ADDRESS);
      adr.input.dispatchEvent(new Event('input'));
    }
    let marked = '';

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (S.sent || busyWith('verbinden', 'trennen')) return;
      const bad = [adr, code].filter((f) => !f.check());
      if (bad.length) { bad[0].input.focus(); return; }
      const body = { adresse: adr.value().trim() };
      if (code.value().trim()) body.code = code.value().trim();
      change('connect', 'unraid/verbinden', body, 'Verbinden hat nicht geklappt', 'verbinden');
    });

    function paint() {
      const d = S.data, u = d.unraid;
      if (!u) return;
      const helper = !!(d.helfer && d.helfer.laeuft);
      const connecting = busyWith('verbinden') || S.sent === 'connect', leaving = busyWith('trennen');
      const label = codeNode.querySelector('label'), words = u.bekannt ? 'PC-Code (nicht noch einmal nötig)' : 'PC-Code';
      if (label.textContent !== words) { label.textContent = words; code.again(); }
      for (const input of [adr.input, code.input]) input.readOnly = connecting;
      form.classList.toggle('on', u.stand === 'aus');
      form.inert = u.stand !== 'aus';
      connected.classList.toggle('on', u.stand === 'an');
      connected.inert = u.stand !== 'an';
      const note = connecting ? 2 : !helper ? 3 : u.bekannt ? 1 : 0;
      children(hint, el('div', {}, [turns(['Beides zeigt dir Unraid in den Einstellungen.', 'Der PC war schon verbunden. Die Adresse reicht.',
        'Die Seite verbindet sich mit Unraid …', 'Dafür muss das Hilfsprogramm laufen, siehe oben.'].map((t) => [el('span', { c: 'quiet', t })]), note, 'hint')]));
      children(submit, el('div', {}, [working('Verbinden', 'pri', '', connecting, !helper)]));
      children(connected, el('div', {}, [
        p('huge', u.adresse.replace(/^http:\/\//, '') || 'Noch keine Adresse', 'adr'),
        el('p', { c: 'tags', k: 'state' }, [tag('Verbunden', 's-f'), el('span', { t: u.gesendet ? 'Zuletzt gesendet ' + since(u.gesendet) : 'Noch nichts gesendet' })]),
        u.fehler ? warning(u.fehler, 'error') : null,
        p('quiet', 'Gesendet werden Mockups, Roadmaps, Changelogs, Logos und Paketlisten. Nie Quellcode oder Schlüssel.', 'what'),
        helper ? null : p('quiet', 'Dafür muss das Hilfsprogramm laufen, siehe oben.', 'nohelper'),
        el('div', { c: 'acts2', k: 'acts' }, [working('Trennen', 'dan', 'set-ask-unraid', leaving, !helper)])]));
    }
    return {
      node: it.node,
      paint,
      /** Connected: the code is used up. */
      done() { code.reset(); adr.reset(); store.set(ADDRESS, ''); },
      /** The reason also stands at the field it is about. */
      refused(a) {
        if (marked === a.id) return;
        marked = a.id;
        if (['falsch', 'code'].includes(a.fehler.fehler) && code.value()) code.server(a.fehler.kopf + '.');
        else if (['adresse', 'netz'].includes(a.fehler.fehler) && adr.value()) adr.server(a.fehler.kopf + '.');
      },
    };
  })();

  // ---------- the PC that sends to this server (Unraid) ----------
  const sender = card('sender', 'Projekte', 'folder', 'Auf Unraid kommen die Projekte von deinem PC.');
  let waitedForPc = false;
  function paintSender() {
    const pc = S.data.pc;
    if (!pc) return;
    put(sender, JSON.stringify([pc, minute()]), () => {
      if (pc.stand === 'defekt') {
        return [p('huge', 'Kein PC verbunden', 'big'), standing('set-broken', 'Die Schlüsseldatei des PCs ist beschädigt',
          'Der Server nimmt gerade keine Daten an. Der Grund steht im Log des Containers.\n\nSo verbindest du neu: Container anhalten, im Datenordner die Datei zentrale/pc-schluessel löschen und wieder starten. Dann steht im Log ein neuer PC-Code.')];
      }
      const code = pc.code || 'XXXX-XXXX-XXXX-XXXX', address = location.host;
      const command = '.\\projektseite.ps1 verbinden ' + location.origin + ' ' + code;
      // only a page that has waited keeps the room of the waiting state; a connected PC leaves no empty card
      waitedForPc = waitedForPc || pc.stand === 'aus';
      const on = ['on', [
        p('huge', count(pc.projekte, 'Projekt', 'Projekte') + ' vom PC', 'big'),
        el('p', { c: 'tags', k: 'state' }, [tag('Verbunden', 's-f'), el('span', { t: pc.kontakt ? 'Letzter Kontakt ' + since(pc.kontakt) : 'Noch kein Kontakt' })]),
        p('quiet', 'Ist der PC aus, bleibt der letzte Stand sichtbar.', 'note')]];
      const off = ['off', [
        p('huge', 'Noch kein PC verbunden', 'big'),
        el('dl', { c: 'pairs', k: 'pairs' }, [
          el('dt', { t: 'PC-Code' }), el('dd', {}, [el('div', { c: 'pccode' }, [el('span', { c: 'codebig', t: code }), copying(code, 'Code kopieren')])]),
          el('dt', { t: 'Adresse' }), el('dd', {}, [el('div', { c: 'pccode' }, [el('b', { t: address }), copying(address, 'Adresse kopieren')])])]),
        p('', 'Öffne am PC die Einstellungen und trag beides unter „Verbindung zu Unraid“ ein. Der Code gilt nur einmal.', 'how'),
        p('quiet', 'Oder mit diesem Befehl im Ordner von Projuvo:', 'or'),
        el('div', { c: 'pccode command', k: 'command' }, [el('code', { t: command }), copying(command, 'Befehl kopieren')]),
        el('p', { c: 'waiting', k: 'waiting' }, [spinner(), el('span', { t: 'Warte auf den PC' })])]];
      return [stack(waitedForPc ? [off, on] : [on], pc.stand === 'an' ? 'on' : 'off')];
    });
  }

  // ---------- GitHub ----------
  const hub = card('github', 'GitHub', 'branch', '');
  const REPO_NOTE = { ordner: 'liegt auf dem PC, der Ordner gilt', pc: 'kommt auch vom PC, der gilt', github: 'kommt von GitHub', privat: 'private Mockups und Roadmaps' };
  function repoList(g, ort) {
    return el('ul', { c: 'repos', k: 'repos', a: { 'aria-label': 'Gewählte Repos mit ihrem Projekt' } }, g.repos.map((r) => el('li', { k: r.repo }, [
      el('b', { t: r.repo }),
      el('span', {}, [icon('go'), el('span', { t: r.art === 'privat' ? 'Alle Projekte' : r.projekt || r.repo })]),
      el('small', { t: r.art === 'github' && ort === 'pc' ? 'nicht auf dem PC, ' + REPO_NOTE.github : REPO_NOTE[r.art] })])));
  }
  function paintHub() {
    const d = S.data, g = d.github;
    hub.lead.textContent = d.ort === 'pc' ? 'Für Projekte, die nicht auf dem PC liegen. Sonst gilt immer der Ordner.'
      : 'Für Projekte, die nicht vom PC kommen. Der PC geht vor, außer er ist länger aus und GitHub ist neuer.';
    const starting = S.sent === 'github';
    put(hub, JSON.stringify([d.ort, g.stand, g.konto, g.abgerufen, g.meldung, g.auswaehlen, g.repos, starting, minute()]), () => {
      const account = (state) => el('p', { c: 'tags', k: 'account' }, [el('span', { c: 'huge', t: g.konto || 'GitHub' }), state, tag('Nur lesen', 's-n')]);
      let kids;
      if (g.stand === 'vorbereiten' || g.stand === 'aus') {
        kids = [
          p('huge', 'Noch nicht verbunden', 'big'),
          p('', 'Die Seite liest nur. Auf GitHub ändert sich nichts.', 'read'),
          p('quiet', g.stand === 'vorbereiten' ? 'Beim ersten Mal ist eine Vorbereitung bei GitHub nötig, etwa 5 Minuten.' : 'Die Vorbereitung ist erledigt, es fehlt nur noch der Code.', 'note'),
          el('div', { c: 'acts2', k: 'acts' }, [working('Mit GitHub verbinden', 'pri', 'set-github', starting)])];
      } else if (g.stand === 'an') {
        const none = !g.repos.length, read = !!(g.abgerufen || g.meldung);
        kids = [
          account(tag('Verbunden', 's-f')),
          p('quiet', (g.abgerufen ? ACCESS + since(g.abgerufen) + '. ' : 'Noch nicht abgerufen. ') + 'Der Zugang erneuert sich von selbst.', 'note'),
          g.meldung ? warning(g.meldung, 'message') : null,
          !none ? repoList(g, d.ort) : null,
          none && !read ? el('p', { c: 'waiting', k: 'reading' }, [spinner(), el('span', { t: 'Die Auswahl wird gerade gelesen.' })]) : null,
          none && read ? p('strong', 'Noch keine Repos ausgewählt', 'none') : null,
          none && read ? p('', 'Bei GitHub sind Bestätigen und Auswählen zwei Schritte. Öffne deine App, klicke links auf „Install App“ und wähle deine Repos.', 'two') : null,
          el('div', { c: 'acts2', k: 'acts' }, [
            g.auswaehlen ? outside(none ? 'Repos auswählen' : 'Auswahl ändern', g.auswaehlen, none && read ? 'pri' : '', 'set-chose') : null,
            button('Trennen', 'dan', 'set-ask-github')])];
      } else {
        const last = g.abgerufen ? new Date(g.abgerufen).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
        kids = [
          account(tag('Abgelaufen', 'k-luecke', true)),
          standing('set-expired', 'Der Zugang zu GitHub ist abgelaufen',
            'GitHub nimmt den Zugang nicht mehr an. Er wurde lange nicht benutzt oder bei GitHub entfernt.\n\nVerbinde dich neu. Bis dahin bleiben die zuletzt geholten Stände sichtbar.'),
          last ? p('quiet', ACCESS + 'am ' + last + '.', 'note') : null,
          el('div', { c: 'acts2', k: 'acts' }, [working('Neu verbinden', 'pri', 'set-github', starting), button('Trennen', 'dan', 'set-ask-github')])];
      }
      return [el('div', { c: 'st on', k: 'gh-' + g.stand, a: { 'data-state': g.stand } }, kids)];
    });
  }

  let prepared = null; // why the preparation is shown again
  /** The code is there before the next look at the state. */
  function started(r) {
    const j = r.json || {};
    if (S.data && j.code) S.data.github.anmeldung = { code: str(j.code), adresse: github(j.adresse), bis: time(j.bis), stand: 'wartet' };
    if (S.data) S.data.github.fehler = null;
    ask('');
  }
  /** Asks GitHub for a code; a wrong Client ID leads back to the preparation. */
  async function connectGithub() {
    if (S.data.github.stand === 'vorbereiten') { ask('github'); paint(); return; }
    if (S.sent) return;
    S.sent = 'github';
    S.notice = null;
    paint();
    const r = await send('github/verbinden');
    S.sent = '';
    if (fine(r)) started(r);
    else {
      const about = str(r.json && r.json.fehler), problem = problemOf(r, 'Die Verbindung konnte nicht beginnen');
      if (about === 'kennung' || about === 'verfahren') { prepared = problem; ask('github'); } else tell(problem);
    }
    paint();
    poll();
  }

  // ---------- the design ----------
  // the choice lies in this browser, so the card stands there whatever the server says about the rest
  const look = card('design', 'Design', 'look', 'So sieht die Seite aus. Die Wahl gilt in diesem Browser.');
  look.content.append(window.projuvoDesign('modern'));

  // ---------- the page ----------
  const set = el('div', { c: 'set' });
  const whole = el('div', { c: 'setpage' }, [look.node, set]);
  const ph = (cls) => el('span', { c: 'ph ' + cls });
  const skeleton = () => el('div', { c: 'scard skel', a: { 'aria-hidden': 'true' } }, [el('div', { c: 'srow' }, [
    el('div', {}, [ph('line w70'), ph('line w100')]), el('div', {}, [ph('line w30'), ph('line w50'), ph('line w30')])])]);
  set.append(skeleton(), skeleton(), skeleton());

  /** The state could not be read at all: the page says why and keeps trying. */
  function unreadable(r) {
    const said = r.json && r.json.kopf && r.json.text;
    H.needVersion();
    return H.problem({
      id: 'set-load',
      head: said ? str(r.json.kopf) : r.status === 0 ? 'Der Server ist nicht erreichbar' : r.status === 200 ? 'Die Antwort des Servers ist nicht lesbar' : 'Die Einstellungen konnten nicht geladen werden (Fehler ' + r.status + ')',
      text: said ? str(r.json.text) : 'Die Seite versucht es von selbst weiter.',
      detail: 'Anfrage: GET ' + r.url + (r.status ? '\nStatus: ' + r.status : '') + (r.json && r.json.fehler ? '\nKennung: ' + str(r.json.fehler) : '') + (r.detail ? '\nMeldung: ' + r.detail : ''),
    });
  }

  let shown = '';
  function paint() {
    const d = S.data;
    if (!d) {
      if (S.fail) {
        shown = 'fail';
        children(set, el('div', {}, [unreadable(S.fail)]));
      }
    } else {
      const names = d.ort === 'pc' ? ['folder', 'unraid', 'github'] : ['sender', 'github'];
      if (shown !== names.join()) {
        shown = names.join();
        const nodes = { folder: folder.node, unraid: unraid.node, sender: sender.node, github: hub.node };
        set.replaceChildren(...names.map((n) => nodes[n]));
      }
      if (d.ort === 'pc') { paintFolder(); unraid.paint(); } else paintSender();
      paintHub();
    }
    const busy = String(!d && !S.fail);
    const main = set.closest('main');
    if (main && main.getAttribute('aria-busy') !== busy) main.setAttribute('aria-busy', busy);
    dialogs();
    H.paintNotice();
    H.bars();
  }

  // ---------- notices over the page ----------
  function notice() {
    if (S.notice) return S.notice;
    const a = job('verbinden', 'trennen');
    if (a && a.stand === 'fehler' && a.fehler && !S.seen.has(a.id)) {
      H.needVersion();
      return { id: 'set-job', head: (a.was === 'verbinden' ? 'Verbinden hat nicht geklappt: ' : 'Trennen hat nicht geklappt: ') + a.fehler.kopf, detail: a.fehler.text };
    }
    if (S.data && S.fail && !S.staleClosed) {
      const r = S.fail;
      return {
        id: 'set-stale', head: 'Die Anzeige konnte nicht aktualisiert werden (' + (r.status === 0 ? 'keine Verbindung zum Webserver' : r.status === 200 ? 'unlesbare Antwort' : 'Fehler ' + r.status) + ')',
        detail: (r.json && r.json.text ? str(r.json.text) + '\n\n' : '') + 'Du siehst den Stand von ' + H.clock(S.since) + ' Uhr. Die Seite versucht es von selbst weiter.\n\nAnfrage: GET ' + r.url + (r.status ? '\nStatus: ' + r.status : ''),
      };
    }
    return null;
  }
  function dismiss(id) {
    if (id === 'set-action') S.notice = null;
    else if (id === 'set-stale') S.staleClosed = true;
    else if (id === 'set-job') { const a = job('verbinden', 'trennen'); if (a) close(a.id); }
  }

  // ---------- own dialogs ----------
  let open = null; // { key, node, veil, back, card, locked, leave, update }
  const focusables = (node) => [...node.querySelectorAll('button:not([disabled]),input:not([disabled]),summary,a[href],[tabindex="0"]')]
    .filter((n) => n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden');
  const behind = (on) => {
    for (const part of doc.querySelectorAll('.lib, #main')) part.inert = on;
    root.classList.toggle('dialog-open', on);
  };

  /** Which dialog the state asks for; the key changes exactly when another one is due. */
  function wanted() {
    if (S.switching) return S.lost ? 'lost' : 'switching';
    const d = S.data;
    if (!d) return '';
    const a = d.auftrag, g = d.github;
    if (a && !S.seen.has(a.id)) {
      if (a.was === 'waehlen' && a.stand === 'fertig' && a.vorschau && !a.abgebrochen) return 'preview ' + a.id;
      if ((a.was === 'waehlen' || a.was === 'wechseln') && a.stand === 'fehler' && a.fehler) return 'folder ' + a.id;
    }
    if (g.anmeldung && g.anmeldung.code) return 'code ' + g.anmeldung.code;
    if (g.fehler && !S.ghSeen) return 'refused ' + g.fehler.fehler;
    const name = asked();
    if (name === 'github' && g.stand !== 'an') return 'prepare';
    if (name === 'github-trennen' && (g.stand === 'an' || g.stand === 'abgelaufen')) return 'leave-github';
    if (name === 'unraid-trennen' && d.unraid && d.unraid.stand === 'an') return 'leave-unraid';
    // an address that asks for a dialog which has nothing to do any more
    if (name) ask('');
    return '';
  }

  function dialogs() {
    const key = wanted();
    if (open && open.key === key) { if (open.update) open.update(); return; }
    if (!open && !key) return;
    const back = open ? open.back : doc.activeElement, from = open && open.card;
    const height = open && key === 'switching' ? open.node.offsetHeight : 0;
    if (open) { open.veil.remove(); open = null; }
    if (!key) {
      behind(false);
      // back to where it came from; if that is gone, to the first control of its card
      const usable = (n) => n && n.isConnected && n !== doc.body && n.getClientRects().length && !n.disabled && !n.closest('[inert]');
      const target = usable(back) ? back : [...set.querySelectorAll('[data-card="' + (from || '') + '"] button, [data-card="' + (from || '') + '"] a[href]')].find(usable);
      if (target) target.focus({ preventScroll: true });
      return;
    }
    const name = key.split(' ')[0];
    const it = BUILD[name]();
    H.needVersion();
    const title = el('h2', { t: it.title, a: { id: 'dlg-title' } });
    const x = it.locked ? null : el('button', { c: 'corner', a: { type: 'button', 'aria-label': 'Schließen: ' + it.title } }, [icon('x')]);
    const content = el('div', { c: 'dbody' }, it.body), acts = it.foot && it.foot.length ? el('div', { c: 'dfoot' }, it.foot) : null;
    const node = el('div', { c: 'dlg', a: { role: it.alert ? 'alertdialog' : 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dlg-title', tabindex: '-1', 'data-dialog': name } }, [title, x, content, acts]);
    // while it works the window keeps the height it had
    if (height) node.style.minHeight = height + 'px';
    const veil = el('div', { c: 'veil' }, [node]);
    open = { key, node, veil, back, card: it.card, locked: !!it.locked, leave: it.leave, update: it.update };
    if (x) x.addEventListener('click', () => open && open.leave());
    veil.addEventListener('mousedown', (e) => { if (e.target === veil && open && !open.locked) { e.preventDefault(); open.leave(); } });
    doc.body.append(veil);
    behind(true);
    if (open.update) open.update();
    (it.focus || node).focus({ preventScroll: true });
  }

  addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (!open.locked) open.leave();
      return;
    }
    if (e.key !== 'Tab') return;
    const all = focusables(open.node), at = all.indexOf(doc.activeElement);
    if (!all.length) e.preventDefault();
    else if (e.shiftKey && at <= 0) { e.preventDefault(); all[all.length - 1].focus(); }
    else if (!e.shiftKey && (at < 0 || at === all.length - 1)) { e.preventDefault(); all[0].focus(); }
  }, true);

  /** A button of a dialog; busy while its request runs, a refusal is said inside the dialog. */
  function action(text, cls, box, path, body, what, then) {
    const node = working(text, cls, '', false);
    node.setAttribute('type', 'button');
    node.addEventListener('click', async () => {
      if (node.classList.contains('busy')) return;
      node.classList.add('busy');
      box.clear();
      const r = await send(path, body);
      node.classList.remove('busy');
      if (fine(r)) then(r);
      else box.show(problemOf(r, what));
      paint();
      poll();
    });
    return node;
  }
  const plain = (text, act, cls) => {
    const node = el('button', { c: 'btn' + (cls ? ' ' + cls : ''), t: text, a: { type: 'button' } });
    node.addEventListener('click', act);
    return node;
  };
  const boxIn = () => {
    const holder = el('div', { c: 'dproblem' });
    return { holder, box: F.box(holder, H.version) };
  };
  /** Ends a dialog that only the address holds open. */
  const drop = () => { ask(''); paint(); };

  function confirmLeave(title, lines, from, path, what) {
    const { holder, box } = boxIn();
    const cancel = plain('Abbrechen', drop);
    return {
      title, alert: true, card: from, leave: drop, focus: cancel,
      body: [...lines.map((t) => p('', t)), holder],
      foot: [cancel, action('Trennen', 'dan fill', box, path, {}, what, () => ask(''))],
    };
  }

  const BUILD = {
    preview() {
      const a = S.data.auftrag, v = a.vorschau, { holder, box } = boxIn();
      const leave = () => { close(a.id); paint(); };
      if (v.gleich) {
        const done = plain('Schließen', leave);
        return { title: 'Kein Wechsel nötig', card: 'ordner', leave, focus: done, body: [p('huge', v.pfad), p('', 'Diesen Ordner benutzt die Seite schon.')], foot: [done] };
      }
      const takeIt = action('Übernehmen', 'pri', box, 'ordner/uebernehmen', { id: a.id }, 'Der Ordner wurde nicht gewechselt', () => {
        S.seen.add(a.id);
        setSwitching(Date.now());
      });
      const more = v.projekte - v.namen.length;
      return {
        title: 'Diesen Ordner nehmen?', card: 'ordner', leave, focus: takeIt,
        body: [
          p('huge', v.pfad),
          p('strong', 'In diesem Ordner: ' + count(v.projekte, 'Projekt', 'Projekte') + ' gefunden'),
          v.namen.length ? el('ul', { c: 'names', a: { tabindex: '0', 'aria-label': 'Gefundene Projekte' } }, v.namen.map((n) => el('li', { t: n }))) : null,
          more > 0 && v.namen.length ? p('quiet', 'Dazu ' + more + ' weitere.') : null,
          p('quiet', 'An deinen Dateien ändert sich nichts.'), holder],
        foot: [plain('Abbrechen', leave), takeIt],
      };
    },
    switching() {
      return {
        title: 'Ordner wird gewechselt', card: 'ordner', locked: true, leave: () => {},
        body: [el('div', { c: 'busybox', a: { role: 'status' } }, [spinner(), p('', 'Ordner wird gewechselt, dauert etwa 10 Sekunden'), el('span', { c: 'quiet', t: 'Die Seite ist gleich wieder da.' })])],
      };
    },
    lost() {
      const { holder, box } = boxIn();
      box.show({ head: 'Nach 2 Minuten ist der Wechsel noch nicht fertig', detail: 'Dieser Befehl im Ordner von Projuvo zeigt, ob alles läuft: .\\projektseite.ps1 status\nMehr steht in: .\\projektseite.ps1 logs\n\nAnfrage: GET ' + BASE });
      const leave = () => { setSwitching(0); paint(); poll(); };
      const more = plain('Weiter warten', () => { setSwitching(Date.now()); paint(); poll(); }, 'pri');
      return { title: 'Die Seite antwortet noch nicht', alert: true, card: 'ordner', leave, focus: more, body: [holder], foot: [plain('Schließen', leave), more] };
    },
    folder() {
      const a = S.data.auftrag, { holder, box } = boxIn();
      const leave = () => { close(a.id); paint(); };
      // these reasons are about the chosen folder itself, another one may do
      const unfit = a.was === 'waehlen' && ['fehlt', 'fern', 'leer', 'gesperrt', 'verknuepfung', 'rechte'].includes(a.fehler.fehler);
      box.show({ head: a.fehler.kopf, detail: a.fehler.text });
      const no = plain(unfit ? 'Abbrechen' : 'Schließen', leave);
      const other = unfit ? plain('Anderen Ordner wählen', async () => {
        S.seen.add(a.id);
        paint();
        await send('auftrag/schliessen', { id: a.id });
        choose();
      }, 'pri') : null;
      return {
        title: a.was === 'wechseln' ? 'Ordner nicht gewechselt' : unfit ? 'Dieser Ordner geht nicht' : 'Das ging nicht', alert: true, card: 'ordner', leave, focus: other || no,
        body: [a.pfad ? p('huge', a.pfad) : null, holder], foot: [no, other],
      };
    },
    prepare() {
      const g = S.data.github, { holder, box } = boxIn();
      if (prepared) box.show(prepared);
      prepared = null;
      const wrap = el('div', { c: 'field' }, [el('label', { t: 'Client ID', a: { for: 'kennung' } }),
        el('input', { a: { id: 'kennung', name: 'kennung', type: 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-describedby': 'kennung-msg' } }),
        el('p', { c: 'msg', a: { id: 'kennung-msg', 'aria-live': 'polite' } })]);
      const field = F.field(wrap, clientRule);
      if (g.kennung) field.input.value = g.kennung;
      const next = working('Weiter', 'pri', '', false);
      const link = g.vorbereiten ? outside('GitHub öffnen', g.vorbereiten) : null;
      const step = (kids) => el('li', {}, [el('div', {}, kids)]);
      const form = el('form', { c: 'stepform', a: { method: 'post', novalidate: '' } }, [el('ol', { c: 'steps' }, [
        step([el('span', { t: 'Öffne GitHub. Das Formular für deine eigene App ist schon ausgefüllt.' }), link]),
        step([el('span', { t: 'Setze dort den Haken bei „Enable Device Flow“ und klicke ganz unten auf „Create GitHub App“. Ist der Name schon vergeben, ändere ihn.' })]),
        step([el('span', { t: 'Kopiere die „Client ID“ der App (nicht die „App ID“) und füge sie hier ein.' }), wrap]),
        step([el('span', { t: 'Danach verbindest du dich mit einem kurzen Code.' })])])]);
      async function submit(e) {
        e.preventDefault();
        if (next.classList.contains('busy')) return;
        if (!field.check()) { field.input.focus(); return; }
        next.classList.add('busy');
        box.clear();
        let r = await send('github/kennung', { kennung: field.value().trim() });
        if (fine(r)) {
          r = await send('github/verbinden');
          if (fine(r)) started(r);
          else box.show(problemOf(r, 'Die Verbindung konnte nicht beginnen'));
        } else if (r.json && r.json.fehler === 'kennung' && r.json.text) field.server(str(r.json.text));
        else box.show(problemOf(r, 'Die Kennung wurde nicht gespeichert'));
        next.classList.remove('busy');
        paint();
        poll();
      }
      form.addEventListener('submit', submit);
      next.setAttribute('type', 'button');
      next.addEventListener('click', submit);
      return {
        title: 'Einmal vorbereiten', card: 'github', leave: drop, focus: g.kennung ? field.input : link || field.input,
        body: [p('', 'Das machst du nur beim ersten Mal. Es dauert etwa 5 Minuten.'), form, holder], foot: [plain('Abbrechen', drop), next],
      };
    },
    code() {
      const a = S.data.github.anmeldung;
      const leave = async () => {
        if (S.data) S.data.github.anmeldung = null;
        ask('');
        paint();
        const r = await send('github/abbrechen');
        if (!fine(r)) tell(problemOf(r, 'Abbrechen hat nicht geklappt'));
        poll();
      };
      const waiting = el('div', { c: 'turns', a: { role: 'status' } }, [
        el('div', { c: 'on' }, [spinner(), el('span', { t: 'Warte auf deine Bestätigung bei GitHub' })]),
        el('div', { a: { 'aria-hidden': 'true' } }, [icon('check'), el('span', { t: 'Bestätigt. Verbinde …' })])]);
      const link = a.adresse ? outside('GitHub öffnen', a.adresse, 'pri') : null;
      const cancel = plain('Abbrechen', leave);
      return {
        title: 'Mit GitHub verbinden', card: 'github', leave, focus: a.stand === 'bestaetigt' ? null : link || cancel,
        update() {
          const now = S.data.github.anmeldung, done = !!now && now.stand === 'bestaetigt';
          [...waiting.children].forEach((c, i) => {
            c.classList.toggle('on', i === Number(done));
            c.setAttribute('aria-hidden', String(i !== Number(done)));
          });
          for (const b of [cancel, link]) if (b) b.classList.toggle('unseen', done);
          if (done && open && [cancel, link, doc.body].includes(doc.activeElement)) open.node.focus({ preventScroll: true });
        },
        body: [
          p('', '1. Merk dir diesen Code oder kopiere ihn.'),
          el('p', { c: 'devcode', t: a.code }),
          F.copyButton(() => a.code, 'Code kopieren'),
          p('', '2. Öffne GitHub, gib den Code ein und bestätige.'),
          waiting,
          a.bis ? p('quiet', 'Der Code gilt bis ' + H.clock(new Date(a.bis)) + ' Uhr.') : null],
        foot: [cancel, link],
      };
    },
    refused() {
      const e = S.data.github.fehler, { holder, box } = boxIn();
      box.show({ head: e.kopf, detail: e.text });
      const gone = async () => {
        S.ghSeen = true;
        paint();
        await send('github/abbrechen');
      };
      const leave = async () => { await gone(); poll(); };
      const once = plain('Noch einmal', async () => {
        await gone();
        if (e.fehler === 'kennung' || e.fehler === 'verfahren') { prepared = { head: e.kopf, detail: e.text }; ask('github'); paint(); poll(); } else connectGithub();
      }, 'pri');
      return { title: 'Die Verbindung hat nicht geklappt', alert: true, card: 'github', leave, focus: once, body: [holder], foot: [plain('Schließen', leave), once] };
    },
    'leave-github'() {
      return confirmLeave('GitHub trennen?', [
        'Die Seite löscht ihren Zugang und holt nichts mehr von GitHub.',
        'Projekte, die nur von GitHub kommen, verschwinden hier. ' + (S.data.ort === 'pc' ? 'Alle Projekte aus deinem Ordner bleiben.' : 'Alle Projekte vom PC bleiben.'),
        'Auf GitHub ändert sich nichts. Neu verbinden kannst du dich jederzeit.',
      ], 'github', 'github/trennen', 'GitHub wurde nicht getrennt');
    },
    'leave-unraid'() {
      return confirmLeave('Verbindung zu Unraid trennen?', [
        'Der PC sendet dann nichts mehr an Unraid.',
        'Unraid behält den letzten Stand. Deine Dateien bleiben, wie sie sind.',
        'Zum Wiederverbinden reicht die Adresse, den PC-Code brauchst du nicht noch einmal.',
      ], 'unraid', 'unraid/trennen', 'Die Verbindung wurde nicht getrennt');
    },
  };

  // ---------- the buttons of the cards ----------
  function act(name, node) {
    if (name === 'set-choose') { if (!node.disabled) choose(); }
    else if (name === 'set-github') connectGithub();
    else if (name === 'set-ask-github') { ask('github-trennen'); paint(); }
    else if (name === 'set-ask-unraid') { if (!node.disabled && !busyWith('trennen')) { ask('unraid-trennen'); paint(); } }
    else if (name === 'set-chose') S.chose = true;
  }

  /** Back from the choice at GitHub: look right away instead of in ten minutes. */
  async function back() {
    if (!S.chose || doc.visibilityState !== 'visible') return;
    S.chose = false;
    S.quickUntil = Date.now() + 20000;
    // refused means it has just looked anyway
    await send('github/abrufen');
    poll();
  }

  // ---------- rules, the same as on the server and never stricter ----------
  function addressRule(value, done) {
    const v = value.trim();
    if (!v) return 'Bitte ausfüllen.';
    // only the beginning of the address so far
    if (/^https?:\/*$/i.test(v)) return done ? 'Die Adresse ist noch nicht vollständig.' : '';
    // read the way the server reads it: slashes at the end off, http:// in front where none is named
    let target = v.replace(/\/+$/, '');
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(target)) target = 'http://' + target;
    let u = null;
    try { u = new URL(target); } catch (e) { u = null; }
    if (u && (u.protocol === 'http:' || u.protocol === 'https:') && !u.username && !u.password && u.pathname === '/' && !u.search && !u.hash
      && /^https?:\/\/(\[[0-9a-f:]+\]|[a-z0-9.-]+)(:[0-9]{1,5})?$/.test(u.origin)) return '';
    if (/\s/.test(v)) return 'Eine Adresse hat keine Leerzeichen.';
    // an IPv6 address whose bracket is still open
    if (!done && /\[[0-9a-f:.]*$/i.test(v)) return '';
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v) && !/^https?:\/\//i.test(v)) return 'Am Anfang steht http://, https:// oder nichts davon.';
    const rest = v.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    if (/[/?#]/.test(rest)) return 'Nur Name oder IP und Port, nichts dahinter.';
    const port = /:(\d+)$/.exec(rest);
    if (port && Number(port[1]) > 65535) return 'Der Port ist eine Zahl bis 65535.';
    if (/^[\d.]+(:\d*)?$/.test(rest) && rest.split(':')[0].split('.').some((n) => Number(n) > 255)) return 'In einer IP-Adresse gehen die Zahlen nur bis 255.';
    return 'Bitte eine Adresse wie 192.0.2.10:8080 eingeben.';
  }
  function codeRule(optional) {
    return (value, done) => {
      const v = value.toUpperCase().replace(/[\s-]/g, '');
      if (!v) return optional() ? '' : 'Bitte ausfüllen.';
      if (/[0189]/.test(v)) return 'Im Code kommen die Ziffern 0, 1, 8 und 9 nicht vor.';
      if (/[^A-Z2-7]/.test(v)) return 'Der Code besteht nur aus Buchstaben und Ziffern.';
      if (v.length > 16) return 'Zu lang: ' + v.length + ' statt 16 Zeichen.';
      return done && v.length < 16 ? 'Noch nicht vollständig: ' + v.length + ' von 16 Zeichen.' : '';
    };
  }
  function clientRule(value, done) {
    const v = value.trim();
    if (!v) return 'Bitte ausfüllen.';
    if (/[^A-Za-z0-9._-]/.test(v)) return 'Nur Buchstaben, Ziffern, Punkt, Binde- und Unterstrich.';
    if (/^[._-]/.test(v)) return 'Am Anfang steht ein Buchstabe oder eine Ziffer.';
    if (v.length > 64) return 'Zu lang: ' + v.length + ' von höchstens 64 Zeichen.';
    if (!done) return '';
    if (/^\d+$/.test(v)) return 'Das ist wohl die „App ID“. Gemeint ist die „Client ID“.';
    return v.length < 10 ? 'Zu kurz: ' + v.length + ' von mindestens 10 Zeichen.' : '';
  }

  return {
    mount(main) {
      if (!whole.isConnected) {
        main.replaceChildren(el('div', { c: 'page' }, [H.pageHead('Einstellungen'), whole]));
        main.setAttribute('aria-busy', String(!S.data && !S.fail));
      }
    },
    start() {
      const at = Number(store.get(SWITCHING));
      if (at && Date.now() - at < SWITCH_MS) S.switching = at;
      dialogs();
      poll();
      addEventListener('focus', back);
    },
    visible() {
      if (doc.visibilityState === 'visible') { back(); poll(); } else schedule();
    },
    notice,
    dismiss,
    act,
  };
};
