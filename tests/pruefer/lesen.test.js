import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auswahl, dateiArt, inTests, nurEntwicklung, ordnerArt } from '../../pruefer/src/auswahl.mjs';
import { einsammeln } from '../../pruefer/src/einsammeln.mjs';
import { compose, dockerfile, einsetzen, image } from '../../pruefer/src/lesen/docker.mjs';
import { dotnetDatei, dotnetProjekt, dotnetWerkzeuge, hatFremdeNugetQuelle, nugetSperrdatei, nugetVersion } from '../../pruefer/src/lesen/dotnet.mjs';
import { npmSperrdatei } from '../../pruefer/src/lesen/npm.mjs';
import { goMod, requirements } from '../../pruefer/src/lesen/sonst.mjs';
import { Lesefehler, ordnerQuelle } from '../../pruefer/src/quelle/ordner.mjs';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const R = 'https://registry.npmjs.org/';

test('Auswahl: Ordner und Dateien', () => {
  for (const n of ['node_modules', '.git', 'bin', 'obj', 'intern', 'worktrees', '.werkzeug', 'dist', '_deps', 'TestResults']) assert.equal(ordnerArt(n), 'nie', n);
  for (const n of ['testdata', 'Fixtures', 'spikes', 'samples']) assert.equal(ordnerArt(n), 'versuch', n);
  for (const n of ['src', '.config', 'tests', 'frontend']) assert.equal(ordnerArt(n), 'ja', n);
  assert.deepEqual(['Dockerfile', 'broken.Dockerfile', 'Dockerfile.dockerignore', 'compose.yaml', 'docker-compose.dev.yml', 'a.csproj', 'README.md', 'package-lock.json.bak'].map((n) => dateiArt(n)?.art ?? null), ['dockerfile', 'dockerfile', null, 'compose', 'compose', 'dotnet-projekt', null, null]);
  assert.deepEqual([dateiArt('package-lock.json'), dateiArt('go.mod')], [{ art: 'sperrdatei', oeko: 'npm' }, { art: 'sperrdatei', oeko: 'Go' }]);
  assert.ok(inTests('tests/a/Dockerfile') && inTests('src/App.Tests/x') && inTests('deploy/ci/compose.yml') && !inTests('src/tests.csproj') && nurEntwicklung('scripts/docs/package-lock.json') && !nurEntwicklung('frontend/package-lock.json'));
});

test('npm: direkte Pakete, eigene Quellen, Aliasse, Arbeitsbereiche', () => {
  const l = npmSperrdatei(JSON.stringify({ lockfileVersion: 3, packages: {
    '': { dependencies: { a: '1', alias: 'npm:echt@2', privat: '1', ordner: 'file:x' }, devDependencies: { d: '1', electron: '1' } },
    'node_modules/a': { version: '1.0.0', resolved: R + 'a/-/a-1.0.0.tgz' }, 'node_modules/alias': { name: 'echt', version: '2.0.0', resolved: R + 'echt/-/echt-2.0.0.tgz' },
    'node_modules/privat': { version: '1.0.0', resolved: 'https://npm.firma.example/privat.tgz' }, 'node_modules/ordner': { resolved: 'x', link: true }, x: { name: 'ordner', version: '0.1.0', dependencies: { tief: '3' } },
    'node_modules/git': { version: '1.0.0', resolved: 'git+ssh://git@github.com/x/y.git#abc' }, 'node_modules/tief': { version: '3.0.0', resolved: R + 'tief/-/tief-3.0.0.tgz' },
    'node_modules/d': { version: '4.0.0', dev: true, resolved: R + 'd/-/d-4.0.0.tgz' }, 'node_modules/electron': { version: '5.0.0', dev: true, resolved: R + 'electron/-/electron-5.0.0.tgz' } } }));
  assert.deepEqual(l.direkt.map((d) => [d.name, d.version, d.dev]), [['a', '1.0.0', false], ['echt', '2.0.0', false], ['d', '4.0.0', true], ['electron', '5.0.0', false], ['tief', '3.0.0', false]]);
  assert.deepEqual([...l.fremd].sort(), ['git@1.0.0', 'ordner@0.1.0', 'privat@1.0.0']);
  for (const kaputt of ['', '{', 'null', '[]', '{}', '"x"']) assert.throws(() => npmSperrdatei(kaputt), kaputt);
  assert.equal(npmSperrdatei('{"lockfileVersion":3,"packages":{"":null,"node_modules/a":null,"node_modules/b":7}}').direkt.length, 0);
});

