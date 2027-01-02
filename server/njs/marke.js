// Logo and wordmark of a project, chosen from its folder "branding" by file name alone. Only what is chosen here is ever sent.
import fs from 'fs';
import projekte from './projekte.js';

const EBENEN = 3, MAX_EINTRAEGE = 400, MAX_DATEI = 2 * 1024 * 1024;
const MERKEN = 60 * 1000; // ms a choice is kept; the files themselves are looked at on every request
const NIE = /third-party|mono|on-white/;
const LOGO = [/^logo-mark(-|$)/, /^logo$/, /^logo-256$/, /^icon$/, /^icon-256$/, /^icon-128$/, /^[a-z0-9]+-mark$/];
const WORTMARKE = /wordmark|wortmarke/;
const FASSUNG = /-(light-bg|dark-bg|white|light|dark|hell|dunkel)(?=-|$)/;

/** First bytes of a file. */
function anfang(pfad, laenge) {
  const datei = fs.openSync(pfad, 'r');
  try {
    const puffer = Buffer.alloc(laenge);
    return puffer.subarray(0, fs.readSync(datei, puffer, 0, laenge, 0));
  } finally { fs.closeSync(datei); }
}

/** Height of a real PNG, 0 for a real SVG, null for anything else: a name alone does not make a picture. */
function hoehe(pfad, svg) {
  try {
    if (svg) return /<svg[\s>]/.test(anfang(pfad, 65536).toString('utf8')) ? 0 : null;
    const a = anfang(pfad, 24);
    return a.length === 24 && a.toString('hex').startsWith('89504e470d0a1a0a0000000d49484452') ? a.readUInt32BE(20) : null;
  } catch (fehler) { return null; }
}

/** All files that may be a logo or a wordmark: [{ art, namen, rang, stamm, fassung, svg }]. Links and hidden names are passed over. */
function kandidaten(o) {
  const gefunden = [], wurzel = projekte.echt(o, ['branding']);
  if (!wurzel || !wurzel.isDirectory()) return gefunden;
  let offen = [['branding']], menge = 0;
  while (offen.length) {
    const namen = offen.shift();
    for (const e of fs.readdirSync(projekte.pfadVon(o, namen), { withFileTypes: true })) {
      if (++menge > MAX_EINTRAEGE) return gefunden;
      const klein = e.name.toLowerCase();
      if (/^\.|[\u0000-\u001f\u007f\\~:]/.test(e.name) || NIE.test(klein)) continue;
      if (e.isDirectory()) { if (namen.length < EBENEN) offen.push(namen.concat(e.name)); continue; }
      const m = e.isFile() ? /^(.+)\.(svg|png)$/.exec(klein) : null;
      if (!m) continue;
      const rang = LOGO.findIndex((muster) => muster.test(m[1])), art = WORTMARKE.test(m[1]) ? 'wortmarke' : rang >= 0 ? 'logo' : null;
      if (!art) continue;
      const f = FASSUNG.exec(m[1]);
      // the same picture in another size or format belongs together
      gefunden.push({ art, namen: namen.concat(e.name), rang, svg: m[2] === 'svg', fassung: f ? f[1] : '', stamm: namen.join('/') + '/' + m[1].replace(FASSUNG, '').replace(/-(small|\d+)$/, '') });
    }
  }
  return gefunden;
}

/** Backgrounds a file is made for: 'hell', 'dunkel', 'beide', or null when its name does not tell. */
function grund(k, gruppe) {
  const gibt = (...f) => gruppe.some((x) => f.includes(x.fassung));
  switch (k.fassung) {
    case '': return k.art === 'logo' && !gibt('white', 'light', 'dark', 'dunkel', 'dark-bg') ? 'beide' : 'hell';
    case 'light-bg': return 'hell';
    case 'dark-bg': case 'white': return 'dunkel';
    // together the two name the theme; "light" beside a plain one is the light lettering
    case 'light': case 'hell': return gibt('dark', 'dunkel') ? 'hell' : gibt('') ? 'dunkel' : null;
    default: return gibt('', 'light', 'hell') ? 'dunkel' : null;
  }
}

