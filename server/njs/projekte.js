// Finds the projects in the mounted folder. Files are looked at on every request; only what was worked out from an unchanged
// file is kept, see gemerkt().
import fs from 'fs';
import name from './name.js';
import schilder from './schild.js';
import auslesen from './auslesen.js';

const WURZEL = '/projekte';
// Only on the PC: projects that lie on GitHub alone, fetched by the settings service. The folder on the PC always wins.
const WEITERE = '/github/projekte';
// lies in the empty folder that is mounted while the real one is missing, see projektseite.ps1
const FEHLT = WURZEL + '/.ordner-fehlt';
const DATEIEN = { release: 'CHANGELOG.md', beta: 'CHANGELOG.beta.md', nightly: 'CHANGELOG.nightly.md' };
// The container has 64 MB: three changelogs of 2 MB each would end the worker process, and with it the page for every project.
const MAX_DATEI = 1024 * 1024;
const TAG = 24 * 3600 * 1000;
const FRISCH = 2000; // ms; a file written just now may still be growing, so nothing from it is kept
// From the end of Git's log, however long it is: the last entry must begin within LOGENDE bytes; the days with work are
// looked for in LOGTAGE bytes, a few hundred entries. In a log busier than that the oldest of the 14 days are not counted.
const LOGENDE = 16384, LOGTAGE = 131072;
const KENNUNG_VORN = 65536; // bytes of a data file of the Mockup-Zentrale in which its id is looked for, see nenntVielleicht()
const BILD = /\.(png|jpe?g|webp|avif|gif|svg)$/i;

/** Entries of the second root; none when it does not exist, which is the usual case. */
function weitere() {
  try { return fs.readdirSync(WEITERE, { withFileTypes: true }).map((e) => ({ e, wurzel: WEITERE })); } catch (fehler) { return []; }
}

/** Folders directly below the roots that may be a project: no links, no hidden ones, none that begins with "_". */
function ordner() {
  const gefunden = [], slugs = {};
  for (const { e, wurzel } of fs.readdirSync(WURZEL, { withFileTypes: true }).map((x) => ({ e: x, wurzel: WURZEL })).concat(weitere())) {
    if (!e.isDirectory() || /^[._]/.test(e.name)) continue;
    try {
      const o = { ordner: e.name, wurzel, slug: name.slug(e.name), pfad: name.pfad(e.name), bekannt: Object.create(null) };
      if (slugs['/' + o.slug]) continue;
      slugs['/' + o.slug] = true;
      gefunden.push(o);
    } catch (fehler) { /* a name that cannot be an address is no project */ }
  }
  return gefunden;
}

/** True while the folder on the PC is missing and an empty one stands in for it. */
const fehlt = () => { try { return fs.lstatSync(FEHLT).isFile(); } catch (fehler) { return false; } };

const nachSlug = (slug) => ordner().find((o) => o.slug === slug) || null;

/** The project with this label, see schild.js. None when two share it: neither may get what the other has stored. */
function nachSchild(s) {
  const alle = ordner().filter((o) => schilder.schild(o.slug) === s);
  return alle.length === 1 ? alle[0] : null;
}
/** The label of a project, or null when another one has the same. */
const schild = (projekt) => { const s = schilder.schild(projekt.slug), o = nachSchild(s); return o && o.slug === projekt.slug ? s : null; };

/** What lies directly in the folder of a project, read once per request; null when it cannot be read. */
function eintraege(projekt) {
  if (projekt.eintraege === undefined) {
    try { projekt.eintraege = fs.readdirSync(projekt.wurzel + '/' + projekt.ordner, { withFileTypes: true }); } catch (fehler) { projekt.eintraege = null; }
  }
  return projekt.eintraege;
}

