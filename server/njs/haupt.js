// Decides what an address shows. Only what is named here is served, everything else is 404.
import fs from 'fs';
import projekte from './projekte.js';
import listen from './listen.js';
import auslesen from './auslesen.js';
import haus from './haus.js';
import herkunft from './herkunft.js';
import marke from './marke.js';
import bibliothek from './bibliothek.js';
import betrieb from './betrieb.js';
import regel from './regel.js';
import sicherheit from './sicherheit.js';
import adressen from './adressen.js';
import umzug from './umzug.js';

// one folder of shells per design
const SEITEN = { modern: '/web/', kachel: '/web/kachel/' }, EIGENE = { '/_seite/ueber.html': 'ueber.html', '/_seite/konto.html': 'konto.html' };
const LETZTE = 'letzte Projekte'; // what the library showed last, see merken()
const SEITE_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

function antwort(r, status, typ, inhalt) {
  r.headersOut['Content-Type'] = typ;
  r.headersOut['Cache-Control'] = 'no-store';
  r.return(status, inhalt);
}
const text = (r, status, inhalt) => antwort(r, status, 'text/plain; charset=utf-8', inhalt + '\n');
const json = (r, status, inhalt) => antwort(r, status, 'application/json; charset=utf-8', JSON.stringify(inhalt));
const nichts = (r) => text(r, 404, 'Nicht gefunden.');
/** The design the visitor has chosen; the map in grund.conf lets only these two through. */
const kachel = (r) => r.variables.design === 'kachel';

const merker = () => ngx.shared && ngx.shared.gelesen;
/**
 * The projects of the last answer, for the next page: it is painted with them at once, until it has asked itself. They are
 * kept here and not in the browser, where the scripts of every mockup could read them.
 */
function merken(liste) { try { merker().set(LETZTE, JSON.stringify(liste.map(bibliothek.knapp))); } catch (fehler) { /* too large: the next page waits for its own answer */ } }
function letzte() { try { const alt = merker().get(LETZTE); return alt ? { projekte: JSON.parse(alt) } : null; } catch (fehler) { return null; } }

function seite(r, status, name) {
  const datei = (kachel(r) ? SEITEN.kachel : SEITEN.modern) + (name || 'index.html');
  let inhalt;
  try { inhalt = fs.readFileSync(datei); if (!kachel(r)) inhalt = haus.mitStand(inhalt, letzte()); } catch (fehler) {
    r.variables.hinweis = datei.slice(1) + ' fehlt oder ist nicht lesbar';
    text(r, 500, 'Die Seite des Webservers fehlt (' + datei.slice(1) + ').');
    return;
  }
  r.headersOut.Vary = 'Cookie';
  adressen.festhalten(r);
  r.variables.regel_seite = SEITE_CSP; // nginx sends it, see $regel in nginx.conf
  antwort(r, status, 'text/html; charset=utf-8', inhalt);
}

function umleitung(r, ziel) {
  r.headersOut['Cache-Control'] = 'no-store';
  r.return(301, ziel + (r.variables.args ? '?' + r.variables.args : ''));
}

const ordnerFehler = (r, fehler) => {
  r.variables.hinweis = 'Projektordner nicht lesbar: ' + fehler.message;
  json(r, 500, { fehler: 'ordner', text: 'Der Projektordner konnte nicht gelesen werden: ' + fehler.message });
};

const ordnerFehlt = (r) => json(r, 503, { fehler: 'ordner_fehlt', text: 'Deinen Projekte-Ordner gibt es gerade nicht. In den Einstellungen kannst du einen neuen wählen.' });

/** Order of the tiles: umlauts next to their letter, upper and lower case mixed. */
const sortierung = (s) => s.toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss');

