// Checks one collected project. Everything it needs from outside comes in through `d` (services), so tests can replace it.
import { nurEntwicklung } from './auswahl.mjs';
import { aufzaehlung } from './einsammeln.mjs';
import { Klartext, GRENZEN } from './einstellungen.mjs';
import { ART, fund, gruppeVon, kurz, meldungenVon, quelleVon, sortiert, zahlen } from './funde.mjs';
import { einstufung } from './lizenz.mjs';
import { neuererTag } from './registry.mjs';
import { hoechste, vergleich } from './versionen.mjs';

const art = (oeko) => ART[oeko] ?? 'sonstige';
const je = async (liste, tun) => Promise.all(liste.map(tun));

/** Vulnerable packages, and how many packages were looked at. */
async function pakete(p, d, dringlich) {
  const oekos = new Set([...p.sperrdateien, ...p.einzelne].map((x) => x.oeko));
  for (const oeko of oekos) {
    const { alter } = await d.osv.datenbank(oeko);
    if (alter > 24 * 3600_000) p.luecken.push(`Die Lücken für ${oeko} sind ${Math.round(alter / 3600_000)} Stunden alt, die Quelle antwortet nicht.`);
  }
  const { pakete: alle, kaputt } = await d.osv.pruefe(p.sperrdateien, p.einzelne);
  if (kaputt.length) (kaputt.every(nurEntwicklung) ? p.hinweise : p.luecken).push('Nicht lesbar, weil beschädigt: ' + aufzaehlung(kaputt));
  if (kaputt.length === p.sperrdateien.length && kaputt.length && !p.einzelne.length) throw new Klartext('Die Sperrdateien sind beschädigt.');
  const gesehen = new Set(), betroffen = new Map();
  for (const x of alle) {
    // own packages and folders of the project only share a name with a public one
    if (x.wo.length === 1 && (p.fremd.has(x.oeko + '|' + x.wo[0] + '|' + x.name + '@' + x.version) || p.fremd.has(x.oeko + '|' + x.wo[0] + '|' + x.name))) continue;
    if (x.name === 'stdlib' && x.wo.every((w) => w.endsWith('go.mod'))) continue; // the lowest version allowed, not the one used
    const k = x.oeko + '|' + x.name + '|' + x.version;
    gesehen.add(k);
    const meldungen = meldungenVon(x, dringlich);
    if (!meldungen.length) continue;
    const da = betroffen.get(k);
    if (da) { da.wo.push(...x.wo); da.dev = da.dev && x.dev; } else betroffen.set(k, { ...x, wo: [...x.wo], meldungen });
  }
  const funde = [];
  for (const x of betroffen.values()) funde.push({ x, ziel: x.meldungen.some((m) => m.schad) ? null : hoechste(x.meldungen.map((m) => m.behoben).filter(Boolean)) });
  // is the repaired version free of flaws itself? If not, go on to the version that repairs those too
  let offen = funde.filter((f) => f.ziel);
  for (let runde = 0; runde < 3 && offen.length; runde++) {
    const { pakete: neu } = await d.osv.pruefe([], offen.map((f) => ({ oeko: f.x.oeko, name: f.x.name, version: f.ziel, wo: '', dev: false })));
    offen = offen.filter((f) => {
      const weiter = hoechste(neu.filter((n) => n.oeko === f.x.oeko && n.name === f.x.name && n.version === f.ziel).flatMap((n) => meldungenVon(n, dringlich)).map((m) => m.behoben).filter(Boolean));
      if (!weiter || vergleich(weiter, f.ziel) <= 0) return false;
      f.ziel = weiter;
      return true;
    });
  }
  return { anzahl: gesehen.size, funde: funde.map(({ x, ziel }) => fund({ gruppe: gruppeVon(x.meldungen, x.dev), programm: x.name, art: art(x.oeko), version: x.version, ziel, wo: x.wo, dev: x.dev, meldungen: x.meldungen })) };
}

