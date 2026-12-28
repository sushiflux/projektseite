// From raw messages to findings: one entry per program and version, sorted by what to do first.
import { GRENZEN } from './einstellungen.mjs';
import { hoechste, reparatur } from './versionen.mjs';

export const GRUPPEN = ['dringend', 'luecke', 'ende', 'update'];
export const STUFEN = ['kritisch', 'hoch', 'mittel', 'niedrig', 'unbekannt'];
const GHSA = { CRITICAL: 'kritisch', HIGH: 'hoch', MODERATE: 'mittel', MEDIUM: 'mittel', LOW: 'niedrig' };
const ausPunkten = (n) => (!(n > 0) ? 'unbekannt' : n >= 9 ? 'kritisch' : n >= 7 ? 'hoch' : n >= 4 ? 'mittel' : 'niedrig');
export const ART = { npm: 'npm', NuGet: 'nuget', Go: 'go', PyPI: 'python', Maven: 'java', GIT: 'cpp' };

/** Address of a message at its source, built from its id only: addresses inside the records are foreign text. */
export function quelleVon(id, cve) {
  if (/^GHSA(-[0-9a-z]{4}){3}$/.test(id)) return 'https://github.com/advisories/' + id;
  if (/^CVE-\d{4}-\d{4,}$/.test(id) || (!/^[A-Z][A-Za-z0-9]*-[\w.-]+$/.test(id) && cve)) return 'https://nvd.nist.gov/vuln/detail/' + (cve ?? id);
  return 'https://osv.dev/vulnerability/' + encodeURIComponent(id);
}
export const kurz = (s, max = GRENZEN.text) => { const t = String(s).replace(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]+/g, ' ').trim(); return t.length > max ? t.slice(0, max - 1) + '…' : t; };

/** Messages of one package out of OSV-Scanner; several records about the same flaw become one. */
export function meldungenVon(paket, dringlich) {
  const nach = new Map(paket.eintraege.filter((x) => x && !x.withdrawn).map((x) => [x.id, x]));
  const aus = [];
  for (const g of paket.gruppen) {
    const eintraege = (g.ids ?? []).map((id) => nach.get(id)).filter(Boolean);
    if (!eintraege.length) continue;
    const ids = [...new Set([...(g.ids ?? []), ...(g.aliases ?? [])])].filter((x) => typeof x === 'string');
    const cves = ids.filter((x) => /^CVE-\d{4}-\d{4,}$/.test(x)), haupt = eintraege.find((x) => x.id.startsWith('MAL-')) ?? eintraege.find((x) => x.id.startsWith('GHSA-')) ?? eintraege[0];
    const stufen = eintraege.map((x) => GHSA[String(x.database_specific?.severity).toUpperCase()]).filter(Boolean);
    const epss = cves.map(dringlich.epss).filter((x) => x !== null);
    const schad = ids.some((x) => x.startsWith('MAL-'));
    aus.push({
      id: haupt.id, cve: cves.find((c) => dringlich.ausgenutzt(c)) ?? cves[0] ?? null, titel: kurz(haupt.summary || String(haupt.details ?? '').trim().split('\n')[0] || haupt.id),
      stufe: schad ? 'kritisch' : STUFEN.find((s) => stufen.includes(s)) ?? ausPunkten(Number(g.max_severity)),
      ausgenutzt: cves.some(dringlich.ausgenutzt), epss: epss.length ? Math.max(...epss) : null,
      behoben: hoechste(eintraege.map((x) => reparatur(x, paket.name, paket.version)).filter(Boolean)), quelle: quelleVon(haupt.id, cves[0]), schad,
    });
  }
  return aus;
}

const sortiereMeldungen = (l) => l.sort((a, b) => b.ausgenutzt - a.ausgenutzt || STUFEN.indexOf(a.stufe) - STUFEN.indexOf(b.stufe) || (b.epss ?? 0) - (a.epss ?? 0) || (a.id < b.id ? -1 : 1));

/**
 * Urgent: a malicious package, a flaw used in attacks, or a critical one with a repaired version. Packages only used while
 * developing or testing are not in the running program, so for them "critical" alone is not urgent.
 */
export const gruppeVon = (meldungen, dev) => (meldungen.some((m) => m.schad || m.ausgenutzt || (!dev && m.stufe === 'kritisch' && m.behoben)) ? 'dringend' : 'luecke');

/** One finding in the shape of the contract. */
export function fund({ gruppe, programm, art, version, ziel = null, ende = null, wo, dev = false, meldungen = [] }) {
  const alle = sortiereMeldungen([...meldungen]);
  return {
    gruppe, programm: kurz(programm, 200), art, version: kurz(version, 100), ziel: ziel === null ? null : kurz(ziel, 100), schad: alle.some((m) => m.schad), dev, ende,
    wo: [...new Set(wo)].sort().slice(0, GRENZEN.orte), meldungen: alle.slice(0, GRENZEN.meldungen).map(({ schad, ...m }) => m),
  };
}

const reihe = (a, b) => GRUPPEN.indexOf(a.gruppe) - GRUPPEN.indexOf(b.gruppe) || a.programm.toLowerCase().localeCompare(b.programm.toLowerCase(), 'de') || (a.version < b.version ? -1 : 1);
export const sortiert = (funde) => funde.sort(reihe);

/**
 * Number of programs per group; a program in several versions or groups counts once, in its highest group. A file with a password
 * or key in it counts like a program.
 */
export function zahlen(funde, geheimnisse = []) {
  const hoch = new Map();
  for (const g of geheimnisse) if (g.sicher || !hoch.has('datei|' + g.datei)) hoch.set('datei|' + g.datei, g.sicher ? 'dringend' : 'luecke');
  for (const f of funde) { const k = f.art + '|' + f.programm; if (!hoch.has(k) || GRUPPEN.indexOf(f.gruppe) < GRUPPEN.indexOf(hoch.get(k))) hoch.set(k, f.gruppe); }
  return Object.fromEntries(['dringend', 'luecke', 'update', 'ende'].map((g) => [g, [...hoch.values()].filter((x) => x === g).length]));
}
