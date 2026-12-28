// What the checker sees beyond lockfiles: the list of the last .NET build, Gradle files, C++ libraries, and the large zip file.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { betrifft, cppdaten, kuerzen } from '../../pruefer/src/cppdaten.mjs';
import { einsammeln } from '../../pruefer/src/einsammeln.mjs';
import { cppListe, repoVon, versionAus } from '../../pruefer/src/lesen/cpp.mjs';
import { dotnetDatei, nugetGraph, zwischenordner } from '../../pruefer/src/lesen/dotnet.mjs';
import { gradleDatei, gradleKatalog } from '../../pruefer/src/lesen/gradle.mjs';
import { ordnerQuelle } from '../../pruefer/src/quelle/ordner.mjs';
import { zipLesen, zipSchreiben } from '../../pruefer/src/zip.mjs';
import { zip } from './hilfen.js';

const basis = mkdtempSync(join(tmpdir(), 'projektseite-abdeckung-'));
after(() => rmSync(basis, { recursive: true, force: true }));

const PFAD = 'C:\\Users\\geheimername\\.nuget\\packages\\';
const graph = (mehr = {}) => ({
  version: 3, packageFolders: { [PFAD]: {} },
  targets: { 'net11.0': { 'Oben/1.0.0': { type: 'package', dependencies: { Unten: '2.0.0' } }, 'Unten/2.1.0': { type: 'package' }, 'Bau/3.0.0': { type: 'package', dependencies: { NurBau: '1.0.0' } }, 'NurBau/1.0.0': { type: 'package' }, 'Kern/1.0.0': { type: 'project', dependencies: { Tief: '5.0.0' } }, 'Tief/5.0.0': { type: 'package' } } },
  libraries: { 'Kern/1.0.0': { type: 'project', path: '../Kern/Kern.csproj', msbuildProject: '../Kern/Kern.csproj' } },
  project: { restore: { projectPath: PFAD + 'App.csproj', frameworks: { 'net11.0': { projectReferences: { [PFAD + 'Kern\\Kern.csproj']: {} } } } },
    frameworks: { 'net11.0': { dependencies: { Oben: { target: 'Package', version: '[1.0.0, )' }, Bau: { target: 'Package', version: '[3.0.0, )' }, 'Microsoft.NET.ILLink.Tasks': { target: 'Package', version: '[11.0.1, )', autoReferenced: true } },
      downloadDependencies: [{ name: 'Microsoft.NETCore.App.Runtime.win-x64', version: '[11.0.1, 11.0.1]' }, { name: 'Anderes', version: '[1.0.0, 1.0.0]' }] } } }, ...mehr });
const SOLL = (mehr = {}) => ({ pakete: new Map([['oben', ['1.0']], ['bau', ['3.0.0']]]), offen: new Set(), verweise: new Set(['kern']), dev: new Set(['bau']), ...mehr });
const KERN = { pakete: new Map([['tief', ['5.0.0']], ['nurhier', ['1.0.0']]]), offen: new Set(), verweise: new Set(), dev: new Set(['nurhier']) };
const lies = (g, soll = SOLL(), kern = KERN) => nugetGraph(JSON.stringify(g), soll, new Set(['bau']), (n) => (n === 'kern' ? kern : null));

test('.NET-Graph: indirekte Pakete, nur beim Bauen gebrauchte, mitgelieferte Laufzeit', () => {
  const g = lies(graph());
  assert.equal(g.veraltet, null);
  assert.deepEqual([...g.alle].sort(), ['Bau@3.0.0', 'NurBau@1.0.0', 'Oben@1.0.0', 'Tief@5.0.0', 'Unten@2.1.0']);
  assert.deepEqual([...g.entwicklung].sort(), ['Bau@3.0.0', 'NurBau@1.0.0']);
  assert.deepEqual(g.laufzeit, [{ name: 'Microsoft.NETCore.App.Runtime.win-x64', version: '11.0.1' }]);
  assert.ok(!JSON.stringify([...g.alle, g.laufzeit]).includes('geheimername'));
});

