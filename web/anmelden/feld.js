// Shared by the sign-in page and the account page: fields that check their rule while one types, the box for an
// answer of the server that went wrong, and the calls to the account service. Lies beside the sign-in page, so that it
// is reachable before anyone is signed in.
window.ProjektFeld = (function () {
  'use strict';
  const doc = document;
  // the mark of this browser that a sign-in exists here; the other pages show the account group by it
  const MARK = 'projektseite-konto';

  function el(tag, cls, text, attrs) {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    for (const [name, value] of Object.entries(attrs || {})) e.setAttribute(name, value);
    return e;
  }

  // ---------- rules ----------
  // a rule answers with a sentence, or '' while the value is fine or merely unfinished; "done" asks for the whole value
  const required = (value) => (value ? '' : 'Bitte ausfüllen.');
  const password = (length) => (value) => {
    if (!value) return 'Bitte ausfüllen.';
    const n = [...value].length;
    return n < length() ? 'Zu kurz: ' + n + ' von mindestens ' + length() + ' Zeichen.' : '';
  };
  const repeat = (first) => (value, done) => {
    if (!value) return 'Bitte ausfüllen.';
    if (!first().startsWith(value)) return 'Die beiden Eingaben sind verschieden.';
    return done && value !== first() ? 'Die Wiederholung ist noch nicht vollständig.' : '';
  };
  const digits = (value, done) => {
    const text = value.replace(/\s/g, '');
    if (!text) return 'Bitte ausfüllen.';
    if (/\D/.test(text) || text.length > 6) return 'Der Code besteht aus 6 Ziffern.';
    return done && text.length < 6 ? 'Der Code hat 6 Ziffern, ' + text.length + ' sind es.' : '';
  };

  /** A field of the page: its input, the line for its message and its rule. An untouched empty field stays calm. */
  function field(wrap, rule) {
    const input = wrap.querySelector('input'), line = wrap.querySelector('.msg');
    let typed = false, asked = false, answer = '';
    function show(done) {
      const text = answer || (typed || asked ? rule(input.value, done || asked) : '');
      if (line.textContent !== text) line.textContent = text;
      input.setAttribute('aria-invalid', text ? 'true' : 'false');
      return !text;
    }
    input.addEventListener('input', () => { typed = true; answer = ''; show(); });
    return {
      input,
      value: () => input.value,
      /** After a submit attempt every problem is marked. */
      check() { asked = true; return show(true); },
      again() { if (typed || asked) show(); },
      /** What the server said about this field; gone with the next keystroke. */
      server(text) { answer = text; show(); },
      reset() { input.value = ''; typed = asked = false; answer = ''; show(); },
    };
  }

  /** The eye inside a password field; it shows the repetition along with it. */
  function eye(wrap, ...along) {
    const button = wrap.querySelector('.eye'), input = wrap.querySelector('input');
    if (!button) return;
    button.addEventListener('click', () => {
      const show = input.type === 'password';
      for (const x of [input, ...along]) x.type = show ? 'text' : 'password';
      button.setAttribute('aria-pressed', String(show));
    });
  }

  // ---------- the server ----------
  /** A call to a service of the page; a POST carries JSON. status 0 means that nothing answered. */
  async function call(url, body, headers, timeout) {
    const init = { cache: 'no-store', credentials: 'same-origin', headers: Object.assign({ Accept: 'application/json' }, headers), signal: AbortSignal.timeout(timeout || 15000) };
    if (body !== undefined) {
      init.method = 'POST';
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    let status = 0, text = '';
    try {
      const res = await fetch(url, init);
      status = res.status;
      text = await res.text();
    } catch (e) {
      return { url, status: 0, json: null, detail: String(e && e.message) };
    }
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
    return { url, status, json: json && typeof json === 'object' ? json : null, detail: '' };
  }
  const said = (r) => String((r.json && r.json.text) || '');
  /** Headline and details for an answer that is not about one field. */
  function failure(r, what) {
    const head = r.status === 0 ? 'Der Server ist nicht erreichbar' : what + ' (Fehler ' + r.status + ')';
    const why = r.status === 0 ? 'Keine Antwort. Läuft der Container, und stimmt die Adresse?' : said(r) || 'Der Server hat keinen Grund genannt. Im Log des Containers steht mehr.';
    const tech = 'Anfrage: ' + r.url + (r.status ? '\nStatus: ' + r.status : '') + (r.json && r.json.fehler ? '\nKennung: ' + r.json.fehler : '') + (r.detail ? '\nMeldung: ' + r.detail : '');
    return { head, detail: why + '\n\n' + tech };
  }

  async function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* the old way below */ }
    }
    const area = el('textarea', 'off-screen', null, { 'aria-hidden': 'true', tabindex: '-1', readonly: '' });
    area.value = text;
    doc.body.append(area);
    area.select();
    let ok = false;
    try { ok = doc.execCommand('copy'); } catch (e) { ok = false; }
    area.remove();
    return ok;
  }
  /** A button that says "Kopiert" for a moment without changing its size. */
  function copyButton(text, label, fallback) {
    const button = el('button', 'btn swap', null, { type: 'button' });
    button.append(el('span', 'l1', label || 'Kopieren'), el('span', 'l2', 'Kopiert', { 'aria-hidden': 'true' }));
    button.addEventListener('click', async () => {
      const ok = await copy(text());
      button.focus({ preventScroll: true });
      if (ok) {
        button.classList.add('done');
        setTimeout(() => button.classList.remove('done'), 1800);
      } else if (fallback) fallback();
    });
    return button;
  }

  /** The box for what went wrong: a short headline, the details behind an arrow, and a button that copies everything. */
  function box(holder, version) {
    const headText = el('span'), pre = el('pre'), details = el('details');
    details.append(el('summary', '', 'Einzelheiten'), pre);
    const head = el('p', 'phead');
    head.append(headText);
    const all = () => [headText.textContent, pre.textContent, 'Version: ' + ((version && version()) || 'unbekannt') + '\nAdresse: ' + location.href + '\nZeit: ' + new Date().toISOString()].join('\n\n');
    const node = el('div', 'problembox', null, { role: 'alert' });
    node.append(head, details, copyButton(all, 'Kopieren', () => { details.open = true; getSelection().selectAllChildren(pre); }));
    return {
      show(problem) {
        headText.textContent = problem.head;
        pre.textContent = problem.detail;
        if (node.parentNode !== holder) { details.open = false; holder.append(node); }
      },
      head(text) { headText.textContent = text; },
      clear() { node.remove(); },
    };
  }

  const marked = () => { try { return localStorage.getItem(MARK) === '1'; } catch (e) { return false; } };
  const mark = (on) => { try { if (on) localStorage.setItem(MARK, '1'); else localStorage.removeItem(MARK); } catch (e) { /* storage refused */ } };

  return { el, required, password, repeat, digits, field, eye, call, said, failure, copy, copyButton, box, marked, mark };
})();
