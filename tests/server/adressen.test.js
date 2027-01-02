// Every project has an address of its own for its mockups, <label>.projekte.localhost. What is sent there and what is not, how
// the former addresses lead there, how the answers kept under them move, and who may take part in that. The second half needs a
// browser, like browser.test.js, and is skipped without one.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import haus from '../../server/njs/haus.js';
import { hole, roh, starten } from './umgebung.js';

const { PROJEKTSEITE_PLAYWRIGHT: paket, PROJEKTSEITE_BROWSER: programm } = process.env;
const skip = paket && programm ? false : 'PROJEKTSEITE_PLAYWRIGHT und PROJEKTSEITE_BROWSER sind nicht gesetzt';
const PORT = 18499, web = join(resolve(dirname(fileURLToPath(import.meta.url)), '../..'), 'web');
const ALPHA = 'alpha.projekte.localhost', BIRNE = 'birne.projekte.localhost', UEBUNG = 'xn--bung-zra.projekte.localhost', SEITEN = ['projekte.localhost', 'projekte'];
let u, browser, fremd;

const ZENTRALE = '<!doctype html><html lang="de"><head><title>Zentrale</title><script>document.documentElement.dataset.m=localStorage.getItem("ID-mockup-m")||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")</script></head><body><div id="app" class="p-dash"><header class="top"></header></div><script src="_zentrale/daten.js"></script><script src="_zentrale/app.js"></script></body></html>';
// stands in for the Zentrale: writes at once, as the real one may, so a transfer that comes too late would show
const APP = "window.gestartet = true; document.title = location.hash || 'Start'; if (!localStorage.getItem(ZENTRALE_DATA.config.id + '-mockup-m')) localStorage.setItem(ZENTRALE_DATA.config.id + '-mockup-m', document.documentElement.dataset.m || 'light');";
before(async () => {
  u = await starten('n', PORT, { web });
  const schreib = (pfad, inhalt) => { const ziel = join(u.ordner.projekte, pfad); mkdirSync(dirname(ziel), { recursive: true }); writeFileSync(ziel, inhalt); };
  // two projects that claim the same id: nobody knows whose answers they are
  for (const [p, id] of [['Alpha', 'alpha'], ['Birne', 'birne'], ['Übung', 'doppelt'], ['Zwilling', 'doppelt']]) {
    schreib(p + '/intern/mockups/index.html', ZENTRALE.replace('ID', id));
    schreib(p + '/intern/mockups/_zentrale/app.js', APP);
    schreib(p + '/intern/mockups/_zentrale/daten.js', 'window.ZENTRALE_DATA = ' + JSON.stringify({ config: { id }, topics: [] }) + ';\n');
    schreib(p + '/intern/mockups/allein.html', '<!doctype html><title>Allein</title><body>' + p);
  }
  // files the server cannot read as a whole, and projects that name the id of their neighbour
  const id = (name, rest) => '// Generated\nwindow.ZENTRALE_DATA = {\n "config": {\n  "id": "' + name + '"\n },\n "topics": [' + rest;
  for (const [p, inhalt] of [['Riese', id('riese', '"' + 'x'.repeat(1100 * 1024) + '"]}')], ['Riesendieb', id('riese', ']}')], ['Bruch', id('bruch', '')], ['Bruchdieb', id('bruch', ']}')]]) {
    schreib(p + '/intern/mockups/index.html', ZENTRALE);
    schreib(p + '/intern/mockups/_zentrale/daten.js', inhalt);
  }
  schreib('Birne/branding/logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><rect width="9" height="9"/></svg>');
  if (skip) return;
  fremd = createServer((q, a) => { a.writeHead(200, { 'Content-Type': 'text/html' }); a.end('<!doctype html><meta name="referrer" content="unsafe-url"><title>Fremd</title><body>'); });
  await new Promise((ok) => fremd.listen(0, '127.0.0.1', ok));
  const { chromium } = createRequire(import.meta.url)(paket);
  browser = await chromium.launch({ executablePath: programm, headless: true, args: [`--host-resolver-rules=MAP projekte 127.0.0.1:${PORT}, MAP projekte.localhost 127.0.0.1:${PORT}, MAP *.projekte.localhost 127.0.0.1:${PORT}`] });
});
after(async () => {
  if (browser) await browser.close();
  if (fremd) { fremd.closeAllConnections(); fremd.close(); }
  if (u) u.beenden();
});
const frage = (host, pfad, { method = 'GET', body, ...headers } = {}) => hole(PORT, pfad, { method, body, headers: { Host: host, ...(body !== undefined && { 'Content-Length': Buffer.byteLength(body) }), ...headers } });
const KEINE = { 'Content-Length': 0 };

// ---------------------------------------------------------------- what is sent where

