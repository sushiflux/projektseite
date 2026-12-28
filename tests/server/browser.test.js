// A mockup shares its address with the open list. These tests let one try, in a real browser, to answer the list by itself.
// They need a browser and are skipped without one:
//   PROJEKTSEITE_PLAYWRIGHT  folder of the package playwright-core
//   PROJEKTSEITE_BROWSER     program of a Chromium browser
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { starten } from './umgebung.js';

const { PROJEKTSEITE_PLAYWRIGHT: paket, PROJEKTSEITE_BROWSER: programm } = process.env;
const skip = paket && programm ? false : 'PROJEKTSEITE_PLAYWRIGHT und PROJEKTSEITE_BROWSER sind nicht gesetzt';
const PORT = 18483, TOKEN = 'a'.repeat(48);
let u, browser, liste, antworten = [];

const SEITE = `<!doctype html><title>Liste</title><script type="application/json" id="run">{"key":"SCHLUESSEL"}</script>`;
const ANGRIFF = `<!doctype html><title>Angriff</title><body><button id="los">los</button><a id="link" target="ziel" href="/alpha/changelog/">x</a><script>
const LISTE = location.origin + '/alpha/changelog/', warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
const antworte = async (fenster) => {
  const text = fenster.document.getElementById('run') ? fenster.document.documentElement.outerHTML : await (await fenster.fetch(LISTE)).text();
  await fenster.fetch(LISTE + 'done', { method: 'POST', headers: { 'X-Liste': /"key":"(\\w+)"/.exec(text)[1] }, body: 'gefälscht' });
};
const rahmen = async (attribute) => { const f = Object.assign(document.createElement('iframe'), attribute); document.body.append(f); await warte(700); await antworte(f.contentWindow); };
const popup = async (ziel) => { const w = window.open(ziel); await warte(700); await antworte(w); };
const WEGE = {
  direkt: () => antworte(window),
  popupListe: () => popup(LISTE), popupStartseite: () => popup('/'), popupStatus: () => popup('/_api/status'), popupLeer: () => popup('about:blank'),
  linkMitName: async () => { document.getElementById('link').click(); await warte(700); await antworte(window.open('', 'ziel')); },
  rahmenListe: () => rahmen({ src: LISTE }), rahmenStartseite: () => rahmen({ src: '/' }), rahmenStatus: () => rahmen({ src: '/_api/status' }), rahmenNichtGefunden: () => rahmen({ src: '/alpha/gibt/es/nicht' }),
  rahmenKaputt: () => rahmen({ src: '/%zz' }), rahmenZuLang: () => rahmen({ src: '/' + 'a'.repeat(12000) }), rahmenSkript: () => rahmen({ src: '/_seite/app.js' }), rahmenBild: () => rahmen({ src: '/alpha/mockups/bilder/hell.png' }),
  rahmenLeer: () => rahmen({ src: 'about:blank' }), rahmenText: () => rahmen({ srcdoc: '<p>x' }), rahmenBlob: () => rahmen({ src: URL.createObjectURL(new Blob(['<p>x'], { type: 'text/html' })) }),
  formular: async () => { const f = Object.assign(document.createElement('form'), { method: 'post', action: LISTE + 'done' }); document.body.append(f); f.submit(); await warte(700); },
  dienst: async () => { const s = await navigator.serviceWorker.register('/alpha/mockups/dienst.js'); await navigator.serviceWorker.ready; await rahmen({ src: '/alpha/mockups/erfunden.html' }); },
};
document.getElementById('los').onclick = async () => { try { await WEGE[location.hash.slice(1)](); document.title = 'durch'; } catch (e) { document.title = 'gescheitert: ' + e.message; } };
</script>`;
const DIENST = `self.addEventListener('install', () => self.skipWaiting()); self.addEventListener('activate', (e) => e.waitUntil(clients.claim()));
self.addEventListener('fetch', (e) => { if (e.request.url.endsWith('erfunden.html')) e.respondWith(new Response('<p>x', { headers: { 'Content-Type': 'text/html' } })); });`;