/** lstat once per path and request: the project objects live only as long as the request, and a mounted Windows drive is slow. */
function info(projekt, pfad, oben) {
  if (!(pfad in projekt.bekannt)) {
    const alle = oben && eintraege(projekt);
    if (alle) {
      // the listing already answers what is missing, a folder or a link; Windows does not tell upper from lower case
      const e = alle.find((x) => x.name === oben);
      if (e ? e.isDirectory() || e.isSymbolicLink() : !alle.some((x) => x.name.toLowerCase() === oben.toLowerCase())) return (projekt.bekannt[pfad] = e || null);
    }
    try { projekt.bekannt[pfad] = fs.lstatSync(pfad); } catch (fehler) { projekt.bekannt[pfad] = null; }
  }
  return projekt.bekannt[pfad];
}

/** Facts about a path below a project; null when it is missing or any part of it is a link. */
function echt(projekt, namen) {
  let pfad = projekt.wurzel + '/' + projekt.ordner, i = null;
  for (let n = 0; n < namen.length; n++) {
    pfad += '/' + namen[n];
    i = info(projekt, pfad, n === 0 ? namen[0] : null);
    if (!i || i.isSymbolicLink() || (n < namen.length - 1 && !i.isDirectory())) return null;
  }
  return i;
}

const pfadVon = (projekt, namen) => projekt.wurzel + '/' + projekt.ordner + '/' + namen.join('/');

function lesen(projekt, namen) {
  const info = echt(projekt, namen);
  if (!info || !info.isFile() || info.size > MAX_DATEI) return null;
  try { return fs.readFileSync(projekt.wurzel + '/' + projekt.ordner + '/' + namen.join('/'), 'utf8'); } catch (fehler) { return null; }
}

/**
 * What `rechnen` makes of these files, worked out again only when time or size of one of them has changed. The process id is
 * part of the key: a reload starts a new worker, so a changed parser never meets results of the old one.
 */
function gemerkt(projekt, art, dateien, rechnen) {
  const infos = dateien.map((namen) => echt(projekt, namen)), merker = typeof ngx === 'object' && ngx.shared && ngx.shared.gelesen;
  const stand = infos.map((i) => (i && i.isFile() ? [i.mtimeMs, i.ctimeMs, i.size].join('/') : '-')).join(' ');
  const schluessel = process.pid + ' ' + art + ' ' + projekt.wurzel + '/' + projekt.ordner;
  try {
    const alt = merker && merker.get(schluessel), j = alt && JSON.parse(alt);
    if (j && j.stand === stand) return j.wert;
  } catch (fehler) { /* worked out again */ }
  const wert = rechnen();
  try {
    if (merker && infos.every((i) => !i || Date.now() - i.mtimeMs > FRISCH)) merker.set(schluessel, JSON.stringify({ stand, wert }));
  } catch (fehler) { /* too large to keep: works without */ }
  return wert;
}

/** Bytes of a file with the time and size it has, or null (missing, link, too large for the memory of the container). */
function bytes(projekt, namen) {
  const info = echt(projekt, namen);
  if (!info || !info.isFile() || info.size > MAX_DATEI) return null;
  try { return { inhalt: fs.readFileSync(projekt.wurzel + '/' + projekt.ordner + '/' + namen.join('/')), stand: Math.floor(info.mtimeMs) }; } catch (fehler) { return null; }
}

const hatMockups = (projekt) => { const i = echt(projekt, ['intern', 'mockups', 'index.html']); return !!i && i.isFile(); };

function hatChangelog(projekt) {
  const alle = eintraege(projekt);
  return !!alle && alle.some((e) => e.isFile() && /^CHANGELOG.*\.md$/.test(e.name));
}

function changelogTexte(projekt) {
  const texte = {};
  for (const kanal of auslesen.KANAELE) {
    const text = lesen(projekt, [DATEIEN[kanal]]);
    if (text !== null) texte[kanal] = text;
  }
  return texte;
}

// the summaries written for this page only; the file itself is never sent
const KURZ = ['intern', 'CHANGELOG.kurz.md'];

