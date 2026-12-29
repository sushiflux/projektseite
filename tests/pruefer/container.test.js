// The checker as it really runs: its own image with the real OSV-Scanner and all limits of the compose file. The projects are
// invented, the sources are a small server on this machine, and Trivy is replaced by a script that gives a fixed answer.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash, randomInt } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';
import { eintrag, gitIndexBauen, zip } from './hilfen.js';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), NAME = 'projektseite-test-p', C = NAME + '-pruefer';
const lauf = promisify(execFile), slash = (p) => p.replace(/\\/g, '/');
const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1e8 });
const R = 'https://registry.npmjs.org/';
const basis = mkdtempSync(join(tmpdir(), 'projektseite-pruefer-')), projekte = join(basis, 'projekte'), config = join(basis, 'config'), aussen = join(basis, 'aussen');

// ---- the sources
const DB = {
  npm: [eintrag('GHSA-aaaa-aaaa-aaaa', 'npm', 'alt-paket', { cve: 'CVE-2026-0001' }), eintrag('GHSA-bbbb-bbbb-bbbb', 'npm', 'kritisch-paket', { cve: 'CVE-2026-0002', stufe: 'CRITICAL', behoben: '1.5.0' }), eintrag('GHSA-cccc-cccc-cccc', 'npm', 'ausgenutzt-paket', { cve: 'CVE-2026-0003', stufe: 'LOW' }),
    eintrag('MAL-2026-1', 'npm', 'schad-paket', { behoben: null }), eintrag('GHSA-dddd-dddd-dddd', 'npm', 'eigenes-paket', { stufe: 'CRITICAL' }),
    // the version that repairs "kritisch-paket" has a flaw itself
    ['GHSA-eeee-eeee-eeee.json', JSON.stringify({ schema_version: '1.7.0', id: 'GHSA-eeee-eeee-eeee', modified: '2026-01-01T00:00:00Z', summary: 'spätere', database_specific: { severity: 'HIGH' }, affected: [{ package: { ecosystem: 'npm', name: 'kritisch-paket' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '1.5.0' }, { fixed: '1.6.0' }] }] }] })]],
  NuGet: [eintrag('GHSA-ffff-ffff-ffff', 'NuGet', 'Alt.Paket', { cve: 'CVE-2026-0004' }), eintrag('GHSA-gggg-gggg-gggg', 'NuGet', 'Alt.Indirekt', { stufe: 'CRITICAL' })],
  Go: [eintrag('GO-2026-0001', 'Go', 'github.com/beispiel/alt', { cve: 'CVE-2026-0005', behoben: '2.0.0' }), eintrag('GO-2026-0002', 'Go', 'stdlib', { behoben: '1.27.5' })],
  Maven: [eintrag('GHSA-jjjj-jjjj-jjjj', 'Maven', 'androidx.alt:alt', { cve: 'CVE-2026-0007' })],
  GIT: [['CVE-2026-0008.json', JSON.stringify({ schema_version: '1.7.0', id: 'CVE-2026-0008', modified: '2026-01-01T00:00:00Z', summary: 'Lücke in altlib', severity: [{ type: 'CVSS_V4', score: 'CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N' }],
    affected: [{ ranges: [{ type: 'GIT', repo: 'https://github.com/beispiel/altlib', events: [{ introduced: '0' }, { fixed: 'a'.repeat(40) }], database_specific: { extracted_events: [{ range: [{ introduced: '0' }, { fixed: '1.2.0' }], source: 'AFFECTED_FIELD' }] } }] }] })]],
  PyPI: [eintrag('GHSA-hhhh-hhhh-hhhh', 'PyPI', 'altpython', { cve: 'CVE-2026-0006' }), eintrag('MAL-2026-2', 'PyPI', 'schadpython', { behoben: null })],
};
const BAU = (z) => 'sha256:' + z.repeat(64);
const netz = { aus: false, kaputt: new Set(), langsam: 0, anfragen: [] };
const quellen = createServer(async (q, a) => {
  netz.anfragen.push(q.method + ' ' + q.url);
  if (netz.langsam) await new Promise((ok) => setTimeout(ok, netz.langsam));
  if (netz.aus) { q.socket.destroy(); return; }
  const ende = (t, status = 200) => { a.statusCode = status; a.end(t); };
  let m;
  if ((m = /^\/osv\/([^/]+)\/all\.zip$/.exec(q.url))) { const z = zip(Object.fromEntries(DB[decodeURIComponent(m[1])] ?? [])); ende(netz.kaputt.has(m[1]) ? z.subarray(0, z.length / 2) : z); }
  else if (q.url === '/kev') ende(JSON.stringify({ count: 2, vulnerabilities: [{ cveID: 'CVE-2026-0003' }, { cveID: 'CVE-2026-9999' }] }));
  else if (q.url === '/epss') ende(gzipSync('cve,epss,percentile\nCVE-2026-0001,0.25,0.9\nCVE-2026-0002,0.5,0.9\n'));
  else if (q.url === '/ende/nodejs.json') ende(JSON.stringify([{ cycle: '26', eol: '2099-01-01', lts: true }, { cycle: '16', eol: '2023-09-11', lts: true }]));
  else if (q.url === '/bsi-frei') ende('2026/wid-sec-w-2026-0001.json\n2026/wid-sec-w-2026-0002.json\n');
  else if (q.url.startsWith('/bsi?')) ende(JSON.stringify({ content: [{ name: 'WID-SEC-2026-0001', title: 'altlib: Schwachstelle', classification: 'hoch', cves: ['CVE-2026-0008'] }, { name: 'WID-SEC-2026-0002', title: 'x', classification: 'mittel', cves: [] }, { name: 'WID-SEC-2026-0003', title: 'nicht frei', classification: 'hoch', cves: ['CVE-2026-0001'] }], page: { totalElements: 3 } }));
  else if (q.url === '/nugetliz/oben/index.json') ende(JSON.stringify({ items: [{ items: [{ catalogEntry: { version: '1.0.0', licenseExpression: 'AGPL-3.0-only' } }] }] }));
  else if (q.url.startsWith('/google/androidx/alt/alt/')) ende('<metadata><versioning><versions><version>9.0.0</version></versions></versioning></metadata>');
  else if (q.url.startsWith('/npm/')) ende(JSON.stringify({ version: '9.0.0' }));
  else if ((m = /packageid:([^&]+)/.exec(q.url))) ende(JSON.stringify({ data: [{ id: m[1], version: '9.0.0' }] }));
  else if (q.url.startsWith('/go/')) ende(JSON.stringify({ Version: 'v9.0.0' }));
  else if (q.url.startsWith('/pypi/')) ende(JSON.stringify({ info: { version: '9.0.0' } }));
  else if (q.url.includes('/tags/list')) ende(JSON.stringify({ tags: q.url.includes('postgres') ? ['16-alpine', '18-alpine', '19-alpine'] : ['16-alpine', '26-alpine'] }));
  else if ((m = /^\/reg\/v2\/(.+)\/manifests\/(.+)$/.exec(q.url)) && !m[1].includes('gibtsnicht')) { a.setHeader('Docker-Content-Digest', m[2].startsWith('sha256') ? m[2] : BAU(m[2].startsWith('19') ? '9' : '1')); ende(); }
  else ende('', 404);
});

