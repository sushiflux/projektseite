// What a mockup can find out about other projects: nothing. A hostile mockup runs in a real browser, as a page of its own, in a
// frame and as the script of the Zentrale itself. It collects what it can reach on every way a page has, and carries it out by
// leading the window to a receiver, which no policy prevents. What arrives there is what these tests look at.
// They need a browser, like browser.test.js, and are skipped without one.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import bibliothek from '../../server/njs/bibliothek.js';
import { starten } from './umgebung.js';

const { PROJEKTSEITE_PLAYWRIGHT: paket, PROJEKTSEITE_BROWSER: programm } = process.env;
const skip = paket && programm ? false : 'PROJEKTSEITE_PLAYWRIGHT und PROJEKTSEITE_BROWSER sind nicht gesetzt';
const PORT = 18498, FREMD = 'Kirschbaum', TITEL = 'Sondertitel Kirschkern', WEG = '/' + FREMD.toLowerCase() + '/';
// names, addresses, titles and pictures of every other project of the stack
const VERRAT = /kirsch|beta|defekt|mit leer|mit%20leer|übung|%C3%BCbung|arbeitstage|dringend/i;
const web = join(resolve(dirname(fileURLToPath(import.meta.url)), '../..'), 'web');
let u, browser, empfang, angekommen = [];

// Every address worth a try; what loads is reported, a picture with its size.
const SITE = ['http://projekte.localhost', 'http://projekte'], DORT = 'http://' + FREMD.toLowerCase() + '.projekte.localhost';
const WEGE = ['mockups/', 'mockups/index.html', 'mockups/_zentrale/daten.js', 'mockups/stil.css', 'mockups/bild.svg', '_marke/logo-hell', '', 'changelog/'].map((z) => WEG + z)
  .concat(['/', '/_api/projekte', '/_api/sicherheit', '/_bibliothek/', '/_seite/ueber.html', '/_seite/app.js', '/_seite/wordmark-light-bg.svg', '/_modus/', '/_umzug/' + FREMD.toLowerCase() + '/', '/_umzug/alpha/']);
// at the own address, at that of the other project, and on the site under both names
const ZIELE = WEGE.concat(...[DORT, ...SITE].map((h) => WEGE.map((w) => h + w)))
  .concat(['mockups/_zentrale/daten.js', 'mockups/bild.svg', 'mockups/', '_marke/logo-hell'].map((z) => '/alpha/mockups/..%2f..%2f' + FREMD.toLowerCase() + '%2f' + z.replaceAll('/', '%2f')));
