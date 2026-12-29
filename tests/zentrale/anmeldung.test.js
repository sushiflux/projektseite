// The sign-in through its addresses, with everything but nginx.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { code as totpCode, schrittVon } from '../../zentrale/src/anmeldung/totp.mjs';
import { HOST, kopfAus, PASSWORT, zentrale } from './hilfen.js';

const NEU = 'ein ganz anderes Passwort', TAG = 24 * 3600_000;
const nebeneinander = { concurrency: 6 };
/** Turns the second factor on and gives back what the app and the user then hold. */
async function mitZweitem(z, keks) {
  const b = await z.sende('zweiter/beginnen', { passwort: PASSWORT }, { keks });
  assert.equal(b.status, 200, b.text);
  const geheimnis = ausBase32(b.json.geheimnis), jetzt = (d = 0) => totpCode(geheimnis, schrittVon(Date.now() + z.uhr.vor) + d);
  const a = await z.sende('zweiter/bestaetigen', { passwort: PASSWORT, zweiter: jetzt() }, { keks });
  assert.equal(a.status, 200, a.text);
  z.uhr.vor += 60_000; // past the step just used
  return { jetzt, ersatz: a.json.ersatz, keks: kopfAus(a) };
}
function ausBase32(s) {
  let bits = '';
  for (const c of s) bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
}

