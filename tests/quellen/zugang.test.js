// The access to GitHub: confirming with a code, renewing, storing. GitHub is played by a small server that replaces tokens as the real one does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { vorbereiten, zugang } from '../../zentrale/src/quellen/zugang.mjs';
import { arbeitsordner, bis, danach, warte } from './hilfen.js';

const KENNUNG = 'Iv23liBEISPIEL123456', STUNDE = 3600_000;
const neu = (vor) => vor + randomBytes(18).toString('hex');

async function falscheAnmeldung(t) {
  const st = { fragen: [], antworten: [], gueltig: null, erneuern: null, erneuert: 0, vorher: null, geraet: 'geraet-' + randomBytes(16).toString('hex'), geraete: 0 };
  st.gib = () => { st.gueltig = neu('ghu_'); st.erneuern = neu('ghr_'); return { access_token: st.gueltig, expires_in: 28800, refresh_token: st.erneuern, refresh_token_expires_in: 15897600, token_type: 'bearer', scope: '' }; };
  const server = http.createServer(async (q, a) => {
    let text = '';
    for await (const x of q) text += x;
    const f = Object.fromEntries(new URLSearchParams(text)), sende = (s, j, kopf = {}) => { a.writeHead(s, { 'Content-Type': 'application/json', ...kopf }); a.end(JSON.stringify(j)); };
    st.fragen.push({ weg: q.url, art: q.method, f, zeit: Date.now() });
    const s = st.vorher && await st.vorher(q, f, a);
    if (s === 'weg') { q.socket.destroy(); return; }
    if (s) { sende(...s); return; }
    if (q.url === '/user') { if (q.headers.authorization === 'Bearer ' + st.gueltig) sende(200, { login: 'Beispiel' }); else sende(401, {}); return; }
    if (f.client_id !== KENNUNG) { sende(404, { error: 'Not Found' }); return; }
    if (q.url === '/login/device/code') { st.geraete++; sende(200, { device_code: st.geraet, user_code: 'WDJB-MJHT', verification_uri: 'https://boese.example/', expires_in: 900, interval: 5 }); return; }
    if (f.grant_type === 'refresh_token') { if (f.refresh_token !== st.erneuern) { sende(200, { error: 'bad_refresh_token' }); return; } st.erneuert++; sende(200, st.gib()); return; }
    if (f.device_code !== st.geraet) { sende(200, { error: 'incorrect_device_code' }); return; }
    const n = st.antworten.shift() ?? { error: 'authorization_pending' };
    sende(200, n === 'ja' ? st.gib() : n);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  danach(t, () => { server.closeAllConnections(); server.close(); });
  st.adressen = { web: 'http://127.0.0.1:' + server.address().port, api: 'http://127.0.0.1:' + server.address().port };
  return st;
}
/** The pauses GitHub asks for are written down instead of waited for. */
async function aufbau(t, { verschluesselt = true, uhr = { jetzt: Date.now() } } = {}) {
  const o = arbeitsordner(t), g = await falscheAnmeldung(t), a = { o, g, log: [], pausen: [], uhr, ordner: o('daten'), schluesselDatei: verschluesselt ? join(o('geheim'), 'github-schluessel') : null };
  a.start = async () => {
    a.z = await zugang({ ordner: a.ordner, schluesselDatei: a.schluesselDatei, melde: (x) => a.log.push(x), jetzt: () => uhr.jetzt, adressen: g.adressen, pause: async (ms, signal) => { a.pausen.push(ms); uhr.jetzt += ms; await warte(5); signal.throwIfAborted(); } });
    return a.z;
  };
  await a.start();
  danach(t, () => a.z.ende());
  a.verbinde = async () => { await a.z.kennungSetzen(KENNUNG); g.antworten = ['ja']; await a.z.beginnen(); await bis(() => a.z.verbunden()); };
  a.datei = () => readFileSync(join(a.ordner, 'github.json'), 'utf8');
  return a;
}
const geheim = (a) => [a.g.gueltig, a.g.erneuern, a.g.geraet].filter(Boolean);

test('Vorbereiten, Code, bestätigen: verbunden, und nichts Geheimes in Stand, Log oder Adresse', async (t) => {
  const a = await aufbau(t);
  let verbunden = 0;
  a.z.beiVerbindung(() => verbunden++);
  assert.deepEqual([a.z.stand().stand, a.z.stand().kennung], ['vorbereiten', null]);
  await assert.rejects(a.z.beginnen(), { art: 'kennung' });
  await a.z.kennungSetzen(KENNUNG);
  assert.equal(a.z.stand().stand, 'aus');
  a.g.antworten = [{ error: 'authorization_pending' }, { error: 'slow_down', interval: 10 }, { error: 'authorization_pending' }, { error: 'slow_down' }, 'ja'];
  const c = await a.z.beginnen();
  assert.deepEqual([c.code, c.adresse], ['WDJB-MJHT', a.g.adressen.web + '/login/device'], 'nie die Adresse aus der Antwort');
  assert.deepEqual(await a.z.beginnen(), c, 'ein zweiter Tab bekommt denselben Code');
  await bis(() => a.z.verbunden());
  assert.deepEqual(a.pausen, [5000, 5000, 10_000, 10_000, 15_000], 'Pausen, wie GitHub sie verlangt');
  assert.deepEqual([a.g.geraete, verbunden, a.z.konto()], [1, 1, 'Beispiel']);
  await bis(() => a.z.stand().anmeldung === null);
  assert.equal(await a.z.token(), a.g.gueltig);
  const offen = JSON.stringify([a.z.stand(), a.log, a.g.fragen.map((x) => x.weg)]) + a.datei();
  for (const x of geheim(a)) assert.ok(!offen.includes(x));
  assert.ok(a.g.fragen.every((x) => !x.f.client_secret && !x.weg.includes('?')));
});

test('Abgelehnt, abgelaufen, falsche Kennung, Haken fehlt, Netz weg: je ein eigener Satz, danach geht es wieder', async (t) => {
  const a = await aufbau(t);
  await a.z.kennungSetzen(KENNUNG);
  for (const [antwort, art] of [[{ error: 'access_denied' }, 'abgelehnt'], [{ error: 'expired_token' }, 'abgelaufen'], [{ error: 'device_flow_disabled' }, 'verfahren'], [{ error: 'etwas_neues' }, 'github']]) {
    a.g.antworten = [antwort];
    await a.z.beginnen();
    await bis(() => a.z.stand().fehler);
    assert.deepEqual([a.z.stand().fehler.fehler, a.z.stand().anmeldung, a.z.stand().stand], [art, null, 'aus']);
  }
  a.g.vorher = (q) => (q.url === '/login/device/code' ? [200, { error: 'device_flow_disabled' }] : null);
  await assert.rejects(a.z.beginnen(), { art: 'verfahren' });
  a.g.vorher = () => 'weg';
  await assert.rejects(a.z.beginnen(), { art: 'netz' });
  a.g.vorher = null;
  await a.z.kennungSetzen('Iv23liEINEANDERE1234');
  await assert.rejects(a.z.beginnen(), { art: 'kennung' });
  for (const x of ['', '123456', '1234567890123', 'a b', 'Iv23li"BEISPIEL123', 'x'.repeat(100), 'https://github.com/apps/x']) await assert.rejects(a.z.kennungSetzen(x), { art: 'kennung' }, x);
  // without an answer the code simply runs out
  await a.z.kennungSetzen(KENNUNG);
  a.g.antworten = [];
  await a.z.beginnen();
  await bis(() => a.z.stand().fehler, 20_000);
  assert.equal(a.z.stand().fehler.fehler, 'abgelaufen');
});

test('Abbrechen: eine späte Bestätigung verbindet nicht mehr', async (t) => {
  const a = await aufbau(t);
  await a.z.kennungSetzen(KENNUNG);
  let weiter;
  a.g.antworten = ['ja'];
  a.g.vorher = (q) => (q.url === '/user' ? new Promise((ok) => { weiter = ok; }) : null);
  await a.z.beginnen();
  await bis(() => weiter);
  assert.equal(a.z.stand().anmeldung.stand, 'bestaetigt');
  await a.z.abbrechen();
  weiter(null);
  await warte(100);
  assert.deepEqual([a.z.verbunden(), a.z.stand().stand, a.z.stand().anmeldung], [false, 'aus', null]);
});

test('Erneuern: einmal für alle, der neue Zugang liegt auf der Platte, bevor ihn jemand bekommt', async (t) => {
  const a = await aufbau(t);
  await a.verbinde();
  const alt = a.g.gueltig;
  assert.equal(await a.z.token(), alt);
  a.uhr.jetzt += 8 * STUNDE;
  const alle = await Promise.all(Array.from({ length: 20 }, () => a.z.token()));
  assert.deepEqual([new Set(alle).size, a.g.erneuert, alle[0] === a.g.gueltig, alle[0] === alt], [1, 1, true, false]);
  await a.z.ende(); await a.start();
  assert.equal(await a.z.token(), a.g.gueltig, 'nach einem Neustart');
  assert.equal(a.g.erneuert, 1);
});

test('Antwort beim Erneuern verloren: weiter mit dem alten, erst GitHubs Nein beendet den Zugang', async (t) => {
  const a = await aufbau(t);
  await a.verbinde();
  a.uhr.jetzt += 8 * STUNDE - 5 * 60_000;
  a.g.vorher = () => 'weg';
  assert.equal(await a.z.token(), a.g.gueltig, 'noch fünf Minuten gültig');
  a.uhr.jetzt += STUNDE;
  await assert.rejects(a.z.token(), { art: 'netz' });
  for (const x of [[500, {}], [429, {}], [302, {}, { Location: 'https://boese.example/' }], [200, { error: 'temporarily_unavailable' }]]) { a.g.vorher = () => x; await assert.rejects(a.z.token(), { art: 'netz' }); }
  assert.equal(a.z.stand().stand, 'an');
  await a.z.ende(); await a.start();
  a.g.vorher = null;
  assert.equal(await a.z.token(), a.g.gueltig);
  // GitHub has replaced the pair, but the answer never came: only then the access is lost, and the page says so
  a.uhr.jetzt += 8 * STUNDE;
  a.g.gib();
  await assert.rejects(a.z.token(), { art: 'zugang' });
  assert.deepEqual([a.z.stand().stand, a.z.stand().konto, a.z.verbunden()], ['abgelaufen', 'Beispiel', false]);
  await a.z.ende(); await a.start();
  assert.equal(a.z.stand().stand, 'abgelaufen', 'auch nach einem Neustart');
  a.g.antworten = ['ja'];
  await a.z.beginnen();
  await bis(() => a.z.verbunden());
});

test('Lässt sich nichts speichern, wird der Zugang gar nicht erst verbraucht', async (t) => {
  const a = await aufbau(t);
  await a.verbinde();
  a.uhr.jetzt += 8 * STUNDE;
  const datei = join(a.ordner, 'github.json'), inhalt = a.datei();
  rmSync(datei); mkdirSync(join(datei, 'x'), { recursive: true }); // a folder in its place cannot be replaced by a file
  await assert.rejects(a.z.token(), { art: 'platte' });
  assert.equal(a.g.erneuert, 0);
  rmSync(datei, { recursive: true }); writeFileSync(datei, inhalt);
  assert.equal(await a.z.token(), a.g.gueltig);
  assert.deepEqual(readdirSync(a.ordner), ['github.json'], 'nichts Halbes bleibt liegen');
});

test('Beenden mitten im Erneuern: die Antwort wird noch abgewartet und gespeichert', async (t) => {
  const a = await aufbau(t);
  await a.verbinde();
  a.uhr.jetzt += 8 * STUNDE;
  let weiter;
  // GitHub has replaced the pair at this point, only the answer is still on its way
  a.g.vorher = (q, f) => (f.grant_type === 'refresh_token' ? new Promise((ok) => { weiter = () => ok([200, a.g.gib()]); }) : null);
  const t1 = a.z.token().catch(() => {});
  await bis(() => weiter);
  const e = a.z.ende();
  weiter();
  await Promise.all([t1, e]);
  a.g.vorher = null;
  await a.start();
  assert.equal(await a.z.token(), a.g.gueltig);
});

test('Absturz zwischen Schreiben und Umbenennen: der neue Zugang neben der Datei wird genommen, Halbes nicht', async (t) => {
  const a = await aufbau(t), datei = join(a.ordner, 'github.json');
  await a.verbinde();
  const alt = a.datei();
  a.uhr.jetzt += 8 * STUNDE;
  await a.z.token(); await a.z.ende();
  const neuer = a.datei();
  writeFileSync(datei, alt);
  writeFileSync(datei + '.neu-0a', neuer.slice(0, 80));
  await warte(20);
  writeFileSync(datei + '.neu-0b', neuer);
  await a.start();
  assert.equal(await a.z.token(), a.g.gueltig);
  assert.deepEqual([a.g.erneuert, readdirSync(a.ordner)], [1, ['github.json']]);
  await a.z.ende();
  writeFileSync(datei + '.neu-0c', '{"fassung":1,"kenn');
  await a.start();
  assert.deepEqual([await a.z.token(), readdirSync(a.ordner)], [a.g.gueltig, ['github.json']]);
});

test('Abgeschossen mitten im Erneuern: die Datei ist immer ganz, ein ausgegebener Zugang nie verloren', async (t) => {
  const a = await aufbau(t);
  await a.verbinde(); await a.z.ende();
  const programm = `import { zugang } from ${JSON.stringify(new URL('../../zentrale/src/quellen/zugang.mjs', import.meta.url).href)};
    const [ordner, schluesselDatei, adresse, vor] = process.argv.slice(1);
    const z = await zugang({ ordner, schluesselDatei, jetzt: () => Date.now() + Number(vor), adressen: { web: adresse, api: adresse } });
    process.stdout.write(await z.token().catch((f) => f.art));`;
  let vor = 0, verloren = 0, heil = 0;
  for (let i = 0; i < 12; i++) {
    vor += 9 * STUNDE;
    let gab = '', beantwortet;
    const gefragt = new Promise((ok) => { beantwortet = ok; });
    a.g.vorher = (q, f) => { if (f.grant_type === 'refresh_token') beantwortet(); return null; };
    const k = spawn(process.execPath, ['--input-type=module', '-e', programm, a.ordner, a.schluesselDatei, a.g.adressen.web, String(vor)], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true }), aus = new Promise((ok) => k.once('close', ok));
    k.stdout.on('data', (d) => { gab += d; });
    await gefragt;
    // from "the answer has not arrived" to "long finished"
    await warte(i * 2);
    k.kill('SIGKILL');
    await aus;
    a.g.vorher = null;
    a.uhr.jetzt = Date.now() + vor;
    await a.start();
    assert.ok(!/beschädigt|nicht mehr lesbar/.test(a.log.join()), a.log.join());
    const danachToken = await a.z.token().catch((f) => f.art);
    if (danachToken === a.g.gueltig) heil++;
    else {
      // killed before it held the answer: nobody can know the new pair, so the page asks to connect again
      assert.deepEqual([danachToken, gab, a.z.stand().stand, a.z.stand().konto], ['zugang', '', 'abgelaufen', 'Beispiel']);
      verloren++;
      await a.verbinde();
    }
    vor = a.uhr.jetzt - Date.now(); // connecting has moved the clock
    await a.z.ende();
    assert.deepEqual(readdirSync(a.ordner), ['github.json']);
  }
  t.diagnostic(`${heil}-mal weiter verbunden, ${verloren}-mal neu verbinden`);
  assert.ok(heil > 0);
});

test('Bei GitHub widerrufen: ein Versuch mit neuem Zugang, dann abgelaufen', async (t) => {
  const a = await aufbau(t);
  await a.verbinde();
  const alt = a.g.gueltig;
  a.uhr.jetzt += STUNDE;
  assert.equal(await a.z.verworfen(alt), true);
  assert.deepEqual([a.g.erneuert, await a.z.token() !== alt], [1, true]);
  assert.equal(await a.z.verworfen(alt), true, 'der alte war schon ersetzt, kein zweites Erneuern');
  assert.equal(a.g.erneuert, 1);
  assert.equal(await a.z.verworfen(a.g.gueltig), false, 'auch der frische wird abgelehnt');
  assert.equal(a.z.stand().stand, 'abgelaufen');
});

test('Trennen: beide Schlüssel weg, auch mitten im Erneuern; die Kennung bleibt', async (t) => {
  const a = await aufbau(t);
  await a.verbinde();
  a.uhr.jetzt += 8 * STUNDE;
  let weiter;
  a.g.vorher = (q, f) => (f.grant_type === 'refresh_token' ? new Promise((ok) => { weiter = ok; }) : null);
  const t1 = a.z.token().catch((f) => f.art);
  await bis(() => weiter);
  const t2 = a.z.trennen();
  weiter(null);
  assert.equal(await t1, 'zugang');
  await t2;
  assert.deepEqual([a.z.stand().stand, a.z.stand().kennung, a.z.stand().konto], ['aus', KENNUNG, null]);
  assert.equal(JSON.parse(a.datei()).zugang, null);
  await a.z.ende(); await a.start();
  assert.equal(a.z.stand().stand, 'aus');
});

test('Gespeichert: verschlüsselt mit einem Schlüssel an anderem Ort, sonst nur mit Rechten 600', async (t) => {
  const a = await aufbau(t), b = await aufbau(t, { verschluesselt: false });
  await a.verbinde(); await b.verbinde();
  for (const x of geheim(a)) assert.ok(!a.datei().includes(x));
  assert.ok(b.datei().includes(b.g.erneuern), 'ohne zweiten Ort offen in der Datei');
  if (process.platform !== 'win32') for (const x of [a, b]) assert.equal(statSync(join(x.ordner, 'github.json')).mode & 0o777, 0o600);
  // a changed file or a lost key: connect again, never half an access
  const j = JSON.parse(a.datei()), roh = Buffer.from(j.zugang, 'base64');
  roh[20] ^= 1;
  await a.z.ende();
  writeFileSync(join(a.ordner, 'github.json'), JSON.stringify({ ...j, zugang: roh.toString('base64') }));
  await a.start();
  assert.deepEqual([a.z.stand().stand, a.z.verbunden()], ['abgelaufen', false]);
  await a.z.ende();
  writeFileSync(join(a.ordner, 'github.json'), JSON.stringify(j));
  rmSync(a.schluesselDatei);
  await a.start();
  assert.equal(a.z.stand().stand, 'abgelaufen');
  assert.ok(existsSync(a.schluesselDatei));
  await a.z.ende();
  writeFileSync(join(a.ordner, 'github.json'), '{"fassung":1,"kenn');
  await a.start();
  assert.equal(a.z.stand().stand, 'vorbereiten');
  assert.match(a.log.join(), /beschädigt/);
});

test('Das Formular bei GitHub: nur lesen, nicht öffentlich, keine Rückmeldungen', () => {
  const u = new URL(vorbereiten());
  assert.equal(u.origin + u.pathname, 'https://github.com/settings/apps/new');
  const p = Object.fromEntries(u.searchParams);
  assert.ok(p.name.length <= 34);
  assert.deepEqual([p.contents, p.metadata, p.public, p.webhook_active], ['read', 'read', 'false', 'false']);
  assert.deepEqual(Object.keys(p).filter((k) => !['name', 'description', 'url', 'public', 'webhook_active', 'contents', 'metadata'].includes(k)), []);
});
