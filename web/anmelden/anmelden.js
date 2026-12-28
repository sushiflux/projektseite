// The sign-in page: set up the one account, sign in, or give the second factor, as the account service says.
(function () {
  'use strict';
  const F = window.ProjektFeld, doc = document, root = doc.documentElement;
  const $ = (id) => doc.getElementById(id);
  const card = $('card'), form = $('form'), go = $('go'), back = $('back'), reload = $('reload');
  let version = '';
  const box = F.box($('problem'), () => version);
  let step = 'load', length = 12, busy = false, timer = 0, until = 0;

  const wraps = { code: $('f-code'), passwort: $('f-passwort'), wiederholung: $('f-wiederholung'), zweiter: $('f-zweiter') };
  const fields = {
    code: F.field(wraps.code, F.required),
    // signing in asks only for something; the length counts where a password is chosen
    passwort: F.field(wraps.passwort, (value) => (step === 'setup' ? F.password(() => length)(value) : F.required(value))),
    wiederholung: F.field(wraps.wiederholung, F.repeat(() => $('passwort').value)),
    zweiter: F.field(wraps.zweiter, F.required),
  };
  F.eye(wraps.passwort, $('wiederholung'));
  $('passwort').addEventListener('input', () => fields.wiederholung.again());

  const STEPS = {
    load: { title: 'Einen Moment', intro: 'Die Seite wird vorbereitet.', shown: [], button: '' },
    setup: { title: 'Einrichten', intro: 'Den Einrichtungscode findest du im Log des Containers. Danach wählst du dein Passwort.', shown: ['code', 'passwort', 'wiederholung'], button: 'Einrichten' },
    signin: { title: 'Anmelden', intro: '', shown: ['passwort'], button: 'Anmelden' },
    second: { title: 'Zweiter Faktor', intro: 'Gib den Code aus deiner App ein. Ohne Handy geht auch einer der Ersatzcodes.', shown: ['zweiter'], button: 'Bestätigen' },
  };
  function enter(next, intro) {
    step = next;
    const s = STEPS[next];
    $('step').textContent = s.title;
    $('intro').textContent = intro || s.intro;
    $('intro').hidden = !(intro || s.intro);
    for (const [name, wrap] of Object.entries(wraps)) wrap.hidden = !s.shown.includes(name);
    $('passwort').setAttribute('autocomplete', next === 'setup' ? 'new-password' : 'current-password');
    go.hidden = !s.button;
    go.querySelector('.l1').textContent = s.button;
    back.hidden = next !== 'second';
    reload.hidden = true;
    card.setAttribute('aria-busy', next === 'load' ? 'true' : 'false');
    if (s.shown.length) fields[s.shown[0]].input.focus({ preventScroll: true });
  }

  /** Only a path of this site, never another address. */
  function target() {
    const wanted = new URLSearchParams(location.search).get('zurueck') || '';
    if (!/^\/(?![/\\])[^\\\u0000-\u001f]*$/.test(wanted)) return '/';
    const u = new URL(wanted, location.origin);
    if (u.origin !== location.origin || u.pathname.startsWith('//') || /^\/anmelden(\/(index\.html)?)?$/.test(u.pathname)) return '/';
    return u.pathname + u.search + u.hash;
  }
  function leave() {
    F.mark(true);
    location.replace(target());
  }

  async function load() {
    enter('load');
    box.clear();
    const r = await F.call('/_api/konto/stand');
    if (r.status !== 200 || !r.json) {
      $('intro').textContent = 'Die Anmeldung antwortet nicht.';
      card.setAttribute('aria-busy', 'false');
      reload.hidden = false;
      box.show(F.failure(r, 'Der Stand der Anmeldung ist nicht lesbar'));
      return;
    }
    const n = Number(r.json.regeln && r.json.regeln.laenge);
    if (n > 0) length = n;
    if (r.json.angemeldet === true) leave();
    else enter(r.json.eingerichtet === false ? 'setup' : 'signin');
  }

  function working(on) {
    busy = on;
    go.classList.toggle('busy', on);
    go.setAttribute('aria-busy', String(on));
  }
  /** After too many tries: how long it takes, counted down. */
  function wait(seconds, problem) {
    until = Date.now() + seconds * 1000;
    go.setAttribute('aria-disabled', 'true');
    box.show(problem);
    const tick = () => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      if (!left) {
        clearInterval(timer);
        until = 0;
        go.removeAttribute('aria-disabled');
        box.head('Du kannst es wieder versuchen.');
        return;
      }
      box.head('Zu viele Versuche. Neuer Versuch in ' + String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0'));
    };
    clearInterval(timer);
    tick();
    timer = setInterval(tick, 250);
  }

  async function send() {
    if (step === 'setup') {
      const r = await F.call('/_api/konto/einrichten', { code: fields.code.value().trim(), passwort: fields.passwort.value() });
      if (r.status === 204 || r.status === 200) {
        const now = await F.call('/_api/konto/stand');
        if (now.json && now.json.angemeldet === true) leave();
        else {
          fields.passwort.reset();
          enter('signin', 'Eingerichtet. Melde dich jetzt an.');
        }
        return;
      }
      const about = r.json && r.json.fehler;
      const at = about === 'code' ? 'code' : String(about).startsWith('passwort') ? 'passwort' : '';
      if (r.status === 400 && at && F.said(r)) {
        fields[at].server(F.said(r));
        fields[at].input.focus();
      } else if (r.status === 409 && about === 'eingerichtet') {
        fields.passwort.reset();
        enter('signin', 'Das Konto ist schon eingerichtet. Melde dich an.');
      } else if (r.status === 429) wait(Number(r.json && r.json.warten) || 60, F.failure(r, 'Zu viele Versuche'));
      else box.show(F.failure(r, 'Die Einrichtung ist fehlgeschlagen'));
      return;
    }
    const body = { passwort: fields.passwort.value() };
    if (step === 'second') body.zweiter = fields.zweiter.value().trim();
    const r = await F.call('/_api/konto/anmelden', body);
    if (r.status === 204 || r.status === 200) leave();
    else if (r.status === 401 && r.json && r.json.fehler === 'zweiter') {
      if (step === 'second') {
        fields.zweiter.server(F.said(r) || 'Der Code stimmt nicht.');
        fields.zweiter.input.select();
      } else enter('second');
    } else if (r.status === 429) wait(Number(r.json && r.json.warten) || 60, F.failure(r, 'Zu viele Versuche'));
    else box.show(F.failure(r, 'Die Anmeldung ist fehlgeschlagen'));
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy || until || !STEPS[step].button) return;
    const bad = STEPS[step].shown.filter((name) => !fields[name].check());
    if (bad.length) {
      fields[bad[0]].input.focus();
      return;
    }
    box.clear();
    working(true);
    await send();
    working(false);
  });
  back.addEventListener('click', () => {
    fields.zweiter.reset();
    clearInterval(timer);
    until = 0;
    go.removeAttribute('aria-disabled');
    box.clear();
    enter('signin');
  });
  reload.addEventListener('click', () => load());

  const mode = $('mode');
  const label = () => mode.setAttribute('aria-label', root.dataset.m === 'dark' ? 'Helle Ansicht' : 'Dunkle Ansicht');
  mode.addEventListener('click', () => {
    root.dataset.m = root.dataset.m === 'dark' ? 'light' : 'dark';
    doc.cookie = 'clr-mode=' + root.dataset.m + '; path=/; max-age=31536000; SameSite=Strict';
    label();
  });
  label();

  fetch('/anmelden/version.json', { cache: 'no-store' }).then((res) => (res.ok ? res.json() : null)).then((v) => {
    version = String((v && v.version) || '');
    $('version').textContent = version;
  }).catch(() => { /* without a version the line stays empty */ });

  load();
})();