test('.NET-Graph: passt er nicht zur Projektdatei, wird er nicht benutzt', () => {
  const alt = (soll, kern) => { const g = lies(graph(), soll, kern); assert.ok(g.veraltet && g.alle.size === 0 && !/[\\/:]/.test(g.veraltet)); return g.veraltet; };
  alt(SOLL({ pakete: new Map([['oben', ['1.0.1']], ['bau', ['3.0.0']]]) })); // version raised
  alt(SOLL({ pakete: new Map([['oben', ['1.0.0']]]) })); // package removed
  alt(SOLL({ pakete: new Map([['oben', ['1.0.0']], ['bau', ['3.0.0']], ['neu', ['1.0.0']]]) })); // package added
  alt(SOLL({ verweise: new Set() }));
  alt(SOLL({ verweise: new Set(['kern', 'neu']) }));
  assert.match(alt(undefined, { ...KERN, pakete: new Map([['tief', ['6.0.0']]]) }), /eingebundenes Projekt/);
  assert.match(alt(undefined, { ...KERN, pakete: new Map([['tief', ['5.0.0']], ['dazu', ['1.0.0']]]) }), /eingebundenes Projekt/);
  assert.match(alt(undefined, { ...KERN, verweise: new Set(['noch-eins']) }), /eingebundenes Projekt/);
  alt(undefined, null);
  const halb = graph(); delete halb.targets['net11.0']['Oben/1.0.0'];
  assert.match(lies(halb).veraltet, /unvollständig/);
  // a version that cannot be read from the project file is no contradiction
  assert.equal(lies(graph(), SOLL({ pakete: new Map([['bau', ['3.0.0']]]), offen: new Set(['oben']) })).veraltet, null);
});

test('.NET-Graph: kaputte, tiefe und im Kreis laufende Dateien', () => {
  for (const x of ['', '{', 'null', '[]', '{}', '{"targets":{}}', '{"targets":{"a":null},"project":{"frameworks":{}}}', '['.repeat(200_000)]) assert.throws(() => nugetGraph(x, SOLL(), new Set(), () => null));
  const kreis = graph(); kreis.targets['net11.0']['Unten/2.1.0'].dependencies = { Oben: '1.0.0', Unten: '2.1.0' };
  assert.equal(lies(kreis).alle.size, 5);
  const kette = graph(); for (let i = 0; i < 50_000; i++) kette.targets['net11.0'][`K${i}/1.0.0`] = { type: 'package', dependencies: { ['K' + (i + 1)]: '1.0.0' } };
  assert.equal(lies(kette).alle.size, 50_005);
  const wirr = graph({ libraries: null }); wirr.targets['net11.0'].__proto__x = 7; wirr.targets['net11.0']['/1'] = {}; wirr.targets['net11.0']['X/1'] = null;
  assert.ok(lies(wirr).veraltet === null || lies(wirr).veraltet);
});

test('.NET: der Zwischenordner aus den Vorgaben, nur unterhalb des Projekts', () => {
  const wo = (wert, ordner = 'installer') => zwischenordner('installer/App/App.csproj', dotnetDatei('<Project/>'), [{ ordner, wert: dotnetDatei(`<Project><PropertyGroup>${wert}</PropertyGroup></Project>`) }]);
  assert.equal(wo("<RepoRoot>$([System.IO.Path]::GetFullPath('$(MSBuildThisFileDirectory)..\\'))</RepoRoot><BaseIntermediateOutputPath>$(RepoRoot)_build\\obj\\$(MSBuildProjectName)\\</BaseIntermediateOutputPath>"), '_build/obj/App');
  assert.equal(wo('<X>1</X>'), null);
  for (const b of ['C:\\x', '/etc', '$(Unbekannt)/x', '$(MSBuildThisFileDirectory)../../../weg']) assert.equal(wo(`<BaseIntermediateOutputPath>${b}</BaseIntermediateOutputPath>`), null, b);
});

