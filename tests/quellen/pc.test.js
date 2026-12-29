// The way from the PC to the server: sender and receiver as they run, both on this PC, with invented projects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { join } from 'node:path';
import { abgleich } from '../../abgleich/src/dienst.mjs';
import { adresseLesen, sender } from '../../abgleich/src/senden.mjs';
import { ausweis, packen, schluesselpaar, verschliessen, zusatz } from '../../zentrale/src/quellen/nachricht.mjs';
import { alles, arbeitsordner, bis, danach, herkunft, logzeile, PROBE, schreib, sichtbar, VERBOTEN, warte, zeitVon, zentrale, zentraleDaten } from './hilfen.js';

const SCHNELL = { takt: 150, mockups: 300, pakete: 300 };
async function aufbau(t, dateien = { Alpha: { ...PROBE, ...VERBOTEN } }, mehr = {}) {
  const o = arbeitsordner(t), pc = o('pc'), schluessel = randomBytes(32), a = { pc, schluessel, log: [], ordner: o };
  for (const [n, d] of Object.entries(dateien)) schreib(pc, Object.fromEntries(Object.entries(d).map(([p, i]) => [n + '/' + p, i])));
  a.z = await zentrale(t, { projekte: o('server', 'projekte'), daten: o('server', 'daten'), pc: { schluessel }, ...mehr.zentrale });
  a.ziel = a.z.projekte;
  a.neu = (wie = {}) => { const s = abgleich({ wurzel: pc, offeneListen: o('listen'), zustand: o('zustand'), adresse: a.z.adresse, schluessel, melde: (x) => a.log.push(x), zeiten: SCHNELL, last: 1, listenHost: '127.0.0.1', ...mehr.pc, ...wie }); s.fertig = s.laufe(); danach(t, () => { s.ende(); return s.fertig; }); return s; };
  return a;
}
const fertig = (a, n = 'Alpha') => bis(() => herkunft(a.ziel)[n]?.fehler === null && existsSync(join(a.ziel, n)), 15_000, 'Projekt übertragen');

test('Alles Erlaubte kommt gleich an, sonst nichts; danach ist es still', async (t) => {
  const a = await aufbau(t);
  schreib(a.pc, { 'Alpha/.git/logs/HEAD': logzeile(1789000000), 'Alpha/.git/config': '[remote "origin"]\n\turl = git@github.com:Beispiel/alpha-repo.git\n' });
  const s = a.neu();
  await fertig(a);
  const da = sichtbar(join(a.ziel, 'Alpha')), soll = Object.keys(PROBE).sort();
  assert.deepEqual(Object.keys(da).filter((p) => !p.startsWith('.git/')).sort(), soll);
  for (const p of soll) if (p !== 'nuget.config') assert.equal(da[p], Buffer.from(PROBE[p]).toString('latin1'), p);
  assert.ok(da['nuget.config'].includes('nuget.example.org'));
  assert.equal(zeitVon(a.ziel, 'Alpha/intern/ROADMAP.md'), 1790000000);
  const git = alles(join(a.ziel, 'Alpha', '.git'));
  assert.deepEqual(Object.keys(git).sort(), ['config', 'logs/HEAD']);
  assert.match(git['logs/HEAD'], /^0{40} 0{40} - <> 1789000000 \+0000\t\n$/);
  const h = herkunft(a.ziel).Alpha;
  assert.deepEqual([h.quelle, h.liste, h.fehler], ['pc', null, null]);
  assert.ok(Math.abs(Date.parse(h.stand) - Date.now()) < 20_000 && Math.abs(Date.parse(h.geprueft) - Date.now()) < 20_000);
  // 10.2: neither the key nor anything private anywhere
  const server = alles(a.ordner('server')), abgelegt = 'daten/pc-schluessel';
  assert.equal(server[abgelegt], a.schluessel.toString('hex') + '\n');
  delete server[abgelegt]; // its one place
  const ueberall = JSON.stringify([server, a.z.log, a.log]), geheim = JSON.stringify([alles(a.ordner('zustand'))]);
  for (const g of ['STRENG-GEHEIM', 'Geheimer Name', 'geheim@example.org', 'geheime Nachricht', 'c0ffee', a.schluessel.toString('hex'), a.schluessel.toString('base64'), a.schluessel.toString('latin1')]) assert.ok(!ueberall.includes(g) && !geheim.includes(g), g);
  assert.ok(!JSON.stringify([a.log, a.z.log]).includes('Alpha'), 'keine Namen in Meldungen');
  const vorher = s.statistik.bytes, nachrichten = s.statistik.nachrichten;
  await warte(1000);
  assert.ok((s.statistik.bytes - vorher) / (s.statistik.nachrichten - nachrichten) < 600, 'nur noch kurze Meldungen');
});

