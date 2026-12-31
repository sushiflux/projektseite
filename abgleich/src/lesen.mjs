// Reads the projects on this PC, only reading, never following a link. A mounted Windows folder reports no changes, so time and
// size are looked at again and again: the few small files often, the mockups slowly and with pauses. Contents are only read
// when time or size have changed.
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as warte } from 'node:timers/promises';
import auslesen from '../../server/njs/auslesen.js';
import { ordnerArt } from '../../pruefer/src/auswahl.mjs';
import { CPP_LISTE } from '../../pruefer/src/lesen/cpp.mjs';
import { art, begrenzt, bereinigt, GRENZEN, MARKE_EBENEN, mussBereinigt, ohneZusammenstoss, ordnerErlaubt, passt } from '../../zentrale/src/quellen/erlaubt.mjs';

const EINTRAEGE = 100_000, LOGENDE = 16384, LOGTAGE = 131072; // as the web server reads it, see projekte.js
const RUHE = 4000; // ms a mockup folder must be untouched before it is sent, so that a page being written does not travel half done
/** Something could not be read just now: what was known before stays valid. */
export class Unlesbar extends Error {}

/** Pauses in proportion to the work done, so that a long pass uses only this share of the time. */
export function drossel(anteil) {
  let seit = performance.now();
  return async () => {
    const arbeit = performance.now() - seit;
    if (arbeit < 20) return;
    await warte(arbeit * (1 / anteil - 1));
    seit = performance.now();
  };
}

