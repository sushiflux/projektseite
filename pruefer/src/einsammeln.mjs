// Reads one project and says what there is to check. Every file is foreign text: read, never run.
import { auswahl, dateiArt, inTests, nurEntwicklung } from './auswahl.mjs';
import { GRENZEN, Klartext } from './einstellungen.mjs';
import { compose, dockerfile, image } from './lesen/docker.mjs';
import { dotnetDatei, dotnetProjekt, dotnetWerkzeuge, hatFremdeNugetQuelle, nugetSperrdatei } from './lesen/dotnet.mjs';
import { npmSperrdatei } from './lesen/npm.mjs';
import { goMod, requirements } from './lesen/sonst.mjs';
import { laufzeitVonDotnet, laufzeitVonImage } from './neueste.mjs';

const ordnerVon = (pfad) => pfad.split('/').slice(0, -1).join('/');
const nameVon = (pfad) => pfad.split('/').at(-1);
const darueber = (ordner, unten) => ordner === '' || unten === ordner || unten.startsWith(ordner + '/');
/** "a, b and 3 more", so that a sentence stays a sentence. */
export const aufzaehlung = (liste, max = 4) => { const l = [...new Set(liste)]; return l.length <= max ? l.join(', ') : l.slice(0, max).join(', ') + ' und ' + (l.length - max) + ' weitere'; };

