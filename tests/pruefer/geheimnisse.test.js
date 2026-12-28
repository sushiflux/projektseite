// Passwords in files, licences, and advisories of the BSI. All "secrets" in here are made up while the test runs.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { istProbe } from '../../pruefer/src/auswahl.mjs';
import { bsi } from '../../pruefer/src/bsi.mjs';
import { zahlen } from '../../pruefer/src/funde.mjs';
import { einordnung, geheimnisse, nurName } from '../../pruefer/src/geheimnisse.mjs';
import { gitIndex } from '../../pruefer/src/lesen/git.mjs';
import { npmSperrdatei } from '../../pruefer/src/lesen/npm.mjs';
import { einstufung, lizenzAusAdresse } from '../../pruefer/src/lizenz.mjs';
import { lizenzen } from '../../pruefer/src/lizenzen.mjs';
import { neueste } from '../../pruefer/src/neueste.mjs';
import { ordnerQuelle } from '../../pruefer/src/quelle/ordner.mjs';
import { gitIndexBauen } from './hilfen.js';

const basis = mkdtempSync(join(tmpdir(), 'projektseite-geheim-'));
after(() => rmSync(basis, { recursive: true, force: true }));

test('Git-Index: Fassung 2 und 4, keine Verweise und Untermodule, Beschädigtes', () => {
  const pfade = ['a', 'src/lang/' + 'x'.repeat(300) + '.js', 'src/ü ä.js', 'z/z/z'];
  for (const f of [2, 4]) assert.deepEqual(gitIndex(gitIndexBauen(pfade, f)), pfade, 'Fassung ' + f);
  assert.deepEqual(gitIndex(gitIndexBauen(['a', { pfad: 'link', modus: 0o120000 }, { pfad: 'modul', modus: 0o160000 }, 'b'])), ['a', 'b']);
  const gut = gitIndexBauen(pfade);
  for (const k of [Buffer.alloc(0), Buffer.from('DIRC'), gut.subarray(0, 90), gut.subarray(4), Buffer.concat([Buffer.from('DIRC\0\0\0\x02\xff\xff\xff\xff', 'latin1'), Buffer.alloc(200)]), Buffer.concat([Buffer.from('DIRC\0\0\0\x09\0\0\0\x01', 'latin1'), Buffer.alloc(200)])]) assert.throws(() => gitIndex(k));
  const geteilt = Buffer.concat([gut.subarray(0, -20), Buffer.from('link\0\0\0\0', 'latin1'), Buffer.alloc(20)]);
  assert.throws(() => gitIndex(geteilt), /geteilt/);
  // any damage ends in an error or a list, never in a hang
  for (let i = 12; i < gut.length; i += 7) { const b = Buffer.from(gut); b[i] ^= 0xff; try { gitIndex(b); } catch (fehler) { assert.ok(fehler instanceof Error); } }
});

test('Geheimnisse: sicher nur bei eindeutiger Form, Namen und Testdateien', () => {
  assert.deepEqual([einordnung('github-pat'), einordnung('private-key'), einordnung('generic-api-key'), einordnung('mailchimp-api-key'), einordnung('__proto__'), einordnung('')],
    [{ art: 'GitHub-Token', sicher: true }, { art: 'Privater Schlüssel', sicher: true }, { art: 'Passwort oder Schlüssel', sicher: false }, { art: 'Mailchimp-Schlüssel', sicher: false }, { art: 'Proto-Schlüssel', sicher: false }, { art: 'Unbekannter Schlüssel', sicher: false }]);
  for (const z of ["const COLLAPSED_KEY = 'app.menu.collapsed-v1'", '* the key E, "Umschalttaste" finds']) assert.ok(nurName(z), z);
  for (const z of ['const API_KEY = "' + 'q7'.repeat(12) + '"', "password: 'nur-worte-ohne-zahl'", 'AUTH_KEY="abcdefghijklmnop"']) assert.ok(!nurName(z), z);
  for (const p of ['frontend/e2e/a.mjs', 'x/App.Tests/A.cs', 'a/twofactor.test.tsx', 'src/FooTests.cs', 'contracts/x.example.json', 'api/intake.openapi.json', 'Fixtures/a.json', '.env.example']) assert.ok(istProbe(p), p);
  for (const p of ['src/app.js', 'ci/deploy.sh', 'scripts/a.sh', 'docs/a.md', 'latest.js', 'src/contest.js', 'docker-compose.yml', '.env']) assert.ok(!istProbe(p), p);
  assert.deepEqual(zahlen([{ art: 'npm', programm: 'a', gruppe: 'luecke' }], [{ datei: 'x', sicher: false }, { datei: 'x', sicher: true }, { datei: 'x', sicher: false }, { datei: 'y', sicher: false }]), { dringend: 1, luecke: 2, update: 0, ende: 0 });
});