const passt = (datei, pfade) => pfade.some((p) => { const q = p.replace(/^\/+/, '').replace(/[*?[].*$/, ''); return q === '' || datei === q || datei.startsWith(q.endsWith('/') ? q : q + '/'); });

/** What counts of one image: only what can be repaired and is serious, or what is used in attacks. */
export function zaehlt(ergebnis, nutzung, dringlich) {
  const zaehlend = new Map();
  let klein = 0, aktualisiert = 0;
  for (const f of ergebnis.funde) {
    if (f.datei !== null && nutzung.entfernt?.length && passt(f.datei, nutzung.entfernt)) continue; // deleted in the Dockerfile
    if (nutzung.pfade && (f.datei === null || !passt(f.datei, nutzung.pfade))) continue;
    const ausgenutzt = dringlich.ausgenutzt(f.id);
    if (f.datei === null && f.behoben && nutzung.aktualisiert) { aktualisiert++; continue; }
    if (!ausgenutzt && !(f.behoben && (f.stufe === 'kritisch' || f.stufe === 'hoch'))) { klein++; continue; }
    if (zaehlend.has(f.id)) continue; // the same flaw in several parts of one library
    zaehlend.set(f.id, { id: f.id, cve: f.id.startsWith('CVE-') ? f.id : null, titel: kurz(f.paket + ' ' + f.version + ': ' + f.titel), stufe: f.stufe, ausgenutzt, epss: dringlich.epss(f.id), behoben: f.behoben, quelle: quelleVon(f.id), schad: false });
  }
  return { meldungen: [...zaehlend.values()], klein, aktualisiert };
}

const tagText = (img, digest = img.digest) => [img.tag, digest && img.digest ? '(' + digest.slice(7, 19) + ')' : null].filter(Boolean).join(' ') || 'latest';

async function images(p, d, dringlich, eigene) {
  const nach = new Map(), funde = [], unbekannt = [], tagsFehlen = [], aktualisiert = [];
  let klein = 0, anzahl = 0;
  const einfach = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const x of p.images) {
    const teile = x.img.pfad.split('/');
    // the owner's own images: nothing about them is asked anywhere, their Dockerfile is checked instead
    if ((teile.length > 1 && eigene.konten.has(teile[0])) || teile.some((t) => eigene.namen.has(einfach(t)))) continue;
    if (!d.registry.kennt(x.img.host)) { (x.rolle === 'bau' ? p.hinweise : p.luecken).push('Image aus einer nicht vorgesehenen Quelle: ' + x.img.host + '/' + x.img.pfad); continue; }
    const k = [x.img.host, x.img.pfad, x.img.tag, x.img.digest].join('|'), da = nach.get(k);
    if (!da) nach.set(k, { img: x.img, wo: [x.wo], rolle: x.rolle, pfade: x.pfade ?? null, aktualisiert: x.aktualisiert === true, entfernt: x.entfernt ?? [] });
    else {
      da.wo.push(x.wo);
      if (x.rolle === 'laeuft') { da.entfernt = da.rolle === 'laeuft' ? da.entfernt.filter((w) => x.entfernt?.includes(w)) : x.entfernt ?? []; da.aktualisiert = da.rolle === 'laeuft' ? da.aktualisiert && x.aktualisiert === true : x.aktualisiert === true; da.pfade = null; da.rolle = 'laeuft'; }
      else if (x.rolle === 'teil' && da.rolle !== 'laeuft') { da.pfade = [...(da.pfade ?? []), ...x.pfade]; da.rolle = 'teil'; }
    }
  }
  for (const n of nach.values()) {
    const { img } = n;
    const digest = img.digest ?? await d.registry.digest(img);
    if (!digest) { if (n.rolle !== 'bau') unbekannt.push(img.name + ':' + (img.tag ?? img.digest)); continue; }
    let tags = [];
    try { tags = await d.registry.tags(img); } catch { tagsFehlen.push(img.name); }
    // "18-alpine" and a pinned build: the same tag may have been rebuilt since
    const neuerBau = img.digest && img.tag ? await d.registry.digest(img, img.tag) : null, neuer = neuererTag(img.tag, tags);
    const gewechselt = neuerBau && neuerBau !== digest;
    const basis = { programm: img.name, art: 'image', version: tagText(img), wo: n.wo, dev: n.rolle === 'bau' };
    let betroffen = false;
    if (n.rolle !== 'bau') {
      anzahl++;
      const inhalt = await d.trivy.pruefe(img, digest), jetzt = zaehlt(inhalt, n, dringlich);
      if (inhalt.vorbei && n.rolle === 'laeuft') funde.push(fund({ ...basis, gruppe: 'ende', ziel: neuer }));
      klein += jetzt.klein;
      if (jetzt.aktualisiert) aktualisiert.push(img.name);
      if (jetzt.meldungen.length) {
        betroffen = true;
        // a newer image is only named as the way out when it really has fewer of them
        const zahl = Number(/^v?(\d+)/.exec(img.tag ?? '')?.[1]);
        const nahe = neuererTag(img.tag, tags.filter((t) => Number(/^v?(\d+)/.exec(t)?.[1]) === zahl));
        let ziel = null, wenigste = jetzt.meldungen.length;
        const wege = [gewechselt && { text: tagText(img, neuerBau), digest: neuerBau }, nahe && { tag: nahe }, neuer && neuer !== nahe && { tag: neuer }].filter(Boolean);
        for (const w of wege) {
          const dort = w.digest ?? await d.registry.digest(img, w.tag);
          if (!dort || !wenigste) continue;
          const rest = zaehlt(await d.trivy.pruefe(img, dort), n, dringlich).meldungen.length;
          if (rest < wenigste) { wenigste = rest; ziel = w.text ?? w.tag; }
        }
        funde.push(fund({ ...basis, gruppe: gruppeVon(jetzt.meldungen, false), ziel, meldungen: jetzt.meldungen }));
      }
    }
    if (!betroffen && (gewechselt || neuer)) funde.push(fund({ ...basis, gruppe: 'update', ziel: neuer ?? tagText(img, neuerBau) }));
  }
  if (unbekannt.length) p.luecken.push('Images, die es öffentlich nicht gibt: ' + aufzaehlung(unbekannt));
  if (tagsFehlen.length) p.luecken.push('Neuere Versionen der Images ' + aufzaehlung(tagsFehlen) + ': Die Quelle antwortet nicht.');
  if (aktualisiert.length) p.hinweise.push('Systempakete in ' + aufzaehlung(aktualisiert) + ': Das Dockerfile aktualisiert sie beim Bauen, deshalb zählen ihre Lücken hier nicht.');
  if (klein) p.hinweise.push((klein === 1 ? 'Eine weitere Lücke' : klein + ' weitere Lücken') + ' in Images: Sie zählen nicht, weil es keine Reparatur gibt oder die Stufe höchstens mittel ist.');
  return { anzahl, funde };
}

