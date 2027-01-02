// The library beside a Mockup-Zentrale, as a page of its own for a frame. It is the one thing beside a mockup that knows all
// projects, so no script of the page around it may read it: the sandbox gives it an origin of its own, and without
// allow-same-origin nothing may ever be added there.
// From such an origin the page can load nothing (no session goes along, and the files of the site answer only the site), so
// everything stands in it: styles, font, scripts, logos and facts. Runs in nginx and in Node; the caller reads the files.
import crypto from 'crypto';

const WEG = '/_bibliothek/';
const STILE = ['anmelden/grundlage.css', 'style.css', 'bibliothek.css'], SCHRIFT = 'anmelden/schrift.woff2';
const SKRIPTE = ['marke.js', 'farben.js', 'arbeit.js', 'teile.js', 'rahmen.js', 'bibliothek.js'];
const WORTMARKEN = ['wordmark-light-bg.svg', 'anmelden/wordmark-dark-bg.svg'];
// The page around the frame is told by the browser how many bytes came. Always the same number, so the size says nothing about
// how many projects and logos there are (how long the answer takes still gives a rough idea). The logos take what fits; one that does not is shown as the computed sign.
const GROESSE = 3 * 1024 * 1024, MAX_BILDER = 2 * 1024 * 1024;

const ohneTitel = (z) => z && { alle: z.alle, offen: z.offen, bau: z.bau, fertig: z.fertig };
/** What the library shows of a project: names, numbers and days, no titles of mockups. */
const knapp = (p) => ({ ordner: p.ordner, pfad: p.pfad, mockups: p.mockups && { zahlen: ohneTitel(p.mockups.zahlen) }, liste: !!p.liste, zuletzt: p.zuletzt, arbeitstage: p.arbeitstage, marke: p.marke });

const daten = (wert) => JSON.stringify(wert).replace(/</g, '\\u003c'); // as data, never as code
const adresse = (art, inhalt) => 'data:' + art + ';base64,' + inhalt.toString('base64');
const summe = (text) => "'sha256-" + crypto.createHash('sha256').update(text).digest('base64') + "'";

/**
 * The logos as data addresses, by their usual address: { bilder, gleich }. Most projects have one file for both grounds, so
 * "gleich" names the address whose picture counts for another one. datei(projekt, name) gives { weg, svg, groesse, lesen }.
 */
function logos(projekte, datei) {
  const alle = [], gleich = {}, bilder = {};
  for (const p of projekte) {
    const logo = p.marke && p.marke.logo, da = {};
    for (const grund of logo ? ['hell', 'dunkel'] : []) {
      const d = datei(p, 'logo-' + grund);
      if (!d) continue;
      if (da[d.weg]) gleich[logo[grund]] = da[d.weg];
      else { da[d.weg] = logo[grund]; alle.push({ weg: logo[grund], d }); }
    }
  }
  let rest = MAX_BILDER;
  for (const { weg, d } of alle.sort((a, b) => a.d.groesse - b.d.groesse)) {
    if (d.groesse > rest) break;
    const inhalt = d.lesen();
    if (!inhalt || inhalt.length > rest) continue;
    rest -= inhalt.length;
    bilder[weg] = adresse(d.svg ? 'image/svg+xml' : 'image/png', inhalt);
  }
  return { bilder, gleich };
}

/**
 * { inhalt, regel }. lies(name): a file of web/. stand: { projekte, sicherheit } or null, bilder: see logos().
 * eltern: the one origin that may frame it, where that is not its own; 'none' for nobody.
 */
function seite(lies, { dunkel, schmal, tor, eltern }, stand, { bilder, gleich }) {
  // a browser reads line ends as \n before it compares the sum in the policy
  const text = (name) => lies(name).toString('utf8').replace(/\r\n?/g, '\n');
  const stil = STILE.map(text).join('\n').replace('url(schrift.woff2)', 'url(' + adresse('font/woff2', lies(SCHRIFT)) + ')');
  const skript = SKRIPTE.map(text).join('\n');
  const wissen = { projekte: stand && stand.projekte, sicherheit: stand && stand.sicherheit, bilder, gleich, woerter: WORTMARKEN.map((w) => adresse('image/svg+xml', lies(w))), tor: !!tor };
  const inhalt = '<!doctype html>\n<html lang="de" data-m="' + (dunkel ? 'dark' : 'light') + '"' + (schmal ? ' class="schmal"' : '') + (eltern ? ' data-eltern="' + eltern + '"' : '') + '>\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>Projekte</title>\n'
    + '<base target="_top">\n<style>' + stil + '</style>\n</head>\n<body>\n<header class="lib" id="lib" aria-label="Projekte"></header>\n'
    + '<script type="application/json" id="projuvo-stand">' + daten(wissen) + '</script>\n<script>' + skript + '</script>\n<!--';
  const ende = '-->\n</body>\n</html>\n', fehlt = GROESSE - Buffer.byteLength(inhalt) - ende.length;
  if (fehlt < 0) {
    // never longer: first without the logos, then without the projects
    if (!stand) throw new Error('die Bibliothek ist größer als ' + GROESSE + ' Byte');
    return seite(lies, { dunkel, schmal, tor, eltern }, Object.keys(bilder).length ? stand : null, { bilder: {}, gleich: {} });
  }
  return {
    inhalt: inhalt + ' '.repeat(fehlt) + ende,
    regel: "default-src 'none'; script-src " + summe(skript) + '; style-src ' + summe(stil) + "; font-src data:; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors " + (eltern === 'none' ? "'none'" : eltern || "'self'") + "; sandbox allow-scripts allow-top-navigation-by-user-activation",
  };
}

export default { WEG, GROESSE, MAX_BILDER, knapp, logos, seite };