/** One entry for every project with a tile, in the order of the tiles. bauen(o, { mockups, offen, von }) makes the entry. */
async function kacheln(r, ordner, bauen) {
  const dateien = listen.vorhandene();
  const offene = await Promise.all(ordner.map((o) => listen.offene(o.slug, dateien)));
  const her = herkunft.lesen();
  const liste = [];
  ordner.forEach((o, i) => {
    try {
      const mockups = projekte.mockups(o), von = her(o), offen = offene[i] || von.liste;
      if (mockups || offen || projekte.hatChangelog(o)) liste.push(bauen(o, { mockups, offen, von }));
    } catch (fehler) {
      // one odd folder must never take the page down
      r.variables.hinweis = 'Projekt übersprungen: ' + o.ordner + ': ' + fehler.message;
    }
  });
  return liste.sort((a, b) => { const x = sortierung(a.ordner), y = sortierung(b.ordner); return x < y ? -1 : x > y ? 1 : 0; });
}

async function apiProjekte(r) {
  let ordner;
  if (projekte.fehlt()) { ordnerFehlt(r); return; }
  try { ordner = projekte.ordner(); } catch (fehler) { ordnerFehler(r, fehler); return; }
  const liste = await kacheln(r, ordner, (o, { mockups, offen, von }) => {
    const changelog = projekte.hatChangelog(o) ? projekte.changelog(o) : null, roadmap = projekte.roadmap(o);
    return { ordner: o.ordner, pfad: o.pfad, mockups, changelog, liste: offen ? { kanal: offen.kanal, zeilen: offen.zeilen } : null, roadmap: roadmap && { zahlen: roadmap.zahlen }, zuletzt: projekte.zuletzt(o), arbeitstage: projekte.arbeitstage(o), naechstes: roadmap && roadmap.naechstes, marke: marke.marke(o), herkunft: von.herkunft };
  });
  merken(liste);
  json(r, 200, { projekte: liste });
}

/** The library beside a Mockup-Zentrale, a page for that frame and nothing else, see bibliothek.js. */
async function bibliothekSenden(r) {
  const ziel = r.headersIn['Sec-Fetch-Dest'];
  if (ziel && ziel !== 'iframe') { nichts(r); return; }
  let stand = null, bilder = { bilder: {}, gleich: {} };
  try {
    if (!projekte.fehlt()) {
      const von = {};
      const liste = await kacheln(r, projekte.ordner(), (o, { mockups, offen }) => { von[o.pfad] = o; return bibliothek.knapp({ ordner: o.ordner, pfad: o.pfad, mockups, liste: offen, zuletzt: projekte.zuletzt(o), arbeitstage: projekte.arbeitstage(o), marke: marke.marke(o) }); });
      bilder = bibliothek.logos(liste, (p, name) => marke.inhalt(von[p.pfad], name));
      stand = { projekte: liste, sicherheit: sicherheit.knapp(liste.map((p) => p.ordner)) };
    }
  } catch (fehler) { r.variables.hinweis = 'Bibliothek neben den Mockups fehlt: ' + fehler.message; }
  let eltern = null;
  if (adressen.eltern(r)) {
    // only the address of the project it stands beside may frame it
    let host = null;
    try { const o = projekte.nachSlug(decodeURIComponent(r.args.p)); host = o && adressen.projektHost(r, o); } catch (fehler) { /* no project of this name */ }
    eltern = host ? 'http://' + host : 'none';
  }
  const fertig = bibliothek.seite((name) => fs.readFileSync('/web/' + name), { dunkel: r.args.m === 'dark', schmal: r.args.s === '1', tor: betrieb.server(), eltern }, stand, bilder);
  r.variables.regel_seite = fertig.regel;
  antwort(r, 200, 'text/html; charset=utf-8', fertig.inhalt);
}

function apiChangelog(r, slug) {
  let o;
  try { o = projekte.nachSlug(slug); } catch (fehler) { ordnerFehler(r, fehler); return; }
  if (!o || !projekte.hatChangelog(o)) { json(r, 404, { fehler: 'projekt', text: 'Dieses Projekt hat keinen Changelog.' }); return; }
  json(r, 200, { ordner: o.ordner, pfad: o.pfad, versionen: projekte.versionen(o) });
}

