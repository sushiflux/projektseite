// The frame around a Mockup-Zentrale: a few lines more in this one page, every other file as it lies on the disk.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, utimesSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import haus from '../../server/njs/haus.js';
import { hole, starten } from './umgebung.js';

const PORT = 18485, ZEILE = '<script src="/_seite/haus.js" data-projekt="Alpha" defer></script>\n';
const SEITE = '<!doctype html><meta charset="utf-8"><title>Zentrale ü</title><body><p>Text mit </body> darin</p>\r\n<script src="_zentrale/daten.js"></script>\n<script src="_zentrale/app.js"></script>\n</body>\n</html>\n';
let u, mockups;
before(async () => { u = await starten('f', PORT); mockups = join(u.ordner.projekte, 'Alpha/intern/mockups'); });
after(() => u && u.beenden());
const setze = (inhalt, projekt = 'Alpha') => { const ziel = join(u.ordner.projekte, projekt, 'intern/mockups/index.html'); writeFileSync(ziel, inhalt); return ziel; };
const get = (pfad, headers = {}, method = 'GET') => hole(PORT, pfad, { headers, method });
// what the library shows comes as data in front of the line; the tests of the other lines take it out again
const DATEN = /<script type="application\/json" id="projuvo-stand">([^<]*)<\/script>\n/;
const ohne = (text) => text.replace(DATEN, '');
const RAHMEN = { 'Sec-Fetch-Dest': 'iframe' };

test('Zentrale: die Zeile steht vor dem letzten </body>, sonst ändert sich nichts', async () => {
  const ziel = setze(SEITE), vorher = statSync(ziel).mtimeMs;
  const i = SEITE.lastIndexOf('</body>'), soll = SEITE.slice(0, i) + ZEILE + SEITE.slice(i);
  for (const pfad of ['/alpha/mockups/', '/alpha/mockups/index.html']) {
    const a = await get(pfad);
    assert.deepEqual([a.status, ohne(a.text)], [200, soll], pfad);
    assert.equal(Number(a.headers['content-length']), Buffer.byteLength(a.text));
    assert.equal(a.headers['content-type'], 'text/html; charset=utf-8');
    assert.equal(a.headers['cache-control'], 'no-cache');
    assert.equal(a.headers['x-content-type-options'], 'nosniff');
  }
  assert.equal(readFileSync(ziel, 'utf8'), SEITE, 'die Datei selbst bleibt');
  assert.equal(statSync(ziel).mtimeMs, vorher);
});

test('Die Bibliothek bekommt Namen, Zahlen und Tage, keine Titel, keine Pfade und keine Funde', async () => {
  setze(SEITE);
  const a = await get('/alpha/mockups/'), stand = JSON.parse(DATEN.exec(a.text)[1]), liste = JSON.parse((await get('/_api/projekte')).text).projekte;
  assert.deepEqual(stand.projekte.map((p) => p.ordner), liste.map((p) => p.ordner));
  for (const [i, p] of stand.projekte.entries()) {
    assert.deepEqual(Object.keys(p), ['ordner', 'pfad', 'mockups', 'liste', 'zuletzt', 'arbeitstage', 'marke']);
    assert.deepEqual([p.pfad, p.zuletzt, p.arbeitstage, p.marke, p.liste], [liste[i].pfad, liste[i].zuletzt, liste[i].arbeitstage, liste[i].marke, !!liste[i].liste]);
    // the numbers only: the overview also names the open mockups, and those titles are not for the scripts of another project
    const z = liste[i].mockups && liste[i].mockups.zahlen;
    assert.deepEqual(p.mockups, liste[i].mockups && { zahlen: z && { alle: z.alle, offen: z.offen, bau: z.bau, fertig: z.fertig } });
  }
  assert.deepEqual(Object.keys(stand.sicherheit), stand.projekte.map((p) => p.ordner));
  for (const s of Object.values(stand.sicherheit)) assert.deepEqual(Object.keys(s), ['stand', 'geprueft', 'alt', 'teils', 'zahlen']);
});

test('In einem Rahmen stehen keine Angaben über die anderen Projekte', async () => {
  setze(SEITE);
  assert.match((await get('/alpha/mockups/', { 'Sec-Fetch-Dest': 'document' })).text, DATEN);
  for (const ziel of ['iframe', 'frame', 'empty', 'embed']) {
    const a = await get('/alpha/mockups/', { 'Sec-Fetch-Dest': ziel });
    assert.deepEqual([a.status, DATEN.test(a.text), a.text.includes(ZEILE)], [200, false, true], ziel);
  }
});

test('Die Angaben können die Seite nicht verlassen', () => {
  const stand = { projekte: [{ ordner: '</script><script>alert(1)</script><!--' }] };
  const aus = haus.einfuegen(Buffer.from(SEITE), 'Alpha', stand).toString();
  assert.deepEqual(JSON.parse(DATEN.exec(aus)[1]), stand);
  assert.equal(aus.split('<script').length, SEITE.split('<script').length + 2);
});

