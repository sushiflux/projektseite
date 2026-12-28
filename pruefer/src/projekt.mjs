// Checks one collected project. Everything it needs from outside comes in through `d` (services), so tests can replace it.
import { nurEntwicklung } from './auswahl.mjs';
import { aufzaehlung } from './einsammeln.mjs';
import { Klartext, GRENZEN } from './einstellungen.mjs';
import { ART, fund, gruppeVon, kurz, meldungenVon, quelleVon, sortiert, zahlen } from './funde.mjs';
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
  if (stumm.size) p.luecken.push('Neuere Versionen für ' + [...stumm].map((a) => ({ npm: 'npm', nuget: '.NET', go: 'Go', python: 'Python' })[a]).join(', ') + ': Die Quelle antwortet nicht.');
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

/** Result of one project in the shape of the contract, without `alt` (the web server knows the time of the question). */
export async function pruefeProjekt(p, d, eigene) {
  const jetzt = () => new Date().toISOString();
  if (!p.pruefbar) {
    if (p.gescheitert) throw new Klartext('Die Paketlisten des Projekts sind nicht lesbar.');
    return { stand: 'nichts', geprueft: jetzt(), fehler: null, luecken_im_blick: [], hinweise: saetze([...p.luecken, ...p.hinweise]), umfang: { pakete: 0, images: 0 }, zahlen: zahlen([]), funde: [] };
  }
  const dringlich = await d.dringlichkeit();
  p.luecken.push(...dringlich.luecken);
  const a = await pakete(p, d, dringlich), b = await images(p, d, dringlich, eigene);
  const c = await neuere(p, d, new Set(a.funde.map((f) => f.art + '|' + f.programm.toLowerCase())), eigene);
  const funde = sortiert([...a.funde, ...b.funde, ...c, ...await laufzeiten(p, d)]);
  if (funde.length > GRENZEN.funde) p.luecken.push(`Nur die ersten ${GRENZEN.funde} von ${funde.length} Funden werden gezeigt.`);
  return { stand: 'ok', geprueft: jetzt(), fehler: null, luecken_im_blick: saetze(p.luecken), hinweise: saetze(p.hinweise), umfang: { pakete: a.anzahl, images: b.anzahl }, zahlen: zahlen(funde), funde: funde.slice(0, GRENZEN.funde) };
}
