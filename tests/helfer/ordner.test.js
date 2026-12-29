// The whole way on a PC, with a copy of the program, own names in Docker and an own port: start, choose another folder on the page,
// go back when it does not start, a folder that is gone, and removing the helper. Only the window of Windows is played.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { arbeitsordner, bis, kopie, NUR_WINDOWS, powershell } from './hilfen.js';

const NAME = 'pspt-helf', PORT = 18493, slash = (p) => p.replaceAll('\\', '/');
const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
const frage = (weg, { method = 'GET', body, headers } = {}) => new Promise((ok) => {
  const q = http.request({ host: '127.0.0.1', port: PORT, path: weg, method, headers: { Host: 'projekte', ...headers } }, (a) => { let text = ''; a.setEncoding('utf8').on('data', (x) => { text += x; }).on('end', () => { let json = null; try { json = JSON.parse(text); } catch { /* a page */ } ok({ status: a.statusCode, text, json }); }); });
  q.on('error', () => ok({ status: 0, text: '', json: null })); q.end(body);
});
const sende = (weg, inhalt = {}, mehr) => frage('/_api/einstellungen/' + weg, { method: 'POST', body: JSON.stringify(inhalt), headers: { Origin: 'http://projekte', 'Content-Type': 'application/json', 'X-Projektseite': 'einstellungen', ...mehr } });
const lies = async () => (await frage('/_api/einstellungen')).json;
const namen = async () => (await frage('/_api/projekte')).json?.projekte?.map((p) => p.ordner).sort();
const fertig = (id) => bis(async () => { const a = (await lies())?.auftrag; return a?.id === id && a.stand !== 'laeuft' && a; }, 'Auftrag fertig', 120_000);