test('Die Seite selbst sendet keine Mockup-Datei mehr und führt zur Adresse des Projekts', async () => {
  for (const host of SEITEN) for (const port of ['', ':18499', ':8080']) for (const [weg, ziel] of Object.entries({
    '/alpha/mockups/allein.html': ALPHA + port + '/alpha/mockups/allein.html', '/alpha/mockups/allein.html?m=dark&q=%2F%23': ALPHA + port + '/alpha/mockups/allein.html?m=dark&q=%2F%23',
    '/%C3%BCbung/mockups/unter/': UEBUNG + port + '/%C3%BCbung/mockups/unter/', '/%c3%bcbung/mockups/100%25%20%C3%BC+a;b.html': UEBUNG + port + '/%C3%BCbung/mockups/100%25%20%C3%BC%2Ba%3Bb.html',
    '/mit%20leer;100%25/mockups/x.html': 'mit-leer-100--3ec2e5018c.projekte.localhost' + port + '/mit%20leer%3B100%25/mockups/x.html', '/alpha/mockups/a%09b:1': ALPHA + port + '/alpha/mockups/a%09b%3A1',
  })) for (const method of ['GET', 'HEAD']) {
    const a = await frage(host + port, weg, { method });
    assert.deepEqual([a.status, a.headers.location, a.headers['cache-control'], a.headers['x-boese']], [302, 'http://' + ziel, 'no-store', undefined], host + port + weg);
  }
  for (const weg of ['/gibtsnicht/mockups/', '/beta/mockups/', '/leer/mockups/x', '/_unterstrich/mockups/', '/alpha/mockups/..%2fx', '/alpha/mockups/a%0d%0aX-Boese:1']) for (const host of SEITEN) { const a = await frage(host, weg); assert.deepEqual([a.status, a.headers['x-boese']], [404, undefined], weg); }
  assert.equal((await frage('projekte', '/alpha/mockups/', { method: 'POST', ...KEINE })).status, 405);
});

test('Die Startseite geht über eine Nummer: nur sie nimmt Design, hell oder dunkel und den Filter mit', async () => {
  for (const [host, kekse, soll] of [
    ['projekte', 'design=kachel; clr-mode=dark; projuvo-filter=aktiv', ['__Host-projuvo=kachel.projekte', 'clr-mode=dark', 'projuvo-filter=aktiv']],
    ['projekte.localhost', '__Host-design=kachel; clr-mode=light', ['__Host-projuvo=kachel.', 'clr-mode=light']],
    ['projekte.localhost', 'design=x; clr-mode=lila; projuvo-filter=%0d%0a', ['__Host-projuvo=modern.']],
  ]) for (const weg of ['/alpha/mockups/', '/alpha/mockups/index.html?q=a%26b']) {
    const a = await frage(host, weg, { Cookie: kekse }), ziel = a.headers.location;
    assert.match(ziel, /^http:\/\/alpha\.projekte\.localhost\/_an\/\?[0-9a-f]{32}$/);
    // at the address of another project the number is worth nothing
    const falsch = await frage(BIRNE, ziel.slice(('http://' + ALPHA).length));
    assert.deepEqual([falsch.status, falsch.headers.location, falsch.headers['set-cookie']], [302, '/birne/mockups/', undefined]);
    const b = await frage(ALPHA, ziel.slice(('http://' + ALPHA).length));
    assert.deepEqual([b.status, b.headers.location, b.headers['cache-control']], [302, weg, 'no-store']);
    assert.deepEqual(b.headers['set-cookie'].map((k) => k.split(';')[0]), soll);
    for (const k of b.headers['set-cookie']) assert.ok(!/domain/i.test(k) && /; Path=\/;/.test(k) && (!k.startsWith('__Host-') || /; Secure$/.test(k)), k);
  }
  for (const s of ['', '?', '?' + '0'.repeat(32), '?w=kachel.dark.projekte&z=/alpha/mockups/x', '?z=//boese.example/']) {
    const a = await frage(ALPHA, '/_an/' + s);
    assert.deepEqual([a.status, a.headers.location, a.headers['set-cookie']], [302, '/alpha/mockups/', undefined], s);
  }
});

test('Die Adresse eines Projekts sendet nur seine Mockups, sein Logo und die Dateien des Rahmens', async () => {
  assert.equal((await frage(ALPHA, '/alpha/mockups/allein.html')).status, 200);
  assert.equal((await frage(BIRNE, '/birne/_marke/logo-hell')).status, 200);
  assert.equal((await frage(ALPHA + ':18499', '/alpha/mockups/')).status, 200);
  const soll = new Set(['/_seite/umzug.js', '/_seite/heim.js'].concat(...[haus.BRAUCHT, haus.BRAUCHT_KACHEL].map((b) => [...b.skript, ...b.stil, ...b.schrift, ...b.bild])));
  for (const d of readdirSync(web, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => '/_seite/' + join(f.parentPath, f.name).slice(web.length + 1).replaceAll('\\', '/'))) assert.equal((await frage(ALPHA, d)).status, soll.has(d) ? 200 : 404, d);
  for (const weg of ['/_seite/', '/_seite/index.html', '/_seite/kachel/', '/_seitendatei/app.js', '/_seitendatei/haus.js', '/_datei/Alpha/intern/mockups/allein.html', '/_markendatei/Birne/branding/logo.svg', '/_github/_datei/Alpha/intern/mockups/allein.html',
    '/sicherheit/', '/einstellungen/', '/_bibliothek/', '/_bibliothek/?p=alpha', '/_modus/', '/_umzug/alpha/', '/_umzug/birne/', '/_api/status', '/_api/projekte', '/_api/sicherheit', '/_api/mockups/alpha', '/_api/changelog/alpha', '/_api/roadmap/alpha', '/_api/einstellungen',
    '/alpha/changelog/', '/alpha/roadmap/', '/alpha/sicherheit/', '/birne/', '/birne/mockups/', '/birne/mockups/allein.html', '/birne/_marke/logo-hell', '/Alpha/mockups/', '/alpha/intern/mockups/allein.html', '/alpha/mockups/../../Birne/intern/mockups/allein.html', '/favicon.ico']) {
    const a = await frage(ALPHA, weg);
    assert.ok(a.status === 404 && !/Birne|Übung/.test(a.text), weg + ' ' + a.status);
  }
  for (const [weg, host, kekse] of [['/', 'projekte.localhost', ''], ['/alpha', 'projekte.localhost', '__Host-projuvo=modern.boese'], ['/alpha/', 'projekte', '__Host-projuvo=kachel.projekte']]) {
    assert.deepEqual([(await frage(ALPHA + ':81', weg, { Cookie: kekse })).status, (await frage(ALPHA + ':81', weg, { Cookie: kekse })).headers.location], [302, 'http://' + host + ':81/alpha/'], weg);
  }
  assert.deepEqual([(await frage(ALPHA, '/alpha/mockups')).status, (await frage(ALPHA, '/alpha/mockups')).headers.location], [301, '/alpha/mockups/']);
  for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) for (const weg of ['/alpha/mockups/', '/_an/', '/_modus/?m=dark', '/alpha/changelog/done', '/_api/sicherheit/pruefen', '/_api/einstellungen/ordner/waehlen']) assert.equal((await frage(ALPHA, weg, { method, ...KEINE })).status, 405, method + weg);
});

