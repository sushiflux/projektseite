// Gradle build files and version catalogs: the direct Java and Android packages. Only read, Gradle itself never runs.
const PAKET = String.raw`["']([\w.-]{1,150}):([\w.-]{1,150})(?::([^"'\s]{1,150}))?["']`;
const EINTRAG = new RegExp(String.raw`\b([A-Za-z]\w{0,60})\s{0,5}\(?\s{0,20}(?:(?:enforcedP|p)latform\s{0,5}\(\s{0,20})?(?:${PAKET}|libs\.([\w.]{1,150}))`, 'g');
const ART = /(implementation|api|compileonly|runtimeonly|classpath|annotationprocessor|kapt|ksp|desugaring)$/i;
// for tests, or only while building
const NUR_BAU = /^(test|androidtest|debug)|(compileonly|classpath|annotationprocessor|kapt|ksp)$/i;
const FEST = /^\d[\w.-]{0,80}$/;
const punkte = (s) => s.toLowerCase().replace(/[-_]/g, '.');

const ohneKommentare = (t) => {
  let aus = '', von = 0;
  for (;;) {
    const a = t.indexOf('/*', von);
    if (a < 0) { aus += t.slice(von); break; }
    aus += t.slice(von, a);
    const b = t.indexOf('*/', a + 2);
    if (b < 0) break;
    von = b + 2;
  }
  return aus.split('\n').map((z) => { const i = z.search(/(?:^|\s)\/\//); return i < 0 ? z : z.slice(0, i); }).join('\n');
};

/** libs.versions.toml: { pakete: Map(alias -> { name, version }), buendel: Map(alias -> [alias]) }. */
export function gradleKatalog(inhalt) {
  const versionen = new Map(), pakete = new Map(), buendel = new Map();
  let teil = '';
  for (const roh of inhalt.split(/\r?\n/)) {
    const z = roh.slice(0, 2000).trim(), kopf = /^\[([\w.-]{1,50})\]$/.exec(z);
    if (kopf) { teil = kopf[1]; continue; }
    const m = /^([\w.-]{1,150})\s*=\s*(.+)$/.exec(z);
    if (!m) continue;
    const text = (feld) => new RegExp(`(?:^|[{,\\s])${feld}\\s*=\\s*"([^"]*)"`).exec(m[2])?.[1];
    if (teil === 'versions') { const v = /^"([^"]*)"/.exec(m[2])?.[1] ?? text('strictly') ?? text('require'); if (v) versionen.set(punkte(m[1]), v); }
    else if (teil === 'libraries') {
      const kurz = /^"([^":]+):([^":]+):([^"]+)"/.exec(m[2]), ref = text('version\\.ref');
      const name = kurz ? kurz[1] + ':' + kurz[2] : text('module') ?? (text('group') && text('name') ? text('group') + ':' + text('name') : null);
      if (name) pakete.set(punkte(m[1]), { name, version: kurz?.[3] ?? text('version') ?? null, ref: ref && punkte(ref) });
    } else if (teil === 'bundles') buendel.set(punkte(m[1]), [...m[2].matchAll(/"([^"]+)"/g)].map((x) => punkte(x[1])));
  }
  for (const p of pakete.values()) p.version ??= versionen.get(p.ref) ?? null;
  return { pakete, buendel };
}

/** { direkt: [{ name: "group:artifact", version, dev }], offen: [name] } of one build file. */
export function gradleDatei(inhalt, katalog = { pakete: new Map(), buendel: new Map() }) {
  const text = ohneKommentare(inhalt), werte = new Map(), direkt = new Map(), offen = new Set();
  for (const m of text.matchAll(/\b(\w{1,80})\s{0,5}=\s{0,5}["']([\w.+-]{1,80})["']/g)) if (!werte.has(m[1])) werte.set(m[1], m[2]);
  const nimm = (art, name, version) => {
    const v = (version ?? '').replace(/^\$\{?(\w+)\}?$/, (ganz, n) => werte.get(n) ?? ganz).replace(/@\w+$/, ''), dev = NUR_BAU.test(art), k = name + '@' + v;
    if (FEST.test(v)) direkt.set(k, { name, version: v, dev: dev && direkt.get(k)?.dev !== false });
    else if (!dev) offen.add(name);
  };
  for (const m of text.matchAll(EINTRAG)) {
    if (!ART.test(m[1])) continue;
    if (m[2]) { nimm(m[1], m[2] + ':' + m[3], m[4]); continue; }
    const alias = punkte(m[5].replace(/\.get$/i, ''));
    for (const a of alias.startsWith('bundles.') ? katalog.buendel.get(alias.slice(8)) ?? [alias] : [alias]) { const p = katalog.pakete.get(a); if (p) nimm(m[1], p.name, p.version); else if (!NUR_BAU.test(m[1])) offen.add('libs.' + a); }
  }
  const fest = new Set([...direkt.values()].map((d) => d.name));
  return { direkt: [...direkt.values()], offen: [...offen].filter((n) => !fest.has(n)) };
}
