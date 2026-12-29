// Connects this PC with the Projektseite on a server, once: the PC code from the log there becomes the shared key.
//   node verbinden.mjs       address in ABGLEICH_ADRESSE, the code (or nothing) on stdin, the key goes to the folder ABGLEICH_ORDNER
// Ends with 0 when the connection works, 3 when only the code is missing, 1 for everything else; the last line says why.
// With a key that still works no code is needed, so the same command also connects again.
import { open, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { glatt, istCode } from '../../zentrale/src/code.mjs';
import { ableiten, ENDE, LAENGE, neuesPaar, START } from '../../zentrale/src/quellen/kopplung.mjs';
import { schluesselLesen, WEG } from '../../zentrale/src/quellen/nachricht.mjs';
import { ablehnung, adresseLesen, schicke, sender, Sendefehler } from './senden.mjs';

export const DATEI = 'abgleich-schluessel', NEU = DATEI + '.neu';
const WO = 'Der PC-Code steht auf Unraid im Log des Containers.';

/** Gives 'schon' (the stored key works) or 'neu' (connected just now), or throws a Sendefehler. */
export async function verbinden({ adresse, code = '', ordner, frist = 10_000, geduld = [1000, 2000, 4000], jetzt = Date.now }) {
  const ziel = adresseLesen(adresse), pfad = (name) => join(ordner, name);
  const lesen = async (name) => { try { return schluesselLesen(await readFile(pfad(name), 'utf8')); } catch { return null; } };
  async function ablegen(schluessel) {
    await rm(pfad(NEU), { force: true });
    const d = await open(pfad(NEU), 'wx', 0o600);
    try { await d.writeFile(schluessel.toString('hex') + '\n'); await d.sync(); } finally { await d.close(); }
  }

  /** Whether the server has this key: { gilt, uhr } or { gilt: false, art }. Only somebody who has it can answer. */
  async function pruefe(schluessel) {
    try { await sender({ adresse, schluessel, jetzt, frist }).sende('probe', {}); return { gilt: true, uhr: null }; } catch (f) {
      if (f.art === 'uhr') return { gilt: true, uhr: f };
      if (f.art === 'schluessel' || f.art === 'aus') return { gilt: false, art: f.art };
      throw f;
    }
  }
  async function geduldig(tun) {
    for (const ms of geduld) try { return await tun(); } catch (f) { if (!['netz', 'beschaeftigt'].includes(f.art)) throw f; await pause(ms); }
    return tun();
  }

  // The second file is left when the last attempt broke off after the server may already have taken the key
  for (const name of [DATEI, NEU]) {
    const schluessel = await lesen(name), p = schluessel && await pruefe(schluessel);
    if (!p?.gilt) continue;
    if (name === NEU) await rename(pfad(NEU), pfad(DATEI));
    if (p.uhr) throw p.uhr;
    return 'schon';
  }

  const belegt = () => new Sendefehler('belegt', 'Unraid ist schon mit einem anderen PC oder mit einem früheren Schlüssel verbunden und nimmt keinen PC-Code an. Wie du neu verbindest, steht in der README unter „Anderer oder verlorener PC“.');
  const c = glatt(code);
  // One pair for the whole run, so that every attempt leads to the same key: a message believed lost may still arrive
  const paar = neuesPaar();
  for (let versuch = 0; versuch < 3; versuch++) {
    const s = await schicke(ziel, WEG + START, Buffer.alloc(0), {}, frist);
    if (s.status === 403 && s.fehler === 'kopplung') throw belegt();
    if (s.status !== 200) throw ablehnung(s);
    if (s.roh.length !== LAENGE) throw new Sendefehler('adresse', 'Unter dieser Adresse antwortet etwas anderes als deine Projektseite.');
    // asked for only now: an address that does not answer or takes nobody is the more important news
    if (!c) throw new Sendefehler('code', 'Zum Verbinden fehlt der PC-Code. ' + WO);
    if (!istCode(c)) throw new Sendefehler('code', 'Das ist kein PC-Code. Er hat 16 Zeichen (A bis Z und 2 bis 7) in vier Gruppen. ' + WO);
    let k;
    try { k = ableiten({ privat: paar.privat, fremd: s.roh, server: s.roh, pc: paar.oeffentlich, code: c }); } catch { throw new Sendefehler('adresse', 'Unter dieser Adresse antwortet etwas anderes als deine Projektseite.'); }
    // Kept before the server can take it: if its answer is lost, the next run finds the key and just uses it
    await ablegen(k.schluessel);
    const a = await schicke(ziel, WEG + ENDE, Buffer.concat([s.roh, paar.oeffentlich, k.beweis]), {}, frist).catch((f) => f);
    // That answer is not protected. What counts is whether the server can use the key.
    let p;
    try { p = await geduldig(() => pruefe(k.schluessel)); } catch (f) { throw f.art === 'netz' || f.art === 'beschaeftigt' ? new Sendefehler(f.art, f.message + ' Die Verbindung brach mittendrin ab. Bitte den Befehl mit demselben PC-Code wiederholen.') : f; }
    if (p.gilt) {
      await rename(pfad(NEU), pfad(DATEI));
      if (p.uhr) throw p.uhr;
      return 'neu';
    }
    // without an answer the message may still be on its way, then the server will have this key
    if (a.status || p.art === 'schluessel') await rm(pfad(NEU), { force: true });
    if (p.art === 'schluessel') throw belegt(); // another PC was faster
    if (a.status === 403) throw new Sendefehler('falsch', 'Unraid nimmt diesen PC-Code nicht an. ' + WO + ' Es gilt der letzte dort, nicht der Einrichtungscode.');
    if (a.status === 429) throw new Sendefehler('warten', 'Zu viele Versuche. Bitte eine Minute warten und den Befehl wiederholen.');
    // otherwise the server was restarted in between or the message never arrived: once more from the start
  }
  throw new Sendefehler('netz', 'Die Verbindung zu Unraid bricht immer wieder ab. Bitte den Befehl gleich noch einmal ausführen.');
}

/** What was piped in; nobody typing or no pipe at all counts as nothing. */
async function eingabe(strom, frist = 5000) {
  if (strom.isTTY) return '';
  let text = '';
  const uhr = setTimeout(() => strom.destroy(), frist);
  try { for await (const t of strom) { text += t; if (text.length > 200) break; } } catch { /* what came counts */ }
  clearTimeout(uhr);
  return text.replace(/[^\x20-\x7e]/g, '').trim(); // line ends, and the mark some shells put in front
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('/abgleich/src/verbinden.mjs')) {
  const env = process.env, melde = (text) => console.log(new Date().toISOString() + ' ' + text);
  try {
    const wie = await verbinden({ adresse: env.ABGLEICH_ADRESSE, code: await eingabe(process.stdin), ordner: env.ABGLEICH_ORDNER || '/schluessel' });
    melde(wie === 'neu' ? 'Dieser PC ist jetzt verbunden, Schlüssel und Uhr passen.' : 'Dieser PC ist schon verbunden, Schlüssel und Uhr passen.');
    process.exit(0);
  } catch (f) {
    melde(f instanceof Sendefehler ? f.message : 'Das Verbinden ist gescheitert (' + (f.code ?? f.name) + ').');
    process.exit(f.art === 'code' ? 3 : 1);
  }
}
