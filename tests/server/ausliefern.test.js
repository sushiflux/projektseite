import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GEHEIM, hole, starten } from './umgebung.js';
import name from '../../server/njs/name.js';

const PORT = 18480;
let u;
before(async () => { u = await starten('a', PORT); });
after(() => u && u.beenden());
const get = (pfad, wie) => hole(PORT, pfad, wie);

test('Status nennt den Webserver', async () => assert.deepEqual(JSON.parse((await get('/_api/status')).text), { ok: true, name: 'projektseite' }));

test('Übersicht: nur Ordner mit Mockups oder Changelog, sortiert, Adressen nach der Namensregel', async () => {
  const a = await get('/_api/projekte');
  assert.equal(a.status, 200);
  assert.equal(a.headers['cache-control'], 'no-store');
  const { projekte } = JSON.parse(a.text);
  assert.deepEqual(projekte.map((p) => p.ordner), ['Alpha', 'Beta', 'Defekt', 'Mit Leer;100%', 'Übung']);
  for (const p of projekte) assert.equal(p.pfad, name.pfad(p.ordner));
  assert.ok(!a.text.includes(GEHEIM));
});

test('Übersicht: Zahlen, Bild und neueste Version', async () => {
  const [alpha, beta, defekt] = JSON.parse((await get('/_api/projekte')).text).projekte;
  assert.deepEqual(alpha.mockups, { zahlen: { alle: 3, offen: 1, bau: 1, fertig: 1, namen: ['Eins'] }, bild: { hell: '/alpha/mockups/bilder/hell.png', dunkel: '/alpha/mockups/bilder/hell.png', titel: 'Eins' } });
  assert.deepEqual(alpha.changelog, { neueste: { v: 'v2026.1.3', kanal: 'nightly', datum: '2026-01-03', zeilen: ['Zeile <script>alert(1)</script>'], kurz: 'Die <b>neueste</b> Fassung.' },
    davor: [{ v: 'v2026.1.2', kanal: 'release', datum: '' }], versionen: 2, kanaele: ['release', 'nightly'] });
  assert.equal(alpha.liste, null);
  assert.equal(beta.mockups, null);
  assert.deepEqual(defekt, { ordner: 'Defekt', pfad: 'defekt', mockups: { zahlen: null, bild: null }, changelog: null, liste: null, roadmap: null, zuletzt: null, arbeitstage: [], naechstes: null, marke: { logo: null, wortmarke: null }, herkunft: null });
});

test('Übersicht: von der Roadmap nur die Zahlen und der Titel des nächsten Punkts', async () => {
  const a = await get('/_api/projekte');
  const nach = Object.fromEntries(JSON.parse(a.text).projekte.map((p) => [p.ordner, p.roadmap]));
  assert.deepEqual(nach.Alpha, { zahlen: { alle: 3, offen: 1, arbeit: 1, fertig: 1 } });
  assert.deepEqual(JSON.parse(a.text).projekte.map((p) => p.naechstes), [{ nummer: '1.2', titel: 'Naht prüfen', stand: 'arbeit' }, null, null, null, null]);
  assert.equal(nach.Beta, null, 'a linked roadmap is not read');
  assert.equal(nach.Defekt, null);
  assert.deepEqual(nach['Übung'], { zahlen: null });
  assert.ok(!('Nur-Intern' in nach), 'a roadmap alone makes no tile');
  assert.equal((await get('/nur-intern/')).status, 404);
  assert.ok(!a.text.includes(GEHEIM));
});

test('Roadmap eines Projekts: dieselben Zahlen wie in der Kachel, nur die gezählten Punkte', async () => {
  const a = await get('/_api/roadmap/alpha'), j = JSON.parse(a.text);
  assert.equal(a.status, 200);
  assert.match(a.headers['content-type'], /^application\/json/);
  assert.equal(a.headers['cache-control'], 'no-store');
  assert.deepEqual(j.zahlen, JSON.parse((await get('/_api/projekte')).text).projekte[0].roadmap.zahlen);
  assert.deepEqual(j.punkte.map((p) => [p.nummer, p.stand]), [['1.1', 'fertig'], ['1.2', 'arbeit'], ['1.3', 'offen']]);
  assert.equal(j.gekuerzt, false);
  assert.deepEqual(JSON.parse((await get('/_api/roadmap/%C3%BCbung')).text), { zahlen: null, punkte: [], gekuerzt: false });
  for (const p of ['beta', 'defekt', 'gibtsnicht']) assert.equal((await get('/_api/roadmap/' + p)).status, 404, p);
});

