// The one list of files that may travel: used for GitHub, by the sender on the PC and again by the receiver. Everything not
// named here stays where it is. No access to files in here, only names and sizes.
import { dateiArt, ordnerArt } from '../../../pruefer/src/auswahl.mjs';
import { CPP_LISTE } from '../../../pruefer/src/lesen/cpp.mjs';
import name from '../../../server/njs/name.js';

const MB = 1024 * 1024;
export const GRENZEN = {
  // per file, by its kind
  datei: { changelog: 5 * MB, kurz: 1 * MB, roadmap: 5 * MB, marke: 2 * MB, paket: 20 * MB, mockup: 50 * MB },
  // per project and part
  menge: { klein: 200 * MB, mockups: 6 * 1024 * MB }, anzahl: { klein: 2000, mockups: 20_000 },
  tiefe: 12, pfad: 400, paketPfad: 250, projekte: 200,
};

// What a mockup page can need. Scripts for building it, logs and the like stay at home.
const MOCKUP = /\.(html?|css|js|mjs|cjs|json|map|txt|md|csv|xml|webmanifest|svg|png|jpe?g|webp|avif|gif|ico|woff2?|ttf|otf|pdf|mp4|webm|mp3|wav|ogg|glb|gltf|wasm)$/i;
const LIZENZ = /^(licen[cs]e|notice|ofl)([.-][\w.-]*)?$/i;
// Data files that are keys by their name; a picture or a page about passwords is an ordinary mockup
const SCHLUESSEL = /(^|[._-])(id_(rsa|dsa|ecdsa|ed25519)|secrets?|credentials?|service[._-]?account|private[._-]?key)\.(json|txt|csv|xml)$/i;
// Same names as in server/njs/marke.js, which then chooses among them: a test compares the two
export const MARKE_NIE = /third-party|mono|on-white/;
export const MARKE_LOGO = [/^logo-mark(-|$)/, /^logo$/, /^logo-256$/, /^icon$/, /^icon-256$/, /^icon-128$/, /^[a-z0-9]+-mark$/];
export const MARKE_WORT = /wordmark|wortmarke/;
export const MARKE_EBENEN = 3;