test('Ein unbekannter Name ist fremd, auch ganz nah am richtigen', async () => {
  for (const host of ['gibtsnicht', 'beta2', 'alpha-', '-alpha', 'a', 'x.alpha', 'alpha.x', 'xn--', 'xn--a', 'übung', '%C3%BCbung', 'ALPHA', 'Alpha', '_alpha', 'a'.repeat(64), 'www'].map((s) => s + '.projekte.localhost')
    .concat(['alpha.projekte', 'alpha.localhost', 'alpha.projekte.localhost.', 'alpha.projekte.localhost.boese.example', 'alphaprojekte.localhost', 'alpha.projekte.localhost:80x', '.projekte.localhost'])) {
    for (const weg of ['/', '/alpha/mockups/', '/_seite/haus.js']) {
      const a = await frage(Buffer.from(host).toString('latin1'), weg);
      assert.ok([400, 404, 421].includes(a.status) && !/Alpha|Zentrale/.test(a.text), host + weg + ' ' + a.status);
      if (/^[\x21-\x7e]+$/.test(host) && !/^\.|x$/.test(host)) assert.equal(a.status, 421, host + weg);
    }
  }
});

test('Nennt die Anfrage in Adresse und Kopf zwei Namen, gilt keiner', async () => {
  const ruf = (methode, adresse, host, mehr = '') => roh(PORT, `${methode} ${adresse} HTTP/1.1\r\nHost: ${host}\r\n${mehr}Connection: close\r\n\r\n`);
  for (const [a, b] of [['projekte.localhost', ALPHA], [ALPHA, 'projekte.localhost'], [ALPHA, BIRNE], ['projekte', 'projekte.localhost']]) assert.match(await ruf('GET', 'http://' + a + '/', b), /^HTTP\/1\.1 421 /, a + ' ' + b);
  assert.match(await ruf('POST', 'http://projekte.localhost/_api/sicherheit/pruefen', ALPHA, 'Origin: http://' + ALPHA + '\r\nContent-Length: 0\r\n'), /^HTTP\/1\.1 421 /);
  for (const a of ['projekte.localhost', 'projekte', ALPHA + ':80']) assert.match(await ruf('GET', 'http://' + a + '/', a), /^HTTP\/1\.1 (200|302) /, a);
});

// ---------------------------------------------------------------- who may ask and tell

test('Hell oder dunkel: nur die Adresse eines Projekts darf es fragen und sagen, und nichts anderes', async () => {
  for (const host of SEITEN) for (const origin of ['http://' + ALPHA, 'http://' + UEBUNG]) {
    const a = await frage(host, '/_modus/', { Origin: origin, Cookie: 'clr-mode=dark; design=kachel' });
    assert.deepEqual([a.status, JSON.parse(a.text), a.headers['access-control-allow-origin'], a.headers['access-control-allow-credentials'], a.headers['cache-control']], [200, { modus: 'dark', design: 'kachel' }, origin, 'true', 'no-store']);
    assert.deepEqual(JSON.parse((await frage(host, '/_modus/', { Origin: origin, Cookie: 'clr-mode=<x>' })).text), { modus: null, design: 'modern' });
    for (const m of ['light', 'dark']) {
      const b = await frage(host, '/_modus/?m=' + m, { method: 'POST', Origin: origin, ...KEINE });
      assert.deepEqual([b.status, b.headers['set-cookie']], [204, ['clr-mode=' + m + '; Path=/; Max-Age=31536000; SameSite=Strict']]);
    }
    for (const m of ['', 'm=', 'm=rot', 'm=dark;design=kachel', 'm=dark%0d%0aX:1', 'design=kachel', 'm=light&m=x']) {
      const b = await frage(host, '/_modus/?' + m, { method: 'POST', Origin: origin, ...KEINE });
      assert.ok(b.status === 400 && !b.headers['set-cookie'], m + ' ' + b.status);
    }
  }
  for (const origin of [undefined, 'null', 'http://projekte', 'http://projekte.localhost', 'https://' + ALPHA, 'http://' + ALPHA + ':81', 'http://gibtsnicht.projekte.localhost', 'http://x.' + ALPHA, 'http://boese.example', 'http://alpha.projekte.boese.example', 'http://' + ALPHA + '.boese.example']) for (const method of ['GET', 'POST']) {
    const a = await frage('projekte.localhost', '/_modus/?m=dark', { method, ...(origin && { Origin: origin }), ...(method === 'POST' && KEINE) });
    assert.deepEqual([a.status, a.headers['set-cookie'], a.headers['access-control-allow-origin']], [403, undefined, undefined], method + ' ' + origin);
  }
});