async function neuere(p, d, betroffen, eigene) {
  const nach = new Map(), stumm = new Set(), funde = [];
  for (const x of p.direkt) {
    const klein = x.name.toLowerCase();
    // never ask for the owner's own packages; a flaw already says which version to take
    if (betroffen.has(x.art + '|' + klein) || eigene.pakete.has(klein) || (x.art === 'go' && eigene.konten.has(klein.split('/')[1])) || (x.name.startsWith('@') && eigene.konten.has(klein.slice(1).split('/')[0]))) continue;
    const k = x.art + '|' + x.name + '|' + x.version, da = nach.get(k);
    if (da) { da.wo.push(x.wo); da.dev = da.dev && x.dev; } else nach.set(k, { ...x, wo: [x.wo] });
  }
  await je([...nach.values()], async (x) => {
    let neu;
    try { neu = await d.neueste(x.art, x.name); } catch { stumm.add(x.art); return; }
    if (neu && vergleich(neu, x.version) > 0) funde.push(fund({ gruppe: 'update', programm: x.name, art: x.art, version: x.version, ziel: neu, wo: x.wo, dev: x.dev }));
  });
  if (stumm.size) p.luecken.push('Neuere Versionen für ' + [...stumm].map((a) => ({ npm: 'npm', nuget: '.NET', go: 'Go', python: 'Python', java: 'Java und Android' })[a]).join(', ') + ': Die Quelle antwortet nicht.');
  return funde;
}

