import { after, afterEach, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import net from 'node:net';
import { join } from 'node:path';
import { hole, starten } from './umgebung.js';

const PORT = 18482;
let u;
const offen = [], stumm = [];
before(async () => { u = await starten('c', PORT); });
after(() => u && u.beenden());
afterEach(async () => {
  stumm.splice(0).forEach((c) => c.destroy());
  await Promise.all(offen.splice(0).map((s) => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); })));
  for (const f of readdirSync(u.ordner.listen)) rmSync(join(u.ordner.listen, f));
});

const token = (z) => z.repeat(48);
const datei = (slug) => createHash('sha256').update(slug).digest('hex').slice(0, 32) + '.json';
const melden = (slug, port, z, mehr = {}, name = datei(slug)) => writeFileSync(join(u.ordner.listen, name),
  JSON.stringify({ version: 1, slug, port, token: token(z), kanal: 'nightly', zeilen: 12, pid: 4711, gestartet: '2026-01-01T10:00:00.000Z', ...mehr }));
const lausche = (s) => new Promise((ok) => { offen.push(s); s.listen(0, '127.0.0.1', () => ok(s.address().port)); });

/** Stands in for the program behind an open list; remembers what reached it. */
async function liste(slug, z, { status = { ok: true, slug }, beiAntwort } = {}) {
  const anfragen = [];
  const s = createServer((q, a) => {
    let body = '';
    q.on('data', (d) => { body += d; });
    q.on('end', () => {
      anfragen.push({ method: q.method, url: q.url, headers: q.headers, body });
      if (q.url === `/${token(z)}/status`) a.end(JSON.stringify(status));
      else if (q.method === 'POST' && beiAntwort) beiAntwort(q, a);
      else if (q.url === `/${token(z)}` || q.url === `/${token(z)}/done`) { a.setHeader('Content-Security-Policy', "default-src 'none'"); a.setHeader('Referrer-Policy', 'no-referrer'); a.end('Liste ' + slug); }
      else { a.statusCode = 404; a.end(); }
    });
  });
  return { port: await lausche(s), anfragen, ohneStatus: () => anfragen.filter((x) => !x.url.endsWith('/status')), s };
}
const uebersicht = async () => JSON.parse((await hole(PORT, '/_api/projekte')).text).projekte;
const listeVon = async (ordner) => (await uebersicht()).find((p) => p.ordner === ordner)?.liste ?? null;
const antworten = (pfad, mehr = {}, body = '[1]') => hole(PORT, pfad, { method: 'POST', body, headers: { Origin: 'http://projekte', 'Content-Type': 'application/json', 'X-Liste': 'zufall', ...mehr } });

test('Zwei offene Listen gleichzeitig: Kacheln, Seiten und Antworten', async () => {
  const a = await liste('alpha', 'a'), b = await liste('übung', 'b');
  melden('alpha', a.port, 'a');
  melden('übung', b.port, 'b', { kanal: 'beta', zeilen: 3 });
  const roh = await hole(PORT, '/_api/projekte');
  assert.deepEqual(await listeVon('Alpha'), { kanal: 'nightly', zeilen: 12 });
  assert.deepEqual(await listeVon('Übung'), { kanal: 'beta', zeilen: 3 });
  assert.equal(await listeVon('Beta'), null);
  assert.ok(!roh.text.includes(token('a')) && !roh.text.includes(String(a.port)), 'Zufallspfad und Port bleiben innen');
  const seiten = await Promise.all([hole(PORT, '/alpha/changelog/'), hole(PORT, '/%C3%BCbung/changelog/')]);
  assert.deepEqual(seiten.map((s) => s.text), ['Liste alpha', 'Liste übung']);
  const beide = await Promise.all([antworten('/alpha/changelog/done', {}, '["a"]'), antworten('/%C3%BCbung/changelog/done', {}, '["b"]')]);
  assert.deepEqual(beide.map((s) => s.status), [200, 200]);
  assert.equal(a.anfragen.at(-1).body, '["a"]');
  assert.equal(b.anfragen.at(-1).body, '["b"]');
});