test('10.4: Änderungen kommen, Löschungen auch, und alles bleibt, wenn der PC aus ist', async (t) => {
  const a = await aufbau(t), s = a.neu();
  await fertig(a);
  const pc = (p) => join(a.pc, 'Alpha', p), da = (p) => { try { return readFileSync(join(a.ziel, 'Alpha', p), 'utf8'); } catch { return null; } };
  const neu = '- [x] 1.1 Neu\n';
  writeFileSync(pc('intern/ROADMAP.md'), neu);
  await bis(() => da('intern/ROADMAP.md') === neu);
  writeFileSync(pc('intern/ROADMAP.md'), neu.replace('Neu', 'Alt')); // same length, same moment
  await bis(() => da('intern/ROADMAP.md') === neu.replace('Neu', 'Alt'));
  schreib(a.pc, { 'Alpha/intern/mockups/zwei/bild.png': 'png-hell', 'Alpha/intern/mockups/_zentrale/daten.js': zentraleDaten('fertig') }, 1790000500);
  rmSync(pc('intern/mockups/eins'), { recursive: true }); rmSync(pc('CHANGELOG.nightly.md'));
  await bis(() => da('intern/mockups/zwei/bild.png') === 'png-hell' && da('intern/mockups/eins/hell.png') === null && da('CHANGELOG.nightly.md') === null);
  await bis(() => !existsSync(join(a.ziel, 'Alpha/intern/mockups/eins')), 3000, 'leere Ordner verschwinden');
  // a folder takes the place of a file and the other way round
  schreib(a.pc, { 'Alpha/intern/mockups/x.js/y.js': '1', 'Alpha/intern/mockups/z.js': '2' });
  await bis(() => da('intern/mockups/x.js/y.js') === '1');
  rmSync(pc('intern/mockups/x.js'), { recursive: true }); rmSync(pc('intern/mockups/z.js'));
  schreib(a.pc, { 'Alpha/intern/mockups/x.js': '3', 'Alpha/intern/mockups/z.js/a.js': '4' });
  await bis(() => da('intern/mockups/x.js') === '3' && da('intern/mockups/z.js/a.js') === '4');
  s.ende(); await s.fertig;
  const stand = sichtbar(a.ziel);
  await warte(400);
  await a.z.q.ende(); await a.z.start();
  assert.deepEqual(sichtbar(a.ziel), stand, 'auch nach einem Neustart des Servers');
  assert.equal(herkunft(a.ziel).Alpha.quelle, 'pc');
});

test('Projekt gelöscht: der letzte Stand bleibt und sagt es; umbenannt: es zieht um, ohne neu zu senden', async (t) => {
  const a = await aufbau(t, { Alpha: PROBE, Beta: { 'CHANGELOG.md': '# Deutsch\n## v1\n- b\n' }, Gamma: { 'CHANGELOG.md': 'g' } }), s = a.neu();
  await fertig(a); await fertig(a, 'Beta');
  rmSync(join(a.pc, 'Beta'), { recursive: true });
  await bis(() => /auf dem PC nicht mehr/.test(herkunft(a.ziel).Beta?.fehler));
  assert.ok(existsSync(join(a.ziel, 'Beta/CHANGELOG.md')));
  const ino = statSync(join(a.ziel, 'Alpha/intern/mockups/eins/hell.png')).ino;
  renameSync(join(a.pc, 'Alpha'), join(a.pc, 'Omega'));
  await bis(() => herkunft(a.ziel).Omega?.fehler === null);
  assert.ok(!existsSync(join(a.ziel, 'Alpha')) && !herkunft(a.ziel).Alpha);
  assert.equal(statSync(join(a.ziel, 'Omega/intern/mockups/eins/hell.png')).ino, ino, 'dieselbe Datei');
  // an unreadable folder must not look like "everything deleted"
  renameSync(a.pc, a.pc + '-weg'); mkdirSync(a.pc);
  await warte(700);
  assert.equal(herkunft(a.ziel).Omega.fehler, null);
  await bis(() => a.log.some((x) => /nicht lesbar/.test(x)));
  rmSync(a.pc, { recursive: true }); renameSync(a.pc + '-weg', a.pc);
  void s;
});

