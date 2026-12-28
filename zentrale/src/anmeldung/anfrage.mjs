// What a request says about itself: address, own origin, cookies, content. The headers x-echte-adresse, x-methode and
// x-weg are set by nginx, which overwrites whatever the browser sent; nothing but nginx reaches this port (127.0.0.1).
import { Abgelehnt } from './konto.mjs';

const MAX_INHALT = 4096;
export const SITZUNG = 'sitzung', GERAET = 'geraet', HTTPS = '__Host-';

export const ipVon = (q) => (/^(::ffff:)?127\.|^::1$/.test(q.socket.remoteAddress ?? '') ? q.headers['x-echte-adresse'] : q.socket.remoteAddress);

/**
 * 'http' or 'https' when the request comes from a page of this address, otherwise null. The browser writes Origin itself, so
 * it also tells how the user reached the page; behind a reverse proxy nothing else here knows that for sure.
 */
export function herkunft(kopf) {
  const m = /^(https?):\/\/([^/\s]+)$/.exec(kopf.origin ?? '');
  if (!m || !kopf.host || m[2].toLowerCase() !== kopf.host.toLowerCase()) return null;
  if (kopf['sec-fetch-site'] && kopf['sec-fetch-site'] !== 'same-origin') return null;
  // the page is served over HTTPS, so the same name over HTTP is somebody else on the line
  return m[1] === 'http' && /^https\b/i.test(kopf['x-forwarded-proto'] ?? '') ? null : m[1];
}

/** All values of a cookie; there can be several, for example from another path. */
function kekse(kopf, name) {
  return (kopf.cookie ?? '').split(';').map((t) => t.trim()).filter((t) => t.startsWith(name + '=')).slice(0, 5).map((t) => t.slice(name.length + 1));
}
/** Tries both names of a cookie with `finde(value, https)`; the one only HTTPS can set comes first. */
export function ausKeks(kopf, name, finde) {
  for (const sicher of [true, false]) for (const wert of kekse(kopf, (sicher ? HTTPS : '') + name)) { const r = finde(wert, sicher); if (r) return r; }
  return null;
}
export const keks = (name, wert, sicher, ms) => `${sicher ? HTTPS : ''}${name}=${wert}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(ms / 1000)}${sicher ? '; Secure' : ''}`;
export const keksWeg = (name) => [keks(name, '', false, 0), keks(name, '', true, 0)];

const UNGUELTIG = () => new Abgelehnt(400, 'anfrage', 'Die Anfrage ist unvollständig oder hat die falsche Form.');

/** The JSON object of a POST; `felder` names the allowed fields and their type, "?" marks an optional one. */
export async function inhalt(q, felder) {
  if (!/^application\/json(;\s*charset=utf-8)?$/i.test(q.headers['content-type'] ?? '')) throw new Abgelehnt(415, 'anfrage', 'Diese Adresse nimmt nur JSON an.');
  const teile = [];
  let laenge = 0;
  for await (const t of q) { laenge += t.length; if (laenge > MAX_INHALT) throw new Abgelehnt(413, 'anfrage', 'Die Anfrage ist zu groß.'); teile.push(t); }
  let j;
  try { j = JSON.parse(Buffer.concat(teile).toString('utf8')); } catch { throw UNGUELTIG(); }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw UNGUELTIG();
  const aus = {};
  for (const [name, art] of Object.entries(felder)) {
    const typ = art.replace('?', ''), wert = Object.hasOwn(j, name) ? j[name] : undefined;
    if (art.endsWith('?') && (wert === undefined || wert === null || wert === '')) continue;
    if (typeof wert !== typ || (typ === 'string' && wert.length > 1024)) throw UNGUELTIG();
    aus[name] = wert;
  }
  return aus;
}

// the only pages below "/_"; everything else there is data or a part of a page
const SEITEN = /^\/_seite\/(?:konto|ueber)\.html(?:\?|$)/;

/** Address of the sign-in page with the way back, for requests that want to show a page; null for everything else. */
export function anmeldeseite(kopf) {
  const weg = kopf['x-weg'] ?? '';
  if (!/^(GET|HEAD)$/.test(kopf['x-methode'] ?? '') || !/\btext\/html\b/i.test(kopf.accept ?? '') || (/^\/+_/.test(weg) && !SEITEN.test(weg))) return null;
  // only an own path: "//name" and "/\name" would lead to another website
  const eigen = /^\/(?![/\\])[\x21-\x7e]*$/.test(weg) && !weg.includes('\\') && weg.length <= 2000 && !/^\/anmelden\/?(\?|$)/.test(weg);
  return '/anmelden/' + (eigen && weg !== '/' ? '?zurueck=' + encodeURIComponent(weg) : '');
}
