// Known vulnerabilities of C++ libraries. There is no registry for C++, so OSV lists these flaws by the Git repository. The scanner
// can only look them up online, by commit; here the whole list is downloaded and compared by version, offline.
import { join } from 'node:path';
import { liesJson, schreibe } from './ablage.mjs';
import { repoVon, versionAus } from './lesen/cpp.mjs';
import { hoechste, vergleich } from './versionen.mjs';
import { zipLesen } from './zip.mjs';

const FASSUNG = 1; // raise it whenever kuerzen() keeps something else
const COMMIT = /^[0-9a-f]{40}$/;

// Findings a vendor contradicts, each with its source. NVD often names one fixed version only, although older lines were repaired too.
const FEHLALARME = [
  // https://github.com/AcademySoftwareFoundation/openexr/blob/main/SECURITY.md
  { repo: 'github.com/academysoftwarefoundation/openexr', ids: ['CVE-2025-12495', 'CVE-2025-12839', 'CVE-2025-12840'], ab: '3.3.6', vor: '3.4' },
];

/** What is needed of one record for the wanted repositories; null when none of them is in it. */
export function kuerzen(j, gewollt) {
  const teile = [];
  for (const a of j.affected ?? []) for (const r of a?.ranges ?? []) {
    const repo = repoVon(r?.repo);
    if (r?.type !== 'GIT' || !repo || !gewollt(repo)) continue;
    const bereiche = [], repariert = [];
    for (const x of Array.isArray(r.database_specific?.extracted_events) ? r.database_specific.extracted_events : []) {
      const liste = (Array.isArray(x?.range) ? x.range : []).map((y) => Object.entries(y ?? {})[0]).filter(Boolean).map(([k, v]) => [k, String(v)]);
      if (x.original_tag && liste.some(([k]) => k === 'fixed')) repariert.push(versionAus(x.original_tag));
      if (/^REFERENCES/.test(x?.source) || !liste.length || liste.some(([, v]) => COMMIT.test(v))) continue;
      const lesbar = liste.map(([k, v]) => [k, v === '0' ? '0' : versionAus(v)]);
      bereiche.push(lesbar.every(([, v]) => v) ? lesbar : null);
    }
    const events = Array.isArray(r.events) ? r.events : [];
    teile.push({ repo, tags: [...new Set((Array.isArray(a.versions) ? a.versions : []).map((v) => versionAus(v)).filter(Boolean))], bereiche, repariert: repariert.filter(Boolean), zu: events.some((y) => y?.fixed || y?.last_affected || y?.limit) });
  }
  if (!teile.length) return null;
  const stufe = j.database_specific?.severity ?? j.affected.map((a) => a?.ecosystem_specific?.severity).find((s) => typeof s === 'string');
  return { id: String(j.id), aliases: (j.aliases ?? []).filter((x) => typeof x === 'string'), summary: String(j.summary ?? '').slice(0, 300), details: String(j.details ?? '').slice(0, 300), severity: j.severity ?? [], ...(stufe ? { stufe } : {}), teile };
}

/** Does a range [[introduced, "1.0"], [fixed, "2.0"]] hold this version? */
function imBereich(bereich, version) {
  let drin = false;
  // without a beginning everything before the end counts
  if (!bereich.some(([k]) => k === 'introduced')) drin = true;
  for (const [k, v] of bereich) {
    if (k === 'introduced') { if (v === '0' || vergleich(version, v) >= 0) drin = true; }
    else if (k === 'fixed' || k === 'limit') { if (vergleich(version, v) >= 0) drin = false; }
    else if (k === 'last_affected' && vergleich(version, v) > 0) drin = false;
  }
  return drin;
}

/** 'ja', 'nein' or 'offen' (cannot be told) for one library, and the version that repairs it. */
export function betrifft(eintrag, repos, version) {
  const passt = (r) => repos.some((x) => (x.endsWith('/*') ? r.startsWith(x.slice(0, -1)) : r === x));
  if (FEHLALARME.some((f) => passt(f.repo) && f.ids.includes(eintrag.id) && vergleich(version, f.ab) >= 0 && vergleich(version, f.vor) < 0)) return { urteil: 'nein', behoben: null };
  let urteil = 'nein';
  const ziele = [];
  for (const t of eintrag.teile) {
    if (!passt(t.repo)) continue;
    const lesbar = t.bereiche.filter(Boolean), neueste = hoechste(t.tags);
    if (t.tags.includes(version) || lesbar.some((b) => imBereich(b, version))) {
      urteil = 'ja';
      ziele.push(...lesbar.flat().filter(([k]) => k === 'fixed').map(([, v]) => v), ...t.repariert);
    } else if (urteil === 'nein') {
      const ganz = lesbar.length > 0 && lesbar.length === t.bereiche.length;
      // a list of releases answers for every version up to its last one, and for later ones only when the flaw has an end;
      // a flaw of the automatic tests that was repaired before any release never was in one
      const beantwortet = ganz || (t.tags.length ? t.zu || vergleich(version, neueste) <= 0 : t.zu && eintrag.id.startsWith('OSV-'));
      if (!beantwortet) urteil = 'offen';
    }
  }
  const spaeter = ziele.filter((z) => vergleich(z, version) > 0).sort(vergleich);
  return { urteil, behoben: urteil === 'ja' ? spaeter[0] ?? null : null };
}

