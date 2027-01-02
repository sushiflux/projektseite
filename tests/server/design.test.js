// The two designs: the cookie decides which pages and which frame of a Mockup-Zentrale go out, and every file of both is there.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import haus from '../../server/njs/haus.js';
import { hole, starten } from './umgebung.js';

const PORT = 18492;
const web = join(resolve(dirname(fileURLToPath(import.meta.url)), '../..'), 'web');
const datei = (name) => readFileSync(join(web, name));
const SEITE = '<!doctype html><head><title>Z</title></head><body><script src="_zentrale/app.js"></script></body></html>';
const SEITEN = ['/', '/sicherheit/', '/einstellungen/', '/alpha/', '/alpha/changelog/', '/alpha/roadmap/', '/alpha/sicherheit/', '/gibtsnicht/'];
let u;
before(async () => {
  u = await starten('i', PORT, { web });
  writeFileSync(join(u.ordner.projekte, 'Alpha/intern/mockups/index.html'), SEITE);
});
after(() => u && u.beenden());
const get = (pfad, keks, mehr = {}, method = 'GET') => hole(PORT, pfad, { method, headers: { ...(keks === undefined ? {} : { Cookie: keks }), ...mehr } });

// the pages of Modern bring what was known last about the projects, as soon as somebody has asked for them
const ohneStand = (text) => text.replace(/<script type="application\/json" id="projuvo-stand">[^<]*<\/script>\n/, '');
const KACHEL = ['__Host-design=kachel', '__Host-design=kachel; design=modern', 'design=modern; __Host-design=kachel', 'design=kachel', 'clr-mode=dark; design=kachel', 'design=kachel; clr-mode=dark', 'a=1; design=kachel; b=2'];
const MODERN = [undefined, '__Host-design=modern; design=kachel', 'design=kachel; __Host-design=modern', 'design=kachel; __Host-design=', '', 'design=modern', 'design=', 'design=KACHEL', 'design=Kachel', 'design=kacheln', 'design=kachel-x', 'design="kachel"', 'design=../kachel', 'design=%6bachel',
  'xdesign=kachel', 'x-design=kachel', 'a=design=kachel', 'clr-mode=dark'];

test('Ohne Wahl und mit jedem anderen Wert kommt Modern, nur „kachel“ gibt Kachel', async () => {
  for (const pfad of SEITEN) {
    for (const [liste, ordner] of [[KACHEL, 'kachel/'], [MODERN, '']]) {
      for (const keks of liste) {
        const a = await get(pfad, keks);
        assert.equal(ordner ? a.text : ohneStand(a.text), datei(ordner + 'index.html').toString('utf8'), pfad + ' ' + keks);
        assert.deepEqual([a.status, a.headers['cache-control'], a.headers.vary], [pfad === '/gibtsnicht/' ? 404 : 200, 'no-store', 'Cookie'], pfad + ' ' + keks);
      }
    }
  }
});

test('Über und Konto: dieselbe Adresse, je Design eine Datei, dieselbe Regel', async () => {
  for (const name of ['ueber.html', 'konto.html']) {
    for (const [liste, ordner] of [[KACHEL, 'kachel/'], [MODERN, '']]) {
      for (const keks of liste) {
        const a = await get('/_seite/' + name + '?x=1', keks);
        assert.deepEqual([a.status, (ordner ? a.text : ohneStand(a.text)) === datei(ordner + name).toString('utf8')], [200, true], name + ' ' + keks);
        assert.deepEqual([a.headers['cache-control'], a.headers.vary, a.headers['x-content-type-options']], ['no-store', 'Cookie', 'nosniff'], name);
        assert.equal(a.headers['content-security-policy'], (await get('/', keks)).headers['content-security-policy'], name + ': die Regel der Übersicht');
      }
    }
    assert.equal((await get('/_seite/' + name, 'design=kachel', { 'Content-Length': 0 }, 'POST')).status, 405, name);
    assert.equal((await get('/_seite/' + name, 'design=kachel', { Host: 'boese.example' })).status, 421, name);
  }
});

// the address of a project learns the design from the site and keeps it in a cookie of its own, see adressen.test.js
const DORT = '__Host-projuvo=kachel.', HEIM = { haupt: 'http://projekte.localhost', host: 'projekte.localhost', pfad: 'alpha', design: 'kachel' };
const ZEILE = '<script src="/_seite/heim.js" data-haupt="http://projekte.localhost" data-design="kachel" defer></script>\n<script src="/_seite/kachel/haus.js" data-projekt="Alpha" defer></script>\n';
const ALT = SEITE.replace('</head>', haus.VORAB_KACHEL + haus.umzug(HEIM) + '</head>').replace('</body>', ZEILE + '</body>');

test('Zentrale in Kachel: das Aufräumen und die zwei Zeilen von früher, nichts über die Projekte', async () => {
  assert.match(haus.VORAB_KACHEL, /^<script>[^<]*<\/script>\n<link rel="preload" as="style" href="\/_seite\/kachel\/zentrale\.css">\n$/);
  for (const ziel of [{}, { 'Sec-Fetch-Dest': 'document' }, { 'Sec-Fetch-Dest': 'iframe' }]) {
    const a = await get('/alpha/mockups/', DORT, ziel);
    assert.deepEqual([a.status, a.text], [200, ALT], JSON.stringify(ziel));
    assert.deepEqual([a.headers['cache-control'], a.headers.vary], ['no-cache', 'Cookie']);
  }
  // also when facts are handed in, they stay out
  assert.equal(haus.einfuegen(Buffer.from(SEITE), 'Alpha', { projekte: [{ ordner: 'x' }] }, true, HEIM).toString(), ALT);
});