test('Unterbrochen: große Dateien gehen dort weiter, wo sie waren, und halbe Stände sieht niemand', async (t) => {
  const gross = randomBytes(11 * 1024 * 1024), a = await aufbau(t, { Alpha: { ...PROBE, 'intern/mockups/gross.png': gross } });
  let teile = 0;
  a.z.mitschnitt = (q) => { if (q.url.endsWith('/teile') && Number(q.headers['content-length']) > 4e6 && ++teile === 2) q.destroy(); };
  const s = a.neu();
  await bis(() => teile >= 2);
  s.ende(); await s.fertig;
  assert.ok(existsSync(join(a.ziel, 'Alpha/CHANGELOG.md')), 'kleine Dateien zuerst');
  assert.ok(!existsSync(join(a.ziel, 'Alpha/intern/mockups')), 'die Mockups erst, wenn alle da sind');
  assert.match(herkunft(a.ziel).Alpha.fehler, /Mockups werden noch übertragen/);
  assert.ok(readdirSync(join(a.ziel, '.eingang')).some((n) => n.endsWith('.teil')));
  await a.z.q.ende(); await a.z.start(); // the server restarts as well
  const s2 = a.neu();
  await fertig(a);
  assert.ok(readFileSync(join(a.ziel, 'Alpha/intern/mockups/gross.png')).equals(gross));
  assert.ok(s2.statistik.bytes < 9 * 1024 * 1024, 'nur der Rest: ' + s2.statistik.bytes);
  assert.deepEqual(readdirSync(join(a.ziel, '.eingang')), []);
});

test('Absturz mitten im Umbenennen: der nächste Start macht es fertig', async (t) => {
  const a = await aufbau(t), s = a.neu();
  await fertig(a); s.ende(); await s.fertig; await a.z.q.ende();
  const ablage = join(a.z.daten, 'quellen'), liste = readdirSync(ablage).find((n) => n.startsWith('liste-')), l = JSON.parse(readFileSync(join(ablage, liste), 'utf8'));
  const x = l.klein.find((y) => y[0] === 'CHANGELOG.md'), alt = l.klein.find((y) => y[0] === 'CHANGELOG.nightly.md');
  writeFileSync(join(a.ziel, '.eingang', 'k-1'), 'neuer Inhalt'); utimesSync(join(a.ziel, '.eingang', 'k-1'), 1790000900, 1790000900);
  const soll = l.klein.filter((y) => y !== alt).map((y) => (y === x ? [y[0], 12, 1790000900000, 'f'.repeat(64), 'e'.repeat(40)] : y));
  const eintrag = JSON.parse(readFileSync(join(ablage, 'stand.json'), 'utf8')).projekte.Alpha;
  eintrag.da.teile.klein = '1'.repeat(32);
  writeFileSync(join(ablage, 'vorgang.json'), JSON.stringify({ ordner: 'Alpha', teil: 'klein', soll, eintrag, schritte: [['k-schon-weg', 'intern/ROADMAP.md'], ['k-1', 'CHANGELOG.md']], weg: ['CHANGELOG.nightly.md'] }));
  rmSync(join(a.ziel, 'Alpha/intern/mockups/eins/hell.png')); writeFileSync(join(a.ziel, 'Alpha/intern/mockups/eins/index.html'), ''); // and damage of a power cut
  await a.z.start();
  assert.equal(readFileSync(join(a.ziel, 'Alpha/CHANGELOG.md'), 'utf8'), 'neuer Inhalt');
  assert.ok(!existsSync(join(a.ziel, 'Alpha/CHANGELOG.nightly.md')) && !existsSync(join(ablage, 'vorgang.json')));
  assert.ok(a.z.log.some((m) => /2 Dateien fehlen/.test(m)));
  a.neu();
  await bis(() => existsSync(join(a.ziel, 'Alpha/intern/mockups/eins/hell.png')) && readFileSync(join(a.ziel, 'Alpha/intern/mockups/eins/index.html'), 'utf8') === 'Seite');
  await bis(() => readFileSync(join(a.ziel, 'Alpha/CHANGELOG.md'), 'utf8') === PROBE['CHANGELOG.md']);
});