function apiMockups(r, slug) {
  let o;
  try { o = projekte.nachSlug(slug); } catch (fehler) { ordnerFehler(r, fehler); return; }
  const liste = o && projekte.mockupListe(o);
  if (liste) json(r, 200, { ordner: o.ordner, pfad: o.pfad, zahlen: liste.zahlen, punkte: liste.punkte });
  else json(r, 404, { fehler: 'projekt', text: 'Dieses Projekt hat keine Mockups.' });
}

function apiRoadmap(r, slug) {
  let o;
  try { o = projekte.nachSlug(slug); } catch (fehler) { ordnerFehler(r, fehler); return; }
  const liste = o && projekte.roadmapListe(o);
  if (liste) json(r, 200, liste);
  else json(r, 404, { fehler: 'projekt', text: 'Dieses Projekt hat keine lesbare Roadmap.' });
}

/** Projects with a tile, and those without one in which the checker found something to check. */
async function apiSicherheit(r) {
  let ordner;
  if (projekte.fehlt()) { ordnerFehlt(r); return; }
  try { ordner = projekte.ordner(); } catch (fehler) { ordnerFehler(r, fehler); return; }
  const dateien = listen.vorhandene(), her = herkunft.lesen();
  const kacheln = await Promise.all(ordner.map(async (o) => projekte.hatMockups(o) || projekte.hatChangelog(o) || !!her(o).liste || !!(await listen.offene(o.slug, dateien))));
  json(r, 200, await sicherheit.stand(ordner.map((o, i) => ({ name: o.ordner, kachel: kacheln[i] }))));
}

/** "Jetzt prüfen": from the page itself only, and without any content, because nothing in it would be used. */
async function pruefen(r) {
  if (r.headersIn.Origin !== 'http://' + r.headersIn.Host) { text(r, 403, 'Diese Anfrage kam nicht von der Seite selbst.'); return; }
  if (Number(r.headersIn['Content-Length'] || 0) !== 0 || r.headersIn['Transfer-Encoding']) { text(r, 403, 'Diese Anfrage darf keinen Inhalt haben.'); return; }
  const status = await sicherheit.pruefen();
  text(r, status, status === 202 ? 'Die Prüfung läuft.' : status === 409 ? 'Eine Prüfung läuft schon.' : 'Der Prüfer ist nicht erreichbar.');
}

async function api(r) {
  const weg = r.uri.slice('/_api/'.length);
  if (weg === 'status') json(r, 200, { ok: true, name: 'projektseite' });
  else if (weg === 'projekte') await apiProjekte(r);
  else if (weg === 'sicherheit') await apiSicherheit(r);
  else if (/^changelog\/[^/._][^/]*$/.test(weg)) apiChangelog(r, weg.slice('changelog/'.length));
  else if (/^mockups\/[^/._][^/]*$/.test(weg)) apiMockups(r, weg.slice('mockups/'.length));
  else if (/^roadmap\/[^/._][^/]*$/.test(weg)) apiRoadmap(r, weg.slice('roadmap/'.length));
  else nichts(r);
}

/** The start page of a Mockup-Zentrale, dressed in the chosen design. False: nginx sends the file as it is. */
function zentrale(r, o, namen) {
  const datei = projekte.bytes(o, namen);
  if (!datei || !haus.gilt(datei.inhalt)) return false;
  const wahl = adressen.eltern(r) ? adressen.wahl(r) : null, alt = wahl ? wahl.design === 'kachel' : kachel(r);
  const inhalt = haus.einfuegen(datei.inhalt, o.ordner, alt ? null : { ordner: o.ordner, pfad: o.pfad, marke: marke.marke(o) }, alt,
    wahl && { haupt: 'http://' + wahl.haupt, host: wahl.haupt, pfad: o.pfad, design: wahl.design });
  if (!inhalt) return false;
  const kennung = haus.marke(inhalt), braucht = alt ? haus.BRAUCHT_KACHEL : haus.BRAUCHT;
  r.variables.regel_seite = regel.mockup(r.variables.adresse, o.pfad, wahl ? haus.mitHeim(braucht) : braucht, wahl && wahl.haupt);
  r.headersOut['Cache-Control'] = 'no-cache';
  r.headersOut.Vary = 'Cookie';
  r.headersOut.ETag = kennung;
  if (haus.kennt(r.headersIn['If-None-Match'], kennung)) { r.return(304); return true; }
  // no ranges: the page is small, and a whole answer to a range request is allowed
  r.headersOut['Content-Type'] = 'text/html; charset=utf-8';
  r.return(200, inhalt);
  return true;
}

