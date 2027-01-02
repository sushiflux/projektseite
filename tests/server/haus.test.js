// The frame around a Mockup-Zentrale: a few lines more in this one page, every other file as it lies on the disk. And the
// library beside it, a page of its own that no script of a mockup can look into.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, utimesSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import bibliothek from '../../server/njs/bibliothek.js';
import haus from '../../server/njs/haus.js';
import regel from '../../server/njs/regel.js';
import { hole, starten } from './umgebung.js';

const HOST = 'alpha.projekte.localhost', HEIM = { haupt: 'http://projekte.localhost', host: 'projekte.localhost', pfad: 'alpha', design: 'modern' };
const PORT = 18485, ZEILE = '<script src="/_seite/heim.js" data-haupt="http://projekte.localhost" data-design="modern" defer></script>\n<script src="/_seite/haus.js" data-projekt="Alpha" defer></script>\n';
const SEITE = '<!doctype html><meta charset="utf-8"><title>Zentrale ü</title><body><p>Text mit </body> darin</p>\r\n<script src="_zentrale/daten.js"></script>\n<script src="_zentrale/app.js"></script>\n</body>\n</html>\n';
const web = join(resolve(dirname(fileURLToPath(import.meta.url)), '../..'), 'web');
let u, mockups;
before(async () => { u = await starten('f', PORT, { web }); mockups = join(u.ordner.projekte, 'Alpha/intern/mockups'); });
after(() => u && u.beenden());
const setze = (inhalt, projekt = 'Alpha') => { const ziel = join(u.ordner.projekte, projekt, 'intern/mockups/index.html'); writeFileSync(ziel, inhalt); return ziel; };
const get = (pfad, headers = {}, method = 'GET') => hole(PORT, pfad, { headers, method });
// what is known about this project comes as data in front of the line; the tests of the other lines take it out again
const DATEN = /<script type="application\/json" id="projuvo-projekt">([^<]*)<\/script>\n/;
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

const ANDERE = /beta|defekt|mit leer|mit%20leer|%C3%BCbung|übung/i;

test('In der Seite steht nur das eigene Projekt, wer auch fragt', async () => {
  setze(SEITE);
  const eigen = JSON.parse((await get('/_api/projekte')).text).projekte.find((p) => p.ordner === 'Alpha');
  for (const ziel of [undefined, 'document', 'iframe', 'empty']) {
    const a = await get('/alpha/mockups/', ziel ? { 'Sec-Fetch-Dest': ziel } : {});
    assert.deepEqual(JSON.parse(DATEN.exec(a.text)[1]), { ordner: 'Alpha', pfad: 'alpha', marke: eigen.marke }, String(ziel));
    assert.doesNotMatch(a.text + JSON.stringify(a.headers), ANDERE, String(ziel));
  }
});

const STAND = /<script type="application\/json" id="projuvo-stand">([^<]*)<\/script>\n/;

test('Die Bibliothek: Namen, Zahlen und Tage, keine Titel, keine Pfade und keine Funde', async () => {
  const a = await get('/_bibliothek/?p=alpha'), stand = JSON.parse(STAND.exec(a.text)[1]), liste = JSON.parse((await get('/_api/projekte')).text).projekte;
  assert.deepEqual([a.status, a.headers['content-type'], a.headers['cache-control']], [200, 'text/html; charset=utf-8', 'no-store']);
  assert.deepEqual(stand.projekte.map((p) => p.ordner), liste.map((p) => p.ordner));
  for (const [i, p] of stand.projekte.entries()) {
    assert.deepEqual(Object.keys(p), ['ordner', 'pfad', 'mockups', 'liste', 'zuletzt', 'arbeitstage', 'marke']);
    assert.deepEqual([p.pfad, p.zuletzt, p.arbeitstage, p.marke, p.liste], [liste[i].pfad, liste[i].zuletzt, liste[i].arbeitstage, liste[i].marke, !!liste[i].liste]);
    const z = liste[i].mockups && liste[i].mockups.zahlen;
    assert.deepEqual(p.mockups, liste[i].mockups && { zahlen: z && { alle: z.alle, offen: z.offen, bau: z.bau, fertig: z.fertig } });
  }
  assert.deepEqual(Object.keys(stand.sicherheit), stand.projekte.map((p) => p.ordner));
  for (const s of Object.values(stand.sicherheit)) assert.deepEqual(Object.keys(s), ['stand', 'geprueft', 'alt', 'teils', 'zahlen']);
  assert.equal(stand.tor, false);
});