test('Dieselbe strenge Regel wie bei jeder anderen Mockup-Datei', async () => {
  setze(SEITE);
  const [a, b] = [await get('/alpha/mockups/'), await get('/alpha/mockups/zahlen.txt')];
  assert.match(a.headers['content-security-policy'], /connect-src 'none'; form-action 'none'.*sandbox allow-scripts/);
  assert.equal(a.headers['content-security-policy'], b.headers['content-security-policy']);
});

test('HEAD, ETag und 304, keine Teilstücke', async () => {
  const ziel = setze(SEITE), a = await get('/alpha/mockups/'), h = await get('/alpha/mockups/', {}, 'HEAD');
  assert.deepEqual([h.status, h.text, h.headers['content-length'], h.headers.etag], [200, '', a.headers['content-length'], a.headers.etag]);
  for (const m of [a.headers.etag, 'W/' + a.headers.etag, '"x", ' + a.headers.etag, '*']) {
    const n = await get('/alpha/mockups/', { 'If-None-Match': m });
    assert.deepEqual([n.status, n.text, n.headers.etag], [304, '', a.headers.etag], m);
    assert.ok(n.headers['content-security-policy']);
  }
  assert.equal((await get('/alpha/mockups/', { 'If-None-Match': '"anders"' })).status, 200);
  const teil = await get('/alpha/mockups/', { Range: 'bytes=0-3' });
  assert.deepEqual([teil.status, teil.text], [200, a.text]);
  utimesSync(ziel, new Date(), new Date(Date.now() + 5000));
  assert.equal((await get('/alpha/mockups/')).headers.etag, a.headers.etag, 'derselbe Inhalt, derselbe ETag');
  setze(SEITE.replace('Zentrale ü', 'Zentrale ö'));
  assert.notEqual((await get('/alpha/mockups/')).headers.etag, a.headers.etag, 'geänderte Datei, anderer ETag');
  setze(SEITE);
  assert.notEqual((await get('/alpha/mockups/', RAHMEN)).headers.etag, a.headers.etag, 'andere Angaben, anderer ETag');
});

test('Ohne </body>, ohne Zentrale oder zu groß: die Datei kommt Byte für Byte', async () => {
  const groesse = 1100 * 1024;
  for (const [was, inhalt] of Object.entries({ 'ohne </body>': SEITE.replaceAll('</body>', ''), 'keine Zentrale': SEITE.replaceAll('_zentrale/app.js', 'eigenes.js'), 'zu groß': 'x'.repeat(groesse) + SEITE, leer: '' })) {
    setze(inhalt);
    const a = await get('/alpha/mockups/');
    assert.equal(a.status, 200, was);
    assert.ok(a.text === inhalt, was);
    assert.equal(a.headers['content-security-policy'].includes('sandbox allow-scripts'), true);
  }
});

test('Zentrale mit Kopf: das Aussehen der Seite wird vor </head> vorab geholt, der Rest bleibt', async () => {
  const kopf = '<!doctype html><head><title>Z</title>', rest = '</head><body><!-- </head> --><script src="_zentrale/app.js"></script>';
  setze(kopf + rest + '</body></html>');
  assert.match(haus.VORAB, /ps-wait[^]*as="style" href="\/_seite\/zentrale\.css">/);
  assert.equal(ohne((await get('/alpha/mockups/')).text), kopf + haus.VORAB + rest + ZEILE + '</body></html>');
});

test('Ungültiges UTF-8 bleibt Byte für Byte erhalten', async () => {
  const roh = Buffer.concat([Buffer.from([0xff, 0xfe, 0xc3, 0x28, 0x00]), Buffer.from(SEITE)]);
  setze(roh);
  const a = await fetch('http://127.0.0.1:' + PORT + '/alpha/mockups/').catch(() => null);
  assert.equal(a.status, 421, 'fremder Name bleibt gesperrt');
  const { request } = await import('node:http');
  const b = await new Promise((ok, nein) => request({ host: '127.0.0.1', port: PORT, path: '/alpha/mockups/', headers: { Host: 'projekte', ...RAHMEN } }, (r) => { const t = []; r.on('data', (d) => t.push(d)); r.on('end', () => ok(Buffer.concat(t))); }).on('error', nein).end());
  const i = roh.lastIndexOf('</body>');
  assert.ok(b.equals(Buffer.concat([roh.subarray(0, i), Buffer.from(ZEILE), roh.subarray(i)])));
});

test('Alle anderen Dateien unverändert, auch andere Seiten mit demselben Inhalt', async () => {
  setze(SEITE);
  mkdirSync(join(mockups, '_zentrale'), { recursive: true });
  const dateien = { 'andere.html': SEITE, 'unter/index.html': SEITE, '_zentrale/index.html': SEITE, '_zentrale/app.js': '/* _zentrale/app.js </body> */', 'text.txt': SEITE, 'INDEX.html.bak': SEITE };
  for (const [pfad, inhalt] of Object.entries(dateien)) writeFileSync(join(mockups, pfad), inhalt);
  for (const [pfad, inhalt] of Object.entries(dateien)) assert.ok((await get('/alpha/mockups/' + pfad)).text === inhalt, pfad);
  const teil = await get('/alpha/mockups/andere.html', { Range: 'bytes=0-8' });
  assert.deepEqual([teil.status, teil.text], [206, '<!doctype']);
});
