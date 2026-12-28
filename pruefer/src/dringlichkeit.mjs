// Is a vulnerability already used in attacks (CISA KEV), and how likely is that (EPSS)? Both lists are loaded whole, so no
// single CVE number of a project is ever asked for.
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { liesJson, schreibe } from './ablage.mjs';
import { Klartext } from './einstellungen.mjs';

const entpacke = promisify(gunzip);

export function dringlichkeit({ e, netz, melde }) {
  const ordner = join(e.datenbank, 'listen');

  /** Loads a list when needed and reads it; { wert, alter }, or null without a whole, recent copy. */
  async function liste(name, adresse, lies) {
    await mkdir(ordner, { recursive: true });
    const ziel = join(ordner, name), neu = ziel + '.neu', zettel = ziel + '.stand', alt = await liesJson(zettel);
    let wert = alt ? await readFile(ziel).then(lies).catch(() => null) : null;
    if (!wert || Date.now() - alt.geprueft >= e.zeiten.frisch || alt.geprueft > Date.now()) try {
      const a = await netz.datei(adresse, neu, { etag: wert ? alt.etag : null, max: 100 * 1024 * 1024, frist: 120_000 });
      if (a.status !== 304) { wert = await lies(await readFile(neu)); await rename(neu, ziel); }
      await schreibe(zettel, JSON.stringify({ etag: a.status === 304 ? alt.etag : a.etag, geprueft: Date.now() }));
    } catch (fehler) {
      await rm(neu, { force: true });
      melde(`Liste ${name} nicht geladen: ${fehler.message}`);
    }
    const alter = Date.now() - ((await liesJson(zettel))?.geprueft ?? 0);
    return wert && alter < e.zeiten.notvorrat ? { wert, alter } : null;
  }

  const kevLesen = (roh) => {
    const j = JSON.parse(roh.toString('utf8')), cves = new Set((j.vulnerabilities ?? []).map((v) => v?.cveID).filter((c) => typeof c === 'string'));
    if (cves.size < e.mindestens.kev || cves.size < Number(j.count ?? 0) * 0.9) throw new Error('unvollständig');
    return cves;
  };
  const epssLesen = async (roh) => {
    const text = (await entpacke(roh, { maxOutputLength: 200 * 1024 * 1024 })).toString('latin1'), werte = new Map();
    for (const m of text.matchAll(/^(CVE-\d{4}-\d{4,}),([\d.eE-]+),/gm)) werte.set(m[1], Number(m[2]));
    if (werte.size < e.mindestens.epss) throw new Error('unvollständig');
    return werte;
  };

  /** { ausgenutzt(cve), epss(cve), luecken }. Without KEV the order would be wrong, so then the check fails. */
  async function laden() {
    const kev = await liste('kev.json', e.adressen.kev, kevLesen), epss = await liste('epss.csv.gz', e.adressen.epss, epssLesen);
    if (!kev) throw new Klartext('Die Liste der ausgenutzten Lücken (CISA) ließ sich nicht laden.');
    const luecken = epss ? [] : ['Wie wahrscheinlich ein Angriff ist, fehlt: Die Liste EPSS ließ sich nicht laden.'];
    return { ausgenutzt: (cve) => kev.wert.has(cve), epss: (cve) => epss?.wert.get(cve) ?? null, luecken };
  }
  return { laden };
}
