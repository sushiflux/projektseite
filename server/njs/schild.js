// The name of a project in front of the site's own one: http://<label>.projekte.localhost/. Every project gets an address of its
// own, so that the browser keeps what its mockups store apart from all others. Runs in nginx (njs) and in Node.
import crypto from 'crypto';

const LAENGE = 63;
// Letters that stay as they are in a host name. Everything else a browser would rewrite or refuse counts as a sign that is lost.
const BUCHSTABE = /[a-z0-9\u00df-\u00f6\u00f8-\u0132\u0134-\u013f\u0141-\u0148\u014a-\u017e]/;

/** Punycode (RFC 3492) of a label; the numbers are those of the RFC. */
function punycode(text) {
  const zeichen = Array.from(text, (z) => z.codePointAt(0));
  let aus = zeichen.filter((c) => c < 128).map((c) => String.fromCharCode(c)).join('');
  const anfang = aus.length;
  let fertig = anfang, n = 128, delta = 0, neigung = 72;
  if (anfang) aus += '-';
  while (fertig < zeichen.length) {
    const naechstes = Math.min.apply(null, zeichen.filter((c) => c >= n));
    delta += (naechstes - n) * (fertig + 1);
    n = naechstes;
    for (const c of zeichen) {
      if (c < n) delta++;
      if (c !== n) continue;
      let q = delta;
      for (let k = 36; ; k += 36) {
        const t = k <= neigung ? 1 : k >= neigung + 26 ? 26 : k - neigung;
        const ziffer = q < t ? q : t + ((q - t) % (36 - t));
        aus += 'abcdefghijklmnopqrstuvwxyz0123456789'[ziffer];
        if (q < t) break;
        q = Math.floor((q - t) / (36 - t));
      }
      delta = fertig === anfang ? Math.floor(delta / 700) : Math.floor(delta / 2);
      fertig++;
      delta += Math.floor(delta / fertig);
      let k = 0;
      while (delta > 455) { delta = Math.floor(delta / 35); k += 36; }
      neigung = k + Math.floor((36 * delta) / (delta + 38));
      delta = 0;
    }
    delta++;
    n++;
  }
  return aus;
}
const kodiert = (text) => (/^[\x00-\x7f]*$/.test(text) ? text : 'xn--' + punycode(text));

/**
 * The label of a project, from its name in an address (name.js). A name that is a label already stays as it is. Where a sign
 * is lost or the name is too long, a sum of the whole name stands behind "--". No other name keeps a "--", so the two
 * kinds never meet, and "a b", "a_b" and "a-b" are three addresses.
 */
function schild(slug) {
  const zeichen = Array.from(slug), treu = zeichen.every((z) => z === '-' || BUCHSTABE.test(z)) && !/^-|-$|--/.test(slug);
  if (treu && kodiert(slug).length <= LAENGE) return kodiert(slug);
  const summe = '--' + crypto.createHash('sha256').update(slug).digest('hex').slice(0, 10);
  let stamm = zeichen.map((z) => (BUCHSTABE.test(z) ? z : '-')).join('').replace(/-+/g, '-').replace(/^-|-$/g, '');
  // "xn--" is the mark of an encoded name
  if (!stamm || stamm === 'xn') stamm = 'projekt' + (stamm && '-' + stamm);
  while (kodiert(stamm + summe).length > LAENGE) stamm = stamm.slice(0, -1).replace(/-$/, '');
  return kodiert(stamm + summe);
}

export default { schild };