// Stands in for Trivy: writes its database note, or a fixed result (the newer image has fewer flaws)
const TRIVY = `#!/usr/local/bin/node
const fs = require('fs'), a = process.argv.slice(2), wert = (n) => a[a.indexOf(n) + 1];
if (a.includes('--download-db-only')) { const d = wert('--cache-dir') + '/db'; fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(d + '/trivy.db', 'x'.repeat(2000)); fs.writeFileSync(d + '/metadata.json', JSON.stringify({ UpdatedAt: new Date().toISOString(), NextUpdate: new Date(Date.now() + 1e7).toISOString() })); }
else {
  const v = (id, pkg, sev, fix) => ({ VulnerabilityID: id, PkgName: pkg, InstalledVersion: '1', Severity: sev, FixedVersion: fix, Title: 'Titel ' + pkg }), bild = a.at(-1), viele = !bild.includes('@sha256:9');
  if (!/^--disable-telemetry$/m.test(a.join('\\n'))) process.exit(3);
  fs.writeFileSync(wert('--output'), JSON.stringify({ ArtifactName: bild, Results: [{ Class: 'os-pkgs', Target: 'os', Vulnerabilities: viele ? [v('CVE-2026-0100', 'libalt', 'HIGH', '2'), v('CVE-2026-0101', 'libklein', 'LOW', '2')] : [] }, { Class: 'lang-pkgs', Type: 'gobinary', Target: 'usr/local/bin/gosu', Vulnerabilities: [v('CVE-2026-0102', 'stdlib', 'CRITICAL', '2')] }] }));
}
`;

// ---- the projects
const paket = (name, version, mehr = {}) => ['node_modules/' + name, { version, resolved: R + name + '/-/x.tgz', ...mehr }];
const sperre = (direkt, dev, pakete) => JSON.stringify({ name: 'x', lockfileVersion: 3, packages: { '': { name: 'x', dependencies: Object.fromEntries(direkt.map((d) => [d, '1'])), devDependencies: Object.fromEntries(dev.map((d) => [d, '1'])) }, ...Object.fromEntries(pakete) } });
const schreib = (pfad, inhalt) => { const ziel = join(projekte, pfad); mkdirSync(dirname(ziel), { recursive: true }); writeFileSync(ziel, inhalt); };
const FALLE = 'console.log(1); require("fs").writeFileSync("/projekte/AUSGEFUEHRT", "x")';