// Names a Windows program cannot create or treats as something else
const GERAET = /^(con|prn|aux|nul|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3]|conin\$|conout\$)(\..*)?$/i;
const sauber = (t) => t !== '' && t !== '.' && t !== '..' && !/[\u0000-\u001f\u007f\\/:*?"<>|\u2028\u2029\uf000-\uf0ff\ufffd]/.test(t) && !/[. ]$/.test(t) && !/~\d/.test(t) && !GERAET.test(t) && t.isWellFormed() && Buffer.byteLength(t) <= 255;

/** A folder name that can be a project: same rule as the web server. */
export const ordnerErlaubt = (n) => typeof n === 'string' && n.length <= 100 && sauber(n) && !/^[._]/.test(n);
/** Address of a project; two folders with the same one cannot both be shown. */
export const slug = (n) => name.slug(n);

/** Kind of a file by its path inside the project, or null when it must not travel. */
export function art(pfad) {
  if (typeof pfad !== 'string' || pfad.length > GRENZEN.pfad) return null;
  const t = pfad.split('/'), datei = t.at(-1);
  if (t.length > GRENZEN.tiefe || !t.every(sauber) || datei[0] === '.') return null;
  if (t.length === 1 && /^CHANGELOG.*\.md$/.test(datei)) return 'changelog';
  if (t[0].toLowerCase() === 'intern') {
    if (pfad === 'intern/ROADMAP.md') return 'roadmap';
    if (pfad === 'intern/CHANGELOG.kurz.md') return 'kurz';
    return t[0] === 'intern' && t[1] === 'mockups' && t.length > 2 && !t.some((x) => x[0] === '.') && !SCHLUESSEL.test(datei) && (MOCKUP.test(datei) || LIZENZ.test(datei)) ? 'mockup' : null;
  }
  if (t[0] === 'branding' && t.length >= 2 && t.length <= MARKE_EBENEN + 1 && !t.some((x) => x[0] === '.' || MARKE_NIE.test(x.toLowerCase()))) {
    const m = /^(.+)\.(svg|png)$/.exec(datei.toLowerCase());
    if (m && (MARKE_WORT.test(m[1]) || MARKE_LOGO.some((x) => x.test(m[1])))) return 'marke';
  }
  if (pfad.length > GRENZEN.paketPfad) return null;
  return pfad === CPP_LISTE || (dateiArt(datei) && t.slice(0, -1).every((o) => ordnerArt(o) === 'ja')) ? 'paket' : null;
}

/** Small files arrive within a minute, mockups follow; each part becomes visible as a whole. */
export const teilVon = (a) => (a === 'mockup' ? 'mockups' : 'klein');
export const TEILE = ['klein', 'mockups'];
export const passt = (a, groesse) => a !== null && Number.isSafeInteger(groesse) && groesse >= 0 && groesse <= GRENZEN.datei[a];

/** Can anything allowed lie below this folder? For walking a tree that is too large to be listed at once. */
export function betretbar(pfad) {
  const t = pfad.split('/');
  if (t.length >= GRENZEN.tiefe || !t.every(sauber)) return false;
  if (t[0] === 'intern') return t.length === 1 || (t[1] === 'mockups' && !t.some((x) => x[0] === '.'));
  return pfad === CPP_LISTE.split('/')[0] || t[0] === 'branding' || t.every((o) => ordnerArt(o) === 'ja');
}

/** Same name for a file system that does not tell upper from lower case or composed from decomposed letters. */
const gleich = (p) => p.normalize('NFC').toLowerCase();

/** Entries without those that would overwrite each other on some file system. The first in the order of the names stays. */
export function ohneZusammenstoss(liste, pfadVon = (x) => x[0]) {
  const dateien = new Set(), ordner = new Set(), gut = [];
  for (const x of [...liste].sort((a, b) => (pfadVon(a) < pfadVon(b) ? -1 : 1))) {
    const p = gleich(pfadVon(x)), oben = [];
    for (let i = p.indexOf('/'); i > 0; i = p.indexOf('/', i + 1)) oben.push(p.slice(0, i));
    if (dateien.has(p) || ordner.has(p) || oben.some((o) => dateien.has(o))) continue;
    dateien.add(p);
    for (const o of oben) ordner.add(o);
    gut.push(x);
  }
  return gut;
}

/** Keeps a project within its limits; what is too much is left out as a whole number of files, never half a file. */
export function begrenzt(liste, teil) {
  let menge = 0;
  const gut = [];
  for (const x of liste) { if (gut.length >= GRENZEN.anzahl[teil] || menge + x[1] > GRENZEN.menge[teil]) break; menge += x[1]; gut.push(x); }
  return gut;
}

/** A list from outside, [[path, size, time in ms, SHA-256]]: throws at the first entry that is not exactly as agreed. */
export function pruefeListe(teil, liste, jetzt) {
  const falsch = () => { throw new Error('liste'); };
  if (!TEILE.includes(teil) || !Array.isArray(liste) || liste.length > GRENZEN.anzahl[teil]) falsch();
  let menge = 0;
  for (const x of liste) {
    if (!Array.isArray(x) || x.length !== 4) falsch();
    const [pfad, groesse, zeit, sha] = x, a = art(pfad);
    if (!a || teilVon(a) !== teil || !passt(a, groesse) || !Number.isSafeInteger(zeit) || zeit < 0 || zeit > jetzt + 366 * 86400_000 || typeof sha !== 'string' || !/^[0-9a-f]{64}$/.test(sha)) falsch();
    menge += groesse;
  }
  if (menge > GRENZEN.menge[teil] || ohneZusammenstoss(liste).length !== liste.length) falsch();
  return liste;
}

/** nuget.config may hold passwords for package sources. The checker only needs the names of the sources. */
export const mussBereinigt = (pfad) => /(^|\/)nuget\.config$/i.test(pfad);
export const bereinigt = (inhalt) => Buffer.from(inhalt.toString('utf8').replace(/<(packageSourceCredentials|apikeys)\b[^>]*\/>/gi, '').replace(/<(packageSourceCredentials|apikeys)\b[\s\S]*?(<\/\1\s*>|$)/gi, ''));
