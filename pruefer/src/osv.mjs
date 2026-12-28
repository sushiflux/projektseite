// Known vulnerabilities and malicious packages: OSV-Scanner with databases downloaded beforehand. It runs without any network
// question, so the list of packages never leaves this machine.
import { mkdir, mkdtemp, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { liesJson, schreibe } from './ablage.mjs';
import { MITGELIEFERT } from './auswahl.mjs';
import { GRENZEN, Klartext } from './einstellungen.mjs';
import { starte } from './prozess.mjs';
import { zipSchreiben } from './zip.mjs';

/** Number of entries of a zip file, from its last block; 0 when the file is cut off or no zip file. */
export async function zipEintraege(pfad) {
  let d;
  try {
    d = await open(pfad);
    const { size } = await d.stat(), n = Math.min(size, 65_557 + 20), ende = Buffer.alloc(n);
    await d.read(ende, 0, n, size - n);
    const i = ende.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
    if (i < 0) return 0;
    const zahl = ende.readUInt16LE(i + 10), verzeichnis = ende.readUInt32LE(i + 12), beginn = ende.readUInt32LE(i + 16);
    if (zahl !== 0xffff && beginn !== 0xffffffff) return beginn + verzeichnis <= size ? zahl : 0;
    // more than 65535 entries: the larger block stands before it
    const j = ende.lastIndexOf(Buffer.from('PK\x06\x06', 'latin1'));
    return j < 0 ? 0 : Number(ende.readBigUInt64LE(j + 32));
  } catch { return 0; } finally { await d?.close(); }
}

export function osv({ e, netz, melde }) {
  const wurzel = join(e.datenbank, 'osv'), stand = new Map();

  /** Makes the database of one ecosystem usable; { alter } in ms. Throws when there is no whole, recent one. */
  async function datenbank(oeko, frisch = e.zeiten.frisch) {
    if (stand.has(oeko)) return stand.get(oeko);
    const ordner = join(wurzel, 'osv-scalibr', oeko), ziel = join(ordner, 'all.zip'), zettel = join(ordner, 'stand.json');
    const mindestens = e.mindestens[oeko] ?? 1;
    await mkdir(ordner, { recursive: true });
    const alt = await liesJson(zettel);
    const ganz = async (datei, groesse) => { const info = await stat(datei).catch(() => null); return !!info && (groesse === undefined || info.size === groesse) && (await zipEintraege(datei)) >= mindestens; };
    const brauchbar = !!alt && (await ganz(ziel, alt.groesse));
    if (alt && !brauchbar) melde(`Die Datenbank ${oeko} ist beschädigt und wird neu geladen.`);
    if (!brauchbar || Date.now() - alt.geprueft >= frisch || alt.geprueft > Date.now()) {
      const neu = join(ordner, 'neu.zip');
      try {
        const a = await netz.datei(e.adressen.osv + '/' + encodeURIComponent(oeko) + '/all.zip', neu, { etag: brauchbar ? alt.etag : null, max: 2 ** 31, frist: GRENZEN.datenbankMs });
        if (a.status === 304) await schreibe(zettel, JSON.stringify({ ...alt, geprueft: Date.now() }));
        else {
          if (!(await ganz(neu))) throw new Error('leer oder abgeschnitten');
          await rename(neu, ziel);
          await schreibe(zettel, JSON.stringify({ etag: a.etag, groesse: a.groesse, geprueft: Date.now() }));
          melde(`Datenbank ${oeko} geladen (${Math.round(a.groesse / 1e6)} MB).`);
        }
      } catch (fehler) {
        await rm(neu, { force: true });
        melde(`Datenbank ${oeko} nicht geladen: ${fehler.message}`);
        if (!brauchbar || Date.now() - alt.geprueft > e.zeiten.notvorrat) throw new Klartext(`Die Datenbank der Sicherheitslücken für ${oeko} ließ sich nicht laden.`);
      }
    }
    const ergebnis = { alter: Date.now() - ((await liesJson(zettel))?.geprueft ?? 0) };
    stand.set(oeko, ergebnis);
    return ergebnis;
  }

  async function scanne(ordner, dateien, liste, woher = wurzel) {
    const aus = join(ordner, 'ergebnis.json');
    await rm(aus, { force: true });
    const a = await starte(e.osv, ['scan', 'source', '--offline', '--no-resolve', '--no-call-analysis', 'all', '--all-packages', '--format', 'json', '--output-file', aus,
      ...dateien.flatMap((d) => ['--lockfile', d.ort]), ...(liste ? ['--lockfile', 'osv-scanner:' + liste] : [])],
    { ms: GRENZEN.scanMs, env: { OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY: woher, TMPDIR: ordner, HOME: ordner } });
    // 0 nothing found, 1 something found, 128 no packages. Everything else is a failure, even though a result is printed then too.
    if (a.code === 128) return [];
    if (a.code !== 0 && a.code !== 1) throw new Error('OSV-Scanner endete mit ' + a.code + ': ' + a.fehlertext.split('\n').at(-1));
    if ((await stat(aus)).size > GRENZEN.werkzeugAusgabe) throw new Error('Ausgabe des OSV-Scanners zu groß');
    const j = JSON.parse(await readFile(aus, 'utf8'));
    if (!Array.isArray(j.results)) throw new Error('OSV-Scanner lieferte kein Ergebnis');
    return j.results;
  }

  /**
   * Checks lockfiles [{ pfad, inhalt, pakete, dev, entwicklung }] and single packages [{ oeko, name, version, wo }].
   * { pakete: [{ oeko, name, version, wo, dev, gruppen, eintraege }], kaputt: [pfad] }
   */
  async function pruefe(sperrdateien, einzelne) {
    if (!sperrdateien.length && !einzelne.length) return { pakete: [], kaputt: [] };
    await mkdir(join(e.datenbank, 'tmp'), { recursive: true });
    const ordner = await mkdtemp(join(e.datenbank, 'tmp', 'osv-'));
    try {
      const dateien = [];
      for (const [i, s] of sperrdateien.entries()) {
        // numbered folders: no name out of a project ever reaches the scanner
        const ort = join(ordner, String(i), basename(s.pfad).toLowerCase() === 'cargo.lock' ? 'Cargo.lock' : basename(s.pfad));
        await mkdir(join(ordner, String(i)));
        await writeFile(ort, s.inhalt);
        dateien.push({ ort, s });
      }
      let liste = null;
      if (einzelne.length) {
        liste = join(ordner, 'einzelne.json');
        await writeFile(liste, JSON.stringify({ results: [{ packages: einzelne.map((p) => ({ package: { name: p.name, version: p.version, ecosystem: p.oeko } })) }] }));
      }
      const kaputt = [];
      let ergebnisse;
      try { ergebnisse = await scanne(ordner, dateien, liste); } catch (fehler) {
        if (dateien.length + (liste ? 1 : 0) < 2) throw fehler;
        // one broken file must not hide the others: each on its own, and when none works it is the scanner that failed
        ergebnisse = [];
        for (const d of dateien) try { ergebnisse.push(...await scanne(ordner, [d], null)); } catch { kaputt.push(d); }
        if (liste) ergebnisse.push(...await scanne(ordner, [], liste));
        else if (kaputt.length === dateien.length) throw fehler;
      }
      const pakete = [], gezaehlt = new Map();
      for (const r of ergebnisse) {
        const d = dateien.find((x) => r.source?.path === x.ort);
        for (const p of r.packages ?? []) {
          const { name, version, ecosystem } = p.package ?? {};
          if (typeof name !== 'string' || typeof version !== 'string') continue;
          const orte = d ? [d.s.pfad] : einzelne.filter((x) => x.name === name && x.version === version).map((x) => x.wo);
          const gruppen = p.dependency_groups ?? [];
          pakete.push({ oeko: ecosystem, name, version, wo: orte, dev: MITGELIEFERT.has(name) && !d?.s.dev ? false : d ? d.s.dev || !!d.s.entwicklung?.has(name + '@' + version) || (gruppen.length > 0 && gruppen.every((g) => /^(dev|develop|development|test)$/.test(g))) : einzelne.filter((x) => x.name === name && x.version === version).every((x) => x.dev),
            gruppen: p.groups ?? [], eintraege: p.vulnerabilities ?? [] });
          gezaehlt.set(d ?? liste, (gezaehlt.get(d ?? liste) ?? 0) + 1);
        }
      }
      // cross-check with the own count: a file full of packages of which the scanner saw none is no "all good"
      for (const d of dateien) if (d.s.pakete > 0 && !gezaehlt.get(d) && !kaputt.includes(d)) throw new Error('OSV-Scanner hat in einer Sperrdatei nichts gelesen');
      if (liste && !gezaehlt.get(liste)) throw new Error('OSV-Scanner hat die Paketliste nicht gelesen');
      return { pakete, kaputt: kaputt.map((d) => d.s.pfad) };
    } finally { await rm(ordner, { recursive: true, force: true }); }
  }

  /**
   * Lets the scanner rate and group records already known to fit (its rating knows every CVSS version): for each list of records
   * { gruppen, eintraege }. They are put into a small database of their own, under an invented package.
   */
  async function bewerte(listen) {
    if (!listen.length) return [];
    await mkdir(join(e.datenbank, 'tmp'), { recursive: true });
    const ordner = await mkdtemp(join(e.datenbank, 'tmp', 'osv-'));
    try {
      const ort = join(ordner, 'db', 'osv-scalibr', 'npm'), dateien = {};
      listen.forEach((l, i) => { for (const [n, x] of l.entries()) dateien[`${i}-${n}.json`] = JSON.stringify({ schema_version: '1.7.0', modified: '2000-01-01T00:00:00Z', ...x, affected: [{ package: { ecosystem: 'npm', name: 'nummer-' + i }, versions: ['1.0.0'] }] }); });
      await mkdir(ort, { recursive: true });
      await writeFile(join(ort, 'all.zip'), zipSchreiben(dateien));
      const liste = join(ordner, 'einzelne.json');
      await writeFile(liste, JSON.stringify({ results: [{ packages: listen.map((_, i) => ({ package: { name: 'nummer-' + i, version: '1.0.0', ecosystem: 'npm' } })) }] }));
      const pakete = (await scanne(ordner, [], liste, join(ordner, 'db'))).flatMap((r) => r.packages ?? []);
      return listen.map((l, i) => {
        const p = pakete.find((x) => x.package?.name === 'nummer-' + i);
        if ((p?.vulnerabilities ?? []).length !== l.length) throw new Error('OSV-Scanner hat Meldungen ausgelassen');
        return { gruppen: p.groups ?? [], eintraege: p.vulnerabilities };
      });
    } finally { await rm(ordner, { recursive: true, force: true }); }
  }

  return { datenbank, pruefe, bewerte, neuerLauf: () => stand.clear() };
}