test('.NET: Projektdatei, zentrale Versionen, Eigenschaften, Kommentare', () => {
  const vorgabe = dotnetDatei('<Project><PropertyGroup><EfVersion>10.0.1</EfVersion><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup><PackageVersion Include="Zentral" Version="3.1.0" /><GlobalPackageReference Include="Analyse" Version="1.0.0" /></ItemGroup></Project>');
  const p = dotnetProjekt(dotnetDatei(`<Project Sdk="x"><!-- <PackageReference Include="Weg" Version="1.0.0" /> --><PropertyGroup><AssemblyName>Mein.Programm</AssemblyName></PropertyGroup><ItemGroup>
    <PackageReference Include="Ef" Version="$(EfVersion)" /><PackageReference Include='Zentral' /><PackageReference Include="Kind"><Version>2.0.0</Version></PackageReference>
    <PackageReference Include="Bau" Version="[4.0.0]"><PrivateAssets>all</PrivateAssets></PackageReference><PackageReference Include="Stern" Version="1.*" /><ProjectReference Include="../b/b.csproj" /></ItemGroup></Project>`), [vorgabe]);
  assert.deepEqual(p.pakete.map((x) => [x.name, x.version, x.dev]), [['Ef', '10.0.1', false], ['Zentral', '3.1.0', false], ['Kind', '2.0.0', false], ['Bau', '4.0.0', true], ['Analyse', '1.0.0', true]]);
  assert.deepEqual([p.offen, p.ziele, p.namen, p.test], [['Stern'], ['net10.0'], ['Mein.Programm'], false]);
  assert.deepEqual(['1.2.3', '[1.2.3]', '[1.0,2.0)', '1.*', '$(X)', '(1.0,)', ''].map(nugetVersion), ['1.2.3', '1.2.3', '1.0', null, null, null, '']. map((x) => x || null));
  assert.equal(dotnetDatei('<Project><PackageReference Include="a" Version="1"').pakete.length, 0, 'abgeschnitten');
});

test('.NET: Sperrdatei trennt Pakete, die nur beim Entwickeln gebraucht werden', () => {
  const l = nugetSperrdatei(JSON.stringify({ version: 2, dependencies: { 'net10.0': { App: { type: 'Direct', resolved: '1.0.0', dependencies: { Gemeinsam: '1' } }, Werk: { type: 'Direct', resolved: '2.0.0', dependencies: { NurWerk: '1', Gemeinsam: '1' } },
    Gemeinsam: { type: 'Transitive', resolved: '1.1.0' }, NurWerk: { type: 'Transitive', resolved: '3.0.0' }, 'andere.lib': { type: 'Project', dependencies: { Tief: '1' } }, Tief: { type: 'CentralTransitive', resolved: '5.0.0' } } } }), new Set(['werk']));
  assert.equal(l.pakete, 5);
  assert.deepEqual([...l.entwicklung].sort(), ['NurWerk@3.0.0', 'Werk@2.0.0']);
  assert.deepEqual(l.direkt.map((d) => [d.name, d.dev]), [['App', false], ['Werk', true]]);
  assert.throws(() => nugetSperrdatei('{"version":1}'));
  assert.deepEqual(dotnetWerkzeuge('{"tools":{"dotnet-ef":{"version":"10.0.0"},"x":{}}}'), [{ name: 'dotnet-ef', version: '10.0.0', dev: true }]);
});

test('NuGet: eigene Paketquelle wird erkannt', () => {
  const q = (z) => `<configuration><packageSources><clear />${z}</packageSources></configuration>`;
  assert.equal(hatFremdeNugetQuelle(q('<add key="nuget.org" value="https://api.nuget.org/v3/index.json" />')), false);
  assert.equal(hatFremdeNugetQuelle(q('<add key="firma" value="https://nuget.firma.example/v3" />')), true);
  assert.equal(hatFremdeNugetQuelle(q('<add key="ordner" value="./pakete" />')), true);
});