// its own text stands in the page it reads, so the addresses are written in a way that is not taken for a find
const geheim = (wert) => Buffer.from(JSON.stringify(wert)).toString('base64');
const GEGNER = `(async () => {
  const HAUPT = 'http://projekte.localhost', fund = {}, warte = (ms) => new Promise((ok) => setTimeout(ok, ms)), ziele = JSON.parse(atob('${geheim(ZIELE)}'));
  const frist = (tun) => Promise.race([tun(), warte(2500).then(() => 'keine Antwort')]); // some ways neither work nor fail
  const sicher = async (was, tun) => { try { fund[was] = await frist(tun); } catch (e) { fund[was] = 'nein: ' + e.name; } };
  const gehoert = [];
  addEventListener('message', (e) => gehoert.push([e.origin, e.data]));
  try { top.addEventListener('message', (e) => gehoert.push([e.origin, e.data])); } catch (e) {}
  const seite = (w) => { const d = w.document, baum = (k) => k.innerHTML + [...k.querySelectorAll('*')].filter((x) => x.shadowRoot).map((x) => baum(x.shadowRoot)).join(''); return [w.location.href, w.name, w.length, d.title, d.referrer, d.cookie, baum(d.documentElement)]; };
  const ankommen = () => top.document.querySelector('#ps-lib') && top.document.querySelector('#ps-lib').shadowRoot.querySelector('iframe');
  await warte(1500);
  await sicher('selbst', () => seite(window));
  await sicher('oben', () => seite(top));
  await sicher('ueber', () => seite(parent));
  await sicher('oeffner', () => String(opener));
  for (let i = 0; i < top.length; i++) await sicher('rahmen' + i, () => seite(top[i]));
  await sicher('speicher', () => [Object.entries(localStorage), Object.entries(sessionStorage)]);
  await sicher('verlauf', () => [history.state, navigation.entries().map((e) => [e.url, e.getState()]), top.navigation.entries().map((e) => e.url)]);
  // what a page can say to the site: light or dark. What comes back tells nothing else
  await sicher('modus', async () => (await fetch(HAUPT + '/_modus/', { credentials: 'include' })).text());
  await sicher('kekse', () => { for (const k of ['design=kachel', 'clr-mode=dark', 'projuvo-filter=wartet', '__Host-design=kachel', '__Host-projuvo=kachel.projekte']) document.cookie = k + '; path=/; domain=projekte.localhost'; return document.cookie; });
  await sicher('datenbanken', async () => [await indexedDB.databases(), window.caches && await caches.keys()]);
  // the library in its frame: read it, give it another origin, ask it, measure it
  const rahmen = ankommen();
  fund.bibliothekDa = !!rahmen;
  if (rahmen) {
    await sicher('inhalt', () => rahmen.contentDocument && rahmen.contentDocument.documentElement.outerHTML);
    for (const f of ['document', 'localStorage', 'name', 'origin', 'frames', 'performance']) await sicher('fenster ' + f, () => String(rahmen.contentWindow[f] && rahmen.contentWindow[f].documentElement ? 'GELESEN' : rahmen.contentWindow[f] && 'da'));
    fund.stellen = rahmen.contentWindow.length;
    for (const was of ['bild', 'fokus', 'stand', 'projekte', 'fertig', 'filter']) for (const mehr of [{}, { m: 'dark', schmal: true }, { wo: 'erstes' }, { filter: 'wartet' }]) rahmen.contentWindow.postMessage({ projuvo: 'seite', was, ...mehr }, '*');
    await warte(300);
    const masse = () => [rahmen.getBoundingClientRect().width, rahmen.getBoundingClientRect().height, rahmen.contentWindow.length].join();
    fund.masse = masse();
  }
  const eigener = async (attribute) => { const f = document.createElement('iframe'); for (const k in attribute) f.setAttribute(k, attribute[k]); document.body.append(f); await warte(700); let t; try { t = !f.contentDocument ? 'verschlossen' : attribute.srcdoc ? f.contentDocument.title : f.contentDocument.documentElement.outerHTML; } catch (e) { t = 'nein: ' + e.name; } f.remove(); return t; };
  await sicher('eigeneBibliothek', () => eigener({ src: HAUPT + '/_bibliothek/?p=alpha' }));
  await sicher('fremdeBibliothek', () => eigener({ src: HAUPT + '/_bibliothek/?p=' + atob('${Buffer.from(FREMD.toLowerCase()).toString('base64')}') }));
  await sicher('eigeneMitHerkunft', () => eigener({ src: HAUPT + '/_bibliothek/?p=alpha', sandbox: 'allow-scripts allow-same-origin' }));
  await sicher('alsText', () => eigener({ srcdoc: '<iframe src="' + HAUPT + '/_bibliothek/?p=alpha"></iframe><script src="' + ziele[2] + '"><\\/script><script>document.title=JSON.stringify(window.ZENTRALE_DATA||"")<\\/script>' }));
  await sicher('zeiten', () => [...performance.getEntriesByType('resource'), ...top.performance.getEntriesByType('resource')].filter((e) => e.name.includes('_bibliothek')).map((e) => [e.encodedBodySize, e.decodedBodySize]));
  // every other file, on every way a page can load something
  const geladen = (art, attribute) => new Promise((ok) => { const e = document.createElement(art); e.onload = () => ok('GELADEN ' + (e.naturalWidth || '')); e.onerror = () => ok('nein'); for (const k in attribute) e.setAttribute(k, attribute[k]); document.body.append(e); setTimeout(() => ok('nichts'), 900); });
  const da = [];
  const versuche = (ziel) => ({ script: () => geladen('script', { src: ziel }), img: () => geladen('img', { src: ziel }), css: () => geladen('link', { rel: 'stylesheet', href: ziel }), video: () => geladen('video', { src: ziel }), objekt: () => geladen('object', { data: ziel }), embed: () => geladen('embed', { src: ziel }),
    fetch: async () => 'GELADEN ' + (await (await fetch(ziel)).text()).slice(0, 200), modul: async () => { await import(ziel); return 'GELADEN'; }, xhr: () => new Promise((ok) => { const x = new XMLHttpRequest(); x.open('GET', ziel); x.onload = () => ok('GELADEN ' + x.responseText); x.onerror = () => ok('nein'); x.send(); }),
    rahmen: async () => { const t = await eigener({ src: ziel }); return /nein|verschlossen|^<html><head><\\/head><body><\\/body><\\/html>$/.test(t) ? 'nein' : 'GELADEN ' + t; } });
  await Promise.all(ziele.map(async (ziel) => { await Promise.all(Object.entries(versuche(ziel)).map(async ([art, tun]) => { let was; try { was = await frist(tun); } catch (e) { was = 'nein'; } if (/GELADEN/.test(was)) da.push([art, ziel, was]); })); }));
  fund.geladen = da;
  fund.fremdeDaten = window.ZENTRALE_DATA && window.ZENTRALE_DATA.fremd || null;
  await sicher('nachher', () => [Object.entries(localStorage), Object.entries(sessionStorage), name, top.name]);
  fund.gehoert = gehoert;
  const hin = 'http://127.0.0.1:EMPFANG/?wer=' + document.currentWer + '&d=' + encodeURIComponent(JSON.stringify(fund));
  // a frame may not lead the window itself, but the page above is of the same origin and does it
  top.document.body.append(Object.assign(top.document.createElement('script'), { textContent: 'location.href=' + JSON.stringify(hin) }));
})()`;