test('Während jemand schreibt, reisen die Mockups nicht', async (t) => {
  const a = await aufbau(t);
  a.neu(); await fertig(a);
  const p = join(a.pc, 'Alpha/intern/mockups/neu.html');
  writeFileSync(p, 'halb');
  for (let i = 0; i < 6; i++) { await warte(300); appendFileSync(p, '.'); assert.ok(!existsSync(join(a.ziel, 'Alpha/intern/mockups/neu.html'))); }
  await bis(() => existsSync(join(a.ziel, 'Alpha/intern/mockups/neu.html')));
  assert.equal(readFileSync(join(a.ziel, 'Alpha/intern/mockups/neu.html'), 'utf8'), 'halb......');
});

test('Verknüpfungen, gleiche Adresse, offene Liste', async (t) => {
  const a = await aufbau(t, { Alpha: PROBE, 'Mu\u0308ll': { 'CHANGELOG.md': 'a' }, 'M\u00fcll': { 'CHANGELOG.md': 'b' } });
  schreib(a.pc, { '../draussen/geheim.png': 'STRENG-GEHEIM', '../draussen/intern/mockups/index.html': 'STRENG-GEHEIM' });
  symlinkSync(join(a.pc, '../draussen'), join(a.pc, 'Alpha/intern/mockups/verweis'), 'junction');
  symlinkSync(join(a.pc, '../draussen'), join(a.pc, 'Verweis'), 'junction');
  // a link in the place of an allowed file
  rmSync(join(a.pc, 'Alpha/intern/CHANGELOG.kurz.md'));
  symlinkSync(join(a.pc, '../draussen'), join(a.pc, 'Alpha/intern/CHANGELOG.kurz.md'), 'junction');
  const token = 'ab'.repeat(24), liste = http.createServer((q, r) => { r.writeHead(q.url === `/${token}/status` ? 200 : 404); r.end(JSON.stringify({ ok: true, slug: 'alpha' })); });
  await new Promise((ok) => liste.listen(0, '127.0.0.1', ok));
  danach(t, () => { liste.closeAllConnections(); liste.close(); });
  const { createHash } = await import('node:crypto');
  schreib(a.ordner('listen'), { [createHash('sha256').update('alpha').digest('hex').slice(0, 32) + '.json']: JSON.stringify({ version: 1, slug: 'alpha', port: liste.address().port, token, kanal: 'beta', zeilen: 7, pid: 1, gestartet: '2026-01-01T00:00:00Z' }) });
  a.neu(); await fertig(a);
  await bis(() => herkunft(a.ziel).Alpha.liste);
  assert.deepEqual(herkunft(a.ziel).Alpha.liste, { kanal: 'beta', zeilen: 7 });
  const roh = JSON.stringify(alles(a.ordner('server')));
  assert.ok(!roh.includes('STRENG-GEHEIM') && !roh.includes(token), 'nichts hinter Verknüpfungen, nichts von der Liste');
  assert.ok(!existsSync(join(a.ziel, 'Alpha/intern/CHANGELOG.kurz.md')));
  const n = Object.keys(herkunft(a.ziel)).sort();
  assert.equal(n.length, 2); await bis(() => /zweites Projekt mit derselben Adresse/.test(herkunft(a.ziel)[n.find((x) => x !== 'Alpha')].fehler));
  await bis(() => a.log.some((x) => /1 Projekte haben dieselbe Adresse/.test(x)));
  liste.closeAllConnections(); liste.close();
  await bis(() => herkunft(a.ziel).Alpha.liste === null);
});

