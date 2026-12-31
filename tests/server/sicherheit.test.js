import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Agent, get } from 'node:http';
import { GEHEIM, hole, starten } from './umgebung.js';

const PORT = 18484, SCHLUESSEL = 'ab'.repeat(24);
let u, pruefer;
before(async () => { u = await starten('e', PORT); pruefer = u.name + '-pruefer'; });
after(() => { if (!u) return; weg(); u.beenden(); });

const vor = (stunden) => new Date(Date.now() - stunden * 3600_000).toISOString();
const MELDUNG = { id: 'GHSA-aaaa-bbbb-cccc', cve: 'CVE-2026-1234', titel: 'Fremder <b>Text</b>', stufe: 'kritisch', ausgenutzt: true, epss: 0.4, behoben: '1.0.1', quelle: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc' };
const FUND = { gruppe: 'dringend', programm: 'beispiel', art: 'npm', version: '1.0.0', ziel: '1.0.1', schad: false, dev: false, ende: null, wo: ['package-lock.json'], meldungen: [MELDUNG] };
const projekt = (mehr = {}) => ({ stand: 'ok', geprueft: vor(1), fehler: null, luecken_im_blick: [], hinweise: [], umfang: { pakete: 3, images: 0 }, zahlen: { dringend: 1, luecke: 0, update: 0, ende: 0 }, funde: [FUND], ...mehr });
const datei = (projekte, mehr = {}) => JSON.stringify({ version: 1, letzte: vor(1), gelungen: vor(1), naechste: vor(-23), fehlversuche: 0, projekte, ...mehr });
const lies = async () => { const a = await hole(PORT, '/_api/sicherheit'); assert.equal(a.status, 200); return { ...JSON.parse(a.text), roh: a.text, kopf: a.headers }; };
const start = (mehr = {}, body) => hole(PORT, '/_api/sicherheit/pruefen', { method: 'POST', body, headers: { Origin: 'http://projekte', 'Content-Length': body?.length ?? 0, ...mehr } });

/** Stands in for the checker: says what `antwort` tells it and logs what reached it. */
function pruefdienst(laeuft, status, warten = 0) {
  weg();
  const skript = `require('http').createServer((q,a)=>{console.log(q.method+' '+q.url+' '+JSON.stringify(q.headers));a.statusCode=q.method==='POST'?(q.headers['x-schluessel']==='${SCHLUESSEL}'?${status}:403):200;setTimeout(()=>a.end('{"ok":true,"laeuft":${laeuft}}'),${warten})}).listen(8080,()=>console.log('bereit'))`;
  execFileSync('docker', ['run', '-d', '--name', pruefer, '--label', 'description=Steht im Test für den Prüfer von Projuvo.', '--network', u.name + '-intern', '--network-alias', 'pruefer', 'node:26-alpine', 'node', '-e', skript], { stdio: 'ignore' });
  while (!log().includes('bereit')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
}
const log = () => execFileSync('docker', ['logs', pruefer], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const weg = () => { try { execFileSync('docker', ['rm', '-f', pruefer], { stdio: 'ignore' }); } catch { /* there was none */ } };

test('Ohne Prüfer und ohne Ergebnis: weg, nie geprüft, der Webserver läuft', async () => {
  const beginn = Date.now(), s = await lies();
  assert.ok(Date.now() - beginn < 4000);
  assert.equal(s.pruefer, 'weg');
  assert.deepEqual([s.letzte, s.naechste], [null, null]);
  assert.deepEqual(Object.keys(s.projekte).sort(), ['Alpha', 'Beta', 'Defekt', 'Mit Leer;100%', 'Übung'], 'nur Projekte mit Kachel');
  assert.ok(Object.values(s.projekte).every((p) => p.stand === 'nie' && p.geprueft === null && p.funde.length === 0));
  assert.equal((await start()).status, 503);
  assert.equal((await hole(PORT, '/_api/projekte')).status, 200);
});

test('Seiten: eigene Adresse je Projekt und über alle', async () => {
  for (const [pfad, status] of [['/sicherheit/', 200], ['/alpha/sicherheit/', 200], ['/gibtsnicht/sicherheit/', 404], ['/leer/sicherheit/', 404], ['/alpha/sicherheit/x', 404]]) assert.equal((await hole(PORT, pfad)).status, status, pfad);
  for (const pfad of ['/sicherheit', '/alpha/sicherheit']) { const a = await hole(PORT, pfad); assert.equal(a.status, 301); assert.equal(a.headers.location, pfad + '/'); }
  assert.match((await hole(PORT, '/sicherheit/')).headers['content-security-policy'], /script-src 'self'/);
});

test('Ergebnis: ohne erreichbaren Prüfer „weg“, die Funde bleiben sichtbar; mit ihm „bereit“ oder „laeuft“', async () => {
  await u.ergebnis({ 'ergebnis.json': datei({ Alpha: projekt() }), schluessel: SCHLUESSEL });
  let s = await lies();
  assert.equal(s.pruefer, 'weg');
  assert.deepEqual(s.projekte.Alpha, { ...projekt({ geprueft: s.projekte.Alpha.geprueft, zahlen: { dringend: 1, luecke: 0, update: 0, ende: 0, hersteller: 0 }, funde: [{ ...FUND, machbar: true, meldungen: [{ ...MELDUNG, bsi: null }] }] }), alt: false, geheimnisse: null, lizenzen: null }, 'ein Ergebnis von früher bleibt gültig');
  assert.equal(s.kopf['cache-control'], 'no-store');
  assert.ok(!s.roh.includes(SCHLUESSEL) && !s.roh.includes(GEHEIM));
  pruefdienst(false, 202);
  assert.equal((await lies()).pruefer, 'bereit');
  pruefdienst(true, 409);
  assert.equal((await lies()).pruefer, 'laeuft');
});

test('Machbar oder beim Hersteller: jeder Fall, die Zahlen passen dazu', async () => {
  const offen = { ...MELDUNG, behoben: null, ausgenutzt: false, stufe: 'hoch' }, zu = { ...offen, behoben: '1.0.1' };
  const f = (programm, mehr) => ({ ...FUND, gruppe: 'luecke', programm, meldungen: [zu], ...mehr });
  const faelle = [
    [f('dringend-offen', { gruppe: 'dringend', ziel: null, meldungen: [{ ...offen, ausgenutzt: true }] }), false],
    [f('schadpaket', { gruppe: 'dringend', ziel: null, schad: true, meldungen: [offen] }), true],
    [f('ganz'), true],
    [f('teilweise', { meldungen: [zu, offen] }), true],
    [f('ohne-ziel', { ziel: null, meldungen: [offen] }), false],
    [f('ziel-hilft-nicht', { ziel: '9.9.9', meldungen: [offen] }), false],
    [f('gemischt', { version: '1.0.0', wo: ['a/package-lock.json'] }), true],
    [f('gemischt', { version: '2.0.0', ziel: null, wo: ['b/package-lock.json'], meldungen: [offen] }), false],
    [f('bild-neu', { art: 'image', version: '2-alpine', ziel: '3-alpine', meldungen: [offen] }), true],
    [f('bild-wartet', { art: 'image', version: 'latest', ziel: null, meldungen: [zu] }), false],
    [f('ende', { gruppe: 'ende', ziel: null, ende: '2026-04-30', meldungen: [] }), true],
    [f('neuer', { gruppe: 'update', meldungen: [] }), true],
  ];
  // the checker counts without knowing the difference: gemischt once, and one file with a suspected key
  const roh = { dringend: 2, luecke: 8, ende: 1, update: 1 };
  const geheimnisse = { stand: 'ok', funde: [{ art: 'GitHub-Token', datei: 'src/config.js', zeile: 12, sicher: false }] };
  await u.ergebnis({ 'ergebnis.json': datei({ Alpha: projekt({ zahlen: roh, funde: faelle.map(([x]) => x), geheimnisse }),
    Beta: projekt({ zahlen: { dringend: 0, luecke: 1, ende: 0, update: 0 }, funde: [f('ohne-ziel', { ziel: null, meldungen: [offen] })] }) }) });
  const { Alpha, Beta } = (await lies()).projekte;
  assert.deepEqual(Alpha.funde.map((x) => [x.programm, x.machbar]), faelle.map(([x, ja]) => [x.programm, ja]));
  assert.deepEqual(Alpha.zahlen, { dringend: 2, luecke: 5, ende: 1, update: 1, hersteller: 4 });
  assert.deepEqual(Beta.zahlen, { dringend: 0, luecke: 0, ende: 0, update: 0, hersteller: 1 });
});

test('Nach der Abfrage ist dieselbe Verbindung sofort wieder frei', async () => {
  await u.ergebnis({ 'ergebnis.json': datei({ Alpha: projekt() }) });
  pruefdienst(false, 202);
  const leitung = new Agent({ keepAlive: true, maxSockets: 1 });
  const eine = (path) => new Promise((ok, nein) => { get({ port: PORT, host: '127.0.0.1', path, agent: leitung, headers: { Host: 'projekte' } }, (a) => { a.resume(); a.on('end', () => ok(a.statusCode)); }).on('error', nein); });
  assert.equal(await eine('/_api/sicherheit'), 200);
  const beginn = Date.now();
  assert.equal(await eine('/_api/status'), 200);
  assert.ok(Date.now() - beginn < 1000, `${Date.now() - beginn} ms`);
  leitung.destroy();
});

test('Ein langsamer Prüfer gilt nicht als weg, ein hängender hält die Antwort nicht auf', async () => {
  await u.ergebnis({ 'ergebnis.json': datei({ Alpha: projekt() }) });
  pruefdienst(false, 202, 1800);
  assert.equal((await lies()).pruefer, 'bereit');
  pruefdienst(false, 202, 30_000);
  const beginn = Date.now();
  assert.equal((await lies()).pruefer, 'weg');
  assert.ok(Date.now() - beginn < 5000);
});

test('Prüfer läuft, aber noch kein Ergebnis: weg, während der ersten Prüfung laeuft', async () => {
  await u.ergebnis({ 'ergebnis.json': null });
  pruefdienst(false, 202);
  assert.equal((await lies()).pruefer, 'weg');
  pruefdienst(true, 409);
  assert.equal((await lies()).pruefer, 'laeuft');
});

test('Alt ist, was vor mehr als 48 Stunden geprüft wurde, auch wenn der Prüfer nichts mehr schreibt', async () => {
  await u.ergebnis({ 'ergebnis.json': datei({ Alpha: projekt({ geprueft: vor(49) }), Beta: projekt({ geprueft: vor(47) }) }) });
  const { projekte } = await lies();
  assert.deepEqual([projekte.Alpha.alt, projekte.Beta.alt], [true, false]);
});

test('Projekte ohne Kachel: nur mit Prüfbarem in Antwort und Seiten', async () => {
  await u.ergebnis({ 'ergebnis.json': datei({ Leer: projekt(), 'Nur-Intern': projekt({ stand: 'nichts', zahlen: { dringend: 0, luecke: 0, update: 0, ende: 0 }, funde: [] }), Weg: projekt(), Alpha: projekt() }) });
  const { projekte } = await lies();
  assert.ok('Leer' in projekte && !('Nur-Intern' in projekte) && !('Weg' in projekte));
  assert.ok(!(await hole(PORT, '/_api/projekte')).text.includes('"Leer"'), 'keine Kachel');
  for (const [pfad, status] of [['/leer/', 200], ['/leer/sicherheit/', 200], ['/leer/changelog/', 404], ['/leer/mockups/', 404], ['/nur-intern/', 404], ['/nur-intern/sicherheit/', 404]]) assert.equal((await hole(PORT, pfad)).status, status, pfad);
});

test('Beschädigte Einträge heißen nie „ok“, die anderen Projekte bleiben', async () => {
  const kaputt = [{ stand: 'gut' }, { geprueft: null }, { geprueft: vor(-48) }, { geprueft: 'gestern' }, { zahlen: { dringend: 0, luecke: 0, update: 0, ende: 0 } }, { zahlen: { dringend: -1, luecke: 0, update: 0, ende: 0 } }, { funde: [] }, { funde: 'x' },
    { funde: [{ ...FUND, gruppe: 'egal' }] }, { funde: [{ ...FUND, art: '<img>' }] }, { funde: [{ ...FUND, programm: 'a\nb' }] }, { funde: [{ ...FUND, meldungen: [{ ...MELDUNG, epss: 7 }] }] }, { funde: [{ ...FUND, meldungen: [{ ...MELDUNG, cve: 'x' }] }] },
    { luecken_im_blick: ['x'.repeat(500)] }, { umfang: null }];
  for (const mehr of kaputt) {
    await u.ergebnis({ 'ergebnis.json': datei({ Alpha: projekt(mehr), Beta: projekt() }) });
    const { projekte } = await lies();
    assert.equal(projekte.Alpha.stand, 'fehler', JSON.stringify(mehr).slice(0, 80));
    assert.match(projekte.Alpha.fehler, /beschädigt/);
    assert.equal(projekte.Beta.stand, 'ok');
  }
});

test('Passwörter, Lizenzen und BSI kommen durch, Unbekanntes und Beschädigtes nicht', async () => {
  const bsi = { id: 'WID-SEC-2026-1234', titel: 'Titel', stufe: 'hoch' }, G = { art: 'GitHub-Token', datei: 'src/x.js', zeile: 12, sicher: true }, L = { programm: 'x', art: 'npm', version: '1', lizenz: null, grund: 'unbekannt', dev: false };
  const neu = (mehr) => projekt({ funde: [{ ...FUND, art: 'cpp', meldungen: [{ ...MELDUNG, bsi }] }], geheimnisse: { stand: 'ok', funde: [G] }, lizenzen: { stand: 'teils', geprueft: 5, funde: [L] }, ...mehr });
  const kaputt = { a: { geheimnisse: { stand: 'ok', funde: [{ ...G, zeile: '12' }] } }, b: { geheimnisse: { stand: 'gut', funde: [] } }, c: { lizenzen: { stand: 'ok', geprueft: -1, funde: [] } }, d: { lizenzen: { stand: 'ok', geprueft: 1, funde: [{ ...L, grund: 'x' }] } },
    e: { funde: [{ ...FUND, meldungen: [{ ...MELDUNG, bsi: { ...bsi, id: 'WID-SEC-2026-1&x=1' } }] }] }, f: { funde: [], zahlen: { dringend: 0, luecke: 0, update: 0, ende: 0 } }, g: { geheimnisse: 7 } };
  await u.ergebnis({ 'ergebnis.json': datei({ Alpha: neu({ geheimnisse: { stand: 'ok', funde: [{ ...G, wert: GEHEIM }] } }), Beta: neu({ funde: [], art: 'x' }) }) });
  let s = await lies();
  assert.deepEqual([s.projekte.Alpha.geheimnisse, s.projekte.Alpha.lizenzen, s.projekte.Alpha.funde[0].meldungen[0].bsi, s.projekte.Alpha.funde[0].art], [{ stand: 'ok', funde: [G] }, { stand: 'teils', geprueft: 5, funde: [L] }, bsi, 'cpp']);
  assert.equal(s.projekte.Beta.stand, 'ok', 'nur ein Passwort, sonst nichts');
  assert.ok(!s.roh.includes(GEHEIM), 'ein Wert käme nicht durch');
  for (const [k, mehr] of Object.entries(kaputt)) { await u.ergebnis({ 'ergebnis.json': datei({ Alpha: neu(mehr) }) }); s = await lies(); assert.equal(s.projekte.Alpha.stand, 'fehler', k); }
});

test('Unbrauchbare Ergebnisdatei: nie geprüft statt alles gut', async () => {
  for (const inhalt of ['', '{', 'null', '[]', '{"version":2,"projekte":{}}', '{"version":1,"projekte":[]}', datei({ Alpha: projekt() }).slice(0, -20), 'kein JSON']) {
    await u.ergebnis({ 'ergebnis.json': inhalt });
    const s = await lies();
    assert.equal(s.pruefer === 'bereit', false, inhalt.slice(0, 30));
    assert.equal(s.projekte.Alpha.stand, 'nie', inhalt.slice(0, 30));
  }
});

test('Quellen: nur https und bekannte Namen, alles andere wird osv.dev', async () => {
  const faelle = { 'https://GitHub.com/advisories/X': 'https://github.com/advisories/X', 'https://boese.example/x': null, 'http://github.com/x': null, 'https://github.com@boese.example/': null, 'https://github.com:444/x': null, 'https://github.com.boese.example/': null, 'javascript:alert(1)': null, 'https://nvd.nist.gov/vuln/detail/CVE-2026-1234': 'https://nvd.nist.gov/vuln/detail/CVE-2026-1234', 7: null };
  await u.ergebnis({ 'ergebnis.json': datei({ Alpha: projekt({ funde: [{ ...FUND, meldungen: Object.keys(faelle).map((quelle) => ({ ...MELDUNG, quelle })) }] }) }) });
  const { projekte } = await lies();
  assert.deepEqual(projekte.Alpha.funde[0].meldungen.map((m) => m.quelle), Object.values(faelle).map((x) => x ?? 'https://osv.dev/vulnerability/GHSA-aaaa-bbbb-cccc'));
});

test('Jetzt prüfen: nur von der eigenen Seite, ohne Inhalt; 202, 409 und 503 kommen durch', async () => {
  await u.ergebnis({ 'ergebnis.json': datei({ Alpha: projekt() }), schluessel: SCHLUESSEL });
  pruefdienst(false, 202);
  for (const kopf of [{ Origin: undefined }, { Origin: 'http://boese.example' }, { Origin: 'null' }, { Origin: 'http://projekte.localhost' }, { Origin: 'https://projekte' }, { Origin: 'http://projekte:81' }]) {
    const headers = { 'Content-Length': 0, ...kopf };
    if (!headers.Origin) delete headers.Origin;
    assert.equal((await hole(PORT, '/_api/sicherheit/pruefen', { method: 'POST', headers })).status, 403, String(kopf.Origin));
  }
  assert.equal((await start({}, '{"a":1}')).status, 403, 'mit Inhalt');
  assert.ok(!log().includes('POST'), 'der Prüfer wurde nie gefragt');
  assert.equal((await start({ 'X-Schluessel': 'x', Cookie: 'a=b' })).status, 202);
  const anfrage = log().split('\n').find((z) => z.startsWith('POST /pruefen'));
  assert.ok(anfrage.includes(SCHLUESSEL) && !anfrage.includes('cookie'));
  const host = 'projekte.localhost:' + PORT;
  assert.equal((await start({ Host: host, Origin: 'http://' + host })).status, 202);
  assert.equal((await start({ Host: 'boese.example', Origin: 'http://boese.example' })).status, 421);
  pruefdienst(true, 409);
  assert.equal((await start()).status, 409);
  await u.ergebnis({ schluessel: 'kaputt' });
  assert.equal((await start()).status, 503, 'ohne Schlüssel');
  for (const method of ['PUT', 'DELETE']) assert.equal((await hole(PORT, '/_api/sicherheit/pruefen', { method, headers: { 'Content-Length': 0 } })).status, 405);
});