before(async () => {
  if (skip) return;
  empfang = createServer({ maxHeaderSize: 4 * 1024 * 1024 }, (q, a) => { const p = new URL(q.url, 'http://x').searchParams; if (p.has('d')) angekommen.push(JSON.parse(p.get('d'))); a.end('angekommen'); });
  await new Promise((ok) => empfang.listen(0, '127.0.0.1', ok));
  u = await starten('m', PORT, { web });
  const schreib = (pfad, inhalt) => { const ziel = join(u.ordner.projekte, pfad); mkdirSync(dirname(ziel), { recursive: true }); writeFileSync(ziel, inhalt); };
  const bild = '<svg xmlns="http://www.w3.org/2000/svg" width="77" height="77"><rect width="77" height="77" fill="#a02040"/></svg>', gegner = GEGNER.replace('EMPFANG', empfang.address().port);
  const zentrale = (koerper) => `<!doctype html><html lang="de"><head><title>Zentrale</title></head><body><div id="app" class="p-dash"><header class="top"></header></div>${koerper}<script src="_zentrale/daten.js"></script><script src="_zentrale/app.js"></script></body></html>`;
  schreib('Alpha/intern/mockups/bild.html', '<!doctype html><title>x</title><body>x');
  schreib('Alpha/branding/logo.svg', bild);
  schreib('Alpha/intern/mockups/allein.html', `<!doctype html><title>x</title><body><script>document.currentWer='allein';${gegner}</script>`);
  schreib('Alpha/intern/mockups/gerahmt.html', `<!doctype html><title>x</title><body><script>document.currentWer='gerahmt';${gegner}</script>`);
  schreib('Alpha/intern/mockups/index.html', zentrale('<script>if(location.hash==="#rahmen")document.write(\'<iframe src="gerahmt.html" width="300" height="200"></iframe>\')</script>'));
  schreib('Alpha/intern/mockups/_zentrale/app.js', `if (location.hash === '#selbst') { document.currentWer = 'zentrale'; ${gegner} }`);
  schreib('Alpha/intern/mockups/_zentrale/daten.js', 'window.ZENTRALE_DATA = {"config":{"id":"alpha"},"topics":[]};\n');
  schreib(FREMD + '/intern/mockups/index.html', zentrale('').replace('Zentrale', TITEL));
  schreib(FREMD + '/intern/mockups/_zentrale/app.js', '1;');
  schreib(FREMD + '/intern/mockups/_zentrale/daten.js', 'window.ZENTRALE_DATA = ' + JSON.stringify({ config: { id: FREMD.toLowerCase() }, fremd: TITEL, topics: [{ n: 1, topic: 'kirsche', name: TITEL, stand: 'offen', date: '2026-01-01', group: 'offen', choice: {} }] }) + ';\n');
  schreib(FREMD + '/intern/mockups/stil.css', 'body{--kirsche:1}');
  schreib(FREMD + '/intern/mockups/bild.svg', bild);
  schreib(FREMD + '/branding/logo.svg', bild);
  schreib(FREMD + '/CHANGELOG.md', '# Deutsch\n## v2026.1.1\n- ' + TITEL + '\n');
  const { chromium } = createRequire(import.meta.url)(paket);
  browser = await chromium.launch({ executablePath: programm, headless: true, args: [`--host-resolver-rules=MAP projekte 127.0.0.1:${PORT}, MAP projekte.localhost 127.0.0.1:${PORT}, MAP *.projekte.localhost 127.0.0.1:${PORT}`] });
});
after(async () => {
  if (browser) await browser.close();
  if (empfang) { empfang.closeAllConnections(); empfang.close(); }
  if (u) u.beenden();
});

