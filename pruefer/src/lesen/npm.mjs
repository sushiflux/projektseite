// package-lock.json (versions 2 and 3): direct dependencies with their installed version, and what is not from the public registry.
import { MITGELIEFERT } from '../auswahl.mjs';

const OEFFENTLICH = 'https://registry.npmjs.org/';
const objekt = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
const text = (s) => (typeof s === 'string' ? s : '');

/** { pakete, direkt: [{ name, version, dev }], fremd: Set("name@version"), lizenzen: [{ name, version, lizenz, dev }], ohneListe }. Throws when the file is no lockfile. */
export function npmSperrdatei(inhalt) {
  const j = JSON.parse(inhalt);
  if (!j || typeof j !== 'object' || (!j.packages && !j.dependencies && !j.lockfileVersion)) throw new Error('keine Sperrdatei');
  const eintraege = objekt(j.packages);
  const fremd = new Set(), oeffentlich = new Set(), direkt = new Map(), lizenzen = new Map();
  let pakete = 0;
  const nameVon = (pfad, e) => text(e.name) || pfad.slice(pfad.lastIndexOf('node_modules/') + 'node_modules/'.length);
  for (const [pfad, roh] of Object.entries(eintraege)) {
    const e = objekt(roh);
    if (pfad === '') continue;
    const installiert = pfad.includes('node_modules/');
    if (!installiert || e.link) { if (e.name) fremd.add(text(e.name) + '@' + text(e.version)); continue; }
    const kennung = nameVon(pfad, e) + '@' + text(e.version);
    pakete++;
    if (e.resolved !== undefined && !text(e.resolved).startsWith(OEFFENTLICH)) fremd.add(kennung);
    else {
      oeffentlich.add(kennung);
      const da = lizenzen.get(kennung), name = nameVon(pfad, e), dev = e.dev === true && !MITGELIEFERT.has(name);
      lizenzen.set(kennung, { name, version: text(e.version), lizenz: text(typeof e.license === 'object' ? e.license?.type : e.license) || null, dev: dev && da?.dev !== false });
    }
  }
  for (const k of oeffentlich) fremd.delete(k);
  // the root and every workspace name their direct dependencies
  for (const [pfad, roh] of Object.entries(eintraege)) {
    if (pfad.includes('node_modules/') || roh?.link) continue;
    for (const [feld, dev] of [['dependencies', false], ['optionalDependencies', false], ['devDependencies', true]]) {
      for (const name of Object.keys(objekt(roh?.[feld]))) {
        const e = objekt(eintraege[(pfad ? pfad + '/' : '') + 'node_modules/' + name] ?? eintraege['node_modules/' + name]);
        // asked for only when the registry is known to be where it came from
        if (!text(e.resolved).startsWith(OEFFENTLICH) || !text(e.version) || e.link) continue;
        const echt = text(e.name) || name, k = echt + '@' + e.version;
        direkt.set(k, { name: echt, version: e.version, dev: dev && !MITGELIEFERT.has(echt) && direkt.get(k)?.dev !== false });
      }
    }
  }
  return { pakete: pakete || Object.keys(objekt(j.dependencies)).length, direkt: [...direkt.values()], fremd, lizenzen: [...lizenzen.values()], ohneListe: !j.packages };
}
