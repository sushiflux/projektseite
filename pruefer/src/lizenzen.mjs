// Licences of packages whose lockfile does not name them. Only names of public packages go out, never a version, and only of
// packages the project uses directly.
import { join } from 'node:path';
import { liesJson, schreibe } from './ablage.mjs';
import { lizenzAusAdresse } from './lizenz.mjs';
import { NAMEN } from './neueste.mjs';
import { vergleich } from './versionen.mjs';

const WOCHE = 7 * 24 * 3600_000;
const gleich = (a, b) => vergleich(a, b) === 0;

export function lizenzen({ e, netz }) {
  const datei = join(e.datenbank, 'listen', 'lizenzen.json');
  let gemerkt = null, neu = false;

  async function nuget(name, version) {
    const wurzel = `${e.adressen.nugetLizenz}/${name.toLowerCase()}/`;
    const kurz = (l) => (Array.isArray(l) ? l : []).map((x) => x?.catalogEntry).filter(Boolean).map((c) => [String(c.version), typeof c.licenseExpression === 'string' ? c.licenseExpression : '', typeof c.licenseUrl === 'string' ? c.licenseUrl : '']);
    const index = await netz.json(wurzel + 'index.json', { kuerze: (j) => (Array.isArray(j?.items) ? j.items : []).slice(0, 200).map((s) => ({ da: Array.isArray(s?.items) ? kurz(s.items) : null, ort: String(s?.['@id'] ?? '') })) });
    if (!index) return undefined;
    // every page is read, not only the one with the version: which version is used stays here
    const seiten = await Promise.all(index.map((s) => s.da ?? (s.ort.startsWith(wurzel) ? netz.json(s.ort, { kuerze: (j) => kurz(j?.items) }) : [])));
    const m = seiten.flat().filter(Boolean).find(([v]) => gleich(v, version));
    return m ? m[1] || lizenzAusAdresse(m[2]) : undefined;
  }

  async function python(name, version) {
    // the page of a package tells the licence of its newest version only
    const j = await netz.json(`${e.adressen.pypi}/${name}/json`, { kuerze: (x) => ({ version: x.info?.version, lizenz: x.info?.license_expression ?? null }) });
    return j?.lizenz && gleich(j.version, version) ? String(j.lizenz) : undefined;
  }
  const wege = { nuget, python };

  /** SPDX expression, null when the package names none, undefined when it cannot be told here. Throws without an answer. */
  async function lizenz(art, name, version) {
    if (!Object.hasOwn(wege, art) || !NAMEN[art].test(name) || /^\.+$/.test(name)) return undefined;
    gemerkt ??= new Map((await liesJson(datei))?.liste ?? []);
    const k = art + '|' + name.toLowerCase() + '|' + version, da = gemerkt.get(k);
    // a version never changes its licence; one without a name is looked at again now and then
    if (da && (da[0] || Date.now() - da[1] < WOCHE)) return da[0];
    const l = await wege[art](name, version);
    if (l !== undefined) { gemerkt.set(k, [l ? l.slice(0, 200) : null, Date.now()]); neu = true; }
    return l;
  }
  const merken = async () => { if (neu) await schreibe(datei, JSON.stringify({ liste: [...gemerkt].slice(-20_000) })); neu = false; };
  return { lizenz, merken };
}