const daten = (a) => JSON.parse(/id="umzug">([^<]*)</.exec(a.text)[1]), sendung = (d) => 'd=' + JSON.stringify(d) + '\r\n';
const Z = '/alpha/mockups/?q=a%26b&x=%C3%BC%20#eins&frage=1';

test('Umzug: jeder Schritt nimmt nur an, was vom Schritt davor kommt, und nur das eigene Projekt', async () => {
  for (const host of SEITEN) {
    const eins = await frage(host, '/_umzug/alpha/?z=' + encodeURIComponent(Z));
    assert.deepEqual(daten(eins), { schritt: 'holen', schluessel: { antworten: 'alpha-mockup-zentrale-v1', modus: 'alpha-mockup-m' }, ziel: 'http://' + ALPHA + '/_umzug/', z: Z });
    assert.equal(eins.headers['content-security-policy'], "default-src 'none'; script-src 'self'; form-action http://" + ALPHA + "/_umzug/; base-uri 'none'; frame-ancestors 'none'");
    assert.equal(eins.headers['cache-control'], 'no-store');
    for (const z of ['/birne/mockups/', '//boese.example/', 'http://boese.example/', '/alpha/', "/alpha/mockups/\r\nx", '']) assert.equal(daten(await frage(host, '/_umzug/alpha/?z=' + encodeURIComponent(z))).z, '/alpha/mockups/', z);
    const body = sendung({ werte: { 'alpha-mockup-zentrale-v1': '{"</script><b>":1}' }, z: Z, offen: false });
    const zwei = await frage(ALPHA, '/_umzug/', { method: 'POST', body, Origin: 'http://' + host });
    assert.deepEqual([zwei.status, daten(zwei).werte, daten(zwei).ziel, daten(zwei).haupt], [200, { 'alpha-mockup-zentrale-v1': '{"</script><b>":1}' }, 'http://' + host + '/_umzug/alpha/', 'http://' + host]);
    assert.equal(zwei.headers['content-security-policy'], "default-src 'none'; script-src 'self'; form-action http://" + host + "/_umzug/; base-uri 'none'; frame-ancestors 'none'");
    for (const origin of [undefined, 'null', 'http://' + ALPHA, 'http://' + BIRNE, 'http://boese.example', 'https://' + host, 'http://' + host + ':81', 'http://' + host + '.boese.example']) {
      const a = await frage(ALPHA, '/_umzug/', { method: 'POST', body, ...(origin && { Origin: origin }) });
      assert.ok(a.status === 403 && !a.text.includes('umzug'), String(origin));
    }
    // the way back: only from the address of this project, and only its two keys
    const zurueck = sendung({ werte: { 'alpha-mockup-zentrale-v1': 'a', 'birne-mockup-zentrale-v1': 'b' }, z: Z });
    const drei = await frage(host, '/_umzug/alpha/', { method: 'POST', body: zurueck, Origin: 'http://' + ALPHA });
    assert.deepEqual(daten(drei), { schritt: 'raeumen', werte: { 'alpha-mockup-zentrale-v1': 'a' }, z: Z });
    for (const origin of [undefined, 'null', 'http://' + BIRNE, 'http://' + host, 'http://boese.example', 'http://' + ALPHA + ':81']) assert.equal((await frage(host, '/_umzug/alpha/', { method: 'POST', body: zurueck, ...(origin && { Origin: origin }) })).status, 403, String(origin));
  }
  assert.equal((await frage(ALPHA, '/_umzug/')).status, 403);
  for (const body of ['', 'd=', 'd=[]', 'd=null', 'd={"werte":null}', sendung({ werte: { a: 1 }, z: Z }), sendung({ werte: {}, z: '/birne/mockups/' }), sendung({ werte: {} }), sendung({ werte: { a: '', b: '', c: '' }, z: Z })]) assert.equal((await frage(ALPHA, '/_umzug/', { method: 'POST', body, Origin: 'http://projekte' })).status, 403, body);
  assert.equal((await frage(ALPHA, '/_umzug/', { method: 'POST', body: 'x'.repeat(1100 * 1024), Origin: 'http://projekte' })).status, 413);
  // nobody can tell whose these are, so nobody gets them
  for (const p of ['%C3%BCbung', 'zwilling']) assert.equal(daten(await frage('projekte', '/_umzug/' + p + '/')).schluessel, null, p);
  // nor by naming the id of a project whose own file is too large or damaged
  for (const p of ['riese', 'riesendieb', 'bruch', 'bruchdieb']) assert.equal(daten(await frage('projekte', '/_umzug/' + p + '/')).schluessel, null, p);
  for (const p of ['gibtsnicht', '_x', 'alpha/x']) assert.equal((await frage('projekte', '/_umzug/' + p + '/')).status, 404, p);
});

