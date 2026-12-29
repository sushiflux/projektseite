// What the web server does for the settings: the page, the way to the service, projects that lie on GitHub only, and a missing folder.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GEHEIM, hole, starten } from './umgebung.js';

const PORT = 18489, ZEIT = '2026-01-02T03:04:05.000Z', SVG = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
let u;
before(async () => {
  u = await starten('k', PORT);
  await u.github({
    'Fern/CHANGELOG.md': '# Deutsch\n## v3.0\n- Von GitHub\n', 'Fern/intern/mockups/index.html': '<!doctype html><title>Fern</title>', 'Fern/intern/mockups/bild.png': 'png', 'Fern/branding/logo.svg': SVG,
    'Fern/.git/config': GEHEIM, 'Fern/geheim.txt': GEHEIM, 'alpha/CHANGELOG.md': '# Deutsch\n## v9.9\n- ' + GEHEIM + '\n', '.eingang/x/CHANGELOG.md': GEHEIM,
    '.herkunft.json': JSON.stringify({ Fern: { quelle: 'github', stand: ZEIT, geprueft: ZEIT, liste: null, fehler: null }, alpha: { quelle: 'github', stand: ZEIT, geprueft: ZEIT, liste: null, fehler: GEHEIM }, Alpha: { quelle: 'github', stand: ZEIT, geprueft: ZEIT, liste: null, fehler: GEHEIM } }),
    '../daten/github.json': GEHEIM,
  });
});
after(() => u && u.beenden());

test('Die Seite gibt es, auch wenn der Dienst dahinter nicht läuft; der sagt es als JSON', async () => {
  assert.equal((await hole(PORT, '/einstellungen/')).status, 200);
  const um = await hole(PORT, '/einstellungen?a=1');
  assert.deepEqual([um.status, um.headers.location], [301, '/einstellungen/?a=1']);
  for (const [weg, o] of [['', {}], ['/ordner/waehlen', { method: 'POST', headers: { Origin: 'http://projekte', 'Content-Type': 'application/json' }, body: '{}' }]]) {
    const a = await hole(PORT, '/_api/einstellungen' + weg, o), j = JSON.parse(a.text);
    assert.deepEqual([a.status, j.fehler, a.headers['cache-control']], [503, 'dienst', 'no-store']);
    assert.match(j.text, /\.\\projektseite\.ps1 start$/);
    assert.match(a.headers['content-security-policy'], /default-src 'none'.*frame-ancestors 'none'.*sandbox/);
  }
  assert.equal((await hole(PORT, '/_api/einstellungen', { headers: { Host: 'boese.example' } })).status, 421, 'nur unter dem eigenen Namen');
});

test('Projekte nur von GitHub stehen neben den Ordnern; ein Ordner am PC gilt immer', async () => {
  const a = await hole(PORT, '/_api/projekte'), p = Object.fromEntries(JSON.parse(a.text).projekte.map((x) => [x.ordner, x]));
  assert.deepEqual(p.Fern.herkunft, { quelle: 'github', stand: ZEIT, geprueft: ZEIT, fehler: null });
  assert.equal(p.Alpha.herkunft, null);
  assert.ok(!p.alpha && !a.text.includes(GEHEIM) && !a.text.includes('v9.9'));
  assert.match((await hole(PORT, '/_api/changelog/fern')).text, /Von GitHub/);
  assert.doesNotMatch((await hole(PORT, '/_api/changelog/alpha')).text, /v9\.9/);
  assert.match((await hole(PORT, '/fern/mockups/')).text, /<title>Fern/);
  const bild = await hole(PORT, '/fern/mockups/bild.png');
  assert.deepEqual([bild.status, bild.text], [200, 'png']);
  assert.match(bild.headers['content-security-policy'], /connect-src 'none'.*sandbox allow-scripts/, 'dieselbe Regel wie für Mockups vom PC');
  assert.deepEqual([(await hole(PORT, p.Fern.marke.logo.hell)).text], [SVG]);
  assert.match((await hole(PORT, p.Fern.marke.logo.hell)).headers['content-security-policy'], /form-action 'none'.*sandbox$/);
  for (const weg of ['/fern/geheim.txt', '/fern/.git/config', '/fern/mockups/../../geheim.txt', '/fern/mockups/%2e%2e%2f%2e%2e%2f%2e%2e%2f%2e%2e%2fdaten%2fgithub.json', '/_github/_datei/Fern/intern/mockups/bild.png', '/_github/_datei/../../daten/github.json', '/_github/', '/.eingang/changelog/', '/github/daten/github.json']) {
    const b = await hole(PORT, weg);
    assert.ok([400, 404].includes(b.status) && !b.text.includes(GEHEIM), weg + ' ' + b.status);
  }
});

test('Fehlt der Projekte-Ordner, sagt die Übersicht es, und die Einstellungen gehen', async () => {
  const marke = join(u.ordner.projekte, '.ordner-fehlt');
  writeFileSync(marke, '');
  try {
    for (const weg of ['/_api/projekte', '/_api/sicherheit']) { const a = await hole(PORT, weg); assert.deepEqual([a.status, JSON.parse(a.text).fehler], [503, 'ordner_fehlt'], weg); }
    for (const weg of ['/', '/einstellungen/', '/_api/status']) assert.equal((await hole(PORT, weg)).status, 200, weg);
  } finally { rmSync(marke); }
  assert.equal((await hole(PORT, '/_api/projekte')).status, 200);
});