/** The best file for one background: SVG first, then the smallest PNG that is still sharp. */
function beste(liste) {
  const reihe = (a, b) => b.svg - a.svg || a.rang - b.rang || a.namen.length - b.namen.length || a.namen.at(-1).length - b.namen.at(-1).length || (a.namen.join('/') < b.namen.join('/') ? -1 : 1);
  const svg = liste.filter((k) => k.svg).sort(reihe)[0];
  if (svg) return svg.namen;
  const scharf = liste.filter((k) => k.hoehe >= 128);
  const png = scharf.length ? scharf.sort((a, b) => a.hoehe - b.hoehe || reihe(a, b))[0] : liste.sort((a, b) => b.hoehe - a.hoehe || reihe(a, b))[0];
  return png ? png.namen : null;
}

function waehle(o) {
  const wahl = {};
  let alle;
  try { alle = kandidaten(o); } catch (fehler) { return wahl; }
  for (const art of ['logo', 'wortmarke']) {
    const brauchbar = [];
    for (const k of alle) {
      if (k.art !== art) continue;
      const info = projekte.echt(o, k.namen);
      if (!info || !info.isFile() || info.size > MAX_DATEI) continue;
      k.hoehe = hoehe(projekte.pfadVon(o, k.namen), k.svg);
      if (k.hoehe !== null) brauchbar.push(k);
    }
    for (const k of brauchbar) k.grund = grund(k, brauchbar.filter((x) => x.stamm === k.stamm));
    for (const g of ['hell', 'dunkel']) {
      // one made for this background comes before one that fits everywhere
      const eigene = brauchbar.filter((k) => k.grund === g);
      wahl[art + '-' + g] = beste(eigene.length ? eigene : brauchbar.filter((k) => k.grund === 'beide'));
    }
  }
  return wahl;
}

/** The choice, kept for a minute: reading the folders of every project would slow the overview down. */
function wahl(o) {
  const merker = ngx.shared && ngx.shared.marke;
  try { const alt = merker && merker.get(o.wurzel + '/' + o.ordner); if (alt) return JSON.parse(alt); } catch (fehler) { /* chosen again */ }
  const neu = waehle(o);
  try { if (merker) merker.set(o.wurzel + '/' + o.ordner, JSON.stringify(neu), MERKEN); } catch (fehler) { /* works without keeping it */ }
  return neu;
}

/** For /_api/projekte. A logo needs a file for both backgrounds, a wordmark may miss one. */
function marke(o) {
  const w = wahl(o), aus = {};
  for (const art of ['logo', 'wortmarke']) {
    const adresse = (g) => (w[art + '-' + g] ? '/' + o.pfad + '/_marke/' + art + '-' + g : null);
    const da = art === 'logo' ? adresse('hell') && adresse('dunkel') : adresse('hell') || adresse('dunkel');
    aus[art] = da ? { hell: adresse('hell'), dunkel: adresse('dunkel') } : null;
  }
  return aus;
}

/** Path below the project behind "logo-hell" and the like, or null. Looked at again, because the file may have changed since. */
function datei(o, name) {
  const namen = wahl(o)[name], info = namen && projekte.echt(o, namen);
  if (!info || !info.isFile() || info.size > MAX_DATEI) return null;
  return hoehe(projekte.pfadVon(o, namen), /\.svg$/i.test(namen.at(-1))) === null ? null : namen;
}

/** The same file to be read here, for the page that carries the logos itself: { weg, svg, groesse, lesen }, or null. */
function inhalt(o, name) {
  const namen = datei(o, name);
  if (!namen) return null;
  const weg = projekte.pfadVon(o, namen);
  return { weg, svg: /\.svg$/i.test(weg), groesse: projekte.echt(o, namen).size, lesen: () => { try { return fs.readFileSync(weg); } catch (fehler) { return null; } } };
}

export default { marke, datei, inhalt };