/** For the overview: the newest versions. */
const changelog = (projekt) => gemerkt(projekt, 'changelog', auslesen.KANAELE.map((k) => [DATEIEN[k]]).concat([KURZ]), () => auslesen.uebersicht(changelogTexte(projekt), lesen(projekt, KURZ)));
/** For the page of the changelogs: every version with its text. */
const versionen = (projekt) => auslesen.versionen(changelogTexte(projekt), lesen(projekt, KURZ));

/** Address of a file in the mockup folder; null when it is not one of the pictures that may be shown. */
function bildAdresse(projekt, relativ) {
  const namen = auslesen.teile(relativ);
  if (!namen || !BILD.test(relativ)) return null;
  const info = echt(projekt, ['intern', 'mockups'].concat(namen));
  return info && info.isFile() ? '/' + projekt.pfad + '/mockups/' + namen.map(encodeURIComponent).join('/') : null;
}

const DATEN = ['intern', 'mockups', '_zentrale', 'daten.js'];
/** Topics of the data file, or null. */
function themen(projekt) {
  const text = lesen(projekt, DATEN);
  return text === null ? null : auslesen.themen(text);
}

/** For the page of the mockups: numbers and topics as plain text, or null without a mockup page. */
function mockupListe(projekt) {
  if (!hatMockups(projekt)) return null;
  const liste = themen(projekt);
  return { zahlen: liste && auslesen.zahlen(liste), punkte: liste ? auslesen.themenListe(liste) : [] };
}

/** Could a project whose data file cannot be read as a whole use this id? It stands in front there. When in doubt, yes. */
function nenntVielleicht(projekt, id) {
  const i = echt(projekt, DATEN);
  if (!i || !i.isFile()) return false;
  let datei = null;
  try {
    datei = fs.openSync(pfadVon(projekt, DATEN), 'r');
    const puffer = Buffer.alloc(Math.min(i.size, KENNUNG_VORN));
    return puffer.subarray(0, fs.readSync(datei, puffer, 0, puffer.length, 0)).includes(JSON.stringify(id));
  } catch (fehler) { return true; } finally { if (datei !== null) fs.closeSync(datei); }
}
/**
 * The id under which the mockup page of a project keeps its answers in the browser. Null without one, and when another project
 * names the same: then nobody can tell whose answers they are. The id is what the folder itself says, so it is never more than a claim.
 * A project whose file is too large or damaged counts as well, otherwise its answers would go to whoever names its id.
 */
function kennung(projekt) {
  const von = (o) => gemerkt(o, 'kennung', [DATEN], () => { const text = lesen(o, DATEN); return text === null ? null : auslesen.kennung(text); });
  const eigene = hatMockups(projekt) ? von(projekt) : null;
  const teilt = (o) => { const id = von(o); return id === null ? nenntVielleicht(o, eigene) : id === eigene; };
  return eigene && ordner().every((o) => o.slug === projekt.slug || !teilt(o)) ? eigene : null;
}

function mockups(projekt) {
  if (!hatMockups(projekt)) return null;
  const m = gemerkt(projekt, 'mockups', [DATEN], () => {
    const liste = themen(projekt);
    return liste && { zahlen: auslesen.zahlen(liste), bilder: auslesen.bilder(liste) };
  });
  if (!m) return { zahlen: null, bild: null };
  let bild = null;
  for (const b of m.bilder) { // the pictures may come and go without the data file
    const hell = bildAdresse(projekt, b.hell), dunkel = hell && bildAdresse(projekt, b.dunkel);
    if (hell && dunkel) { bild = { hell, dunkel, titel: b.titel }; break; }
  }
  return { zahlen: m.zahlen, bild };
}

