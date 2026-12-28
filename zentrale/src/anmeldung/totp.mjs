// One-time codes of authenticator apps: RFC 6238 with the values every app supports (SHA-1, 6 digits, 30 seconds).
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const SCHRITT = 30_000;
const SPIEL = 1; // steps before and after, for clocks that differ a little

export function base32(bytes) {
  let aus = '', puffer = 0, bits = 0;
  for (const b of bytes) {
    puffer = (puffer << 8) | b;
    for (bits += 8; bits >= 5;) { bits -= 5; aus += ALPHABET[(puffer >>> bits) & 31]; }
    puffer &= (1 << bits) - 1;
  }
  return bits ? aus + ALPHABET[(puffer << (5 - bits)) & 31] : aus;
}

export const neuesGeheimnis = () => randomBytes(20);
export const schrittVon = (ms) => Math.floor(ms / SCHRITT);

export function code(geheimnis, schritt, stellen = 6) {
  const zaehler = Buffer.alloc(8);
  zaehler.writeBigUInt64BE(BigInt(schritt));
  const h = createHmac('sha1', geheimnis).update(zaehler).digest(), i = h[19] & 15;
  return String((h.readUInt32BE(i) & 0x7fffffff) % 10 ** stellen).padStart(stellen, '0');
}

/** The step a code belongs to, or null. Steps up to `zuletzt` are used up: a code read along the way is worth nothing. */
export function pruefe(geheimnis, eingabe, zuletzt, jetzt) {
  if (!/^\d{6}$/.test(eingabe)) return null;
  const mitte = schrittVon(jetzt);
  let treffer = null;
  for (let s = mitte - SPIEL; s <= mitte + SPIEL; s++) if (timingSafeEqual(Buffer.from(code(geheimnis, s)), Buffer.from(eingabe)) && s > zuletzt) treffer ??= s;
  return treffer;
}

/** Address for the QR code of the authenticator app. */
export const adresse = (geheimnis, wo) => 'otpauth://totp/' + encodeURIComponent('Projektseite:' + wo) + '?' + new URLSearchParams({ secret: base32(geheimnis), issuer: 'Projektseite', algorithm: 'SHA1', digits: '6', period: '30' });