test('Gradle: direkte Pakete, Versionen aus Variablen und Katalog, Tests und Bauwerkzeuge getrennt', () => {
  const katalog = gradleKatalog('[versions]\nkern = "1.2.3"\nstreng = { strictly = "4.0" }\n[libraries]\nmein-kern = { module = "a.b:kern", version.ref = "kern" }\nstreng = { group = "a.b", name = "streng", version.ref = "streng" }\nkurz = "c.d:kurz:9.0"\nohne = { module = "a.b:ohne" }\n[bundles]\nalle = ["mein-kern", "kurz"]\n');
  const g = gradleDatei(`val v = "3.0.0"
    dependencies {
      implementation("x.y:fest:1.0") // implementation("weg.weg:zeile:1")
      /* api("weg.weg:block:1") */
      implementation 'x.y:groovy:2.0'
      api("x.y:variable:$v")
      implementation(platform("x.y:bom:5.0"))
      implementation("x.y:ohne")
      implementation("x.y:stern:1.+")
      testImplementation("t.t:test:4.13.2")
      androidTestImplementation("t.t:ohneversion")
      classpath("p.p:plugin:9.5.1")
      kapt("k.k:kapt:1.0")
      implementation(libs.mein.kern)
      implementation(libs.bundles.alle)
      implementation(libs.fehlt)
      implementation(libs.ohne)
      println("a.b:c:1.0")
    }`, katalog);
  assert.deepEqual(g.direkt.map((d) => [d.name, d.version, d.dev].join(' ')), ['x.y:fest 1.0 false', 'x.y:groovy 2.0 false', 'x.y:variable 3.0.0 false', 'x.y:bom 5.0 false', 't.t:test 4.13.2 true', 'p.p:plugin 9.5.1 true', 'k.k:kapt 1.0 true', 'a.b:kern 1.2.3 false', 'c.d:kurz 9.0 false']);
  assert.deepEqual(g.offen.sort(), ['a.b:ohne', 'libs.fehlt', 'x.y:ohne', 'x.y:stern']);
  const beginn = Date.now();
  for (const x of ['implementation(', '"', '/*', ' ', 'a:', 'implementation("a:', '//', 'libs.', 'api ']) { gradleDatei(x.repeat(1024 * 1024 / x.length)); gradleKatalog('[libraries]\n' + x.repeat(1024 * 1024 / x.length)); }
  assert.ok(Date.now() - beginn < 5000, String(Date.now() - beginn));
});

test('C++: Versionen aus Marken, Adressen der Repositories', () => {
  for (const [t, v] of [['V8_0_2', '8.0.2'], ['boost-1.92.0', '1.92'], ['R_2_11_0', '2.11'], ['v3.12.0', '3.12'], ['yaml-cpp-0.9.0', '0.9'], ['FreeCAD 1.1.4', '1.1.4'], ['boost-1.92.0.beta1', '1.92-beta1'], ['1.6.59', '1.6.59'], ['main', null], ['', null]]) assert.equal(versionAus(t), v, t);
  for (const [a, r] of [['https://github.com/Madler/zlib.git', 'github.com/madler/zlib'], ['git://github.com/glennrp/libpng', 'github.com/pnggroup/libpng'], ['https://gitlab.com/libeigen/eigen/-/archive/3.4/x.zip', 'gitlab.com/libeigen/eigen'], ['https://boese.example/github.com/a/b', null], [undefined, null], ['https://github.com/__proto__/constructor', 'github.com/__proto__/constructor']]) assert.equal(repoVon(a), r, String(a));
  const l = cppListe(JSON.stringify({ components: [{ id: 'z', name: 'zlib (gepatcht)', version: '1.4', source: 'https://github.com/madler/zlib' }, { name: 'T', version: '1', shipped: false }, { name: 'ohne' }, null, 7, { name: 'Boost', version: '1.92.0', source: 'https://www.boost.org/' }] }));
  assert.deepEqual(l.map((x) => [x.name, x.klar, x.repos.join(), x.dev]), [['zlib', '1.4', 'github.com/madler/zlib', false], ['T', '1', '', true], ['Boost', '1.92', 'github.com/boostorg/*', false]]);
  assert.equal(cppListe('{"components":7}'), null);
  assert.throws(() => cppListe('{'));
});

const C = 'a'.repeat(40);
const satz = (id, { versions, ereignisse, zu = true, repo = 'https://github.com/x/lib', quelle = 'AFFECTED_FIELD', tag } = {}) => ({ id, summary: 'S', affected: [{ versions, ranges: [{ type: 'GIT', repo, events: [{ introduced: C }, ...(zu ? [{ fixed: C }] : [])], database_specific: ereignisse || tag ? { extracted_events: [...(ereignisse ? [{ range: ereignisse, source: quelle }] : []), ...(tag ? [{ original_tag: tag, range: [{ fixed: C }], source: 'REFERENCES_TAG' }] : [])] } : undefined }] }] });
const urteil = (s, version) => { const k = kuerzen(s, (r) => r === 'github.com/x/lib'); const b = betrifft(k, ['github.com/x/lib'], version); return b.urteil + ' ' + b.behoben; };

