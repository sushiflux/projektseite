// Source "ordner": projects as folders below one root, read-only. Another source (GitHub) offers the same five functions:
//   projekte()                      -> [name]
//   dateien(projekt, auswahl)       -> { pfade, ausgelassen, voll }   paths relative to the project, with "/"
//   lesen(projekt, pfad, max)       -> Buffer, or throws Lesefehler
//   zustand(projekt, pfad)          -> { groesse, zeit } of an ordinary file, or null; a change of the file changes one of them
//   eigentuemer(projekt)            -> account the repository belongs to, or null
//   ohneQuellcode(projekt)          -> true when only the package lists are here, so nothing can be said about keys in the code
import { constants } from 'node:fs';
import { lstat, open, readdir, readlink } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { GRENZEN, Klartext } from '../einstellungen.mjs';

export class Lesefehler extends Error {
  constructor(grund) { super(grund); this.grund = grund; }
}

const SELTSAM = /[\u0000-\u001f\u007f\u2028\u2029\ufffd]/;

/** `weitere`: a second root with projects fetched from GitHub, or null. A folder of the first root with the same name wins. */
export function ordnerQuelle(hier, weitere = null) {
  let dort = new Set();
  const wurzelVon = (projekt) => (dort.has(projekt) ? weitere : hier);
  const lies = async (wurzel) => (await readdir(wurzel, { withFileTypes: true })).filter((e) => e.isDirectory() && !/^[._]/.test(e.name) && !SELTSAM.test(e.name)).map((e) => e.name);
  async function projekte() {
    let namen;
    // same rule as the web server: no links, nothing hidden
    try { namen = await lies(hier); } catch (fehler) { throw new Klartext('Der Projektordner ist nicht lesbar: ' + fehler.code); }
    const gleich = (n) => n.normalize('NFC').toLowerCase(), da = new Set(namen.map(gleich));
    // missing is the usual case: nothing was ever fetched from GitHub
    dort = new Set(weitere ? (await lies(weitere).catch(() => [])).filter((n) => !da.has(gleich(n))) : []);
    return [...namen, ...dort].sort();
  }

  async function dateien(projekt, auswahl, frist = Date.now() + GRENZEN.sammelnMs) {
    const pfade = [], ausgelassen = [];
    let ebene = [''], eintraege = 0, voll = null;
    for (let tiefe = 0; ebene.length && !voll; tiefe++) {
      const naechste = [];
      if (tiefe > GRENZEN.tiefe) { voll = 'tiefe'; break; }
      while (ebene.length && !voll) {
        // several folders at once: a mounted Windows drive answers slowly
        const gruppe = ebene.splice(0, 16);
        const inhalte = await Promise.all(gruppe.map((o) => readdir(join(wurzelVon(projekt), projekt, o), { withFileTypes: true }).catch((fehler) => {
          if (o === '') throw new Klartext('Der Projektordner ist nicht lesbar: ' + fehler.code);
          ausgelassen.push({ pfad: o, art: 'unlesbar' });
          return [];
        })));
        gruppe.forEach((o, i) => {
          for (const e of inhalte[i]) {
            if (++eintraege > GRENZEN.eintraege) { voll = 'eintraege'; return; }
            const pfad = o ? o + '/' + e.name : e.name;
            if (e.isDirectory()) {
              const art = auswahl.ordner(e.name);
              if (art !== 'ja') { if (art === 'versuch') ausgelassen.push({ pfad, art }); continue; }
              if (SELTSAM.test(e.name) || pfad.length > GRENZEN.pfadLaenge) { ausgelassen.push({ pfad: o || '.', art: 'name' }); continue; }
              naechste.push(pfad);
            } else if (e.isFile() && auswahl.datei(e.name)) {
              // links are neither files nor folders here, so they are never followed
              if (SELTSAM.test(e.name) || pfad.length > GRENZEN.pfadLaenge) { ausgelassen.push({ pfad: o || '.', art: 'name' }); continue; }
              if (pfade.length >= GRENZEN.dateien) { voll = 'dateien'; return; }
              pfade.push(pfad);
            }
          }
        });
        if (Date.now() > frist) voll = 'zeit';
      }
      ebene = naechste;
    }
    return { pfade: pfade.sort(), ausgelassen, voll };
  }

  async function lesen(projekt, pfad, max) {
    const basis = join(wurzelVon(projekt), projekt), teile = pfad.split('/');
    if (teile.some((t) => !t || t === '.' || t === '..')) throw new Lesefehler('verweis');
    let datei;
    try {
      let ort = basis;
      for (const teil of teile) { ort = join(ort, teil); if ((await lstat(ort)).isSymbolicLink()) throw new Lesefehler('verweis'); }
      // non-blocking, so that a pipe in place of a file cannot hold up the run
      datei = await open(ort, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
      const info = await datei.stat();
      if (!info.isFile()) throw new Lesefehler('verweis');
      if (info.size > max) throw new Lesefehler('gross');
      if (process.platform === 'linux') {
        // a folder swapped for a link between the check and the opening is noticed here
        const echt = await readlink('/proc/self/fd/' + datei.fd);
        if (!echt.startsWith(basis + sep)) throw new Lesefehler('verweis');
      }
      const inhalt = Buffer.alloc(info.size);
      let voll = 0;
      while (voll < info.size) {
        const { bytesRead } = await datei.read(inhalt, voll, info.size - voll, voll);
        if (!bytesRead) break;
        voll += bytesRead;
      }
      return inhalt.subarray(0, voll);
    } catch (fehler) {
      if (fehler instanceof Lesefehler) throw fehler;
      throw new Lesefehler(fehler.code === 'ENOENT' ? 'weg' : 'unlesbar');
    } finally { await datei?.close(); }
  }

  async function zustand(projekt, pfad) {
    try { const i = await lstat(join(wurzelVon(projekt), projekt, ...pfad.split('/'))); return i.isFile() ? { groesse: i.size, zeit: i.mtimeMs } : null; } catch { return null; }
  }

  /** Only the account name from the address of "origin", so that the owner's own packages and images are never asked for. */
  async function eigentuemer(projekt) {
    try {
      const text = (await lesen(projekt, '.git/config', 64 * 1024)).toString('utf8');
      return /^\s*url\s*=\s*(?:https:\/\/(?:[^@/\s]+@)?|git@|ssh:\/\/git@)[\w.-]+[/:]([\w.-]{1,100})\//m.exec(text)?.[1].toLowerCase() ?? null;
    } catch { return null; }
  }

  return { projekte, dateien, lesen, zustand, eigentuemer, ohneQuellcode: (projekt) => dort.has(projekt) };
}
