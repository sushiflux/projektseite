import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gruppeVon, meldungenVon, quelleVon, sortiert, zahlen, fund, kurz } from '../../pruefer/src/funde.mjs';
import { laufzeitVonDotnet, laufzeitVonImage, laufzeitVonNpm, unterstuetzung } from '../../pruefer/src/neueste.mjs';
import { image } from '../../pruefer/src/lesen/docker.mjs';
import { zaehlt } from '../../pruefer/src/projekt.mjs';
import { neuererTag } from '../../pruefer/src/registry.mjs';
import { auswerten } from '../../pruefer/src/trivy.mjs';
import { hoechste, istVorab, reparatur, vergleich } from '../../pruefer/src/versionen.mjs';

const DR = { ausgenutzt: (c) => c === 'CVE-2020-0001', epss: (c) => (c === 'CVE-2020-0001' ? 0.9 : null) };

test('Versionen vergleichen', () => {
  const reihe = ['0.9', '1.0.0-alpha', '1.0.0-alpha.2', '1.0.0-alpha.10', '1.0.0-beta', '1.0.0-rc2', '1.0.0-rc10', '1.0.0', '1.0.0.post1', '1.0.1', 'v1.2.0', '1.10.0', '4.17.3.1'];
  for (let i = 1; i < reihe.length; i++) { assert.ok(vergleich(reihe[i - 1], reihe[i]) < 0, reihe[i - 1] + ' < ' + reihe[i]); assert.ok(vergleich(reihe[i], reihe[i - 1]) > 0); }
  assert.equal(vergleich('1.0', 'v1.0.0+bau'), 0);
  assert.deepEqual(['1.0', '1.0-rc1', '2.0.0b1', 'abc', '1.0.post2', '0.0.0-20190825152654-46b345b51c96'].map(istVorab), [false, true, true, true, false, true]);
  assert.equal(hoechste(['1.9', '1.10', '1.2']), '1.10');
});

test('Reparierte Version aus den Bereichen, nur für das richtige Paket', () => {
  const e = { affected: [{ package: { name: 'andere' }, ranges: [{ events: [{ introduced: '0' }, { fixed: '9.9.9' }] }] }, { package: { name: 'x' }, ranges: [{ type: 'GIT', events: [{ introduced: '0' }, { fixed: 'abc' }] }, { events: [{ introduced: '0' }, { fixed: '1.2.0' }, { introduced: '2.0.0' }, { fixed: '2.0.5' }] }] }] };
  assert.deepEqual(['1.0.0', '1.2.0', '2.0.1', '3.0.0'].map((v) => reparatur(e, 'X', v)), ['1.2.0', null, '2.0.5', null]);
  assert.equal(reparatur({ affected: [{ package: { name: 'x' }, ranges: [{ events: [{ introduced: '0' }, { last_affected: '2.0.0' }] }] }] }, 'x', '1.0.0'), null);
  assert.equal(reparatur({}, 'x', '1'), null);
});

const paket = (eintraege, gruppen) => ({ name: 'x', version: '1.0.0', eintraege, gruppen });
const eintrag = (id, mehr = {}) => ({ id, summary: 'Titel ' + id, affected: [{ package: { name: 'x' }, ranges: [{ events: [{ introduced: '0' }, { fixed: '1.1.0' }] }] }], ...mehr });

