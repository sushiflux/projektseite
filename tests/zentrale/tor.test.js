// The gate with a real nginx and the real sign-in: without a session nothing can be read, whatever is asked and however.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { adresse } from '../../zentrale/src/einstellungen.mjs';
import { zeilen } from '../../zentrale/src/nginx-namen.mjs';
import { roh } from '../server/umgebung.js';
import { frage, kopfAus, PASSWORT } from './hilfen.js';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), lauf = promisify(execFile);
const PORT = 18491, HOST = 'projekte.example.org', NAME = 'pspt-anm-' + randomBytes(3).toString('hex');
const TOR = NAME + '-tor', ZENTRALE = NAME + '-zentrale', DATEN = NAME + '-daten';
// stands in every project file and every folder name: none of it may ever appear without a session
const GEHEIM = 'STRENG-GEHEIM', PROJEKT = 'Alphaprojekt';
let basis, keks;
const slash = (p) => p.replace(/\\/g, '/');
const docker = (...a) => lauf('docker', a, { maxBuffer: 1e7 });

const hole = (path, { headers = {}, ...o } = {}) => frage(PORT, path, { ...o, headers: { Host: HOST, ...headers } });
const mit = (path, o = {}) => hole(path, { ...o, headers: { Cookie: keks, ...o.headers } });
const sende = (name, inhalt, headers = {}) => hole('/_api/konto/' + name, { method: 'POST', body: JSON.stringify(inhalt), headers: { 'Content-Type': 'application/json', Origin: 'http://' + HOST, ...headers } });

function aufraeumen() {
  for (const a of [['rm', '-f', ZENTRALE, TOR], ['volume', 'rm', '-f', DATEN]]) try { execFileSync('docker', a, { stdio: 'ignore' }); } catch { /* already gone */ }
  if (basis) rmSync(basis, { recursive: true, force: true, maxRetries: 5 });
  basis = null;
}
async function warteAuf(gut, was) {
  for (let i = 0; i < 100; i++) { try { if (await gut()) return; } catch { /* not listening yet */ } await new Promise((ok) => setTimeout(ok, 200)); }
  const log = await Promise.all([TOR, ZENTRALE].map((c) => docker('logs', '--tail', '20', c).then((r) => r.stdout + r.stderr, (f) => f.message)));
  throw new Error(was + '\n' + log.join('\n'));
}
const zentraleBereit = () => warteAuf(async () => (await hole('/_api/lebt')).status === 200, 'Zentrale nicht bereit');