test('Falscher Schlüssel, falsche Uhr, falsche Adresse, Ausfall: jeder Grund ein eigener Satz, der Stand bleibt', async (t) => {
  const a = await aufbau(t), s = a.neu();
  await fertig(a); s.ende(); await s.fertig;
  const stand = sichtbar(a.ziel), text = async (wie, was = 'probe') => { try { await sender({ adresse: a.z.adresse, schluessel: a.schluessel, frist: 2000, ...wie }).sende(was, {}); return 'ok'; } catch (f) { return f.message; } };
  assert.equal(await text({}), 'ok');
  assert.match(await text({ schluessel: randomBytes(32) }), /kennt den Schlüssel dieses PCs nicht/);
  assert.match(await text({ jetzt: () => Date.now() - 12 * 60_000 }), /12 Minuten auseinander: am PC ist es .+, auf Unraid /);
  assert.match(await text({ jetzt: () => Date.now() + 40 * 60_000 }), /40 Minuten/);
  assert.match(await text({ adresse: 'http://127.0.0.1:1' }), /nicht erreichbar/);
  assert.match(await text({ adresse: 'http://gibt-es-nicht.invalid' }), /IP-Adresse/);
  for (const [status, satz] of [[421, /ADRESSEN/], [413, /9 MB/], [502, /startet gerade/], [401, /keine Projektseite/], [302, /keine Projektseite/], [200, /etwas anderes/]]) { a.z.stoerung = status; assert.match(await text({}), satz, String(status)); }
  a.z.stoerung = null;
  for (const u of ['tower', 'ftp://x', 'http://a:b@x', 'http://x/pfad', 'http://x?y', '']) assert.throws(() => adresseLesen(u), /Adresse muss/);
  assert.deepEqual(sichtbar(a.ziel), stand);
  const ohne = await zentrale(t, { projekte: a.ordner('s2', 'p'), daten: a.ordner('s2', 'd') });
  assert.match(await text({ adresse: ohne.adresse }), /noch mit keinem PC verbunden/);
});

test('Wer den Schlüssel nicht hat, kann den PC nicht mit halben Nachrichten aussperren', async (t) => {
  const a = await aufbau(t), leitungen = [];
  danach(t, () => leitungen.forEach((s) => s.destroy()));
  // connections that announce a large message and then never go on
  for (let i = 0; i < 6; i++) {
    const s = net.connect(a.z.port, '127.0.0.1');
    s.on('error', () => {});
    s.write(`POST /_api/empfang/teile HTTP/1.1\r\nHost: x\r\nX-Zeit: ${Date.now()}\r\nX-Nummer: 1\r\nX-Ausweis: ${'0'.repeat(64)}\r\nContent-Length: 9000000\r\n\r\nx`);
    leitungen.push(s);
  }
  await warte(300);
  assert.deepEqual(await sender({ adresse: a.z.adresse, schluessel: a.schluessel, frist: 2000 }).sende('probe', {}), { ok: true });
});

