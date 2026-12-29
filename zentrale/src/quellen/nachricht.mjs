// Messages between the PC and the server. Everything is encrypted and signed with one shared key (AES-256-GCM); the key itself
// never travels. Sender and receiver use this same file.
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';

const MB = 1024 * 1024;
export const WEG = '/_api/empfang/';
export const STUECK = 4 * MB; // file contents per message
export const HOECHSTENS = 9 * MB; // a whole message; the web server in front must let this much through
export const FENSTER = 5 * 60_000; // how far the two clocks may differ

/** The shared key as it lies in the files of both sides: 32 bytes as 64 hexadecimal digits. */
export function schluesselLesen(text) {
  const t = String(text ?? '').trim();
  if (!/^[0-9a-f]{64}$/i.test(t)) throw new Error('Die Schlüsseldatei des Abgleichs ist beschädigt, erwartet werden 32 Byte als 64 Zeichen aus 0-9 und a-f.');
  return Buffer.from(t, 'hex');
}

/** One key per direction, so that a message can never pass as an answer, and one for the header, see ausweis(). */
export const schluesselpaar = (geheim) => ({ hin: Buffer.from(hkdfSync('sha256', geheim, '', 'abgleich hin 1', 32)), zurueck: Buffer.from(hkdfSync('sha256', geheim, '', 'abgleich zurueck 1', 32)), ausweis: Buffer.from(hkdfSync('sha256', geheim, '', 'abgleich ausweis 1', 32)) });

/** What is not secret but must not be changed on the way either. */
export const zusatz = (richtung, weg, zeit, nummer) => Buffer.from([richtung, 'POST', weg, zeit, nummer].join('\n'));

/** The header X-Ausweis: shows that the sender has the key before anything of a large message is taken in. */
export const ausweis = (schluessel, dazu, laenge) => createHmac('sha256', schluessel).update(dazu).update('\n' + laenge).digest('hex');
export const ausweisGilt = (schluessel, dazu, laenge, wert) => { const soll = Buffer.from(ausweis(schluessel, dazu, laenge)), ist = Buffer.from(String(wert ?? '')); return ist.length === soll.length && timingSafeEqual(ist, soll); };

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

/** The content of a request that has exactly this length, or an error. */
export function koerper(req, laenge, frist = 60_000) {
  return new Promise((ok, nein) => {
    const teile = [];
    let da = 0;
    const uhr = setTimeout(() => { req.destroy(); nein(new Error('frist')); }, frist);
    const ende = (tun, wert) => { clearTimeout(uhr); tun(wert); };
    req.on('data', (d) => { da += d.length; if (da > laenge) { req.destroy(); ende(nein, new Error('groesse')); } else teile.push(d); });
    req.on('end', () => (da === laenge ? ende(ok, Buffer.concat(teile)) : ende(nein, new Error('groesse'))));
    req.on('error', (f) => ende(nein, f));
    req.on('close', () => ende(nein, new Error('abgebrochen')));
  });
}
/** An answer that is not encrypted: a refusal. */
export const klartext = (res, status, inhalt) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'close' }); res.end(JSON.stringify(inhalt)); };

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