async function laufzeiten(p, d) {
  const nach = new Map(), stumm = new Set();
  for (const x of p.laufzeiten) {
    let s;
    try { s = await d.unterstuetzung(x); } catch { stumm.add(x.name); continue; }
    if (!s?.faellig) continue;
    const k = x.name + '|' + s.version, da = nach.get(k);
    if (da) da.wo.push(x.wo); else nach.set(k, { ...s, name: x.name, wo: [x.wo] });
  }
  if (stumm.size) p.luecken.push('Ende der Unterstützung für ' + aufzaehlung([...stumm]) + ': Die Quelle antwortet nicht.');
  return [...nach.values()].map((s) => fund({ gruppe: 'ende', programm: s.name, art: 'laufzeit', version: s.version, ziel: s.ziel, ende: s.ende, wo: s.wo }));
}

const saetze = (l) => [...new Set(l)].map((s) => kurz(s)).slice(0, GRENZEN.luecken);

/** C++ libraries of the project's own list, compared with the entries for their repositories. */
async function bibliotheken(p, d, dringlich) {
  if (!p.cpp.length) return { anzahl: 0, funde: [] };
  const { pakete: betroffen, ohne, offen, alter } = await d.cpp.pruefe(p.cpp);
  if (alter > 48 * 3600_000) p.luecken.push(`Die Lücken für C++ sind ${Math.round(alter / 3600_000)} Stunden alt, die Quelle antwortet nicht.`);
  const satz = (text, liste) => { for (const dev of [false, true]) { const l = liste.filter(([b]) => b.dev === dev).map(([, name]) => name); if (l.length) (dev ? p.hinweise : p.luecken).push(text + aufzaehlung(l, 14)); } };
  satz('C++-Bibliotheken, zu denen die Datenbank gar nichts weiß, also nicht geprüft: ', ohne.map((b) => [b, b.name]));
  satz('C++-Meldungen, bei denen nicht erkennbar ist, ob sie deine Version treffen: ', offen.map(([b, z]) => [b, `${b.name} (${z})`]));
  p.hinweise.push('C++-Bibliotheken: Verglichen wird die Versionsnummer aus third_party/manifest.json. Eigene Änderungen am Code sieht die Prüfung nicht, und neuere Versionen fragt sie nicht ab.');
  return { anzahl: p.cpp.length - ohne.length, funde: betroffen.map(({ x, ziel }) => { const meldungen = meldungenVon(x, dringlich); return fund({ gruppe: gruppeVon(meldungen, x.dev), programm: x.name, art: 'cpp', version: x.anzeige, ziel, wo: x.wo, dev: x.dev, meldungen }); }) };
}