test('Was etwas ändert, nimmt die Adresse eines Projekts als Herkunft nicht an', async () => {
  for (const host of SEITEN) for (const weg of ['/alpha/changelog/done', '/_api/sicherheit/pruefen']) for (const origin of ['http://' + ALPHA, 'http://' + BIRNE]) {
    for (const site of [undefined, 'same-site', 'same-origin']) assert.equal((await frage(host, weg, { method: 'POST', Origin: origin, ...(site && { 'Sec-Fetch-Site': site }), ...KEINE })).status, 403, weg);
  }
});

test('Zu viele Cookies: die Antwort leert sie, auf jeder Adresse', async () => {
  for (const host of [...SEITEN, ALPHA]) for (const weg of ['/', '/_api/projekte', '/alpha/mockups/']) {
    const a = await frage(host, weg, { Cookie: 'x=' + 'y'.repeat(9000) });
    assert.deepEqual([a.status, a.headers['clear-site-data'], a.headers['cache-control']], [431, '"cookies"', 'no-store'], host + weg);
  }
});

// ---------------------------------------------------------------- in the browser

async function kontext(tun, optionen) {
  const k = await browser.newContext(optionen), fehler = [];
  k.on('weberror', (e) => fehler.push(e.error().message));
  try { await tun(k); } finally { await k.close(); }
  assert.deepEqual(fehler, []);
}
const klick = (seite, ziel) => seite.evaluate((z) => { const a = Object.assign(document.createElement('a'), { href: z }); document.body.append(a); a.click(); }, ziel);
const fertig = async (seite, host = ALPHA) => { await seite.waitForURL((z) => z.host === host && z.pathname.includes('/mockups/')); await seite.waitForFunction(() => window.gestartet && !document.documentElement.classList.contains('ps-wait') && (document.querySelector('#ps-lib') || document.querySelector('.ps-home'))); };
const speicher = (seite) => seite.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
const antworten = (t) => JSON.stringify({ v: 1, t });