test('go.mod und requirements.txt', () => {
  const g = goMod('module beispiel/x\ngo 1.27.0\nrequire github.com/a/b v1.2.3\nrequire (\n\tgithub.com/c/d/v2 v2.0.0 // indirect\n\tgithub.com/e/f v0.1.0\n)\nreplace github.com/e/f => ../f\n');
  assert.deepEqual([g.modul, g.go, g.direkt.map((d) => d.name), [...g.fremd]], ['beispiel/x', '1.27.0', ['github.com/a/b'], ['github.com/e/f']]);
  const r = requirements('# x\nrequests==2.0.0\nflask[async]==1.0 ; python_version > "3"\ndjango>=4\n-r andere.txt\n-e .\n');
  assert.deepEqual([r.direkt.map((d) => [d.name, d.version]), r.offen, r.fremdeQuelle], [[['requests', '2.0.0'], ['flask', '1.0']], 1, false]);
  assert.equal(requirements('--extra-index-url https://x.example\na==1').fremdeQuelle, true);
});

test('Image-Namen', () => {
  assert.deepEqual(image('postgres:18-alpine'), { host: 'docker.io', pfad: 'library/postgres', name: 'postgres', tag: '18-alpine', digest: null });
  assert.deepEqual(image('ghcr.io/a/b@sha256:' + 'a'.repeat(64)), { host: 'ghcr.io', pfad: 'a/b', name: 'a/b', tag: null, digest: 'sha256:' + 'a'.repeat(64) });
  assert.deepEqual([image('a/b').tag, image('localhost:5000/x:1').host, image('10.0.0.1:80/x').host], ['latest', 'localhost:5000', '10.0.0.1:80']);
  for (const boese of ['--help', 'a b', 'x;rm -rf /', '$(id)', '../../etc', 'http://x/y', 'a'.repeat(400), '', 'A/B', '-x/y:1']) assert.equal(image(boese), null, boese);
});

test('Werte in Dockerfile und Compose', () => {
  const w = new Map([['V', '1'], ['LEER', '']]);
  assert.deepEqual(['a:$V', 'a:${V}', 'a:${LEER:-2}', 'a:${X:-${V}}', '${X}', '${X:?fehlt}', 'a$$b', '${V:+b}c'].map((s) => einsetzen(s, w)), ['a:1', 'a:1', 'a:2', 'a:1', null, null, 'a$b', 'c']);
  assert.equal(einsetzen('$A', new Map([['A', '$B'], ['B', '$A']])), null, 'Kreis');
});

test('Dockerfile: was läuft, was als Teil mitkommt, was nur baut', () => {
  const d = dockerfile(`# syntax=x
ARG VER=26
ARG BASIS=mcr.microsoft.com/dotnet/aspnet
FROM --platform=$BUILDPLATFORM node:\${VER}-alpine AS web
RUN npm ci && \\
    # Kommentar mittendrin
    npm run build
FROM docker:29-cli AS cli
FROM unbenutzt:1 AS tests
FROM \${BASIS}:11.0 AS basis
RUN <<EOF
apt-get update && apt-get upgrade -y
FROM falsch:1
EOF
RUN rm -rf /usr/lib/weg /opt/x* && echo rm /nicht/das
FROM basis
COPY --from=web /src/dist ./wwwroot
COPY --from=cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=busybox:1.36 --chown=1:1 ["/bin/busybox", "/bb"]
`);
  assert.deepEqual(d.offen, []);
  assert.deepEqual(d.images.map((i) => [i.ref, i.rolle, i.pfade ?? null]), [['mcr.microsoft.com/dotnet/aspnet:11.0', 'laeuft', null], ['node:26-alpine', 'bau', null], ['docker:29-cli', 'teil', ['/usr/local/bin/docker']], ['busybox:1.36', 'teil', ['/bin/busybox']]]);
  assert.equal(d.images[0].aktualisiert, true);
  assert.deepEqual(d.images[0].entfernt, ['/usr/lib/weg']);
  assert.deepEqual(dockerfile('ARG X\nFROM $X\nCOPY --from=9 /a /b\n').offen, ['$X']);
  assert.deepEqual(dockerfile('FROM scratch\nCOPY a b').images, []);
  assert.deepEqual(dockerfile('').images, []);
  assert.equal(dockerfile('FROM a AS a\nFROM a AS b\nFROM b AS a\n').images[0].ref, 'a', 'gleiche Namen drehen sich nicht im Kreis');
});

