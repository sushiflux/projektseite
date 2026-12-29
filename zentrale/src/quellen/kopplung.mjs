// How the PC and the server agree on their shared key, given only the one-time PC code. Both sides use this same file.
//
//   PC -> server  kopplung/start   (empty)                        <- public key S
//   PC -> server  kopplung/ende    S | public key P | proof       <- 204, the key is stored and the code gone
//   PC -> server  probe            an ordinary encrypted message; only a server with the same key can answer it
//
// Both key pairs are X25519 and made for this one purpose. The shared key comes from their common secret AND the code, bound to
// both public keys:
//  - Somebody who recorded everything and later reads the code in an old log still lacks the secret of the two key pairs.
//  - Somebody in the middle who replaces a public key lacks the code: neither the proof nor the answer to "probe" will fit.
//    All such a person gets is one value to try codes against, and a code has 80 random bits.
// The server gives away nothing made with the code before the PC has proved that it knows it.
import { createHash, createHmac, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync } from 'node:crypto';

export const START = 'kopplung/start', ENDE = 'kopplung/ende';
export const LAENGE = 32; // of a public key and of the proof

export function neuesPaar() {
  const { publicKey, privateKey } = generateKeyPairSync('x25519');
  return { privat: privateKey, oeffentlich: Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url') };
}

/**
 * The shared key and the proof of the PC. `privat` is the own private key, `fremd` the public key of the other side, `server`
 * and `pc` both public keys. Throws when `fremd` is a value that would make the common secret predictable.
 */
export function ableiten({ privat, fremd, server, pc, code }) {
  const oeffentlich = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'X25519', x: fremd.toString('base64url') } });
  const gemeinsam = diffieHellman({ privateKey: privat, publicKey: oeffentlich });
  const salz = createHash('sha256').update('projektseite kopplung 1\n').update(server).update(pc).digest();
  // fixed length of the first part, so the two cannot run into each other
  const roh = Buffer.from(hkdfSync('sha256', Buffer.concat([gemeinsam, Buffer.from(code)]), salz, 'abgleich kopplung 1', 64));
  return { schluessel: roh.subarray(0, 32), beweis: createHmac('sha256', roh.subarray(32)).update('pc').digest() };
}