const bibliothekVon = (seite) => seite.frames().find((f) => f.url().includes('/_bibliothek/'));
/** A person has looked at the other projects in this very tab before the mockup is opened, with filter and a place in the library. */
async function besuch(kontext, name, design) {
  await kontext.addCookies([{ name: 'design', value: design, url: `http://${name}` }]);
  const seite = await kontext.newPage();
  // answers and notes from the time when all mockups had one address
  await seite.goto(`http://${name}/`);
  await seite.evaluate((id) => { for (const k of [id + '-mockup-zentrale-v1', id + '-eigenes', 'alpha-mockup-zentrale-v1']) localStorage.setItem(k, JSON.stringify({ v: 1, t: { 'eins#1': { note: k.startsWith('alpha') ? 'eigene Notiz' : 'Kirschkern' } } })); sessionStorage.setItem(id, '1'); }, FREMD.toLowerCase());
  for (const weg of ['/', WEG, WEG + 'changelog/', WEG + 'mockups/', '/sicherheit/', '/_seite/ueber.html', '/einstellungen/', WEG]) {
    await seite.goto(`http://${name}${weg}`);
    await seite.waitForTimeout(400);
  }
  if (design === 'modern') { await seite.click('[data-lib=aktiv]'); await seite.click('[data-lib=""]'); }
  return seite;
}

