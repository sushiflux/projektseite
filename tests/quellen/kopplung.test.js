// Connecting the PC with the one-time code: the real client of the PC against the real receiver, with somebody on the line who
// records, changes, repeats and swallows messages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { abgleich } from '../../abgleich/src/dienst.mjs';
import { DATEI, NEU, verbinden } from '../../abgleich/src/verbinden.mjs';
import { ableiten, neuesPaar } from '../../zentrale/src/quellen/kopplung.mjs';
import { alles, arbeitsordner, bis, danach, PROBE, schreib, zentrale } from './hilfen.js';

const CODE = /^[A-Z2-7]{4}(?:-[A-Z2-7]{4}){3}$/, WEG = '/_api/empfang/kopplung/';
const post = (adresse, weg, b = Buffer.alloc(0), headers = {}, method = 'POST') => new Promise((ok, nein) => { const r = http.request(adresse + weg, { method, headers: { 'Content-Length': b.length, ...headers } }, (a) => { const l = []; a.on('data', (d) => l.push(d)); a.on('end', () => ok({ status: a.statusCode, b: Buffer.concat(l) })); }); r.on('error', nein); r.end(b); });

/** Everything on the line passes through here. eingriff(what, body, pass) may change it, answer itself or swallow the answer. */
async function leitung(t, z) {
  const l = { mitschnitt: [], eingriff: null };
  const server = http.createServer(async (q, a) => {
    const teile = [];
    for await (const x of q) teile.push(x);
    const rein = Buffer.concat(teile), was = q.url.split('/_api/empfang/')[1];
    const weiter = (b = rein) => post(z.adresse, q.url, b, Object.fromEntries(['x-zeit', 'x-nummer', 'x-ausweis'].filter((k) => q.headers[k]).map((k) => [k, q.headers[k]])));
    l.mitschnitt.push({ was, rein, kopf: JSON.stringify(q.headers) });
    let r;
    try { r = (await l.eingriff?.(was, rein, weiter)) ?? (await weiter()); } catch { r = 'weg'; }
    if (r === 'weg') { q.socket.destroy(); return; }
    l.mitschnitt.at(-1).raus = r.b;
    a.writeHead(r.status, r.status === 204 ? {} : { 'Content-Length': r.b.length }); a.end(r.b);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  danach(t, () => { server.closeAllConnections(); server.close(); });
  l.adresse = 'http://127.0.0.1:' + server.address().port;
  return l;
}
async function aufbau(t, mehr = {}) {
  const o = arbeitsordner(t), a = { o };
  a.z = await zentrale(t, { projekte: o('server', 'projekte'), daten: o('server', 'daten'), ...mehr });
  a.l = await leitung(t, a.z);
  a.code = a.z.verbindung.code();
  a.daten = (n) => join(a.z.daten, n);
  a.pc = (n = 'pc') => ({ adresse: a.l.adresse, ordner: o(n), geduld: [20, 20, 20], frist: 2000 });
  a.verbinde = (code = a.code, n) => verbinden({ ...a.pc(n), code });
  a.schluessel = (n = 'pc') => readFileSync(join(o(n), DATEI), 'utf8');
  a.neustart = async () => { await a.z.q.ende(); await a.z.start(); };
  return a;
}
const grund = (art) => (f) => { assert.equal(f.art, art, f.stack); return true; };

test('Ableitung: beide Seiten gleich, und jeder Teil zählt', () => {
  const s = neuesPaar(), p = neuesPaar(), fremd = neuesPaar(), code = 'ABCDEFGHIJKLMNOP', basis = { server: s.oeffentlich, pc: p.oeffentlich, code };
  const a = ableiten({ ...basis, privat: s.privat, fremd: p.oeffentlich }), b = ableiten({ ...basis, privat: p.privat, fremd: s.oeffentlich });
  assert.deepEqual(a, b);
  assert.deepEqual([a.schluessel.length, a.beweis.length, s.oeffentlich.length], [32, 32, 32]);
  assert.ok(!a.beweis.equals(a.schluessel));
  const anders = [{ code: 'ABCDEFGHIJKLMNOQ' }, { server: fremd.oeffentlich }, { pc: fremd.oeffentlich }, { fremd: fremd.oeffentlich }, { privat: fremd.privat }, { server: p.oeffentlich, pc: s.oeffentlich }];
  for (const w of anders) { const c = ableiten({ ...basis, privat: s.privat, fremd: p.oeffentlich, ...w }); assert.ok(!c.schluessel.equals(a.schluessel) && !c.beweis.equals(a.beweis), Object.keys(w).join()); }
  // public keys that would force a known common secret
  for (const k of [Buffer.alloc(32), Buffer.from([1, ...Array(31).fill(0)]), Buffer.from('e0eb7a7c3b41b8ae1656e3faf19fc46ada098deb9c32b1fd866205165f49b800', 'hex')]) assert.throws(() => ableiten({ ...basis, privat: s.privat, fremd: k }), k.toString('hex'));
});

test('Einmal ausgeführt, verbunden: der Code ist weg, der Schlüssel liegt nur an zwei Stellen, und gesendet wird sofort', async (t) => {
  const a = await aufbau(t);
  assert.match(a.code, CODE);
  assert.equal(readFileSync(a.daten('pc-code'), 'utf8'), a.code + '\n');
  assert.equal(await a.verbinde(' ' + a.code.toLowerCase().replaceAll('-', ' ')), 'neu');
  assert.ok(!existsSync(a.daten('pc-code')) && a.z.verbindung.code() === null);
  assert.equal(readFileSync(a.daten('pc-schluessel'), 'utf8'), a.schluessel());
  assert.deepEqual(readdirSync(a.o('pc')), [DATEI]);
  if (process.platform !== 'win32') for (const f of [a.daten('pc-schluessel'), join(a.o('pc'), DATEI)]) assert.equal(statSync(f).mode & 0o777, 0o600);
  assert.equal(await a.verbinde(''), 'schon', 'ohne Code');
  assert.equal(await a.verbinde(), 'schon', 'derselbe Befehl noch einmal');
  await a.neustart();
  assert.equal(a.z.verbindung.code(), null, 'kein neuer Code nach dem Neustart');
  assert.equal(await a.verbinde(''), 'schon');
  // the sender of the PC with exactly this key
  const quelle = o2(a), s = abgleich({ wurzel: quelle, zustand: a.o('zustand'), adresse: a.l.adresse, schluessel: Buffer.from(a.schluessel().trim(), 'hex'), zeiten: { takt: 150, mockups: 300, pakete: 300 }, last: 1 }), fertig = s.laufe();
  danach(t, () => { s.ende(); return fertig; });
  await bis(() => existsSync(join(a.z.projekte, 'Alpha/intern/mockups/index.html')));
  // nothing that was on the line or in a log contains the key or the code
  const roh = Buffer.concat(a.l.mitschnitt.flatMap((m) => [m.rein, m.raus ?? Buffer.alloc(0), Buffer.from(m.was + m.kopf)])), log = a.z.log.join('\n'), k = Buffer.from(a.schluessel().trim(), 'hex');
  for (const [was, x] of [['Schlüssel', k], ['Hex', k.toString('hex')], ['Base64', k.toString('base64').slice(0, 40)], ['Base64url', k.toString('base64url').slice(0, 40)], ['Code', a.code], ['Code glatt', a.code.replaceAll('-', '')]]) { assert.ok(!roh.includes(x), was + ' auf der Leitung'); assert.ok(!log.includes(x.toString()), was + ' im Log'); }
  assert.ok(roh.length > 1000);
});
function o2(a) { const p = a.o('quelle'); schreib(p, Object.fromEntries(Object.entries(PROBE).map(([n, i]) => ['Alpha/' + n, i]))); return p; }

test('Wer alles mitgeschnitten hat und später den Code liest, kommt trotzdem nicht an den Schlüssel', async (t) => {
  const a = await aufbau(t);
  await a.verbinde();
  const s = a.l.mitschnitt.find((m) => m.was === 'kopplung/start').raus, e = a.l.mitschnitt.find((m) => m.was === 'kopplung/ende').rein, echt = a.schluessel().trim();
  const server = e.subarray(0, 32), pc = e.subarray(32, 64), code = a.code.replaceAll('-', '');
  assert.ok(server.equals(s));
  // everything on record and the code, but none of the two private keys: an own one does not help
  const eigen = neuesPaar();
  for (const fremd of [server, pc]) { const k = ableiten({ privat: eigen.privat, fremd, server, pc, code }); assert.ok(k.schluessel.toString('hex') !== echt && !k.beweis.equals(e.subarray(64))); }
  for (const x of [code, a.code, Buffer.concat([server, pc, Buffer.from(code)])]) assert.notEqual(createHash('sha256').update(x).digest('hex'), echt);
  // and the server keeps no private key either
  assert.deepEqual(Object.keys(alles(a.z.daten)).filter((n) => !n.startsWith('quellen/')), ['pc-schluessel']);
});

test('Falscher Code, benutzter Code, wiederholte Nachricht: abgelehnt, ohne zu sagen warum', async (t) => {
  const a = await aufbau(t), falsch = 'AAAA-AAAA-AAAA-AAAA';
  await assert.rejects(a.verbinde(falsch), grund('falsch'));
  await assert.rejects(a.verbinde(''), grund('code'));
  await assert.rejects(a.verbinde('kurz'), grund('code'));
  assert.deepEqual(readdirSync(a.o('pc')), [], 'vom gescheiterten Versuch bleibt nichts');
  assert.ok(a.z.log.some((x) => /falschen oder benutzten PC-Code/.test(x)) && !a.z.log.join().includes(falsch));
  const vorher = a.l.mitschnitt.find((m) => m.was === 'kopplung/ende').rein;
  assert.equal(await a.verbinde(), 'neu', 'der richtige geht danach noch');
  const vorhin = a.l.mitschnitt.findLast((m) => m.was === 'kopplung/ende').rein, schluessel = readFileSync(a.daten('pc-schluessel'), 'utf8');
  const antworten = await Promise.all([vorher, vorhin, randomBytes(96)].map((b) => post(a.z.adresse, WEG + 'ende', b)));
  for (const x of antworten) assert.deepEqual([x.status, x.b.toString()], [403, '{"fehler":"kopplung"}']);
  assert.deepEqual((await post(a.z.adresse, WEG + 'start')).status, 403);
  await assert.rejects(a.verbinde(a.code, 'zweiter'), grund('belegt'));
  await a.neustart();
  assert.equal((await post(a.z.adresse, WEG + 'ende', vorhin)).status, 403, 'auch nach einem Neustart');
  assert.equal(readFileSync(a.daten('pc-schluessel'), 'utf8'), schluessel);
});

test('Geprüft wird nur gegen die Datei', async (t) => {
  const a = await aufbau(t);
  rmSync(a.daten('pc-code'));
  await assert.rejects(a.verbinde(), grund('falsch'));
  await a.neustart();
  const neu = a.z.verbindung.code();
  assert.ok(CODE.test(neu) && neu !== a.code);
  await assert.rejects(a.verbinde(), grund('falsch'));
  assert.equal(await a.verbinde(neu), 'neu');
});

test('Jemand in der Mitte tauscht öffentliche Schlüssel aus: keine Verbindung, und er kann nichts entschlüsseln', async (t) => {
  const a = await aufbau(t), boese = neuesPaar(), abgefangen = [];
  // towards the PC he is the server, towards the server he is the PC; he has everything but the code
  a.l.eingriff = async (was, rein, weiter) => {
    if (was === 'kopplung/start') { const r = await weiter(); a.echt = r.b; return { status: 200, b: boese.oeffentlich }; }
    if (was === 'kopplung/ende') { abgefangen.push(rein); const k = ableiten({ privat: boese.privat, fremd: a.echt, server: a.echt, pc: boese.oeffentlich, code: 'AAAAAAAAAAAAAAAA' }); return weiter(Buffer.concat([a.echt, boese.oeffentlich, k.beweis])); }
  };
  await assert.rejects(a.verbinde(), grund('falsch'));
  assert.ok(!existsSync(a.daten('pc-schluessel')) && existsSync(a.daten('pc-code')) && !existsSync(join(a.o('pc'), DATEI)));
  // only the proof of the PC changed on the way, and only its public key
  for (const [von, bitte] of [[32, 'öffentlicher Schlüssel des PCs'], [64, 'Beweis']]) {
    a.l.eingriff = async (was, rein, weiter) => { if (was === 'kopplung/ende') { rein[von] ^= 1; return weiter(rein); } };
    await assert.rejects(a.verbinde(), grund('falsch'), bitte);
  }
  // values that force a known common secret, towards the server and towards the PC
  const start = (await post(a.z.adresse, WEG + 'start')).b;
  assert.equal((await post(a.z.adresse, WEG + 'ende', Buffer.concat([start, Buffer.alloc(32), Buffer.alloc(32)]))).status, 403);
  a.l.eingriff = async (was) => (was === 'kopplung/start' ? { status: 200, b: Buffer.alloc(32) } : null);
  await assert.rejects(a.verbinde(), grund('adresse'));
  // somebody who says yes to everything is found out, because he cannot answer with the key
  a.l.eingriff = async (was) => (was === 'kopplung/start' ? { status: 200, b: boese.oeffentlich } : was === 'kopplung/ende' ? { status: 204, b: Buffer.alloc(0) } : { status: 200, b: randomBytes(80) });
  await assert.rejects(a.verbinde(), grund('adresse'));
  assert.ok(!existsSync(join(a.o('pc'), DATEI)));
  a.l.eingriff = null;
  assert.equal(await a.verbinde(), 'neu', 'ohne ihn geht es mit demselben Code');
});

test('Zwei PCs zugleich: genau einer gewinnt, der andere erfährt es', async (t) => {
  for (let runde = 0; runde < 5; runde++) {
    const a = await aufbau(t), namen = ['eins', 'zwei', 'drei', 'vier'];
    let da = 0, los;
    const alle = new Promise((ok) => { los = ok; });
    // all of them have proved the code before the first one is served
    a.l.eingriff = async (was) => { if (was === 'kopplung/ende') { if (++da === namen.length) los(); await alle; } };
    const e = await Promise.allSettled(namen.map((n) => a.verbinde(a.code, n)));
    const sieger = namen.filter((_, i) => e[i].value === 'neu');
    assert.equal(sieger.length, 1);
    assert.deepEqual(e.filter((x) => x.status === 'rejected').map((x) => x.reason.art), ['belegt', 'belegt', 'belegt']);
    assert.equal(readFileSync(a.daten('pc-schluessel'), 'utf8'), a.schluessel(sieger[0]));
    for (const n of namen) assert.deepEqual(readdirSync(a.o(n)), n === sieger[0] ? [DATEI] : []);
  }
});

test('Antwort verloren: im selben Lauf oder beim nächsten Mal geht es weiter, niemand ist ausgesperrt', async (t) => {
  await t.test('nur die eine Antwort fehlt', async (t) => {
    const a = await aufbau(t);
    a.l.eingriff = async (was, _, weiter) => { if (was === 'kopplung/ende') { await weiter(); return 'weg'; } };
    assert.equal(await a.verbinde(), 'neu');
  });
  await t.test('danach ist die Leitung ganz weg', async (t) => {
    const a = await aufbau(t);
    let tot = false;
    a.l.eingriff = async (was, _, weiter) => { if (tot) return 'weg'; if (was === 'kopplung/ende') { await weiter(); tot = true; return 'weg'; } };
    await assert.rejects(a.verbinde(), (f) => grund('netz')(f) && /mit demselben PC-Code noch einmal verbinden/.test(f.message));
    assert.ok(!existsSync(a.daten('pc-code')) && existsSync(join(a.o('pc'), NEU)));
    a.l.eingriff = null;
    assert.equal(await a.verbinde(), 'schon', 'der Server hatte den Schlüssel schon');
    assert.deepEqual(readdirSync(a.o('pc')), [DATEI]);
  });
  await t.test('die Nachricht kam gar nicht an', async (t) => {
    const a = await aufbau(t);
    let mal = 0;
    a.l.eingriff = async (was) => (was === 'kopplung/ende' && !mal++ ? 'weg' : null);
    assert.equal(await a.verbinde(), 'neu');
    assert.equal(mal, 2);
  });
  await t.test('die erste Nachricht kommt erst an, als der PC schon neu ansetzt', async (t) => {
    const a = await aufbau(t);
    let erste = null, mal = 0;
    // a slow disk or somebody on the line: swallowed for the PC, delivered just before its second attempt
    a.l.eingriff = async (was, rein, weiter) => { if (was !== 'kopplung/ende') return null; if (!mal++) { erste = rein; return 'weg'; } assert.equal((await weiter(erste)).status, 204); return null; };
    assert.equal(await a.verbinde(), 'neu');
    assert.equal(readFileSync(a.daten('pc-schluessel'), 'utf8'), a.schluessel());
  });
  await t.test('die Nachricht kommt erst an, als der PC aufgegeben hat', async (t) => {
    const a = await aufbau(t);
    let letzte = null;
    a.l.eingriff = async (was, rein) => { if (was !== 'kopplung/ende') return null; letzte = rein; return 'weg'; };
    await assert.rejects(a.verbinde(), grund('netz'));
    a.l.eingriff = null;
    assert.equal((await post(a.z.adresse, WEG + 'ende', letzte)).status, 204);
    assert.equal(await a.verbinde(), 'schon', 'der Schlüssel wurde nicht weggeworfen');
  });
  await t.test('der PC stürzt vor dem Absenden ab', async (t) => {
    const a = await aufbau(t);
    writeFileSync(join(a.o('pc'), NEU), randomBytes(32).toString('hex') + '\n');
    assert.equal(await a.verbinde(), 'neu');
    writeFileSync(join(a.o('kaputt'), DATEI), 'kein Schlüssel');
    await assert.rejects(a.verbinde(a.code, 'kaputt'), grund('belegt'));
  });
});

test('Neustart zwischen den Schritten: es geht von selbst weiter', async (t) => {
  const a = await aufbau(t);
  let mal = 0;
  a.l.eingriff = async (was) => { if (was === 'kopplung/ende' && !mal++) await a.neustart(); };
  assert.equal(await a.verbinde(), 'neu');
  assert.equal(a.l.mitschnitt.filter((m) => m.was === 'kopplung/start').length, 2, 'mit einem neuen öffentlichen Schlüssel');
  // a crash of the server between key and code: the code must not come back to life
  writeFileSync(a.daten('pc-code'), a.code + '\n');
  await a.neustart();
  assert.ok(a.z.verbindung.code() === null && !existsSync(a.daten('pc-code')));
  assert.equal(await a.verbinde(''), 'schon');
});

test('Anderer PC: Datei löschen und neu starten gibt einen neuen Code, der alte PC ist draußen', async (t) => {
  const a = await aufbau(t);
  await a.verbinde();
  rmSync(a.daten('pc-schluessel'));
  await a.neustart();
  const neu = a.z.verbindung.code();
  assert.ok(CODE.test(neu) && neu !== a.code);
  await assert.rejects(a.verbinde(''), grund('code'), 'der alte Schlüssel gilt nicht mehr');
  assert.equal(await a.verbinde(neu, 'zweiter'), 'neu');
  await assert.rejects(a.verbinde(''), grund('belegt'));
  // damaged is not the same as deleted: nobody gets in, and the log says what to do
  writeFileSync(a.daten('pc-schluessel'), 'halb');
  a.z.log.length = 0;
  await a.neustart();
  assert.equal(a.z.verbindung.code(), null);
  assert.match(a.z.log.join(), /pc-schluessel ist beschädigt.*löschen/);
  assert.equal((await post(a.z.adresse, WEG + 'start')).status, 403);
});

test('Falsche Uhr: verbunden wird trotzdem, und es steht da, was zu tun ist', async (t) => {
  const a = await aufbau(t);
  await assert.rejects(verbinden({ ...a.pc(), code: a.code, jetzt: () => Date.now() - 20 * 60_000 }), grund('uhr'));
  assert.deepEqual(readdirSync(a.o('pc')), [DATEI]);
  assert.equal(await a.verbinde(''), 'schon', 'mit richtiger Uhr ohne Code');
});

test('Form und Menge: nur genau passende Nachrichten, und eine Bremse', async (t) => {
  const a = await aufbau(t), u = (...x) => post(a.z.adresse, ...x).then((r) => r.status);
  assert.equal(await u(WEG + 'start', Buffer.alloc(1)), 413);
  for (const n of [0, 95, 97, 5000]) assert.equal(await u(WEG + 'ende', Buffer.alloc(n)), 413, String(n));
  for (const w of ['', 'x', 'start/', 'start?a', 'ende//start', '__proto__']) assert.equal(await u(WEG + w), 404, w);
  assert.equal(await u(WEG + 'start', Buffer.alloc(0), {}, 'GET'), 405);
  assert.equal(await u(WEG + 'ende', Buffer.alloc(96)), 409, 'veralteter Schlüssel des Servers');
  const start = (await post(a.z.adresse, WEG + 'start')).b, falsch = () => u(WEG + 'ende', Buffer.concat([start, neuesPaar().oeffentlich, randomBytes(32)]));
  const s = await Promise.all(Array.from({ length: 30 }, falsch));
  assert.ok(s.every((x) => [403, 429, 503].includes(x)));
  while ((await falsch()) === 403);
  assert.equal(await falsch(), 429);
  assert.ok(a.z.log.filter((x) => /PC-Code verbinden/.test(x)).length <= 1, 'das Log läuft nicht voll');
  await assert.rejects(a.verbinde('AAAA-AAAA-AAAA-AAAA'), grund('warten'));
  // somebody behind the same address (reverse proxy) keeps guessing: the owner gets in all the same
  assert.equal(await a.verbinde(), 'neu');
});

test('Ein falscher Server, der endlos antwortet, füllt den Speicher des PCs nicht', async (t) => {
  let gesendet = 0;
  const server = http.createServer((q, a) => { q.resume(); a.writeHead(200); const los = () => { while (!a.destroyed && gesendet < 400) { gesendet++; if (!a.write(Buffer.alloc(1 << 20))) return; } a.end(); }; a.on('drain', los); los(); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  danach(t, () => { server.closeAllConnections(); server.close(); });
  await assert.rejects(verbinden({ adresse: 'http://127.0.0.1:' + server.address().port, code: 'AAAA-AAAA-AAAA-AAAA', ordner: arbeitsordner(t)('pc'), geduld: [], frist: 20_000 }), grund('adresse'));
  assert.ok(gesendet < 100, gesendet + ' MB angenommen');
});
