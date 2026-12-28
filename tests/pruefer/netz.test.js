// The way out and the downloaded lists, against a small server on this machine.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { dringlichkeit } from '../../pruefer/src/dringlichkeit.mjs';
import { netz } from '../../pruefer/src/netz.mjs';
import { neueste } from '../../pruefer/src/neueste.mjs';
import { osv, zipEintraege } from '../../pruefer/src/osv.mjs';
import { registry } from '../../pruefer/src/registry.mjs';
import { zip } from './hilfen.js';

let s, adresse, antwort, anfragen, ordner, e;
before(async () => { s = createServer((q, a) => { anfragen.push({ url: q.url, method: q.method, kopf: q.headers }); antwort(q, a); }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); adresse = 'http://127.0.0.1:' + s.address().port; });
after(() => { s.closeAllConnections(); s.close(); });
beforeEach((t) => {
  if (ordner) rmSync(ordner, { recursive: true, force: true });
  ordner = mkdtempSync(join(tmpdir(), 'pruefer-netz-'));
  anfragen = [];
  const a = (weg) => adresse + weg;
  e = { datenbank: ordner, zeiten: { frisch: 0, frischNeueste: 0, notvorrat: 3600_000 }, mindestens: { npm: 2, kev: 2, epss: 2 },
    adressen: { osv: a('/osv'), kev: a('/kev'), epss: a('/epss'), ende: a('/ende'), npm: a('/npm'), nuget: a('/nuget'), pypi: a('/pypi'), go: a('/go'), registry: { 'docker.io': a('/reg') }, anmeldung: { 'docker.io': a('/token?service=x') } } };
});
after(() => ordner && rmSync(ordner, { recursive: true, force: true }));
const n = () => netz({ ordner, zeiten: e.zeiten, adressen: e.adressen });

test('Kopie mit ETag: beim zweiten Mal nur nachgefragt, der Absender bleibt allgemein', async () => {
  antwort = (q, a) => { if (q.headers['if-none-match'] === '"1"') { a.statusCode = 304; a.end(); } else { a.setHeader('ETag', '"1"'); a.end('{"a":1}'); } };
  assert.deepEqual([await n().json(adresse + '/npm/x'), await n().json(adresse + '/npm/x')], [{ a: 1 }, { a: 1 }]);
  assert.equal(anfragen[1].kopf['if-none-match'], '"1"');
  assert.equal(anfragen[0].kopf['user-agent'], 'dependency-check/1.0');
  assert.ok(!('cookie' in anfragen[0].kopf) && !('referer' in anfragen[0].kopf));
});

test('Frische Kopie: gar keine Frage. 404 heißt „gibt es nicht“, nicht „Fehler“', async () => {
  antwort = (q, a) => { a.statusCode = 404; a.end(); };
  e.zeiten.frischNeueste = 3600_000;
  assert.deepEqual([await n().json(adresse + '/npm/x'), await n().json(adresse + '/npm/x'), anfragen.length], [null, null, 1]);
});

test('Störung: neuer Versuch, danach die alte Kopie, zu alt nicht mehr', async () => {
  let kaputt = 1;
  antwort = (q, a) => { if (kaputt-- > 0) { a.statusCode = 503; a.end(); } else a.end('{"a":1}'); };
  assert.deepEqual(await n().json(adresse + '/npm/x'), { a: 1 });
  assert.equal(anfragen.length, 2);
  kaputt = 99;
  assert.deepEqual(await n().json(adresse + '/npm/x'), { a: 1 }, 'alte Kopie');
  e.zeiten.notvorrat = 0;
  await assert.rejects(n().json(adresse + '/npm/x'), /Status 503/);
  antwort = (q, a) => a.end('<html>');
  await assert.rejects(n().json(adresse + '/npm/y'), /nicht lesbar/);
});