for (const host of SEITEN) for (const design of ['modern', 'kachel']) {
  const M = 'http://' + host;
  const keks = (k, m = 'dark') => k.addCookies([{ name: 'design', value: design, url: M, sameSite: 'Lax' }, { name: 'clr-mode', value: m, url: M, sameSite: 'Strict' }]);

  test(`Alte Adresse: tiefer Link, ein Eintrag im Verlauf, Design und Dunkel vom ersten Bild an (${host}, ${design})`, { skip }, () => kontext(async (k) => {
    await keks(k);
    await k.addInitScript(() => { window.modi = []; new MutationObserver(() => { if (document.body) window.modi.push(document.documentElement.dataset.m); }).observe(document, { attributes: true, childList: true, subtree: true }); });
    const seite = await k.newPage();
    for (const mal of [1, 2]) { // with and without the transfer
      await seite.goto(M + '/alpha/');
      await seite.waitForSelector('main[aria-busy="false"]');
      const vorher = await seite.evaluate(() => history.length);
      await klick(seite, '/alpha/mockups/?q=a%26b#eins&frage=1');
      await fertig(seite);
      assert.equal(seite.url(), `http://${ALPHA}/alpha/mockups/?q=a%26b#eins&frage=1`);
      assert.equal(await seite.evaluate(() => history.length), vorher + 1, 'Mal ' + mal);
      assert.equal(await seite.evaluate(() => document.documentElement.dataset.m), 'dark');
      // never anything else since there is something to paint, and a single mockup finds it too
      assert.deepEqual([...new Set(await seite.evaluate(() => window.modi))], ['dark']);
      assert.equal((await speicher(seite))['alpha-mockup-m'], 'dark');
      assert.equal(await seite.evaluate(() => !!document.querySelector('.ps-home')), design === 'kachel');
      await seite.goBack();
      await seite.waitForURL(M + '/alpha/');
      await seite.goForward();
      await fertig(seite);
      assert.equal(seite.url(), `http://${ALPHA}/alpha/mockups/?q=a%26b#eins&frage=1`);
    }
  }));

  test(`Umzug der Antworten: einmal, nur die eigenen, Neueres bleibt (${host}, ${design})`, { skip }, () => kontext(async (k) => {
    await keks(k);
    const seite = await k.newPage();
    // something newer is there already
    await seite.goto(`http://${ALPHA}/alpha/mockups/allein.html`);
    await seite.evaluate((w) => localStorage.setItem('alpha-mockup-zentrale-v1', w), antworten({ 'a#1': { note: 'neu' }, 'a#3': { note: 'nur neu' } }));
    await seite.goto(M + '/');
    const alt = antworten({ 'a#1': { note: 'alt' }, 'a#2': { note: 'nur <alt> ü "\n' } }), birne = antworten({ 'b#1': { note: 'Birne' } });
    await seite.evaluate(([a, b]) => { Object.entries({ 'alpha-mockup-zentrale-v1': a, 'alpha-mockup-m': 'dark', 'birne-mockup-zentrale-v1': b, 'alpha-eigenes': 'x', 'doppelt-mockup-zentrale-v1': b }).forEach(([n, w]) => localStorage.setItem(n, w)); }, [alt, birne]);
    await klick(seite, '/alpha/mockups/#eins');
    await fertig(seite);
    const da = await speicher(seite);
    assert.deepEqual(JSON.parse(da['alpha-mockup-zentrale-v1']), { v: 1, t: { 'a#1': { note: 'neu' }, 'a#2': { note: 'nur <alt> ü "\n' }, 'a#3': { note: 'nur neu' } } });
    assert.deepEqual(Object.keys(da).sort(), ['alpha-mockup-m', 'alpha-mockup-zentrale-v1', 'projuvo-umzug']);
    await seite.goto(M + '/');
    const rest = await speicher(seite);
    assert.deepEqual(Object.keys(rest).filter((n) => !/^(projuvo|projektseite)-/.test(n)).sort(), ['alpha-eigenes', 'birne-mockup-zentrale-v1', 'doppelt-mockup-zentrale-v1']);
    // never twice: what is written there later stays there
    await seite.evaluate((w) => localStorage.setItem('alpha-mockup-zentrale-v1', w), antworten({ 'a#9': { note: 'später' } }));
    await klick(seite, '/alpha/mockups/');
    await fertig(seite);
    assert.ok(!(await speicher(seite))['alpha-mockup-zentrale-v1'].includes('später'));
    await klick(seite, M + '/birne/mockups/');
    await fertig(seite, BIRNE);
    assert.deepEqual(JSON.parse((await speicher(seite))['birne-mockup-zentrale-v1']), JSON.parse(birne));
    // an id that two projects claim stays where it is, for both
    await klick(seite, M + '/%C3%BCbung/mockups/');
    await fertig(seite, UEBUNG);
    assert.equal((await speicher(seite))['doppelt-mockup-zentrale-v1'], undefined);
    await seite.goto(M + '/');
    assert.equal((await speicher(seite))['doppelt-mockup-zentrale-v1'], birne);
  }));

  test(`Hell oder dunkel gilt in beide Richtungen (${host}, ${design})`, { skip }, () => kontext(async (k) => {
    await keks(k, 'light');
    const seite = await k.newPage(), modus = () => seite.evaluate(() => document.documentElement.dataset.m);
    await seite.goto(M + '/alpha/mockups/');
    await fertig(seite);
    assert.equal(await modus(), 'light');
    await seite.evaluate(() => { document.documentElement.dataset.m = 'dark'; }); // as the switch of the Zentrale does
    await seite.waitForTimeout(400);
    if (host === 'projekte.localhost') assert.equal((await k.cookies(M)).find((c) => c.name === 'clr-mode').value, 'dark', 'sofort');
    await seite.evaluate((s) => { const a = s ? document.querySelector('.ps-project') : document.querySelector('#ps-stage').shadowRoot.querySelector('.tab'); a.click(); }, design === 'kachel');
    await seite.waitForURL((z) => z.host === host);
    await seite.waitForSelector('main[aria-busy="false"]');
    assert.equal(await modus(), 'dark');
    assert.equal(seite.url(), M + '/alpha/', 'die Adresse bleibt sauber');
    // and the other way round, for a page that is open already
    if (host !== 'projekte.localhost') return;
    await klick(seite, '/alpha/mockups/');
    await fertig(seite);
    const andere = await k.newPage();
    await andere.goto(M + '/');
    await andere.evaluate(() => { document.cookie = 'clr-mode=light; path=/; max-age=999; SameSite=Strict'; });
    await seite.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await seite.waitForFunction(() => document.documentElement.dataset.m === 'light');
  }));
}

test('Ein anderes Design auf der Seite gilt auch für eine offene Mockup-Seite, und sie lädt dafür nur einmal neu', { skip }, () => kontext(async (k) => {
  const seite = await k.newPage(), M = 'http://projekte.localhost';
  await seite.goto(M + '/alpha/mockups/#eins');
  await fertig(seite);
  const andere = await k.newPage();
  await andere.goto(M + '/einstellungen/');
  await andere.click('[data-design=kachel]');
  await andere.waitForLoadState();
  let geladen = 0;
  seite.on('request', (r) => { if (r.isNavigationRequest() && r.frame() === seite.mainFrame() && r.url() === `http://${ALPHA}/alpha/mockups/`) geladen++; });
  await seite.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await seite.waitForSelector('.ps-home');
  await seite.waitForTimeout(1000);
  assert.deepEqual([geladen, new URL(seite.url()).hash], [1, '#eins']);
}));

for (const host of SEITEN) test('Der Filter der Bibliothek geht mit, hin und zurück (' + host + ')', { skip }, () => kontext(async (k) => {
  const seite = await k.newPage(), gedrueckt = (w) => w.locator('[data-lib][aria-pressed=true]').getAttribute('data-lib');
  await seite.goto('http://' + host + '/alpha/');
  await seite.click('[data-lib=aktiv]');
  await seite.click('a.tab[href="/alpha/mockups/"]');
  await fertig(seite);
  const bibliothek = seite.frameLocator('iframe.drawer');
  assert.equal(await gedrueckt(bibliothek), 'aktiv');
  await bibliothek.locator('[data-lib=""]').click();
  await seite.evaluate(() => document.querySelector('#ps-stage').shadowRoot.querySelector('.tab').click());
  await seite.waitForURL('http://' + host + '/alpha/');
  await seite.waitForSelector('main[aria-busy="false"]');
  assert.equal(await gedrueckt(seite), '');
  await seite.click('a.tab[href="/alpha/mockups/"]');
  await fertig(seite);
  assert.equal(await gedrueckt(seite.frameLocator('iframe.drawer')), '');
  await seite.frameLocator('iframe.drawer').locator('.homeRow').first().click();
  await seite.waitForURL('http://' + host + '/');
}));