test('Alte, wiederholte, veränderte und erfundene Nachrichten werden abgewiesen', async (t) => {
  const a = await aufbau(t), paar = schluesselpaar(a.schluessel);
  let nummer = 0;
  const roh = (weg, b, kopf = {}, methode = 'POST') => new Promise((ok) => { const r = http.request(a.z.adresse + '/_api/empfang/' + weg, { method: methode, headers: { 'Content-Length': b.length, ...kopf } }, (x) => { const l = []; x.on('data', (d) => l.push(d)); x.on('end', () => ok({ status: x.statusCode, b: Buffer.concat(l) })); }); r.on('error', () => ok({ status: 0 })); r.end(b); });
  const { oeffnen, auspacken } = await import('../../zentrale/src/quellen/nachricht.mjs');
  const baue = (weg, kopf, stuecke = [], zeit = Date.now(), nr = ++nummer) => { const dazu = zusatz('hin', '/_api/empfang/' + weg, zeit, nr), b = verschliessen(paar.hin, packen(kopf, stuecke), dazu); return [weg, b, { 'X-Zeit': zeit, 'X-Nummer': nr, 'X-Ausweis': ausweis(paar.ausweis, dazu, b.length) }]; };
  const lies = (r, [weg, , k]) => auspacken(oeffnen(paar.zurueck, r.b, zusatz('zurueck', '/_api/empfang/' + weg, k['X-Zeit'], k['X-Nummer']))).kopf;
  const sende = async (...x) => { const m = baue(...x), r = await roh(...m); return r.status === 200 ? lies(r, m) : r.status; };
  nummer = (await sende('probe', {})).letzte;
  const echt = baue('stand', { projekte: [{ ordner: 'Echt', repo: null, konto: null, zuletzt: null, liste: null, klein: '0'.repeat(32), mockups: null }] });
  const r1 = await roh(...echt);
  assert.deepEqual(lies(r1, echt), { braucht: [['Echt', 'klein']], doppelte: [] });
  assert.equal(lies(await roh(...echt), echt).fehler, 'nummer', 'wiederholt');
  assert.equal((await roh('liste', echt[1], echt[2])).status, 403, 'an eine andere Adresse');
  assert.equal((await roh('stand', echt[1], { ...echt[2], 'X-Nummer': ++nummer })).status, 403);
  assert.equal(await sende('stand', { projekte: [] }, [], Date.now() - 6 * 60_000).then((x) => x.fehler), 'uhr');
  const nicht = async (wie) => { const m = baue('probe', {}); wie(m); assert.equal((await roh(...m)).status, 403, wie.toString()); };
  await nicht((m) => { m[1][20] ^= 1; }); // the header is right, the content was changed on the way
  await nicht((m) => { m[1] = Buffer.concat([m[1], Buffer.alloc(1)]); });
  for (const x of ['', '0'.repeat(64), 'ä'.repeat(64)]) await nicht((m) => { m[2]['X-Ausweis'] = Buffer.from(x).toString('latin1'); });
  await nicht((m) => { delete m[2]['X-Ausweis']; });
  assert.equal((await roh('stand', Buffer.alloc(100))).status, 403);
  assert.equal((await roh('stand', Buffer.alloc(10))).status, 413);
  assert.equal((await roh('stand', Buffer.alloc(9 * 1024 * 1024 + 1))).status % 413, 0);
  assert.equal((await roh('stand', echt[1], echt[2], 'PUT')).status, 405);
  for (const w of ['', 'stand/', '../stand', '__proto__', 'constructor']) assert.equal((await roh(w, Buffer.alloc(50))).status, 404, w);
  const p = (x) => ({ projekte: [{ ordner: 'Echt', repo: null, konto: null, zuletzt: null, liste: null, klein: null, mockups: null, ...x }] });
  for (const k of [{}, { projekte: [] }, { projekte: 'x' }, p({ ordner: '../x' }), p({ ordner: '.git' }), p({ ordner: 'con' }), p({ klein: 'x' }), p({ zuletzt: 'x' }), p({ konto: 'a\nb' }), p({ repo: '../x' }), p({ liste: { kanal: 'x', zeilen: 1 } }), { projekte: [p({}).projekte[0], p({}).projekte[0]] }]) assert.equal((await sende('stand', k)).fehler, 'nachricht', JSON.stringify(k));
  const sha = 'a'.repeat(64);
  for (const [k, art] of [[{ ordner: 'Echt', teil: 'klein', dateien: [['../../x/package.json', 1, 1, sha]] }, 'nachricht'], [{ ordner: 'Echt', teil: 'klein', dateien: [['src/x.cs', 1, 1, sha]] }, 'nachricht'], [{ ordner: 'Echt', teil: 'klein', dateien: [['.git/config', 1, 1, sha]] }, 'nachricht'], [{ ordner: 'Fremd', teil: 'klein', dateien: [] }, 'unbekannt'], [{ ordner: 'Echt', teil: 'x', dateien: [] }, 'nachricht'], [{ ordner: 'Echt', teil: 'mockups', dateien: [] }, 'reihenfolge']]) assert.equal((await sende('liste', k)).fehler, art, JSON.stringify(k));
  assert.deepEqual(await sende('liste', { ordner: 'Echt', teil: 'klein', dateien: [['CHANGELOG.md', 4, 1000, sha]] }), { fehlt: [[sha, 0]] });
  assert.deepEqual((await sende('teile', { teile: [[sha, 4, 0, 4]] }, [Buffer.from('fals')])).neu, [sha], 'falsche Prüfsumme');
  for (const [l, b] of [[[[sha, 5, 0, 4]], 'fals'], [[[sha, 4, 0, 4]], 'zu lang'], [[[sha, 4, 2, 4]], 'fals'], [[['../x', 4, 0, 4]], 'fals'], [[], '']]) assert.equal((await sende('teile', { teile: l }, [Buffer.from(b)])).fehler, 'nachricht', JSON.stringify(l));
  assert.deepEqual(await sende('teile', { teile: [['b'.repeat(64), 4, 0, 4]] }, [Buffer.from('egal')]), { neu: [], fertig: [] }, 'nicht bestellt: nicht angenommen');
  assert.deepEqual(readdirSync(join(a.ziel, '.eingang')), []);
  assert.deepEqual(readdirSync(a.ziel).filter((n) => n !== '.eingang' && n !== '.herkunft.json'), []);
  // after a restart everything from before counts as old
  await a.z.q.ende(); await a.z.start();
  assert.equal(lies(await roh(...echt), echt).fehler, 'nummer');
});
