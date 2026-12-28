// .NET: lockfiles, and without one the direct packages from the project file and the central lists. Only read, never evaluated by MSBuild.
const ohneKommentare = (xml) => {
  let aus = '', von = 0;
  for (;;) {
    const a = xml.indexOf('<!--', von);
    if (a < 0) return aus + xml.slice(von);
    aus += xml.slice(von, a);
    const b = xml.indexOf('-->', a + 4);
    if (b < 0) return aus;
    von = b + 3;
  }
};
const attribut = (kopf, name) => new RegExp('\\s' + name + '\\s*=\\s*"([^"]*)"', 'i').exec(kopf)?.[1] ?? new RegExp('\\s' + name + "\\s*=\\s*'([^']*)'", 'i').exec(kopf)?.[1];

/** All elements of one name: [{ kopf, inhalt }]. */
function elemente(xml, name) {
  const funde = [], start = new RegExp('<' + name + '(?=[\\s/>])', 'gi'), klein = xml.toLowerCase();
  for (let m; (m = start.exec(xml));) {
    const ende = xml.indexOf('>', m.index);
    if (ende < 0) break;
    const kopf = xml.slice(m.index, ende);
    let inhalt = '';
    if (!kopf.endsWith('/')) {
      const schluss = klein.indexOf('</' + name.toLowerCase(), ende);
      if (schluss < 0) break;
      inhalt = xml.slice(ende + 1, schluss);
    }
    funde.push({ kopf: kopf.replace(/\/$/, ''), inhalt });
    if (funde.length > 5000) break;
  }
  return funde;
}

/** Properties, package references and central versions of one project or props file. */
export function dotnetDatei(roh) {
  const xml = ohneKommentare(roh);
  const werte = new Map();
  for (const m of xml.matchAll(/<([A-Za-z_][\w.]{0,80})>([^<>]{0,300})<\/\1>/g)) if (!werte.has(m[1].toLowerCase())) werte.set(m[1].toLowerCase(), m[2].trim());
  const paket = ({ kopf, inhalt }) => ({
    name: attribut(kopf, 'Include') ?? attribut(kopf, 'Update') ?? '',
    version: attribut(kopf, 'VersionOverride') ?? attribut(kopf, 'Version') ?? /<Version>([^<]*)</i.exec(inhalt)?.[1]?.trim() ?? null,
    // PrivateAssets="all": analyzers and build tools, nothing of it is shipped
    dev: /^all$/i.test((attribut(kopf, 'PrivateAssets') ?? /<PrivateAssets>([^<]*)</i.exec(inhalt)?.[1] ?? '').trim()),
  });
  return {
    werte,
    pakete: elemente(xml, 'PackageReference').map(paket).filter((p) => p.name),
    zentral: elemente(xml, 'PackageVersion').map(paket).filter((p) => p.name),
    ueberall: elemente(xml, 'GlobalPackageReference').map(paket).filter((p) => p.name).map((p) => ({ ...p, dev: true })),
  };
}

// Properties referencing each other ("$(a)" -> "$(b)$(b)" -> ...) expand exponentially. A real version or name stays tiny,
// so once the string grows past this the expansion stops; a leftover "$(" then simply counts as an unresolved value.
const einsetzen = (wert, ebenen) => {
  for (let i = 0; i < 5 && wert.includes('$(') && wert.length < 100_000; i++) wert = wert.replace(/\$\(([\w.]{1,80})\)/g, (ganz, name) => ebenen.map((e) => e.werte.get(name.toLowerCase())).find((w) => w !== undefined) ?? ganz);
  return wert;
};

/** The version NuGet takes for a reference: the lowest one of a range. Null when it cannot be told from the file. */
export function nugetVersion(roh) {
  const v = roh.trim();
  if (/^\d[\w.+-]*$/.test(v)) return v;
  return /^\[\s*(\d[\w.+-]*)\s*(?:\]|,[^\])]*[\])])$/.exec(v)?.[1] ?? null;
}