test('Die Bibliothek ist abgeschottet: eigene Herkunft, nichts nachladen, nur die eigenen Skripte', async () => {
  const a = await get('/_bibliothek/?p=alpha'), csp = a.headers['content-security-policy'], teile = Object.fromEntries(csp.split('; ').map((t) => [t.split(' ')[0], t.split(' ').slice(1)]));
  assert.deepEqual(teile.sandbox, ['allow-scripts', 'allow-top-navigation-by-user-activation'], 'nie allow-same-origin');
  assert.deepEqual([teile['default-src'], teile['connect-src'], teile['form-action'], teile['base-uri'], teile['frame-ancestors'], teile['img-src'], teile['font-src']], [["'none'"], ["'none'"], ["'none'"], ["'none'"], ['http://' + HOST], ['data:'], ['data:']]);
  // beside nothing else: no project, an unknown one, and an umlaut with a port
  for (const [p, eltern] of [['', "'none'"], ['?p=gibtsnicht', "'none'"], ['?p=%25zz', "'none'"], ['?p=%25C3%25BCbung', 'http://xn--bung-zra.projekte.localhost:81']]) assert.ok((await get('/_bibliothek/' + p, { Host: 'projekte:81' })).headers['content-security-policy'].includes('frame-ancestors ' + eltern + ';'), p);
  const inhalte = { 'script-src': [...a.text.matchAll(/<script>([^]*?)<\/script>/g)], 'style-src': [...a.text.matchAll(/<style>([^]*?)<\/style>/g)] };
  for (const [art, treffer] of Object.entries(inhalte)) {
    assert.equal(treffer.length, 1, art);
    assert.deepEqual(teile[art], ["'sha256-" + createHash('sha256').update(treffer[0][1]).digest('base64') + "'"], art);
  }
  assert.doesNotMatch(a.text.replace(STAND, ''), /(?:src|href)="\/_|url\((?!data:|#|"data:)/, 'nichts zum Nachladen');
  // as what it is meant for only, and only to be read
  for (const ziel of ['document', 'empty', 'script', 'image', 'style', 'object', 'embed']) assert.equal((await get('/_bibliothek/', { 'Sec-Fetch-Dest': ziel })).status, 404, ziel);
  assert.equal((await get('/_bibliothek/', RAHMEN)).status, 200);
  assert.equal((await get('/_bibliothek/', { 'Content-Length': 0 }, 'POST')).status, 405);
  const kopf = await get('/_bibliothek/', {}, 'HEAD');
  assert.deepEqual([kopf.status, kopf.text, kopf.headers['content-length']], [200, '', String(bibliothek.GROESSE)]);
  for (const pfad of ['/_bibliothek', '/_bibliothek/x', '/_bibliothek/index.html', '/_Bibliothek/']) assert.equal((await get(pfad)).status, 404, pfad);
  assert.equal((await get('/_bibliothek/', { Host: 'boese.example' })).status, 421);
});

test('Die Bibliothek ist immer gleich groß, auch mit Logos und vielen Projekten', async () => {
  assert.equal(Buffer.byteLength((await get('/_bibliothek/')).text), bibliothek.GROESSE);
  const lies = (name) => readFileSync(join(web, name)), wie = { dunkel: true, schmal: true, tor: true };
  const projekt = (i, marke) => ({ ordner: 'Übung ' + i, pfad: 'p' + i, mockups: null, liste: false, zuletzt: null, arbeitstage: [], marke: { logo: marke && { hell: `/p${i}/_marke/logo-hell`, dunkel: `/p${i}/_marke/logo-dunkel` }, wortmarke: null } });
  const gross = Object.fromEntries([...Array(40).keys()].map((i) => ['p' + i, 100_000 + i * 50_000]));
  const viele = [...Array(40).keys()].map((i) => projekt(i, true)), { bilder, gleich } = bibliothek.logos(viele, (p) => ({ weg: p.pfad, svg: false, groesse: gross[p.pfad], lesen: () => Buffer.alloc(gross[p.pfad]) }));
  // the smallest first, as many as fit; the same file for both grounds stands in the page once
  assert.ok(Object.keys(bilder).length > 3 && Object.keys(bilder).length < 12 && bilder['/p0/_marke/logo-hell'] && !bilder['/p39/_marke/logo-hell']);
  assert.equal(gleich['/p0/_marke/logo-dunkel'], '/p0/_marke/logo-hell');
  for (const [stand, mit] of [[null, { bilder: {}, gleich: {} }], [{ projekte: [], sicherheit: {} }, { bilder: {}, gleich: {} }], [{ projekte: viele, sicherheit: {} }, { bilder, gleich }],
    [{ projekte: [...Array(20_000).keys()].map((i) => projekt(i)), sicherheit: {} }, { bilder, gleich }]]) {
    assert.equal(Buffer.byteLength(bibliothek.seite(lies, wie, stand, mit).inhalt), bibliothek.GROESSE, String(stand && stand.projekte.length));
  }
  const fremd = '</script><script>alert(1)</script><!--', seite = bibliothek.seite(lies, wie, { projekte: [{ ordner: fremd }], sicherheit: {} }, { bilder: {}, gleich: {} }).inhalt;
  assert.ok(!seite.includes(fremd));
  assert.equal(JSON.parse(STAND.exec(seite)[1]).projekte[0].ordner, fremd);
});