before(async () => {
  basis = mkdtempSync(join(tmpdir(), 'pspt-anm-'));
  process.on('exit', aufraeumen);
  const p = join(basis, 'projekte');
  const schreib = (pfad, inhalt) => { const ziel = join(p, pfad); mkdirSync(dirname(ziel), { recursive: true }); writeFileSync(ziel, inhalt); };
  schreib(PROJEKT + '/CHANGELOG.md', `# Deutsch\n## v2026.1.1\n- ${GEHEIM}\n`);
  schreib(PROJEKT + '/intern/ROADMAP.md', `# F\n- [ ] 1.1 ${GEHEIM}\n`);
  schreib(PROJEKT + '/intern/mockups/index.html', `<!doctype html><title>${GEHEIM}</title><div id="app" class="p-dash"><header class="top"></header></div><script src="_zentrale/app.js"></script></body>`);
  schreib(PROJEKT + '/intern/mockups/bild.png', GEHEIM);
  schreib(PROJEKT + '/intern/mockups/gross.bin', GEHEIM + '0123456789'.repeat(300_000));
  schreib(PROJEKT + '/branding/logo.svg', `<svg xmlns="http://www.w3.org/2000/svg"><!-- ${GEHEIM} --></svg>`);
  schreib('Anmelden/CHANGELOG.md', `# Deutsch\n## v2026.1.1\n- ${GEHEIM}\n`);
  schreib('Anmelden/intern/ROADMAP.md', `- [ ] 1.1 ${GEHEIM}\n`);
  schreib('Anmelden/intern/mockups/index.html', GEHEIM);
  schreib('Anmelden/intern/mockups/konto.js', GEHEIM);
  schreib('Anmelden/branding/logo.svg', `<svg xmlns="http://www.w3.org/2000/svg"><!-- ${GEHEIM} --></svg>`);
  schreib('Nurliste/intern/ROADMAP.md', '- [ ] 1.1 x\n');
  schreib('.env', GEHEIM);
  const zeit = '2026-01-02T03:04:05.000Z';
  schreib('.herkunft.json', JSON.stringify({
    [PROJEKT]: { quelle: 'pc', stand: zeit, geprueft: zeit, liste: null, fehler: null, geheim: GEHEIM + '-FELD' },
    Nurliste: { quelle: 'github', stand: zeit, geprueft: zeit, liste: { kanal: 'nightly', zeilen: 7 }, fehler: 'GitHub antwortet nicht.' },
  }));
  // the real pages with an invented version, which the repo itself does not hold
  cpSync(join(repo, 'web'), join(basis, 'web'), { recursive: true });
  writeFileSync(join(basis, 'web/version.json'), '{"version":"v0.0.0-test"}');
  mkdirSync(join(basis, 'leer'));
  writeFileSync(join(basis, 'namen.conf'), zeilen([adresse(HOST), adresse('192.0.2.10:8080')]));
  const nur = (von, nach) => ['-v', `${slash(von)}:${nach}:ro`];
  await docker('run', '-d', '--name', TOR, '--label', 'description=Test der Anmeldung von Projuvo: Webserver.', '-p', `127.0.0.1:${PORT}:8080`, '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true', '--user', '101:101', '--tmpfs', '/tmp:mode=1777',
    ...nur(p, '/projekte'), ...nur(join(basis, 'web'), '/web'), ...nur(join(repo, 'server'), '/server'), ...nur(join(repo, 'image'), '/image'), ...nur(join(basis, 'leer'), '/ergebnis'), ...nur(join(basis, 'namen.conf'), '/tmp/namen.conf'),
    // the folder of the inner socket is made as image/start.sh makes it
    '--entrypoint', 'sh', 'nginx:alpine', '-c', "mkdir -m 700 /tmp/innen && exec nginx -c /image/nginx.conf -g 'daemon off;'");
  await docker('volume', 'create', '--label', 'description=Test der Anmeldung von Projuvo, darf weg.', DATEN);
  await docker('run', '--rm', '--name', NAME + '-rechte', '--label', 'description=Test der Anmeldung von Projuvo: Rechte.', '-v', DATEN + ':/daten', 'node:26-alpine', 'chown', '99:100', '/daten');
  await docker('run', '-d', '--name', ZENTRALE, '--label', 'description=Test der Anmeldung von Projuvo: Zentrale.', '--network', 'container:' + TOR, '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true', '--user', '99:100',
    '-e', 'ADRESSEN=' + HOST, '-v', DATEN + ':/daten', ...nur(join(repo, 'zentrale/src'), '/zentrale'), ...nur(join(repo, 'tests/zentrale'), '/test'), 'node:26-alpine', 'node', '/test/attrappe.mjs');
  await zentraleBereit();
  const code = /Einrichtungscode: (\S+)/.exec((await docker('logs', ZENTRALE)).stdout)[1];
  const a = await sende('einrichten', { code, passwort: PASSWORT });
  assert.equal(a.status, 204, a.text);
  keks = kopfAus(a);
}, { timeout: 120_000 });
after(aufraeumen);