test('Meldungen: mehrere Einträge zu einer Lücke werden eine, mit Stufe, Ausnutzung und Quelle', () => {
  const [a, b, c] = meldungenVon(paket([eintrag('GO-2020-1'), eintrag('GHSA-aaaa-bbbb-cccc', { database_specific: { severity: 'MODERATE' } }), eintrag('PYSEC-2020-1'), eintrag('MAL-2020-1')],
    [{ ids: ['GO-2020-1', 'GHSA-aaaa-bbbb-cccc'], aliases: ['CVE-2020-0002', 'CVE-2020-0001'], max_severity: '9.9' }, { ids: ['PYSEC-2020-1'], aliases: [], max_severity: '7.5' }, { ids: ['MAL-2020-1'], aliases: [], max_severity: '' }]), DR);
  assert.deepEqual([a.id, a.cve, a.stufe, a.ausgenutzt, a.epss, a.behoben, a.quelle], ['GHSA-aaaa-bbbb-cccc', 'CVE-2020-0001', 'mittel', true, 0.9, '1.1.0', 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc']);
  assert.deepEqual([b.stufe, b.cve, b.quelle], ['hoch', null, 'https://osv.dev/vulnerability/PYSEC-2020-1']);
  assert.deepEqual([c.schad, c.stufe], [true, 'kritisch']);
  assert.deepEqual(meldungenVon(paket([eintrag('GHSA-1', { withdrawn: '2020' })], [{ ids: ['GHSA-1'] }]), DR), [], 'zurückgezogen');
});

test('Quelle: nur aus der Kennung gebaut', () => {
  assert.equal(quelleVon('CVE-2020-0001'), 'https://nvd.nist.gov/vuln/detail/CVE-2020-0001');
  assert.equal(quelleVon('../x?y'), 'https://osv.dev/vulnerability/..%2Fx%3Fy');
});

test('Dringend: Schadpaket, ausgenutzt, kritisch mit Reparatur; nur fürs Entwickeln zählt „kritisch“ nicht', () => {
  const m = (mehr) => [{ schad: false, ausgenutzt: false, stufe: 'mittel', behoben: null, ...mehr }];
  const faelle = [[{ schad: true }, 'dringend', 'dringend'], [{ ausgenutzt: true }, 'dringend', 'dringend'], [{ stufe: 'kritisch', behoben: '2' }, 'dringend', 'luecke'], [{ stufe: 'kritisch' }, 'luecke', 'luecke'], [{ stufe: 'hoch', behoben: '2' }, 'luecke', 'luecke']];
  for (const [mehr, normal, dev] of faelle) assert.deepEqual([gruppeVon(m(mehr), false), gruppeVon(m(mehr), true)], [normal, dev], JSON.stringify(mehr));
});

test('Reihenfolge und Zahlen: jedes Programm zählt einmal in seiner höchsten Gruppe', () => {
  const f = (gruppe, programm, version) => fund({ gruppe, programm, art: 'npm', version, wo: ['b', 'a', 'a'] });
  const l = sortiert([f('update', 'a', '1'), f('luecke', 'b', '2'), f('dringend', 'b', '1'), f('ende', 'c', '1'), f('luecke', 'B2', '1')]);
  assert.deepEqual(l.map((x) => x.gruppe + x.programm), ['dringendb', 'lueckeb', 'lueckeB2', 'endec', 'updatea']);
  assert.deepEqual(zahlen(l), { dringend: 1, luecke: 1, update: 1, ende: 1 });
  assert.deepEqual(l[0].wo, ['a', 'b']);
  assert.equal(kurz('a\u202Eb\nc'), 'a b c');
});

test('Images: nur Ernstes mit Reparatur zählt, Fehlalarme und Gelöschtes nicht', () => {
  const v = (id, stufe, mehr = {}) => ({ VulnerabilityID: id, PkgName: 'p', InstalledVersion: '1.27.3', Severity: stufe, Title: 't', ...mehr });
  const e = auswerten({ Metadata: { OS: { Family: 'alpine', Name: '3.24', EOSL: true } }, Results: [
    { Class: 'os-pkgs', Target: 'x (alpine)', Vulnerabilities: [v('CVE-2026-0001', 'HIGH', { FixedVersion: '2' }), v('CVE-2026-0001', 'HIGH', { FixedVersion: '2', PkgName: 'q' }), v('CVE-2026-0002', 'CRITICAL'), v('CVE-2026-0003', 'MEDIUM', { FixedVersion: '2' }), v('CVE-2020-0001', 'LOW', { PkgName: 'linux-libc-dev' })] },
    { Class: 'lang-pkgs', Type: 'gobinary', Target: 'usr/local/bin/gosu', Vulnerabilities: [v('CVE-2026-0004', 'CRITICAL', { FixedVersion: '2' })] },
    { Class: 'lang-pkgs', Type: 'gobinary', Target: 'usr/bin/prog', Vulnerabilities: [v('CVE-2026-0005', 'CRITICAL', { FixedVersion: '1.26.12, 1.27.5' })] },
    { Class: 'lang-pkgs', Type: 'node-pkg', Target: 'Node.js', Vulnerabilities: [v('CVE-2026-0006', 'HIGH', { FixedVersion: '2', PkgPath: 'usr/local/lib/node_modules/npm/x/package.json' })] }] });
  assert.equal(e.vorbei, true);
  const ids = (n) => { const z = zaehlt(e, n, DR); return [z.meldungen.map((m) => m.id.slice(-1)).join(''), z.klein, z.aktualisiert]; };
  assert.deepEqual(ids({}), ['156', 2, 0]);
  assert.deepEqual(ids({ aktualisiert: true }), ['56', 1, 3]);
  assert.deepEqual(ids({ entfernt: ['/usr/local/lib/node_modules'] }), ['15', 2, 0]);
  assert.deepEqual(ids({ pfade: ['/usr/bin/prog'] }), ['5', 0, 0]);
  assert.deepEqual(ids({ pfade: ['/usr/bin/pro'] }), ['', 0, 0], 'halber Name ist ein anderer');
  assert.equal(zaehlt(e, {}, DR).meldungen[1].behoben, '1.27.5', 'die Reparatur der eigenen Linie');
});

test('Neuerer Tag: gleiche Bauart, keine Vorabversion', () => {
  const tags = ['17', '18', '19', '19-alpine', '20-rc1', '20beta1', '18.4', '20260101', 'latest', '19-alpine3.24'];
  assert.deepEqual([neuererTag('18', tags), neuererTag('18-alpine', tags), neuererTag('19', tags), neuererTag('latest', tags), neuererTag('18.3', tags), neuererTag(null, tags)], ['19', '19-alpine', null, null, '18.4', null]);
});

test('Laufzeiten und ihr Ende', async () => {
  assert.deepEqual(laufzeitVonImage(image('mcr.microsoft.com/dotnet/aspnet:10.0-alpine')), { produkt: 'dotnet', name: '.NET', version: '10.0' });
  assert.equal(laufzeitVonImage(image('nginx:alpine')), null);
  assert.deepEqual(['net10.0', 'net11.0-windows', 'netstandard2.0', 'net48'].map((z) => laufzeitVonDotnet(z)?.version ?? null), ['10', '11', null, null]);
  const tag = (n) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
  const frage = unterstuetzung({ e: { adressen: { ende: '' }, zeiten: { bald: 90 * 86400_000 } }, netz: { json: async () => [{ cycle: '12', eol: tag(700), lts: false }, { cycle: '11', eol: tag(600), lts: true }, { cycle: '10', eol: tag(89) }, { cycle: '9', eol: tag(-1) }, { cycle: '8', eol: true }, { cycle: '7', eol: false }] } });
  const s = async (version) => { const r = await frage({ produkt: 'x', version }); return r && [r.version, r.faellig, r.ziel]; };
  assert.deepEqual([await s('12.0'), await s('10.0.5'), await s('9'), await s('8'), await s('7'), await s('3')], [['12', false, null], ['10', true, '11'], ['9', true, '11'], ['8', true, '11'], ['7', false, '11'], null], 'nie zu einer älteren');
  const el = laufzeitVonNpm('electron', '10.3.1');
  assert.deepEqual([(await frage(el)).faellig, (await frage({ ...el, version: '9.1.0' })).faellig, laufzeitVonNpm('electron-builder', '1.0.0')], [false, true, null], 'Electron erst einen Monat vorher');
});