const ROADMAP = ['intern', 'ROADMAP.md'];
/** For the overview: { zahlen, naechstes }, or null without a readable roadmap. */
const roadmap = (projekt) => gemerkt(projekt, 'roadmap', [ROADMAP], () => {
  const text = lesen(projekt, ROADMAP);
  return text === null ? null : auslesen.roadmapKurz(text);
});
/** For the page of the roadmap: numbers and sub-phases as plain text. The file itself is never sent. */
function roadmapListe(projekt) {
  const text = lesen(projekt, ROADMAP);
  return text === null ? null : auslesen.roadmapListe(text);
}
const hatRoadmap = (projekt) => { const i = echt(projekt, ROADMAP); return !!i && i.isFile() && i.size <= MAX_DATEI; };

/**
 * What the page takes from Git's log: { zeit: last entry in ms or null, bekannt, tage }, see auslesen.logArbeit. Name, mail
 * address, message and ids of the entries are dropped right here.
 */
function gitLesen(projekt) {
  const namen = ['.git', 'logs', 'HEAD'], i = echt(projekt, namen), nichts = { zeit: null, bekannt: true, tage: [] };
  if (!i || !i.isFile() || !i.size) return nichts;
  let datei = null;
  try {
    datei = fs.openSync(pfadVon(projekt, namen), 'r');
    const laenge = Math.min(i.size, LOGTAGE), puffer = Buffer.alloc(laenge);
    const gelesen = puffer.subarray(0, fs.readSync(datei, puffer, 0, laenge, i.size - laenge));
    const ende = gelesen.subarray(Math.max(0, gelesen.length - LOGENDE)).toString('utf8').replace(/\n+$/, '');
    const von = ende.lastIndexOf('\n');
    const m = von < 0 && i.size > LOGENDE ? null : /^[0-9a-f]{40,64} [0-9a-f]{40,64} [^\t]*> (\d{1,11}) [+-]\d{4}(?:\t|$)/.exec(ende.slice(von + 1));
    const arbeit = auslesen.logArbeit(gelesen.toString('utf8'), laenge === i.size);
    return { zeit: m ? Number(m[1]) * 1000 : null, bekannt: arbeit.bekannt, tage: arbeit.tage };
  } catch (fehler) { return nichts; } finally { if (datei !== null) fs.closeSync(datei); }
}

/** Read once per request and kept until the file changes. The 14 days are counted when answering, never kept. */
const gitLog = (projekt) => projekt.git || (projekt.git = gemerkt(projekt, 'git', [['.git', 'logs', 'HEAD']], () => gitLesen(projekt)));

/** When the project was last worked on: last entry in Git's log or last change of the roadmap, whichever is later. */
function zuletzt(projekt) {
  const r = echt(projekt, ROADMAP), jetzt = Date.now();
  // a time far ahead comes from a wrong clock and says nothing; a few seconds are only two clocks that differ
  const zeiten = [gitLog(projekt).zeit, r && r.isFile() ? r.mtimeMs : null].filter((t) => t !== null && t > 0 && t < jetzt + TAG);
  return zeiten.length ? new Date(Math.min(jetzt, Math.max.apply(null, zeiten))).toISOString() : null;
}

/**
 * The days of the last two weeks with work, newest first: commits, and the day of the last change of the roadmap, taken in
 * the time zone of the server (TZ). Null where the source does not tell the days, then the page goes by "zuletzt".
 */
function arbeitstage(projekt) {
  const log = gitLog(projekt);
  if (!log.bekannt) return null;
  const r = echt(projekt, ROADMAP);
  const eintraege = r && r.isFile() ? log.tage.concat([[Math.floor(r.mtimeMs / 1000), auslesen.ortszone(r.mtimeMs)]]) : log.tage;
  return auslesen.arbeitstage(eintraege, Date.now()).map((t) => t[0]);
}

const nurGithub = (projekt) => projekt.wurzel === WEITERE;

export default { ordner, fehlt, nurGithub, nachSlug, nachSchild, schild, kennung, echt, pfadVon, bytes, hatMockups, hatChangelog, changelog, versionen, mockups, mockupListe, roadmap, zuletzt, arbeitstage, roadmapListe, hatRoadmap };