test('Zentrale in Modern: die neuen Zeilen mit dem eigenen Projekt', async () => {
  for (const keks of [undefined, '__Host-projuvo=modern.', '__Host-projuvo=unsinn.', 'design=kachel', 'projuvo=kachel.']) {
    const a = await get('/alpha/mockups/', keks, { 'Sec-Fetch-Dest': 'document' });
    assert.match(a.text, /<script type="application\/json" id="projuvo-projekt">/, String(keks));
    assert.ok(a.text.includes(haus.VORAB) && a.text.includes('<script src="/_seite/haus.js" data-projekt="Alpha" defer></script>\n') && !a.text.includes('/kachel/'), String(keks));
    assert.deepEqual([a.headers['cache-control'], a.headers.vary], ['no-cache', 'Cookie']);
  }
});

test('Zentrale: je Design ein eigener ETag, ein fremder gibt nie 304', async () => {
  const neu = await get('/alpha/mockups/', undefined), alt = await get('/alpha/mockups/', DORT);
  assert.notEqual(neu.headers.etag, alt.headers.etag);
  for (const [keks, eigen, fremd] of [[undefined, neu, alt], [DORT, alt, neu]]) {
    const gleich = await get('/alpha/mockups/', keks, { 'If-None-Match': eigen.headers.etag });
    assert.deepEqual([gleich.status, gleich.text, gleich.headers.vary], [304, '', 'Cookie'], String(keks));
    const anders = await get('/alpha/mockups/', keks, { 'If-None-Match': fremd.headers.etag });
    assert.deepEqual([anders.status, anders.text], [200, eigen.text], String(keks));
  }
});

const alle = () => readdirSync(web, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => relative(web, join(f.parentPath, f.name)).replaceAll('\\', '/'));

test('Jede Datei beider Designs ist erreichbar und Byte für Byte die eigene', async () => {
  const dateien = alle();
  for (const noetig of ['kachel/index.html', 'kachel/app.js', 'kachel/fonts/LICENSE', 'design.js', 'app.js']) assert.ok(dateien.includes(noetig), noetig);
  // the two pages behind one address are covered above
  for (const name of dateien.filter((d) => !/^(ueber|konto)\.html$/.test(d))) {
    const a = await fetch1('/_seite/' + name);
    assert.deepEqual([a.status, a.inhalt.equals(datei(name))], [200, true], name);
  }
});

test('Alles, was eine Seite oder Datei eines Designs nennt, gibt es, und keines nennt Aussehen oder Skripte des anderen', async () => {
  for (const name of alle().filter((d) => /\.(html|js|css)$/.test(d) && !d.startsWith('anmelden/'))) {
    const text = datei(name).toString('utf8'), alt = name.startsWith('kachel/');
    const genannt = [...text.matchAll(/["'](\/_seite\/[\w./-]+\.(?:css|js|html|svg|png|woff2|txt))["']/g)].map((m) => m[1]);
    if (name.endsWith('.css')) for (const m of text.matchAll(/url\((?!data:|#)["']?([^"')]+)["']?\)/g)) genannt.push(posix.join('/_seite', posix.dirname(name), m[1]));
    for (const weg of genannt) assert.equal((await get(weg, alt ? 'design=kachel' : undefined)).status, 200, name + ' nennt ' + weg);
    const shared = /^\/_seite\/((theme|marke|punkt|qr|konto|design)\.js|anmelden\/feld\.js|(ueber|konto)\.html|favicon\.svg|anmelden\/wordmark-dark-bg\.svg|version\.json)$/;
    if (alt) for (const weg of genannt.filter((w) => !w.startsWith('/_seite/kachel/'))) assert.match(weg, shared, name + ' nennt ' + weg);
    else assert.deepEqual(genannt.filter((w) => w.startsWith('/_seite/kachel/') && name !== 'design.js'), [], name);
  }
});

test('Sonst ist nichts dazugekommen', async () => {
  for (const pfad of ['/_seite/kachel', '/_seite/kachel/', '/_seite/kachel/fonts/', '/_seite/kachel/.geheim', '/_seite/kachel/fehlt.js', '/_seite/fonts/LICENSE', '/kachel/index.html', '/web/kachel/index.html',
    '/_seite/kachel/../../server/nginx.conf', '/_seite/kachel/..%2f..%2fserver%2fnginx.conf', '/_seite/ueber.html/x', '/_seite/x/ueber.html']) {
    for (const keks of [undefined, 'design=kachel']) {
      const a = await get(pfad, keks);
      // a folder without the slash is answered with a redirect, as for every folder below /_seite
      assert.ok([301, 403, 404].includes(a.status), pfad + ' ' + a.status);
      assert.ok(!a.text.includes('js_content') && !a.text.includes('<!doctype'), pfad);
    }
  }
});

/** As bytes: fonts and pictures are not text. */
async function fetch1(pfad) {
  const { request } = await import('node:http');
  return new Promise((ok, nein) => request({ host: '127.0.0.1', port: PORT, path: pfad, agent: false, headers: { Host: 'projekte' } }, (r) => {
    const t = [];
    r.on('data', (d) => t.push(d));
    r.on('end', () => ok({ status: r.statusCode, inhalt: Buffer.concat(t) }));
  }).on('error', nein).end());
}