/** Passwords and keys. When this fails the last result stays, and the failure is said. */
async function geheimes(p, d, { quelle, alt }) {
  // switched off: the result says nothing about keys, the page then tells that they are searched on the PC
  // and a project fetched from GitHub comes without its code, so there is nothing to search
  if (!d.geheimnisse || quelle.ohneQuellcode?.(p.ordner)) return null;
  try {
    const g = await d.geheimnisse.pruefe(quelle, p.ordner);
    if (g.stand === 'ok') p.hinweise.push('Passwörter und Schlüssel: Gesucht wird in den Dateien, die Git kennt, nicht in ihrer Vergangenheit.');
    if (g.ausgenommen) p.hinweise.push(`Passwörter und Schlüssel: ${g.ausgenommen === 1 ? 'Eine Stelle hat' : g.ausgenommen + ' Stellen hat'} das Projekt selbst ausgenommen (.gitleaksignore oder gitleaks:allow), sie ${g.ausgenommen === 1 ? 'fehlt' : 'fehlen'} hier.`);
    if (g.proben) p.hinweise.push(`Passwörter und Schlüssel: ${g.proben === 1 ? 'Eine verdächtige Stelle' : g.proben + ' verdächtige Stellen'} in Testdateien und Beispielen ${g.proben === 1 ? 'zählt' : 'zählen'} nicht, dort sind Passwörter meist erfunden. Schlüssel in der Form eines bekannten Anbieters zählen auch dort.`);
    if (g.zuGross.length) p.luecken.push('Nicht auf Passwörter geprüft, weil zu groß: ' + aufzaehlung(g.zuGross));
    if (g.unlesbar.length) p.luecken.push('Nicht auf Passwörter geprüft, weil nicht lesbar: ' + aufzaehlung(g.unlesbar));
    if (g.funde.length > GRENZEN.geheimnisse) p.luecken.push(`Nur die ersten ${GRENZEN.geheimnisse} von ${g.funde.length} möglichen Passwörtern werden gezeigt.`);
    return { stand: g.stand, funde: g.funde.slice(0, GRENZEN.geheimnisse).map((f) => ({ ...f, datei: kurz(f.datei) })) };
  } catch (fehler) {
    d.melde(`${p.ordner}: Die Suche nach Passwörtern ist gescheitert: ${fehler.message}`);
    p.luecken.push('Passwörter und Schlüssel: Die Suche ist gescheitert, gezeigt wird höchstens der letzte Stand.');
    return { stand: 'fehler', funde: alt?.geheimnisse?.funde ?? [] };
  }
}

/** Licences of what is shipped. Only what has consequences or is unknown is named; the rest is counted. */
async function lizenzliste(p, d, eigene) {
  const nach = new Map(), ohne = new Set(p.ohneLizenz), nimm = (x) => { const k = x.art + '|' + x.programm + '|' + x.version, da = nach.get(k); nach.set(k, { ...x, dev: x.dev && da?.dev !== false }); };
  for (const x of p.lizenzen) if (!eigene.pakete.has(x.name.toLowerCase())) nimm({ art: 'npm', programm: x.name, version: x.version, lizenz: x.lizenz, dev: x.dev });
  const fragen = p.direkt.filter((x) => (x.art === 'nuget' || x.art === 'python') && !x.dev && !eigene.pakete.has(x.name.toLowerCase()));
  let stumm = 0;
  await je(fragen, async (x) => {
    try {
      const lizenz = await d.lizenzen.lizenz(x.art, x.name, x.version);
      if (lizenz !== undefined) nimm({ art: x.art, programm: x.name, version: x.version, lizenz, dev: false }); else ohne.add(x.art === 'nuget' ? 'einzelne .NET-Pakete' : 'Python-Pakete');
    } catch { stumm++; }
  });
  const geliefert = [...p.sperrdateien, ...p.einzelne].filter((x) => !x.dev), direkte = new Set(p.direkt.map((x) => x.art + '|' + x.name.toLowerCase()));
  for (const x of geliefert) {
    if (x.oeko === 'npm') { if (!/(package-lock|npm-shrinkwrap)\.json$/i.test(x.pfad ?? '')) ohne.add('npm-Pakete aus ' + (x.pfad ?? x.wo)); }
    else if (x.oeko === 'NuGet') { if (x.indirekt || x.pakete || !direkte.has('nuget|' + String(x.name).toLowerCase())) ohne.add('indirekte .NET-Pakete'); }
    else if (x.oeko === 'PyPI' && !x.pfad) ohne.add('indirekte Python-Pakete');
    else ohne.add({ Go: 'Go-Pakete', Maven: 'Java- und Android-Pakete', PyPI: 'Python-Pakete', 'crates.io': 'Rust-Pakete' }[x.oeko] ?? 'Pakete für ' + x.oeko);
  }
  if (p.cpp.some((x) => !x.dev)) ohne.add('C++-Bibliotheken');
  const alle = [...nach.values()].filter((x) => !x.dev);
  if (stumm) p.luecken.push('Lizenzen: Die Quelle antwortet für ' + stumm + ' Pakete nicht.');
  if (!alle.length && !ohne.size && !stumm) return { stand: 'nichts', geprueft: 0, funde: [] };
  if (ohne.size) p.hinweise.push('Lizenzen: Nicht geprüft sind ' + aufzaehlung([...ohne].sort(), 8) + '.');
  const funde = alle.map((x) => ({ ...x, grund: einstufung(x.lizenz) })).filter((x) => x.grund !== 'ok').sort((a, b) => GRUENDE.indexOf(a.grund) - GRUENDE.indexOf(b.grund) || (a.programm < b.programm ? -1 : 1));
  if (funde.length > GRENZEN.lizenzen) p.luecken.push(`Nur die ersten ${GRENZEN.lizenzen} von ${funde.length} Lizenzen werden gezeigt.`);
  return { stand: stumm && !alle.length ? 'fehler' : ohne.size || stumm ? 'teils' : 'ok', geprueft: alle.length,
    funde: funde.slice(0, GRENZEN.lizenzen).map((x) => ({ programm: kurz(x.programm, 200), art: x.art, version: kurz(x.version, 100), lizenz: x.lizenz ? kurz(x.lizenz, 200) : null, grund: x.grund, dev: false })) };
}
const GRUENDE = ['copyleft', 'eigene', 'unbekannt'];

