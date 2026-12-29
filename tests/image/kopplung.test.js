// The whole way of the user with the started image: start without a setting, codes in the log, one command on the PC, projects
// arrive. The PC is played by its own containers, started as docker-compose.yml starts them, and everything between them and
// the server passes through a relay that writes down every byte.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as h from './hilfen.js';

let basis;
const slash = (p) => p.replace(/\\/g, '/');
const ordner = (...n) => { const p = join(basis, ...n); mkdirSync(p, { recursive: true }); return p; };
before(() => { h.bauen(); basis = mkdtempSync(join(tmpdir(), 'pspt-img-')); }, { timeout: 25 * 60_000 });
after(() => { h.aufraeumen(); rmSync(basis, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

function leitung(server) {
  const prog = `const net = require('net'), fs = require('fs'), datei = fs.createWriteStream('/tmp/mitschnitt'); net.createServer((a) => { const b = net.connect(8080, '${server}'); for (const [x, y] of [[a, b], [b, a]]) { x.on('data', (d) => { datei.write(d); y.write(d); }); x.on('end', () => y.end()); x.on('error', () => y.destroy()); } }).listen(8080);`;
  return h.hilfscontainer('leitung', ['--tmpfs', '/tmp:mode=1777,size=64m'], ['node', '-e', prog]);
}

test('Vom ersten Start bis zum Projekt auf der Seite', async (t) => {
  const v = h.datenordner('kopplung'), c = h.starte('kopplung', v, { env: {} });
  await h.bereit(c);
  const code = await h.pcCode(c), direkt = 'http://' + h.ip(c) + ':8080', l = leitung(h.ip(c)), adresse = 'http://' + h.ip(l) + ':8080';
  const keks = await h.einrichten(c, h.ip(c));
  const inDaten = () => h.exec(c, 'ls /daten/zentrale', { user: '99:100' }).trim().split('\n');
  const logSeit = async (tun) => { const vorher = (await h.ausgabe(c)).length; await tun(); return (await h.ausgabe(c)).slice(vorher); };
  let schluessel, sieger;

  await t.test('Ohne Code und mit falschem Code: ein klarer Satz, nichts verbunden', async () => {
    const ohne = await h.verbinde('pc-ohne', { adresse: direkt, ordner: ordner('ohne') });
    assert.deepEqual([ohne.ende, /fehlt der PC-Code/.test(ohne.text)], [3, true], ohne.text);
    for (const falsch of ['AAAA-AAAA-AAAA-AAAA', await h.code(c)]) {
      const r = await h.verbinde('pc-falsch', { adresse: direkt, code: falsch, ordner: ordner('falsch') });
      assert.deepEqual([r.ende, /nimmt diesen PC-Code nicht an/.test(r.text)], [1, true], r.text);
    }
    assert.deepEqual(readdirSync(ordner('falsch')), []);
    assert.ok(inDaten().includes('pc-code') && !inDaten().includes('pc-schluessel'));
  });

  await t.test('Viele abgelehnte Nachrichten schieben die Codes nicht aus dem Log', async () => {
    const senden = (pfad) => h.frage(c, pfad, { method: 'POST', host: h.ip(c), body: 'x', headers: { 'Content-Type': 'application/octet-stream' } }).status;
    const neu = await logSeit(async () => {
      for (let i = 0; i < 20; i++) for (const pfad of ['probe', 'kopplung/ende', 'gibt-es-nicht']) assert.match(String(senden('/_api/empfang/' + pfad)), /^4/);
      await h.warte(500);
    });
    assert.ok(neu.split('\n').length < 5, neu);
  });

  await t.test('Neustart davor: derselbe Code steht wieder im Log', async () => {
    const neu = await logSeit(async () => { h.docker('restart', c); await h.bereit(c); });
    assert.ok(neu.includes('PC-Code: ' + code) && !neu.includes('Einrichtungscode'), neu);
  });

  await t.test('Zwei PCs zugleich: genau einer wird verbunden', async () => {
    const [a, b] = await Promise.all(['eins', 'zwei'].map((n) => h.verbinde('pc-' + n, { adresse, code: ' ' + code.toLowerCase(), ordner: ordner(n) })));
    assert.deepEqual([a.ende, b.ende].sort(), [0, 1], a.text + b.text);
    sieger = a.ende === 0 ? 'eins' : 'zwei';
    assert.match(a.text + b.text, /jetzt verbunden, Schlüssel und Uhr passen/);
    assert.match(a.text + b.text, /schon mit einem anderen PC/);
    assert.deepEqual([readdirSync(ordner(sieger)), readdirSync(ordner(sieger === 'eins' ? 'zwei' : 'eins'))], [['abgleich-schluessel'], []]);
    schluessel = readFileSync(join(ordner(sieger), 'abgleich-schluessel'), 'utf8').trim();
    assert.ok(!(a.text + b.text).includes(schluessel));
    assert.equal(h.exec(c, 'cat /daten/zentrale/pc-schluessel', { user: '99:100' }).trim(), schluessel);
    assert.ok(!inDaten().includes('pc-code'));
  });

  await t.test('Danach: der Code ist wertlos und steht nach einem Neustart nicht mehr im Log, der PC bleibt verbunden', async () => {
    const neu = await logSeit(async () => { h.docker('restart', c); await h.bereit(c); });
    assert.doesNotMatch(neu, /-Code|Einrichtungscode/);
    const r = await h.verbinde('pc-spaet', { adresse, code, ordner: ordner('spaet') });
    assert.deepEqual([r.ende, /schon mit einem anderen PC/.test(r.text)], [1, true], r.text);
    const nochmal = await h.verbinde('pc-nochmal', { adresse, ordner: ordner(sieger) });
    assert.deepEqual([nochmal.ende, /ist schon verbunden/.test(nochmal.text)], [0, true], nochmal.text);
  });

  await t.test('Der echte Abgleich sendet mit dem Schlüssel, die Seite zeigt das Projekt', async () => {
    const p = ordner('projekte', 'Alpha', 'intern', 'mockups');
    writeFileSync(join(p, 'index.html'), '<title>Mockup Alpha</title>');
    writeFileSync(join(ordner('projekte', 'Alpha'), 'CHANGELOG.md'), '# Deutsch\n## v1.0\n- Eins\n');
    const dateien = ['abgleich/src', 'zentrale/src', 'pruefer/src', 'server/njs'].flatMap((o) => ['-v', slash(join(h.repo, o)) + ':/programm/' + o + ':ro']);
    const s = h.hilfscontainer('abgleich', ['-e', 'ABGLEICH_ADRESSE=' + adresse, '-v', slash(ordner('projekte')) + ':/projekte:ro', '-v', slash(ordner('listen')) + ':/listen:ro', '-v', slash(join(ordner(sieger), 'abgleich-schluessel')) + ':/run/secrets/abgleich:ro', '--tmpfs', '/tmp:mode=1777', '--tmpfs', '/home/node:uid=1000,gid=1000', ...dateien], ['node', '/programm/abgleich/src/dienst.mjs']);
    const mit = (weg) => h.frage(c, weg, { host: h.ip(c), headers: { Cookie: keks } });
    await h.bis(() => /Mockup Alpha/.test(mit('/alpha/mockups/').text), 60_000, 'Projekt auf der Seite');
    assert.match(await h.ausgabe(s), /Der Abgleich läuft\.[\s\S]*Verbunden\./);
    h.docker('stop', '-t', '5', s);
  });

  await t.test('Weder Schlüssel noch Code auf der Leitung, der Schlüssel in keinem Log', async () => {
    const roh = Buffer.from(h.exec(l, 'base64 /tmp/mitschnitt'), 'base64'), k = Buffer.from(schluessel, 'hex');
    assert.ok(roh.length > 3000 && roh.includes('kopplung/ende') && roh.includes('/_api/empfang/teile'), 'die Leitung hat alles gesehen');
    for (const x of [k, schluessel, k.toString('base64').slice(0, 40), code, code.toLowerCase(), code.replaceAll('-', '')]) assert.ok(!roh.includes(x));
    for (const x of [c, l, 'pspt-img-abgleich']) assert.ok(!(await h.ausgabe(x)).includes(schluessel), x);
  });

  await t.test('Anderer PC: eine Datei löschen und neu starten gibt einen neuen Code, der alte Schlüssel ist draußen', async () => {
    h.exec(c, 'rm /daten/zentrale/pc-schluessel', { user: '99:100' });
    const neu = await logSeit(async () => { h.docker('restart', c); await h.bereit(c); }), neuerCode = /PC-Code: (\S+)/.exec(neu)?.[1];
    assert.ok(neuerCode && neuerCode !== code);
    assert.equal((await h.verbinde('pc-alt', { adresse, ordner: ordner(sieger) })).ende, 3);
    assert.equal((await h.verbinde('pc-neu', { adresse, code: neuerCode, ordner: ordner('neu') })).ende, 0);
    const alt = await h.verbinde('pc-alt', { adresse, ordner: ordner(sieger) });
    assert.deepEqual([alt.ende, /früheren Schlüssel/.test(alt.text)], [1, true], alt.text);
    assert.equal(h.frage(c, '/alpha/mockups/', { host: h.ip(c), headers: { Cookie: keks } }).status, 200, 'Konto und Projekte bleiben');
  });
});

test('Der Befehl am PC: verbinden, noch einmal verbinden, trennen', { skip: process.platform !== 'win32' && 'nur unter Windows' }, async (t) => {
  // a copy of the program with other names for containers and volumes, so that nothing running on this PC is touched
  const NAME = 'pspt-img-befehl', seite = ordner('pc', 'Seite');
  for (const o of ['abgleich/src', 'zentrale/src', 'pruefer/src', 'server/njs', 'windows']) cpSync(join(h.repo, o), join(seite, o), { recursive: true });
  const kopie = (datei, wie) => { const alt = readFileSync(join(h.repo, datei), 'utf8'), neu = wie(alt); assert.notEqual(neu, alt); writeFileSync(join(seite, datei), neu); };
  kopie('projektseite.ps1', (s) => s.replaceAll("'projektseite-", `'${NAME}-`));
  // the network of the test instead of an own one; the server has no other
  kopie('docker-compose.yml', (s) => s.replace(/\n {2}abgleich:\n {4}name: [^\n]*\n {4}labels:\n[^\n]*\s*$/, `\n  abgleich:\n    name: ${h.NETZ}\n    external: true\n`));
  assert.ok(readFileSync(join(seite, 'docker-compose.yml'), 'utf8').includes('external: true'));
  writeFileSync(join(ordner('pc', 'Beta'), 'CHANGELOG.md'), '# Deutsch\n## v2.0\n- Zwei\n');
  writeFileSync(join(seite, '.env'), `PROJEKTE_ORDNER='${slash(ordner('pc'))}'\nLISTEN_ORDNER='${slash(ordner('offen'))}'\nPROJEKTSEITE_PORT=80\n`);
  ordner('pc', 'Seite', '.secrets'); // left by something else, with the rights of the folder above
  const env = { ...process.env, PROJEKTSEITE_NAME: NAME, COMPOSE_PROJECT_NAME: NAME };
  const ps = (...a) => new Promise((ok) => { const k = execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(seite, 'projektseite.ps1'), ...a], { env, encoding: 'utf8', timeout: 90_000, windowsHide: true }, (f, aus, fehler) => ok({ ende: f ? f.code : 0, text: aus + fehler })); k.stdin.end(); });
  h.merke(NAME + '-abgleich');

  const c = h.starte('befehl-server', h.datenordner('befehl-server'), { env: {} });
  await h.bereit(c);
  const code = await h.pcCode(c), adresse = h.ip(c) + ':8080', geheim = () => readFileSync(join(seite, '.secrets', 'abgleich-schluessel'), 'utf8').trim();

  await t.test('Ohne Code, wenn niemand tippen kann: endet mit einem klaren Satz', async () => {
    const r = await ps('verbinden', adresse);
    assert.equal(r.ende, 1, r.text);
    assert.match(r.text, /Zum Verbinden fehlt der PC-Code\. Er steht auf Unraid im Log des Containers/);
    assert.doesNotMatch(readFileSync(join(seite, '.env'), 'utf8'), /ABGLEICH_ADRESSE/);
  });
  await t.test('Falsche Adresse und falscher Code: der Grund steht da', async () => {
    assert.match((await ps('verbinden', 'http://x/pfad')).text, /Bitte die Adresse der Projektseite auf Unraid angeben/);
    const r = await ps('verbinden', adresse, 'AAAA-AAAA-AAAA-AAAA');
    assert.equal(r.ende, 1);
    assert.match(r.text, /FEHLER: Unraid nimmt diesen PC-Code nicht an/);
  });
  await t.test('Ein Lauf mit Code: verbunden, der Abgleich läuft und sendet', async () => {
    const r = await ps('verbinden', adresse, code);
    assert.equal(r.ende, 0, r.text);
    assert.match(r.text, /Dieser PC ist jetzt verbunden, Schlüssel und Uhr passen\.[\s\S]*Der Abgleich mit Unraid läuft\./);
    assert.ok(!r.text.includes(geheim()));
    assert.match(readFileSync(join(seite, '.env'), 'utf8'), new RegExp(`ABGLEICH_ADRESSE='http://${adresse.replaceAll('.', '\\.')}'`));
    await h.bis(() => h.exec(c, 'cat /daten/projekte/Beta/CHANGELOG.md 2>/dev/null; true', { user: '99:100' }).includes('Zwei'), 60_000, 'Projekt vom PC');
    const rechte = await new Promise((ok) => { execFile('icacls', [join(seite, '.secrets', 'abgleich-schluessel')], { encoding: 'latin1', windowsHide: true }, (_, aus) => ok(aus)); });
    assert.equal(rechte.split('\n').filter((z) => /:\(/.test(z)).length, 2, rechte); // this account and Windows itself
  });
  await t.test('Noch einmal ohne Code: verbindet einfach wieder', async () => {
    const vorher = geheim(), r = await ps('verbinden', adresse);
    assert.equal(r.ende, 0, r.text);
    assert.match(r.text, /Dieser PC ist schon verbunden/);
    assert.equal(geheim(), vorher);
  });
  await t.test('Trennen beendet den Abgleich, der Server behält den Stand', async () => {
    const r = await ps('trennen');
    assert.equal(r.ende, 0, r.text);
    assert.equal(h.docker('ps', '-a', '--filter', 'name=^' + NAME + '-abgleich$', '--format', '{{.Names}}').trim(), '');
    assert.match(h.exec(c, 'cat /daten/projekte/Beta/CHANGELOG.md', { user: '99:100' }), /Zwei/);
  });
});