test('Weiterleitung auf eine fremde Adresse wird nicht befolgt', async () => {
  antwort = (q, a) => { a.statusCode = 302; a.setHeader('Location', 'http://127.0.0.1:1/geheim'); a.end(); };
  await assert.rejects(n().json(adresse + '/npm/x'), /nicht erlaubt/);
  assert.equal(anfragen.length, 1);
  await assert.rejects(n().json('https://boese.example/x'), /nicht erlaubt/);
});

test('Höchstens vier Fragen gleichzeitig', async () => {
  let jetzt = 0, hoch = 0;
  antwort = (q, a) => { hoch = Math.max(hoch, ++jetzt); setTimeout(() => { jetzt--; a.end('{}'); }, 30); };
  const x = n();
  await Promise.all(Array.from({ length: 20 }, (_, i) => x.json(adresse + '/npm/' + i)));
  assert.equal(hoch, 4);
});

test('Datenbank: ganz oder gar nicht', async () => {
  const gut = zip({ 'a.json': '{}', 'b.json': '{}', 'c.json': '{}' });
  assert.equal(await (async () => { const p = join(ordner, 'x.zip'); writeFileSync(p, gut); return zipEintraege(p); })(), 3);
  const frage = () => osv({ e, netz: n(), melde: () => {} }).datenbank('npm');
  const faelle = { 'nicht erreichbar': (q, a) => q.socket.destroy(), leer: (q, a) => a.end(), 'leeres Archiv': (q, a) => a.end(zip({})), 'zu wenige Einträge': (q, a) => a.end(zip({ 'a.json': '{}' })), abgeschnitten: (q, a) => a.end(gut.subarray(0, gut.length - 30)),
    'Länge passt nicht': (q, a) => { a.setHeader('Content-Length', gut.length + 10); a.write(gut); setTimeout(() => q.socket.destroy(), 20); }, 'Prüfsumme falsch': (q, a) => { a.setHeader('x-goog-hash', 'md5=' + createHash('md5').update('x').digest('base64')); a.end(gut); }, 'Fehlerseite': (q, a) => a.end('<html>') };
  for (const [was, f] of Object.entries(faelle)) { antwort = f; await assert.rejects(frage(), /ließ sich nicht laden/, was); assert.deepEqual(readdirSync(join(ordner, 'osv/osv-scalibr/npm')), [], was + ': nichts Halbes bleibt liegen'); }
  antwort = (q, a) => { a.setHeader('x-goog-hash', 'crc32c=AAAA, md5=' + createHash('md5').update(gut).digest('base64')); a.end(gut); };
  await frage();
  antwort = faelle['nicht erreichbar'];
  assert.ok((await frage()).alter < 60_000, 'die ganze, junge Datenbank gilt weiter');
  // damaged on the disk afterwards
  const datei = join(ordner, 'osv/osv-scalibr/npm/all.zip');
  writeFileSync(datei, readFileSync(datei).subarray(0, 40));
  await assert.rejects(frage(), /ließ sich nicht laden/);
  antwort = (q, a) => { assert.equal(q.headers['if-none-match'], undefined, 'eine kaputte Kopie wird ganz neu geholt'); a.end(gut); };
  await frage();
});

test('Dringlichkeit: ohne KEV keine Prüfung, ohne EPSS ein Hinweis, Unvollständiges zählt nicht', async () => {
  const kev = (cves, count = cves.length) => JSON.stringify({ count, vulnerabilities: cves.map((cveID) => ({ cveID })) }), epss = gzipSync('#x\ncve,epss,percentile\nCVE-2020-0001,0.5,0.9\nCVE-2020-0002,1.0E-4,0.1\n');
  let k = kev(['CVE-2020-0001', 'CVE-2020-0003']), p = epss;
  antwort = (q, a) => a.end(q.url === '/kev' ? k : p);
  const lade = () => dringlichkeit({ e, netz: n(), melde: () => {} }).laden();
  const d = await lade();
  assert.deepEqual([d.ausgenutzt('CVE-2020-0001'), d.ausgenutzt('CVE-2020-0002'), d.epss('CVE-2020-0002'), d.epss('CVE-1'), d.luecken], [true, false, 0.0001, null, []]);
  k = '{}'; p = '';
  assert.equal((await lade()).ausgenutzt('CVE-2020-0001'), true, 'die gute Kopie bleibt');
  rmSync(join(ordner, 'listen/epss.csv.gz'));
  assert.match((await lade()).luecken[0], /EPSS/);
  for (const schlecht of ['{}', kev(['CVE-2020-0001', 'CVE-2020-0002'], 100), '<html>', '']) { rmSync(join(ordner, 'listen'), { recursive: true, force: true }); k = schlecht; p = epss; await assert.rejects(lade(), /CISA/); }
});

