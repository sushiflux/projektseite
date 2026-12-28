// The one account: setup with the code from the file, password, optional second factor. Every check and the change that
// follows it run in one queue, so that no code works twice and no second account can slip in.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { lies, ordnerAnlegen, reihe, schreibe } from './ablage.mjs';
import * as kennwort from './kennwort.mjs';
import * as totp from './totp.mjs';

const ERSATZCODES = 10;
const WARTESCHLANGE = 8;

const summe = (s) => createHash('sha256').update(s).digest();
export const gleich = (a, b) => timingSafeEqual(summe(a), summe(b));
/** How people type codes: small letters, spaces, hyphens. */
const glatt = (s) => s.toUpperCase().replace(/[\s-]/g, '');
const gruppen = (s) => s.match(/.{4}/g).join('-');
const neuerCode = () => gruppen(totp.base32(randomBytes(10))); // 80 bits, 16 characters

/** An answer to the user, not a failure of the program. */
export class Abgelehnt extends Error {
  constructor(status, fehler, text, mehr = {}) { super(text); this.status = status; this.inhalt = { fehler, text, ...mehr }; }
}

const FALSCH = () => new Abgelehnt(401, 'anmeldung', 'Die Anmeldung hat nicht geklappt. Bitte prüfe deine Eingabe.');