test('Köpfe zur Liste: Host, eigener Name, Origin und X-Liste', async () => {
  const a = await liste('alpha', 'a');
  melden('alpha', a.port, 'a');
  const gefaelscht = { 'X-Projektseite-Host': 'boese.example', 'x_projektseite_host': 'boese.example' };
  const seite = await hole(PORT, '/alpha/changelog/', { headers: { ...gefaelscht, Host: 'projekte.localhost' } });
  await antworten('/alpha/changelog/done', gefaelscht);
  const [q1, q2] = a.ohneStatus();
  assert.equal(q1.headers.host, '127.0.0.1:' + a.port);
  assert.equal(q1.headers['x-projektseite-host'], 'projekte.localhost');
  assert.equal(q2.headers['x-projektseite-host'], 'projekte');
  assert.equal(q2.headers.origin, 'http://projekte');
  assert.equal(q2.headers['x-liste'], 'zufall');
  assert.equal(q2.url, `/${token('a')}/done`);
  assert.equal(seite.headers['content-security-policy'], "default-src 'none'", 'die Liste behält ihre eigene Regel');
  assert.equal(seite.headers['cache-control'], 'no-store');
  assert.equal(seite.headers['referrer-policy'], 'same-origin');
});

for (const [was, kopf] of Object.entries({ 'ohne Origin': { Origin: undefined }, 'von fremder Seite': { Origin: 'http://boese.example' }, 'Origin null': { Origin: 'null' }, 'vom anderen eigenen Namen': { Origin: 'http://projekte.localhost' } })) {
  test('Antwort abgewiesen: ' + was, async () => {
    const a = await liste('alpha', 'a');
    melden('alpha', a.port, 'a');
    const headers = { 'X-Liste': 'zufall', ...kopf };
    if (!headers.Origin) delete headers.Origin;
    assert.equal((await hole(PORT, '/alpha/changelog/done', { method: 'POST', body: '[]', headers })).status, 403);
    assert.equal(a.anfragen.length, 0);
  });
}

test('Das Programm hinter der Liste kann keine internen Dateien holen', async () => {
  const a = await liste('alpha', 'a', { beiAntwort: (q, r) => { r.setHeader('X-Accel-Redirect', q.headers['x-ziel']); r.end('von der Liste'); } });
  melden('alpha', a.port, 'a');
  for (const ziel of ['/_datei/Alpha/README.md', '/_datei/Alpha/.env', '/_datei/CHANGELOG.md', '/_datei/Alpha/intern/mockups/index.html', '@liste']) {
    const r = await antworten('/alpha/changelog/done', { 'X-Ziel': ziel });
    assert.deepEqual([r.status, r.text], [200, 'von der Liste'], ziel);
  }
});

test('Zu große Antwort wird abgewiesen', async () => {
  const a = await liste('alpha', 'a');
  melden('alpha', a.port, 'a');
  assert.equal((await antworten('/alpha/changelog/done', {}, 'x'.repeat(1_100_000))).status, 413);
  assert.equal((await antworten('/alpha/changelog/done', {}, 'x'.repeat(900_000))).status, 200);
  assert.equal(a.ohneStatus().length, 1);
});

test('Liegen gebliebene Dateien zählen nicht als offen, auch mehrere sind schnell', async () => {
  const s = net.createServer();
  const port = await lausche(s);
  await new Promise((ok) => s.close(ok));
  const messen = async () => { const start = Date.now(); assert.ok((await uebersicht()).every((p) => p.liste === null)); return Date.now() - start; };
  const ohne = await messen(); // what the overview takes anyway, so that a busy PC does not count
  for (const slug of ['alpha', 'beta', 'übung', 'defekt', 'mit leer;100%']) melden(slug, port, 'a');
  const dauer = await messen();
  assert.ok(dauer < 3 * ohne + 1000, `${dauer} ms, ohne Dateien ${ohne} ms`);
  assert.match((await hole(PORT, '/alpha/changelog/')).text, /Testseite/);
});

test('Programme, die annehmen und schweigen, halten die Seite nicht auf', async () => {
  const port = await lausche(net.createServer((c) => { stumm.push(c); c.on('error', () => {}); }));
  let start = Date.now();
  await uebersicht();
  const ohne = Date.now() - start;
  for (const slug of ['alpha', 'beta', 'übung']) melden(slug, port, 'a');
  start = Date.now();
  assert.ok((await uebersicht()).every((p) => p.liste === null));
  const dauer = Date.now() - start; // the limit in listen.js is 3 seconds for all of them together
  assert.ok(dauer < 3 * ohne + 4000, `${dauer} ms, ohne Dateien ${ohne} ms`);
});

