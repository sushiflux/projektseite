// The allow-list: what may travel, and that every trick with a name ends at "no".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as x from '../../zentrale/src/quellen/erlaubt.mjs';
import * as n from '../../zentrale/src/quellen/nachricht.mjs';
import { PROBE, VERBOTEN } from './hilfen.js';

test('Erlaubt: genau die Dateien, die Seite und Prüfer brauchen', () => {
  for (const p of Object.keys(PROBE)) assert.ok(x.art(p), p);
  for (const p of Object.keys(VERBOTEN)) assert.equal(x.art(p), null, p);
  assert.deepEqual(['CHANGELOG.beta.md', 'intern/ROADMAP.md', 'intern/mockups/a/b.webp', 'branding/icons/icon-128.png', 'x/go.mod', 'intern/mockups/passwort-dialog.png', 'intern/mockups/OFL.txt', 'intern/CHANGELOG.kurz.md'].map(x.art), ['changelog', 'roadmap', 'mockup', 'marke', 'paket', 'mockup', 'mockup', 'kurz']);
  // the short summaries are small and arrive with the other small files; no neighbour of them travels
  assert.deepEqual([x.teilVon('kurz'), x.passt('kurz', 1024 * 1024), x.passt('kurz', 1024 * 1024 + 1)], ['klein', true, false]);
  for (const p of ['intern/changelog.kurz.md', 'Intern/CHANGELOG.kurz.md', 'intern/CHANGELOG.md', 'intern/CHANGELOG.dev.md', 'intern/CHANGELOG.kurz.md.bak', 'intern/CHANGELOG.kurz.md/x', 'intern/x/CHANGELOG.kurz.md', 'intern/CHANGELOG.kurz', 'x/intern/CHANGELOG.kurz.md']) assert.equal(x.art(p), null, p);
});

test('Erlaubt: keine Tricks mit Namen', () => {
  const nein = ['', '/', '/CHANGELOG.md', 'intern/mockups', 'intern/mockups/', 'intern//ROADMAP.md', '../CHANGELOG.md', 'intern/mockups/../../../x.png', 'intern/mockups/./a.png', 'intern\\mockups\\a.png', 'intern/mockups/a\\..\\b.png', 'C:/x/package.json', 'intern/mockups/a.png:strom', 'intern/mockups/a.png.', 'intern/mockups/a.png ',
    'intern/mockups/con.png', 'intern/mockups/AUX/a.png', 'intern/mockups/com1.html', 'intern/mockups/LPT\u00b9.css', 'intern/mockups/GIT~1/a.js', 'intern/mockups/a\0.png', 'intern/mockups/a\n.png', 'intern/mockups/\ud800.png', 'intern/mockups/\uf03a.png', 'intern/mockups/.git/config.txt', 'intern/mockups/a/.x/b.png', '.git/config', '.git/logs/HEAD', '.github/package.json', '.herkunft.json',
    'intern/mockups/' + 'a/'.repeat(12) + 'b.png', 'intern/mockups/' + 'ü'.repeat(200) + '.png', 'intern/mockups/' + 'a/' + 'b'.repeat(400) + '.png', 'Intern/ROADMAP.md', 'INTERN/package.json', 'intern/package.json', 'intern/roadmap.md', 'unter/CHANGELOG.md', 'intern/mockups/x.pem', 'intern/mockups/id_rsa', 'intern/mockups/x.exe', 'branding/a/b/c/logo.svg', 'branding/third-party/logo.svg', 'bin/package.json', '.dockerfile', null, 7, {}];
  for (const p of nein) assert.equal(x.art(p), null, JSON.stringify(p));
  assert.deepEqual(['a', 'Mit Leer;100%', 'Übung'].map(x.ordnerErlaubt), [true, true, true]);
  for (const o of ['', '.', '..', '.git', '_x', 'a/b', 'a\\b', 'CON', 'nul.txt', 'a ', 'a.', 'a\0', 'x'.repeat(101), '\ud800', null, 5]) assert.equal(x.ordnerErlaubt(o), false, String(o));
});