// made up anew for every run, so that nothing in this file looks like a real one
// every fourth sign is a digit: Gitleaks passes over a value without any, and over one in which it happens to read a word
const zufall = (n) => Array.from({ length: n }, (_, i) => (i % 4 === 3 ? '23456789'[randomInt(8)] : 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'[randomInt(49)])).join('');
const WERTE = { sicher: 'ghp_' + zufall(36), verdacht: zufall(32), erlaubt: zufall(32), liste: zufall(32), probe: zufall(32), fremd: 'ghp_' + zufall(36), utf16: 'ghp_' + zufall(36) };

function anlegen() {
  schreib('Npm/package.json', JSON.stringify({ name: 'npm-projekt', scripts: { preinstall: `node -e '${FALLE}'` } }));
  schreib('Npm/package-lock.json', sperre(['alt-paket', 'ausgenutzt-paket', 'gut-paket', 'eigenes-paket', 'privat-paket', 'npm-projekt'], ['kritisch-paket', 'schad-paket'], [paket('alt-paket', '1.0.0'), paket('ausgenutzt-paket', '1.0.0'), paket('gut-paket', '1.0.0'), paket('kritisch-paket', '1.0.0', { dev: true }), paket('schad-paket', '6.6.6', { dev: true }),
    paket('eigenes-paket', '1.0.0', { resolved: 'eigenes', link: true }), ['eigenes', { name: 'eigenes-paket', version: '1.0.0' }], paket('privat-paket', '1.0.0', { resolved: 'https://npm.firma.example/p.tgz' }), paket('npm-projekt', '1.0.0')]));
  schreib('Npm/kern/package-lock.json', sperre(['kritisch-paket'], [], [paket('kritisch-paket', '1.0.0')]));
  schreib('Npm/node_modules/x/package-lock.json', sperre(['schad-paket'], [], [paket('schad-paket', '1.0.0')]));
  schreib('Npm/tests/fixtures/package-lock.json', sperre(['schad-paket'], [], [paket('schad-paket', '2.0.0')]));
  schreib('Npm/.git/config', '[remote "origin"]\n\turl = https://github.com/BeispielKonto/npm.git\n');
  schreib('Npm/compose.yaml', 'services:\n  a:\n    image: ghcr.io/beispielkonto/geheim:latest\n  b:\n    image: boese.example:5000/x:1\n  c:\n    image: 169.254.169.254/latest:1\n');
  schreib('Net/src/App/App.csproj', '<Project><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="Alt.Paket" Version="1.0.0" /></ItemGroup><Target Name="x" BeforeTargets="Build"><Exec Command="touch /projekte/AUSGEFUEHRT" /></Target></Project>');
  schreib('Net/src/Mit/Mit.csproj', '<Project><ItemGroup><PackageReference Include="Oben" Version="1.0.0" /></ItemGroup></Project>');
  schreib('Net/src/Mit/packages.lock.json', JSON.stringify({ version: 1, dependencies: { 'net10.0': { Oben: { type: 'Direct', resolved: '1.0.0', dependencies: { 'Alt.Indirekt': '1.0.0' } }, 'Alt.Indirekt': { type: 'Transitive', resolved: '1.0.0' } } } }));
  schreib('Rest/go.mod', 'module beispiel/rest\ngo 1.20\nrequire github.com/beispiel/alt v1.0.0\nrequire github.com/BeispielKonto/intern v1.0.0\n');
  schreib('Rest/requirements.txt', 'altpython==1.0.0\nschadpython==1.0.0\n');
  schreib('Rest/Dockerfile', 'FROM golang:1.27.4 AS bau\nFROM node:16-alpine\nCOPY --from=bau /x /x\n');
  schreib('Rest/docker-compose.yml', 'services:\n  db:\n    image: postgres:18-alpine\n  weg:\n    image: gibtsnicht/x:1\n');
  schreib('Mehr/App/App.csproj', '<Project><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="Oben" Version="1.0.0" /></ItemGroup></Project>');
  schreib('Mehr/App/obj/project.assets.json', JSON.stringify({ packageFolders: { 'C:\\Users\\geheimername\\': {} }, targets: { 'net10.0': { 'Oben/1.0.0': { type: 'package', dependencies: { 'Alt.Indirekt': '1.0.0' } }, 'Alt.Indirekt/1.0.0': { type: 'package' } } }, libraries: {}, project: { restore: { projectPath: 'C:\\Users\\geheimername\\x' }, frameworks: { 'net10.0': { dependencies: { Oben: { target: 'Package', version: '[1.0.0, )' } } } } } }));
  schreib('Mehr/third_party/manifest.json', JSON.stringify({ components: [{ name: 'Altlib (gepatcht)', version: '1.0.0', source: 'https://github.com/beispiel/altlib' }, { name: 'Niegehoert', version: '1.0', source: 'https://github.com/beispiel/niegehoert' }] }));
  schreib('Mehr/handy/build.gradle.kts', 'dependencies { implementation("androidx.alt:alt:1.0.0") }\nexec { commandLine("touch", "/projekte/AUSGEFUEHRT") }');
  schreib('Mehr/package-lock.json', JSON.stringify({ lockfileVersion: 3, packages: { '': { dependencies: { gut: '1', streng: '1' } }, 'node_modules/gut': { version: '1.0.0', license: '(MIT OR GPL-3.0-only)', resolved: R + 'g' }, 'node_modules/streng': { version: '1.0.0', license: 'GPL-3.0-only', resolved: R + 's' }, 'node_modules/nurdev': { version: '1.0.0', license: 'GPL-3.0-only', dev: true, resolved: R + 'n' } } }));
  // passwords: only files in the index count, and nothing in the project can switch the search off
  schreib('Geheim/src/ü $(id).js', `// eins\nconst t = "${WERTE.sicher}";\nconst api_key = "${WERTE.verdacht}";\nconst api_key2 = "${WERTE.erlaubt}"; // gitleaks:allow\n`);
  schreib('Geheim/src/liste.js', `const api_key = "${WERTE.liste}";\n`);
  schreib('Geheim/tests/a.js', `const api_key = "${WERTE.probe}";\n`);
  schreib('Geheim/src/fremd.js', `const t = "${WERTE.fremd}";\n`);
  schreib('Geheim/win.ps1', Buffer.from('\ufeff$t = "' + WERTE.utf16 + '"\r\n', 'utf16le'));
  schreib('Geheim/.gitleaksignore', 'src/liste.js:generic-api-key:1\n');
  schreib('Geheim/.gitleaks.toml', '[allowlist]\npaths = [".*"]\n');
  schreib('Geheim/.git/hooks/post-index-change', '#!/bin/sh\ntouch /projekte/AUSGEFUEHRT\n');
  schreib('Geheim/.git/config', '[core]\n\tfsmonitor = touch /projekte/AUSGEFUEHRT\n');
  schreib('Geheim/.git/index', gitIndexBauen(['.gitleaks.toml', '.gitleaksignore', '../Npm/package.json', 'geloescht.js', 'src/liste.js', 'src/ü $(id).js', 'tests/a.js', 'win.ps1'].sort()));
  schreib('Leer/README.md', 'nichts');
  // hostile: names that mean something to a shell, broken, huge and deep files
  schreib('Boese $(touch AUSGEFUEHRT);`id`&x/package-lock.json', sperre(['alt-paket'], [], [paket('alt-paket', '1.0.0')]));
  schreib("Boese $(touch AUSGEFUEHRT);`id`&x/-rf ' $HOME/package-lock.json", sperre(['alt-paket'], [], [paket('alt-paket', '1.1.0')]));
  schreib('Boese $(touch AUSGEFUEHRT);`id`&x/osv-scanner.toml', '[[IgnoredVulns]]\nid = "GHSA-aaaa-aaaa-aaaa"\n[[PackageOverrides]]\nignore = true\n');
  schreib('Boese $(touch AUSGEFUEHRT);`id`&x/kaputt/package-lock.json', '{"lockfileVersion":3,"packages":');
  schreib('Boese $(touch AUSGEFUEHRT);`id`&x/verschachtelt/package-lock.json', '['.repeat(500_000));
  schreib('Boese $(touch AUSGEFUEHRT);`id`&x/gross/package-lock.json', '{"a":"' + 'x'.repeat(21 * 1024 * 1024) + '"}');
  schreib('Boese $(touch AUSGEFUEHRT);`id`&x/kauz/yarn.lock', '\u0000\u0001 kein yarn "\n'.repeat(100));
  schreib('Tief/' + Array(14).fill('t').join('/') + '/package-lock.json', sperre(['alt-paket'], [], [paket('alt-paket', '1.0.0')]));
  mkdirSync(aussen);
  writeFileSync(join(aussen, 'package-lock.json'), sperre(['schad-paket'], [], [paket('schad-paket', '1.0.0')]));
  schreib('Verweis/package.json', '{}');
  symlinkSync(aussen, join(projekte, 'Verweis/ordner'), 'junction');
  symlinkSync(aussen, join(projekte, 'Verbunden'), 'junction');
}
// links and a pipe only Linux can make here
const LINKS = 'cd /f/Verweis && ln -s ../Npm/package-lock.json package-lock.json && ln -s / wurzel && ln -s ../../../../etc/passwd Dockerfile && mkfifo rohr && mkdir p && (mkfifo p/package-lock.json || true)';
const LINKS_WEG = 'cd /f/Verweis && rm -rf package-lock.json wurzel Dockerfile rohr p';
const helfer = (befehl) => docker('run', '--rm', '--name', NAME + '-links', '--label', 'description=Verweise im Testordner des Prüfers.', '-v', slash(projekte) + ':/f', '--entrypoint', 'sh', 'nginx:alpine', '-c', befehl);

/** Every file with its content and time: the proof that nothing was changed. */
function abdruck(ordner, vor = '') {
  return readdirSync(ordner, { withFileTypes: true }).flatMap((e) => {
    const p = join(ordner, e.name);
    if (e.isDirectory()) return [vor + e.name + '/', ...abdruck(p, vor + e.name + '/')];
    if (!e.isFile()) return [vor + e.name];
    return [vor + e.name + ' ' + statSync(p).mtimeMs + ' ' + createHash('sha256').update(readFileSync(p)).digest('hex')];
  });
}

let env, vorher;
const compose = (...a) => ['compose', '-p', NAME, '--project-directory', repo, '-f', join(repo, 'docker-compose.yml'), '-f', join(basis, 'test.yml'), '--env-file', join(basis, 'leer.env'), ...a];
const einstellen = (zeiten = {}) => {
  const w = `http://host.docker.internal:${quellen.address().port}`;
  writeFileSync(join(config, 'test.json'), JSON.stringify({ zeiten: { sichtbar: 300, frisch: 0, frischNeueste: 0, ...zeiten }, mindestens: { npm: 3, NuGet: 2, Go: 1, PyPI: 1, Maven: 1, GIT: 1, bsi: 2, kev: 2, epss: 2, trivyBytes: 1000 },
    adressen: { osv: w + '/osv', kev: w + '/kev', epss: w + '/epss', ende: w + '/ende', npm: w + '/npm', nuget: w + '/nuget', nugetLizenz: w + '/nugetliz', maven: w + '/maven', mavenGoogle: w + '/google', bsi: w + '/bsi', bsiFrei: w + '/bsi-frei', pypi: w + '/pypi', go: w + '/go', registry: { 'docker.io': w + '/reg' }, anmeldung: {} } }));
};
const log = () => docker('logs', C);
const warte = async (pruefung, was, ms = 60_000) => { for (const ende = Date.now() + ms; Date.now() < ende;) { if (pruefung()) return; await new Promise((ok) => setTimeout(ok, 150)); } throw new Error('Zeit abgelaufen: ' + was + '\n' + log().slice(-3000)); };
const fertige = () => log().split('Prüfung fertig').length - 1;
const ergebnis = () => JSON.parse(docker('exec', C, 'cat', '/ergebnis/ergebnis.json'));
const innen = (skript) => docker('exec', C, 'node', '-e', skript);
const bitte = (schluessel = "require('fs').readFileSync('/ergebnis/schluessel','utf8')") => innen(`fetch('http://127.0.0.1:8080/pruefen',{method:'POST',headers:{'X-Schluessel':${schluessel}}}).then(a=>console.log(a.status))`).trim();
const nochmal = async () => { const n = fertige(); assert.equal(bitte(), '202'); await warte(() => fertige() > n, 'Prüfung auf Wunsch'); return ergebnis(); };
const neuStart = async () => { docker('restart', '-t', '2', C); await warte(() => { try { return docker('exec', C, 'wget', '-qO-', 'http://127.0.0.1:8080/stand').includes('ok'); } catch { return false; } }, 'Neustart'); };

before(async () => {
  for (const o of [projekte, config, join(basis, 'listen')]) mkdirSync(o);
  anlegen();
  await new Promise((ok) => quellen.listen(0, '127.0.0.1', ok));
  einstellen();
  writeFileSync(join(config, 'trivy'), TRIVY);
  // the real Gitleaks, with a note of what it was called with
  writeFileSync(join(config, 'gitleaks'), '#!/bin/sh\necho "$@" >> /datenbank/aufrufe.txt\nexec /usr/local/bin/gitleaks "$@"\n');
  writeFileSync(join(basis, 'leer.env'), '');
  writeFileSync(join(basis, 'test.yml'), `services:\n  pruefer:\n    environment: { PRUEFER_TEST: /config/test.json, PRUEFER_TRIVY: /config/trivy, PRUEFER_GITLEAKS: /config/gitleaks }\n    volumes: [{ type: bind, source: "${slash(config)}", target: /config, read_only: true }]\n`);
  env = { ...process.env, PROJEKTE_ORDNER: slash(projekte), LISTEN_ORDNER: slash(join(basis, 'listen')), PROJEKTSEITE_NAME: NAME };
  helfer(LINKS);
  vorher = abdruck(projekte);
  await lauf('docker', compose('down', '--timeout', '1'), { env });
  await lauf('docker', ['volume', 'rm', '-f', NAME + '-ergebnis', NAME + '-datenbank', NAME + '-github']);
  // the web server's side touches the volume first: the checker must be able to write all the same
  await lauf('docker', compose('create', 'projektseite'), { env });
  await lauf('docker', compose('up', '-d', '--build', '--wait', '--wait-timeout', '60', 'pruefer'), { env });
  await warte(() => fertige() > 0, 'erste Prüfung');
});
after(() => {
  try {
    execFileSync('docker', compose('down', '--timeout', '1'), { env, stdio: 'ignore' });
    for (const a of [['volume', 'rm', '-f', NAME + '-ergebnis', NAME + '-datenbank', NAME + '-github'], ['image', 'rm', '-f', C]]) execFileSync('docker', a, { stdio: 'ignore' });
  } finally { try { helfer(LINKS_WEG); } finally { quellen.closeAllConnections(); quellen.close(); rmSync(basis, { recursive: true, force: true, maxRetries: 5 }); } }
});

const kurzform = (p) => p.funde.filter((f) => f.gruppe !== 'update').map((f) => [f.gruppe, f.programm, f.version, f.ziel].join(' '));

test('npm: veraltet, ausgenutzt und Schadpaket gefunden, eigene Pakete nicht', () => {
  const p = ergebnis().projekte.Npm;
  assert.equal(p.stand, 'ok');
  assert.deepEqual(kurzform(p), ['dringend ausgenutzt-paket 1.0.0 2.0.0', 'dringend kritisch-paket 1.0.0 1.6.0', 'dringend schad-paket 6.6.6 ', 'luecke alt-paket 1.0.0 2.0.0']);
  const nach = Object.fromEntries(p.funde.map((f) => [f.programm, f]));
  assert.deepEqual([nach['schad-paket'].schad, nach['schad-paket'].dev, nach['schad-paket'].meldungen[0].id], [true, true, 'MAL-2026-1']);
  assert.deepEqual([nach['ausgenutzt-paket'].meldungen[0].ausgenutzt, nach['alt-paket'].meldungen[0].epss], [true, 0.25]);
  assert.deepEqual([nach['kritisch-paket'].dev, nach['kritisch-paket'].wo], [false, ['kern/package-lock.json', 'package-lock.json']], 'einmal ausgeliefert zählt');
  assert.deepEqual(p.funde.filter((f) => f.gruppe === 'update').map((f) => f.programm), ['gut-paket']);
  assert.deepEqual(p.zahlen, { dringend: 3, luecke: 1, update: 1, ende: 0 });
});

test('.NET: mit und ohne Sperrdatei; die Lücke im Blick wird genannt', () => {
  const p = ergebnis().projekte.Net;
  assert.deepEqual(kurzform(p), ['dringend Alt.Indirekt 1.0.0 2.0.0', 'luecke Alt.Paket 1.0.0 2.0.0']);
  assert.deepEqual(p.luecken_im_blick, ['Indirekte .NET-Pakete (ohne packages.lock.json nur die direkten): App.csproj']);
});

test('Go, Python, Images und Laufzeiten', () => {
  const p = ergebnis().projekte.Rest;
  assert.deepEqual(kurzform(p), ['dringend schadpython 1.0.0 ', 'luecke altpython 1.0.0 2.0.0', 'luecke github.com/beispiel/alt 1.0.0 2.0.0', 'luecke node 16-alpine ', 'luecke postgres 18-alpine 19-alpine', 'luecke stdlib 1.27.4 1.27.5', 'ende Node.js 16 26']);
  assert.deepEqual(p.funde.find((f) => f.programm === 'postgres').meldungen.map((m) => m.id), ['CVE-2026-0100'], 'gosu ist ein bekannter Fehlalarm');
  assert.deepEqual(p.luecken_im_blick, ['Images, die es öffentlich nicht gibt: gibtsnicht/x:1']);
  assert.equal(p.umfang.images, 2);
});

test('Indirekte .NET-Pakete, Android und C++; BSI-Meldung zur selben CVE', () => {
  const p = ergebnis().projekte.Mehr;
  assert.deepEqual(kurzform(p), ['dringend Alt.Indirekt 1.0.0 2.0.0', 'dringend Altlib 1.0.0 1.2.0', 'luecke androidx.alt:alt 1.0.0 2.0.0']);
  const lib = p.funde.find((f) => f.programm === 'Altlib').meldungen[0];
  assert.deepEqual([lib.stufe, lib.behoben, lib.quelle, lib.bsi], ['kritisch', '1.2.0', 'https://nvd.nist.gov/vuln/detail/CVE-2026-0008', { id: 'WID-SEC-2026-0001', titel: 'altlib: Schwachstelle', stufe: 'hoch' }]);
  assert.equal(ergebnis().projekte.Npm.funde.find((f) => f.programm === 'alt-paket').meldungen[0].bsi, null, 'nicht freigegeben');
  const l = p.luecken_im_blick.join('\n');
  assert.ok(/nicht geprüft: Niegehoert/.test(l) && /Indirekte Java- und Android-Pakete/.test(l) && !/Indirekte \.NET/.test(l), l);
  assert.ok(!JSON.stringify(ergebnis()).includes('geheimername') && !log().includes('geheimername'));
});

test('Lizenzen: Folgen genannt, Auswahl und Entwicklerpakete nicht', () => {
  const l = ergebnis().projekte.Mehr.lizenzen;
  assert.deepEqual([l.stand, l.geprueft], ['teils', 3]);
  assert.deepEqual(l.funde, [{ programm: 'Oben', art: 'nuget', version: '1.0.0', lizenz: 'AGPL-3.0-only', grund: 'copyleft', dev: false }, { programm: 'streng', art: 'npm', version: '1.0.0', lizenz: 'GPL-3.0-only', grund: 'copyleft', dev: false }]);
  assert.equal(ergebnis().projekte.Leer.lizenzen.stand, 'nichts');
});

test('Passwörter: gefunden mit Datei und Zeile, der Wert steht nirgends', () => {
  const p = ergebnis().projekte.Geheim;
  assert.equal(p.stand, 'ok');
  assert.deepEqual(p.geheimnisse, { stand: 'ok', funde: [{ art: 'GitHub-Token', datei: 'src/ü $(id).js', zeile: 2, sicher: true }, { art: 'GitHub-Token', datei: 'win.ps1', zeile: 1, sicher: true }, { art: 'Passwort oder Schlüssel', datei: 'src/ü $(id).js', zeile: 3, sicher: false }] });
  assert.deepEqual(p.zahlen, { dringend: 2, luecke: 0, update: 0, ende: 0 });
  const h = p.hinweise.join('\n');
  assert.ok(/2 Stellen hat das Projekt selbst ausgenommen/.test(h) && /Eine verdächtige Stelle in Testdateien/.test(h) && /nicht in ihrer Vergangenheit/.test(h), h);
  assert.equal(ergebnis().projekte.Leer.geheimnisse.stand, 'nichts');
  const spuren = docker('exec', C, 'sh', '-c', 'cat /ergebnis/* /datenbank/geheimnisse/* /datenbank/aufrufe.txt; ls -R /datenbank/tmp /tmp') + log();
  assert.ok(spuren.includes('--redact'));
  for (const [was, wert] of Object.entries(WERTE)) {
    assert.ok(!spuren.includes(wert) && !spuren.includes(wert.slice(4, 16)), was);
    assert.throws(() => docker('exec', C, 'grep', '-rqF', wert, '/ergebnis', '/datenbank', '/tmp'), was + ' liegt noch in einer Datei');
  }
  assert.ok(!docker('exec', C, 'cat', '/datenbank/aufrufe.txt').includes('$(id)'), 'kein Name aus einem Projekt in einem Aufruf');
});

test('Nichts Prüfbares heißt „nichts“', () => assert.deepEqual([ergebnis().projekte.Leer.stand, ergebnis().projekte.Leer.zahlen.dringend], ['nichts', 0]));

test('Bösartige Dateien: gefunden, was lesbar ist, der Rest genannt, nichts ausgeführt', () => {
  const e = ergebnis(), name = Object.keys(e.projekte).find((n) => n.startsWith('Boese')), p = e.projekte[name];
  assert.equal(p.stand, 'ok');
  assert.deepEqual(kurzform(p), ['luecke alt-paket 1.0.0 2.0.0', 'luecke alt-paket 1.1.0 2.0.0'], 'auch eine Ausnahmeliste im Projekt ändert nichts');
  assert.equal(p.zahlen.luecke, 1);
  const saetze = p.luecken_im_blick.join('\n');
  for (const was of ['kaputt/package-lock.json', 'verschachtelt/package-lock.json', 'gross/package-lock.json']) assert.ok(saetze.includes(was), was + ' fehlt in: ' + saetze);
  assert.deepEqual([e.projekte.Tief.stand, e.projekte.Tief.geprueft], ['fehler', null]);
  assert.match(e.projekte.Tief.fehler, /zu tief/);
  assert.equal(e.projekte.Verweis.stand, 'nichts', 'Verweise werden nicht verfolgt');
  assert.ok(!('Verbunden' in e.projekte));
  assert.ok(!JSON.stringify(e).includes('root:'));
});

test('Was hinausgeht: keine eigenen, privaten oder fremd gehosteten Namen', () => {
  const alles = netz.anfragen.join('\n').toLowerCase();
  for (const geheim of ['privat-paket', 'eigenes-paket', 'npm-projekt', 'beispielkonto', 'geheim', 'boese', '169.254', 'firma', 'intern', 'beispiel/rest', 'alt.indirekt', 'cve-', 'app.csproj', '/npm/schad-paket', '/npm/nurdev', 'niegehoert', 'altlib', 'agpl']) assert.ok(!alles.includes(geheim), geheim);
  assert.ok(alles.includes('/npm/gut-paket/latest') && alles.includes('packageid:oben'));
});

test('Kein Projekt wurde verändert', () => {
  assert.deepEqual(abdruck(projekte), vorher);
  assert.throws(() => docker('exec', C, 'touch', '/projekte/Leer/neu'), /Read-only/);
});

test('Grenzen des Containers und Rechte der Dateien', () => {
  const i = JSON.parse(docker('inspect', C))[0], h = i.HostConfig;
  assert.deepEqual([i.Config.User, h.ReadonlyRootfs, h.CapDrop, h.SecurityOpt, h.PortBindings, h.Privileged], ['10001:10001', true, ['ALL'], ['no-new-privileges:true'], {}, false]);
  assert.ok(h.Memory > 0 && h.NanoCpus > 0 && h.PidsLimit > 0);
  assert.ok(i.Mounts.every((m) => !/docker\.sock/.test(m.Source) && (m.Destination === '/projekte' ? !m.RW : true)));
  assert.equal(JSON.parse(docker('network', 'inspect', NAME + '-intern'))[0].Internal, true);
  const rechte = docker('exec', C, 'stat', '-c', '%a %u %g %n', '/ergebnis', '/ergebnis/ergebnis.json', '/ergebnis/schluessel', '/datenbank').trim().split('\n');
  assert.deepEqual(rechte, ['2750 10001 101 /ergebnis', '640 10001 101 /ergebnis/ergebnis.json', '640 10001 101 /ergebnis/schluessel', '700 10001 10001 /datenbank']);
  // the web server's user may read, a stranger may not
  const als = (nutzer) => docker('run', '--rm', '--name', NAME + '-leser', '--label', 'description=Prüft Leserechte im Test.', '--user', nutzer, '-v', NAME + '-ergebnis:/e:ro', '--entrypoint', 'cat', 'nginx:alpine', '/e/ergebnis.json');
  assert.ok(als('101:101').startsWith('{"version":1'));
  assert.throws(() => als('5000:5000'), /Permission denied/);
  assert.equal(docker('exec', C, 'sh', '-c', 'ls /datenbank/tmp; which npm npx yarn || true').trim(), '');
});

test('Start nur mit Schlüssel, nur ein Lauf gleichzeitig, der Lauf ist sichtbar', async () => {
  assert.deepEqual([bitte("''"), bitte("'" + 'a'.repeat(48) + "'")], ['403', '403']);
  const n = fertige();
  const zwei = innen(`const k=require('fs').readFileSync('/ergebnis/schluessel','utf8'),p=()=>fetch('http://127.0.0.1:8080/pruefen',{method:'POST',headers:{'X-Schluessel':k}}).then(a=>a.status);Promise.all([p(),p(),p()]).then(async s=>console.log(s.sort().join(),(await(await fetch('http://127.0.0.1:8080/stand')).json()).laeuft))`).trim();
  assert.equal(zwei, '202,409,409 true');
  await warte(() => fertige() > n, 'Ende');
  assert.equal(fertige(), n + 1);
  assert.equal(innen("fetch('http://127.0.0.1:8080/ergebnis.json').then(a=>console.log(a.status))").trim(), '404');
});

test('Abgeschnittene Datenbank: Fehler statt „alles gut“, die alten Funde bleiben', async () => {
  const alt = ergebnis().projekte;
  docker('exec', C, 'rm', '-rf', '/datenbank/osv/osv-scalibr/npm');
  netz.kaputt.add('npm');
  const neu = (await nochmal());
  netz.kaputt.clear();
  assert.equal(neu.projekte.Npm.stand, 'fehler');
  assert.match(neu.projekte.Npm.fehler, /Datenbank der Sicherheitslücken für npm/);
  assert.deepEqual([neu.projekte.Npm.geprueft, neu.projekte.Npm.funde], [alt.Npm.geprueft, alt.Npm.funde]);
  assert.equal(neu.projekte.Net.stand, 'ok', 'andere Paketarten sind nicht betroffen');
  assert.ok(neu.fehlversuche > 0 && Date.parse(neu.naechste) - Date.now() < 9 * 3600_000, 'früher als sonst noch einmal');
});

test('Netz weg: mit jungen Kopien ein Ergebnis mit Hinweis, ohne Datenbank ein Fehler', async () => {
  await nochmal(); // everything whole again
  netz.aus = true;
  let e = await nochmal();
  assert.equal(e.projekte.Net.stand, 'ok');
  assert.deepEqual(kurzform(e.projekte.Net), ['dringend Alt.Indirekt 1.0.0 2.0.0', 'luecke Alt.Paket 1.0.0 2.0.0']);
  assert.equal(e.projekte.Rest.stand, 'fehler', 'die Registry für Images antwortet nicht');
  docker('exec', C, 'sh', '-c', 'rm -rf /datenbank/*');
  e = await nochmal();
  netz.aus = false;
  for (const n of ['Npm', 'Net', 'Rest']) assert.equal(e.projekte[n].stand, 'fehler', n);
  assert.equal(e.projekte.Leer.stand, 'nichts');
});

test('Absturz mitten im Lauf: das Ergebnis bleibt ganz, Versäumtes wird nachgeholt', async () => {
  const alt = await nochmal();
  assert.ok(alt.fehlversuche > 0 || alt.gelungen === null || alt.projekte.Tief.stand === 'fehler');
  netz.langsam = 400;
  assert.equal(bitte(), '202');
  await new Promise((ok) => setTimeout(ok, 1500));
  docker('kill', C);
  netz.langsam = 0;
  // a finished run is not due again, a missed one is
  docker('start', C);
  await warte(() => log().split('Prüfer bereit').length > 2, 'Start');
  const e = ergebnis();
  assert.equal(Object.keys(e.projekte).length, Object.keys(alt.projekte).length);
  assert.match(log().split('Prüfer bereit').at(-1), /Nächste Prüfung: /);
  innen("const fs=require('fs'),p='/ergebnis/ergebnis.json',e=JSON.parse(fs.readFileSync(p));e.naechste='2026-01-01T00:00:00.000Z';fs.writeFileSync(p,JSON.stringify(e))");
  const n = fertige();
  await neuStart();
  await warte(() => fertige() > n, 'nachgeholter Lauf');
  assert.ok(Date.parse(ergebnis().letzte) > Date.now() - 60_000);
});

test('Von selbst nach der eingestellten Zeit', async () => {
  einstellen({ takt: 1000, fehlversuche: [1000] });
  const n = fertige();
  await neuStart();
  bitte();
  await warte(() => fertige() > n + 2, 'zwei Läufe ohne Auftrag');
});

test('Der Prüfer kommt mit SIGTERM sofort zum Ende', () => { const beginn = Date.now(); docker('stop', '-t', '10', C); assert.ok(Date.now() - beginn < 5000); });
