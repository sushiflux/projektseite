// Messages between the PC and the server. Everything is encrypted and signed with one shared key (AES-256-GCM); the key itself
// never travels. Sender and receiver use this same file.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';

const MB = 1024 * 1024;
export const WEG = '/_api/empfang/';
export const STUECK = 4 * MB; // file contents per message
export const HOECHSTENS = 9 * MB; // a whole message; the web server in front must let this much through
export const FENSTER = 5 * 60_000; // how far the two clocks may differ

/** The shared key, 32 bytes as 64 hexadecimal digits or as base64. */
export function schluesselLesen(text) {
  const t = String(text ?? '').trim();
  const b = /^[0-9a-f]{64}$/i.test(t) ? Buffer.from(t, 'hex') : /^[A-Za-z0-9+/_-]{43}=?$/.test(t) ? Buffer.from(t, 'base64') : null;
  if (!b || b.length !== 32) throw new Error('Der Schlüssel für den Abgleich muss 32 Byte lang sein (64 Zeichen aus 0-9 und a-f). Er steht am PC in der Datei, die „projektseite.ps1 verbinden“ nennt.');
  return b;
}

/** One key per direction, so that a message can never pass as an answer. */
export const schluesselpaar = (geheim) => ({ hin: Buffer.from(hkdfSync('sha256', geheim, '', 'abgleich hin 1', 32)), zurueck: Buffer.from(hkdfSync('sha256', geheim, '', 'abgleich zurueck 1', 32)) });

/** What is not secret but must not be changed on the way either. */
export const zusatz = (richtung, weg, zeit, nummer) => Buffer.from([richtung, 'POST', weg, zeit, nummer].join('\n'));

export function verschliessen(schluessel, inhalt, dazu) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', schluessel, iv).setAAD(dazu);
  return Buffer.concat([iv, c.update(inhalt), c.final(), c.getAuthTag()]);
}
/** The content, or null when key, content or additional data are not the ones it was closed with. */
export function oeffnen(schluessel, roh, dazu) {
  if (roh.length < 28) return null;
  const d = createDecipheriv('aes-256-gcm', schluessel, roh.subarray(0, 12), { authTagLength: 16 }).setAAD(dazu).setAuthTag(roh.subarray(-16));
  try { return Buffer.concat([d.update(roh.subarray(12, -16)), d.final()]); } catch { return null; }
}

/** An object followed by bytes. */
export function packen(kopf, stuecke = []) {
  const k = gzipSync(JSON.stringify(kopf), { level: 4 }), laenge = Buffer.alloc(4);
  laenge.writeUInt32BE(k.length);
  return Buffer.concat([laenge, k, ...stuecke]);
}
export function auspacken(roh) {
  const n = roh.length >= 4 ? roh.readUInt32BE(0) : Infinity;
  if (n > roh.length - 4) throw new Error('nachricht');
  const kopf = JSON.parse(gunzipSync(roh.subarray(4, 4 + n), { maxOutputLength: 16 * MB }).toString('utf8'));
  if (!kopf || typeof kopf !== 'object' || Array.isArray(kopf)) throw new Error('nachricht');
  return { kopf, rest: roh.subarray(4 + n) };
}

/** Short mark of a list of files: equal lists, equal mark. */
export const kennung = (liste) => createHash('sha256').update(JSON.stringify(liste)).digest('hex').slice(0, 32);