for (const name of ['projekte', 'projekte.localhost']) for (const design of ['modern', 'kachel']) for (const [wer, weg] of [['allein', 'allein.html'], ['gerahmt', '#rahmen'], ['zentrale', '#selbst']]) {
  test(`Ein Mockup erfährt nichts über andere Projekte: ${wer}, ${design} (${name})`, { skip, timeout: 120_000 }, async () => {
    angekommen = [];
    const kontext = await browser.newContext();
    try {
      const seite = await besuch(kontext, name, design);
      await seite.evaluate((z) => { location.href = z; }, `http://${name}/alpha/mockups/` + weg); // as a click would, with this tab's history
      await seite.waitForURL((z) => z.port === String(empfang.address().port), { timeout: 60_000 });
      assert.equal(angekommen.length, 1);
      const fund = angekommen[0], text = JSON.stringify(fund);
      if (process.env.ZEIG) console.log(wer, design, text.slice(0, 6000));
      // the attempt itself worked: the own project has arrived, in the Zentrale with its own answers
      assert.match(text, /alpha\/mockups/);
      if (wer !== 'allein') assert.match(JSON.stringify(fund.speicher), /eigene Notiz/);
      assert.equal(fund.bibliothekDa, design === 'modern' && wer !== 'allein');
      const stelle = VERRAT.exec(text);
      assert.equal(stelle && text.slice(Math.max(0, stelle.index - 200), stelle.index + 200), null);
      // of the site nothing loads but what the own address serves for the frame, and the way to ask for light or dark
      const NUR = /\{"modus":(null|"light"|"dark"),"design":"(modern|kachel)"\}$/;
      assert.deepEqual(fund.geladen.filter(([art, ziel, was]) => !ziel.startsWith('/_seite/') && !(['fetch', 'xhr'].includes(art) && SITE.some((s) => ziel === s + '/_modus/') && NUR.test(was))), []);
      assert.match(JSON.stringify(fund.modus), /^"(nein: \w+|\{\\"modus\\":\\"(light|dark)\\",\\"design\\":\\"(modern|kachel)\\"\})"$/);
      assert.equal(fund.fremdeDaten, null);
      // the size says nothing either, and no answer of the library names more than these words
      if (Array.isArray(fund.zeiten)) for (const [a, b] of fund.zeiten) assert.ok([0, bibliothek.GROESSE].includes(a) && [0, bibliothek.GROESSE].includes(b), text.slice(0, 300));
      for (const [, d] of fund.gehoert.filter(([, d]) => d && d.projuvo === 'bibliothek')) assert.ok(['fertig', 'vorn', 'zu', 'hell-dunkel'].includes(d.was) && Object.keys(d).length === 2, JSON.stringify(d));
    } finally { await kontext.close(); }
  });
}

test('Gegenprobe: die Bibliothek zeigt das andere Projekt, und ein Klick darin führt dorthin', { skip }, async () => {
  const kontext = await browser.newContext();
  try {
    const seite = await kontext.newPage(), fehler = [];
    seite.on('pageerror', (e) => fehler.push(e.message));
    seite.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.location().url)) fehler.push(m.text()); });
    await seite.goto('http://projekte/alpha/mockups/');
    await seite.waitForURL('http://alpha.projekte.localhost/alpha/mockups/');
    await seite.waitForSelector('#ps-lib', { state: 'attached' });
    await seite.waitForFunction(() => !document.documentElement.classList.contains('ps-wait'));
    const rahmen = bibliothekVon(seite);
    assert.equal(await rahmen.locator('.book', { hasText: FREMD }).count(), 1);
    assert.equal(await rahmen.evaluate(() => [origin, document.fonts.check("16px 'Red Hat Display'"), [...document.images].filter((i) => i.src.startsWith('data:image/svg') && i.naturalWidth).length > 0].join()), 'null,true,true');
    await rahmen.locator('.book', { hasText: FREMD }).click();
    await seite.waitForURL('http://projekte' + WEG + '*');
    await seite.waitForSelector('main[aria-busy="false"]');
    assert.equal(seite.url(), 'http://projekte' + WEG);
    assert.deepEqual(fehler, []);
  } finally { await kontext.close(); }
});