test('Anmeldung', nebeneinander, async (t) => {
  await Promise.all([
    t.test('Codes im Log: zusammen, jeder mit Zweck und Befehl, und nur solange er gebraucht wird', async (t) => {
      const z = await zentrale(t), text = z.log.find((s) => s.includes('Einrichtungscode'));
      const pc = readFileSync(join(z.ordner, 'pc-code'), 'utf8').trim();
      assert.match(pc, /^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/);
      assert.notEqual(pc, z.code());
      assert.ok(text.includes('Einrichtungscode: ' + z.code() + '\n  Damit legst du im Browser dein Passwort fest') && text.includes('PC-Code: ' + pc + '\n  Damit verbindest du deinen PC'), text);
      assert.ok(text.includes('.\\projektseite.ps1 verbinden http://ADRESSE:8080 ' + pc + '\n'));
      await z.einrichten();
      z.log.length = 0;
      await z.neustart();
      const danach = z.log.join('\n');
      assert.ok(!danach.includes('Einrichtungscode') && danach.includes('PC-Code: ' + pc), 'der PC-Code bleibt, der andere ist weg');
      const { rmSync } = await import('node:fs');
      rmSync(join(z.ordner, 'pc-code')); writeFileSync(join(z.ordner, 'pc-schluessel'), '1'.repeat(64) + '\n');
      z.log.length = 0;
      await z.neustart();
      assert.ok(!/-Code|code/i.test(z.log.join('\n')), z.log.join('\n'));
    }),
    t.test('Einrichten: nur mit Code, danach ist er weg und wertlos', async (t) => {
      const z = await zentrale(t), code = z.code();
      assert.match(readFileSync(join(z.ordner, 'einrichtungscode'), 'utf8'), new RegExp('^' + code + '\n$'));
      assert.deepEqual((await z.hole('/_api/konto/stand')).json, { eingerichtet: false, angemeldet: false, zweiter: false, regeln: { laenge: 12 } });
      const falsch = await z.sende('einrichten', { code: 'AAAA-AAAA-AAAA-AAAA', passwort: PASSWORT });
      assert.deepEqual([falsch.status, falsch.json.fehler], [400, 'code']);
      const kurz = await z.sende('einrichten', { code, passwort: 'elf Zeichen' });
      assert.deepEqual([kurz.status, kurz.json.fehler, Object.keys(kurz.json).join()], [400, 'passwort_kurz', 'fehler,text']);
      const gut = await z.sende('einrichten', { code: ' ' + code.toLowerCase().replaceAll('-', ' '), passwort: PASSWORT });
      assert.equal(gut.status, 204);
      assert.ok(!existsSync(join(z.ordner, 'einrichtungscode')));
      assert.equal((await z.darf(kopfAus(gut))).status, 204);
      assert.equal((await z.sende('einrichten', { code, passwort: NEU })).status, 409);
      z.log.length = 0;
      await z.neustart();
      assert.equal(z.code(), undefined, 'nach dem Einrichten kein Code mehr im Log');
      assert.equal((await z.darf(kopfAus(gut))).status, 204, 'die Sitzung übersteht den Neustart');
    }),
    t.test('Einrichten: Raten wird gebremst, der richtige Code gilt trotzdem', async (t) => {
      const z = await zentrale(t), falsch = [];
      for (let i = 0; i < 7; i++) falsch.push((await z.sende('einrichten', { code: 'AAAA-AAAA-AAAA-AAAA', passwort: PASSWORT })).status);
      assert.deepEqual(falsch, [400, 400, 400, 400, 400, 429, 429]);
      // the stranger may sit behind the same reverse proxy, and then he shares the address of the owner
      assert.equal((await z.sende('einrichten', { code: z.code(), passwort: PASSWORT })).status, 204);
    }),
    t.test('Einrichten: zwei gleichzeitig, nur eines gelingt', async (t) => {
      const z = await zentrale(t), code = z.code();
      const a = await Promise.all([PASSWORT, NEU].map((passwort) => z.sende('einrichten', { code, passwort })));
      assert.deepEqual(a.map((x) => x.status).sort(), [204, 409]);
    }),
    t.test('Code: derselbe beim Neustart, ein neuer, wenn die Datei fehlt; geprüft wird nur gegen die Datei', async (t) => {
      const z = await zentrale(t), code = z.code();
      await z.neustart();
      assert.equal(z.code(), code);
      const { rmSync } = await import('node:fs');
      rmSync(join(z.ordner, 'einrichtungscode'));
      assert.equal((await z.sende('einrichten', { code, passwort: PASSWORT })).status, 400);
      z.log.length = 0;
      await z.neustart();
      assert.notEqual(z.code(), code);
    }),
    t.test('Beschädigtes Konto hält den Start an, statt neu einrichten zu lassen', async (t) => {
      const z = await zentrale(t);
      await z.einrichten();
      const datei = join(z.ordner, 'konto.json'), gut = readFileSync(datei, 'utf8');
      for (const kaputt of ['', '{}', gut.slice(0, 50), JSON.stringify({ ...JSON.parse(gut), kennwort: null })]) { writeFileSync(datei, kaputt); await assert.rejects(z.neustart(), /beschädigt/); }
      writeFileSync(datei, gut);
      await z.neustart();
    }),
    t.test('Anmelden: Keks nach HTTP und HTTPS, gespeichert ist nur der Hash', async (t) => {
      const z = await zentrale(t);
      await z.einrichten();
      const http = await z.sende('anmelden', { passwort: PASSWORT });
      assert.equal(http.status, 204);
      assert.match(http.kekse[0], /^sitzung=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=7776000$/);
      const https = await z.sende('anmelden', { passwort: PASSWORT }, { headers: { Origin: 'https://' + HOST, 'X-Forwarded-Proto': 'https' } });
      assert.match(https.kekse[0], /^__Host-sitzung=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=7776000; Secure$/);
      assert.equal((await z.darf(kopfAus(https))).status, 204);
      const wert = kopfAus(https).split(';')[0].split('=')[1];
      assert.equal((await z.darf('sitzung=' + wert)).status, 401, 'eine HTTPS-Sitzung gilt nur im Keks, den nur HTTPS setzen kann');
      const datei = readFileSync(join(z.ordner, 'sitzungen.json'), 'utf8') + readFileSync(join(z.ordner, 'konto.json'), 'utf8');
      assert.ok(!datei.includes(wert) && !datei.includes(PASSWORT));
      assert.ok(!z.log.join().includes(PASSWORT) && !z.log.join().includes(wert));
      if (process.platform !== 'win32') for (const f of ['sitzungen.json', 'konto.json']) assert.equal(statSync(join(z.ordner, f)).mode & 0o777, 0o600);
    }),
    t.test('Falsches Passwort und Form der Anfrage', async (t) => {
      const z = await zentrale(t);
      await z.einrichten();
      const f = await z.sende('anmelden', { passwort: 'falsch falsch falsch' });
      assert.deepEqual([f.status, f.json.fehler, f.kekse.length], [401, 'anmeldung', 0]);
      for (const [inhalt, headers, soll] of [
        [{ passwort: PASSWORT }, { Origin: 'http://boese.example' }, 403], [{ passwort: PASSWORT }, { Origin: 'null' }, 403], [{ passwort: PASSWORT }, { Origin: '' }, 403],
        [{ passwort: PASSWORT }, { Origin: 'http://' + HOST + ':81' }, 403], [{ passwort: PASSWORT }, { 'Sec-Fetch-Site': 'same-site' }, 403], [{ passwort: PASSWORT }, { 'X-Forwarded-Proto': 'https' }, 403],
        [{ passwort: PASSWORT }, { 'Content-Type': 'text/plain' }, 415], ['passwort=x', { 'Content-Type': 'application/x-www-form-urlencoded' }, 415],
        ['kein json', {}, 400], ['[]', {}, 400], ['null', {}, 400], ['{}', {}, 400], [{ passwort: 1 }, {}, 400], [{ passwort: ['x'] }, {}, 400], [{ passwort: 'x'.repeat(2000) }, {}, 400], ['{"__proto__":{"passwort":"x"}}', {}, 400], [{ passwort: 'x'.repeat(9000) }, {}, 413],
      ]) { const a = await z.sende('anmelden', inhalt, { headers }); assert.equal(a.status, soll, JSON.stringify([headers, String(inhalt).slice(0, 40)])); assert.equal(a.kekse.length, 0); }
      for (const n of ['anmelden', 'passwort', 'abmelden']) assert.equal((await z.hole('/_api/konto/' + n)).status, 405);
      for (const n of ['', 'x', 'constructor', '__proto__', 'zweiter']) assert.equal((await z.sende(n, {})).status, 404, n);
    }),
    t.test('Bremse je Adresse; ein bekannter Browser wird von fremden Versuchen nicht ausgesperrt', async (t) => {
      const z = await zentrale(t);
      const keks = await z.einrichten(), geraet = keks.split('; ').find((k) => k.startsWith('geraet='));
      const falsch = (ip, mehr) => z.sende('anmelden', { passwort: 'falsch falsch falsch' }, { ip, ...mehr });
      const erste = [];
      for (let i = 0; i < 7; i++) erste.push((await falsch('198.51.100.1')).status);
      assert.deepEqual(erste, [401, 401, 401, 401, 401, 429, 429]);
      const zu = await z.sende('anmelden', { passwort: PASSWORT }, { ip: '198.51.100.1' });
      assert.equal(zu.status, 429, 'auch das richtige Passwort wartet, sonst wäre die Bremse keine');
      assert.ok(zu.json.warten > 0 && zu.json.warten <= 60 && zu.headers['retry-after'] === String(zu.json.warten));
      for (let i = 0; i < 40; i++) await falsch('203.0.113.' + i); // uses up what all unknown browsers share
      assert.equal((await z.sende('anmelden', { passwort: PASSWORT }, { ip: '192.0.2.99' })).status, 429);
      assert.equal((await z.sende('anmelden', { passwort: PASSWORT }, { ip: '198.51.100.1', keks: geraet })).status, 204, 'bekannter Browser');
      assert.equal((await z.sende('anmelden', { passwort: PASSWORT }, { ip: '192.0.2.99', keks: 'geraet=' + 'A'.repeat(43) })).status, 429, 'erfundenes Gerät hilft nicht');
      z.uhr.vor += 60_000;
      assert.equal((await z.sende('anmelden', { passwort: PASSWORT }, { ip: '198.51.100.1' })).status, 204, 'nach einer Minute geht es wieder');
      assert.ok(z.log.filter((s) => s.includes('gebremst')).length <= 2);
    }),
    t.test('Gleichzeitige falsche Versuche umgehen die Bremse nicht', async (t) => {
      const z = await zentrale(t);
      await z.einrichten();
      const a = await Promise.all(Array.from({ length: 20 }, () => z.sende('anmelden', { passwort: 'falsch falsch falsch' }, { ip: '198.51.100.2' })));
      assert.equal(a.filter((x) => x.status === 401).length, 5);
      assert.equal(a.filter((x) => x.status === 429).length, 15);
    }),
    t.test('Sitzung: 30 Tage gleitend, höchstens 90', async (t) => {
      const z = await zentrale(t), keks = await z.einrichten();
      for (let i = 0; i < 3; i++) { z.uhr.vor += 29 * TAG; assert.equal((await z.darf(keks)).status, 204, 'Tag ' + 29 * (i + 1)); }
      z.uhr.vor += 4 * TAG;
      assert.equal((await z.darf(keks)).status, 401, 'nach 91 Tagen');
      const neu = kopfAus(await z.sende('anmelden', { passwort: PASSWORT }));
      z.uhr.vor += 31 * TAG;
      assert.equal((await z.darf(neu)).status, 401, '31 Tage unbenutzt');
    }),
    t.test('Abmelden: hier und überall', async (t) => {
      const z = await zentrale(t), a = await z.einrichten();
      const b = kopfAus(await z.sende('anmelden', { passwort: PASSWORT })), c = kopfAus(await z.sende('anmelden', { passwort: PASSWORT }));
      const weg = await z.sende('abmelden', { ueberall: false }, { keks: a });
      assert.equal(weg.status, 204);
      assert.ok(weg.kekse.every((k) => k.includes('Max-Age=0')));
      assert.deepEqual([(await z.darf(a)).status, (await z.darf(b)).status], [401, 204]);
      assert.equal((await z.sende('abmelden', { ueberall: true })).status, 204);
      assert.equal((await z.darf(b)).status, 204, 'ohne Sitzung meldet niemand andere ab');
      await z.sende('abmelden', { ueberall: true }, { keks: b });
      assert.deepEqual([(await z.darf(b)).status, (await z.darf(c)).status], [401, 401]);
      await z.neustart();
      assert.equal((await z.darf(c)).status, 401);
    }),
    t.test('Passwort ändern: mit altem Passwort, andere Sitzungen enden', async (t) => {
      const z = await zentrale(t), a = await z.einrichten(), b = kopfAus(await z.sende('anmelden', { passwort: PASSWORT }));
      assert.deepEqual([(await z.sende('passwort', { alt: PASSWORT, neu: NEU })).status, (await z.sende('passwort', { alt: 'falsch falsch', neu: NEU }, { keks: a })).status, (await z.sende('passwort', { alt: PASSWORT, neu: 'kurz' }, { keks: a })).json.fehler], [401, 401, 'passwort_kurz']);
      const r = await z.sende('passwort', { alt: PASSWORT, neu: NEU }, { keks: a });
      assert.equal(r.status, 204);
      assert.deepEqual([(await z.darf(kopfAus(r))).status, (await z.darf(a)).status, (await z.darf(b)).status], [204, 401, 401]);
      assert.deepEqual([(await z.sende('anmelden', { passwort: PASSWORT })).status, (await z.sende('anmelden', { passwort: NEU })).status], [401, 204]);
    }),
    t.test('Passwort ändern und Anmelden mit dem alten zugleich: es bleibt keine Sitzung vom alten', async (t) => {
      const z = await zentrale(t), a = await z.einrichten();
      const [alt, neu] = await Promise.all([z.sende('anmelden', { passwort: PASSWORT }), z.sende('passwort', { alt: PASSWORT, neu: NEU }, { keks: a })]);
      assert.equal(neu.status, 204);
      if (alt.status === 204) assert.equal((await z.darf(kopfAus(alt))).status, 401);
    }),
    t.test('Zweiter Faktor: einschalten, Anmelden, Wiederholung, Ersatzcodes, Passwortwechsel, ausschalten', async (t) => {
      const z = await zentrale(t), erste = await z.einrichten();
      assert.equal((await z.sende('zweiter/beginnen', { passwort: PASSWORT })).status, 401);
      assert.equal((await z.sende('zweiter/beginnen', { passwort: 'falsch falsch' }, { keks: erste })).status, 401);
      assert.deepEqual((await z.sende('zweiter/bestaetigen', { passwort: PASSWORT, zweiter: '123456' }, { keks: erste })).json.fehler, 'abgelaufen');
      const f = await mitZweitem(z, erste);
      assert.equal((await z.darf(erste)).status, 401, 'andere Sitzungen enden');
      assert.equal(new Set(f.ersatz).size, 10);
      const konto = readFileSync(join(z.ordner, 'konto.json'), 'utf8');
      assert.deepEqual(Object.keys(JSON.parse(konto).zweiter).sort(), ['daten', 'iv', 'marke'], 'liegt nur verschlossen da');

      const an = (zweiter, passwort = PASSWORT) => z.sende('anmelden', { passwort, zweiter }, { keks: f.keks.replace(/^sitzung=[^;]+; /, '') });
      const ohne = await an(undefined);
      assert.deepEqual([ohne.status, ohne.json.fehler, ohne.kekse.length], [401, 'zweiter', 0]);
      assert.equal((await an(f.jetzt(), 'falsch falsch')).json.fehler, 'anmeldung', 'mit falschem Passwort sagt der Code nichts');
      const c = f.jetzt(), zwei = await Promise.all([an(c), an(c)]);
      assert.deepEqual(zwei.map((x) => x.status).sort(), [204, 401], 'derselbe Code geht nur einmal, auch gleichzeitig');
      await z.neustart();
      assert.equal((await an(c)).status, 401, 'auch nach einem Neustart nicht');
      assert.equal((await an(f.ersatz[0].toLowerCase())).status, 204);
      assert.equal((await an(f.ersatz[0])).status, 401, 'Ersatzcode nur einmal');

      z.uhr.vor += 60_000;
      const keks = kopfAus(await an(f.jetzt()));
      assert.equal((await z.sende('passwort', { alt: PASSWORT, neu: NEU }, { keks: keks + '; ' + f.keks })).json.fehler, 'zweiter');
      const p = await z.sende('passwort', { alt: PASSWORT, neu: NEU, zweiter: f.ersatz[1] }, { keks });
      assert.equal(p.status, 204, p.text);
      z.uhr.vor += 60_000;
      assert.equal((await an(f.jetzt(), NEU)).status, 204, 'der zweite Faktor überlebt den Passwortwechsel');
      assert.equal((await an(f.ersatz[1], NEU)).status, 401);
      assert.equal((await z.sende('zweiter/beginnen', { passwort: NEU }, { keks: kopfAus(p) })).status, 409);
      assert.equal((await z.sende('zweiter/aus', { passwort: NEU }, { keks: kopfAus(p) })).json.fehler, 'zweiter');
      assert.equal((await z.sende('zweiter/aus', { passwort: NEU, zweiter: f.ersatz[2] }, { keks: kopfAus(p) })).status, 204);
      assert.equal((await z.sende('anmelden', { passwort: NEU })).status, 204);
      const alles = z.log.join('\n');
      for (const geheim of [PASSWORT, NEU, ...f.ersatz]) assert.ok(!alles.includes(geheim));
    }),
    t.test('Zweiter Faktor: Raten wird für alle fremden Browser zusammen gebremst', async (t) => {
      const z = await zentrale(t);
      await mitZweitem(z, await z.einrichten());
      const s = [];
      for (let i = 0; i < 12; i++) s.push((await z.sende('anmelden', { passwort: PASSWORT, zweiter: '000000' }, { ip: '203.0.113.' + i })).status);
      assert.deepEqual(s, [...Array(10).fill(401), 429, 429]);
    }),
    t.test('Frage von nginx: Seiten bekommen den Weg zur Anmeldung, nur mit eigenem Pfad', async (t) => {
      const z = await zentrale(t), keks = await z.einrichten(), html = { Accept: 'text/html,*/*' };
      const ziel = async (weg, mehr = {}) => { const a = await z.darf(null, { weg, headers: html, ...mehr }); assert.equal(a.status, 401); return a.headers['x-anmelden']; };
      assert.equal(await ziel('/'), '/anmelden/');
      assert.equal(await ziel('/alpha/?a=1&b=2'), '/anmelden/?zurueck=%2Falpha%2F%3Fa%3D1%26b%3D2');
      assert.equal(await ziel('/anmelden/mockups/'), '/anmelden/?zurueck=%2Fanmelden%2Fmockups%2F', 'ein Projekt dieses Namens');
      for (const s of ['konto', 'ueber']) assert.equal(await ziel(`/_seite/${s}.html?a=1`), `/anmelden/?zurueck=%2F_seite%2F${s}.html%3Fa%3D1`);
      for (const weg of ['//_seite/konto.html', '/_seite/konto.htmlx', '/_seite/konto.html/x', '/_seite/x/konto.html', '/_seite/konto.js', '/_api/konto.html']) assert.equal(await ziel(weg), undefined, weg);
      for (const fremd of ['//boese.example', '/\\boese.example', '/a\\b', 'http://boese.example/', '/anmelden/?zurueck=/x', '/' + 'a'.repeat(3000), '']) assert.equal(await ziel(fremd), '/anmelden/', fremd);
      for (const [weg, mehr] of [['/_api/projekte', {}], ['/_seite/app.js', {}], ['/', { methode: 'POST' }], ['/', { headers: { Accept: '*/*' } }]]) assert.equal(await ziel(weg, mehr), undefined);
      assert.equal((await z.darf(keks, { methode: 'POST' })).status, 403);
      assert.equal((await z.darf(keks, { methode: 'DELETE', headers: { Origin: 'http://boese.example' } })).status, 403);
      assert.equal((await z.darf(keks, { methode: 'POST', headers: { Origin: 'http://' + HOST } })).status, 204);
      for (const k of ['sitzung=', 'sitzung=x', 'sitzung=' + 'A'.repeat(43), '__Host-' + keks.split(';')[0], 'xsitzung=' + keks.split('; ')[0].slice(8)]) assert.equal((await z.darf(k)).status, 401, k);
      assert.equal((await z.darf('sitzung=alt; ' + keks)).status, 204, 'ein zweiter gleichnamiger Keks stört nicht');
    }),
    t.test('Empfang: nur unter seiner Adresse, nie über Umwege', async (t) => {
      const an = await zentrale(t);
      assert.equal((await an.hole('/_api/empfang/x?y=1')).text, 'angenommen');
      for (const p of ['/_api/empfang/../konto/stand', '/_api/empfang/%2e%2e/x', '/_api/empfang/a%2F..%2Fx', '/_api/empfang/..', '/innen/frage/../x']) assert.equal((await an.hole(p)).status, 404, p);
      assert.deepEqual(an.empfangen, ['/_api/empfang/x?y=1']);
      assert.equal((await an.hole('/_api/lebt')).text, 'ok\n');
    }),
  ]);
});