test('Mockups eines Projekts: dieselben Zahlen wie in der Kachel, die Themen als Text', async () => {
  const a = await get('/_api/mockups/alpha'), j = JSON.parse(a.text);
  assert.equal(a.status, 200);
  assert.match(a.headers['content-type'], /^application\/json/);
  assert.equal(a.headers['cache-control'], 'no-store');
  assert.deepEqual([j.ordner, j.pfad], ['Alpha', 'alpha']);
  assert.deepEqual(j.zahlen, JSON.parse((await get('/_api/projekte')).text).projekte[0].mockups.zahlen);
  assert.deepEqual(j.punkte, [
    { nr: 1, thema: 'eins', name: 'Eins', stand: 'offen', datum: '2026-01-01', text: 'Um was es geht.' },
    { nr: 2, thema: 'zwei', name: 'Zwei', stand: 'bau', datum: '2026-01-02', text: null },
    { nr: 3, thema: 'drei', name: 'Drei', stand: 'fertig', datum: '2026-01-03', text: null }]);
  assert.deepEqual(JSON.parse((await get('/_api/mockups/defekt')).text), { ordner: 'Defekt', pfad: 'defekt', zahlen: null, punkte: [] });
  assert.equal(JSON.parse((await get('/_api/mockups/%C3%BCbung')).text).zahlen, null);
  for (const p of ['beta', 'leer', 'gibtsnicht']) assert.equal((await get('/_api/mockups/' + p)).status, 404, p);
});

test('Kurzfassung: je Version im Changelog, neue Fassung sofort, nie über einen Link oder zu groß', async () => {
  const datei = join(u.ordner.projekte, 'Alpha/intern/CHANGELOG.kurz.md'), alt = readFileSync(datei);
  const je = async (p) => JSON.parse((await get('/_api/changelog/' + p)).text).versionen.map((v) => v.kurz);
  const neueste = async (n) => JSON.parse((await get('/_api/projekte')).text).projekte.find((x) => x.ordner === n).changelog.neueste.kurz;
  assert.deepEqual(await je('alpha'), ['Die <b>neueste</b> Fassung.', null]);
  assert.deepEqual([await je('beta'), await neueste('Beta')], [[null], null], 'a linked file is not read');
  try {
    writeFileSync(datei, '## vNEXT\nGanz neu.\n## v2026.1.2\nÄlter.\n');
    assert.deepEqual(await je('alpha'), ['Ganz neu.', 'Älter.']);
    assert.equal(await neueste('Alpha'), 'Ganz neu.');
    writeFileSync(datei, '## v2026.1.3\nx\n' + 'viel\n'.repeat(250000));
    assert.deepEqual([await je('alpha'), await neueste('Alpha')], [[null, null], null]);
    writeFileSync(datei, '## v2026.1.3\n' + '<!--'.repeat(2e5));
    assert.equal((await get('/_api/changelog/alpha')).status, 200);
  } finally { writeFileSync(datei, alt); }
});

test('Roadmap-Seite: Adresse, Schrägstrich, ohne Roadmap 404', async () => {
  const s = await get('/alpha/roadmap/');
  assert.equal(s.status, 200);
  assert.equal(s.text, (await get('/')).text);
  assert.match(s.headers['content-security-policy'], /default-src 'none'/);
  const w = await get('/alpha/roadmap');
  assert.equal(w.status, 301);
  assert.match(w.headers.location, /\/alpha\/roadmap\/$/);
  for (const p of ['/beta/roadmap/', '/beta/roadmap', '/defekt/roadmap/', '/gibtsnicht/roadmap/', '/alpha/roadmap/x']) assert.equal((await get(p)).status, 404, p);
});