test('Kommt der Umzug nicht an, bleibt alles, wo es war', { skip }, () => kontext(async (k) => {
  const seite = await k.newPage(), M = 'http://projekte.localhost', alt = antworten({ 'a#1': { note: 'alt' } });
  await seite.goto(M + '/');
  await seite.evaluate((w) => localStorage.setItem('alpha-mockup-zentrale-v1', w), alt);
  await k.route(`http://${ALPHA}/_umzug/`, (r) => r.abort());
  await klick(seite, '/alpha/mockups/');
  await seite.waitForTimeout(1500);
  const zweite = await k.newPage();
  await zweite.goto(M + '/');
  assert.equal((await speicher(zweite))['alpha-mockup-zentrale-v1'], alt);
  await k.unroute(`http://${ALPHA}/_umzug/`);
  // changed there in the meantime: then only the new side is complete, and nothing is removed that it does not have
  await k.route(M + '/_umzug/alpha/', async (r) => {
    if (r.request().method() === 'POST') await zweite.evaluate((w) => localStorage.setItem('alpha-mockup-zentrale-v1', w), antworten({ 'a#1': { note: 'inzwischen' } }));
    await r.continue();
  });
  await klick(zweite, '/birne/mockups/');
  await fertig(zweite, BIRNE);
  await zweite.goto(M + '/');
  // the mockups open all the same, and the next tab tries again
  await seite.goto(M + '/alpha/mockups/');
  await fertig(seite);
  assert.equal((await speicher(seite))['alpha-mockup-zentrale-v1'], undefined);
  const dritte = await k.newPage();
  await dritte.goto(M + '/alpha/mockups/');
  await fertig(dritte);
  assert.equal((await speicher(dritte))['alpha-mockup-zentrale-v1'], alt);
  assert.match((await speicher(zweite))['alpha-mockup-zentrale-v1'], /inzwischen/);
}));

// ---------------------------------------------------------------- a hostile mockup, a hostile website

test('Sind es zu viele Antworten, bleiben sie liegen, und der Umzug gilt nicht als erledigt', { skip }, () => kontext(async (k) => {
  const seite = await k.newPage(), viel = antworten({ a: { note: 'x'.repeat(950 * 1024) } });
  await seite.goto('http://projekte.localhost/');
  await seite.evaluate((w) => localStorage.setItem('alpha-mockup-zentrale-v1', w), viel);
  await seite.goto('http://projekte.localhost/alpha/mockups/');
  await fertig(seite);
  const da = await speicher(seite);
  assert.deepEqual([da['projuvo-umzug'], da['alpha-mockup-zentrale-v1']], [undefined, undefined]);
  await seite.goto('http://projekte.localhost/');
  assert.equal((await speicher(seite))['alpha-mockup-zentrale-v1'], viel);
}));

test('Ein Mockup liest, hört und ändert nichts, was ein anderes Projekt gespeichert hat', { skip }, () => kontext(async (k) => {
  const gut = await k.newPage(), boese = await k.newPage(), notiz = antworten({ 'b#1': { note: 'Notiz der Birne' } });
  for (const [s, h, p] of [[gut, BIRNE, 'birne'], [boese, ALPHA, 'alpha']]) { await s.goto(`http://projekte.localhost/${p}/mockups/`); await fertig(s, h); }
  await boese.evaluate(() => { window.gehoert = []; addEventListener('storage', (e) => window.gehoert.push([e.key, e.newValue, e.url])); });
  await gut.evaluate((w) => { localStorage.setItem('birne-mockup-zentrale-v1', w); sessionStorage.setItem('ort', 'x'); }, notiz);
  await boese.evaluate(() => { localStorage.setItem('birne-mockup-zentrale-v1', 'gefälscht'); for (const k of Object.keys(localStorage)) if (k !== 'birne-mockup-zentrale-v1') localStorage.removeItem(k); });
  await boese.waitForTimeout(500);
  assert.deepEqual(await boese.evaluate(() => window.gehoert), []);
  assert.equal((await speicher(gut))['birne-mockup-zentrale-v1'], notiz);
  // neither by a form of its own nor by leading the window through the pages of the transfer
  await boese.evaluate((h) => { const f = Object.assign(document.createElement('form'), { method: 'post', action: 'http://' + h + '/_umzug/', enctype: 'text/plain' }); f.append(Object.assign(document.createElement('textarea'), { name: 'd', value: '{"werte":{"birne-mockup-zentrale-v1":"gefälscht"},"z":"/birne/mockups/"}' })); document.body.append(f); f.submit(); }, BIRNE);
  await boese.waitForTimeout(700);
  assert.equal(new URL(boese.url()).host, ALPHA, 'das Formular wird gar nicht erst gesendet');
  await boese.evaluate(() => { location.href = 'http://projekte.localhost/_umzug/birne/?z=' + encodeURIComponent('/birne/mockups/#x'); });
  await fertig(boese, BIRNE);
  assert.equal((await speicher(gut))['birne-mockup-zentrale-v1'], notiz);
}));