/** A file of the mockup folder: checked here, sent by nginx itself (ranges, large files, unchanged answers). */
function mockup(r, o, rest) {
  if (!projekte.hatMockups(o)) { nichts(r); return; }
  const mitStrich = rest === '' || rest.endsWith('/');
  const namen = rest === '' ? [] : auslesen.teile(mitStrich ? rest.slice(0, -1) : rest);
  if (!namen) { nichts(r); return; }
  const ordner = ['intern', 'mockups'];
  let info = projekte.echt(o, ordner.concat(namen));
  if (info && info.isDirectory()) {
    if (!mitStrich) { umleitung(r, '/' + o.pfad + '/mockups/' + namen.map(encodeURIComponent).join('/') + '/'); return; }
    namen.push('index.html');
    info = projekte.echt(o, ordner.concat(namen));
  } else if (mitStrich) info = null;
  if (!info || !info.isFile()) { nichts(r); return; }
  const eigene = regel.mockup(r.variables.adresse, o.pfad);
  if (!eigene) { text(r, 403, 'Unter dieser Adresse gibt es keine Mockups: Browser können einen Entwurf nicht von den anderen Projekten trennen, wenn in der Adresse eine IPv6-Adresse steht. Nimm die IPv4-Adresse oder einen Namen.'); return; }
  if (namen.length === 1 && namen[0] === 'index.html' && zentrale(r, o, ordner.concat(namen))) return;
  r.variables.regel_seite = eigene;
  // nginx decodes this address again, so every part is encoded
  r.internalRedirect((projekte.nurGithub(o) ? '/_github/_datei/' : '/_datei/') + [o.ordner].concat(ordner, namen).map(encodeURIComponent).join('/'));
}

/** Logo or wordmark under its fixed address; which file that is was decided in marke.js. */
function markeSenden(r, o, name) {
  const namen = marke.datei(o, name);
  if (namen) r.internalRedirect((projekte.nurGithub(o) ? '/_github/_markendatei/' : '/_markendatei/') + [o.ordner].concat(namen).map(encodeURIComponent).join('/'));
  else nichts(r);
}

function weiterleiten(r, liste, methode, ende) {
  r.variables.liste_port = String(liste.port);
  r.variables.liste_token = liste.token;
  r.variables.liste_methode = methode;
  r.variables.liste_ende = ende;
  r.variables.liste_herkunft = methode === 'POST' ? 'http://' + r.variables.host : '';
  r.variables.regel_seite = 'liste';
  r.internalRedirect('@liste');
}

async function antwortDerListe(r, slug) {
  if (r.headersIn.Origin !== 'http://' + r.headersIn.Host) { text(r, 403, 'Diese Antwort kam nicht von der Seite selbst.'); return; }
  const o = projekte.nachSlug(slug);
  const liste = o && (await listen.offene(slug));
  if (liste) weiterleiten(r, liste, 'POST', '/done');
  else text(r, 404, 'Die Liste läuft nicht mehr, zum Beispiel weil sie schon beantwortet ist oder nach zwei Stunden beendet wurde. Deine Antwort wurde nicht gespeichert.');
}

const gesperrt = (r, inhalt) => text(r, 403, inhalt || 'Diese Anfrage kam nicht von der Seite selbst.');
function umzugsSeite(r, fertig) {
  if (!fertig) { gesperrt(r); return; }
  r.variables.regel_seite = fertig.regel;
  antwort(r, 200, 'text/html; charset=utf-8', fertig.inhalt);
}