test('Die Seiten selbst bringen den letzten Stand mit, Mockups kommen an ihn nicht heran', async () => {
  await get('/_api/projekte');
  for (const pfad of ['/', '/alpha/', '/gibtsnicht/', '/_seite/ueber.html', '/_seite/konto.html']) {
    const a = await get(pfad);
    assert.deepEqual(JSON.parse(STAND.exec(a.text)[1]).projekte, JSON.parse(STAND.exec((await get('/_bibliothek/')).text)[1]).projekte, pfad);
    assert.match(a.headers['content-security-policy'], /frame-ancestors 'none'/, pfad);
    assert.equal(a.headers['cache-control'], 'no-store', pfad);
    assert.doesNotMatch((await get(pfad, { Cookie: 'design=kachel' })).text, STAND, pfad);
  }
});

test('Die Angaben können die Seite nicht verlassen', () => {
  const stand = { ordner: '</script><script>alert(1)</script><!--' };
  const aus = haus.einfuegen(Buffer.from(SEITE), 'Alpha', stand).toString();
  assert.deepEqual(JSON.parse(DATEN.exec(aus)[1]), stand);
  assert.equal(aus.split('<script').length, SEITE.split('<script').length + 2);
});

const regelVon = (a) => Object.fromEntries(a.headers['content-security-policy'].split('; ').map((t) => [t.split(' ')[0], t.split(' ').slice(1)]));

test('Jede Datei darf nur den Ordner ihres Projekts laden, die Startseite dazu genau die Dateien ihres Rahmens', async () => {
  setze(SEITE);
  const eigen = 'alpha.projekte.localhost/alpha/mockups/';
  for (const pfad of ['zahlen.txt', 'bilder/hell.png', 'unter/', 'modul.mjs']) {
    const t = regelVon(await get('/alpha/mockups/' + pfad));
    for (const art of ['script-src', 'style-src', 'font-src', 'media-src', 'frame-src', 'manifest-src', 'base-uri']) assert.deepEqual(t[art].filter((q) => !/^('unsafe-inline'|data:|blob:)$/.test(q)), [eigen], pfad + ' ' + art);
    assert.deepEqual(t['img-src'], [eigen, 'alpha.projekte.localhost/alpha/_marke/', 'data:', 'blob:'], pfad);
    for (const art of ['default-src', 'connect-src', 'form-action', 'object-src', 'worker-src']) assert.deepEqual(t[art], ["'none'"], pfad + ' ' + art);
    assert.deepEqual([t['frame-ancestors'], t.sandbox.includes('allow-top-navigation-by-user-activation'), t.sandbox.some((f) => /popups/.test(f))], [["'self'"], false, false], pfad);
  }
  for (const [keks, braucht] of [['', haus.BRAUCHT], ['__Host-projuvo=kachel.', haus.BRAUCHT_KACHEL]]) {
    const a = await get('/alpha/mockups/', { Cookie: keks }), t = regelVon(a);
    assert.equal(a.headers['content-security-policy'], regel.mockup(HOST, 'alpha', haus.mitHeim(braucht), 'projekte.localhost'));
    const genannt = Object.values(t).flat().filter((q) => q.includes('/'));
    assert.deepEqual(genannt.filter((q) => !q.startsWith(HOST + '/alpha/') && !/^alpha\.projekte\.localhost\/_seite\/[\w/-]+\.(js|css|woff2|svg|png)$/.test(q)).sort(), (keks ? [] : ['projekte.localhost/_bibliothek/']).concat('projekte.localhost/_modus/'), 'nur ganze Dateien, von der Seite nur die Bibliothek und hell oder dunkel');
    assert.deepEqual(t['connect-src'], ['projekte.localhost/_modus/']);
    for (const q of genannt.filter((q) => q.includes('/_seite/'))) assert.equal((await get(q.slice(HOST.length), { Host: HOST })).status, 200, q);
    assert.equal(t['frame-src'].includes('projekte.localhost/_bibliothek/'), !keks);
    assert.equal(t.sandbox.includes('allow-top-navigation-by-user-activation'), !keks);
  }
});