/**
 * Result of one project in the shape of the contract, without `alt` (the web server knows the time of the question).
 * `woher`: { quelle, alt } where the files come from, and the last result of this project.
 */
export async function pruefeProjekt(p, d, eigene, woher) {
  const jetzt = () => new Date().toISOString();
  if (!p.pruefbar && p.gescheitert) throw new Klartext('Die Paketlisten des Projekts sind nicht lesbar.');
  const geheimnisse = await geheimes(p, d, woher);
  if (!p.pruefbar) {
    // without packages there is nothing to check, unless a password turned up
    const da = !!geheimnisse?.funde.length;
    return { stand: da ? 'ok' : 'nichts', geprueft: jetzt(), fehler: null, luecken_im_blick: da ? saetze(p.luecken) : [], hinweise: saetze(da ? p.hinweise : [...p.luecken, ...p.hinweise]), umfang: { pakete: 0, images: 0 },
      zahlen: zahlen([], geheimnisse?.funde ?? []), funde: [], geheimnisse, lizenzen: { stand: 'nichts', geprueft: 0, funde: [] } };
  }
  const dringlich = await d.dringlichkeit(), amt = await d.bsi();
  p.luecken.push(...dringlich.luecken);
  if (!amt.da) p.hinweise.push('Meldungen des BSI fehlen: Die Liste ließ sich nicht laden. Die Lücken selbst sind trotzdem geprüft.');
  const a = await pakete(p, d, dringlich), k = await bibliotheken(p, d, dringlich), b = await images(p, d, dringlich, eigene);
  const c = await neuere(p, d, new Set(a.funde.map((f) => f.art + '|' + f.programm.toLowerCase())), eigene);
  const funde = sortiert([...a.funde, ...k.funde, ...b.funde, ...c, ...await laufzeiten(p, d)]), lizenzen = await lizenzliste(p, d, eigene);
  for (const f of funde) for (const m of f.meldungen) { const w = m.cve ? amt.zu(m.cve) : null; m.bsi = w ? { id: w.id, titel: kurz(w.titel), stufe: w.stufe } : null; }
  if (funde.length > GRENZEN.funde) p.luecken.push(`Nur die ersten ${GRENZEN.funde} von ${funde.length} Funden werden gezeigt.`);
  return { stand: 'ok', geprueft: jetzt(), fehler: null, luecken_im_blick: saetze(p.luecken), hinweise: saetze(p.hinweise), umfang: { pakete: a.anzahl + k.anzahl, images: b.anzahl }, zahlen: zahlen(funde, geheimnisse?.funde ?? []), funde: funde.slice(0, GRENZEN.funde), geheimnisse, lizenzen };
}