const S = PROJEKT.toLowerCase();
/** Address -> status with a session. The control: a walk over addresses that show nothing anyway would prove nothing. */
const LESBAR = {
  '/': 200, '/sicherheit/': 200, '/sicherheit': 301, '/einstellungen/': 200, '/einstellungen': 301, '/_api/einstellungen': 200, ['/' + S + '/']: 200, ['/' + S]: 301, ['/' + S + '/changelog/']: 200, ['/' + S + '/roadmap/']: 200, ['/' + S + '/sicherheit/']: 200,
  ['/' + S + '/mockups/']: 200, ['/' + S + '/mockups/index.html']: 200, ['/' + S + '/mockups/bild.png']: 200, ['/' + S + '/mockups/gross.bin']: 200, ['/' + S + '/_marke/logo-hell']: 200, '/nurliste/': 200,
  '/_bibliothek/': 200, '/_api/status': 200, '/_api/projekte': 200, '/_api/sicherheit': 200, ['/_api/changelog/' + S]: 200, ['/_api/roadmap/' + S]: 200, '/_seite/app.js': 200, '/_seite/style.css': 200, '/_seite/ueber.html': 200, '/_seite/konto.html': 200,
  '/_seite/favicon.svg': 200, '/_seite/wordmark-light-bg.svg': 200, '/_seite/anmelden/wordmark-dark-bg.svg': 200,
  '/anmelden/mockups/': 200, '/anmelden/mockups/konto.js': 200, '/anmelden/changelog/': 200, '/anmelden/roadmap/': 200, '/anmelden/sicherheit/': 200, '/anmelden/mockups': 301, '/anmelden/_marke/logo-hell': 200, '/_api/changelog/anmelden': 200,
};
const NIE = [
  '/_datei/' + PROJEKT + '/intern/mockups/index.html', '/_datei/', '/_markendatei/' + PROJEKT + '/branding/logo.svg', '/_innen/frage', '/innen/frage', '/_api/einstellungen/', '/_api/einstellungen/x', '/_api/einstellungen/github/trennen', '/_api/einstellungen/ordner/waehlen', '/_api/einstellungenx', '/_github/_datei/x', '/_seite/', '/_seite/.x', '/.herkunft.json', '/.env', '/gibt-es-nicht/', '/_api/x', '/_api/',
  '/' + S + '/changelog/done', '/' + S + '/intern/ROADMAP.md', '/' + S + '/.git/config', '/@nichts', '/@ohne_sitzung', '/ergebnis/schluessel', '/image/nginx.conf', '/zentrale/dienst.mjs', '/daten/zentrale/einrichtungscode', '/daten/zentrale/pc-code', '/pc-schluessel',
];
/** Ways out of what is open, and other spellings of closed addresses. */
const UMWEGE = [
  ...['/anmelden/', '/_api/konto/', '/_api/konto/stand/', '/_api/lebt/', '/_api/empfang/'].flatMap((o) => [
    '..', '../..', '%2e%2e', '%2e%2e/%2e%2e', '..%2f..', '%2e%2e%2f%2e%2e', '%252e%252e', '..;', '..%5c..', '.', '%00'].flatMap((h) => [o + h + '/_api/projekte', o + h + '/' + S + '/mockups/index.html'])),
  '//', '//' + S + '//', '/%61lphaprojekt/', '/' + S.toUpperCase() + '/', '/%5fapi/projekte', '/_api%2fprojekte', '/_API/projekte', '/_api/konto/../projekte', '/_api/lebt/../projekte', '/_api/lebt%2f..%2fprojekte', '/_api/lebt?/../projekte', '/_api/projekte?/_api/lebt', '/_api/projekte#/_api/lebt',
  '/_api/projekte/', '/_api/projekte%20', '/_api/projekte;a=1', '/anmelden../index.html', '/anmelden/..index.html', '/anmelden/.x', '/anmelden/../app.js', '/_seite/../_api/projekte', '/./_api/./projekte', '/_api/konto/standx', '/_api/lebtx', '/%', '/%zz', '/_api/projekte%00/_api/lebt',
];
const METHODEN = ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'PROPFIND', 'TRACE', 'QUERY'];
const ERLAUBT = [302, 400, 401, 403, 404, 405, 413, 421, 503];

