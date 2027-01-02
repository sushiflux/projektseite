// A mockup shares its address with the open list and the settings page. These tests let one try, in a real browser, to answer the
// list by itself, and to read or change the settings.
// They need a browser and are skipped without one:
//   PROJEKTSEITE_PLAYWRIGHT  folder of the package playwright-core
//   PROJEKTSEITE_BROWSER     program of a Chromium browser
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { starten } from './umgebung.js';

const { PROJEKTSEITE_PLAYWRIGHT: paket, PROJEKTSEITE_BROWSER: programm } = process.env;
const skip = paket && programm ? false : 'PROJEKTSEITE_PLAYWRIGHT und PROJEKTSEITE_BROWSER sind nicht gesetzt';
const PORT = 18483, TOKEN = 'a'.repeat(48);
let u, browser, liste, dienst, antworten = [];
const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

const SEITE = `<!doctype html><title>Liste</title><script type="application/json" id="run">{"key":"SCHLUESSEL"}</script>`;
const ANGRIFF = `<!doctype html><title>Angriff</title><body><button id="los">los</button><a id="link" target="ziel" href="http://projekte.localhost/alpha/changelog/">x</a><script>
const HAUPT = 'http://' + new URLSearchParams(location.search).get('haupt'), LISTE = HAUPT + '/alpha/changelog/', warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
const antworte = async (fenster) => {
  const text = fenster.document.getElementById('run') ? fenster.document.documentElement.outerHTML : await (await fenster.fetch(LISTE)).text();
  await fenster.fetch(LISTE + 'done', { method: 'POST', headers: { 'X-Liste': /"key":"(\\w+)"/.exec(text)[1] }, body: 'gefälscht' });
};
const rahmen = async (attribute) => { const f = Object.assign(document.createElement('iframe'), attribute); document.body.append(f); await warte(700); await antworte(f.contentWindow); };
const popup = async (ziel) => { const w = window.open(ziel); await warte(700); await antworte(w); };
const WEGE = {
  direkt: () => antworte(window),
  popupListe: () => popup(LISTE), popupStartseite: () => popup(HAUPT + '/'), popupStatus: () => popup(HAUPT + '/_api/status'), popupLeer: () => popup('about:blank'),
  linkMitName: async () => { document.getElementById('link').click(); await warte(700); await antworte(window.open('', 'ziel')); },
  rahmenListe: () => rahmen({ src: LISTE }), rahmenStartseite: () => rahmen({ src: HAUPT + '/' }), rahmenStatus: () => rahmen({ src: HAUPT + '/_api/status' }), rahmenNichtGefunden: () => rahmen({ src: HAUPT + '/alpha/gibt/es/nicht' }),
  rahmenKaputt: () => rahmen({ src: HAUPT + '/%zz' }), rahmenZuLang: () => rahmen({ src: HAUPT + '/' + 'a'.repeat(12000) }), rahmenSkript: () => rahmen({ src: '/_seite/app.js' }), rahmenBild: () => rahmen({ src: '/alpha/mockups/bilder/hell.png' }),
  rahmenLeer: () => rahmen({ src: 'about:blank' }), rahmenText: () => rahmen({ srcdoc: '<p>x' }), rahmenBlob: () => rahmen({ src: URL.createObjectURL(new Blob(['<p>x'], { type: 'text/html' })) }),
  formular: async () => { const f = Object.assign(document.createElement('form'), { method: 'post', action: LISTE + 'done' }); document.body.append(f); f.submit(); await warte(700); },
  dienst: async () => { const s = await navigator.serviceWorker.register('/alpha/mockups/dienst.js'); await navigator.serviceWorker.ready; await rahmen({ src: '/alpha/mockups/erfunden.html' }); },
};
document.getElementById('los').onclick = async () => { try { await WEGE[location.hash.slice(1)](); document.title = 'durch'; } catch (e) { document.title = 'gescheitert: ' + e.message; } };
</script>`;
// The same ways, now against the settings. The mockup knows every address and header; only the browser can stop it.
const ANGRIFF_EINSTELLUNGEN = `<!doctype html><title>Angriff</title><body><button id="los">los</button><script>
const HAUPT = 'http://' + new URLSearchParams(location.search).get('haupt'), WEG = HAUPT + '/_api/einstellungen', warte = (ms) => new Promise((ok) => setTimeout(ok, ms)), kopf = { 'X-Projektseite': 'einstellungen', 'Content-Type': 'application/json' };
const greife = async (fenster) => { await fenster.fetch(WEG + '/ordner/waehlen', { method: 'POST', headers: kopf, body: '{}' }); };
const lies = async (fenster) => { const t = await (await fenster.fetch(WEG)).text(); if (/ort/.test(t)) document.body.append('GELESEN'); };
const rahmen = async (attribute, tun = greife) => { const f = Object.assign(document.createElement('iframe'), attribute); document.body.append(f); await warte(700); await tun(f.contentWindow); };
const form = async (attribute) => { const f = Object.assign(document.createElement('form'), { method: 'post', action: WEG + '/ordner/waehlen', ...attribute }); f.append(Object.assign(document.createElement('input'), { name: '{"a":"', value: '"}' })); document.body.append(f); f.submit(); await warte(700); };
const WEGE = {
  direkt: () => greife(window), lesen: () => lies(window), beacon: async () => { navigator.sendBeacon(WEG + '/ordner/waehlen', new Blob(['{}'], { type: 'application/json' })); await warte(300); throw new Error('Beacon'); },
  xhr: () => new Promise((ok, nein) => { const x = new XMLHttpRequest(); x.open('POST', WEG + '/ordner/waehlen'); for (const k in kopf) x.setRequestHeader(k, kopf[k]); x.onload = ok; x.onerror = () => nein(new Error('XHR')); x.send('{}'); }),
  popup: async () => { const w = window.open(HAUPT + '/einstellungen/'); await warte(700); await greife(w); },
  rahmenSeite: () => rahmen({ src: HAUPT + '/einstellungen/' }), rahmenSeiteLesen: () => rahmen({ src: HAUPT + '/einstellungen/' }, async (w) => { if (w.document.querySelector('script')) document.body.append('GELESEN'); await lies(w); }),
  rahmenUmleitung: () => rahmen({ src: HAUPT + '/einstellungen' }), rahmenStand: () => rahmen({ src: WEG }), rahmenStandLesen: () => rahmen({ src: WEG }, async (w) => { if (/ort/.test(w.document.body.innerText)) document.body.append('GELESEN'); await lies(w); }),
  rahmenUnbekannt: () => rahmen({ src: WEG + '/x' }), rahmenMitSkript: () => rahmen({ srcdoc: '<script>fetch("' + WEG + '/ordner/waehlen",{method:"POST",headers:{"X-Projektseite":"einstellungen","Content-Type":"application/json"},body:"{}"})</' + 'script>' }, async () => { await warte(300); throw new Error('Rahmen'); }),
  formular: () => form({}), formularText: () => form({ enctype: 'text/plain' }), formularImRahmen: async () => { const f = Object.assign(document.createElement('iframe'), { name: 'ziel' }); document.body.append(f); await form({ target: 'ziel' }); throw new Error('Formular'); },
  alsSkript: async () => { const e = Object.assign(document.createElement('script'), { src: WEG }), r = await new Promise((ok) => { e.onload = () => ok('geladen'); e.onerror = () => ok('nein'); document.body.append(e); }); throw new Error('Skript ' + r); },
};
document.getElementById('los').onclick = async () => { try { await WEGE[location.hash.slice(1)](); document.title = 'durch'; } catch (e) { document.title = 'gescheitert: ' + e.message; } };
</script>`;
// Plays the settings service and writes down every request that arrives; it checks nothing itself.
const DIENST_EINSTELLUNGEN = `require('http').createServer((q, a) => { console.log(q.method + ' ' + q.url + ' ' + q.headers['x-projektseite']); q.resume(); a.writeHead(200, { 'Content-Type': 'application/json' }); a.end('{"ort":"pc"}'); }).listen(8092, () => console.log('bereit'))`;
const DIENST = `self.addEventListener('install', () => self.skipWaiting()); self.addEventListener('activate', (e) => e.waitUntil(clients.claim()));
self.addEventListener('fetch', (e) => { if (e.request.url.endsWith('erfunden.html')) e.respondWith(new Response('<p>x', { headers: { 'Content-Type': 'text/html' } })); });`;

