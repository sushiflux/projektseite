// Who may do what inside the container, and that one dead part ends the whole container. One test brings a project in
// the real way: the sender of the PC (mounted into the container for this) sends it through the gate to the Zentrale.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import * as h from './hilfen.js';

const MARKE = 'pspt-' + randomBytes(18).toString('hex') + '.example.org'; // tells the environment of the Zentrale from the others
const ENV = { ADRESSEN: h.HOST + ',' + MARKE };
let c, daten, PC;

before(async () => {
  h.bauen();
  daten = h.datenordner('rechte');
  c = h.starte('rechte', daten, { env: ENV, mehr: ['-v', join(h.repo, 'abgleich', 'src') + ':/app/abgleich/src:ro'] });
  await h.bereit(c);
  // the PC, connected with the code from the log
  const code = await h.pcCode(c);
  h.exec(c, 'mkdir -m 700 /tmp/schluessel', { user: '1000:1000' });
  assert.match(verbinde(code), /Dieser PC ist jetzt verbunden/);
  PC = h.exec(c, 'cat /tmp/schluessel/abgleich-schluessel', { user: '1000:1000' }).trim();
  assert.match(PC, /^[0-9a-f]{64}$/);
}, { timeout: 25 * 60_000 });
const verbinde = (code, ordner = '/tmp/schluessel') => h.exec(c, `printf %s '${code}' | ABGLEICH_ADRESSE=http://127.0.0.1:8080 ABGLEICH_ORDNER=${ordner} node /app/abgleich/src/verbinden.mjs`, { user: '1000:1000' });
after(() => h.aufraeumen());

test('Drei Programme als drei Benutzer, ohne Rechte und ohne Weg zu neuen', () => {
  const alle = h.prozesse(c);
  for (const [was, uid] of [['zentrale', 99], ['pruefer', 10001], ['nginx', 101]]) {
    const p = h.teil(alle, was);
    assert.ok(p.length >= 1, was);
    for (const x of p) {
      assert.equal(x.Uid.split(/\s+/).join(), [uid, uid, uid, uid].join(), was);
      assert.equal(x.Gid.split(/\s+/)[1], '100', was);
      assert.ok(['', '100'].includes(x.Groups ?? ''), was + ' ' + x.Groups);
      for (const cap of ['CapEff', 'CapPrm', 'CapInh', 'CapAmb']) assert.match(x[cap], /^0+$/, was + ' ' + cap);
      assert.equal(x.NoNewPrivs, '1', was);
    }
  }
  const eins = alle.find((p) => p.pid === 1);
  assert.equal(eins.Uid.split(/\s+/)[1], '0');
  // exactly CHOWN (0), KILL (5), SETGID (6), SETUID (7)
  assert.equal(parseInt(eins.CapEff, 16), 1 + (1 << 5) + (1 << 6) + (1 << 7));
});

test('Ordner, Eigentümer und Rechte', () => {
  const soll = { '/daten': '99:100 755', '/daten/zentrale': '99:100 700', '/daten/projekte': '99:100 2750', '/daten/ergebnis': '10001:100 2750', '/daten/datenbank': '10001:10001 700' };
  for (const [pfad, wert] of Object.entries(soll)) assert.equal(h.exec(c, `stat -c '%u:%g %a' ${pfad}`).trim(), wert, pfad);
  assert.equal(h.exec(c, "stat -c '%u:%g %a' /daten/zentrale/einrichtungscode /daten/zentrale/pc-schluessel", { user: '99:100' }).trim(), '99:100 600\n99:100 600');
  assert.throws(() => h.exec(c, 'cat /daten/zentrale/pc-code', { user: '99:100' }), /No such file/);
  assert.equal(h.exec(c, "stat -c '%u:%g %a' /daten/ergebnis/schluessel", { user: '101:100' }).trim(), '10001:100 640');
});

