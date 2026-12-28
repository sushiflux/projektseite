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
    verweise: elemente(xml, 'ProjectReference').map(({ kopf }) => attribut(kopf, 'Include') ?? '').filter(Boolean),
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
  return aufloesen(j.dependencies, devNamen);
}

/** Walks a resolved graph per target framework: { target: { name: { type, resolved, dependencies } } }. */
function aufloesen(ziele, devNamen) {
  const alle = new Set(), gebraucht = new Set(), direkt = new Map();
  for (const ziel of Object.values(ziele)) {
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
  return { pakete: alle.size, alle, direkt: [...direkt.values()], entwicklung: new Set([...alle].filter((k) => !gebraucht.has(k))) };
}

const objekt = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
const klein = (s) => String(s).toLowerCase();
const LAUFZEIT = /^Microsoft\.(NETCore|AspNetCore|WindowsDesktop)\.App\.Runtime\.[\w.-]{1,60}$/;
const gleicheVersion = (a, b) => { const n = (v) => klein(v).replace(/\+.*$/, '').replace(/^\d+(\.\d+)*/, (z) => z.replace(/(\.0+)+$/, '')); return n(a) === n(b); };
export const projektName = (weg) => klein(String(weg).split(/[\\/]/).at(-1).replace(/\.\w+proj$/i, ''));

/**
 * project.assets.json: what "dotnet restore" last resolved, with every indirect package. It lies beside the build output, so it may
 * be older than the project file; then `veraltet` says why and nothing of it is used. Paths in it are never passed on.
 *   soll: { pakete: Map(name in lower case -> [version]), offen: Set(name), verweise: Set(project name), dev: Set(name) }
 *   nachbar(project name) -> the same for a referenced project, or null
 * { veraltet: null | 'part of a sentence', alle: Set("name@version"), entwicklung, laufzeit: [{ name, version }] }
 */
export function nugetGraph(inhalt, soll, devNamen, nachbar) {
  const j = JSON.parse(inhalt), rahmen = Object.values(objekt(j?.project?.frameworks));
  if (!rahmen.length || !Object.keys(objekt(j.targets)).length) throw new Error('kein aufgelöster Graph');
  const alt = (veraltet) => ({ veraltet, alle: new Set(), entwicklung: new Set(), laufzeit: [] });
  // the lowest version of a range is what the project file names
  const passt = (ist, dort, nurMitgeliefert = false) => {
    for (const [name, bereich] of ist) {
      if (dort.offen.has(name)) continue;
      const v = nugetVersion(String(bereich));
      if (!v || !(dort.pakete.get(name) ?? []).some((x) => gleicheVersion(x, v))) return false;
    }
    const da = new Set(ist.map(([name]) => name));
    // packages for building only do not show up at whoever uses the project
    return [...dort.pakete.keys(), ...dort.offen].every((name) => da.has(name) || (nurMitgeliefert && dort.dev.has(name)));
  };
  const direkt = new Map(), verweise = new Set(), laufzeit = new Map();
  for (const f of rahmen) {
    for (const [name, d] of Object.entries(objekt(f?.dependencies))) if (d?.autoReferenced !== true) direkt.set(klein(name), d?.version);
    for (const d of Array.isArray(f?.downloadDependencies) ? f.downloadDependencies : []) {
      const v = /^\[\s*(\d[\w.+-]*)\s*,\s*(\d[\w.+-]*)\s*\]$/.exec(String(d?.version));
      if (v && v[1] === v[2] && LAUFZEIT.test(d.name)) laufzeit.set(d.name, v[1]);
    }
  }
  if (!passt([...direkt], soll)) return alt('stimmt nicht mehr mit der Projektdatei überein');
  for (const r of Object.values(objekt(j.project.restore?.frameworks))) for (const weg of Object.keys(objekt(r?.projectReferences))) verweise.add(projektName(weg));
  if (verweise.size !== soll.verweise.size || [...verweise].some((v) => !soll.verweise.has(v))) return alt('nennt andere Projektverweise');
  const ziele = {};
  for (const [ziel, liste] of Object.entries(j.targets)) {
    const aus = ziele[ziel] = {}, eintraege = Object.entries(objekt(liste)), projekte = new Map(eintraege.filter(([, e]) => klein(e?.type) === 'project').map(([k]) => { const name = klein(k.slice(0, k.lastIndexOf('/'))); return [name, projektName(objekt(objekt(j.libraries)[k]).msbuildProject ?? name)]; }));
    for (const [kennung, e] of eintraege) {
      const i = kennung.lastIndexOf('/'), name = kennung.slice(0, i), projekt = klein(e?.type) === 'project';
      if (i < 1) continue;
      if (projekt) {
        // a referenced project may have changed since as well
        const n = nachbar(projekte.get(klein(name))), braucht = Object.entries(objekt(e.dependencies)).map(([p, v]) => [klein(p), v]);
        const andere = new Set(braucht.filter(([p]) => projekte.has(p)).map(([p]) => projekte.get(p)));
        if (!n || !passt(braucht.filter(([p]) => !projekte.has(p)), n, true) || [...andere].some((x) => !n.verweise.has(x)) || [...n.verweise].some((x) => !andere.has(x))) return alt('ist älter als ein eingebundenes Projekt');
      }
      aus[name] = { type: projekt ? 'Project' : direkt.has(klein(name)) ? 'Direct' : 'Transitive', resolved: projekt ? undefined : kennung.slice(i + 1), dependencies: objekt(e?.dependencies) };
    }
  }
  const g = aufloesen(ziele, devNamen), da = new Set([...g.alle].map((k) => klein(k.slice(0, k.lastIndexOf('@')))));
  // named in the project file, but not in the resolved list: half a file
  if ([...direkt.keys()].some((name) => !da.has(name))) return alt('ist unvollständig');
  return { veraltet: null, alle: g.alle, entwicklung: g.entwicklung, laufzeit: [...laufzeit].map(([name, version]) => ({ name, version })) };
}

/** Folder of the intermediate files relative to the project root, when a file above the project moves it there; otherwise null. */
export function zwischenordner(projektPfad, projekt, vorgaben) {
  const teile = projektPfad.split('/'), ebenen = [{ ordner: teile.slice(0, -1).join('/'), wert: projekt }, ...vorgaben];
  if (!ebenen.some((e) => e.wert.werte.has('baseintermediateoutputpath'))) return null;
  // "this file" means another folder in every file, so it is filled in before anything else
  const werte = ebenen.map((e) => ({ werte: new Map([...e.wert.werte].map(([k, v]) => [k, v.replace(/\$\(MSBuildThisFileDirectory\)/gi, (e.ordner ? e.ordner + '/' : '') + './')])) }));
  werte.push({ werte: new Map([['msbuildprojectname', teile.at(-1).replace(/\.\w+$/, '')]]) });
  const weg = einsetzen('$(BaseIntermediateOutputPath)', werte).slice(0, 2000).replace(/\$\(\[System\.IO\.Path\]::GetFullPath\('([^']*)'\)\)/gi, '$1').replace(/\\/g, '/');
  if (weg.includes('$(') || /^([A-Za-z]:|\/)/.test(weg)) return null;
  const aus = [];
  for (const t of weg.split('/')) { if (!t || t === '.') continue; if (t !== '..') aus.push(t); else if (!aus.pop()) return null; }
  return aus.join('/');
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