function dicht(a, was) {
  // still the receiver, which asks for its own key: "%252e" is a plain name there, no way out
  if (a.status === 200 && / \/_api\/empfang\//.test(was) && /^(empfangen \/_api\/empfang\/.*)?$/.test(a.text)) return;
  if (a.status === 200 && was.includes(" /_api/lebt?") && /^(ok\n)?$/.test(a.text)) return; // the open health answer, whatever stands behind the "?"
  assert.ok(ERLAUBT.includes(a.status), `${was}: Status ${a.status}`);
  const { location, ...koepfe } = a.headers, alles = JSON.stringify(koepfe) + a.text; // the way back repeats what was asked, it is checked below
  assert.ok(!alles.includes(GEHEIM), was + ': Inhalt');
  assert.ok(!/nurliste|pruefer|window\.|<script/i.test(alles), was + ': ' + alles.slice(0, 300));
  if (a.status === 302) assert.match(a.headers.location, /^\/anmelden\/(\?zurueck=%2F[\w%.~!'()*-]*)?$/, was);
  assert.ok(!/projekte"/.test(a.text), was);
}
async function alle(faelle, tun, zugleich = 12) { const rest = [...faelle]; await Promise.all(Array.from({ length: zugleich }, async () => { while (rest.length) await tun(rest.shift()); })); }

test('Mit Sitzung: alles da (Gegenprobe)', async () => {
  for (const [p, soll] of Object.entries(LESBAR)) {
    const a = await mit(p);
    assert.equal(a.status, soll, p + ' ' + a.text.slice(0, 200));
    assert.equal(a.headers['content-security-policy']?.split('default-src').length, 2, p + ': genau eine Regel');
    assert.match(a.headers['cache-control'], /^(no-store|private, no-cache)$/, p);
    assert.equal(a.headers['x-content-type-options'], 'nosniff', p);
  }
  assert.ok((await mit('/' + S + '/mockups/bild.png')).text === GEHEIM);
  assert.match((await mit('/' + S + '/mockups/')).headers['content-security-policy'], /script-src projekte\.example\.org\/alphaprojekt\/mockups\/ .*'unsafe-inline'.*sandbox allow-scripts/);
  assert.match((await mit('/' + S + '/mockups/')).text, /_seite\/haus\.js/);
  assert.match((await mit('/_seite/konto.html')).headers['content-security-policy'], /script-src 'self'; .*connect-src 'self'/);
  for (const p of NIE) assert.ok([404, 405].includes((await mit(p)).status), p);
});

test('Ohne Sitzung: keine Adresse, keine Methode, keine Schreibweise zeigt etwas', async () => {
  const adressen = [...Object.keys(LESBAR), ...NIE, ...UMWEGE];
  const koepfe = [{}, { Accept: 'text/html' }, { Cookie: 'sitzung=' + 'A'.repeat(43) + '; __Host-sitzung=' + 'B'.repeat(43) },
    { 'X-Original-URI': '/_api/lebt', 'X-Rewrite-URL': '/_api/lebt', 'X-Weg': '/_api/lebt', 'X-Methode': 'GET', 'X-Echte-Adresse': '127.0.0.1', 'X-Forwarded-For': '127.0.0.1', 'X-Accel-Redirect': '/_datei/x', Origin: 'http://' + HOST }];
  let zahl = 0;
  await alle(adressen.flatMap((p) => METHODEN.flatMap((m) => (m === 'GET' ? koepfe : [koepfe[3]]).map((h) => [p, m, h]))), async ([p, m, h]) => {
    dicht(await hole(p, { method: m, headers: { ...h, ...(['GET', 'HEAD'].includes(m) ? {} : { 'Content-Length': 0 }) } }), `${m} ${p} ${Object.keys(h)}`);
    zahl++;
  });
  // the known addresses must be refused by the gate itself, not by chance further in
  for (const p of Object.keys(LESBAR)) {
    assert.equal((await hole(p)).status, 401, p);
    const seite = await hole(p, { headers: { Accept: 'text/html' } });
    assert.equal(seite.status, p.startsWith('/_') && !/^\/_seite\/(konto|ueber)\.html$/.test(p) ? 401 : 302, p);
  }
  assert.equal((await hole('/' + S + '/roadmap/?x=1', { headers: { Accept: 'text/html' } })).headers.location, '/anmelden/?zurueck=%2F' + S + '%2Froadmap%2F%3Fx%3D1');
  console.log(`# ${zahl} Anfragen ohne Sitzung`);
});

test('Offen ist genau, was offen sein soll', async () => {
  assert.equal((await hole('/_api/lebt')).text, 'ok\n');
  assert.deepEqual((await hole('/_api/konto/stand')).json, { eingerichtet: true, angemeldet: false, zweiter: false, regeln: { laenge: 12 } });
  const seite = await hole('/anmelden/?zurueck=%2F');
  assert.equal(seite.status, 200);
  assert.equal(seite.headers['content-security-policy'], "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'");
  for (const [, datei] of seite.text.matchAll(/(?:src|href)="(\/[^"]+)"/g)) { assert.match(datei, /^\/anmelden\//, 'die Anmeldeseite braucht nur eigene Dateien'); assert.equal((await hole(datei)).status, 200, datei); }
  const version = await hole('/anmelden/version.json');
  assert.deepEqual([version.status, version.headers['content-type'], version.headers['cache-control']], [200, 'application/json; charset=utf-8', 'no-store']);
  assert.deepEqual(version.json, { version: 'v0.0.0-test' });
  assert.equal((await hole('/_seite/version.json')).status, 401);
  for (const m of ['POST', 'PUT', 'DELETE']) assert.equal((await hole('/anmelden/', { method: m, headers: { 'Content-Length': 0 } })).status, 405, m);
  for (const p of ['/anmelden/gibt-es-nicht.js', '/anmelden/version.js']) assert.equal((await hole(p)).status, 404, p);
  assert.equal((await hole('/anmelden?zurueck=%2Fx')).headers.location, '/anmelden/?zurueck=%2Fx');
  assert.match((await hole('/_api/empfang/a%20b?c=1', { method: 'POST', body: 'x'.repeat(2_000_000), headers: { 'X-Echte-Adresse': '203.0.113.5', Cookie: 'sitzung=x' } })).text, /^empfangen \/_api\/empfang\/a%20b\?c=1 2000000 von (?!203\.)[\d.]+ keks=-$/);
  for (const n of ['passwort', 'zweiter/beginnen', 'zweiter/bestaetigen', 'zweiter/aus']) assert.equal((await sende(n, { passwort: PASSWORT })).status, 401, n);
});

test('Antworten des Tors selbst tragen alle Sicherheitsköpfe', async () => {
  const faelle = { ohne: await hole('/_api/projekte'), umleitung: await hole('/', { headers: { Accept: 'text/html' } }), fremd: await hole('/', { headers: { Host: 'boese.example' } }), konto: await hole('/_api/konto/stand'), lebt: await hole('/_api/lebt'),
    empfang: await hole('/_api/empfang/x'), version: await hole('/anmelden/version.json'), fehlt: await hole('/anmelden/fehlt.js'), verboten: await mit('/', { method: 'POST', headers: { 'Content-Length': 0 } }), kaputt: await hole('/%zz') };
  assert.deepEqual(Object.values(faelle).map((a) => a.status), [401, 302, 421, 200, 200, 200, 200, 404, 403, 400]);
  for (const [was, { headers: k }] of Object.entries(faelle)) {
    assert.equal(k['content-security-policy'], "default-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; sandbox", was);
    assert.deepEqual([k['x-content-type-options'], k['cache-control'], k['referrer-policy'], k['cross-origin-resource-policy'], k['cross-origin-opener-policy']], ['nosniff', 'no-store', 'no-referrer', 'same-origin', 'same-origin'], was);
  }
  const seite = (await mit('/')).headers;
  assert.deepEqual([seite['x-content-type-options'], seite['referrer-policy'], seite['cross-origin-opener-policy']], ['nosniff', 'no-referrer', 'same-origin'], 'nichts doppelt');
});

test('Name: nur aus ADRESSEN; IP-Adressen immer, mit jedem Port, aber nur echte', async () => {
  for (const h of [HOST, HOST.toUpperCase(), HOST + ':9000', '192.0.2.10:8080', '192.0.2.10', '192.0.2.10:81', '127.0.0.1', '10.0.0.255:65535', '[2001:db8::1]', '[2001:DB8::1]:8080', '[::1]', '[::ffff:192.0.2.1]']) assert.equal((await mit('/_api/status', { headers: { Host: h } })).status, 200, h);
  for (const h of ['boese.example', 'localhost', HOST + '.', 'x.' + HOST, HOST + '.boese.example', 'projekte',
    // almost addresses: each of them could be a name that somebody else controls
    '192.0.2.10.boese.example', '192.0.2.10.nip.example', 'boese.192.0.2.10', '192.0.2.256', '1.2.3', '1.2.3.4.5', '192.0.2.10.', '3232235777', '0x7f.0.0.1', '010.0.0.1', '192-0-2-10.boese.example', 'a192.0.2.10']) for (const p of ['/', '/_api/projekte', '/anmelden/', '/_api/konto/stand', '/_api/empfang/x']) {
    const a = await mit(p, { headers: { Host: h } });
    assert.equal(a.status, 421, h + ' ' + p);
    dicht(a, h);
  }
  for (const h of [HOST + ':1:2', '192.0.2.10:123456', '192.0.2.10:80a', '[::1', '[boese.example]']) assert.ok([400, 421].includes((await mit('/', { headers: { Host: h } })).status), h);
  assert.match(await roh(PORT, 'GET / HTTP/1.0\r\n\r\n'), /^HTTP\/1\.1 421 /);
  assert.match(await roh(PORT, `GET http://${HOST}/_api/projekte HTTP/1.1\r\nHost: boese.example\r\nConnection: close\r\n\r\n`), /^HTTP\/1\.1 4\d\d /);
});

test('Mockups: die Regel nennt den Rechner, wie der Browser ihn kennt; unter einer IPv6-Adresse gibt es keine', async () => {
  for (const h of [HOST, HOST + ':9000', '192.0.2.10:8080', '127.0.0.1']) {
    const a = await mit('/' + S + '/mockups/bild.png', { headers: { Host: h, 'X-Projektseite-Host': 'boese.example' } });
    assert.ok(a.headers['content-security-policy'].includes('base-uri ' + h + '/' + S + '/mockups/;'), h);
    assert.ok(!a.headers['content-security-policy'].includes('boese'), h);
  }
  for (const p of ['/' + S + '/mockups/', '/' + S + '/mockups/bild.png']) {
    const a = await mit(p, { headers: { Host: '[2001:db8::1]:8080' } });
    assert.equal(a.status, 403, p);
    assert.match(a.text, /IPv4-Adresse/);
    assert.ok(!a.text.includes(GEHEIM));
  }
});

test('Die Bibliothek neben den Mockups kennt das Tor; der Schritt zwischen ihr und den Seiten zeigt ohne Sitzung nichts', async () => {
  const a = await mit('/_bibliothek/'), stand = JSON.parse(/id="projuvo-stand">([^<]*)</.exec(a.text)[1]);
  assert.equal(stand.tor, true);
  assert.ok(stand.projekte.some((p) => p.ordner === PROJEKT));
  const schritt = await hole('/anmelden/weiter.html');
  assert.equal(schritt.status, 200);
  assert.deepEqual([schritt.headers['referrer-policy'], schritt.headers['content-security-policy'].includes("script-src 'self'")], ['no-referrer', true]);
  for (const [, datei] of schritt.text.matchAll(/(?:src|href)="(\/[^"]+)"/g)) assert.equal((await hole(datei)).status, 200, datei);
});

// The library is a frame without an origin. A browser does not send the session along when such a page leads on, so its links
// take the step between. Only a real browser shows that this works.
const { PROJEKTSEITE_PLAYWRIGHT: paket, PROJEKTSEITE_BROWSER: programm } = process.env;
test('Im Browser: ein Klick in der Bibliothek neben den Mockups endet auf der Seite und nicht bei der Anmeldung', { skip: paket && programm ? false : 'PROJEKTSEITE_PLAYWRIGHT und PROJEKTSEITE_BROWSER sind nicht gesetzt' }, async () => {
  const browser = await createRequire(import.meta.url)(paket).chromium.launch({ executablePath: programm, headless: true, args: [`--host-resolver-rules=MAP ${HOST} 127.0.0.1:${PORT}`] });
  try {
    const kontext = await browser.newContext(), seite = await kontext.newPage(), [, name, wert] = /^([^=]+)=([^;]*)/.exec(keks);
    await kontext.addCookies([{ name, value: wert, url: `http://${HOST}/`, httpOnly: true, sameSite: 'Strict' }]);
    const neben = async () => { await seite.goto(`http://${HOST}/${S}/mockups/`); return seite.frameLocator('iframe.drawer'); };
    await (await neben()).locator('.homeRow[href$="/sicherheit/"]').click();
    await seite.waitForURL(`http://${HOST}/sicherheit/`);
    await seite.waitForSelector('main[aria-busy="false"]');
    // and in another tab
    const [neu] = await Promise.all([kontext.waitForEvent('page'), (await neben()).locator('.book', { hasText: 'Nurliste' }).click({ modifiers: ['Control'] })]);
    await neu.waitForURL(`http://${HOST}/nurliste/`);
    // without the session the step leads to the sign-in
    await kontext.clearCookies();
    await seite.goto(`http://${HOST}/anmelden/weiter.html#/${S}/`);
    await seite.waitForURL(`http://${HOST}/anmelden/?zurueck=**`);
  } finally { await browser.close(); }
});

test('Design: von den Cookies kommt nur die Wahl durch das Tor, nie die Sitzung', async () => {
  const datei = (name) => readFileSync(join(repo, 'web', name), 'utf8');
  // the pages of Modern bring what was known last about the projects
  const ohneStand = (text) => text.replace(/<script type="application\/json" id="projuvo-stand">[^<]*<\/script>\n/, '');
  const keks_ = (design) => ({ headers: { Cookie: keks + '; design=' + design } });
  for (const [weg, name] of [['/', 'index.html'], ['/einstellungen/', 'index.html'], ['/' + S + '/', 'index.html'], ['/_seite/ueber.html', 'ueber.html'], ['/_seite/konto.html', 'konto.html']]) {
    for (const [design, ordner] of [['kachel', 'kachel/'], ['modern', ''], ['irgendwas', '']]) {
      const a = await mit(weg, keks_(design));
      assert.deepEqual([a.status, (ordner ? a.text : ohneStand(a.text)) === datei(ordner + name)], [200, true], weg + ' ' + design);
      assert.match(a.headers.vary, /\bCookie\b/, weg);
      assert.equal(a.headers['cache-control'], 'no-store', weg);
    }
    assert.equal(ohneStand((await mit(weg)).text), datei(name), weg + ' ohne Wahl');
    // the choice alone is no sign-in
    assert.ok([302, 401].includes((await hole(weg, { headers: { Cookie: 'design=kachel' } })).status), weg);
  }
  const zentrale = await mit('/' + S + '/mockups/', keks_('kachel'));
  assert.match(zentrale.text, /_seite\/kachel\/haus\.js/);
  assert.ok(!zentrale.text.includes('projuvo-stand'));
  assert.match(zentrale.headers.vary, /\bCookie\b/);
  assert.equal((await mit('/_seite/kachel/style.css', keks_('kachel'))).status, 200);
  assert.equal((await hole('/_seite/kachel/style.css', { headers: { Cookie: 'design=kachel' } })).status, 401);
});

test('Ein Projekt namens „Anmelden“ bleibt sichtbar, nur seine Startseite gehört der Anmeldung', async () => {
  const p = JSON.parse((await mit('/_api/projekte')).text).projekte.find((x) => x.ordner === 'Anmelden');
  assert.equal(p?.pfad, 'anmelden');
  assert.equal((await mit('/anmelden/mockups/')).text, GEHEIM);
  assert.match((await mit('/anmelden/')).text, /Anmelden · Projuvo/);
});

test('Ändern: nur von der eigenen Seite', async () => {
  const p = '/_api/sicherheit/pruefen', post = (headers) => mit(p, { method: 'POST', headers: { 'Content-Length': 0, ...headers } });
  for (const h of [{}, { Origin: 'http://boese.example' }, { Origin: 'null' }, { Origin: 'http://projekte' }, { Origin: 'http://' + HOST, 'Sec-Fetch-Site': 'cross-site' }]) assert.equal((await post(h)).status, 403, JSON.stringify(h));
  // 503: got through to the pages, there is no checker in this test
  assert.equal((await post({ Origin: 'http://' + HOST })).status, 503);
  assert.equal((await post({ Origin: 'https://' + HOST, 'X-Forwarded-Proto': 'https' })).status, 503);
  assert.equal((await mit('/' + S + '/changelog/done', { method: 'POST', body: '[1]', headers: { Origin: 'http://' + HOST } })).status, 404, 'offene Listen gibt es hier nicht');
});

test('Teilstücke, unveränderte Dateien und große Dateien gehen durch das Tor', async () => {
  const p = '/' + S + '/mockups/gross.bin', ganz = await mit(p);
  assert.equal(ganz.text.length, GEHEIM.length + 3_000_000);
  const teil = await mit(p, { headers: { Range: 'bytes=0-5' } });
  assert.deepEqual([teil.status, teil.text], [206, GEHEIM.slice(0, 6)]);
  assert.equal((await mit(p, { headers: { 'If-None-Match': ganz.headers.etag } })).status, 304);
  for (const h of [{ Range: 'bytes=0-5' }, { 'If-None-Match': ganz.headers.etag }]) assert.equal((await hole(p, { headers: h })).status, 401);
});

test('Herkunft: jedes Feld geprüft, offene Liste ohne PC', async () => {
  const text = (await mit('/_api/projekte')).text, von = (n) => JSON.parse(text).projekte.find((p) => p.ordner === n);
  const zeit = '2026-01-02T03:04:05.000Z';
  assert.deepEqual(von(PROJEKT).herkunft, { quelle: 'pc', stand: zeit, geprueft: zeit, fehler: null });
  assert.deepEqual([von('Nurliste').herkunft, von('Nurliste').liste], [{ quelle: 'github', stand: zeit, geprueft: zeit, fehler: 'GitHub antwortet nicht.' }, { kanal: 'nightly', zeilen: 7 }]);
  assert.ok(!text.includes('-FELD'));
});

test('Der PC-Teil fehlt im Server ganz', () => {
  const conf = readFileSync(join(repo, 'image/nginx.conf'), 'utf8') + readFileSync(join(repo, 'server/teile/orte.conf'), 'utf8') + readFileSync(join(repo, 'server/teile/grund.conf'), 'utf8');
  assert.ok(!/host\.docker\.internal|@liste|resolver /.test(conf));
});

test('Rechte der Dateien, und der Einrichtungscode ist weg', async () => {
  const { stdout } = await docker('exec', ZENTRALE, 'stat', '-c', '%a %u %n', '/daten/zentrale', '/daten/zentrale/konto.json', '/daten/zentrale/pc-code', '/daten/zentrale/sitzungen.json');
  assert.equal(stdout, '700 99 /daten/zentrale\n600 99 /daten/zentrale/konto.json\n600 99 /daten/zentrale/pc-code\n600 99 /daten/zentrale/sitzungen.json\n');
  assert.equal((await docker('exec', ZENTRALE, 'ls', '/daten/zentrale')).stdout, 'konto.json\npc-code\nsitzungen.json\n');
});

test('Zentrale steht: auch mit gültiger Sitzung kommt nichts heraus, danach geht es weiter', async () => {
  await docker('stop', '-t', '3', ZENTRALE);
  await alle([...Object.keys(LESBAR), ...NIE, ...UMWEGE], async (p) => { const a = await mit(p, { headers: { Accept: 'text/html' } }); dicht(a, p); assert.notEqual(a.status, 302, p); });
  for (const p of [...Object.keys(LESBAR), '/_api/lebt', '/_api/konto/stand', '/_api/empfang/x']) assert.equal((await mit(p)).status, 503, p);
  await docker('start', ZENTRALE);
  await zentraleBereit();
  assert.equal((await mit('/_api/projekte')).status, 200);
});

test('Im Log steht nichts Geheimes', async () => {
  const log = await Promise.all([TOR, ZENTRALE].map((c) => docker('logs', c).then((r) => r.stdout + r.stderr)));
  for (const geheim of [PASSWORT, keks.split(';')[0].split('=')[1], GEHEIM]) assert.ok(!log.join().includes(geheim));
});

test('Echter Start mit den Quellen: antwortet, hört nur innen, endet sauber; ohne jede Einstellung, aber nicht mit einer falschen', async () => {
  const name = NAME + '-echt', app = ['zentrale/src', 'pruefer/src', 'server/njs'].flatMap((o) => ['-v', slash(join(repo, o)) + ':/app/' + o + ':ro']);
  const start = (...mehr) => ['run', '--name', name, '--label', 'description=Test der Anmeldung von Projuvo: echter Start.', '--user', '99:100', '--read-only', '--cap-drop', 'ALL', '--tmpfs', '/daten:uid=99,gid=100', '--tmpfs', '/projekte:uid=99,gid=100', ...mehr, ...app, 'node:26-alpine', 'node', '/app/zentrale/src/dienst.mjs'];
  try {
    await docker(...start('-d'));
    const innen = (host) => docker('exec', name, 'wget', '-qO-', '-T', '2', 'http://' + host + ':8090/_api/lebt').then((r) => r.stdout, () => null);
    await warteAuf(async () => (await innen('127.0.0.1')) === 'ok\n', 'echter Start');
    await new Promise((ok) => setTimeout(ok, 1500)); // a source that cannot start would end it now
    assert.equal(await innen('127.0.0.1'), 'ok\n');
    const ip = (await docker('exec', name, 'hostname', '-i')).stdout.trim().split(' ')[0];
    assert.equal(await innen(ip), null, 'von außen nicht erreichbar');
    await docker('stop', '-t', '8', name);
    assert.equal((await docker('inspect', '-f', '{{.State.ExitCode}}', name)).stdout.trim(), '0');
    await docker('rm', '-f', name);
    await assert.rejects(docker(...start('--rm', '-e', 'ADRESSEN=http://nas')), (f) => f.code === 1 && /startet nicht:\n- ADRESSEN enthält/.test(f.stderr));
  } finally { await docker('rm', '-f', name).catch(() => {}); }
});