test('C++: betroffen, nicht betroffen oder nicht erkennbar', () => {
  const bereich = satz('CVE-2026-1', { ereignisse: [{ introduced: '1.0' }, { fixed: '2.0' }] });
  assert.deepEqual(['0.9', '1.0', '1.9.9', '2.0', '2.1'].map((v) => urteil(bereich, v)), ['nein null', 'ja 2.0', 'ja 2.0', 'nein null', 'nein null']);
  const letzte = satz('CVE-2026-2', { ereignisse: [{ introduced: '1.0' }, { last_affected: '2.0' }] });
  assert.deepEqual(['2.0', '2.0.1'].map((v) => urteil(letzte, v)), ['ja null', 'nein null']);
  const marken = satz('CVE-2026-3', { versions: ['v1.0', 'v1.1', 'lib-1.2'], tag: 'v1.3' });
  assert.deepEqual(['1.1', '1.3', '0.5'].map((v) => urteil(marken, v)), ['ja 1.3', 'nein null', 'nein null']);
  // no end, and newer than every release in the list: that says nothing
  assert.equal(urteil(satz('CVE-2026-4', { versions: ['v1.0', 'v1.1'], zu: false }), '1.5'), 'offen null');
  assert.equal(urteil(satz('CVE-2026-5', {}), '1.5'), 'offen null', 'nur Commits');
  assert.equal(urteil(satz('OSV-2026-5', {}), '1.5'), 'nein null', 'repariert vor jeder Veröffentlichung');
  assert.equal(urteil(satz('CVE-2026-6', { ereignisse: [{ introduced: 'main' }, { fixed: '2.0' }] }), '1.5'), 'offen null');
  assert.equal(kuerzen(satz('CVE-2026-7', { repo: 'https://github.com/x/andere' }), (r) => r === 'github.com/x/lib'), null);
  for (const x of [{}, { affected: null }, { affected: [null, { ranges: null }, { ranges: [null, { type: 'GIT' }] }] }]) assert.equal(kuerzen(x, () => true), null);
  // the vendor contradicts NVD
  const exr = kuerzen(satz('CVE-2025-12495', { repo: 'https://github.com/AcademySoftwareFoundation/openexr', ereignisse: [{ introduced: '0' }, { fixed: '3.4.3' }] }), () => true), R = ['github.com/academysoftwarefoundation/openexr'];
  assert.deepEqual(['3.3.5', '3.3.17', '3.4.1', '3.4.3'].map((v) => betrifft(exr, R, v).urteil), ['ja', 'nein', 'ja', 'nein']);
});

test('C++: ganze Prüfung mit eigener Datenbank; ohne Eintrag heißt „nicht geprüft“', async () => {
  const ordner = join(basis, 'osv/osv-scalibr/GIT'), e = { datenbank: basis, zeiten: { frischNeueste: 0 } };
  mkdirSync(ordner, { recursive: true });
  writeFileSync(join(ordner, 'stand.json'), JSON.stringify({ etag: '1', groesse: 1 }));
  writeFileSync(join(ordner, 'all.zip'), zip(Object.fromEntries([satz('CVE-2026-1', { ereignisse: [{ introduced: '0' }, { fixed: '2.0' }] }), satz('CVE-2026-2', { ereignisse: [{ introduced: '2.0' }, { fixed: '2.1' }] }), satz('CVE-2026-9', { repo: 'https://github.com/y/fremd' }), { ...satz('CVE-2026-8', { versions: ['1.0'] }), withdrawn: '2026' }].map((s) => [s.id + '.json', JSON.stringify(s)]))));
  const gefragt = [], osv = { datenbank: async (n) => { gefragt.push(n); return { alter: 0 }; }, bewerte: async (l) => l.map((x) => ({ gruppen: x.map((y) => ({ ids: [y.id], max_severity: '7.5' })), eintraege: x.map((y) => ({ ...y })) })) };
  const b = (name, repo, klar = '1.0', mehr = {}) => ({ name, version: klar, klar, repos: repo ? [repo] : [], dev: false, wo: 'm', ...mehr });
  const c = cppdaten({ e, osv, melde() {} }), r = await c.pruefe([b('lib', 'github.com/x/lib'), b('still', 'github.com/y/nichts'), b('ohne', null)]);
  assert.deepEqual([r.pakete.length, r.pakete[0].ziel, r.pakete[0].x.eintraege.map((x) => x.id)], [1, '2.1', ['CVE-2026-1']], 'die reparierte Version hat selbst eine Lücke');
  assert.deepEqual([r.ohne.map((x) => x.name), gefragt], [['ohne', 'still'], ['GIT']]);
  writeFileSync(join(ordner, 'all.zip'), 'kaputt');
  assert.equal((await c.pruefe([b('lib', 'github.com/x/lib')])).pakete.length, 1, 'der Auszug gilt weiter');
  await assert.rejects(c.pruefe([b('neu', 'github.com/z/neu')]), 'eine beschädigte Liste ist kein „nichts gefunden“');
  assert.deepEqual((await c.pruefe([b('ohne', null)])).pakete, []);
});