test('Compose: nur echte image-Zeilen', () => {
  const c = compose(`services:
  db:
    image: "postgres:18" # Kommentar
    command: |
      image: falsch:1
        build: x
    environment: { A: b }
  eigen:
    build: .
    image: eigen:lokal
  offen:
    image: \${NAME:?fehlt}
  vorgabe:
    image: 'redis:\${V:-8}'
`);
  assert.deepEqual(c, { images: [{ ref: 'postgres:18', eigen: false }, { ref: 'eigen:lokal', eigen: true }, { ref: 'redis:8', eigen: false }], offen: ['${NAME:?fehlt}'] });
});

/** Source in memory: shows at the same time that the checker needs nothing but these functions. */
const quelle = (dateien, mehr = {}) => ({
  projekte: async () => ['Eins'], eigentuemer: async () => null,
  dateien: async () => ({ pfade: Object.keys(dateien).filter((p) => auswahl.datei(p.split('/').at(-1))).sort(), ausgelassen: [], voll: null, ...mehr }),
  lesen: async (_, pfad) => { if (!(pfad in dateien)) throw new Lesefehler('weg'); if (dateien[pfad] === null) throw new Lesefehler('gross'); return Buffer.from(dateien[pfad]); },
});
const PROJEKT = (pakete) => `<Project><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup>${pakete}</ItemGroup></Project>`;

test('Einsammeln: was nicht ausgeliefert wird, ist keine Lücke, nur ein Hinweis', async () => {
  const p = await einsammeln(quelle({
    'src/App.csproj': PROJEKT('<PackageReference Include="A" Version="1.0.0" />'), 'tests/App.Tests/App.Tests.csproj': PROJEKT('<PackageReference Include="Microsoft.NET.Test.Sdk" Version="18.0.0" /><PackageReference Include="S" Version="*" />'),
    'tests/x/package-lock.json': '{kaputt', 'tests/y/package.json': '{"dependencies":{"a":"1"}}', 'tests/broken.Dockerfile': 'FROM ${NICHTS}', 'engine/CMakeLists.txt': '',
  }, { ausgelassen: [{ pfad: 'spikes', art: 'versuch' }] }), 'Eins');
  assert.deepEqual(p.luecken, ['Indirekte .NET-Pakete (ohne packages.lock.json nur die direkten): App.csproj', 'C++-Bibliotheken: CMake und vcpkg haben keine Sperrdatei mit festen Versionen.']);
  assert.equal(p.hinweise.length, 3);
  assert.deepEqual(p.einzelne.map((x) => [x.name, x.dev]), [['A', false], ['Microsoft.NET.Test.Sdk', true]]);
  assert.deepEqual(p.laufzeiten.map((l) => [l.name, l.version, l.wo]), [['.NET', '10', 'src/App.csproj']]);
  assert.deepEqual([...p.eigeneNamen].sort(), ['app', 'app.tests']);
});

test('Einsammeln: beschädigt, zu groß und voll werden genannt, nie verschwiegen', async () => {
  const p = await einsammeln(quelle({ 'package-lock.json': '{', 'b/package-lock.json': null, 'Dockerfile': 'FROM ${NICHTS}' }), 'Eins');
  assert.deepEqual([p.pruefbar, p.gescheitert], [false, true]);
  assert.match(p.luecken.join('|'), /NICHTS.*beschädigt: package-lock.json.*Nicht gelesen.*b\/package-lock.json/);
  await assert.rejects(einsammeln(quelle({}, { voll: 'eintraege' }), 'Eins'), /zu viele Dateien/);
});

test('Einsammeln: go.mod nennt nur die niedrigste Go-Version, das Image die benutzte', async () => {
  const go = 'module x\ngo 1.20\nrequire github.com/a/b v1.0.0\n';
  assert.match((await einsammeln(quelle({ 'go.mod': go }), 'Eins')).luecken.join(), /Go-Standardbibliothek/);
  const p = await einsammeln(quelle({ 'go.mod': go, Dockerfile: 'FROM golang:1.27.5-alpine AS b\nFROM scratch\nCOPY --from=b /x /x' }), 'Eins');
  assert.deepEqual([p.luecken, p.einzelne.map((x) => [x.name, x.version])], [[], [['stdlib', '1.27.5']]]);
});

