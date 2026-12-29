// One-time codes that a person reads in the log and types in: 80 random bits as 16 letters and digits, in groups of four.
import { randomBytes } from 'node:crypto';
import { base32 } from './anmeldung/totp.mjs';

/** How people type codes: small letters, spaces, hyphens. */
export const glatt = (s) => s.toUpperCase().replace(/[\s-]/g, '');
export const gruppen = (s) => s.match(/.{4}/g).join('-');
export const neuerCode = () => gruppen(base32(randomBytes(10)));
/** Whether a code without its hyphens has the right form. */
export const istCode = (s) => /^[A-Z2-7]{16}$/.test(s);