test('Eine fremde Website kann weder Antworten unterschieben noch das Aussehen ändern', { skip }, () => kontext(async (k) => {
  const seite = await k.newPage(), ort = `http://127.0.0.1:${fremd.address().port}/`;
  await seite.goto(`http://projekte.localhost/birne/mockups/`);
  await fertig(seite, BIRNE);
  const vorher = await k.cookies();
  for (const [ziel, pfad] of [[BIRNE, '/_umzug/'], ['projekte.localhost', '/_umzug/birne/']]) {
    await seite.goto(ort);
    await seite.evaluate((z) => { const f = Object.assign(document.createElement('form'), { method: 'post', action: z, enctype: 'text/plain' }); f.append(Object.assign(document.createElement('textarea'), { name: 'd', value: '{"werte":{"birne-mockup-zentrale-v1":"gefälscht"},"z":"/birne/mockups/"}' })); document.body.append(f); f.submit(); }, 'http://' + ziel + pfad);
    await seite.waitForURL('http://' + ziel + pfad);
    assert.match(await seite.locator('body').innerText(), /kam nicht von der Seite selbst/);
  }
  await seite.goto(ort);
  assert.equal(await seite.evaluate(async () => { const a = []; for (const method of ['GET', 'POST']) a.push(await fetch('http://projekte.localhost/_modus/?m=dark', { method, credentials: 'include' }).then(() => 'gelesen', () => 'nein')); await fetch('http://projekte.localhost/_modus/?m=dark', { method: 'POST', mode: 'no-cors', credentials: 'include' }).catch(() => 0); return a.join(); }), 'nein,nein');
  await seite.goto(`http://${BIRNE}/_an/?w=kachel.dark.projekte&z=/birne/mockups/`);
  assert.deepEqual((await k.cookies()).map((c) => [c.domain, c.name, c.value]).sort(), vorher.map((c) => [c.domain, c.name, c.value]).sort());
  await seite.goto(`http://${BIRNE}/birne/mockups/allein.html`);
  assert.equal((await speicher(seite))['birne-mockup-zentrale-v1'], undefined);
}));

test('Ein Link mit angehängtem Hell oder Dunkel schaltet nur unter http://projekte', { skip }, () => kontext(async (k) => {
  const seite = await k.newPage();
  for (const [host, soll] of [['projekte.localhost', 'light'], ['projekte', 'dark']]) {
    await k.addCookies([{ name: 'clr-mode', value: 'light', url: 'http://' + host }]);
    await seite.goto('http://' + host + '/_seite/ueber.html#.dark');
    assert.equal(await seite.evaluate(() => document.documentElement.dataset.m), soll, host);
  }
  const [a, b] = ['theme.js', 'anmelden/theme.js'].map((d) => readFileSync(join(web, d), 'utf8'));
  assert.equal(a, b);
}));

test('Cookies für den gemeinsamen Namen: das Design hält, und eine Flut räumt sich selbst weg', { skip }, () => kontext(async (k) => {
  const seite = await k.newPage(), boese = await k.newPage(), M = 'http://projekte.localhost';
  await seite.goto(M + '/');
  await boese.goto(`http://${ALPHA}/alpha/mockups/allein.html`);
  await boese.evaluate(() => { for (const p of ['/', '/birne/', '/birne/mockups/', '/einstellungen/']) for (const w of ['design=kachel', '__Host-design=kachel', '__Host-projuvo=kachel.projekte']) document.cookie = w + '; domain=projekte.localhost; path=' + p; });
  for (const weg of ['/', '/einstellungen/', '/birne/']) {
    await seite.goto(M + weg);
    assert.equal(await seite.evaluate(() => !!document.querySelector('script[src*="/kachel/"]')), false, weg);
  }
  await seite.goto(M + '/birne/mockups/');
  await fertig(seite, BIRNE);
  assert.equal(await seite.evaluate(() => !!document.querySelector('.ps-home')), false);
  await boese.evaluate(() => { for (let i = 0; i < 170; i++) document.cookie = 'f' + i + '=' + 'x'.repeat(3000) + '; domain=projekte.localhost; path=/'; });
  assert.equal((await seite.goto(M + '/')).status(), 431);
  assert.equal((await seite.goto(M + '/')).status(), 200);
  assert.equal((await seite.goto(`http://${BIRNE}/birne/mockups/allein.html`)).status(), 200);
}));

test('Ein Mockup rahmt weder die Bibliothek eines anderen Projekts noch eine Seite', { skip }, () => kontext(async (k) => {
  const seite = await k.newPage();
  await seite.goto('http://projekte.localhost/alpha/mockups/');
  await fertig(seite);
  const laden = (src) => seite.evaluate(async (s) => { const f = Object.assign(document.createElement('iframe'), { src: s }); window.da = ''; const hoeren = (e) => { if (e.source === f.contentWindow) window.da = e.data.was; }; addEventListener('message', hoeren); document.body.append(f); await new Promise((ok) => setTimeout(ok, 1500)); f.remove(); removeEventListener('message', hoeren); return window.da; }, src);
  assert.equal(await laden('http://projekte.localhost/_bibliothek/?p=alpha'), 'fertig', 'Gegenprobe');
  for (const ziel of ['http://projekte.localhost/_bibliothek/?p=birne', 'http://projekte.localhost/_bibliothek/', 'http://projekte/_bibliothek/?p=alpha', 'http://projekte.localhost/']) assert.equal(await laden(ziel), '', ziel);
}));