test('Changelog eines Projekts', async () => {
  const a = await get('/_api/changelog/alpha');
  const j = JSON.parse(a.text);
  assert.match(a.headers['content-type'], /^application\/json/);
  assert.deepEqual(j.versionen.map((v) => [v.v, v.kanal]), [['v2026.1.3', 'nightly'], ['v2026.1.2', 'release']]);
  assert.equal((await get('/_api/changelog/%C3%BCbung')).status, 404);
  assert.equal((await get('/_api/changelog/gibtsnicht')).status, 404);
  assert.equal(JSON.parse((await get('/_api/changelog/mit%20leer%3B100%25')).text).ordner, 'Mit Leer;100%');
});

test('Seiten: 200 für Projekte, 404 mit derselben Seite für unbekannte', async () => {
  for (const [pfad, status] of [['/', 200], ['/alpha/', 200], ['/alpha/changelog/', 200], ['/beta/changelog/', 200], ['/gibtsnicht/', 404], ['/gibtsnicht/changelog/', 404], ['/leer/', 404], ['/gibtsnicht', 404]]) {
    const a = await get(pfad);
    assert.equal(a.status, status, pfad);
    assert.match(a.text, /Testseite/, pfad);
    assert.equal(a.headers['cache-control'], 'no-store', pfad);
  }
});

test('Seiten: strenge Regel für Inhalte, keine Versionsangabe', async () => {
  const h = (await get('/')).headers;
  assert.match(h['content-security-policy'], /default-src 'none'; script-src 'self'; style-src 'self'/);
  assert.ok(!h['content-security-policy'].includes('unsafe'));
  assert.match(h['content-security-policy'], /form-action 'none'; frame-ancestors 'none'/);
  assert.equal(h['x-content-type-options'], 'nosniff');
  assert.equal(h['cross-origin-resource-policy'], 'same-origin');
  assert.equal(h.server, 'nginx');
});

test('Adressen ohne Schrägstrich am Ende werden umgeleitet', async () => {
  for (const [von, nach] of [['/alpha', '/alpha/'], ['/alpha/mockups', '/alpha/mockups/'], ['/alpha/changelog', '/alpha/changelog/'], ['/alpha/mockups/unter?m=dark', '/alpha/mockups/unter/?m=dark'],
    ['/%C3%BCbung/mockups', '/%C3%BCbung/mockups/'], ['/mit%20leer;100%25/mockups', '/mit%20leer%3B100%25/mockups/']]) {
    const a = await get(von);
    assert.equal(a.status, 301, von);
    assert.equal(a.headers.location, nach);
  }
});

test('Mockups: Startseite, Unterordner und Sonderzeichen', async () => {
  for (const [pfad, inhalt] of [['/alpha/mockups/', /Zentrale Alpha/], ['/alpha/mockups/index.html?v=mobil', /Zentrale Alpha/], ['/alpha/mockups/unter/', /Unterseite/],
    ['/alpha/mockups/100%25%20%C3%BC+a;b.html', /Sonderzeichen/], ['/mit%20leer%3B100%25/mockups/', /Leerzeichen/], ['/%C3%BCbung/mockups/', /Umlaut/], ['/%c3%bcbung/mockups/index.html', /Umlaut/]]) {
    const a = await get(pfad);
    assert.equal(a.status, 200, pfad);
    assert.match(a.text, inhalt, pfad);
  }
});

test('Mockups: vorhandene Seiten laufen, können aber nichts senden und nichts Fremdes laden', async () => {
  const csp = (await get('/alpha/mockups/')).headers['content-security-policy'];
  for (const teil of ["script-src alpha.projekte.localhost/alpha/mockups/ 'unsafe-inline'", "connect-src 'none'", "form-action 'none'", "frame-ancestors 'self'", "default-src 'none'", "worker-src 'none'", 'sandbox allow-scripts allow-same-origin allow-forms allow-modals allow-downloads']) assert.ok(csp.includes(teil), teil);
  assert.ok(!/https?:|\*|popups/.test(csp));
  assert.deepEqual(csp.match(/[\w-]+ [^;]*'self'/g), ["frame-ancestors 'self'"], 'sonst nirgends der ganze Webserver');
});

