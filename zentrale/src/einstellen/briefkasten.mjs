// The mailbox shared with the helper on Windows: two folders. "auftrag" holds at most one request and is written here, "antwort"
// holds the state the helper writes and is mounted read-only. No path and no code of the owner ever goes in; a request only
// names what to do and, for a change of the folder, the mark the helper itself gave to the folder chosen in its window.
import { randomBytes } from 'node:crypto';
import { lstat, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { schreibe } from '../anmeldung/ablage.mjs';

const MAX = 1024 * 1024, STILL = 30_000;
export const WAS = ['waehlen', 'wechseln', 'senden', 'beenden'];
const text = (s, max) => (typeof s === 'string' ? s.slice(0, max) : null);
const zahl = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null);
const hex = (s) => (/^[0-9a-f]{32}$/.test(s ?? '') ? s : null);

/** Only the agreed fields, in the agreed form; null when it is something else. */
export function pruefe(j) {
  if (!j || typeof j !== 'object' || j.fassung !== 1 || !zahl(j.zeit)) return null;
  const a = j.auftrag, v = a?.vorschau, o = j.ordner;
  return {
    zeit: j.zeit,
    ordner: o && typeof o.pfad === 'string' ? { pfad: text(o.pfad, 500), da: o.da === true, anzahl: zahl(o.anzahl) ?? 0, namen: Array.isArray(o.projekte) ? o.projekte.slice(0, 2000).filter((p) => typeof p?.name === 'string').map((p) => ({ name: p.name, repo: text(p.repo, 100), konto: text(p.konto, 100) })) : [] } : null,
    adresse: typeof j.adresse === 'string' && j.adresse ? text(j.adresse, 300) : null,
    auftrag: a && hex(a.id) && WAS.includes(a.was) && ['laeuft', 'fertig', 'fehler'].includes(a.stand) ? {
      id: a.id, was: a.was, stand: a.stand, seit: zahl(a.seit) ?? 0, wahl: hex(a.wahl), pfad: text(a.pfad, 500), abgebrochen: a.abgebrochen === true,
      vorschau: v && typeof v.pfad === 'string' ? { pfad: text(v.pfad, 500), gleich: v.gleich === true, projekte: zahl(v.projekte) ?? 0, namen: (Array.isArray(v.namen) ? v.namen : []).filter((n) => typeof n === 'string').slice(0, 200).map((n) => n.slice(0, 200)) } : null,
      fehler: a.fehler && typeof a.fehler.text === 'string' ? { art: text(a.fehler.art, 30) ?? 'start', text: text(a.fehler.text, 1500) } : null,
    } : null,
  };
}

export function briefkasten({ ordner, jetzt = Date.now }) {
  const AUFTRAG = join(ordner, 'auftrag', 'auftrag.json'), STAND = join(ordner, 'antwort', 'stand.json');
  let letzte = null, gesehen = -Infinity, erster = true;

  /** The state of the helper as last written, or null when it never ran. Half a file cannot be seen, it is renamed into place. */
  async function lesen() {
    let neu = null;
    try {
      const i = await lstat(STAND);
      if (i.isFile() && i.size <= MAX) neu = pruefe(JSON.parse(await readFile(STAND, 'utf8')));
    } catch { /* not there yet, or being replaced right now: the last one counts */ }
    if (neu && neu.zeit !== letzte?.zeit) {
      // Two clocks: whether the helper lives is seen by its time changing. Only the first look has to believe the time itself.
      if (!erster || Math.abs(jetzt() - neu.zeit) < STILL) gesehen = jetzt();
      letzte = neu;
    }
    if (neu) erster = false;
    return letzte;
  }
  return {
    lesen,
    letzte: () => letzte,
    lebt: () => jetzt() - gesehen < STILL,
    async legen(was, id, mehr = {}) { await schreibe(AUFTRAG, JSON.stringify({ fassung: 1, id, was, zeit: jetzt(), ...mehr })); },
    /** So that a request nobody took is not carried out much later. */
    wegnehmen: () => rm(AUFTRAG, { force: true }),
    neueId: () => randomBytes(16).toString('hex'),
  };
}
