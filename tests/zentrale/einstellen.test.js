// The settings page: the same addresses on the server (behind the sign-in) and on the PC (with a helper that is only played here).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Sendefehler } from '../../abgleich/src/senden.mjs';
import { pruefe } from '../../zentrale/src/einstellen/briefkasten.mjs';
import { pcDienst } from '../../zentrale/src/pc.mjs';
import { frage, HOST, zentrale } from './hilfen.js';

const KENNUNG = 'Iv23liBEISPIEL123456', TOKEN = 'ghu_' + 'a1b2'.repeat(9), ERNEUERN = 'ghr_' + 'c3d4'.repeat(9), CODE = 'K7QM-2XHD-RF4P-N6TA';
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function bis(pruef, was = 'Zustand', ms = 10_000) { for (const ende = Date.now() + ms; ;) { const r = await pruef(); if (r) return r; if (Date.now() > ende) throw new Error('nicht eingetreten: ' + was); await warte(20); } }

/** GitHub with one account, a few repositories with a changelog each, and nothing else. */
async function github(t, repos) {
  const st = { repos, fragen: [], ja: false }, sha = (s) => Buffer.from(s.padEnd(20, '.')).toString('hex').slice(0, 40);
  const server = http.createServer(async (q, a) => {
    let text = '';
    for await (const x of q) text += x;
    const u = new URL(q.url, 'http://x'), sende = (s, j) => { a.writeHead(s, { 'Content-Type': 'application/json' }); a.end(JSON.stringify(j)); };
    st.fragen.push(q.url);
    if (u.pathname === '/login/device/code') { sende(200, { device_code: 'geraet-geheim-1234567890', user_code: 'WDJB-MJHT', expires_in: 900, interval: 1 }); return; }
    if (u.pathname === '/login/oauth/access_token') { sende(200, st.ja ? { access_token: TOKEN, expires_in: 28800, refresh_token: ERNEUERN, refresh_token_expires_in: 15897600 } : { error: 'authorization_pending' }); return; }
    if (q.headers.authorization !== 'Bearer ' + TOKEN) { sende(401, {}); return; }
    if (u.pathname === '/user') { sende(200, { login: 'Beispiel' }); return; }
    if (u.pathname === '/user/installations') { sende(200, { total_count: 1, installations: [{ id: 7, account: { login: 'Beispiel' }, html_url: 'https://github.com/settings/installations/7', suspended_at: null }] }); return; }
    if (u.pathname === '/user/installations/7/repositories') { sende(200, { total_count: st.repos.length, repositories: st.repos.map((name) => ({ name, owner: { login: 'Beispiel' } })) }); return; }
    const m = /^\/repos\/Beispiel\/([^/]+)(\/.*)?$/.exec(u.pathname);
    if (!m || !st.repos.includes(m[1])) { sende(404, {}); return; }
    if (!m[2]) { sende(200, { default_branch: 'main' }); return; }
    if (m[2] === '/commits') { sende(200, [{ commit: { committer: { date: '2026-01-02T03:04:05Z' }, tree: { sha: sha(m[1]) } } }]); return; }
    if (m[2].startsWith('/git/trees/')) { sende(200, { tree: [], truncated: false }); return; }
    sende(404, {});
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const adresse = 'http://127.0.0.1:' + server.address().port;
  st.einstellung = { adressen: { web: adresse, api: adresse }, pause: () => warte(10) };
  return st;
}
const kopf = (host, mehr = {}) => ({ Host: host, 'Content-Type': 'application/json', Origin: 'http://' + host, 'X-Projektseite': 'einstellungen', ...mehr });

/** The service of the PC with its folders, and a helper that takes requests and answers as it is told. */
async function pc(t, { hilft = true, annahme = 1500, verbinde, gh } = {}) {
  const basis = mkdtempSync(join(tmpdir(), 'pspt-einst-')), o = (...n) => { const p = join(basis, ...n); mkdirSync(p, { recursive: true }); return p; };
  const p = { basis, log: [], auftraege: [], uhr: { vor: 0 }, stand: { ordner: { pfad: 'D:\\Projekte', da: true, anzahl: 2, projekte: [] }, adresse: null, auftrag: null }, antwort: null, lebt: hilft, nimmt: true };
  const auftragDatei = join(o('post', 'auftrag'), 'auftrag.json'), standDatei = join(o('post', 'antwort'), 'stand.json');
  let nr = 0;
  p.schreibe = () => { writeFileSync(standDatei + '.neu', JSON.stringify({ fassung: 1, zeit: Date.now() + p.uhr.vor + nr++, ...p.stand })); renameSync(standDatei + '.neu', standDatei); };
  const uhr = setInterval(() => {
    if (!p.lebt) return;
    try {
      if (p.nimmt && existsSync(auftragDatei)) {
        const a = JSON.parse(readFileSync(auftragDatei, 'utf8'));
        rmSync(auftragDatei);
        p.auftraege.push(a);
        p.stand.auftrag = { id: a.id, was: a.was, stand: 'laeuft', seit: Date.now() + p.uhr.vor };
      }
      p.schreibe();
    } catch { /* renamed at this moment */ }
  }, 20);
  t.after(() => clearInterval(uhr));
  p.fertig = (mehr) => { Object.assign(p.stand.auftrag, { stand: 'fertig' }, mehr); };
  if (hilft) p.schreibe();
  p.start = async () => { p.d = await pcDienst({ ablage: o('ablage'), post: o('post'), schluessel: o('geheim'), abgleich: o('abgleich'), port: 0, adresse: '127.0.0.1', melde: (x) => p.log.push(x), jetzt: () => Date.now() + p.uhr.vor, github: { ...gh?.einstellung, takt: 100 }, verbinde, annahme }); };
  await p.start();
  t.after(async () => { await p.d.ende(); rmSync(basis, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); });
  p.ordner = o;
  p.lies = async () => (await frage(p.d.port, '/_api/einstellungen', { headers: { Host: 'projekte' } })).json;
  p.sende = (weg, inhalt = {}, mehr) => frage(p.d.port, '/_api/einstellungen/' + weg, { method: 'POST', headers: kopf('projekte', mehr), body: JSON.stringify(inhalt) });
  p.wenn = (stand) => bis(async () => { const a = (await p.lies()).auftrag; return a?.stand === stand && a; }, 'Auftrag ' + stand);
  return p;
}
/** Everything the service has written anywhere, and its log. */
function geschrieben(p) {
  const lies = (o) => readdirSync(o, { withFileTypes: true }).map((e) => (e.isDirectory() ? lies(join(o, e.name)) : e.name + readFileSync(join(o, e.name), 'latin1'))).join('\n');
  return lies(p.basis) + p.log.join('\n') + JSON.stringify(p.auftraege);
}
const WAHL = 'ab'.repeat(16);

test('Unraid: nur angemeldet; der PC-Code steht da, bis ein PC verbunden ist', async (t) => {
  const gh = await github(t, ['alpha']), z = await zentrale(t, { github: gh.einstellung }), keks = await z.einrichten();
  const lies = async (k) => z.hole('/_api/einstellungen', { headers: k ? { Cookie: k } : {} });
  assert.equal((await lies()).status, 401);
  assert.ok(!(await lies()).text.includes('code'));
  const s = (await lies(keks)).json;
  assert.deepEqual([s.ort, s.helfer, s.ordner, s.auftrag, s.unraid], ['unraid', null, null, null, null]);
  assert.match(s.pc.code, /^([A-Z2-7]{4}-){3}[A-Z2-7]{4}$/);
  assert.ok(z.log.join().includes(s.pc.code));
  assert.deepEqual([s.pc.stand, s.pc.projekte, s.pc.kontakt], ['aus', 3, '2026-01-02T03:04:05.000Z']);
  writeFileSync(join(z.ordner, 'pc-schluessel'), 'ab'.repeat(32) + '\n');
  await z.neustart();
  const an = (await lies(keks)).json.pc;
  assert.deepEqual([an.stand, an.code], ['an', null]);
  writeFileSync(join(z.ordner, 'pc-schluessel'), 'kaputt');
  await z.neustart();
  assert.deepEqual([(await lies(keks)).json.pc.stand, (await lies(keks)).json.pc.code], ['defekt', null]);
});

test('Unraid: jede Änderung braucht Sitzung, eigene Herkunft, eigenen Kopf und JSON', async (t) => {
  const gh = await github(t, ['alpha']), z = await zentrale(t, { github: gh.einstellung }), keks = await z.einrichten();
  const sende = (weg, inhalt = {}, mehr = {}) => z.hole('/_api/einstellungen/' + weg, { method: 'POST', headers: { ...kopf(HOST), Cookie: keks, ...mehr }, body: JSON.stringify(inhalt) });
  for (const [mehr, status] of [[{ Cookie: '' }, 401], [{ Origin: 'http://boese.example' }, 403], [{ Origin: 'null' }, 403], [{ Origin: '' }, 403], [{ 'Sec-Fetch-Site': 'cross-site' }, 403], [{ 'Sec-Fetch-Site': 'same-site' }, 403], [{ 'X-Projektseite': '' }, 403], [{ 'X-Projektseite': 'x' }, 403], [{ 'Content-Type': 'text/plain' }, 415], [{ 'Content-Type': 'application/x-www-form-urlencoded' }, 415]]) {
    const a = await sende('github/kennung', { kennung: KENNUNG }, mehr);
    assert.equal(a.status, status, JSON.stringify(mehr));
    assert.ok(a.json.fehler && a.json.text);
  }
  assert.equal((await z.hole('/_api/einstellungen', { headers: { Cookie: keks } })).json.github.stand, 'vorbereiten', 'nichts davon hat etwas geändert');
  for (const weg of ['ordner/waehlen', 'ordner/uebernehmen', 'unraid/verbinden', 'unraid/trennen', 'auftrag/schliessen', 'x', '__proto__', 'constructor', '']) assert.equal((await sende(weg)).status, 404, weg);
  assert.equal((await z.hole('/_api/einstellungen/github/trennen', { headers: { Cookie: keks } })).status, 405);
  for (const inhalt of [{}, { kennung: 1 }, [], { kennung: 'x'.repeat(5000) }]) assert.match(String((await sende('github/kennung', inhalt)).status), /^4/);
});

test('Unraid: mit GitHub verbinden, sofort abrufen, trennen', async (t) => {
  const gh = await github(t, ['alpha']), z = await zentrale(t, { github: gh.einstellung }), keks = await z.einrichten();
  const lies = async () => (await z.hole('/_api/einstellungen', { headers: { Cookie: keks } })).json.github;
  const sende = (weg, inhalt = {}) => z.hole('/_api/einstellungen/' + weg, { method: 'POST', headers: { ...kopf(HOST), Cookie: keks }, body: JSON.stringify(inhalt) });
  assert.match((await lies()).vorbereiten, /\/settings\/apps\/new\?.*contents=read/);
  assert.deepEqual([(await sende('github/kennung', { kennung: '12345' })).json.fehler, (await sende('github/kennung', { kennung: ' ' + KENNUNG + ' ' })).status], ['kennung', 204]);
  const c = await sende('github/verbinden');
  assert.deepEqual([c.status, c.json.code], [200, 'WDJB-MJHT']);
  assert.deepEqual([(await lies()).anmeldung.code, (await lies()).anmeldung.stand, (await lies()).stand], ['WDJB-MJHT', 'wartet', 'aus'], 'nach dem Neuladen steht der Code noch da');
  gh.ja = true;
  await bis(async () => (await lies()).stand === 'an' && z.getan.length);
  assert.deepEqual([(await lies()).konto, (await lies()).kennung, z.getan], ['Beispiel', KENNUNG, ['wecken']]);
  assert.deepEqual([(await sende('github/abrufen')).status, (await sende('github/abrufen')).status], [202, 429]);
  await z.neustart();
  const text = (await z.hole('/_api/einstellungen', { headers: { Cookie: keks } })).text + z.log.join();
  assert.equal((await lies()).stand, 'an');
  for (const x of [TOKEN, ERNEUERN, 'geraet-geheim']) assert.ok(!text.includes(x));
  assert.equal((await sende('github/trennen')).status, 204);
  assert.deepEqual([(await lies()).stand, (await lies()).konto, z.getan.at(-1)], ['aus', null, 'leeren']);
  assert.ok(!readFileSync(join(z.ordner, 'github.json'), 'utf8').includes('ghu_'));
});

test('PC: ohne Hilfsprogramm sagt die Seite es, nichts wird angenommen; kommt es, geht es', async (t) => {
  const p = await pc(t, { hilft: false });
  const s = await p.lies();
  assert.deepEqual([s.ort, s.helfer.laeuft, s.ordner, s.pc], ['pc', false, null, null]);
  assert.match(s.helfer.text, /projektseite\.ps1 start/);
  const a = await p.sende('ordner/waehlen');
  assert.deepEqual([a.status, a.json.fehler, a.json.kopf], [503, 'helfer', 'Das Hilfsprogramm läuft nicht']);
  // an old state from days ago does not count as running
  p.uhr.vor = -5 * 24 * 3600_000; p.schreibe(); p.uhr.vor = 0;
  const alt = await p.lies();
  assert.deepEqual([alt.helfer.laeuft, alt.ordner], [false, { pfad: 'D:\\Projekte', da: true, projekte: 2 }]);
  p.lebt = true;
  await bis(async () => (await p.lies()).helfer.laeuft);
  assert.equal((await p.sende('ordner/waehlen')).status, 202);
  // it stops answering in the middle
  await bis(() => p.stand.auftrag);
  p.lebt = false;
  await p.lies(); // its last sign of life
  p.uhr.vor = 60_000;
  const tot = await p.wenn('fehler');
  assert.deepEqual([tot.was, tot.fehler.fehler], ['waehlen', 'helfer']);
});

test('PC: Ordner wählen, ansehen, übernehmen; ein Pfad reist nie im Auftrag', async (t) => {
  const p = await pc(t);
  const a = await p.sende('ordner/waehlen', { pfad: 'C:\\Windows', id: 'x' });
  assert.equal(a.status, 202);
  assert.deepEqual([(await p.wenn('laeuft')).was, (await p.sende('ordner/waehlen')).json.fehler, (await p.sende('unraid/trennen')).json.fehler], ['waehlen', 'laeuft', 'laeuft']);
  await bis(() => p.stand.auftrag);
  assert.deepEqual(Object.keys(p.auftraege[0]).sort(), ['fassung', 'id', 'was', 'zeit']);
  p.fertig({ pfad: 'D:\\Neu', wahl: WAHL, vorschau: { pfad: 'D:\\Neu', gleich: false, projekte: 2, namen: ['Alpha', 'Beta'] } });
  const v = await p.wenn('fertig');
  assert.deepEqual([v.id, v.vorschau, 'wahl' in v], [a.json.id, { pfad: 'D:\\Neu', gleich: false, projekte: 2, namen: ['Alpha', 'Beta'] }, false]);
  await p.d.ende(); await p.start();
  assert.deepEqual((await p.lies()).auftrag.vorschau, v.vorschau, 'auch nach einem Neustart des Dienstes');
  assert.equal((await p.sende('ordner/uebernehmen', { id: 'f'.repeat(32) })).status, 409);
  assert.equal((await p.sende('ordner/uebernehmen', {})).status, 400);
  const u = await p.sende('ordner/uebernehmen', { id: v.id, pfad: 'C:\\Windows' });
  assert.equal(u.status, 202);
  await bis(() => p.auftraege.length === 2);
  assert.deepEqual([p.auftraege[1].was, p.auftraege[1].wahl, Object.keys(p.auftraege[1]).sort()], ['wechseln', WAHL, ['fassung', 'id', 'wahl', 'was', 'zeit']]);
  assert.equal((await p.sende('ordner/uebernehmen', { id: v.id })).status, 409, 'nur einmal');
  p.fertig({ stand: 'fehler', fehler: { art: 'start', text: 'Der alte Ordner gilt wieder.' } });
  const f = await p.wenn('fehler');
  assert.deepEqual([f.was, f.fehler], ['wechseln', { fehler: 'start', kopf: 'Der Wechsel hat nicht geklappt', text: 'Der alte Ordner gilt wieder.' }]);
  assert.equal((await p.sende('auftrag/schliessen', { id: f.id })).status, 204);
  assert.equal((await p.lies()).auftrag, null);
});

test('PC: Vorschau gleich, abgebrochen oder zu alt lässt sich nicht übernehmen; Fehler tragen ihre Überschrift', async (t) => {
  const p = await pc(t);
  const waehle = async (mehr) => { const n = p.auftraege.length; await bis(async () => (await p.sende('ordner/waehlen')).status === 202); await bis(() => p.auftraege.length > n); p.fertig(mehr); return p.wenn(mehr.stand ?? 'fertig'); };
  const gleich = await waehle({ vorschau: { pfad: 'D:\\Projekte', gleich: true, projekte: 2, namen: [] } });
  assert.equal((await p.sende('ordner/uebernehmen', { id: gleich.id })).json.fehler, 'vorschau');
  const ab = await waehle({ abgebrochen: true });
  assert.deepEqual([ab.abgebrochen, ab.vorschau, (await p.sende('ordner/uebernehmen', { id: ab.id })).status], [true, null, 409]);
  const leer = await waehle({ stand: 'fehler', pfad: 'D:\\Leer', fehler: { art: 'leer', text: 'x' } });
  assert.deepEqual([leer.pfad, leer.fehler.kopf], ['D:\\Leer', 'In diesem Ordner liegt kein Projekt']);
  const gut = await waehle({ wahl: WAHL, vorschau: { pfad: 'D:\\Neu', gleich: false, projekte: 1, namen: ['A'] } });
  p.uhr.vor = 11 * 60_000;
  await warte(100);
  assert.equal((await p.sende('ordner/uebernehmen', { id: gut.id })).json.fehler, 'vorschau');
  assert.equal((await p.lies()).auftrag, null);
});

test('PC: nimmt niemand den Auftrag, wird er zurückgezogen', async (t) => {
  const p = await pc(t, { annahme: 300 });
  p.nimmt = false;
  await p.sende('ordner/waehlen');
  assert.equal((await p.wenn('fehler')).fehler.fehler, 'helfer');
  assert.deepEqual(readdirSync(join(p.basis, 'post', 'auftrag')), []);
});

test('PC: mit Unraid verbinden; der Code steht nirgends, Fehler kommen im Klartext an', async (t) => {
  const rufe = [];
  let nein = new Sendefehler('falsch', 'Unraid nimmt diesen PC-Code nicht an.');
  const p = await pc(t, { verbinde: async (x) => { rufe.push(x); if (nein) throw nein; writeFileSync(join(x.ordner, 'abgleich-schluessel'), 'x'); } });
  assert.deepEqual((await p.lies()).unraid, { stand: 'aus', adresse: null, bekannt: false, gesendet: null, fehler: null });
  await p.sende('unraid/verbinden', { adresse: '192.0.2.10:8080', code: CODE });
  const f = await p.wenn('fehler');
  assert.deepEqual([f.was, f.fehler, p.auftraege.length], ['verbinden', { fehler: 'falsch', kopf: 'Der PC-Code stimmt nicht', text: 'Unraid nimmt diesen PC-Code nicht an.' }, 0]);
  for (const adresse of ['http://x/pfad', 'ftp://x', 'http://a:b@x', 'x y', "http://x';rm"]) { await p.sende('unraid/verbinden', { adresse, code: CODE }); await bis(async () => (await p.lies()).auftrag?.fehler?.fehler === 'adresse', adresse); }
  assert.equal(rufe.length, 1, 'mit einer falschen Adresse wird nichts gefragt');
  nein = null;
  const a = await p.sende('unraid/verbinden', { adresse: 'HTTP://NAS.example.org:8080/', code: CODE });
  await bis(() => p.auftraege.length === 1);
  assert.deepEqual([rufe[1].code, p.auftraege[0].was, p.auftraege[0].adresse, Object.keys(p.auftraege[0]).sort()], [CODE, 'senden', 'http://nas.example.org:8080', ['adresse', 'fassung', 'id', 'was', 'zeit']]);
  p.stand.adresse = 'http://nas.example.org:8080';
  p.fertig();
  assert.equal((await p.wenn('fertig')).id, a.json.id);
  writeFileSync(join(p.ordner('abgleich'), 'stand.json'), JSON.stringify({ kontakt: Date.parse('2026-01-02T03:04:05Z'), fehler: 'Unraid ist nicht erreichbar.' }));
  assert.deepEqual((await p.lies()).unraid, { stand: 'an', adresse: 'http://nas.example.org:8080', bekannt: true, gesendet: '2026-01-02T03:04:05.000Z', fehler: 'Unraid ist nicht erreichbar.' });
  for (const x of [CODE, CODE.replaceAll('-', '')]) assert.ok(!geschrieben(p).includes(x));
  await p.sende('unraid/trennen');
  await bis(() => p.auftraege.at(-1).was === 'beenden');
  p.stand.adresse = null; p.fertig();
  await p.wenn('fertig');
  assert.deepEqual([(await p.lies()).unraid.stand, (await p.lies()).unraid.bekannt], ['aus', true]);
});

test('PC: ein Ordner auf dem PC gilt immer, der Rest kommt von GitHub, Trennen nimmt nur das weg', async (t) => {
  const gh = await github(t, ['alpha', 'beta', 'intern', 'Rezepte']);
  gh.ja = true;
  const p = await pc(t, { gh });
  p.stand.ordner.projekte = [{ name: 'Mein Alpha', repo: 'Alpha', konto: 'beispiel' }, { name: 'rezepte', repo: null, konto: null }];
  await p.sende('github/kennung', { kennung: KENNUNG });
  assert.equal((await p.sende('github/verbinden')).status, 200);
  const g = await bis(async () => { const x = (await p.lies()).github; return x.abgerufen && x; }, 'abgerufen');
  assert.deepEqual(g.repos, [{ repo: 'alpha', projekt: 'Mein Alpha', art: 'ordner' }, { repo: 'beta', projekt: 'beta', art: 'github' }, { repo: 'intern', projekt: null, art: 'privat' }, { repo: 'Rezepte', projekt: 'rezepte', art: 'ordner' }]);
  assert.equal(g.auswaehlen, 'https://github.com/settings/installations/7');
  assert.ok(!gh.fragen.some((x) => /\/repos\/Beispiel\/(alpha|Rezepte)/.test(x)), 'was hier liegt, wird gar nicht geholt');
  for (const x of [TOKEN, ERNEUERN, 'geraet-geheim']) assert.ok(!geschrieben(p).includes(x), 'auch nicht in der Ablage');
  const baum = join(p.ordner('ablage'), 'projekte');
  await bis(() => /beta/.test(readFileSync(join(baum, '.herkunft.json'), 'utf8') + readdirSync(baum)) || gh.fragen.some((x) => x.includes('/beta')));
  // the folder on the PC is gone for now: nothing is taken for "only on GitHub"
  p.stand.ordner = { ...p.stand.ordner, da: false, projekte: [] };
  await bis(async () => /nicht bekannt/.test((await p.lies()).github.meldung ?? ''));
  assert.ok(!gh.fragen.some((x) => /\/repos\/Beispiel\/alpha/.test(x)));
  assert.equal((await p.sende('github/trennen')).status, 204);
  assert.deepEqual([(await p.lies()).github.stand, (await p.lies()).github.repos, readdirSync(baum).filter((n) => !n.startsWith('.'))], ['aus', [], []]);
});

test('PC: fremde Webseite, Mockup und falsche Form ändern nichts', async (t) => {
  const p = await pc(t);
  for (const mehr of [{ Origin: 'http://boese.example' }, { Origin: 'null' }, { Origin: 'http://projekte:81' }, { Origin: 'https://projekte.boese.example' }, { 'Sec-Fetch-Site': 'cross-site' }, { 'X-Projektseite': '' }]) {
    const a = await p.sende('ordner/waehlen', {}, mehr);
    assert.deepEqual([a.status, a.json.fehler], [403, 'herkunft'], JSON.stringify(mehr));
  }
  assert.equal((await p.sende('ordner/waehlen', {}, { 'Content-Type': 'text/plain' })).status, 415);
  for (const m of ['PUT', 'DELETE', 'POST']) assert.equal((await frage(p.d.port, '/_api/einstellungen', { method: m, headers: kopf('projekte') })).status, 405);
  assert.equal((await frage(p.d.port, '/_api/projekte', { headers: { Host: 'projekte' } })).status, 404);
  await warte(100);
  assert.deepEqual([p.auftraege, (await p.lies()).auftrag], [[], null]);
});

test('Briefkasten: ein gefälschter oder kaputter Stand wird nicht geglaubt', () => {
  for (const x of [null, [], 'x', {}, { fassung: 2, zeit: 1 }, { fassung: 1 }, { fassung: 1, zeit: 'x' }]) assert.equal(pruefe(x), null);
  const s = pruefe({ fassung: 1, zeit: 5, ordner: { pfad: 7 }, adresse: {}, auftrag: { id: '../x', was: 'waehlen', stand: 'fertig' } });
  assert.deepEqual([s.ordner, s.adresse, s.auftrag], [null, null, null]);
  const v = pruefe({ fassung: 1, zeit: 5, auftrag: { id: WAHL, was: 'waehlen', stand: 'fertig', wahl: 'x', vorschau: { pfad: 'x'.repeat(9000), namen: Array(999).fill('n'.repeat(999)).concat(5), projekte: -1 }, fehler: 'x' } }).auftrag;
  assert.deepEqual([v.wahl, v.vorschau.pfad.length, v.vorschau.namen.length, v.vorschau.namen[0].length, v.vorschau.projekte, v.fehler], [null, 500, 200, 200, 0, null]);
});