test('Neueste Version: Namen werden geprüft, bevor sie in eine Adresse kommen; keine Vorabversionen', async () => {
  const f = neueste({ e, netz: n() });
  antwort = (q, a) => a.end(JSON.stringify(q.url === '/npm/vorab' ? { versions: { '1.9.0': {}, '1.10.0': {}, '2.0.0': { deprecated: 'x' }, '3.0.0-beta.1': {} } } : q.url.startsWith('/npm/%40') || q.url.startsWith('/npm/@') ? { version: '2.0.0' } : q.url.startsWith('/nuget') ? { data: [{ id: 'Anderes', version: '9.0.0' }, { id: 'MailKit', version: '5.0.0' }] } : q.url.startsWith('/go') ? { Version: 'v0.0.0-20200101000000-abcdefabcdef' } : { version: '3.0.0-beta.1', info: { version: '4.0' } }));
  assert.deepEqual([await f('npm', '@a/b'), await f('nuget', 'mailkit'), await f('go', 'github.com/Azure/x'), await f('npm', 'vorab'), await f('python', 'x')], ['2.0.0', '5.0.0', null, '1.10.0', '4.0']);
  assert.deepEqual(anfragen.map((x) => x.url), ['/npm/@a%2fb/latest', '/nuget?q=packageid:mailkit&prerelease=false&semVerLevel=2.0.0', '/go/github.com/!azure/x/@latest', '/npm/vorab/latest', '/npm/vorab', '/pypi/x/json']);
  const vorher = anfragen.length;
  for (const [art, name] of [['npm', '../x'], ['npm', 'a/b'], ['npm', 'a?b'], ['npm', ''], ['nuget', 'a&q=b'], ['go', '../../x'], ['go', 'a b/c'], ['python', 'a/b'], ['python', '..'], ['go', 'a.b/./c'], ['image', 'x'], ['__proto__', 'x']]) assert.equal(await f(art, name), null, name);
  assert.equal(anfragen.length, vorher);
});

test('Registry: Zugangsmarke, Prüfsumme per HEAD, Tags über mehrere Seiten, nur bekannte Namen', async () => {
  const r = registry({ e, netz: n() }), img = { host: 'docker.io', pfad: 'library/x', tag: '1' };
  antwort = (q, a) => {
    if (q.url.startsWith('/token')) return a.end('{"token":"T"}');
    if (q.headers.authorization !== 'Bearer T') { a.statusCode = 401; return a.end(); }
    if (q.url.includes('/manifests/1')) { a.setHeader('Docker-Content-Digest', 'sha256:1'); return a.end(); }
    if (q.url.includes('/tags/list') && !q.url.includes('last=')) { a.setHeader('Link', '</reg/v2/library/x/tags/list?last=b>; rel="next"'); return a.end('{"tags":["1","2","bau-abc"]}'); }
    if (q.url.includes('last=b')) return a.end('{"tags":["3"]}');
    a.statusCode = 404; a.end();
  };
  assert.deepEqual([await r.digest(img), await r.digest(img, '9'), await r.tags(img)], ['sha256:1', null, ['1', '2', '3']]);
  assert.equal(anfragen.find((x) => x.url.includes('manifests')).method, 'HEAD');
  assert.deepEqual([r.kennt('docker.io'), r.kennt('boese.example'), r.kennt('constructor')], [true, false, false]);
});
