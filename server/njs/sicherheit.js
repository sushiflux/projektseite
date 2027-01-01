// Result of the checker: read from its volume, every field checked, and only passed on through /_api/sicherheit.
import fs from 'fs';
import betrieb from './betrieb.js';
import machbar from './machbar.js';

const ORDNER = '/ergebnis';
const MAX_DATEI = 4 * 1024 * 1024; // the container has 64 MB
const ALT = 48 * 3600 * 1000;
const FRIST = 3000; // ms; reading all projects can keep the only worker busy for over a second

const GRUPPEN = ['dringend', 'luecke', 'update', 'ende'];
const ARTEN = ['npm', 'nuget', 'go', 'python', 'java', 'cpp', 'image', 'laufzeit', 'sonstige'];
const LIZENZARTEN = ['npm', 'nuget', 'go', 'python'];
const STUFEN = ['kritisch', 'hoch', 'mittel', 'niedrig', 'unbekannt'];
const HOSTS = ['osv.dev', 'nvd.nist.gov', 'github.com', 'www.cisa.gov', 'endoflife.date', 'www.npmjs.com', 'www.nuget.org', 'hub.docker.com', 'pypi.org', 'pkg.go.dev'];

const pruefe = (gut, was) => { if (!gut) throw new Error(was); };
const objekt = (o, was) => { pruefe(!!o && typeof o === 'object' && !Array.isArray(o), was); return o; };
const text = (s, max, was) => { pruefe(typeof s === 'string' && s.length <= max && !/[\u0000-\u001f\u007f]/.test(s), was); return s; };
const oderNull = (wert, tun) => (wert === null ? null : tun(wert));
const liste = (l, max, tun, was) => { pruefe(Array.isArray(l) && l.length <= max, was); return l.map(tun); };
const zahl = (n, was) => { pruefe(typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 1e7, was); return n; };
const janein = (b, was) => { pruefe(b === true || b === false, was); return b; };
const eine = (wert, erlaubt, was) => { pruefe(erlaubt.includes(wert), was); return wert; };
const zeit = (s, was) => { pruefe(typeof s === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{3})?Z$/.test(s) && !Number.isNaN(Date.parse(s)), was); return s; };