test('Listen: jede Abweichung wird abgewiesen, Zusammenstöße und Mengen auch', () => {
  const sha = 'a'.repeat(64), jetzt = Date.now(), gut = ['intern/mockups/a.png', 5, 1000, sha], wirft = (l, teil = 'mockups') => assert.throws(() => x.pruefeListe(teil, l, jetzt), /liste/);
  assert.equal(x.pruefeListe('mockups', [gut], jetzt).length, 1);
  for (const f of [[0, 'intern/ROADMAP.md'], [0, '../a.png'], [1, -1], [1, 1.5], [1, 51 * 1024 * 1024], [1, '5'], [2, -1], [2, 1e16], [3, 'A'.repeat(64)], [3, null]]) { const l = [...gut]; l[f[0]] = f[1]; wirft([l]); }
  wirft([gut, gut]); wirft([gut, ['intern/mockups/A.png', 5, 1, sha]]); wirft([['intern/mockups/a.js', 1, 1, sha], ['intern/mockups/A.js/b.js', 1, 1, sha]]); wirft([[...gut, 1]]); wirft('x'); wirft([gut], 'alles'); wirft([gut], '__proto__');
  wirft(Array.from({ length: 200 }, (_, i) => [`intern/mockups/${i}.png`, 49 * 1024 * 1024, 1, sha]));
  assert.deepEqual(x.ohneZusammenstoss([['b/ä.js'], ['b/a\u0308.js'], ['B/c.js'], ['b'], ['x']]).map((y) => y[0]).length, 3);
});

test('Logo: dieselben Namen wie beim Webserver', () => {
  const t = readFileSync(new URL('../../server/njs/marke.js', import.meta.url), 'utf8');
  for (const [name, wert] of [['NIE', x.MARKE_NIE], ['WORTMARKE', x.MARKE_WORT]]) assert.ok(t.includes(`const ${name} = ${wert};`), name);
  assert.ok(t.includes(`const LOGO = [${x.MARKE_LOGO.join(', ')}];`) && t.includes(`EBENEN = ${x.MARKE_EBENEN},`));
});

test('nuget.config: Quellen bleiben, Zugangsdaten nicht', () => {
  for (const s of ['<packageSourceCredentials><a><add key="p" value="GEHEIM"/></a></packageSourceCredentials>', '<PACKAGESOURCECREDENTIALS>GEHEIM</PACKAGESOURCECREDENTIALS >', '<apikeys><add value="GEHEIM"/></apikeys>', '<packageSourceCredentials>GEHEIM ohne Ende']) assert.equal(x.bereinigt(Buffer.from('<c><packageSources/>' + s)).toString(), '<c><packageSources/>');
});

test('Nachrichten: jede Änderung fällt auf, der Schlüssel wird streng gelesen', () => {
  const roh = Buffer.alloc(32, 7), p = n.schluesselpaar(roh), z = n.zusatz('hin', '/_api/empfang/stand', 5, 6), zu = n.verschliessen(p.hin, n.packen({ a: 1 }, [Buffer.from('xyz')]), z);
  const { kopf, rest } = n.auspacken(n.oeffnen(p.hin, zu, z));
  assert.deepEqual([kopf, rest.toString()], [{ a: 1 }, 'xyz']);
  assert.ok(!zu.includes('xyz') && !zu.includes(roh));
  for (const [k, b, d] of [[p.zurueck, zu, z], [p.hin, zu, n.zusatz('hin', '/_api/empfang/teile', 5, 6)], [p.hin, zu, n.zusatz('hin', '/_api/empfang/stand', 6, 6)], [p.hin, zu, n.zusatz('hin', '/_api/empfang/stand', 5, 7)], [p.hin, zu.subarray(1), z], [p.hin, zu.subarray(0, -1), z], [p.hin, Buffer.alloc(3), z]]) assert.equal(n.oeffnen(k, b, d), null);
  for (let i = 0; i < zu.length; i++) { const b = Buffer.from(zu); b[i] ^= 1; assert.equal(n.oeffnen(p.hin, b, z), null); }
  for (const s of [roh.toString('hex'), ' ' + roh.toString('hex').toUpperCase() + '\r\n']) assert.deepEqual(n.schluesselLesen(s), roh);
  for (const s of ['', null, 'x', 'a'.repeat(63), 'a'.repeat(65), 'g'.repeat(64), roh.toString('base64')]) assert.throws(() => n.schluesselLesen(s), /32 Byte/);
  for (const b of [Buffer.alloc(0), Buffer.from([0, 0, 0, 9]), Buffer.from([0, 0, 0, 2, 1, 2])]) assert.throws(() => n.auspacken(b));
  const bombe = n.packen({ a: 'x'.repeat(40 * 1024 * 1024) });
  assert.ok(bombe.length < 1e6); assert.throws(() => n.auspacken(bombe));
});
