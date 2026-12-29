// Logo and wordmark: chosen by name, sent under fixed addresses, and nothing else of the folder "branding".
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { GEHEIM, hole, starten } from './umgebung.js';

const PORT = 18486;
let u;
const svg = (t) => `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><!-- ${t} --><script>alert(1)</script></svg>`;
const png = (hoehe, t = '') => { const b = Buffer.alloc(33); Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(b); b.writeUInt32BE(hoehe, 16); b.writeUInt32BE(hoehe, 20); return Buffer.concat([b, Buffer.from(t)]); };

// project -> files of its folder "branding"
const PROJEKTE = {
  Thema: { 'icons/icon-128.png': png(128, 'i128'), 'icons/icon-256.png': png(256), 'icons/icon-64.png': png(64), 'wordmark/x-wordmark-light.svg': svg('w-hell'), 'wordmark/x-wordmark-dark.svg': svg('w-dunkel'), 'wordmark/x-wordmark-dark-small.svg': svg('klein'), 'source/logo-square.png': png(900) },
  Grund: { 'logo/logo-mark-dark-bg-512.png': png(512), 'logo/logo-mark-dark-bg.svg': svg('l-dunkel'), 'logo/logo-mark-light-bg.svg': svg('l-hell'), 'logo/logo-mark-on-white-512.png': png(512), 'logo/wordmark-dark-bg.svg': svg('w-dunkel'), 'logo/wordmark-light-bg.svg': svg('w-hell'), 'third-party/x/logo.svg': svg('fremd') },
  Weiss: { 'logo.png': png(1000), 'logo-256.png': png(256, 'l256'), 'icon.png': png(512), 'wordmark.png': png(300, 'w-hell'), 'wordmark-white.png': png(300, 'w-dunkel'), 'wordmark-mono-dark.png': png(300), 'favicon-16.png': png(16) },
  Schrift: { 'x-logo.svg': svg('mit Schrift'), 'x-mark.svg': svg('zeichen'), 'x-mark-mono.svg': svg('einfarbig'), 'x-y-mark.svg': svg('kein Name aus der Liste'), 'x-wordmark.svg': svg('w-hell'), 'x-wordmark-light.svg': svg('w-dunkel') },
  Deutsch: { 'logo.png': png(500), 'web/wortmarke.png': png(90, 'winzig'), 'wortmarke.png': png(400, 'w-hell'), 'wortmarke-dunkel.png': png(400, 'w-dunkel') },
  Eine: { 'logo.svg': svg('l'), 'icon.png': png(256), 'wordmark.svg': svg('w-hell') },
  Falsch: { 'logo.svg': '<html><script>alert(1)</script></html>', 'icon.png': '<html>' + GEHEIM, 'wordmark.png': Buffer.concat([png(300), Buffer.alloc(2 * 1024 * 1024)]), 'a/b/c/icon.svg': svg('zu tief'), '.versteckt/icon.svg': svg(GEHEIM), 'icon.svg.html': GEHEIM, 'icon.jpg': GEHEIM },
  Ohne: { 'README.md': GEHEIM },
};
// links only Linux can make here
const LINKS = 'cd /f && mkdir -p Verweis/branding Verweisordner && printf "%s" "$SVG" > geheim.svg && ln -s ../../geheim.svg Verweis/branding/logo.svg && ln -s ../Eine/branding Verweis/branding/unter && ln -s ../Eine/branding Verweisordner/branding';
const docker = (befehl) => execFileSync('docker', ['run', '--rm', '--name', 'projektseite-test-g-marke', '--label', 'description=Verweise im Testordner der Projektseite.', '-e', 'SVG=' + svg(GEHEIM), '-v', u.ordner.projekte.replace(/\\/g, '/') + ':/f', '--entrypoint', 'sh', 'nginx:alpine', '-c', befehl]);

let marken;
before(async () => {
  u = await starten('g', PORT);
  for (const [p, dateien] of Object.entries(PROJEKTE)) for (const [n, inhalt] of Object.entries({ '../CHANGELOG.md': '# Deutsch\n## v1.0\n- x\n', ...dateien })) { const ziel = join(u.ordner.projekte, p, 'branding', n); mkdirSync(dirname(ziel), { recursive: true }); writeFileSync(ziel, inhalt); }
  docker(LINKS);
  for (const p of ['Verweis', 'Verweisordner']) writeFileSync(join(u.ordner.projekte, p, 'CHANGELOG.md'), '# Deutsch\n## v1.0\n- x\n');
  marken = Object.fromEntries(JSON.parse((await hole(PORT, '/_api/projekte')).text).projekte.map((p) => [p.ordner, p.marke]));
});
after(() => { if (!u) return; try { docker('rm -f /f/Verweis/branding/logo.svg /f/Verweis/branding/unter /f/Verweisordner/branding'); } finally { u.beenden(); } });

const inhalt = async (projekt, name) => { const a = await hole(PORT, `/${projekt}/_marke/${name}`); return a.status === 200 ? a.text : a.status; };
const erwarte = async (projekt, erwartet) => { for (const [name, teil] of Object.entries(erwartet)) { const t = await inhalt(projekt, name); if (teil === 404) assert.equal(t, 404, name); else assert.ok(String(t).includes(teil), `${projekt} ${name}: ${String(t).slice(-60)}`); } };

