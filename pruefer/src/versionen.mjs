// Comparing versions across npm, NuGet, Go and Python: numbers first, then the part behind them.
function teile(v) {
  const s = String(v).trim().replace(/^v/i, '').replace(/^\d+!/, '').replace(/\+.*$/, '');
  const m = /^(\d+(?:\.\d+)*)(.*)$/.exec(s);
  if (!m) return { zahlen: [], rest: s };
  return { zahlen: m[1].split('.').map(Number), rest: m[2].replace(/^[-._]/, '') };
}
// "post" and "sp" come after the release, "jre" and "android" name the same one for a platform, everything else comes before it
const NACH = /^(post|sp|r\d|final|ga|jre|android|release)/i;

export const istVorab = (v) => { const { zahlen, rest } = teile(v); return !zahlen.length || (rest !== '' && !NACH.test(rest)); };

/** Negative when a is older than b. */
export function vergleich(a, b) {
  const x = teile(a), y = teile(b);
  for (let i = 0; i < Math.max(x.zahlen.length, y.zahlen.length); i++) {
    const d = (x.zahlen[i] ?? 0) - (y.zahlen[i] ?? 0);
    if (d) return d;
  }
  const rang = (r) => (r === '' ? 1 : NACH.test(r) ? 2 : 0);
  if (rang(x.rest) !== rang(y.rest)) return rang(x.rest) - rang(y.rest);
  const p = x.rest.split(/[.-]/), q = y.rest.split(/[.-]/);
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === undefined || q[i] === undefined) return p[i] === undefined ? -1 : 1;
    if (p[i] === q[i]) continue;
    const zp = /^\d+$/.test(p[i]), zq = /^\d+$/.test(q[i]);
    if (zp && zq) return Number(p[i]) - Number(q[i]);
    if (zp !== zq) return zp ? -1 : 1;
    // "rc2" and "rc10": letters, then the number
    const [, bp, np] = /^(\D*)(\d*)/.exec(p[i]), [, bq, nq] = /^(\D*)(\d*)/.exec(q[i]);
    if (bp !== bq) return bp < bq ? -1 : 1;
    if (np !== nq) return Number(np) - Number(nq);
    return p[i] < q[i] ? -1 : 1;
  }
  return 0;
}
export const hoechste = (liste) => liste.reduce((a, b) => (a === null || vergleich(b, a) > 0 ? b : a), null);

/** Version that repairs a finding, from the ranges of an OSV record; null when there is none. */
export function reparatur(eintrag, name, version) {
  let beste = null;
  for (const a of eintrag.affected ?? []) {
    if (a?.package?.name?.toLowerCase() !== name.toLowerCase()) continue;
    for (const r of a.ranges ?? []) {
      if (r.type === 'GIT') continue;
      let ab = null;
      for (const e of r.events ?? []) {
        if (e.introduced !== undefined) ab = e.introduced;
        else if (ab !== null && e.fixed !== undefined) {
          if ((ab === '0' || vergleich(version, ab) >= 0) && vergleich(version, e.fixed) < 0 && (beste === null || vergleich(e.fixed, beste) < 0)) beste = e.fixed;
          ab = null;
        } else if (e.last_affected !== undefined) ab = null;
      }
    }
  }
  return beste;
}