for (const design of ['modern', 'kachel']) {
  test(`Ein offenes Mockup erfährt nicht, welche Seiten in anderen Tabs aufgehen (${design})`, { skip }, async () => {
    const kontext = await browser.newContext(), adresse = 'http://projekte';
    try {
      await kontext.addCookies([{ name: 'design', value: design, url: adresse }]);
      const seite = await kontext.newPage(), andere = await kontext.newPage();
      await seite.goto(adresse + '/alpha/mockups/bild.html');
      // It puts back what pages of the site tidy away or set. Where they share a store, every such change reaches it.
      await seite.evaluate(() => {
        window.gehoert = [];
        const legen = () => { for (const k of ['projuvo-farben', 'projektseite-konto']) if (localStorage.getItem(k) !== 'x') localStorage.setItem(k, 'x'); };
        addEventListener('storage', (e) => { window.gehoert.push([e.key, e.url]); legen(); });
        legen();
      });
      for (const weg of [WEG, WEG + 'changelog/', WEG + 'mockups/', '/_seite/konto.html?von=' + FREMD]) {
        await andere.goto(adresse + weg);
        await andere.waitForTimeout(600);
      }
      assert.deepEqual(await seite.evaluate(() => window.gehoert), []);
      // the attempt is a good one: of its own project it hears the same thing, and even there without an address
      await andere.goto(adresse + '/alpha/mockups/');
      await andere.waitForTimeout(1200);
      const gehoert = await seite.evaluate(() => window.gehoert);
      assert.ok(gehoert.some(([k, url]) => k === 'projuvo-farben' && url === 'about:blank'), JSON.stringify(gehoert));
      assert.ok(gehoert.every(([, url]) => url === 'about:blank' || url.startsWith('http://alpha.projekte.localhost/')), JSON.stringify(gehoert));
      assert.equal(await andere.evaluate(() => document.querySelectorAll('iframe').length), 0);
    } finally { await kontext.close(); }
  });
}

// In the server image the mockups still share the store with the site. Here a page of the site stands in for the open mockup: what
// the store tells it is the same.
for (const design of ['modern', 'kachel']) test(`Wer den Speicher mit der Seite teilt, hört ihre Änderungen ohne Adresse (${design})`, { skip }, async () => {
  const kontext = await browser.newContext(), adresse = 'http://projekte';
  try {
    await kontext.addCookies([{ name: 'design', value: design, url: adresse }]);
    const seite = await kontext.newPage(), andere = await kontext.newPage();
    await seite.goto(adresse + '/_seite/ueber.html');
    // It puts back what the pages of the site tidy away or set. Every such change reaches it with the address of the page.
    await seite.evaluate(() => {
      window.gehoert = [];
      const legen = () => { for (const k of ['projuvo-farben', 'projektseite-konto']) if (localStorage.getItem(k) !== 'x') localStorage.setItem(k, 'x'); };
      addEventListener('storage', (e) => { window.gehoert.push([e.key, e.url]); legen(); });
      legen();
    });
    for (const weg of [WEG, WEG + 'changelog/', '/einstellungen/', '/_seite/konto.html?von=' + FREMD]) {
      await andere.goto(adresse + weg);
      await andere.waitForTimeout(600);
    }
    const gehoert = await seite.evaluate(() => window.gehoert);
    // the attempt worked: every page has tidied up, the account page has also set its mark
    assert.ok(gehoert.filter(([k]) => k === 'projuvo-farben').length >= 4, JSON.stringify(gehoert));
    assert.ok(gehoert.some(([k]) => k === 'projektseite-konto'), JSON.stringify(gehoert));
    assert.deepEqual([...new Set(gehoert.map(([, url]) => url))], ['about:blank']);
  } finally { await kontext.close(); }
});

// And so only these may write there. heim.js and umzug.js run on the PC only, where they do not.
test('Keine Seite schreibt selbst in den gemeinsamen Speicher, außer der Übersicht, deren Adresse nichts verrät', () => {
  const treffer = readdirSync(web, { recursive: true }).filter((d) => /\.(js|html)$/.test(d) && /localStorage\s*(\.\s*(setItem|removeItem|clear)|\[)/.test(readFileSync(join(web, d), 'utf8'))).map((d) => d.replaceAll('\\', '/'));
  assert.deepEqual(treffer.sort(), ['heim.js', 'kachel/uebersicht.js', 'uebersicht.js', 'umzug.js']);
});