test('Gefälschte Anmeldungen: das Programm dahinter wird nie gefragt', async () => {
  const a = await liste('alpha', 'a');
  for (const mehr of [{ port: '80' }, { port: 22 }, { token: '../' + 'a'.repeat(45) }, { token: 'A'.repeat(48) }, { slug: 'beta' }, { version: 2 }, { kanal: 'dev' }, { zeilen: '<b>' }, { pid: 0 }, { gestartet: 'gestern' }]) {
    melden('alpha', a.port, 'a', mehr);
    assert.equal(await listeVon('Alpha'), null, JSON.stringify(mehr));
  }
  melden('alpha', a.port, 'a', { mehr: 'x'.repeat(5000) });
  assert.equal(await listeVon('Alpha'), null, 'zu groß');
  writeFileSync(join(u.ordner.listen, datei('alpha')), '{kaputt');
  assert.equal(await listeVon('Alpha'), null, 'kein JSON');
  rmSync(join(u.ordner.listen, datei('alpha')));
  melden('alpha', a.port, 'a', {}, 'alpha.json');
  assert.equal(await listeVon('Alpha'), null, 'falscher Dateiname');
  assert.equal(a.anfragen.length, 0);
});

test('Ein Programm, das sich als anderes Projekt meldet, zählt nicht', async () => {
  const a = await liste('alpha', 'a', { status: { ok: true, slug: 'beta' } });
  melden('alpha', a.port, 'a');
  assert.equal(await listeVon('Alpha'), null);
  assert.match((await hole(PORT, '/alpha/changelog/')).text, /Testseite/);
});

test('Liste endet zwischen Laden und Antworten: verständliche Meldung', async () => {
  const a = await liste('alpha', 'a');
  melden('alpha', a.port, 'a');
  assert.equal((await hole(PORT, '/alpha/changelog/')).text, 'Liste alpha');
  // an address with a version leads to the changelog itself, not to the waiting list
  assert.match((await hole(PORT, '/alpha/changelog/?v=v1.0')).text, /Testseite/);
  a.s.closeAllConnections();
  await new Promise((ok) => a.s.close(ok));
  const r = await antworten('/alpha/changelog/done');
  assert.equal(r.status, 404);
  assert.match(r.headers['content-type'], /^text\/plain/);
  assert.match(r.text, /Die Liste läuft nicht mehr.*nicht gespeichert/);
});

test('Liste stürzt beim Antworten ab: verständliche Meldung', async () => {
  const a = await liste('alpha', 'a', { beiAntwort: (q) => q.socket.destroy() });
  melden('alpha', a.port, 'a');
  const r = await antworten('/alpha/changelog/done');
  assert.equal(r.status, 502);
  assert.match(r.headers['content-security-policy'], /^default-src 'none'.*sandbox$/);
  assert.match(r.text, /Die Liste wurde gerade beendet/);
});

test('Antwort ohne offene Liste ist 404', async () => {
  for (const pfad of ['/alpha/changelog/done', '/gibtsnicht/changelog/done']) assert.equal((await antworten(pfad)).status, 404, pfad);
});

test('Ein Projekt ohne Changelog zeigt seine erste offene Liste', async () => {
  const a = await liste('nur-intern', 'c');
  melden('nur-intern', a.port, 'c');
  assert.deepEqual(await listeVon('Nur-Intern'), { kanal: 'nightly', zeilen: 12 });
  assert.equal((await hole(PORT, '/nur-intern/changelog/')).text, 'Liste nur-intern');
});

test('Auf einem Ausweichport kommt die Herkunft ohne Port bei der Liste an, eine fremde gar nicht', async () => {
  const a = await liste('alpha', 'a');
  melden('alpha', a.port, 'a');
  const host = 'projekte.localhost:' + PORT;
  assert.equal((await antworten('/alpha/changelog/done', { Host: host, Origin: 'http://' + host })).status, 200);
  assert.equal(a.ohneStatus()[0].headers.origin, 'http://projekte.localhost');
  assert.equal((await antworten('/alpha/changelog/done', { Host: 'projekte.localhost', Origin: 'http://projekte.localhost:5000' })).status, 403);
  assert.equal(a.ohneStatus().length, 1);
});