/** Address of a message: only https, only the known sources, host in lower case. Anything else becomes the entry at osv.dev. */
function quelle(s, id) {
  const m = typeof s === 'string' && s.length <= 500 ? /^https:\/\/([A-Za-z0-9.-]+)(\/[\w./%~+@:=&?#-]*)?$/i.exec(s) : null;
  const host = m && m[1].toLowerCase();
  return host && HOSTS.includes(host) ? 'https://' + host + (m[2] || '/') : 'https://osv.dev/vulnerability/' + encodeURIComponent(id);
}

// Fields added later: missing in a result from before, which stays valid and says null here
const fehlt = (wert) => wert === undefined || wert === null;

/** Advisory of the BSI; the page builds the link from the id, so its form is what counts. */
function amt(b) {
  objekt(b, 'bsi');
  pruefe(typeof b.id === 'string' && /^WID-SEC-\d{4}-\d{1,6}$/.test(b.id), 'bsi');
  return { id: b.id, titel: text(b.titel, 400, 'bsi'), stufe: eine(b.stufe, STUFEN.slice(0, 4), 'bsi') };
}

/** Passwords and keys: kind, file and line. Any other field would not get through, so a value never could. */
function geheimnisse(g) {
  if (fehlt(g)) return null;
  objekt(g, 'geheimnisse');
  return {
    stand: eine(g.stand, ['ok', 'fehler', 'nichts'], 'geheimnisse'),
    funde: liste(g.funde, 500, (f) => { objekt(f, 'geheimnis'); return { art: text(f.art, 100, 'geheimnis'), datei: text(f.datei, 400, 'geheimnis'), zeile: zahl(f.zeile, 'geheimnis'), sicher: janein(f.sicher, 'geheimnis') }; }, 'geheimnisse'),
  };
}

function lizenzen(l) {
  if (fehlt(l)) return null;
  objekt(l, 'lizenzen');
  return {
    stand: eine(l.stand, ['ok', 'teils', 'fehler', 'nichts'], 'lizenzen'), geprueft: zahl(l.geprueft, 'lizenzen'),
    funde: liste(l.funde, 500, (f) => {
      objekt(f, 'lizenz');
      return { programm: text(f.programm, 200, 'lizenz'), art: eine(f.art, LIZENZARTEN, 'lizenz'), version: text(f.version, 200, 'lizenz'), lizenz: oderNull(f.lizenz, (s) => text(s, 300, 'lizenz')), grund: eine(f.grund, ['copyleft', 'unbekannt', 'eigene'], 'lizenz'), dev: janein(f.dev, 'lizenz') };
    }, 'lizenzen'),
  };
}

function meldung(m) {
  objekt(m, 'meldung');
  const id = text(m.id, 100, 'id');
  pruefe(m.epss === null || (typeof m.epss === 'number' && m.epss >= 0 && m.epss <= 1), 'epss');
  return {
    id, cve: oderNull(m.cve, (c) => { pruefe(typeof c === 'string' && /^CVE-\d{4}-\d{4,10}$/.test(c), 'cve'); return c; }), titel: text(m.titel, 400, 'titel'), stufe: eine(m.stufe, STUFEN, 'stufe'),
    ausgenutzt: janein(m.ausgenutzt, 'ausgenutzt'), epss: m.epss, behoben: oderNull(m.behoben, (s) => text(s, 200, 'behoben')), quelle: quelle(m.quelle, id),
    bsi: fehlt(m.bsi) ? null : amt(m.bsi),
  };
}

function fund(f) {
  objekt(f, 'fund');
  const aus = {
    gruppe: eine(f.gruppe, GRUPPEN, 'gruppe'), programm: text(f.programm, 200, 'programm'), art: eine(f.art, ARTEN, 'art'), version: text(f.version, 200, 'version'), ziel: oderNull(f.ziel, (s) => text(s, 200, 'ziel')),
    schad: janein(f.schad, 'schad'), dev: janein(f.dev, 'dev'), ende: oderNull(f.ende, (s) => { pruefe(typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s), 'ende'); return s; }),
    wo: liste(f.wo, 50, (s) => text(s, 300, 'wo'), 'wo'), meldungen: liste(f.meldungen, 100, meldung, 'meldungen'),
  };
  aus.machbar = machbar.machbar(aus);
  return aus;
}

function projekt(p, jetzt) {
  objekt(p, 'projekt');
  const z = objekt(p.zahlen, 'zahlen'), u = objekt(p.umfang, 'umfang'), geprueft = oderNull(p.geprueft, (s) => zeit(s, 'geprueft'));
  const stand = eine(p.stand, ['ok', 'fehler', 'nichts'], 'stand');
  // "checked" without a time, or with one in the future, is no check
  pruefe(stand === 'fehler' || (geprueft !== null && Date.parse(geprueft) < jetzt + 3600 * 1000), 'geprueft');
  const zahlen = {};
  for (const g of GRUPPEN) zahlen[g] = zahl(z[g], 'zahlen');
  const funde = liste(p.funde, 1000, fund, 'funde'), geheim = geheimnisse(p.geheimnisse);
  // findings without numbers, or the other way round, would show a wrong tile
  pruefe((funde.length + (geheim ? geheim.funde.length : 0) > 0) === GRUPPEN.some((g) => zahlen[g] > 0), 'zahlen');
  const saetze = (l, was) => liste(l, 50, (s) => text(s, 400, was), was);
  return {
    stand, geprueft, alt: geprueft !== null && jetzt - Date.parse(geprueft) > ALT, fehler: oderNull(p.fehler, (s) => text(s, 400, 'fehler')),
    luecken_im_blick: saetze(p.luecken_im_blick, 'luecken'), hinweise: saetze(p.hinweise, 'hinweise'), umfang: { pakete: zahl(u.pakete, 'pakete'), images: zahl(u.images, 'images') }, zahlen: machbar.zahlen(zahlen, funde, geheim ? geheim.funde : []), funde, geheimnisse: geheim, lizenzen: lizenzen(p.lizenzen),
  };
}

const leer = (stand, fehler) => ({ stand, geprueft: null, alt: false, fehler, luecken_im_blick: [], hinweise: [], umfang: { pakete: 0, images: 0 }, zahlen: { dringend: 0, luecke: 0, update: 0, ende: 0, hersteller: 0 }, funde: [], geheimnisse: null, lizenzen: null });

function datei(name, max) {
  try {
    const info = fs.lstatSync(ORDNER + '/' + name);
    return info.isFile() && info.size <= max ? fs.readFileSync(ORDNER + '/' + name, 'utf8') : null;
  } catch (fehler) { return null; }
}

/** The raw result, or null when there is none that can be read. */
function roh() {
  const t = datei('ergebnis.json', MAX_DATEI);
  if (t === null) return null;
  try {
    const e = JSON.parse(t);
    return e && e.version === 1 && e.projekte && typeof e.projekte === 'object' && !Array.isArray(e.projekte) ? e : null;
  } catch (fehler) { return null; }
}

const eintrag = (e, name) => (e && Object.prototype.hasOwnProperty.call(e.projekte, name) ? e.projekte[name] : null);
/** Something to check was found in it, also when the check itself failed. */
const pruefbar = (p) => !!p && p.stand !== 'nichts';

async function frage(weg, einstellung) {
  let uhr; // a running timer keeps the connection busy, the next request on it would wait for its end
  const frist = new Promise((fertig) => { uhr = setTimeout(() => { uhr = null; fertig(null); }, FRIST); });
  try { return await Promise.race([ngx.fetch(betrieb.pruefer() + weg, einstellung), frist]); } catch (fehler) { return null; } finally { if (uhr !== null) clearTimeout(uhr); } // clearing one that has fired kills the worker
}

/** true while a check runs, false when not, null when the checker does not answer. */
async function laeuft() {
  const a = await frage('/stand', {});
  if (!a || a.status !== 200) return null;
  try { const s = await a.json(); return s.ok === true ? s.laeuft === true : null; } catch (fehler) { return null; }
}

/** Answer of GET /_api/sicherheit. One damaged project is shown as failed, never as fine. */
async function stand(ordner) {
  const lauf = await laeuft(), e = roh(), jetzt = Date.now(), projekte = {};
  for (const { name, kachel } of ordner) {
    const p = eintrag(e, name);
    if (!kachel && !pruefbar(p)) continue;
    if (!p) { projekte[name] = leer('nie', null); continue; }
    try { projekte[name] = projekt(p, jetzt); } catch (fehler) { projekte[name] = leer('fehler', 'Das gespeicherte Ergebnis ist beschädigt. Die nächste Prüfung ersetzt es.'); }
  }
  const zeitpunkt = (s) => { try { return zeit(s, ''); } catch (fehler) { return null; } };
  return { pruefer: lauf === true ? 'laeuft' : lauf === false && e ? 'bereit' : 'weg', letzte: e ? zeitpunkt(e.letzte) : null, naechste: e ? zeitpunkt(e.naechste) : null, projekte };
}

/** The numbers of some projects without their findings, and without asking the checker whether it runs. */
function knapp(namen) {
  const e = roh(), jetzt = Date.now(), aus = {};
  for (const name of namen) {
    const p = eintrag(e, name);
    let s = leer(p ? 'fehler' : 'nie', null);
    if (p) try { s = projekt(p, jetzt); } catch (fehler) { /* a damaged result reads as failed, never as fine */ }
    aus[name] = { stand: s.stand, geprueft: s.geprueft, alt: s.alt, teils: s.luecken_im_blick.length > 0 || (!!s.geheimnisse && s.geheimnisse.stand === 'fehler'), zahlen: s.zahlen };
  }
  return aus;
}

const kennt = (name) => pruefbar(eintrag(roh(), name));

/** Asks the checker for a run: 202, 409 or 503. The key lies in the result folder, so nobody else can ask. */
async function pruefen() {
  const schluessel = datei('schluessel', 200);
  if (!schluessel || !/^[0-9a-f]{48}$/.test(schluessel)) return 503;
  const a = await frage('/pruefen', { method: 'POST', headers: { 'X-Schluessel': schluessel } });
  return a && (a.status === 202 || a.status === 409) ? a.status : 503;
}

export default { stand, knapp, kennt, pruefen };
