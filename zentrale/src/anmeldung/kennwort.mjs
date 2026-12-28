// Password and what hangs on it. One scrypt run gives 64 bytes: the first half is stored to compare with, the second half
// is never stored and encrypts the second factor. So the state file alone gives away neither of them.
import { createCipheriv, createDecipheriv, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export const LAENGE = 12;
const LAENGSTENS = 256;
// OWASP's setting with 32 MB per run instead of 128: the container shares its memory with the checker
const WERTE = { N: 2 ** 15, r: 8, p: 3 };
const ZUSATZ = Buffer.from('projektseite zweiter faktor 1');

/** Reason why a new password is refused, or null. */
export function mangel(passwort) {
  const n = [...passwort.normalize('NFC')].length;
  if (n < LAENGE) return { fehler: 'passwort_kurz', text: `Das Passwort braucht mindestens ${LAENGE} Zeichen.` };
  return n > LAENGSTENS ? { fehler: 'passwort_lang', text: `Das Passwort darf höchstens ${LAENGSTENS} Zeichen haben.` } : null;
}

const rechne = (passwort, salz, { N, r, p }) => new Promise((ok, nein) => {
  // the same letters typed on another system may arrive in another Unicode form
  scrypt(passwort.normalize('NFC'), salz, 64, { N, r, p, maxmem: 256 * N * r }, (fehler, aus) => (fehler ? nein(fehler) : ok({ pruef: aus.subarray(0, 32), schluessel: aus.subarray(32) })));
});

export async function neu(passwort) {
  const salz = randomBytes(16), { pruef, schluessel } = await rechne(passwort, salz, WERTE);
  return { eintrag: { art: 'scrypt', ...WERTE, salz: salz.toString('base64'), pruef: pruef.toString('base64') }, schluessel };
}

/** Key of the second factor when the password is right, otherwise null. */
export async function pruefe(eintrag, passwort) {
  const soll = Buffer.from(eintrag.pruef, 'base64'), { pruef, schluessel } = await rechne(passwort, Buffer.from(eintrag.salz, 'base64'), eintrag);
  return soll.length === pruef.length && timingSafeEqual(soll, pruef) ? schluessel : null;
}

export const brauchbar = (e) => !!e && e.art === 'scrypt' && Number.isInteger(e.N) && e.N >= 2 ** 14 && e.N <= 2 ** 18 && (e.N & (e.N - 1)) === 0 && e.r === 8 && Number.isInteger(e.p) && e.p >= 1 && e.p <= 8
  && typeof e.salz === 'string' && Buffer.from(e.salz, 'base64').length === 16 && typeof e.pruef === 'string' && Buffer.from(e.pruef, 'base64').length === 32;

export function verschliesse(schluessel, inhalt) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', schluessel, iv).setAAD(ZUSATZ);
  const daten = Buffer.concat([c.update(JSON.stringify(inhalt), 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), daten: daten.toString('base64'), marke: c.getAuthTag().toString('base64') };
}

export function oeffne(schluessel, { iv, daten, marke }) {
  const d = createDecipheriv('aes-256-gcm', schluessel, Buffer.from(iv, 'base64'), { authTagLength: 16 }).setAAD(ZUSATZ).setAuthTag(Buffer.from(marke, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(daten, 'base64')), d.final()]).toString('utf8'));
}
