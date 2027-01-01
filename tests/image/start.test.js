// The server image as Unraid runs it: first start, sign-in, restart, update, stop, size and memory.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import * as h from './hilfen.js';

const daten = () => 'pspt-img-start';
before(() => { h.bauen(); }, { timeout: 25 * 60_000 });
after(() => h.aufraeumen());

test('Ohne jede Einstellung: die Seite läuft, beide Codes stehen im Log, sie ist über die IP-Adresse erreichbar und sonst nicht', async () => {
  const v = h.datenordner('nichts'), c = h.starte('nichts', v, { env: {} });
  await h.bereit(c);
  const log = await h.ausgabe(c), code = await h.code(c), pc = await h.pcCode(c);
  assert.ok(code && pc && code !== pc);
  // one entry, so that no line of another part gets in between
  assert.ok(log.includes(`Codes zum Einrichten. Jeder gilt nur einmal und ist danach wertlos.\n\n  Einrichtungscode: ${code}\n  Damit legst du im Browser dein Passwort fest: http://ADRESSE:8080/ öffnen und den Code eingeben.\n\n  PC-Code: ${pc}\n  Damit verbindest du deinen PC, wenn er seine Projekte hierher senden soll. Dort auf der Einstellungsseite eingeben, oder im Ordner von Projuvo ausführen:\n  .\\projektseite.ps1 verbinden http://ADRESSE:8080 ${pc}\n`), log);
  assert.doesNotMatch(log, /startet nicht|\[(alert|emerg|crit|error)\]|SCHLUESSEL/);
  assert.equal(h.exec(c, "stat -c '%a %u' /daten/zentrale/pc-code /daten/zentrale/einrichtungscode", { user: '99:100' }).trim(), '600 99\n600 99');
  const host = h.ip(c) + ':8080', keks = await h.einrichten(c, host);
  assert.equal(h.frage(c, '/', { host, headers: { Cookie: keks } }).status, 200);
  assert.equal(h.frage(c, '/', { host: '[2001:db8::1]:8080', headers: { Cookie: keks } }).status, 200);
  for (const fremd of [h.HOST, 'tower', 'localhost', h.ip(c) + '.nip.example']) assert.equal(h.frage(c, '/', { host: fremd, headers: { Cookie: keks } }).status, 421, fremd);
  // a change from a page under another address stays refused
  assert.equal(h.frage(c, '/_api/sicherheit/pruefen', { method: 'POST', host, headers: { Cookie: keks, Origin: 'http://192.0.2.66' } }).status, 403);
  // 409: the checker is already busy with its own first check; either way the request got through to it
  assert.ok([202, 409].includes(h.frage(c, '/_api/sicherheit/pruefen', { method: 'POST', host, headers: { Cookie: keks, Origin: 'http://' + host } }).status));
});

test('Mit einer falschen Einstellung beendet sich der Container mit einem klaren Satz und lässt die Daten unberührt', async () => {
  const v = h.datenordner('leer'), c = h.starte('leer', v, { env: { ADRESSEN: 'http://nas' } });
  await h.bis(() => !h.zustand(c).Running);
  assert.equal(h.zustand(c).ExitCode, 1);
  const log = await h.ausgabe(c);
  assert.match(log, /Projuvo startet nicht:\s*\n- ADRESSEN enthält/);
  assert.doesNotMatch(log, /Zentrale bereit|Prüfer bereit/);
  assert.equal(h.docker('run', '--rm', '--name', 'pspt-img-leer-blick', '--entrypoint', 'sh', '--mount', 'type=volume,source=' + v + ',target=/daten,volume-nocopy', h.IMAGE, '-c', 'ls -A /daten; stat -c %u:%g /daten').trim(), '99:100');
});

test('PUID und PGID: als root oder als ein anderer Teil startet die Seite nicht', async () => {
  const v = h.datenordner('puid');
  for (const [PUID, satz] of [['0', /PUID muss eine Zahl über 0/], ['101', /PUID=101 ist schon/], ['10001', /PUID=10001 ist schon/]]) {
    const c = h.starte('puid', v, { env: { ADRESSEN: h.HOST, PUID } });
    await h.bis(() => !h.zustand(c).Running);
    assert.equal(h.zustand(c).ExitCode, 1, PUID);
    assert.match(await h.ausgabe(c), satz);
  }
});

