// The account page: change the password, switch the second factor on or off, sign out. Only a server has it.
(function () {
  'use strict';
  const F = window.ProjektFeld, doc = document;
  const $ = (id) => doc.getElementById(id);
  const pwForm = $('pw-form'), zfForm = $('zf-form'), zfGo = $('zf-go'), zfCancel = $('zf-cancel');
  let length = 12, zf = 'load', zfPassword = '', busy = false, factor = false;

  const fields = {
    alt: F.field($('f-alt'), F.required),
    neu: F.field($('f-neu'), F.password(() => length)),
    wdh: F.field($('f-wdh'), F.repeat(() => $('neu').value)),
    zfpw: F.field($('f-zfpw'), F.required),
    // the app's six digits while setting up; to switch off, a backup code counts as well
    zfcode: F.field($('f-zfcode'), (value, done) => (zf === 'setup' ? F.digits(value, done) : F.required(value))),
    pwcode: F.field($('f-pwcode'), F.required),
  };
  $('neu').addEventListener('input', () => fields.wdh.again());
  const boxes = { pw: F.box($('pw-problem')), zf: F.box($('zf-problem')), out: F.box($('out-problem')) };

  const signIn = () => location.assign('/anmelden/?zurueck=' + encodeURIComponent(location.pathname));
  /** A wrong password or code is said at its field; a session that is over leads to the sign-in page. */
  async function send(url, body, box, at, what) {
    const r = await F.call(url, body);
    if (r.status === 200 || r.status === 204) return r;
    const about = String((r.json && r.json.fehler) || '');
    if (r.status === 401 && about === 'zweiter') at.code.server(F.said(r) || 'Der Code stimmt nicht.');
    else if (r.status === 401 && about === 'anmeldung') at.password.server('Das Passwort passt nicht.');
    // any other 401 means that the session is over, also the plain one of the web server
    else if (r.status === 401) signIn();
    else if (r.status === 400 && about === 'zweiter' && F.said(r)) at.code.server(F.said(r));
    else if (r.status === 400 && about.startsWith('passwort') && F.said(r)) fields.neu.server(F.said(r));
    else if (r.status === 429) box.show(F.failure(r, 'Zu viele Versuche. Bitte warte ' + (Number(r.json && r.json.warten) || 60) + ' Sekunden'));
    else {
      box.show(F.failure(r, what));
      // the state on the server is another one than shown here
      if (r.status === 409 && about === 'abgelaufen') show('off');
      else if (r.status === 409 && about === 'schon') show('on');
    }
    return null;
  }

  // ---------- password ----------
  pwForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const names = factor ? ['alt', 'neu', 'wdh', 'pwcode'] : ['alt', 'neu', 'wdh'];
    const bad = names.filter((n) => !fields[n].check());
    if (bad.length) { fields[bad[0]].input.focus(); return; }
    busy = true;
    boxes.pw.clear();
    $('pw-done').textContent = '';
    const body = { alt: fields.alt.value(), neu: fields.neu.value() };
    if (factor) body.zweiter = fields.pwcode.value().trim();
    const r = await send('/_api/konto/passwort', body, boxes.pw, { password: fields.alt, code: fields.pwcode }, 'Das Passwort wurde nicht geändert');
    busy = false;
    if (!r) return;
    for (const n of names) fields[n].reset();
    $('pw-done').textContent = 'Passwort geändert. Alle anderen Anmeldungen sind beendet.';
  });
  pwForm.addEventListener('input', () => { $('pw-done').textContent = ''; });

  // ---------- second factor ----------
  const STATES = {
    load: { text: 'wird gelesen', go: '', password: false },
    off: { text: 'Aus', go: 'Einrichten', password: true },
    setup: { text: 'Wird eingerichtet', go: 'Einschalten', password: false },
    codes: { text: 'Ein', go: 'Ich habe sie gesichert', password: false },
    on: { text: 'Ein', go: 'Ausschalten', password: true },
  };
  function show(next) {
    zf = next;
    const s = STATES[next];
    $('zf-state').textContent = s.text;
    $('f-zfpw').hidden = !s.password;
    $('zf-setup').hidden = next !== 'setup';
    $('zf-codes').hidden = next !== 'codes';
    zfGo.hidden = !s.go;
    zfGo.querySelector('.l1').textContent = s.go;
    zfCancel.hidden = next !== 'setup';
    fields.zfpw.reset();
    fields.zfcode.reset();
    $('f-zfcode').hidden = next !== 'setup' && next !== 'on';
    $('zfcode-label').textContent = next === 'on' ? 'Code aus deiner App oder ein Ersatzcode' : 'Code aus der App';
    // with a second factor every change of the account asks for its code
    factor = next === 'on' || next === 'codes';
    $('f-pwcode').hidden = !factor;
    fields.pwcode.reset();
    if (next !== 'setup') { $('qr').replaceChildren(); $('secret').textContent = ''; $('secret-copy').replaceChildren(); }
    if (next !== 'codes') { $('codes').replaceChildren(); $('codes-copy').replaceChildren(); }
  }

  /** The QR code as one path, always dark on white with a quiet border. */
  function drawCode(text) {
    const grid = window.ProjektQr(text), n = grid.length + 8, ns = 'http://www.w3.org/2000/svg';
    let d = '';
    grid.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += 'M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z'; }));
    const svg = doc.createElementNS(ns, 'svg'), ground = doc.createElementNS(ns, 'rect'), path = doc.createElementNS(ns, 'path');
    for (const [name, value] of [['viewBox', '0 0 ' + n + ' ' + n], ['role', 'img'], ['aria-label', 'QR-Code für die App'], ['shape-rendering', 'crispEdges']]) svg.setAttribute(name, value);
    for (const [name, value] of [['width', n], ['height', n], ['fill', '#fff']]) ground.setAttribute(name, value);
    path.setAttribute('d', d);
    path.setAttribute('fill', '#000');
    svg.append(ground, path);
    return svg;
  }

  zfForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    if (zf === 'codes') { show('on'); return; }
    const asked = zf === 'setup' ? [fields.zfcode] : zf === 'on' ? [fields.zfpw, fields.zfcode] : [fields.zfpw];
    const wrong = asked.filter((f) => !f.check());
    if (wrong.length) { wrong[0].input.focus(); return; }
    const at = { password: fields.zfpw, code: fields.zfcode };
    busy = true;
    zfGo.classList.add('busy');
    boxes.zf.clear();
    if (zf === 'off') {
      const password = fields.zfpw.value();
      const r = await send('/_api/konto/zweiter/beginnen', { passwort: password }, boxes.zf, at, 'Die Einrichtung konnte nicht beginnen');
      const secret = r && r.json && String(r.json.geheimnis || ''), address = r && r.json && String(r.json.adresse || '');
      if (secret && address) {
        zfPassword = password;
        show('setup');
        // an address too long for the small writer leaves the key to be typed
        try { $('qr').replaceChildren(drawCode(address)); } catch (err) { $('qr').replaceChildren(F.el('p', '', 'Für diese Adresse gibt es hier keinen Code zum Abfotografieren.')); }
        $('secret').textContent = secret.replace(/(.{4})/g, '$1 ').trim();
        $('secret-copy').replaceChildren(F.copyButton(() => secret, 'Schlüssel kopieren'));
        fields.zfcode.input.focus();
      } else if (r) boxes.zf.show(F.failure(r, 'Die Antwort ist unvollständig'));
    } else if (zf === 'setup') {
      const r = await send('/_api/konto/zweiter/bestaetigen', { passwort: zfPassword, zweiter: fields.zfcode.value().replace(/\s/g, '') }, boxes.zf, at, 'Der zweite Faktor wurde nicht eingeschaltet');
      const codes = r && r.json && Array.isArray(r.json.ersatz) ? r.json.ersatz.map(String) : null;
      if (codes) {
        zfPassword = '';
        show('codes');
        $('codes').replaceChildren(...codes.map((c) => F.el('li', '', c)));
        $('codes-copy').replaceChildren(F.copyButton(() => codes.join('\n'), 'Ersatzcodes kopieren'));
      } else if (r) boxes.zf.show(F.failure(r, 'Die Antwort ist unvollständig'));
    } else {
      const r = await send('/_api/konto/zweiter/aus', { passwort: fields.zfpw.value(), zweiter: fields.zfcode.value().trim() }, boxes.zf, at, 'Der zweite Faktor wurde nicht ausgeschaltet');
      if (r) show('off');
    }
    zfGo.classList.remove('busy');
    busy = false;
  });
  zfCancel.addEventListener('click', () => { zfPassword = ''; boxes.zf.clear(); show('off'); });

  // ---------- sign out ----------
  async function signOut(everywhere) {
    boxes.out.clear();
    const r = await F.call('/_api/konto/abmelden', { ueberall: everywhere });
    if (r.status === 204 || r.status === 200 || r.status === 401) {
      F.mark(false);
      location.assign('/anmelden/');
    } else boxes.out.show(F.failure(r, 'Abmelden hat nicht geklappt'));
  }
  $('out').addEventListener('click', () => signOut(false));
  $('out-all').addEventListener('click', () => signOut(true));

  async function load() {
    const r = await F.call('/_api/konto/stand');
    const konto = $('konto');
    konto.setAttribute('aria-busy', 'false');
    if (r.status === 200 && r.json && r.json.angemeldet === false) { signIn(); return; }
    if (r.status !== 200 || !r.json) {
      for (const id of ['pw', 'zf', 'sess']) $(id).hidden = true;
      $('nokonto').hidden = false;
      $('nokonto').textContent = r.status === 404 ? 'Hier gibt es kein Konto. Die Anmeldung hat nur die Version für einen Server.'
        : 'Das Konto ist gerade nicht lesbar' + (r.status ? ' (Fehler ' + r.status + ')' : '') + '. Bitte lade die Seite neu.';
      return;
    }
    const n = Number(r.json.regeln && r.json.regeln.laenge);
    if (n > 0) length = n;
    show(r.json.zweiter === true ? 'on' : 'off');
  }
  load();
})();