/**
 * The one thing a project host can ask and tell the site: light or dark, and which design. A mockup can use it too, so it
 * never takes or gives more than that.
 */
function modus(r) {
  const von = adressen.absender(r);
  if (!von) { gesperrt(r); return; }
  r.headersOut['Access-Control-Allow-Origin'] = von.herkunft;
  r.headersOut['Access-Control-Allow-Credentials'] = 'true';
  if (r.method === 'POST') {
    if (!adressen.MODI.includes(r.args.m)) { text(r, 400, 'Hier geht nur hell oder dunkel.'); return; }
    r.headersOut['Set-Cookie'] = [adressen.einKeks('clr-mode', r.args.m, true)];
    r.headersOut['Cache-Control'] = 'no-store';
    r.return(204);
  } else json(r, 200, { modus: adressen.MODI.find((m) => m === adressen.keks(r, 'clr-mode')) || null, design: r.variables.design });
}

/** Mockups have an address of their own: the former one leads there, and no file of a mockup folder is sent from here. */
function zumProjekt(r, o, rest) {
  if (!o || !projekte.hatMockups(o)) { nichts(r); return; }
  const ziel = adressen.ziel(r, o, rest);
  if (ziel) { adressen.festhalten(r); r.headersOut['Cache-Control'] = 'no-store'; r.return(302, ziel); }
  else gesperrt(r, 'Zwei Projekte ergeben dieselbe Adresse. Bitte benenne einen der beiden Ordner um.');
}

// the files of the site a mockup page needs, in both designs
const NEBENAN = {};
for (const b of [haus.BRAUCHT, haus.BRAUCHT_KACHEL].map(haus.mitHeim)) for (const art of ['skript', 'stil', 'schrift', 'bild']) for (const weg of b[art]) NEBENAN[weg] = true;
NEBENAN['/_seite/umzug.js'] = true;

/** An address of a project: its mockups, its logo and what the frame around them needs. Everything else stays with the site. */
function wegProjekt(r) {
  const o = projekte.nachSchild(r.variables.schild);
  if (!o) { text(r, 421, 'Unbekannter Name. Projuvo steht unter http://' + adressen.eltern(r) + '/.'); return; }
  if (r.uri === adressen.UMZUG) { umzugsSeite(r, umzug.projekthost(r, o)); return; }
  if (r.method !== 'GET' && r.method !== 'HEAD') { r.headersOut.Allow = 'GET, HEAD'; text(r, 405, 'Hier wird nur gelesen.'); return; }
  if (NEBENAN[r.uri]) { r.internalRedirect(r.uri.replace('/_seite/', '/_seitendatei/')); return; }
  if (r.uri === adressen.ANKUNFT) {
    const a = adressen.ankunft(r, o);
    if (a.kekse.length) r.headersOut['Set-Cookie'] = a.kekse;
    r.headersOut['Cache-Control'] = 'no-store';
    r.return(302, a.ziel);
    return;
  }
  const m = /^\/([^/._][^/]*)(\/.*)?$/.exec(r.uri), rest = m && m[1] === o.slug ? m[2] || '/' : null;
  const bild = rest && /^\/_marke\/((?:logo|wortmarke)-(?:hell|dunkel))$/.exec(rest);
  if (bild) markeSenden(r, o, bild[1]);
  else if (rest && rest.startsWith('/mockups/')) mockup(r, o, rest.slice('/mockups/'.length));
  else if (rest === '/mockups') umleitung(r, '/' + o.pfad + '/mockups/');
  // somebody has shortened the address
  else if (r.uri === '/' || rest === '/') { r.headersOut['Cache-Control'] = 'no-store'; r.return(302, 'http://' + adressen.wahl(r).haupt + '/' + o.pfad + '/'); }
  else nichts(r);
}