test('Erster Start auf leerem Datenordner, Anmeldung, Neustart, neuer Container, anderer PUID, Anhalten', async (t) => {
  const v = h.datenordner('start');
  let c = h.starte('start', v);
  await h.bereit(c);
  let keks;

  await t.test('Sauberes Startlog, gesund, Code im Log', async () => {
    const log = await h.ausgabe(c);
    assert.match(log, /Zentrale bereit/);
    assert.match(log, /Prüfer bereit/);
    assert.doesNotMatch(log, /\[(alert|emerg|crit|error)\]|Error|EACCES|EROFS|Permission denied|Hinweis: Für/i);
    assert.ok(await h.code(c));
    await h.bis(() => h.zustand(c).Health.Status === 'healthy', 40_000, 'gesund');
  });

  await t.test('Ohne Anmeldung gibt es nichts, mit ihr die Seite; fremde Namen werden abgewiesen', async () => {
    const zu = h.frage(c, '/', { headers: { Accept: 'text/html' } });
    assert.equal(zu.status, 302);
    assert.match(zu.headers.location, /^\/anmelden\/(\?zurueck=|$)/);
    assert.match(h.frage(c, '/alpha/', { headers: { Accept: 'text/html' } }).headers.location, /^\/anmelden\/\?zurueck=%2Falpha%2F$/);
    assert.equal(h.frage(c, '/_api/projekte').status, 401);
    assert.equal(h.frage(c, '/_seite/app.js').status, 401);
    assert.equal(h.frage(c, '/anmelden/').status, 200);
    keks = await h.einrichten(c);
    for (const weg of ['/', '/_api/projekte', '/_seite/app.js', '/_seite/version.json']) assert.equal(h.frage(c, weg, { headers: { Cookie: keks } }).status, 200, weg);
    // every script the page names is part of the image
    for (const [, weg] of h.frage(c, '/', { headers: { Cookie: keks } }).text.matchAll(/<script src="([^"]+)"/g)) assert.equal(h.frage(c, weg, { headers: { Cookie: keks } }).status, 200, weg);
    assert.match(h.frage(c, '/_seite/version.json', { headers: { Cookie: keks } }).text, /"version":"v[\d.]+ \(<\/>\)"/);
    // the other design is part of the image too, with every file its pages name, and the gate passes the choice on
    const kachel = { Cookie: keks + '; design=kachel' };
    for (const weg of ['/', '/_seite/ueber.html', '/_seite/konto.html']) {
      const seite = h.frage(c, weg, { headers: kachel }).text;
      assert.match(seite, /\/_seite\/kachel\/style\.css/, weg);
      for (const [, datei] of seite.matchAll(/(?:<script src|<link [^>]*href)="([^"]+)"/g)) assert.equal(h.frage(c, datei, { headers: kachel }).status, 200, datei);
    }
    for (const lizenz of ['schrift-sofia-sans', 'schrift-red-hat-display']) assert.match(h.exec(c, 'cat /lizenzen/' + lizenz + '.txt'), /SIL OPEN FONT LICENSE/i, lizenz);
    assert.equal(h.frage(c, '/', { headers: { Host: 'boese.example', Cookie: keks } }).status, 421);
    assert.equal(h.anmelden(c, 'falsches Passwort!!').status, 401);
  });

  await t.test('Neustart behält Konto und Daten', async () => {
    h.exec(c, 'echo merken > /daten/projekte/.probe', { user: '99:100' });
    h.docker('restart', c);
    await h.bereit(c);
    assert.equal(h.anmelden(c).status, 204);
    assert.equal(h.frage(c, '/', { headers: { Cookie: keks } }).status, 200, 'die Sitzung gilt weiter');
    assert.equal(h.exec(c, 'cat /daten/projekte/.probe', { user: '99:100' }).trim(), 'merken');
  });

  await t.test('Neuer Container auf demselben Datenordner (Update), ohne Nur-Lesen, mit Neustart', async () => {
    h.docker('rm', '-f', c);
    c = h.starte('start', v, { nurLesen: false });
    await h.bereit(c);
    assert.equal(h.anmelden(c).status, 204);
    assert.equal((await h.ausgabe(c)).includes('Einrichtungscode'), false);
    // socket and names are left over in /tmp now
    h.docker('restart', c);
    await h.bereit(c);
    assert.equal(h.anmelden(c).status, 204);
  });

  await t.test('Geänderter PUID übernimmt alle Ordner samt Inhalt', async () => {
    h.docker('rm', '-f', c);
    c = h.starte('start', v, { env: { ADRESSEN: h.HOST, PUID: '1500', PGID: '1500' } });
    await h.bereit(c);
    assert.equal(h.anmelden(c).status, 204);
    assert.equal(h.exec(c, 'stat -c %u:%g /daten /daten/zentrale /daten/projekte', { user: '0' }).trim(), '1500:1500\n1500:1500\n1500:1500');
    assert.equal(h.exec(c, 'cat /daten/projekte/.probe', { user: '10001:1500' }).trim(), 'merken');
    assert.equal(h.exec(c, 'stat -c %u:%g /daten/zentrale/konto.json', { user: '1500:1500' }).trim(), '1500:1500');
  });

  await t.test('Anhalten dauert unter 10 Sekunden und endet ohne Fehler', async () => {
    const start = Date.now();
    h.docker('stop', '-t', '10', c);
    const ms = Date.now() - start;
    t.diagnostic('Anhalten: ' + ms + ' ms');
    assert.ok(ms < 10_000, ms + ' ms');
    assert.equal(h.zustand(c).ExitCode, 0);
  });
});

test('Größe des Images und Speicher im Leerlauf', async (t) => {
  const v = h.datenordner('mass'), c = h.starte('mass', v);
  await h.bereit(c);
  await h.warte(8000);
  const groesse = Number(h.docker('image', 'inspect', h.IMAGE, '--format', '{{.Size}}')) / 1e6;
  const [speicher] = h.docker('stats', '--no-stream', '--format', '{{.MemUsage}}', c).split(' / ');
  const rss = h.prozesse(c).filter((p) => p.VmRSS).map((p) => `${p.Cmd.split(' ').slice(0, 3).join(' ')}: ${Math.round(parseInt(p.VmRSS) / 1024)} MB`);
  t.diagnostic(`Image: ${Math.round(groesse)} MB (ungepackt), Speicher des Containers: ${speicher}`);
  rss.forEach((z) => t.diagnostic(z));
  assert.ok(groesse < 800, String(groesse));
  assert.ok(parseFloat(speicher) < 400 && /MiB/.test(speicher), speicher);
});