test('Mockups: Dateitypen', async () => {
  assert.match((await get('/alpha/mockups/modul.mjs')).headers['content-type'], /javascript/);
  assert.match((await get('/alpha/mockups/bilder/hell.png')).headers['content-type'], /^image\/png/);
  assert.match((await get('/alpha/mockups/')).headers['content-type'], /^text\/html; charset=utf-8/);
});

test('Mockups: Teilabruf und HEAD', async () => {
  const a = await get('/alpha/mockups/zahlen.txt', { headers: { Range: 'bytes=2-4' } });
  assert.equal(a.status, 206);
  assert.equal(a.text, '234');
  const h = await get('/alpha/mockups/zahlen.txt', { method: 'HEAD' });
  assert.equal(h.status, 200);
  assert.equal(h.headers['content-length'], '10');
  assert.equal(h.text, '');
});

test('Mockups: eine geänderte Datei ist sofort neu, eine unveränderte wird nicht noch einmal geschickt', async () => {
  const datei = join(u.ordner.projekte, 'Alpha/intern/mockups/unter/index.html');
  const alt = await get('/alpha/mockups/unter/');
  assert.equal(alt.headers['cache-control'], 'no-cache');
  assert.equal((await get('/alpha/mockups/unter/', { headers: { 'If-None-Match': alt.headers.etag } })).status, 304);
  for (const text of ['Unterseite, neue Fassung', 'kurz']) {
    writeFileSync(datei, text);
    const neu = await get('/alpha/mockups/unter/', { headers: { 'If-None-Match': alt.headers.etag } });
    assert.equal(neu.status, 200);
    assert.equal(neu.text, text);
  }
  writeFileSync(datei, 'Unterseite');
});

test('Riesige Dateien eines Projekts reißen die Seite nicht mit', async () => {
  const p = join(u.ordner.projekte, 'Riese'), dateien = ['CHANGELOG.md', 'CHANGELOG.beta.md', 'CHANGELOG.nightly.md'];
  const text = (mb) => '# Deutsch\n' + '## v2026.1.3 (α) · 2026-01-03\n### Neu\n- Eine Zeile mit etwas Text\n'.repeat(mb * 15000);
  const uebersicht = async () => { const a = await get('/_api/projekte'); assert.equal(a.status, 200); return JSON.parse(a.text).projekte.map((x) => x.ordner); };
  mkdirSync(join(p, 'intern/mockups/_zentrale'), { recursive: true });
  writeFileSync(join(p, 'intern/mockups/index.html'), 'Riese');
  const roadmap = async () => JSON.parse((await get('/_api/projekte')).text).projekte.find((x) => x.ordner === 'Riese').roadmap;
  const liste = async () => { const a = await get('/_api/roadmap/riese'); assert.equal(a.status, 200); return JSON.parse(a.text); };
  try {
    // many different numbers are the most there is to remember; above the size limit the file is not read at all
    writeFileSync(join(p, 'intern/ROADMAP.md'), Array.from({ length: 60000 }, (_, i) => `- [ ] 1.${i} x\n`).join(''));
    assert.deepEqual(await roadmap(), { zahlen: { alle: 60000, offen: 60000, arbeit: 0, fertig: 0 } });
    const l = await liste();
    assert.deepEqual([l.zahlen.alle, l.punkte.length, l.gekuerzt], [60000, 2000, true]);
    // the most text there can be, asked for several times at once
    writeFileSync(join(p, 'intern/ROADMAP.md'), Array.from({ length: 250 }, (_, i) => `- [ ] 1.${i} ` + 'ä**b** `c` '.repeat(300) + '\n').join('').slice(0, 900000));
    for (const x of await Promise.all(Array.from({ length: 8 }, liste))) assert.equal(x.punkte.length, x.zahlen.alle);
    // headings with one sub-phase each: the text of every section is collected, on every level
    writeFileSync(join(p, 'intern/ROADMAP.md'), Array.from({ length: 2000 }, (_, i) => `## P\n- [ ] 1.${i} x\n` + '> [!TIP] **viel** Text\n'.repeat(18)).join('').slice(0, 1000000));
    for (const x of await Promise.all(Array.from({ length: 8 }, liste))) assert.equal(x.punkte.length, x.zahlen.alle);
    writeFileSync(join(p, 'intern/ROADMAP.md'), '\n'.repeat(1024 * 1024));
    assert.deepEqual(await roadmap(), { zahlen: null });
    writeFileSync(join(p, 'intern/ROADMAP.md'), '- [ ] 1.1 x\n'.repeat(600000));
    assert.equal(await roadmap(), null);
    assert.equal((await get('/_api/roadmap/riese')).status, 404);
    assert.equal((await get('/riese/roadmap/')).status, 404);
    rmSync(join(p, 'intern/ROADMAP.md'));
    for (const mb of [0.9, 7]) {
      for (const d of dateien) writeFileSync(join(p, d), text(mb));
      const namen = await uebersicht();
      assert.ok(namen.includes('Alpha') && namen.includes('Riese'), mb + ' MB');
      assert.equal((await get('/_api/changelog/riese')).status, 200);
    }
    for (const d of dateien) rmSync(join(p, d));
    writeFileSync(join(p, 'intern/mockups/_zentrale/daten.js'), 'window.ZENTRALE_DATA = ' + JSON.stringify({ topics: [{ name: 'x', bild: 'A'.repeat(7e6) }] }) + ';');
    assert.ok((await uebersicht()).includes('Alpha'));
    // the most topics and the longest explanations a data file can hold, asked for several times at once
    for (const topics of [Array.from({ length: 60000 }, () => ({ name: 'x' })), Array.from({ length: 160 }, () => ({ name: 'x', about: 'ä**b** <!--'.repeat(540) }))]) {
      writeFileSync(join(p, 'intern/mockups/_zentrale/daten.js'), 'window.ZENTRALE_DATA = ' + JSON.stringify({ topics }) + ';');
      for (const x of await Promise.all(Array.from({ length: 8 }, () => get('/_api/mockups/riese')))) assert.equal(JSON.parse(x.text).punkte.length, Math.min(2000, topics.length));
    }
  } finally { rmSync(p, { recursive: true, force: true }); }
});

