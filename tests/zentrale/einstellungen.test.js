import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspect } from 'node:util';
import { adresse, einstellungen, Startfehler } from '../../zentrale/src/einstellungen.mjs';
import { zeilen } from '../../zentrale/src/nginx-namen.mjs';

const GEHEIM = 'ghp_ERFUNDEN' + 'x'.repeat(28);
const fehler = (env) => { try { einstellungen(env); } catch (f) { assert.ok(f instanceof Startfehler, f.stack); return f.saetze; } return []; };

test('Nur ADRESSEN: Vorgaben, beide Quellen aus', () => {
  const e = einstellungen({ ADRESSEN: '192.0.2.10, Projekte.Example.org' });
  assert.deepEqual(e.adressen, [{ name: '192.0.2.10', port: null }, { name: 'projekte.example.org', port: null }]);
  assert.deepEqual([e.github, e.pc, e.puid, e.pgid, e.port], [null, null, 99, 100, 8090]);
});
test('Ohne ADRESSEN gibt es genau einen klaren Satz', () => {
  for (const env of [{}, { ADRESSEN: ' , ' }]) { const f = fehler(env); assert.equal(f.length, 1); assert.match(f[0], /^ADRESSEN fehlt/); }
});
test('Adressen: erlaubte und falsche Formen', () => {
  for (const [s, name, port] of [['nas', 'nas', null], ['nas.local:8080', 'nas.local', 8080], ['192.0.2.1:80', '192.0.2.1', 80], ['2001:db8::1', '[2001:db8::1]', null], ['[2001:db8::1]:8080', '[2001:db8::1]', 8080]]) assert.deepEqual(adresse(s), { name, port }, s);
  for (const s of ['http://nas', 'nas/', '*', '*.example.org', 'a b', 'nas:0', 'nas:70000', 'nas:', '999.1.1.1', '1.2.3', '-nas', 'nas.', 'nas"; return 200', 'a\nb', '[nas]', 'ü']) assert.equal(adresse(s), null, s);
});
test('GitHub: Schlüssel verlangt Konto und Projekte, Repo=Ordner wird gelesen', () => {
  const e = einstellungen({ ADRESSEN: 'nas', GITHUB_SCHLUESSEL: GEHEIM, GITHUB_KONTO: 'beispiel', GITHUB_PROJEKTE: 'eins, zwei=Zweites Projekt' });
  assert.deepEqual(e.github.projekte, [{ repo: 'eins', ordner: 'eins' }, { repo: 'zwei', ordner: 'Zweites Projekt' }]);
  assert.deepEqual([e.github.schluessel, e.github.privat], [GEHEIM, 'intern']);
  assert.equal(fehler({ ADRESSEN: 'nas', GITHUB_SCHLUESSEL: GEHEIM }).length, 2);
  for (const p of ['a/b', '..', 'a=../b', 'a=.git', 'a=_x', 'a=x/y', 'a=', 'a=C:', 'a,b=A']) assert.equal(fehler({ ADRESSEN: 'nas', GITHUB_SCHLUESSEL: GEHEIM, GITHUB_KONTO: 'beispiel', GITHUB_PROJEKTE: p }).length, 1, p);
});
test('PC_SCHLUESSEL: genau 32 Bytes, Hex oder Base64', () => {
  const b = randomBytes(32);
  for (const s of [b.toString('hex'), b.toString('base64'), b.toString('base64url')]) assert.ok(einstellungen({ ADRESSEN: 'nas', PC_SCHLUESSEL: s }).pc.schluessel.equals(b));
  for (const s of ['kurz', b.toString('hex').slice(2), 'passwort'.repeat(8)]) assert.match(fehler({ ADRESSEN: 'nas', PC_SCHLUESSEL: s })[0], /32 zufälligen Bytes/);
});
test('PUID, PGID und TZ', () => {
  for (const env of [{ PUID: '0' }, { PGID: '0' }, { PUID: 'root' }, { PUID: '-1' }, { TZ: 'Mond/Krater' }]) assert.equal(fehler({ ADRESSEN: 'nas', ...env }).length, 1, JSON.stringify(env));
});
test('Geheimnisse stehen nie in einer Ausgabe', () => {
  const pc = randomBytes(32).toString('hex'), e = einstellungen({ ADRESSEN: 'nas', GITHUB_SCHLUESSEL: GEHEIM, GITHUB_KONTO: 'beispiel', GITHUB_PROJEKTE: 'a', PC_SCHLUESSEL: pc });
  const aus = inspect(e, { depth: 9 }) + JSON.stringify(e);
  assert.ok(!aus.includes(GEHEIM) && !aus.includes(pc) && !/Buffer/.test(aus));
  const schlecht = fehler({ GITHUB_SCHLUESSEL: GEHEIM + ' mit Leerzeichen', PC_SCHLUESSEL: 'mein-geheimes-wort' }).join();
  assert.ok(!schlecht.includes('ghp_') && !schlecht.includes('geheimes'));
});
test('_FILE: gelesen, fehlend, leer, doppelt', (t) => {
  const o = mkdtempSync(join(tmpdir(), 'pspt-anm-'));
  t.after(() => rmSync(o, { recursive: true, force: true }));
  const datei = (n, s) => { writeFileSync(join(o, n), s); return join(o, n); };
  assert.equal(einstellungen({ ADRESSEN_FILE: datei('a', 'nas\n') }).adressen[0].name, 'nas');
  assert.match(fehler({ ADRESSEN: 'nas', PC_SCHLUESSEL_FILE: join(o, 'fehlt') })[0], /PC_SCHLUESSEL_FILE ist nicht lesbar \(ENOENT\)/);
  assert.match(fehler({ ADRESSEN: 'nas', PC_SCHLUESSEL_FILE: datei('leer', '\n') })[0], /leer/);
  assert.match(fehler({ ADRESSEN: 'nas', ADRESSEN_FILE: join(o, 'a') })[0], /beide gesetzt/);
});
test('nginx-namen: Zeilen treffen nur den Namen, der Start bricht mit 1 ab', () => {
  const [z] = zeilen([adresse('a.example.org')]).trim().split('\n'), r = new RegExp(/^"~\*(.*)" 1;$/.exec(z)[1], 'i');
  for (const h of ['a.example.org', 'A.example.org:8080']) assert.match(h, r);
  for (const h of ['axexample.org', 'a.example.org.', 'x.a.example.org', 'a.example.org.boese.example', 'a.example.org:8080:1']) assert.doesNotMatch(h, r);
  assert.equal(zeilen([adresse('nas:81')]), '"~*^nas:81$" 1;\n');
  const lauf = (env) => spawnSync(process.execPath, [fileURLToPath(new URL('../../zentrale/src/nginx-namen.mjs', import.meta.url))], { env, encoding: 'utf8' });
  const gut = lauf({ ADRESSEN: '192.0.2.1' }), schlecht = lauf({});
  assert.deepEqual([gut.status, gut.stdout], [0, '"~*^192\\.0\\.2\\.1(:[0-9]+)?$" 1;\n']);
  assert.equal(schlecht.status, 1);
  assert.equal(schlecht.stdout, '');
  assert.match(schlecht.stderr, /startet nicht:\n- ADRESSEN fehlt/);
});