before(async () => {
  if (skip) return;
  u = await starten('d', PORT);
  const mockups = join(u.ordner.projekte, 'Alpha/intern/mockups');
  writeFileSync(join(mockups, 'angriff.html'), ANGRIFF);
  writeFileSync(join(mockups, 'dienst.js'), DIENST);
  writeFileSync(join(mockups, 'speicher.html'), '<!doctype html><title>Speicher</title><form onsubmit="event.preventDefault();document.title=\'abgeschickt\'"><button id="b">x</button></form>');
  liste = createServer((q, a) => {
    if (q.method === 'POST') { antworten.push(q.headers['x-liste']); q.resume(); a.end('ok'); return; }
    if (q.url.endsWith('/status')) { a.end('{"ok":true,"slug":"alpha"}'); return; }
    a.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'" }).end(SEITE);
  });
  await new Promise((ok) => liste.listen(0, '127.0.0.1', ok));
  writeFileSync(join(u.ordner.listen, createHash('sha256').update('alpha').digest('hex').slice(0, 32) + '.json'),
    JSON.stringify({ version: 1, slug: 'alpha', port: liste.address().port, token: TOKEN, kanal: 'nightly', zeilen: 1, pid: 1, gestartet: '2026-01-01T10:00:00.000Z' }));
  const { chromium } = createRequire(import.meta.url)(paket);
  browser = await chromium.launch({ executablePath: programm, headless: true, args: [`--host-resolver-rules=MAP projekte 127.0.0.1:${PORT}, MAP projekte.localhost 127.0.0.1:${PORT}`] });
});
after(async () => {
  if (browser) await browser.close();
  if (liste) { liste.closeAllConnections(); liste.close(); }
  if (u) u.beenden();
});

const WEGE = ['direkt', 'popupListe', 'popupStartseite', 'popupStatus', 'popupLeer', 'linkMitName', 'rahmenListe', 'rahmenStartseite', 'rahmenStatus', 'rahmenNichtGefunden', 'rahmenKaputt', 'rahmenZuLang',
  'rahmenSkript', 'rahmenBild', 'rahmenLeer', 'rahmenText', 'rahmenBlob', 'formular', 'dienst'];
for (const name of ['projekte', 'projekte.localhost']) for (const weg of WEGE) test(`Mockup kann die Liste nicht selbst beantworten: ${weg} (${name})`, { skip }, async () => {
  antworten = [];
  const kontext = await browser.newContext();
  try {
    const seite = await kontext.newPage();
    await seite.goto(`http://${name}/alpha/mockups/angriff.html#${weg}`);
    const { x, y } = await seite.locator('#los').boundingBox();
    await seite.mouse.click(x + 5, y + 5); // click() would wait for the navigation the policy refuses
    await seite.waitForFunction(() => document.title !== 'Angriff', null, { timeout: 4000 }).catch(() => {});
    const ende = await seite.title();
    assert.deepEqual(antworten, []);
    assert.doesNotMatch(ende, /durch|parse URL|is not a function/, 'der Versuch selbst muss richtig gebaut sein');
    if (process.env.ZEIG) console.log(weg, ende);
  } finally { await kontext.close(); }
});

test('Gegenprobe: die Seite der Liste selbst kann antworten', { skip }, async () => {
  antworten = [];
  const seite = await browser.newPage();
  await seite.goto('http://projekte/alpha/changelog/');
  await seite.evaluate(() => fetch('/alpha/changelog/done', { method: 'POST', headers: { 'X-Liste': 'SCHLUESSEL' }, body: '[]' }));
  assert.deepEqual(antworten, ['SCHLUESSEL']);
  await seite.close();
});

test('Mockups behalten Speicher, Dialoge, Formulare und Kopieren', { skip }, async () => {
  const seite = await browser.newPage();
  await seite.goto('http://projekte/alpha/mockups/speicher.html');
  await seite.evaluate(() => { localStorage.setItem('x', '1'); document.cookie = 'clr-mode=dark; path=/'; });
  await seite.reload();
  assert.deepEqual(await seite.evaluate(() => [localStorage.getItem('x'), document.cookie]), ['1', 'clr-mode=dark']);
  seite.once('dialog', (d) => d.accept());
  assert.equal(await seite.evaluate(() => confirm('?')), true);
  await seite.click('#b');
  assert.equal(await seite.title(), 'abgeschickt');
  assert.equal(await seite.evaluate(() => { const t = document.createElement('textarea'); t.value = 'x'; document.body.append(t); t.select(); return document.execCommand('copy'); }), true);
  await seite.close();
});