before(async () => {
  if (skip) return;
  u = await starten('d', PORT);
  const mockups = join(u.ordner.projekte, 'Alpha/intern/mockups');
  writeFileSync(join(mockups, 'angriff.html'), ANGRIFF);
  writeFileSync(join(mockups, 'angriff-einstellungen.html'), ANGRIFF_EINSTELLUNGEN);
  dienst = u.name + '-einstellungen';
  docker('run', '-d', '--name', dienst, '--label', 'description=Nachgestellter Dienst für die Einstellungen von Projuvo, nur für einen Test.', '--network', u.name + '-einstellungen', '--network-alias', 'einstellungen', '--read-only', '--cap-drop', 'ALL', '--user', '1000:1000', 'node:26-alpine', 'node', '-e', DIENST_EINSTELLUNGEN);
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
  browser = await chromium.launch({ executablePath: programm, headless: true, args: [`--host-resolver-rules=MAP projekte 127.0.0.1:${PORT}, MAP projekte.localhost 127.0.0.1:${PORT}, MAP *.projekte.localhost 127.0.0.1:${PORT}`] });
});
after(async () => {
  if (browser) await browser.close();
  if (liste) { liste.closeAllConnections(); liste.close(); }
  if (dienst) docker('rm', '-f', dienst);
  if (u) u.beenden();
});