/** Direct packages of a project file. `vorgaben`: the props files above it, the nearest first. */
export function dotnetProjekt(projekt, vorgaben) {
  const ebenen = [projekt, ...vorgaben];
  const zentral = new Map();
  for (const v of vorgaben) for (const p of v.zentral) if (!zentral.has(p.name.toLowerCase())) zentral.set(p.name.toLowerCase(), p.version);
  const pakete = [], offen = [];
  for (const p of ebenen.flatMap((e) => [...e.pakete, ...e.ueberall])) {
    const roh = p.version ?? zentral.get(p.name.toLowerCase());
    const version = roh ? nugetVersion(einsetzen(roh, ebenen)) : null;
    const name = einsetzen(p.name, ebenen);
    if (version && !name.includes('$(')) pakete.push({ name, version, dev: p.dev }); else offen.push(name);
  }
  const ziele = einsetzen(projekt.werte.get('targetframeworks') ?? projekt.werte.get('targetframework') ?? vorgaben.map((v) => v.werte.get('targetframeworks') ?? v.werte.get('targetframework')).find(Boolean) ?? '', ebenen);
  const namen = ['packageid', 'assemblyname'].map((n) => projekt.werte.get(n)).filter(Boolean).map((n) => einsetzen(n, ebenen));
  return { pakete, offen, ziele: ziele.split(';').map((z) => z.trim()).filter(Boolean), namen, test: pakete.some((p) => /^microsoft\.net\.test\.sdk$/i.test(p.name)) };
}

/**
 * packages.lock.json: number of packages, the direct ones, and in `entwicklung` ("name@version") those only needed by packages
 * that are not shipped (`devNamen`, lower case). Throws when it is no lockfile.
 */
export function nugetSperrdatei(inhalt, devNamen = new Set()) {
  const j = JSON.parse(inhalt);
  if (!j || typeof j !== 'object' || typeof j.dependencies !== 'object' || !j.dependencies) throw new Error('keine Sperrdatei');
  const alle = new Set(), gebraucht = new Set(), direkt = new Map();
  for (const ziel of Object.values(j.dependencies)) {
    const pakete = new Map(Object.entries(ziel ?? {}).filter(([, e]) => e && typeof e === 'object').map(([name, e]) => [name.toLowerCase(), { name, e }]));
    const offen = [];
    for (const [klein, { name, e }] of pakete) {
      const eigenes = /^project$/i.test(String(e.type)), fest = /^direct$/i.test(String(e.type));
      if (!eigenes && typeof e.resolved === 'string') {
        alle.add(name + '@' + e.resolved);
        if (fest) direkt.set(name + '@' + e.resolved, { name, version: e.resolved, dev: devNamen.has(klein) });
      }
      if (eigenes || (fest && !devNamen.has(klein))) offen.push(klein);
    }
    const besucht = new Set(offen);
    while (offen.length) {
      const { name, e } = pakete.get(offen.pop());
      if (typeof e.resolved === 'string') gebraucht.add(name + '@' + e.resolved);
      for (const n of Object.keys(e.dependencies ?? {})) { const k = n.toLowerCase(); if (pakete.has(k) && !besucht.has(k)) { besucht.add(k); offen.push(k); } }
    }
  }
  return { pakete: alle.size, direkt: [...direkt.values()], entwicklung: new Set([...alle].filter((k) => !gebraucht.has(k))) };
}

/** dotnet-tools.json: tools of the developer. */
export function dotnetWerkzeuge(inhalt) {
  return Object.entries(JSON.parse(inhalt)?.tools ?? {}).filter(([, t]) => typeof t?.version === 'string').map(([name, t]) => ({ name, version: t.version, dev: true }));
}

/** True when NuGet packages may come from somewhere else than nuget.org. */
export function hatFremdeNugetQuelle(roh) {
  const xml = ohneKommentare(roh), a = xml.search(/<packageSources[\s>]/i);
  if (a < 0) return false;
  const teil = xml.slice(a, xml.search(/<\/packageSources/i) < 0 ? undefined : xml.search(/<\/packageSources/i));
  return elemente(teil, 'add').some(({ kopf }) => { const w = attribut(kopf, 'value') ?? ''; return w && !/^https:\/\/(api|www)\.nuget\.org\//i.test(w); });
}