export function leser({ wurzel, last = 0.25, jetzt = Date.now }) {
  const ort = (projekt, pfad) => join(wurzel, projekt, ...pfad.split('/'));
  const weg = (f) => ['ENOENT', 'ENOTDIR'].includes(f.code);
  const info = async (projekt, pfad) => { try { return await lstat(ort(projekt, pfad)); } catch (f) { if (weg(f)) return null; throw new Unlesbar(f.code); } };
  const inhalt = async (projekt, pfad) => { try { return await readdir(pfad ? ort(projekt, pfad) : join(wurzel, projekt), { withFileTypes: true }); } catch (f) { if (weg(f)) return []; throw new Unlesbar(f.code); } };

  /** Projects in the folder. An empty or unreadable one is an error: it must never look as if everything had been deleted. */
  async function projekte() {
    let alle;
    try { alle = await readdir(wurzel, { withFileTypes: true }); } catch (f) { throw new Unlesbar(f.code); }
    const namen = alle.filter((x) => x.isDirectory() && ordnerErlaubt(x.name)).map((x) => x.name).sort();
    if (!namen.length) throw new Unlesbar('leer');
    return namen.slice(0, GRENZEN.projekte);
  }

  /** Opens an ordinary file that still is what the list says; null when it has changed. */
  async function oeffne(projekt, pfad, groesse, zeit) {
    let f;
    try {
      f = await open(ort(projekt, pfad), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      const i = await f.stat();
      if (i.isFile() && i.size === groesse && Math.floor(i.mtimeMs) === zeit) return f;
    } catch { /* gone, locked or a link meanwhile */ }
    await f?.close();
    return null;
  }

  const speicher = new Map(); // project -> Map(path -> [size, time, change time, sha256, size of what is sent])
  /** List entry [path, size, time, sha256] of a file; the checksum comes from the last time when nothing has changed. */
  async function eintrag(projekt, pfad, i, takt) {
    const alle = speicher.get(projekt) ?? speicher.set(projekt, new Map()).get(projekt), alt = alle.get(pfad), zeit = Math.floor(i.mtimeMs);
    if (alt && alt[0] === i.size && alt[1] === zeit && alt[2] === i.ctimeMs) return [pfad, alt[4], zeit, alt[3]];
    const f = await oeffne(projekt, pfad, i.size, zeit);
    if (!f) throw new Unlesbar('unruhig');
    const summe = createHash('sha256');
    let da = 0;
    try {
      if (mussBereinigt(pfad)) { const b = bereinigt(await f.readFile()); summe.update(b); da = b.length; } else {
        const puffer = Buffer.allocUnsafe(Math.min(1 << 20, i.size));
        while (da < i.size) { const { bytesRead } = await f.read(puffer, 0, Math.min(puffer.length, i.size - da), da); if (!bytesRead) break; summe.update(puffer.subarray(0, bytesRead)); da += bytesRead; await takt?.(); }
        if (da !== i.size) throw new Unlesbar('unruhig');
      }
    } catch (g) { throw g instanceof Unlesbar ? g : new Unlesbar(g.code); } finally { await f.close(); }
    const sha = summe.digest('hex');
    // written just now: it may change again within the same moment, so it is read once more next time
    if (jetzt() - i.mtimeMs > 2000) alle.set(pfad, [i.size, zeit, i.ctimeMs, sha, da]);
    return [pfad, da, zeit, sha];
  }

  /** Files below a folder: [[path, lstat]]. `betreten` and `will` decide by name. */
  async function gehe(projekt, start, betreten, will, takt) {
    const offen = [start], aus = [];
    let menge = 0;
    while (offen.length) {
      const o = offen.pop();
      const eintraege = await inhalt(projekt, o);
      await takt();
      for (const x of eintraege) {
        if (++menge > EINTRAEGE) throw new Unlesbar('viele');
        const pfad = o ? o + '/' + x.name : x.name;
        if (x.isDirectory()) { if (pfad.split('/').length < GRENZEN.tiefe && betreten(pfad, x.name)) offen.push(pfad); } else if (x.isFile() && will(art(pfad))) {
          const i = await info(projekt, pfad);
          await takt();
          if (i?.isFile() && passt(art(pfad), i.size)) aus.push([pfad, i]);
        }
      }
    }
    return aus;
  }
  const istOrdner = async (projekt, pfad) => (await info(projekt, pfad))?.isDirectory() ?? false;

  /** The whole mockup folder as a list, or null while somebody is still writing in it. */
  async function mockups(projekt, eilig) {
    const takt = drossel(eilig ? 0.6 : last);
    if (!await istOrdner(projekt, 'intern') || !await istOrdner(projekt, 'intern/mockups')) { vergiss(projekt, new Set(), 'mockup'); return []; }
    const funde = await gehe(projekt, 'intern/mockups', (_, n) => n[0] !== '.', (a) => a === 'mockup', takt);
    if (funde.some(([, i]) => Math.abs(jetzt() - i.mtimeMs) < RUHE)) return null;
    const liste = [];
    for (const [pfad, i] of funde) liste.push(await eintrag(projekt, pfad, i, takt));
    vergiss(projekt, new Set(funde.map((x) => x[0])), 'mockup');
    return begrenzt(ohneZusammenstoss(liste), 'mockups');
  }
  function vergiss(projekt, bleibt, a) { const m = speicher.get(projekt); if (m) for (const p of m.keys()) if (!bleibt.has(p) && (a === 'mockup') === p.startsWith('intern/mockups/')) m.delete(p); }

  /** Paths of package lists and logos: rarely new, so searched for only now and then. */
  async function suchePakete(projekt, eilig) {
    const takt = drossel(eilig ? 0.6 : last);
    const pakete = await gehe(projekt, '', (_, n) => ordnerArt(n) === 'ja', (a) => a === 'paket' || a === 'marke', takt);
    const marken = await istOrdner(projekt, 'branding') ? await gehe(projekt, 'branding', (p, n) => n[0] !== '.' && p.split('/').length <= MARKE_EBENEN, (a) => a === 'marke', takt) : [];
    if (await istOrdner(projekt, 'third_party') && (await info(projekt, CPP_LISTE))?.isFile()) pakete.push([CPP_LISTE]);
    return [...new Set([...pakete, ...marken].map((x) => x[0]))];
  }

  const logs = new Map(); // project -> [size, time, change time, what was read], so that an unchanged log is not read again
  /** From the end of Git's log: { zeit: time of the last entry or null, bekannt, tage }, and nothing else of it. */
  async function gitLog(projekt) {
    const i = await info(projekt, '.git/logs/HEAD'), nichts = { zeit: null, bekannt: true, tage: [] };
    if (!i?.isFile() || !i.size) return nichts;
    const zeit = Math.floor(i.mtimeMs), alt = logs.get(projekt);
    if (alt && alt[0] === i.size && alt[1] === zeit && alt[2] === i.ctimeMs) return alt[3];
    const f = await oeffne(projekt, '.git/logs/HEAD', i.size, zeit);
    if (!f) throw new Unlesbar('unruhig');
    try {
      const n = Math.min(i.size, LOGTAGE), { buffer, bytesRead } = await f.read(Buffer.alloc(n), 0, n, i.size - n), gelesen = buffer.subarray(0, bytesRead);
      const ende = gelesen.subarray(Math.max(0, gelesen.length - LOGENDE)).toString('utf8').replace(/\n+$/, ''), von = ende.lastIndexOf('\n');
      const m = von < 0 && i.size > LOGENDE ? null : /^[0-9a-f]{40,64} [0-9a-f]{40,64} [^\t]*> (\d{1,11}) [+-]\d{4}(?:\t|$)/.exec(ende.slice(von + 1));
      const arbeit = auslesen.logArbeit(gelesen.toString('utf8'), n === i.size);
      const wert = { zeit: m && Number(m[1]) > 0 ? Number(m[1]) * 1000 : null, bekannt: arbeit.bekannt, tage: arbeit.tage };
      if (jetzt() - i.mtimeMs > 2000) logs.set(projekt, [i.size, zeit, i.ctimeMs, wert]);
      return wert;
    } finally { await f.close(); }
  }
  /** Account and repository from the address of "origin". */
  async function herkunft(projekt) {
    const i = await info(projekt, '.git/config');
    if (!i?.isFile() || i.size > 65536) return { konto: null, repo: null };
    const f = await oeffne(projekt, '.git/config', i.size, Math.floor(i.mtimeMs));
    if (!f) throw new Unlesbar('unruhig');
    try {
      const m = /^\s*url\s*=\s*(?:https:\/\/(?:[^@/\s]+@)?|git@|ssh:\/\/git@)[\w.-]+[/:]([\w.-]{1,100})\/([\w.-]{1,100}?)(?:\.git)?\s*$/m.exec((await f.readFile()).toString('utf8'));
      return m ? { konto: m[1].toLowerCase(), repo: m[2] } : { konto: null, repo: null };
    } finally { await f.close(); }
  }

  /** The small files of a project: { dateien, zuletzt, arbeitstage, konto, repo, heiss }. `heiss` changes as soon as the mockup page itself has been written anew. */
  async function klein(projekt, bekannt) {
    const oben = await inhalt(projekt, ''), hat = (n) => oben.some((x) => x.name === n && x.isDirectory()), dateien = [];
    const dazu = async (pfad) => { const i = await info(projekt, pfad), a = art(pfad); if (a && i?.isFile() && passt(a, i.size)) dateien.push(await eintrag(projekt, pfad, i)); return i; };
    for (const x of oben) if (x.isFile() && art(x.name) === 'changelog') await dazu(x.name);
    let heiss = '';
    if (hat('intern')) {
      await dazu('intern/ROADMAP.md');
      await dazu('intern/CHANGELOG.kurz.md');
      for (const p of ['intern/mockups/index.html', 'intern/mockups/_zentrale/daten.js']) { const i = await info(projekt, p); heiss += i ? i.mtimeMs + '/' + i.size + ' ' : '- '; }
    }
    for (const p of bekannt) await dazu(p);
    vergiss(projekt, new Set(dateien.map((x) => x[0])), 'klein');
    const git = hat('.git'), log = git ? await gitLog(projekt) : { zeit: null, bekannt: true, tage: [] };
    // the days with work as "YYYY-MM-DD +0100"; the roadmap travels with its time, the server adds its day itself
    const arbeitstage = log.bekannt ? auslesen.arbeitstage(log.tage, jetzt()).map((t) => t.join(' ')) : null;
    return { dateien: begrenzt(ohneZusammenstoss(dateien), 'klein'), zuletzt: log.zeit, arbeitstage, ...(git ? await herkunft(projekt) : { konto: null, repo: null }), heiss };
  }

  /** Bytes of a listed file from one place on; null when it is no longer the file in the list. */
  async function stueck(projekt, [pfad, groesse, zeit], ab, laenge) {
    const i = await info(projekt, pfad).catch(() => null);
    if (!i?.isFile() || Math.floor(i.mtimeMs) !== zeit) return null;
    const f = await oeffne(projekt, pfad, i.size, zeit);
    if (!f) return null;
    try {
      if (mussBereinigt(pfad)) { const b = bereinigt(await f.readFile()); return b.length === groesse ? b.subarray(ab, ab + laenge) : null; }
      if (i.size !== groesse) return null;
      const b = Buffer.allocUnsafe(laenge);
      let da = 0;
      while (da < laenge) { const { bytesRead } = await f.read(b, da, laenge - da, ab + da); if (!bytesRead) return null; da += bytesRead; }
      return b;
    } catch { return null; } finally { await f.close(); }
  }
  return { projekte, klein, mockups, suchePakete, stueck, speicher };
}