test('Adressen stehen in der Antwort, ohne Dateinamen', () => {
  const beide = (p, art) => ({ hell: `/${p}/_marke/${art}-hell`, dunkel: `/${p}/_marke/${art}-dunkel` });
  for (const p of ['Thema', 'Grund', 'Weiss', 'Deutsch', 'Schrift']) assert.deepEqual(marken[p], { logo: beide(p.toLowerCase(), 'logo'), wortmarke: beide(p.toLowerCase(), 'wortmarke') }, p);
  assert.deepEqual(marken.Eine, { logo: beide('eine', 'logo'), wortmarke: { hell: '/eine/_marke/wortmarke-hell', dunkel: null } });
  for (const p of ['Falsch', 'Ohne', 'Verweis', 'Verweisordner', 'Alpha']) assert.deepEqual(marken[p], { logo: null, wortmarke: null }, p);
});

test('Hell und dunkel nach den Regeln, SVG vor PNG, das kleinste scharfe PNG', async () => {
  await erwarte('thema', { 'logo-hell': 'i128', 'logo-dunkel': 'i128', 'wortmarke-hell': 'w-hell', 'wortmarke-dunkel': 'w-dunkel' });
  await erwarte('grund', { 'logo-hell': 'l-hell', 'logo-dunkel': 'l-dunkel', 'wortmarke-hell': 'w-hell', 'wortmarke-dunkel': 'w-dunkel' });
  await erwarte('weiss', { 'logo-hell': 'l256', 'wortmarke-hell': 'w-hell', 'wortmarke-dunkel': 'w-dunkel' });
  await erwarte('schrift', { 'logo-hell': 'zeichen', 'logo-dunkel': 'zeichen', 'wortmarke-hell': 'w-hell', 'wortmarke-dunkel': 'w-dunkel' });
  await erwarte('deutsch', { 'wortmarke-hell': 'w-hell', 'wortmarke-dunkel': 'w-dunkel' });
  await erwarte('eine', { 'logo-dunkel': '<!-- l -->', 'wortmarke-hell': 'w-hell', 'wortmarke-dunkel': 404 });
});

test('Kein Bild, zu groß, zu tief, versteckt oder ein Verweis: 404', async () => {
  for (const p of ['falsch', 'ohne', 'verweis', 'verweisordner', 'alpha', 'gibtsnicht']) for (const n of ['logo-hell', 'logo-dunkel', 'wortmarke-hell', 'wortmarke-dunkel']) assert.equal(await inhalt(p, n), 404, p + ' ' + n);
});

test('Köpfe: richtige Art, nichts läuft, auch beim direkten Öffnen', async () => {
  for (const [weg, typ] of [['/grund/_marke/logo-hell', 'image/svg+xml; charset=utf-8'], ['/thema/_marke/logo-hell', 'image/png']]) {
    const a = await hole(PORT, weg);
    assert.equal(a.headers['content-type'], typ);
    assert.deepEqual([a.headers['x-content-type-options'], a.headers['cache-control'], a.headers['cross-origin-resource-policy']], ['nosniff', 'no-cache', 'same-origin']);
    assert.match(a.headers['content-security-policy'], /^default-src 'none'; style-src 'unsafe-inline'; .*frame-ancestors 'none'; sandbox$/);
  }
});

test('Unverändert heißt 304, eine geänderte Datei ist sofort da, eine verdorbene sofort weg', async () => {
  const weg = '/grund/_marke/logo-hell', ziel = join(u.ordner.projekte, 'Grund/branding/logo/logo-mark-light-bg.svg'), a = await hole(PORT, weg);
  assert.equal((await hole(PORT, weg, { headers: { 'If-None-Match': a.headers.etag } })).status, 304);
  writeFileSync(ziel, svg('neu gezeichnet'));
  utimesSync(ziel, new Date(), new Date(Date.now() + 5000));
  const b = await hole(PORT, weg, { headers: { 'If-None-Match': a.headers.etag } });
  assert.deepEqual([b.status, b.text.includes('neu gezeichnet')], [200, true]);
  writeFileSync(ziel, '<html>' + GEHEIM);
  assert.equal(await inhalt('grund', 'logo-hell'), 404);
});

for (const pfad of ['/grund/_marke/', '/grund/_marke', '/grund/_marke/logo', '/grund/_marke/logo-hell.svg', '/grund/_marke/logo-hell/', '/grund/_marke/logo-mitte', '/grund/_marke/icon-hell', '/grund/_marke/LOGO-HELL', '/grund/_marke/logo-hell%2f..%2f..%2fbranding',
  '/grund/_marke/../branding/logo/wordmark-light-bg.svg', '/grund/_marke/%2e%2e/branding/logo/wordmark-light-bg.svg', '/grund/_marke/..%2fbranding%2flogo%2fwordmark-light-bg.svg', '/grund/_marke/..%5cbranding', '/grund/_marke/%252e%252e/branding', '/grund/_marke/logo-hell%0a',
  '/grund/branding/logo/wordmark-light-bg.svg', '/grund/branding/', '/grund/branding', '/_markendatei/Grund/branding/logo/wordmark-light-bg.svg', '/_markendatei/Ohne/branding/README.md', '/_marke/logo-hell', '/grund/mockups/_marke/logo-hell', '/.versteckt/_marke/logo-hell', '/grund/_marke/__proto__', '/grund/_marke/constructor-hell'])
  test('404: ' + pfad, async () => { const a = await hole(PORT, pfad); assert.equal(a.status, 404); assert.ok(!a.text.includes(GEHEIM) && !a.text.includes('<svg')); });

test('Nur lesen', async () => { for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await hole(PORT, '/grund/_marke/wortmarke-hell', { method, headers: { 'Content-Length': 0 } })).status, 405); });