export function cppdaten({ e, osv, melde }) {
  /** Records of all wanted repositories, kept until the list or the wish changes. */
  async function eintraege(repos) {
    const { alter } = await osv.datenbank('GIT', e.zeiten.frischNeueste);
    const ordner = join(e.datenbank, 'osv', 'osv-scalibr', 'GIT'), zettel = await liesJson(join(ordner, 'stand.json')), datei = join(ordner, 'auszug.json');
    const alt = await liesJson(datei), wunsch = [...repos].sort(), marke = [FASSUNG, zettel?.etag, zettel?.groesse].join('|');
    if (alt?.marke === marke && wunsch.every((r) => alt.repos.includes(r))) return { alter, liste: alt.liste };
    const alle = [...new Set([...wunsch, ...(alt?.marke === marke ? alt.repos : [])])], fest = new Set(alle), vorne = alle.filter((r) => r.endsWith('/*')).map((r) => r.slice(0, -1));
    const gewollt = (r) => fest.has(r) || vorne.some((v) => r.startsWith(v)), liste = [], beginn = Date.now();
    let n = 0;
    for await (const { inhalt } of zipLesen(join(ordner, 'all.zip'))) {
      // let the service answer in between
      if (++n % 500 === 0) await new Promise(setImmediate);
      const text = inhalt.toString('latin1');
      if (![...text.matchAll(/"repo":\s{0,5}"([^"]{1,300})"/g)].some((m) => { const r = repoVon(m[1]); return r && gewollt(r); })) continue;
      const j = JSON.parse(inhalt.toString('utf8')), k = j.withdrawn ? null : kuerzen(j, gewollt);
      if (k) liste.push(k);
    }
    await schreibe(datei, JSON.stringify({ marke, repos: alle, liste }));
    melde(`C++: ${liste.length} Meldungen zu ${alle.length} Adressen ausgewählt (${((Date.now() - beginn) / 1000).toFixed(1)} s).`);
    return { alter, liste };
  }

  /**
   * Checks [{ name, version, klar, repos, dev, wo }].
   * { pakete: [{ x, ziel }] in the shape of the scanner, ohne: [library] never listed at all, offen: [[library, number of records]], alter }
   */
  async function pruefe(bibliotheken) {
    const lesbar = bibliotheken.filter((b) => b.repos.length && b.klar), ohne = bibliotheken.filter((b) => !b.repos.length || !b.klar);
    if (!lesbar.length) return { pakete: [], ohne, offen: [], alter: 0 };
    const { liste, alter } = await eintraege(new Set(lesbar.flatMap((b) => b.repos))), betroffen = [], offen = [];
    for (const b of lesbar) {
      const urteile = liste.map((x) => ({ x, ...betrifft(x, b.repos, b.klar) })), passt = (r) => b.repos.some((y) => (y.endsWith('/*') ? r.startsWith(y.slice(0, -1)) : r === y));
      if (!liste.some((x) => x.teile.some((t) => passt(t.repo)))) { ohne.push(b); continue; }
      const unklar = urteile.filter((u) => u.urteil === 'offen').length, ja = urteile.filter((u) => u.urteil === 'ja');
      if (unklar) offen.push([b, unklar]);
      if (!ja.length) continue;
      // is the repaired version free of flaws itself?
      let ziel = hoechste(ja.map((u) => u.behoben).filter(Boolean));
      for (let i = 0; ziel && i < 3; i++) { const weiter = hoechste(liste.map((x) => betrifft(x, b.repos, ziel).behoben).filter(Boolean)); if (!weiter || vergleich(weiter, ziel) <= 0) break; ziel = weiter; }
      betroffen.push({ b, ja, ziel });
    }
    const bewertet = await osv.bewerte(betroffen.map(({ ja }) => ja.map(({ x }) => ({ id: x.id, aliases: x.aliases, summary: x.summary, details: x.details, severity: x.severity, ...(x.stufe ? { database_specific: { severity: x.stufe } } : {}) }))));
    const pakete = betroffen.map(({ b, ja, ziel }, i) => {
      // "1.2" stands for 1.2.0 when the library writes three numbers
      const stellen = b.version.match(/\d+(\.\d+)*/)?.[0].split('.').length ?? 0, voll = (v) => { if (!v) return null; let t = v; while (!t.includes('-') && t.split('.').length < stellen) t += '.0'; return t; };
      const behoben = new Map(ja.map((u) => [u.x.id, voll(u.behoben)]));
      for (const x of bewertet[i].eintraege) x.affected = behoben.get(x.id) ? [{ package: { name: b.name }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: behoben.get(x.id) }] }] }] : [];
      return { x: { oeko: 'GIT', name: b.name, version: b.klar, anzeige: b.version, wo: [b.wo], dev: b.dev, gruppen: bewertet[i].gruppen, eintraege: bewertet[i].eintraege }, ziel: voll(ziel) };
    });
    return { pakete, ohne, offen, alter };
  }
  return { pruefe };
}