test('Geheimnisse: scheitert die Suche, bleibt keine Kopie liegen und nichts daraus steht im Fehler', async () => {
  const wert = 'ghp_' + 'A1b2'.repeat(9), w = join(basis, 'p');
  mkdirSync(join(w, 'P/.git'), { recursive: true });
  writeFileSync(join(w, 'P/a.js'), `const t = "${wert}";`);
  writeFileSync(join(w, 'P/.git/index'), gitIndexBauen(['a.js', '../flucht.js', '.git/config', 'weg.js', 'bild.png']));
  mkdirSync(join(w, 'Ohne'));
  // node stands in for a scanner that quotes the line and dies
  const e = { datenbank: join(basis, 'db'), gitleaks: process.execPath }, g = geheimnisse({ e }), q = ordnerQuelle(w);
  await assert.rejects(g.pruefe(q, 'P'), (fehler) => !String(fehler.stack).includes(wert) && /^Gitleaks endete mit \d+$/.test(fehler.message));
  assert.deepEqual(readdirSync(join(basis, 'db/tmp')), []);
  assert.deepEqual((await g.pruefe(q, 'Ohne')).stand, 'nichts');
  writeFileSync(join(w, 'P/.git/index'), 'kaputt');
  await assert.rejects(g.pruefe(q, 'P'));
});

test('Lizenzen: Ausdrücke mit OR, AND, WITH und Klammern', () => {
  const faelle = { ok: ['MIT', 'mit', '(MIT OR GPL-3.0-only)', 'EPL-2.0 OR GPL-3.0-or-later', 'GPL-2.0-only WITH Classpath-exception-2.0', '(MIT AND (Apache-2.0 OR AGPL-3.0-only))', 'LGPL-3.0-or-later', 'Apache-2.0 WITH LLVM-exception'],
    copyleft: ['GPL-3.0-only', 'AGPL-3.0-or-later', 'MIT AND GPL-2.0-only', 'GPL-2.0+', 'GPL-3.0-only OR AGPL-3.0-only', 'GPL-3.0-only WITH Unbekannte-exception'],
    eigene: ['SEE LICENSE IN LICENSE.md', 'UNLICENSED', 'LicenseRef-Eigen', 'BUSL-1.1', 'MIT AND Elastic-2.0'], unbekannt: [null, undefined, '', 7, 'Irgendwas', 'MIT OR', '(MIT', 'MIT)', 'OR', 'MIT MIT', '('.repeat(400), 'x'.repeat(600)] };
  for (const [soll, liste] of Object.entries(faelle)) for (const l of liste) assert.equal(einstufung(l), soll, String(l).slice(0, 50));
  assert.deepEqual(['https://licenses.nuget.org/MIT', 'https://licenses.nuget.org/(LGPL-2.0-only%20WITH%20FLTK-exception%20OR%20Apache-2.0)', 'https://www.apache.org/licenses/LICENSE-2.0.txt', 'http://opensource.org/licenses/mit-license.php', 'https://github.com/dotnet/corefx/blob/master/LICENSE.TXT', 'https://aka.ms/deprecateLicenseUrl', 'https://licenses.nuget.org/%E0%A4%A', null].map(lizenzAusAdresse),
    ['MIT', '(LGPL-2.0-only WITH FLTK-exception OR Apache-2.0)', 'Apache-2.0', null, 'MIT', null, null, null]);
});

test('Lizenzen aus der npm-Sperrdatei: nur öffentliche Pakete, dev nur wenn überall', () => {
  const R = 'https://registry.npmjs.org/x/-/x.tgz', l = npmSperrdatei(JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/a': { version: '1', resolved: R, license: 'MIT', dev: true }, 'node_modules/b/node_modules/a': { version: '1', resolved: R, license: 'MIT' },
    'node_modules/c': { version: '1', resolved: R, license: { type: 'ISC' } }, 'node_modules/d': { version: '1', resolved: R, license: 7 }, 'node_modules/p': { version: '1', resolved: 'https://npm.firma.example/p.tgz', license: 'GPL-3.0-only' } } })).lizenzen;
  assert.deepEqual(l.map((x) => [x.name, x.lizenz, x.dev]), [['a', 'MIT', false], ['c', 'ISC', false], ['d', null, false]]);
});