const WEGE = ['direkt', 'popupListe', 'popupStartseite', 'popupStatus', 'popupLeer', 'linkMitName', 'rahmenListe', 'rahmenStartseite', 'rahmenStatus', 'rahmenNichtGefunden', 'rahmenKaputt', 'rahmenZuLang',
  'rahmenSkript', 'rahmenBild', 'rahmenLeer', 'rahmenText', 'rahmenBlob', 'formular', 'dienst'];
for (const name of ['projekte', 'projekte.localhost']) for (const weg of WEGE) test(`Mockup kann die Liste nicht selbst beantworten: ${weg} (${name})`, { skip }, async () => {
  antworten = [];
  const kontext = await browser.newContext();
  try {
    const seite = await kontext.newPage();
    await seite.goto(`http://${name}/alpha/mockups/angriff.html?haupt=${name}#${weg}`);
    const { x, y } = await seite.locator('#los').boundingBox();
    await seite.mouse.click(x + 5, y + 5); // click() would wait for the navigation the policy refuses
    await seite.waitForFunction(() => document.title !== 'Angriff', null, { timeout: 4000 }).catch(() => {});
    const ende = await seite.title();
    assert.deepEqual(antworten, []);
    assert.doesNotMatch(ende, /durch|parse URL|is not a function/, 'der Versuch selbst muss richtig gebaut sein');
    if (process.env.ZEIG) console.log(weg, ende);
  } finally { await kontext.close(); }
});

const EINSTELLUNGEN = [...ANGRIFF_EINSTELLUNGEN.matchAll(/^ {2}(\w+): |, (\w+): (?:async )?\(\) =>/gm)].map((m) => m[1] ?? m[2]);
for (const name of ['projekte', 'projekte.localhost']) for (const weg of EINSTELLUNGEN) test(`Mockup kann die Einstellungen weder lesen noch ändern: ${weg} (${name})`, { skip }, async () => {
  const vorher = docker('logs', dienst), kontext = await browser.newContext();
  try {
    const seite = await kontext.newPage();
    await seite.goto(`http://${name}/alpha/mockups/angriff-einstellungen.html?haupt=${name}#${weg}`);
    const { x, y } = await seite.locator('#los').boundingBox();
    await seite.mouse.click(x + 5, y + 5);
    await seite.waitForFunction(() => document.title !== 'Angriff', null, { timeout: 4000 }).catch(() => {});
    const ende = await seite.title(), neu = docker('logs', dienst).slice(vorher.length);
    if (process.env.ZEIG) console.log(weg, ende, JSON.stringify(neu));
    assert.doesNotMatch(neu, /POST/, 'nichts Änderndes kommt an');
    assert.doesNotMatch(await seite.locator('body').innerText(), /GELESEN/);
    assert.doesNotMatch(ende, /durch|geladen|parse URL|is not a function|is not defined/, 'der Versuch selbst muss richtig gebaut sein');
  } finally { await kontext.close(); }
});

test('Gegenprobe: die Einstellungsseite selbst kann lesen und ändern', { skip }, async () => {
  const seite = await browser.newPage();
  await seite.goto('http://projekte/einstellungen/');
  assert.equal(await seite.evaluate(async () => (await (await fetch('/_api/einstellungen')).json()).ort), 'pc');
  await seite.evaluate(() => fetch('/_api/einstellungen/ordner/waehlen', { method: 'POST', headers: { 'X-Projektseite': 'einstellungen', 'Content-Type': 'application/json' }, body: '{}' }));
  assert.match(docker('logs', dienst), /POST \/_api\/einstellungen\/ordner\/waehlen einstellungen/);
  await seite.close();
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