export async function einsammeln(quelle, projekt) {
  const { pfade, ausgelassen, voll } = await quelle.dateien(projekt, auswahl);
  // half a project must not look like a whole one
  if (voll) throw new Klartext({ tiefe: 'Der Projektordner ist zu tief verschachtelt.', eintraege: 'Der Projektordner hat zu viele Dateien.', dateien: 'Der Projektordner hat zu viele Paketlisten.', zeit: 'Der Projektordner ließ sich nicht schnell genug durchsuchen.' }[voll]);

  const p = { ordner: projekt, eigentuemer: await quelle.eigentuemer(projekt), eigeneNamen: new Set(), sperrdateien: [], einzelne: [], direkt: [], fremd: new Set(), images: [], laufzeiten: [], luecken: [], hinweise: [], kaputt: [] };
  // a gap is something shipped that could not be checked; everything else that was left out is only a note
  const fehlt = (satz, orte) => { const wichtig = orte.filter((o) => !nurEntwicklung(o)); if (wichtig.length) p.luecken.push(satz + aufzaehlung(wichtig)); else if (orte.length) p.hinweise.push(satz + aufzaehlung(orte)); };
  const texte = new Map(), unlesbar = [];
  let menge = 0;
  for (const pfad of pfade) {
    const { art } = dateiArt(nameVon(pfad));
    if (['cpp', 'java', 'python-projekt', 'rust-projekt'].includes(art)) continue; // only that they exist matters
    if ((art === 'dockerfile' || art === 'compose') && inTests(pfad)) continue; // containers for tests, often broken on purpose
    try {
      const inhalt = await quelle.lesen(projekt, pfad, art === 'sperrdatei' ? GRENZEN.sperrdatei : GRENZEN.textdatei);
      menge += inhalt.length;
      if (menge > GRENZEN.projektMenge) throw new Klartext('Die Paketlisten des Projekts sind zusammen zu groß.');
      texte.set(pfad, inhalt);
    } catch (fehler) {
      if (fehler instanceof Klartext) throw fehler;
      if (fehler.grund !== 'weg') unlesbar.push(pfad);
    }
  }
  const text = (pfad) => texte.get(pfad).toString('utf8').replace(/^\uFEFF/, '');
  const von = (...arten) => [...texte.keys()].filter((pfad) => arten.includes(dateiArt(nameVon(pfad)).art));
  const versuche = (pfad, tun) => { try { return tun(text(pfad)); } catch { p.kaputt.push(pfad); return null; } };

  // ---- .NET project files first: they know which packages of a lockfile are only for developing
  const vorgaben = von('dotnet-vorgabe').map((pfad) => ({ ordner: ordnerVon(pfad), wert: versuche(pfad, dotnetDatei) })).filter((v) => v.wert).sort((a, b) => b.ordner.length - a.ordner.length);
  const projekte = [], ohneSperre = [], ohneVersion = [];
  for (const pfad of von('dotnet-projekt')) {
    const ordner = ordnerVon(pfad), wert = versuche(pfad, dotnetDatei);
    if (!wert) continue;
    const d = dotnetProjekt(wert, vorgaben.filter((v) => darueber(v.ordner, ordner)).map((v) => v.wert));
    const dev = d.test || nurEntwicklung(pfad);
    projekte.push({ ordner, dev, devNamen: d.pakete.filter((x) => x.dev).map((x) => x.name.toLowerCase()) });
    for (const n of [nameVon(pfad).replace(/\.\w+$/, ''), ...d.namen]) p.eigeneNamen.add(n.toLowerCase());
    for (const z of d.ziele) { const l = laufzeitVonDotnet(z); if (l && !dev) p.laufzeiten.push({ ...l, wo: pfad }); }
    if (texte.has((ordner ? ordner + '/' : '') + 'packages.lock.json')) continue;
    if ((d.pakete.length || d.offen.length) && !dev) ohneSperre.push(pfad);
    if (!dev) ohneVersion.push(...d.offen);
    for (const x of d.pakete) {
      const eintrag = { name: x.name, version: x.version, dev: dev || x.dev, wo: pfad };
      p.einzelne.push({ oeko: 'NuGet', ...eintrag });
      p.direkt.push({ art: 'nuget', ...eintrag });
    }
  }
  if (ohneSperre.length) p.luecken.push('Indirekte .NET-Pakete (ohne packages.lock.json nur die direkten): ' + aufzaehlung(ohneSperre.map(nameVon)));
  if (ohneVersion.length) p.luecken.push('.NET-Pakete ohne feste Version: ' + aufzaehlung(ohneVersion));
  for (const pfad of von('dotnet-werkzeuge')) for (const w of versuche(pfad, dotnetWerkzeuge) ?? []) {
    p.einzelne.push({ oeko: 'NuGet', ...w, wo: pfad });
    p.direkt.push({ art: 'nuget', ...w, wo: pfad });
  }
  const fremdesNuget = von('nuget-quellen').some((pfad) => versuche(pfad, hatFremdeNugetQuelle) !== false);

  // ---- lockfiles
  const ohneDirekte = [];
  for (const pfad of von('sperrdatei')) {
    const name = nameVon(pfad).toLowerCase(), { oeko } = dateiArt(name), dev = nurEntwicklung(pfad);
    const s = { pfad, inhalt: texte.get(pfad), oeko, dev, pakete: 0 };
    if (name === 'package-lock.json' || name === 'npm-shrinkwrap.json') {
      const l = versuche(pfad, npmSperrdatei);
      if (!l) continue;
      s.pakete = l.pakete;
      for (const f of l.fremd) p.fremd.add('npm|' + pfad + '|' + f);
      for (const d of l.direkt) p.direkt.push({ art: 'npm', ...d, dev: d.dev || dev, wo: pfad });
      if (l.ohneListe) ohneDirekte.push(pfad);
    } else if (name === 'packages.lock.json') {
      const eigner = projekte.filter((x) => x.ordner === ordnerVon(pfad));
      const l = versuche(pfad, (t) => nugetSperrdatei(t, new Set(eigner.flatMap((x) => x.devNamen))));
      if (!l) continue;
      s.pakete = l.pakete;
      s.entwicklung = l.entwicklung;
      s.dev = dev || (eigner.length > 0 && eigner.every((x) => x.dev));
      for (const d of l.direkt) p.direkt.push({ art: 'nuget', ...d, dev: d.dev || s.dev, wo: pfad });
    } else if (name === 'go.mod') {
      const l = versuche(pfad, goMod);
      if (!l) continue;
      s.pakete = l.direkt.length;
      if (l.modul) p.eigeneNamen.add(l.modul.toLowerCase());
      for (const f of l.fremd) p.fremd.add('Go|' + pfad + '|' + f);
      for (const d of l.direkt) p.direkt.push({ art: 'go', ...d, dev, wo: pfad });
    } else {
      if (name.endsWith('.json') || name === 'pipfile.lock' || name === 'composer.lock') if (!versuche(pfad, (t) => JSON.parse(t))) continue;
      ohneDirekte.push(pfad);
    }
    p.sperrdateien.push(s);
  }
  for (const pfad of von('python-liste')) {
    const l = versuche(pfad, requirements);
    if (!l) continue;
    for (const d of l.direkt) {
      const eintrag = { ...d, dev: nurEntwicklung(pfad) || /dev|test/i.test(nameVon(pfad)), wo: pfad };
      p.einzelne.push({ oeko: 'PyPI', ...eintrag });
      if (!l.fremdeQuelle) p.direkt.push({ art: 'python', ...eintrag });
    }
    if (l.offen) fehlt('Python-Pakete ohne feste Version in: ', [pfad]);
    if (l.fremdeQuelle) p.hinweise.push('Neuere Versionen für ' + pfad + ': Die Pakete kommen aus einer eigenen Quelle und werden nicht abgefragt.');
  }
  if (ohneDirekte.length) p.hinweise.push('Neuere Versionen: In ' + aufzaehlung(ohneDirekte) + ' steht nicht, welche Pakete direkt benutzt werden.');
  if (fremdesNuget) {
    // which package comes from where cannot be told for sure, so no name is sent anywhere
    p.direkt = p.direkt.filter((d) => d.art !== 'nuget');
    p.hinweise.push('Neuere .NET-Pakete: Das Projekt benutzt eine eigene Paketquelle, deshalb wird nichts abgefragt.');
  }

  const sperrordner = (oeko) => p.sperrdateien.filter((s) => s.oeko === oeko).map((s) => ordnerVon(s.pfad)).concat(p.kaputt.map(ordnerVon));
  const ohneListe = [];
  for (const pfad of von('npm-liste')) {
    const j = versuche(pfad, (t) => JSON.parse(t));
    if (typeof j?.name === 'string') p.eigeneNamen.add(j.name.toLowerCase());
    const braucht = ['dependencies', 'devDependencies', 'optionalDependencies'].some((f) => j?.[f] && Object.values(j[f]).some((v) => typeof v === 'string' && !/^(file|link|workspace):/.test(v)));
    if (braucht && !sperrordner('npm').some((o) => darueber(o, ordnerVon(pfad)))) ohneListe.push(pfad);
  }
  fehlt('npm-Pakete ohne Sperrdatei: ', ohneListe);
  const gibt = (art) => pfade.filter((pfad) => dateiArt(nameVon(pfad)).art === art && !nurEntwicklung(pfad));
  if (gibt('cpp').length) p.luecken.push('C++-Bibliotheken: CMake und vcpkg haben keine Sperrdatei mit festen Versionen.');
  if (gibt('java').length && !sperrordner('Maven').length) p.luecken.push('Java- und Android-Pakete: Es gibt keine gradle.lockfile.');
  if (gibt('rust-projekt').length && !sperrordner('crates.io').length) p.luecken.push('Rust-Pakete: Es gibt keine Cargo.lock.');
  if (gibt('python-projekt').length && !sperrordner('PyPI').length && !von('python-liste').length) p.luecken.push('Python-Pakete: Zu pyproject.toml gibt es keine Sperrdatei.');

  // ---- images
  const ohneNamen = [];
  const nimm = (funde, pfad) => {
    for (const roh of funde.offen) ohneNamen.push((/\$\{?(\w+)/.exec(roh)?.[1] ?? roh.slice(0, 80)) + ' (' + pfad + ')');
    for (const { ref, eigen, ...rest } of funde.images) {
      if (eigen) continue; // built here, so its Dockerfile is what counts
      const img = image(ref);
      if (!img) { ohneNamen.push(ref.slice(0, 80) + ' (' + pfad + ')'); continue; }
      p.images.push({ img, rolle: 'laeuft', ...rest, wo: pfad });
      const l = laufzeitVonImage(img);
      if (l) p.laufzeiten.push({ ...l, wo: pfad });
      // what is built with it carries the standard library of exactly this Go version
      if (img.name === 'golang' && /^\d+\.\d+\.\d+(-|$)/.test(img.tag ?? '')) p.einzelne.push({ oeko: 'Go', name: 'stdlib', version: img.tag.split('-')[0], dev: false, wo: pfad });
    }
  };
  for (const pfad of von('dockerfile')) { const d = versuche(pfad, dockerfile); if (d) nimm(d, pfad); }
  for (const pfad of von('compose')) { const c = versuche(pfad, compose); if (c) nimm(c, pfad); }
  // go.mod names only the lowest Go version allowed, not the one used
  if (p.sperrdateien.some((x) => x.oeko === 'Go' && !x.dev) && !p.einzelne.some((x) => x.name === 'stdlib')) p.luecken.push('Go-Standardbibliothek: Die benutzte Go-Version steht nirgends genau.');
  if (ohneNamen.length) p.luecken.push('Images ohne erkennbaren Namen: ' + aufzaehlung(ohneNamen));

  fehlt('Nicht lesbar, weil beschädigt: ', p.kaputt);
  fehlt('Nicht gelesen (zu groß, gesperrt oder ein Verweis): ', unlesbar);
  const wege = (art) => ausgelassen.filter((a) => a.art === art).map((a) => a.pfad);
  if (wege('unlesbar').length) p.luecken.push('Ordner nicht lesbar: ' + aufzaehlung(wege('unlesbar')));
  if (wege('name').length) p.luecken.push('Dateien mit ungewöhnlichen Namen in: ' + aufzaehlung(wege('name')));
  p.pruefbar = p.sperrdateien.length + p.einzelne.length + p.images.length + p.laufzeiten.length > 0;
  p.gescheitert = p.kaputt.length + unlesbar.length + wege('unlesbar').length > 0;
  if (wege('versuch').length) p.hinweise.push('Ausgelassen, weil Versuche, Beispiele oder Testdaten: ' + aufzaehlung(wege('versuch')));
  return p;
}