test('Zip: gepackt, ungepackt, beschädigt, Bombe', async () => {
  const lesen = async (b, o) => { const d = join(basis, 'x.zip'), aus = []; writeFileSync(d, b); for await (const x of zipLesen(d, o)) aus.push([x.name, x.inhalt.toString()]); return aus; };
  const viele = Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [`${i}.json`, 'x'.repeat(i)]));
  assert.deepEqual(await lesen(zipSchreiben(viele)), Object.entries(viele).map(([k, v]) => [k, v]));
  // the same entry packed
  const roh = zipSchreiben({ a: 'A'.repeat(100) }), gepackt = deflateRawSync(Buffer.alloc(50 * 1024 * 1024));
  const p = Buffer.concat([roh.subarray(0, 31), gepackt, roh.subarray(131)]), v = 31 + gepackt.length;
  p.writeUInt16LE(8, v + 10); p.writeUInt32LE(gepackt.length, v + 20); p.writeUInt32LE(v, p.length - 6);
  await assert.rejects(lesen(p, { max: 1024 * 1024 }));
  assert.equal((await lesen(p, { max: 60 * 1024 * 1024 }))[0][1].length, 50 * 1024 * 1024);
  for (const k of [Buffer.alloc(0), Buffer.from('PK\x05\x06'), roh.subarray(20), roh.subarray(0, 60), Buffer.concat([Buffer.alloc(10), roh])]) await assert.rejects(lesen(k));
});

test('Sammeln: frischer Graph statt Hinweis, veralteter mit Grund, selbstständiges Programm ohne Graph', async () => {
  const w = join(basis, 'projekte'), schreib = (p, t) => { mkdirSync(join(w, 'P', p, '..'), { recursive: true }); writeFileSync(join(w, 'P', p), t); };
  const proj = (v, mehr = '') => `<Project><PropertyGroup><TargetFramework>net11.0</TargetFramework>${mehr}</PropertyGroup><ItemGroup><PackageReference Include="Oben" Version="${v}" /></ItemGroup></Project>`;
  const obj = JSON.stringify({ targets: { 'net11.0': { 'Oben/1.0.0': { type: 'package', dependencies: { Unten: '2' } }, 'Unten/2.0.0': { type: 'package' } } }, libraries: {}, project: { restore: { projectPath: PFAD }, frameworks: { 'net11.0': { dependencies: { Oben: { target: 'Package', version: '[1.0.0, )' } } } } } });
  schreib('gut/Gut.csproj', proj('1.0.0')); schreib('gut/obj/project.assets.json', obj);
  schreib('alt/Alt.csproj', proj('1.0.1')); schreib('alt/obj/project.assets.json', obj);
  schreib('krumm/Krumm.csproj', proj('1.0.0')); schreib('krumm/obj/project.assets.json', '{"a":');
  schreib('nie/Nie.csproj', proj('1.0.0', '<SelfContained>true</SelfContained>'));
  schreib('app/build.gradle.kts', 'dependencies { implementation("a.b:c:1.0") }');
  const p = await einsammeln(ordnerQuelle(w), 'P');
  assert.deepEqual(p.einzelne.filter((x) => x.indirekt).map((x) => [x.name, x.version, x.wo, x.dev]), [['Unten', '2.0.0', 'gut/Gut.csproj', false]]);
  const l = p.luecken.join('\n');
  assert.ok(/Alt\.csproj \(stimmt nicht mehr/.test(l) && /Krumm\.csproj \(ist nicht lesbar\)/.test(l) && /ohne packages\.lock\.json nur die direkten\): Nie\.csproj/.test(l) && /Mitgelieferte \.NET-Laufzeit.*Nie\.csproj/.test(l) && /Indirekte Java- und Android-Pakete/.test(l) && !l.includes('Gut.csproj'), l);
  assert.ok(!p.direkt.some((x) => x.name === 'Unten'), 'nach indirekten wird nie gefragt');
  assert.ok(!JSON.stringify([p.luecken, p.hinweise, p.einzelne]).includes('geheimername'));
});