test('Ordner wechseln auf der Seite, zurück bei einem Fehler, fehlender Ordner, Entfernen', NUR_WINDOWS, async (t) => {
  const o = arbeitsordner(t), aufraeumen = () => {
    for (const c of ['web', 'einstellungen', 'pruefer', 'abgleich']) try { docker('rm', '-f', `${NAME}-${c}`); } catch { /* was not there */ }
    for (const n of ['netz', 'intern', 'aussen', 'einstellungen', 'github', 'abgleich']) try { docker('network', 'rm', `${NAME}-${n}`); } catch { /* was not there */ }
    for (const v of ['ergebnis', 'datenbank', 'github', 'abgleich']) try { docker('volume', 'rm', '-f', `${NAME}-${v}`); } catch { /* was not there */ }
    try { docker('image', 'rm', '-f', `${NAME}-pruefer`); } catch { /* was not there */ }
  };
  aufraeumen();
  const k = kopie(o, NAME, { 'pruefer/Dockerfile': () => 'FROM node:26-alpine\nUSER node\nCMD ["node", "-e", "require(\'http\').createServer((q, a) => a.end(\'{}\')).listen(8080)"]\n' });
  t.after(async () => { await k.ps('helfer-entfernen'); aufraeumen(); });
  const projekt = (...n) => { writeFileSync(join(o(...n), 'CHANGELOG.md'), '# Deutsch\n## v1.0\n- Eins\n'); };
  projekt('pc', 'Alt'); projekt("neu's Übung", 'Neu');
  writeFileSync(join(k.seite, '.env'), `PROJEKTE_ORDNER='${slash(o('pc'))}'\nLISTEN_ORDNER='${slash(o('offen'))}'\nPROJEKTSEITE_PORT=${PORT}\n`);
  const neu = o("neu's Übung");
  const waehle = async (pfad) => { k.waehle(pfad); const a = await sende('ordner/waehlen'); assert.equal(a.status, 202, a.text); return fertig(a.json.id); };
  const uebernimm = async (id) => { const a = await sende('ordner/uebernehmen', { id }); assert.equal(a.status, 202, a.text); return fertig(a.json.id); };

  const r = await k.ps('start');
  assert.equal(r.ende, 0, r.text);
  assert.doesNotMatch(r.text, /WARNUNG/);

  await t.test('gestartet: Verknüpfung, kein Fenster, Rechte, kein Port nach außen', async () => {
    const s = await powershell(`[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false; $l = (New-Object -ComObject WScript.Shell).CreateShortcut('${join(o('autostart'), 'Projektseite Helfer.lnk')}'); $p = @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${k.seite}\\windows\\helfer.ps1*' }); ConvertTo-Json -Compress @{ ziel = $l.TargetPath; arg = $l.Arguments; stil = $l.WindowStyle; anzahl = $p.Count; fenster = @($p | Where-Object { (Get-Process -Id $_.ProcessId).MainWindowHandle -ne 0 }).Count; hoert = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.OwningProcess -in $p.ProcessId }).Count; rechte = @((Get-Acl '${join(k.seite, '.run', 'post')}').Access | ForEach-Object { $_.IdentityReference.Value }).Count }`);
    const j = JSON.parse(s.text);
    assert.match(j.ziel, /\\conhost\.exe$/i);
    assert.ok(j.arg.startsWith('--headless "') && j.arg.includes(`-File "${k.seite}\\windows\\helfer.ps1"`), j.arg);
    assert.deepEqual([j.stil, j.fenster, j.hoert, j.rechte], [7, 0, 0, 2]);
    assert.ok(j.anzahl >= 1);
    assert.equal(docker('port', NAME + '-einstellungen'), '');
    assert.match(docker('port', NAME + '-web'), /^80\/tcp -> 127\.0\.0\.1:\d+\s*$/);
    const d = JSON.parse(docker('inspect', NAME + '-einstellungen'))[0];
    assert.ok(!d.Mounts.some((m) => /docker\.sock/.test(m.Source) || m.Destination === '/projekte' || slash(m.Source).endsWith('/Seite')));
    assert.deepEqual([d.HostConfig.ReadonlyRootfs, d.HostConfig.CapDrop, d.Config.User], [true, ['ALL'], '1000:1000']);
    assert.throws(() => docker('exec', NAME + '-einstellungen', 'touch', '/post/antwort/x'), 'die Antworten schreibt nur das Hilfsprogramm');
    docker('exec', NAME + '-einstellungen', 'sh', '-c', 'touch /home/node/daten/.p && rm /home/node/daten/.p');
  });

  await t.test('die Seite kennt den Ordner; ohne eigene Herkunft geht nichts', async () => {
    const s = await bis(async () => { const x = await lies(); return x?.helfer?.laeuft && x.ordner && x; }, 'Stand');
    assert.deepEqual([s.ort, s.ordner, s.unraid.stand, s.github.stand], ['pc', { pfad: o('pc'), da: true, projekte: 1 }, 'aus', 'vorbereiten']);
    assert.deepEqual(await namen(), ['Alt']);
    for (const mehr of [{ Origin: 'null' }, { Origin: 'http://boese.example' }, { 'X-Projektseite': '' }]) assert.equal((await sende('ordner/waehlen', {}, mehr)).status, 403);
    assert.equal((await lies()).auftrag, null);
  });

  await t.test('wechseln', async () => {
    const v = await waehle(neu);
    assert.deepEqual(v.vorschau, { pfad: neu, gleich: false, projekte: 1, namen: ['Neu'] });
    assert.deepEqual(await namen(), ['Alt'], 'eine Vorschau ändert nichts');
    const f = await uebernimm(v.id);
    assert.equal(f.stand, 'fertig', JSON.stringify(f));
    assert.deepEqual(await namen(), ['Neu']);
    assert.match(k.lies('.env'), /PROJEKTE_ORDNER='.*neu\\'s Übung'/);
    assert.ok(slash(docker('inspect', '-f', '{{range .Mounts}}{{.Source}};{{end}}', NAME + '-pruefer')).includes("neu's Übung"));
    await bis(async () => (await lies())?.ordner?.pfad === neu, 'neuer Ordner im Stand');
  });

  await t.test('Senden an Unraid beginnen und auf der Seite beenden', async () => {
    writeFileSync(join(k.seite, '.secrets', 'abgleich-schluessel'), 'ab'.repeat(32) + '\n');
    // as the service writes it once the PC is connected; nobody answers at this address
    k.lege({ fassung: 1, id: 'ab'.repeat(16), was: 'senden', zeit: Date.now(), adresse: 'http://192.0.2.10:8080' });
    await bis(async () => (await lies())?.unraid?.stand === 'an', 'Senden an', 90_000);
    assert.equal(docker('inspect', '-f', '{{.State.Status}}', NAME + '-abgleich').trim(), 'running');
    assert.match(k.lies('.env'), /ABGLEICH_ADRESSE='http:\/\/192\.0\.2\.10:8080'/);
    const s = (await lies()).unraid;
    assert.deepEqual([s.adresse, s.bekannt, s.gesendet], ['http://192.0.2.10:8080', true, null]);
    const f = await fertig((await sende('unraid/trennen')).json.id);
    assert.equal(f.stand, 'fertig', JSON.stringify(f));
    assert.throws(() => docker('inspect', '--type', 'container', NAME + '-abgleich'));
    assert.doesNotMatch(k.lies('.env'), /ABGLEICH_ADRESSE/);
    await bis(async () => (await lies()).unraid.stand === 'aus', 'Senden aus');
  });

  await t.test('startet der Webserver damit nicht, gilt der alte wieder', async () => {
    const seite = k.lies('server', 'nginx.conf');
    const v = await waehle(o('pc'));
    writeFileSync(join(k.seite, 'server/nginx.conf'), 'kaputt'); // the new container reads this
    // while the first try fails, the reason goes away again
    const a = await sende('ordner/uebernehmen', { id: v.id });
    await bis(() => /Restarting|Exited|Created/.test(docker('ps', '-a', '--filter', `name=^${NAME}-web$`, '--format', '{{.Status}}')), 'Webserver gescheitert', 60_000);
    await bis(() => /neu\\'s Übung/.test(k.lies('.env')), 'alter Ordner wieder in .env', 90_000);
    writeFileSync(join(k.seite, 'server/nginx.conf'), seite);
    const f = await fertig(a.json.id);
    assert.deepEqual([f.stand, f.fehler.fehler], ['fehler', 'start']);
    assert.match(f.fehler.text, /Der Webserver ist nicht gestartet[\s\S]*Der alte Ordner gilt wieder\.$/);
    assert.deepEqual(await namen(), ['Neu']);
  });

  await t.test('der Ordner ist weg: die Seite startet und bietet den Wechsel an, er kommt von selbst zurück', async () => {
    const stopp = await k.ps('stop');
    assert.equal(stopp.ende, 0, stopp.text);
    renameSync(neu, o('.') + '/verschoben');
    const s = await k.ps('start');
    assert.equal(s.ende, 0, s.text);
    assert.match(s.text, /WARNUNG: Den Projekte-Ordner gibt es nicht/);
    assert.equal((await frage('/einstellungen/')).status, 200);
    assert.deepEqual([(await frage('/_api/projekte')).status, (await frage('/_api/projekte')).json.fehler], [503, 'ordner_fehlt']);
    const st = await bis(async () => { const x = await lies(); return x?.helfer?.laeuft && x.ordner?.da === false && x; }, 'Stand');
    assert.deepEqual(st.ordner, { pfad: neu, da: false, projekte: 0 });
    renameSync(join(o('.'), 'verschoben'), neu);
    await bis(async () => (await namen())?.includes('Neu'), 'von selbst wieder eingebunden', 120_000);
  });

  await t.test('entfernen: beendet, aus dem Start von Windows weg, die Seite sagt es', async () => {
    const e = await k.ps('helfer-entfernen');
    assert.equal(e.ende, 0, e.text);
    assert.match((await powershell(`Test-Path -LiteralPath '${join(o('autostart'), 'Projektseite Helfer.lnk')}'`)).text, /False/);
    await bis(async () => (await lies())?.helfer?.laeuft === false, 'Hilfsprogramm aus', 60_000);
    assert.match((await k.ps('status')).text, /Hilfsprogramm läuft NICHT/);
    assert.equal((await frage('/')).status, 200);
  });
});