test('Lizenzen aus NuGet: alle Seiten, die Version geht nicht hinaus, Ergebnis wird behalten', async () => {
  const gefragt = [], eintrag = (version, licenseExpression, licenseUrl) => ({ catalogEntry: { version, licenseExpression, licenseUrl } }), W = 'https://nuget.example/r/mein.paket/';
  const antworten = { [W + 'index.json']: { items: [{ '@id': W + 'page/1/2.json' }, { '@id': W + 'page/3/4.json' }, { '@id': 'https://boese.example/x.json' }] }, [W + 'page/1/2.json']: { items: [eintrag('1.0.0', '', 'https://licenses.nuget.org/MIT'), eintrag('2.0.0', '')] }, [W + 'page/3/4.json']: { items: [eintrag('3.0.0', 'GPL-3.0-only')] } };
  const netz = { json: async (a, { kuerze }) => { gefragt.push(a); return a in antworten ? kuerze(antworten[a]) : null; } }, e = { datenbank: join(basis, 'liz'), adressen: { nugetLizenz: 'https://nuget.example/r', pypi: 'https://pypi.example' } };
  const l = lizenzen({ e, netz });
  assert.deepEqual([await l.lizenz('nuget', 'Mein.Paket', '3.0'), await l.lizenz('nuget', 'Mein.Paket', '1.0.0'), await l.lizenz('nuget', 'Mein.Paket', '2.0.0'), await l.lizenz('nuget', 'Mein.Paket', '9.9.9')], ['GPL-3.0-only', 'MIT', null, undefined]);
  assert.ok(gefragt.includes(W + 'page/1/2.json') && gefragt.includes(W + 'page/3/4.json') && !gefragt.some((a) => a.includes('boese')));
  await l.merken();
  const n = gefragt.length, neu = lizenzen({ e, netz });
  assert.equal(await neu.lizenz('nuget', 'Mein.Paket', '3.0'), 'GPL-3.0-only');
  assert.equal(gefragt.length, n);
  for (const name of ['../x', '..', 'a/b', 'a b']) assert.equal(await neu.lizenz('nuget', name, '1'), undefined);
  assert.equal(await neu.lizenz('go', 'a/b', '1'), undefined);
  assert.equal(gefragt.length, n, 'seltsame Namen kommen in keine Adresse');
});

test('Neueste Java-Version: Google und Maven Central, keine Vorabversion', async () => {
  const gefragt = [], netz = { json: async (a, { lies, kuerze }) => { gefragt.push(a); return kuerze(lies('<versions><version>1.9.0</version><version>1.10.0</version><version>1.11.0-alpha01</version></versions>')); } };
  const f = neueste({ e: { adressen: { maven: 'https://m', mavenGoogle: 'https://g' } }, netz });
  assert.deepEqual([await f('java', 'androidx.core:core-ktx'), await f('java', 'org.json:json'), await f('java', 'androidx/../x:y'), await f('java', '..:x')], ['1.10.0', '1.10.0', null, null]);
  assert.deepEqual(gefragt, ['https://g/androidx/core/core-ktx/maven-metadata.xml', 'https://m/org/json/json/maven-metadata.xml']);
});

test('BSI: nur freie Meldungen, die treffendste je CVE; unvollständig heißt „fehlt“', async () => {
  const m = (n, cves, mehr = {}) => ({ name: 'WID-SEC-2026-' + n, title: 'Titel ' + n, classification: 'hoch', cves, ...mehr });
  let seiten = [[m(1, ['CVE-2026-0001', 'CVE-2026-0002']), m(2, ['CVE-2026-0001']), m(3, ['CVE-2026-0003'])], [m(4, ['CVE-2026-0001']), m(5, ['CVE-2026-0005'], { classification: 'seltsam' }), m(6, ['x', null])]], gesamt = 6;
  const frei = [1, 2, 4, 5, 6].map((n) => `2026/wid-sec-w-2026-${n}.json`).join('\n'), sagt = [];
  const netz = { inhalt: async (a) => Buffer.from(a.text), frage: async (a, nimm) => nimm({ ok: true, text: a === 'frei' ? frei : JSON.stringify({ content: seiten[Number(/page=(\d+)/.exec(a)[1])] ?? [], page: { totalElements: gesamt } }) }) };
  const e = (name) => ({ datenbank: join(basis, name), adressen: { bsi: 'liste', bsiFrei: 'frei' }, mindestens: { bsi: 3 }, zeiten: { frisch: 0, notvorrat: 1e6 } });
  // pages hold 2000 in truth; here the second one is asked for because the total says so
  gesamt = 2001; seiten = [[...seiten[0], ...Array(1990).fill(m(3, []))], seiten[1]];
  const b = await bsi({ e: e('b1'), netz, melde: (t) => sagt.push(t) }).laden();
  assert.equal(b.da, true, sagt.join());
  assert.deepEqual([b.zu('CVE-2026-0001').id, b.zu('CVE-2026-0002').id, b.zu('CVE-2026-0003'), b.zu('CVE-2026-0005'), b.zu(null)], ['WID-SEC-2026-2', 'WID-SEC-2026-1', null, null, null]);
  gesamt = 9000;
  const alt = await bsi({ e: e('b1'), netz, melde: (t) => sagt.push(t) }).laden();
  assert.deepEqual([alt.da, alt.zu('CVE-2026-0001').id], [true, 'WID-SEC-2026-2'], 'die alte Liste gilt noch');
  const ohne = await bsi({ e: e('b2'), netz, melde: (t) => sagt.push(t) }).laden();
  assert.deepEqual([ohne.da, ohne.zu('CVE-2026-0001')], [false, null]);
  assert.match(sagt.join('\n'), /unvollständig/);
});