async function weg(r) {
  const m = /^\/([^/._][^/]*)(\/.*)?$/.exec(r.uri);
  const rest = m ? m[2] || '' : '';
  if (r.method === 'POST' && m && rest === '/changelog/done') { await antwortDerListe(r, m[1]); return; }
  if (r.method === 'POST' && r.uri === '/_api/sicherheit/pruefen') { await pruefen(r); return; }
  if (adressen.eltern(r)) {
    if (r.uri === adressen.MODUS && ['GET', 'POST'].includes(r.method)) { modus(r); return; }
    const u = /^\/_umzug\/([^/]+)\/$/.exec(r.uri), o = u && ['GET', 'POST'].includes(r.method) && projekte.nachSlug(u[1]);
    if (o) { umzugsSeite(r, umzug.haupthost(r, o)); return; }
  }
  if (r.method !== 'GET' && r.method !== 'HEAD') {
    r.headersOut.Allow = 'GET, HEAD';
    text(r, 405, 'Hier wird nur gelesen.');
    return;
  }
  if (r.uri.startsWith('/_api/')) { await api(r); return; }
  if (r.uri === bibliothek.WEG) { await bibliothekSenden(r); return; }
  if (r.uri === '/' || EIGENE[r.uri]) { seite(r, 200, EIGENE[r.uri]); return; }
  if (!m) { nichts(r); return; }
  // the pages that belong to no project; a project folder of this name keeps its other addresses
  if (r.uri === '/sicherheit/') { seite(r, 200); return; }
  if (r.uri === '/sicherheit') { umleitung(r, '/sicherheit/'); return; }
  if (r.uri === '/einstellungen/') { seite(r, 200); return; }
  if (r.uri === '/einstellungen') { umleitung(r, '/einstellungen/'); return; }

  const o = projekte.nachSlug(m[1]);
  if (rest.startsWith('/mockups/') && adressen.eltern(r)) { zumProjekt(r, o, rest.slice('/mockups/'.length)); return; }
  if (rest.startsWith('/mockups/')) { if (o) mockup(r, o, rest.slice('/mockups/'.length)); else nichts(r); return; }
  const m2 = /^\/_marke\/((?:logo|wortmarke)-(?:hell|dunkel))$/.exec(rest);
  if (m2) { if (o) markeSenden(r, o, m2[1]); else nichts(r); return; }
  if (rest === '/roadmap' || rest === '/roadmap/') {
    if (!o || !projekte.hatRoadmap(o)) seite(r, 404);
    else if (rest === '/roadmap') umleitung(r, '/' + o.pfad + '/roadmap/');
    else seite(r, 200);
    return;
  }
  if (!['', '/', '/mockups', '/changelog', '/changelog/', '/sicherheit', '/sicherheit/'].includes(rest)) { nichts(r); return; }

  const liste = o && (await listen.offene(o.slug));
  const mockups = !!o && projekte.hatMockups(o);
  // a project without a tile can still have findings, and the page across all projects leads to them
  const kachel = !!liste || mockups || (!!o && !!herkunft.lesen()(o).liste) || (!!o && projekte.hatChangelog(o));
  if (!kachel && !(o && !rest.startsWith('/changelog') && sicherheit.kennt(o.ordner))) { seite(r, 404); return; }
  if (rest === '/mockups' && !mockups) nichts(r);
  // an address that names a version wants to read it, also while a list waits
  else if (rest === '/changelog/' && liste && !r.args.v) weiterleiten(r, liste, 'GET', '');
  else if (rest.endsWith('/')) seite(r, 200);
  else umleitung(r, '/' + o.pfad + rest + '/');
}

async function anfrage(r) {
  try { await weg(r); } catch (fehler) {
    r.variables.hinweis = 'Fehler: ' + fehler.message;
    text(r, 500, 'Der Webserver konnte die Anfrage nicht beantworten: ' + fehler.message);
  }
}

/** The same for the address of a project. */
async function anfrageProjekt(r) {
  try { wegProjekt(r); } catch (fehler) {
    r.variables.hinweis = 'Fehler: ' + fehler.message;
    text(r, 500, 'Der Webserver konnte die Anfrage nicht beantworten: ' + fehler.message);
  }
}

export default { anfrage, anfrageProjekt };