export async function konto({ ordner, melde, jetzt = Date.now }) {
  const datei = join(ordner, 'konto.json'), codeDatei = join(ordner, 'einrichtungscode');
  const einzeln = reihe();
  let wartend = 0;
  await ordnerAnlegen(ordner);

  function lesen(text) {
    let k;
    try { k = JSON.parse(text); } catch { k = null; }
    const z = k?.zweiter;
    if (k?.version !== 1 || typeof k.stand !== 'string' || !kennwort.brauchbar(k.kennwort) || !(z === null || (z && [z.iv, z.daten, z.marke].every((s) => typeof s === 'string')))) {
      // must stop the start: treated as "no account yet" it would let the next visitor set one up
      throw new Error(`Die Datei ${datei} ist beschädigt. Aus einer Sicherung zurückholen, oder löschen und die Seite neu einrichten.`);
    }
    return k;
  }

  const text = await lies(datei);
  let k = text === null ? null : lesen(text);
  if (k) await rm(codeDatei, { force: true }); // a crash between account and deletion
  else {
    let code = glatt((await lies(codeDatei)) ?? '');
    if (!/^[A-Z2-7]{16}$/.test(code)) { code = glatt(neuerCode()); await schreibe(codeDatei, gruppen(code) + '\n'); }
    melde(`Noch kein Konto. Einrichtungscode: ${gruppen(code)} (steht auch in ${codeDatei}). Nach dem Einrichten ist er wertlos.`);
  }

  async function speichern(neu) { await schreibe(datei, JSON.stringify(neu)); k = neu; }
  const neuerStand = () => randomBytes(12).toString('hex');

  /** One at a time, and only a few waiting: each password check costs memory and computing time. */
  async function dran(tun) {
    if (wartend >= WARTESCHLANGE) throw new Abgelehnt(429, 'warten', 'Gerade laufen zu viele Anmeldungen. Bitte versuche es gleich noch einmal.', { warten: 2 });
    wartend++;
    try { return await einzeln(tun); } finally { wartend--; }
  }

  /**
   * Password and, when it is set up, the second factor. Gives the key and the opened second factor, or throws Abgelehnt.
   * `vorCode` runs after a right password and before a code is looked at; it may throw to slow down guessing.
   */
  async function beweis(passwort, code, vorCode) {
    const schluessel = k && (await kennwort.pruefe(k.kennwort, passwort));
    if (!schluessel) throw FALSCH();
    if (!k.zweiter) return { schluessel, zweiter: null };
    if (!code) throw new Abgelehnt(401, 'zweiter', 'Bitte gib den Code aus deiner Authenticator-App ein.');
    vorCode?.();
    const z = kennwort.oeffne(schluessel, k.zweiter), e = glatt(code);
    const schritt = totp.pruefe(Buffer.from(z.geheimnis, 'base64'), e, z.schritt, jetzt());
    if (schritt !== null) z.schritt = schritt;
    else {
      const i = /^[A-Z2-7]{16}$/.test(e) ? z.ersatz.findIndex((s) => gleich(s, summe(e).toString('base64'))) : -1;
      if (i < 0) throw new Abgelehnt(401, 'zweiter', 'Der Code stimmt nicht oder wurde schon benutzt.', { falsch: true });
      z.ersatz.splice(i, 1);
      melde(`Ein Ersatzcode wurde benutzt, ${z.ersatz.length} sind übrig.`);
    }
    // used up on the disk before it counts
    await speichern({ ...k, zweiter: kennwort.verschliesse(schluessel, z) });
    return { schluessel, zweiter: z };
  }

  return {
    eingerichtet: () => !!k,
    zweiter: () => !!k?.zweiter,
    /** Sessions belong to one state of the account; a new password or second factor makes a new state and ends all others. */
    stand: () => k?.stand ?? null,

    einrichten: (code, passwort) => dran(async () => {
      if (k) throw new Abgelehnt(409, 'eingerichtet', 'Das Konto ist schon eingerichtet.');
      const soll = glatt((await lies(codeDatei)) ?? '');
      if (!soll || !gleich(glatt(code), soll)) throw new Abgelehnt(400, 'code', 'Der Einrichtungscode stimmt nicht. Er steht im Log des Containers.');
      const m = kennwort.mangel(passwort);
      if (m) throw new Abgelehnt(400, m.fehler, m.text, { codeRichtig: true });
      await speichern({ version: 1, stand: neuerStand(), kennwort: (await kennwort.neu(passwort)).eintrag, zweiter: null });
      // the account counts from here on; a file that cannot be deleted is worthless and goes at the next start
      await rm(codeDatei, { force: true }).catch((f) => melde('Die Datei mit dem Einrichtungscode ließ sich nicht löschen: ' + f.code));
      melde('Das Konto ist eingerichtet.');
      return k.stand;
    }),

    // All of these give the state they were proved against: a session made from it is void if the password changes in between
    anmelden: (passwort, code, vorCode) => dran(async () => { await beweis(passwort, code, vorCode); return k.stand; }),

    passwort: (alt, neu, code, vorCode) => dran(async () => {
      const m = kennwort.mangel(neu); // before a one-time code is used up
      if (m) throw new Abgelehnt(400, m.fehler, m.text);
      const b = await beweis(alt, code, vorCode), n = await kennwort.neu(neu);
      await speichern({ ...k, stand: neuerStand(), kennwort: n.eintrag, zweiter: b.zweiter && kennwort.verschliesse(n.schluessel, b.zweiter) });
      melde('Das Passwort wurde geändert, alle anderen Sitzungen sind beendet.');
      return k.stand;
    }),

    zweiterBeginnen: (passwort) => dran(async () => {
      if (k?.zweiter) throw new Abgelehnt(409, 'schon', 'Der zweite Faktor ist schon eingeschaltet.');
      await beweis(passwort);
      return totp.neuesGeheimnis();
    }),

    zweiterBestaetigen: (passwort, geheimnis, code) => dran(async () => {
      if (k?.zweiter) throw new Abgelehnt(409, 'schon', 'Der zweite Faktor ist schon eingeschaltet.');
      const { schluessel } = await beweis(passwort), schritt = totp.pruefe(geheimnis, glatt(code), -1, jetzt());
      if (schritt === null) throw new Abgelehnt(400, 'zweiter', 'Der Code stimmt nicht. Bitte prüfe auch die Uhrzeit des Handys.');
      const codes = Array.from({ length: ERSATZCODES }, neuerCode);
      const z = { geheimnis: geheimnis.toString('base64'), schritt, ersatz: codes.map((c) => summe(glatt(c)).toString('base64')) };
      await speichern({ ...k, stand: neuerStand(), zweiter: kennwort.verschliesse(schluessel, z) });
      melde('Der zweite Faktor ist eingeschaltet.');
      return { codes, stand: k.stand };
    }),

    zweiterAus: (passwort, code, vorCode) => dran(async () => {
      await beweis(passwort, code, vorCode);
      await speichern({ ...k, stand: neuerStand(), zweiter: null });
      melde('Der zweite Faktor ist ausgeschaltet.');
      return k.stand;
    }),
  };
}
