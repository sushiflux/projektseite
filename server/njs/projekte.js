// Finds the projects in the mounted folder. Everything is read again on every request, nothing is kept.
import fs from 'fs';
import name from './name.js';
import auslesen from './auslesen.js';

const WURZEL = '/projekte';
const DATEIEN = { release: 'CHANGELOG.md', beta: 'CHANGELOG.beta.md', nightly: 'CHANGELOG.nightly.md' };
// The container has 64 MB: three changelogs of 2 MB each would end the worker process, and with it the page for every project.
const MAX_DATEI = 1024 * 1024;
const BILD = /\.(png|jpe?g|webp|avif|gif|svg)$/i;

/** Folders directly below the root that may be a project: no links, no hidden ones, none that begins with "_". */
function ordner() {
  const gefunden = [], slugs = {};
  for (const e of fs.readdirSync(WURZEL, { withFileTypes: true })) {
    if (!e.isDirectory() || /^[._]/.test(e.name)) continue;
    try {
      const o = { ordner: e.name, slug: name.slug(e.name), pfad: name.pfad(e.name), bekannt: Object.create(null) };
      if (slugs['/' + o.slug]) continue;
      slugs['/' + o.slug] = true;
      gefunden.push(o);
    } catch (fehler) { /* a name that cannot be an address is no project */ }
  }
  return gefunden;
}

const nachSlug = (slug) => ordner().find((o) => o.slug === slug) || null;

/** lstat once per path and request: the project objects live only as long as the request, and a mounted Windows drive is slow. */
function info(projekt, pfad) {
  if (!(pfad in projekt.bekannt)) {
    try { projekt.bekannt[pfad] = fs.lstatSync(pfad); } catch (fehler) { projekt.bekannt[pfad] = null; }
  }
  return projekt.bekannt[pfad];
}

/** Facts about a path below a project; null when it is missing or any part of it is a link. */
function echt(projekt, namen) {
  let pfad = WURZEL + '/' + projekt.ordner, i = null;
  for (let n = 0; n < namen.length; n++) {
    pfad += '/' + namen[n];
    i = info(projekt, pfad);
    if (!i || i.isSymbolicLink() || (n < namen.length - 1 && !i.isDirectory())) return null;
  }
  return i;
}

const pfadVon = (projekt, namen) => WURZEL + '/' + projekt.ordner + '/' + namen.join('/');

function lesen(projekt, namen) {
  const info = echt(projekt, namen);
  if (!info || !info.isFile() || info.size > MAX_DATEI) return null;
  try { return fs.readFileSync(WURZEL + '/' + projekt.ordner + '/' + namen.join('/'), 'utf8'); } catch (fehler) { return null; }
}

/** Bytes of a file with the time and size it has, or null (missing, link, too large for the memory of the container). */
function bytes(projekt, namen) {
  const info = echt(projekt, namen);
  if (!info || !info.isFile() || info.size > MAX_DATEI) return null;
  try { return { inhalt: fs.readFileSync(WURZEL + '/' + projekt.ordner + '/' + namen.join('/')), stand: Math.floor(info.mtimeMs) }; } catch (fehler) { return null; }
}

const hatMockups = (projekt) => { const i = echt(projekt, ['intern', 'mockups', 'index.html']); return !!i && i.isFile(); };

function hatChangelog(projekt) {
  try {
    return fs.readdirSync(WURZEL + '/' + projekt.ordner, { withFileTypes: true }).some((e) => e.isFile() && /^CHANGELOG.*\.md$/.test(e.name));
  } catch (fehler) { return false; }
}

function changelogTexte(projekt) {
  const texte = {};
  for (const kanal of auslesen.KANAELE) {
    const text = lesen(projekt, [DATEIEN[kanal]]);
    if (text !== null) texte[kanal] = text;
  }
  return texte;
}

/** Address of a file in the mockup folder; null when it is not one of the pictures that may be shown. */
function bildAdresse(projekt, relativ) {
  const namen = auslesen.teile(relativ);
  if (!namen || !BILD.test(relativ)) return null;
  const info = echt(projekt, ['intern', 'mockups'].concat(namen));
  return info && info.isFile() ? '/' + projekt.pfad + '/mockups/' + namen.map(encodeURIComponent).join('/') : null;
}

function mockups(projekt) {
  if (!hatMockups(projekt)) return null;
  const text = lesen(projekt, ['intern', 'mockups', '_zentrale', 'daten.js']);
  const themen = text === null ? null : auslesen.themen(text);
  if (!themen) return { zahlen: null, bild: null };
  let bild = null;
  for (const b of auslesen.bilder(themen)) {
    const hell = bildAdresse(projekt, b.hell), dunkel = hell && bildAdresse(projekt, b.dunkel);
    if (hell && dunkel) { bild = { hell, dunkel, titel: b.titel }; break; }
  }
  return { zahlen: auslesen.zahlen(themen), bild };
}

const ROADMAP = ['intern', 'ROADMAP.md'];
/** For the overview: only the numbers. */
function roadmap(projekt) {
  const text = lesen(projekt, ROADMAP);
  return text === null ? null : { zahlen: auslesen.roadmap(text) };
}
/** For the page of the roadmap: numbers and sub-phases as plain text. The file itself is never sent. */
function roadmapListe(projekt) {
  const text = lesen(projekt, ROADMAP);
  return text === null ? null : auslesen.roadmapListe(text);
}
const hatRoadmap = (projekt) => { const i = echt(projekt, ROADMAP); return !!i && i.isFile() && i.size <= MAX_DATEI; };

export default { ordner, nachSlug, echt, pfadVon, bytes, hatMockups, hatChangelog, changelogTexte, mockups, roadmap, roadmapListe, hatRoadmap };