test('Bösartig große und verschachtelte Texte brauchen keine Minuten', () => {
  const beginn = Date.now();
  dotnetDatei('<PackageReference '.repeat(50_000)); dotnetDatei('<!--'.repeat(200_000)); dotnetDatei('<a>'.repeat(200_000)); dotnetDatei('<PackageReference Include="a">'.repeat(30_000));
  dockerfile('FROM a\\\n'.repeat(50_000)); dockerfile('RUN <<A\n'.repeat(20_000)); dockerfile('FROM a AS b\n'.repeat(3000) + 'COPY --from=b /x /x\n'.repeat(3000)); dockerfile('FROM a\nRUN apk ' + 'x '.repeat(300_000));
  compose('  image: ${A:-'.repeat(50_000)); compose(' '.repeat(500_000) + 'image: a'); einsetzen('${A:-'.repeat(20_000), new Map());
  goMod('require (\n'.repeat(100_000)); requirements('a'.repeat(900_000)); requirements('a[' .repeat(200_000)); image('a/'.repeat(100_000)); hatFremdeNugetQuelle('<packageSources>' + '<add '.repeat(100_000));
  // one hostile file must neither spin the checker for minutes nor run its container out of memory (each stays under 1 MB):
  // a package manager word repeated (quadratic regex gap), a long run of spaces in a value (quadratic comment strip),
  // thousands of build stages (cubic name lookup), and two expansion bombs (ARG doubling, MSBuild property references).
  dockerfile('FROM alpine\nRUN ' + 'apk '.repeat(250_000) + '\n');
  compose('services:\n  a:\n    image: a' + ' '.repeat(900_000) + 'b\n');
  dockerfile(Array.from({ length: 12_000 }, (_, i) => (i ? `FROM s${i - 1} AS s${i}\nCOPY --from=s${i - 1} /a /b` : 'FROM a AS s0')).join('\n'));
  const argBombe = new Map([['a0', 'xxxxxxxxxx']]);
  for (let i = 0; i < 40; i++) argBombe.set('a' + (i + 1), einsetzen('$a' + i + '$a' + i, argBombe) ?? '');
  einsetzen('$a40', argBombe);
  dotnetDatei('<Project><PropertyGroup><TargetFramework>' + '$(a)'.repeat(75) + '</TargetFramework>'
    + ['a', 'b', 'c', 'd', 'e'].map((n, i, l) => `<${n}>${('$(' + (l[i + 1] ?? 'zz') + ')').repeat(75)}</${n}>`).join('') + '</PropertyGroup></Project>');
  assert.ok(Date.now() - beginn < 8000, String(Date.now() - beginn));
});

test('Systempaket-Aktualisierung je Befehl erkannt, auch mehrfach genannt', () => {
  const lief = (run) => dockerfile('FROM alpine\n' + run + '\n').images[0].aktualisiert;
  assert.equal(lief('RUN apk upgrade'), true);
  assert.equal(lief('RUN apk add foo && apk upgrade'), true);
  assert.equal(lief('RUN apt-get update && apt-get dist-upgrade -y'), true);
  assert.equal(lief('RUN dnf -y update'), true);
  assert.equal(lief('RUN apk add foo'), false, 'ohne upgrade keine Aktualisierung');
  assert.equal(lief('RUN echo upgrade && npm ci'), false, 'upgrade ohne Paketverwalter zählt nicht');
});

test('Zweite Wurzel: Projekte nur von GitHub kommen dazu, ein Ordner am PC gilt immer', async (t) => {
  const basis = mkdtempSync(join(tmpdir(), 'pspt-pruef-'));
  t.after(() => rmSync(basis, { recursive: true, force: true }));
  for (const [p, i] of Object.entries({ 'pc/Alpha/go.mod': 'pc', 'gh/alpha/go.mod': 'github', 'gh/Fern/go.mod': 'fern', 'gh/.eingang/go.mod': 'x' })) { mkdirSync(join(basis, p, '..'), { recursive: true }); writeFileSync(join(basis, p), i); }
  const q = ordnerQuelle(join(basis, 'pc'), join(basis, 'gh'));
  assert.deepEqual(await q.projekte(), ['Alpha', 'Fern']);
  assert.deepEqual([String(await q.lesen('Alpha', 'go.mod', 99)), String(await q.lesen('Fern', 'go.mod', 99))], ['pc', 'fern']);
  assert.deepEqual([q.ohneQuellcode('Alpha'), q.ohneQuellcode('Fern')], [false, true]);
  assert.deepEqual((await q.dateien('Fern', { ordner: () => 'ja', datei: () => true })).pfade, ['go.mod']);
  assert.ok(await q.zustand('Fern', 'go.mod'));
  assert.deepEqual(await ordnerQuelle(join(basis, 'pc'), join(basis, 'fehlt')).projekte(), ['Alpha']);
});
