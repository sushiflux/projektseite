// What was answered under the former address of the mockups moves to the address the project has now. Once per project and
// browser, in three pages that lead on by themselves (web/umzug.js):
//   1. on the site, /_umzug/<project>/       reads the keys of this project and sends them to its address
//   2. on the project host, /_umzug/         keeps them, without overwriting what is newer there, and sends them back
//   3. on the site again, /_umzug/<project>/ removes what has arrived, and only that
// No page may frame them, and each step takes what was sent only from the host of the step before, by the header Origin: a
// mockup can neither read nor write the answers of another project here. It could open the first page, and then they move.
import adressen from './adressen.js';
import projekte from './projekte.js';

const daten = (wert) => JSON.stringify(wert).replace(/</g, '\\u003c'); // as data, never as code
/** The page of a step. ziel: below which address its form may send. */
function seite(r, stand, ziel) {
  const dunkel = adressen.keks(r, 'clr-mode') === 'dark';
  return {
    // without a referrer the browser would send "Origin: null"; only the host is told
    inhalt: '<!doctype html>\n<html lang="de">\n<head>\n<meta charset="utf-8">\n<meta name="referrer" content="strict-origin">\n<meta name="color-scheme" content="' + (dunkel ? 'dark' : 'light') + '">\n<title>Mockups</title>\n</head>\n<body>\n'
      + '<script type="application/json" id="umzug">' + daten(stand) + '</script>\n<script src="/_seite/umzug.js"></script>\n</body>\n</html>\n',
    regel: "default-src 'none'; script-src 'self'; form-action " + ziel + "; base-uri 'none'; frame-ancestors 'none'",
  };
}

/** What a form has sent: { werte, z }, or null. Plain text, because that is not made longer on the way. */
function gesendet(r, o) {
  try {
    const d = JSON.parse(r.requestText.replace(/^d=/, '')), namen = Object.keys(d.werte);
    return namen.length <= 2 && namen.every((n) => typeof d.werte[n] === 'string') && eigener(o, d.z) ? { werte: d.werte, z: d.z, offen: d.offen === true } : null;
  } catch (fehler) { return null; }
}
/** An address among the mockups of this project, with everything behind it. */
const eigener = (o, z) => typeof z === 'string' && z.startsWith('/' + o.pfad + '/mockups/') && !/[\x00-\x20\x7f]/.test(z);

/** The keys of the mockup page that belong to this project: its answers, and light or dark. Null when that cannot be told. */
function schluessel(o) {
  const id = projekte.kennung(o);
  return id && { antworten: id + '-mockup-zentrale-v1', modus: id + '-mockup-m' };
}

/** What the address asks for. Taken apart here: r.args ends at an encoded "&", and an address inside the Zentrale has some. */
function gefragt(r, o) {
  let z = null;
  try { z = decodeURIComponent(/^z=([^&]*)$/.exec(r.variables.args || '')[1]); } catch (fehler) { /* none, or not readable */ }
  return eigener(o, z) ? z : '/' + o.pfad + '/mockups/';
}

/** On the site. Null: refused. */
function haupthost(r, o) {
  const h = adressen.projektHost(r, o), eigene = schluessel(o);
  if (!h) return null;
  if (r.method !== 'POST') {
    const ziel = 'http://' + h + adressen.UMZUG;
    return seite(r, { schritt: 'holen', schluessel: eigene, ziel, z: gefragt(r, o) }, ziel);
  }
  const von = adressen.absender(r), d = gesendet(r, o);
  if (!von || von.o.slug !== o.slug || !d) return null;
  const werte = {};
  for (const n of eigene ? [eigene.antworten, eigene.modus] : []) if (d.werte[n] !== undefined) werte[n] = d.werte[n];
  return seite(r, { schritt: 'raeumen', werte, z: d.z }, "'none'");
}

/** On a project host, for what the site has sent. Null: refused. */
function projekthost(r, o) {
  const d = r.method === 'POST' && adressen.vomHaupthost(r) && gesendet(r, o);
  if (!d) return null;
  const herkunft = r.headersIn.Origin, ziel = herkunft + adressen.UMZUG + o.pfad + '/';
  return seite(r, { schritt: 'ablegen', werte: d.werte, z: d.z, offen: d.offen, schluessel: schluessel(o), haupt: herkunft, ziel }, herkunft + adressen.UMZUG);
}

export default { haupthost, projekthost };