test('Die Schlüssel und das Konto liest nur die Zentrale', () => {
  const alle = h.prozesse(c), pid = (was) => h.teil(alle, was)[0].pid, zentrale = pid('zentrale');
  // with a positive case first, so that a failing command cannot pass as "not readable"
  assert.ok(h.exec(c, `cat /proc/${zentrale}/environ`, { user: '99:100' }).includes(MARKE));
  for (const user of ['101:100', '10001:100']) {
    for (const befehl of [`cat /proc/${zentrale}/environ`, 'cat /proc/1/environ', 'ls /daten/zentrale', 'cat /daten/zentrale/einrichtungscode', 'cat /daten/zentrale/pc-schluessel', 'cat /daten/zentrale/github.json', `ls -l /proc/${zentrale}/fd/`, `cat /proc/${zentrale}/mem`]) {
      assert.throws(() => h.exec(c, befehl, { user }), /Permission denied|can't open/, user + ' ' + befehl);
    }
  }
  assert.throws(() => h.exec(c, 'ls /daten/datenbank', { user: '101:100' }), /Permission denied/);
  for (const was of ['pruefer', 'nginx']) {
    const p = h.teil(alle, was)[0], user = was === 'pruefer' ? '10001:100' : '101:100';
    // the worker processes of nginx overwrite their environment, the checker keeps what it was given
    const env = h.exec(c, `cat /proc/${p.pid}/environ 2>/dev/null | tr '\\0' '\\n'; true`, { user });
    assert.ok(!env.includes(MARKE) && !env.includes(PC) && !/SCHLUESSEL|ADRESSEN/.test(env), was + ': ' + env);
    if (was === 'pruefer') assert.match(env, /PRUEFER_PORT=8091/);
  }
  // root inside the container sees the same: nothing of it was handed to nginx
  assert.ok(!h.exec(c, "cat /proc/[0-9]*/cmdline | tr '\\0' ' '").includes(MARKE));
});

test('Der Prüfer hört nur auf 127.0.0.1, und kein Schlüssel steht im Log', async () => {
  const hoert = h.exec(c, 'netstat -ltn');
  assert.match(hoert, /127\.0\.0\.1:8091/);
  assert.match(hoert, /127\.0\.0\.1:8090/);
  assert.doesNotMatch(hoert, /(0\.0\.0\.0|:::)\S*:809\d/);
  assert.ok(!(await h.ausgabe(c)).includes(PC));
});

test('Den inneren Socket ohne Anmeldung erreicht nur nginx', () => {
  assert.equal(h.exec(c, 'stat -c "%u:%g %a" /tmp/innen', { user: '101:100' }).trim(), '101:100 700');

  const node = "require('net').connect('/tmp/innen/innen.sock').on('connect', () => { console.log('offen'); process.exit(0); }).on('error', (e) => { console.log(e.code); process.exit(0); });";
  const versuch = (user) => h.docker('exec', '-u', user, c, 'node', '-e', node).trim();
  // the positive case first: the path is right and something listens there
  assert.equal(versuch('101:100'), 'offen');
  for (const user of ['99:100', '10001:100', '1000:1000']) assert.equal(versuch(user), 'EACCES', user);
});

test('Ohne Gitleaks: keine Suche nach Schlüsseln, kein Fehler, nichts behauptet', () => {
  assert.throws(() => h.exec(c, 'command -v gitleaks'));
  const p = h.teil(h.prozesse(c), 'pruefer')[0];
  assert.match(h.exec(c, `tr '\\0' '\\n' < /proc/${p.pid}/environ`, { user: '10001:100' }), /^PRUEFER_GITLEAKS=$/m);
  // the code of the image with that setting: a project without package lists says nothing at all about keys
  const prog = `const { dienste } = await import('/app/pruefer/src/dienst.mjs'); const { einstellungen } = await import('/app/pruefer/src/einstellungen.mjs'); const { pruefeProjekt } = await import('/app/pruefer/src/projekt.mjs');
    const d = dienste(einstellungen({ PRUEFER_GITLEAKS: '', PRUEFER_DATENBANK: '/tmp/db' }), () => {});
    console.log(JSON.stringify(await pruefeProjekt({ ordner: 'Alpha', pruefbar: false, gescheitert: false, hinweise: [], luecken: [] }, d, null, { quelle: null, alt: null })));`;
  const r = JSON.parse(h.docker('exec', '-u', '10001:100', c, 'node', '--input-type=module', '-e', prog));
  assert.deepEqual([r.stand, r.fehler, r.geheimnisse, r.hinweise, r.luecken_im_blick], ['nichts', null, null, [], []]);
});

test('Verwaiste Prozesse werden eingesammelt', async () => {
  h.exec(c, '(sleep 0.3 &)');
  await h.warte(2500);
  assert.deepEqual(h.prozesse(c).filter((p) => p.State?.startsWith('Z')), []);
});

test('Durch das Tor: der verbundene PC braucht keinen Code mehr, ein fremder Schlüssel wird abgelehnt', () => {
  assert.match(verbinde(''), /Dieser PC ist schon verbunden, Schlüssel und Uhr passen\./);
  h.exec(c, `mkdir -m 700 /tmp/fremd && echo ${randomBytes(32).toString('hex')} > /tmp/fremd/abgleich-schluessel`, { user: '1000:1000' });
  assert.throws(() => verbinde('', '/tmp/fremd'), (f) => /schon mit einem anderen PC/.test(f.stdout));
});

test('Ein Projekt vom PC kommt an, der Webserver zeigt es und der Prüfer kann es lesen', async () => {
  const keks = await h.einrichten(c);
  h.exec(c, `mkdir -p /tmp/pc/Alpha/intern/mockups /tmp/pc/Alpha/branding /tmp/listen /tmp/zustand && printf '# Changelog\\n# Deutsch\\n## v1.0\\n- Eins\\n' > /tmp/pc/Alpha/CHANGELOG.md && echo '<title>Mockup Alpha</title>' > /tmp/pc/Alpha/intern/mockups/index.html && echo '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>' > /tmp/pc/Alpha/branding/logo.svg && printf '# Fahrplan\\n## Phase 1\\n- [x] 1.1 Anfang\\n- [~] 1.2 Mitte\\n- [ ] 1.3 Ende\\n' > /tmp/pc/Alpha/intern/ROADMAP.md && head -c 12000000 /dev/urandom > /tmp/pc/Alpha/intern/mockups/gross.png && echo '{"name":"a","lockfileVersion":3,"packages":{}}' > /tmp/pc/Alpha/package-lock.json`, { user: '1000:1000' });
  const senden = `const { abgleich } = await import('/app/abgleich/src/dienst.mjs');
    const s = abgleich({ wurzel: '/tmp/pc', offeneListen: '/tmp/listen', zustand: '/tmp/zustand', adresse: 'http://127.0.0.1:8080', schluessel: Buffer.from(process.argv[1], 'hex'), melde: (x) => console.log(x), zeiten: { takt: 200, mockups: 200, pakete: 200 }, last: 1, listenHost: '127.0.0.1' });
    s.laufe(); setTimeout(() => { s.ende(); process.exit(0); }, 12000);`;
  await h.dockerAsync('exec', '-u', '1000:1000', c, 'node', '--input-type=module', '-e', senden, PC);
  await h.bis(() => h.frage(c, '/_api/projekte', { headers: { Cookie: keks } }).text.includes('Alpha'), 20_000, 'Projekt sichtbar');
  const seite = h.frage(c, '/alpha/mockups/', { headers: { Cookie: keks } });
  assert.equal(seite.status, 200);
  assert.match(seite.text, /Mockup Alpha/);
  // the roadmap in the numbers and as a list, and a file larger than one message of the sender
  const projekt = () => JSON.parse(h.frage(c, '/_api/projekte', { headers: { Cookie: keks } }).text).projekte.find((p) => p.ordner === 'Alpha');
  await h.bis(() => projekt()?.roadmap?.zahlen && projekt().marke, 20_000, 'Roadmap und Logo');
  assert.match(h.frage(c, '/_api/roadmap/alpha', { headers: { Cookie: keks } }).text, /Mitte/);
  assert.equal(projekt().herkunft.quelle, 'pc');
  await h.bis(() => h.exec(c, 'stat -c %s /daten/projekte/Alpha/intern/mockups/gross.png 2>/dev/null; true', { user: '99:100' }).trim() === '12000000', 30_000, 'große Datei');
  assert.equal(h.exec(c, 'stat -c %a /daten/projekte/Alpha /daten/projekte/Alpha/intern/mockups/gross.png /daten/projekte/.eingang', { user: '99:100' }).trim(), '755\n644\n700');
  assert.equal(h.frage(c, '/alpha/mockups/', { headers: { Accept: 'text/html' } }).status, 302);
  assert.equal(h.frage(c, '/alpha/mockups/index.html').status, 401);
  // /projekte and /web are links in the image and nginx refuses links below them: files must still come through
  const mit = (weg) => h.frage(c, weg, { headers: { Cookie: keks } });
  assert.equal(mit('/alpha/mockups/index.html').status, 200);
  for (const marke of ['logo-hell', 'logo-dunkel']) assert.match(mit('/alpha/_marke/' + marke).text, /<svg/, marke);
  assert.equal(mit('/_seite/style.css').status, 200);
  const version = h.frage(c, '/anmelden/version.json');
  assert.equal(version.status, 200);
  assert.match(version.text, /"version"/);
  for (const weg of ['/anmelden/', '/anmelden/anmelden.js', '/anmelden/anmelden.css', '/anmelden/schrift.woff2', '/anmelden/zeichen.svg', '/anmelden/grundlage.css']) assert.equal(h.frage(c, weg).status, 200, weg);
  // the logo: what the sign-in page needs is open, what only the head and the tab of the pages need is not
  for (const [weg, offen] of [['/anmelden/wordmark-dark-bg.svg', true], ['/anmelden/zeichen.svg', true], ['/_seite/anmelden/wordmark-dark-bg.svg', false], ['/_seite/wordmark-light-bg.svg', false], ['/_seite/favicon.svg', false]]) {
    assert.equal(h.frage(c, weg).status, offen ? 200 : 401, weg);
    const bild = mit(weg);
    assert.deepEqual([bild.status, bild.headers['content-type']], [200, 'image/svg+xml; charset=utf-8'], weg);
    assert.match(bild.text, /aria-label="Projuvo"/, weg);
  }
  // a link inside a project stays refused
  h.exec(c, 'ln -s /daten/zentrale/konto.json /daten/projekte/Alpha/intern/mockups/verweis.txt', { user: '99:100' });
  assert.equal(mit('/alpha/mockups/verweis.txt').status, 404);
  h.exec(c, 'rm /daten/projekte/Alpha/intern/mockups/verweis.txt', { user: '99:100' });
  // the checker reads through the group, with its own checks against links
  const lesen = `const { ordnerQuelle } = await import('/app/pruefer/src/quelle/ordner.mjs');
    console.log((await ordnerQuelle('/daten/projekte').lesen('Alpha', 'package-lock.json', 1e6)).length);`;
  assert.ok(Number(h.docker('exec', '-u', '10001:100', c, 'node', '--input-type=module', '-e', lesen)) > 0);
  // and neither it nor the web server may change a project
  for (const user of ['101:100', '10001:100']) assert.throws(() => h.exec(c, 'touch /daten/projekte/Alpha/neu', { user }), /Permission denied/);
  // a check can be started from the page and writes its result where the web server reads it
  assert.equal(h.frage(c, '/_api/sicherheit/pruefen', { method: 'POST', headers: { Cookie: keks, Origin: 'http://' + h.HOST } }).status, 202);
  await h.bis(() => h.exec(c, 'cat /ergebnis/ergebnis.json', { user: '101:100' }).includes('"Alpha"'), 60_000, 'Ergebnis mit Alpha');
  const ergebnis = JSON.parse(h.exec(c, 'cat /ergebnis/ergebnis.json', { user: '101:100' })).projekte.Alpha;
  assert.ok(ergebnis.geheimnisse === undefined || ergebnis.geheimnisse === null);
  assert.doesNotMatch(JSON.stringify(ergebnis), /Schlüssel|Passw|Gitleaks/i);
  const gezeigt = JSON.parse(h.frage(c, '/_api/sicherheit', { headers: { Cookie: keks } }).text).projekte.Alpha;
  assert.equal(gezeigt.geheimnisse, null);
  // after a restart everything is still there, without the PC sending anything again
  h.docker('restart', c);
  await h.bereit(c);
  assert.ok(projekt()?.roadmap?.zahlen && projekt().marke);
  assert.match(mit('/alpha/mockups/index.html').text, /Mockup Alpha/);
  assert.match(mit('/alpha/_marke/logo-hell').text, /<svg/);
  assert.match(h.frage(c, '/_api/roadmap/alpha', { headers: { Cookie: keks } }).text, /Mitte/);
});

test('Stirbt ein Teil, endet der ganze Container mit Fehler', async (t) => {
  const v = h.datenordner('tot');
  for (const [was, satz] of [['zentrale', /Die Zentrale .* unerwartet beendet/], ['pruefer', /Der Prüfer hat sich unerwartet beendet/], ['nginx', /Der Webserver hat sich unerwartet beendet/]]) {
    await t.test(was, async () => {
      const k = h.starte('tot', v);
      await h.bereit(k);
      const opfer = h.teil(h.prozesse(k), was).sort((a, b) => a.pid - b.pid)[0];
      h.exec(k, `kill -9 ${opfer.pid}; true`);
      await h.bis(() => !h.zustand(k).Running, 20_000, 'Container beendet');
      assert.equal(h.zustand(k).ExitCode, 1);
      assert.match(await h.ausgabe(k), satz);
    });
  }
});