test('Die Regel nennt Namen mit Sonderzeichen und den Rechner so, wie der Browser sie kennt', async () => {
  for (const [pfad, soll] of [['/%C3%BCbung/mockups/', 'xn--bung-zra.projekte.localhost/%C3%BCbung'], ['/mit%20leer;100%25/mockups/', 'mit-leer-100--3ec2e5018c.projekte.localhost/mit%20leer%3B100%25']]) {
    assert.deepEqual(regelVon(await get(pfad))['base-uri'], [soll + '/mockups/'], pfad);
  }
  for (const h of [HOST, HOST + ':80', HOST + ':18485']) assert.deepEqual(regelVon(await get('/alpha/mockups/zahlen.txt', { Host: h }))['base-uri'], [h + '/alpha/mockups/'], h);
  for (const h of ['192.0.2.10:8080', 'projekte.example.org', 'a-b.example:1']) assert.ok(regel.mockup(h, 'alpha').includes("base-uri " + h + '/alpha/mockups/;'), h);
  // nothing else may come into a header, and where no policy can name the address nothing of a mockup is sent
  for (const h of ['', undefined, '[2001:db8::1]', '[::1]:8080', "a; script-src *", 'a b', 'a\r\nX: y', 'a,b', '*', "'self'", 'a/b', '-', 'a:123456']) assert.equal(regel.mockup(h, 'alpha'), null, String(h));
  assert.ok(regel.mockup('projekte', encodeURIComponent("o'neil (1)!*")).includes('projekte/o%27neil%20%281%29%21%2A/mockups/'));
});

test('Ein verschlüsselter Schrägstrich führt nicht aus dem Ordner, den die Regel nennt', async () => {
  for (const weg of ['..%2f..%2falpha%2f_marke%2flogo-hell', '..%2f..%2fbeta%2f', '..%2f..%2f_bibliothek%2f', '..%2F..%2F_api%2Fprojekte', 'unter%2findex.html', '..%5c..%5cbeta', '%2e%2e%2f%2e%2e%2f_api/projekte', 'x/..%2f..%2f..%2f']) {
    const a = await get('/alpha/mockups/' + weg);
    assert.deepEqual([a.status, a.text], [404, 'Nicht gefunden.\n'], weg);
  }
  assert.equal((await get('/alpha/mockups/zahlen.txt?x=%2f..%5c')).status, 200, 'hinter dem Fragezeichen ist es nur Text');
});

test('Keine Seite erfährt, welche zu ihr geführt hat', async () => {
  for (const pfad of ['/', '/alpha/mockups/', '/alpha/mockups/zahlen.txt', '/_bibliothek/', '/_seite/ueber.html', '/gibt/es/nicht', '/_api/projekte']) assert.equal((await get(pfad)).headers['referrer-policy'], 'no-referrer', pfad);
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
  assert.equal((await get('/alpha/mockups/')).headers.etag, a.headers.etag);
  const mitMarke = (marke) => haus.marke(haus.einfuegen(Buffer.from(SEITE), 'Alpha', { ordner: 'Alpha', pfad: 'alpha', marke }));
  assert.notEqual(mitMarke({ logo: null }), mitMarke({ logo: { hell: '/alpha/_marke/logo-hell', dunkel: '/alpha/_marke/logo-dunkel' } }), 'andere Angaben, anderer ETag');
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
  assert.equal(ohne((await get('/alpha/mockups/')).text), kopf + haus.VORAB + haus.umzug(HEIM) + rest + ZEILE + '</body></html>');
});

test('Ungültiges UTF-8 bleibt Byte für Byte erhalten', async () => {
  const roh = Buffer.concat([Buffer.from([0xff, 0xfe, 0xc3, 0x28, 0x00]), Buffer.from(SEITE)]);
  setze(roh);
  const a = await fetch('http://127.0.0.1:' + PORT + '/alpha/mockups/').catch(() => null);
  assert.equal(a.status, 421, 'fremder Name bleibt gesperrt');
  const { request } = await import('node:http');
  const b = await new Promise((ok, nein) => request({ host: '127.0.0.1', port: PORT, path: '/alpha/mockups/', headers: { Host: HOST, ...RAHMEN } }, (r) => { const t = []; r.on('data', (d) => t.push(d)); r.on('end', () => ok(Buffer.concat(t))); }).on('error', nein).end());
  const i = roh.lastIndexOf('</body>');
  const daten = Buffer.from(DATEN.exec(b.toString('latin1'))[0]);
  assert.ok(b.equals(Buffer.concat([roh.subarray(0, i), daten, Buffer.from(ZEILE), roh.subarray(i)])));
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