test('Ein neues Projekt erscheint von selbst', async () => {
  writeFileSync(join(u.ordner.projekte, 'Leer/CHANGELOG.md'), '# Deutsch\n## v1.0\n- Da\n');
  assert.ok(JSON.parse((await get('/_api/projekte')).text).projekte.some((p) => p.ordner === 'Leer'));
});

test('Skripte der Seiten kommen aus web/', async () => {
  const a = await get('/_seite/app.js');
  assert.equal(a.status, 200);
  assert.match(a.headers['content-type'], /javascript/);
});

test('Jede Antwort hat genau eine Regel für Inhalte und lässt sich nicht fremd einrahmen', async () => {
  const lang = '/' + 'a'.repeat(12000);
  for (const [pfad, wie] of [['/'], ['/gibtsnicht/'], ['/alpha'], ['/alpha/changelog/'], ['/alpha/gibt/es/nicht'], ['/_api/status'], ['/_api/projekte'], ['/_api/nichts'], ['/_seite/app.js'], ['/_seite/fehlt'],
    ['/_datei/Alpha/README.md'], ['/%zz'], ['/../x'], [lang], ['/', { method: 'PUT' }], ['/', { headers: { Host: 'boese.example' } }], ['/alpha/changelog/done', { method: 'POST' }]]) {
    const { status, headers } = await get(pfad, wie);
    const csp = headers['content-security-policy'] || '';
    assert.equal(csp.split("default-src 'none'").length, 2, `${pfad.slice(0, 40)} ${status}: ${csp}`);
    assert.match(csp, /frame-ancestors '(none|self)'/, pfad.slice(0, 40));
  }
});

test('Die Info-Seite hat dieselbe Regel wie die Übersicht, sonst laden Aussehen und Skript nicht', async () => {
  const wie = (await get('/')).headers['content-security-policy'];
  assert.match(wie, /style-src 'self'/);
  assert.equal((await get('/_seite/ueber.html')).headers['content-security-policy'], wie);
});
