// Parsers without file access: changelog text, data file of the Mockup-Zentrale, registration of an open list, Git's log.
// The sender on the PC and the settings service use it too, so a log is read the same way everywhere.

const STAENDE = ['offen', 'bau', 'fertig'];
const KANAELE = ['release', 'beta', 'nightly'];

// Project files are foreign input and the container has 64 MB. Each limit lies far above any real file (the largest seen: a
// few dozen versions, a few hundred entries, about 2000 lines, 80 topics); what lies beyond would only end the worker.
const VERSIONEN = 2000, BLOECKE = 20000, ZEILEN = 100000, KOPFZEILE = 300, VERSIONSNAME = 100;
const DATEN_KOPF = 20000, KLAMMERN = 70000, KOMMAS = 200000, BILDER = 500, BILDPFAD = 500, NAME = 200, SPALTEN = 50;
// said where the older entries are missing, so that a cut list never passes for the whole one
const GEKUERZT = 'Gekürzt: Ältere Einträge dieses Changelogs stehen nur in der Datei.';

/** German part of a changelog as versions with blocks: h (area), sub (group), li (entry), p (text). The newest stand on top. */
function changelog(text) {
  const inhalt = String(text);
  const versionen = [];
  let version = null, offen = null, weiter = [], deutsch = false, zeilen = 0, bloecke = 0, gekuerzt = false;
  // the continuation lines are joined once at the end: adding them one by one copies the entry again for every line
  const schliessen = () => {
    if (offen && weiter.length > 1) offen.s = weiter.join(' ');
    offen = null;
  };
  const neu = (block) => {
    schliessen();
    if (++bloecke > BLOECKE) { gekuerzt = true; return null; }
    version.blocks.push(block);
    return block;
  };
  // one line at a time, see roadmapLesen(); a split would build an array of the whole file before any limit applies
  for (let von = inhalt.charCodeAt(0) === 0xfeff ? 1 : 0, bis; von <= inhalt.length && !gekuerzt; von = bis + 1) {
    bis = inhalt.indexOf('\n', von);
    if (bis < 0) bis = inhalt.length;
    if (++zeilen > ZEILEN) { gekuerzt = true; break; }
    const zeile = inhalt.slice(von, bis < inhalt.length && inhalt.charCodeAt(bis - 1) === 13 ? bis - 1 : bis);
    if (!deutsch) { deutsch = /^#{1,2} Deutsch\s*$/.test(zeile); continue; }
    let m;
    if ((m = /^## (v\S.*)$/.exec(zeile))) {
      schliessen();
      if (versionen.length >= VERSIONEN) { gekuerzt = true; break; }
      // cut first: the pattern for (α) takes minutes on a heading with a long run of spaces
      const teile = m[1].slice(0, KOPFZEILE).split(' · ').map((s) => s.trim());
      const datum = teile.slice(1).find((s) => /^\d{4}-\d{2}-\d{2}$/.test(s)) || '';
      // no half of a character pair at the cut: the page could not put it into an address
      const v = teile[0].replace(/\s*\((α|β)\)$/, '').slice(0, VERSIONSNAME).replace(/[\ud800-\udbff]$/, '');
      version = { v, datum, ziel: teile.slice(1).filter((s) => s !== datum).join(' · '), blocks: [] };
      versionen.push(version);
      continue;
    }
    if (!version) continue;
    const kurz = zeile.trim();
    if (!kurz || /^---+$/.test(kurz) || /^<a /.test(zeile)) { schliessen(); continue; }
    if ((m = /^### (.*)$/.exec(zeile))) { neu({ t: 'h', s: m[1].trim() }); continue; }
    if ((m = /^#{4,} (.*)$/.exec(zeile)) || (m = /^\*\*([^*]+)\*\*\s*$/.exec(zeile))) { neu({ t: 'sub', s: m[1].trim() }); continue; }
    if ((m = /^(\s*)[-*] (.*)$/.exec(zeile))) {
      const li = { t: 'li', s: m[2].trim() };
      if (m[1].length >= 2) li.tief = 1;
      offen = neu(li);
      weiter = [li.s];
      continue;
    }
    if (offen) { weiter.push(kurz); continue; }
    offen = neu({ t: 'p', s: kurz });
    weiter = [kurz];
  }
  schliessen();
  if (gekuerzt && version) version.blocks.push({ t: 'p', s: GEKUERZT });
  return versionen;
}

const istNaechste = (v) => /^vNEXT/i.test(v);
const nummern = (v) => (istNaechste(v) ? [1e9] : (v.match(/\d+/g) || []).map(Number));

/** Sort order of two version names, the higher one first. */
function neuerZuerst(a, b) {
  const x = nummern(a), y = nummern(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const unterschied = (y[i] || 0) - (x[i] || 0);
    if (unterschied) return unterschied;
  }
  return 0;
}

/** Cut at a word boundary, the ellipsis included in the length. */
function kuerzen(t, hoechstens) {
  if (t.length <= hoechstens) return t;
  const g = t.lastIndexOf(' ', hoechstens - 1);
  return t.slice(0, g > hoechstens / 2 ? g : hoechstens - 1) + '…';
}

const KURZ = 400, KURZ_ROH = 1200, KURZ_VERSIONEN = 2000;
/** "2026.12.55" out of "v2026.12.55 (α)", or null. */
const versionsNummer = (v) => { const m = /^v(\d{1,9}(?:\.\d{1,9}){0,9})/.exec(v); return m ? m[1] : null; };
/** Year, month and commit name a version; what follows only tells the builds of it apart. */
const dreiTeile = (nummer) => nummer.split('.').slice(0, 3).join('.');

/**
 * intern/CHANGELOG.kurz.md: a heading "## <version>" and a sentence or two below. { genau, drei, naechste }: by the whole
 * number, by its first three parts, and the text of a "## vNEXT" that stands on top. The first entry of a version counts.
 */
function kurzLesen(text) {
  const genau = Object.create(null), drei = Object.create(null), inhalt = String(text);
  let naechste = null, version = null, teile = [], laenge = 0, anzahl = 0, zeilen = 0;
  const ablegen = () => {
    const s = version === null ? '' : kuerzen(reinerText(teile.join(' ')), KURZ);
    if (!s) return;
    if (version === 'vNEXT') { naechste = s; return; }
    if (!(version in genau)) genau[version] = s;
    const d = dreiTeile(version);
    if (!(d in drei)) drei[d] = s;
  };
  // one line at a time, see roadmapLesen()
  for (let von = inhalt.charCodeAt(0) === 0xfeff ? 1 : 0, bis; von < inhalt.length && anzahl <= KURZ_VERSIONEN && zeilen < ZEILEN; von = bis + 1) {
    zeilen++;
    bis = inhalt.indexOf('\n', von);
    if (bis < 0) bis = inhalt.length;
    const zeile = inhalt.slice(von, Math.min(bis, von + KURZ_ROH)).trim();
    if (/^#{1,6}[ \t]/.test(zeile)) {
      ablegen();
      const m = /^##[ \t]+(v[^ \t·]{1,60})/.exec(zeile);
      // a "vNEXT" further down is one that somebody forgot to rename
      version = m && /^vNEXT/i.test(m[1]) ? (anzahl ? null : 'vNEXT') : m ? versionsNummer(m[1]) : null;
      if (m) anzahl++;
      teile = [];
      laenge = 0;
      continue;
    }
    if (version === null || laenge >= KURZ_ROH || /^[-*_|: \t]*$/.test(zeile)) continue;
    const s = zeile.replace(/^[-*+>][ \t]+/, '');
    teile.push(s);
    laenge += s.length + 1;
  }
  ablegen();
  return { genau, drei, naechste };
}

/** Gives every version its `kurz`, the list being sorted with the newest first. */
function mitKurz(alle, text) {
  const k = kurzLesen(typeof text === 'string' ? text : '');
  const eigener = (v) => { const n = versionsNummer(v); return n === null ? null : k.genau[n] || k.drei[dreiTeile(n)] || null; };
  const schluessel = (v) => { const n = versionsNummer(v); return istNaechste(v) ? 'vNEXT' : n === null ? v : dreiTeile(n); };
  // "vNEXT" is for the newest version as long as that has no entry of its own; never for an older one
  const oben = alle.length && !eigener(alle[0].v) ? schluessel(alle[0].v) : null;
  for (const v of alle) v.kurz = eigener(v.v) || (schluessel(v.v) === oben ? k.naechste : null);
  return alle;
}

/** All versions of all channels, the highest number first. `texte` maps a channel to the text of its file. */
function versionen(texte, kurz) {
  const alle = [];
  for (const kanal of KANAELE) {
    if (typeof texte[kanal] !== 'string') continue;
    for (const v of changelog(texte[kanal])) alle.push({ v: v.v, kanal, datum: v.datum, ziel: v.ziel, blocks: v.blocks });
  }
  return mitKurz(alle.sort((a, b) => neuerZuerst(a.v, b.v)), kurz);
}

/** What the overview shows of the changelogs; "vNEXT" is no version yet, but counts in the total. */
function uebersicht(texte, kurz) {
  const alle = versionen(texte, kurz);
  const fertige = alle.filter((v) => !istNaechste(v.v));
  const neueste = fertige[0];
  return {
    neueste: neueste ? { v: neueste.v, kanal: neueste.kanal, datum: neueste.datum, zeilen: neueste.blocks.filter((b) => b.t === 'li').map((b) => b.s), kurz: neueste.kurz } : null,
    davor: fertige.slice(1).map((v) => ({ v: v.v, kanal: v.kanal, datum: v.datum })),
    versionen: alle.length,
    kanaele: KANAELE.filter((k) => typeof texte[k] === 'string'),
  };
}

/** True when the sign `zeichen` stands in the text more often than `hoechstens`; counts in strings too and stays linear. */
function mehrAls(text, zeichen, hoechstens) {
  let n = 0;
  for (let i = text.indexOf(zeichen); i >= 0; i = text.indexOf(zeichen, i + 1)) if (++n > hoechstens) return true;
  return false;
}

/** A data file of the Mockup-Zentrale, or null. It is parsed as JSON and never run. */
function zentraleDaten(text) {
  // only the beginning is matched: a pattern across the whole file takes minutes on a file with a long run of spaces
  const m = /^\uFEFF?(?:\s*\/\/[^\n]*\n)*\s*window\.ZENTRALE_DATA\s*=\s*(?=\{)/.exec(text.slice(0, DATEN_KOPF));
  if (!m) return null;
  // before parsing: 1 MB of "{}," becomes more objects than the container can hold
  if (mehrAls(text, '{', KLAMMERN) || mehrAls(text, '[', KLAMMERN) || mehrAls(text, ',', KOMMAS)) return null;
  try {
    return JSON.parse(text.slice(m[0].length).trimEnd().replace(/;$/, ''));
  } catch (fehler) {
    return null;
  }
}
/** Its topics, or null. */
function themen(text) {
  const daten = zentraleDaten(text), liste = daten && daten.topics;
  return Array.isArray(liste) ? liste.filter((t) => t && typeof t === 'object') : null;
}
/** The id it keeps the answers under, or null. */
function kennung(text) {
  const daten = zentraleDaten(text), id = daten && daten.config && daten.config.id;
  return typeof id === 'string' && id !== '' && id.length <= NAME ? id : null;
}

// control characters, those that turn the reading direction, and halves of a character pair (only those, because of "u"):
// a file must not disguise a name, and the page cannot put half a character into an address
const UNSICHTBAR = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ud800-\udfff]/gu;
const sichtbar = (s) => s.replace(UNSICHTBAR, ' ').replace(/ {2,}/g, ' ').trim();
const wort = (s, n) => (typeof s === 'string' ? s.slice(0, n) : '');
// Number() of an object with its own "toString" throws
const nummerVon = (t) => (typeof t.n === 'number' || typeof t.n === 'string' ? Number(t.n) || null : null);

/** Open as the Zentrale counts it: what waits for an answer. */
const wartetAuf = (t) => t.group === 'offen' && !!t.choice;
// data files written before "Im Bau" existed have no "stand": then only the open ones are known
const kenntStand = (liste) => liste.every((t) => STAENDE.includes(t.stand));

/** Counts as the Zentrale does: open is what waits for an answer; an open topic without questions is still being built. */
function zahlen(liste) {
  const wartet = liste.filter(wartetAuf);
  const kennt = kenntStand(liste);
  const fertig = kennt ? liste.filter((t) => !wartetAuf(t) && t.stand === 'fertig').length : null;
  return {
    alle: liste.length,
    offen: wartet.length,
    bau: kennt ? liste.length - wartet.length - fertig : null,
    fertig,
    namen: wartet.map((t) => sichtbar(wort(t.name, NAME))),
  };
}

/** Possible pictures, the newest topic first: { hell, dunkel, titel } with paths relative to the mockup folder. */
function bilder(liste) {
  const tag = (t) => (typeof t.date === 'string' && t.date !== '9999' ? t.date : '');
  const text = (s) => typeof s === 'string' && s !== '' && s.length <= BILDPFAD;
  const funde = [];
  const sortiert = liste.slice().sort((a, b) => (tag(a) < tag(b) ? 1 : tag(a) > tag(b) ? -1 : (nummerVon(b) || 0) - (nummerVon(a) || 0)));
  for (const t of sortiert) {
    // every candidate costs a look at the file system on each request
    if (funde.length >= BILDER) break;
    const titel = sichtbar(wort(t.name, NAME));
    if (t.preview && text(t.preview.light)) funde.push({ hell: t.preview.light, dunkel: text(t.preview.dark) ? t.preview.dark : t.preview.light, titel });
    for (const o of [t.hero].concat(Array.isArray(t.variants) ? t.variants : [])) {
      if (!o || !text(o.image)) continue;
      const dunkel = text(o.imageDark) ? o.imageDark : o.image;
      funde.push({ hell: o.image, dunkel, titel });
      // older data files name the picture from the folder of the topic
      if (text(t.topic)) funde.push({ hell: t.topic + '/' + o.image, dunkel: t.topic + '/' + dunkel, titel });
    }
  }
  return funde.slice(0, BILDER);
}

// Box, optional bold, then a number with a dot: this is what makes a line a sub-phase. The number must end there, so that
// neither "1.1ab" nor the "1.1" inside "1.1.2ab" counts. Never two space runs next to each other: that backtracks badly.
const TEILPHASE = /^[ \t]*(?:[-*+]|#{1,6}|\|)[ \t]*\[([ ~xX])\][ \t]*(?:\*\*|__)?(\d+(?:\.\d+)+[a-zA-Z]?)(?![a-zA-Z0-9]|_(?!_)|\.\d)/;
// A sub-phase written as a heading without a box. Three numbers with dots are a date or a version, not a sub-phase.
const OHNE_KASTEN = /^#{1,6}[ \t]+(?:\*\*|__)?(\d{1,3}\.\d{1,3}[a-zA-Z]?)(?![a-zA-Z0-9]|\.\d)/;
const ZAUN = /^[ \t]*(`{3,}|~{3,})/;

const PUNKTE = 2000, TITEL = 160, MEHR = 2000, MEHR_ALLE = 600000, ZEILE = 6000;
const DATUM = /(\d{4})-(\d\d)-(\d\d)(?!\d)|(\d\d?)\.(\d\d?)\.(\d{4})(?!\d)/;

function tag(m) {
  if (!m) return null;
  const [j, mo, t] = m[1] ? [m[1], m[2], m[3]] : [m[6], m[5].padStart(2, '0'), m[4].padStart(2, '0')];
  return Number(mo) >= 1 && Number(mo) <= 12 && Number(t) >= 1 && Number(t) <= 31 ? j + '-' + mo + '-' + t : null;
}

/**
 * Without HTML comments of one line and at most 2000 characters inside. Not as a pattern: that reads up to 2000 characters
 * again at every "<!--" that never ends.
 */
function ohneKommentare(t) {
  const stuecke = [];
  let ab = 0, ende = -1;
  for (let von = t.indexOf('<!--'); von >= 0;) {
    if (ende < von + 4) ende = t.indexOf('-->', von + 4);
    if (ende < 0) break;
    // too far away: no "<!--" before this place can reach that end either
    if (ende - von - 4 > 2000) { von = t.indexOf('<!--', ende - 2004); continue; }
    const umbruch = /[\n\r\u2028\u2029]/.exec(t.slice(von + 4, ende));
    if (umbruch) { von = t.indexOf('<!--', von + 4 + umbruch.index); continue; }
    stuecke.push(t.slice(ab, von));
    ab = ende + 3;
    von = t.indexOf('<!--', ab);
  }
  if (!ab) return t;
  stuecke.push(t.slice(ab));
  return stuecke.join('');
}

/** Markdown of one line as plain text. What stands in `code` stays as it is; what is struck through is gone. */
function reinerText(roh) {
  const teile = roh.slice(0, ZEILE).split('`');
  let aus = '';
  teile.forEach((t, i) => {
    if (!t) return;
    if (i % 2 && i < teile.length - 1) { aus += t; return; }
    aus += ohneKommentare(t).replace(/<br ?\/?>/gi, ' ').replace(/~~[^~]{0,2000}~~/g, '')
      .replace(/!?\[([^[\]]{0,500})\]\([^()\s]{0,1000}\)/g, '$1').replace(/\*{1,3}/g, '').replace(/(^|[\s(„"])_{1,2}(?=\S)|(\S)_{1,2}(?=[\s).,:;!?“"]|$)/g, '$1$2').replace(/\\([|*_`[\]#~])/g, '$1');
  });
  return sichtbar(aus);
}

/** Cells of a table row, without the empty ones at both ends. */
const zellen = (zeile) => zeile.slice(0, ZEILE).trim().replace(/^\|/, '').replace(/\\\|/g, '\u0001').replace(/\|$/, '').split('|', SPALTEN).map((z) => z.replace(/\u0001/g, '|').trim());

const ZEICHENENDE = /^[\s.:)–—-]+/;
/** Where the first sentence ends: not after "z. B.", "ca." or a number, and only before a new beginning. */
function satzende(t) {
  const muster = /[.!?](?=\s+["„»(*]?[A-ZÄÖÜ0-9])/g;
  for (let m; (m = muster.exec(t));) if (m[0] !== '.' || !/(^|[\s(])([a-zäöü]|[A-ZÄÖÜ]|ca|bzw|usw|inkl|ggf|evtl|vgl|Nr|Abs|St|Dr|\d{1,3})$/.test(t.slice(Math.max(0, m.index - 8), m.index))) return m.index + 1;
  return t.length;
}

/** Name, rest and date out of what stands behind the number. */
function titelUnd(roh, fertig) {
  let t = roh.slice(0, ZEILE), vorn = '', titel, rest;
  // "**1.1 Name** more": the bold part began before the number
  const fettOffen = /^(?:(?!\*\*).){1,400}?\*\*/.test(t) && (t.slice(0, 402).match(/\*\*/g) || []).length % 2 === 1 && !/^\s*\*\*/.test(t);
  t = t.replace(/^(\*\*|__)/, '').replace(ZEICHENENDE, '');
  let datum = null;
  let klammer = null;
  for (let k, i = 0; i < 3 && (k = /^\(([^()]{1,300})\)\s*/.exec(t)); i++) {
    klammer = k;
    t = t.slice(k[0].length).replace(ZEICHENENDE, '');
    const m = DATUM.exec(k[1]);
    if (!datum && m && m.index === 0) datum = tag(m);
    if (!(m && m.index === 0 && m[0].length === k[1].length)) vorn += (vorn ? '; ' : '') + k[1];
  }
  if (!klammer) {
    const m = DATUM.exec(t.slice(0, 12));
    if (m && m.index === 0) { datum = tag(m); if (datum) t = t.slice(m[0].length).replace(ZEICHENENDE, ''); }
  }
  const fett = fettOffen && !klammer ? /^((?:(?!\*\*).){1,400})\*\*/.exec(t) : /^\*\*((?:(?!\*\*).){1,400})\*\*/.exec(t);
  if (fett) { titel = reinerText(fett[1]); rest = reinerText(t.slice(fett[0].length)); }
  else { const ganz = reinerText(t), e = satzende(ganz); titel = ganz.slice(0, e); rest = ganz.slice(e); }
  // the date of completion is shown on its own
  // the spaces before it are cut afterwards: a "\s*" in front is quadratic on a run of no-break spaces
  const am = /\((\d{4}-\d\d-\d\d|\d\d?\.\d\d?\.\d{4})\)\.?$/.exec(titel);
  if (am) { titel = titel.slice(0, am.index).trimEnd(); if (!datum) datum = tag(DATUM.exec(am[1])); }
  if (titel.length > TITEL) {
    const zeichen = titel.search(/[:;] /), doppelpunkt = zeichen >= 15 && zeichen < TITEL ? zeichen : -1, wort = titel.lastIndexOf(' ', TITEL - 1), ab = doppelpunkt > 0 ? doppelpunkt : wort > 40 ? wort : TITEL - 1;
    rest = titel.slice(ab) + rest;
    titel = titel.slice(0, ab) + (ab === doppelpunkt ? '' : '…');
  }
  // a bracket that only closes in the rest belongs there as a whole
  const auf = titel.lastIndexOf('(');
  if (auf > 0 && titel.indexOf(')', auf) < 0 && rest.includes(')')) { rest = titel.slice(auf) + rest; titel = titel.slice(0, auf); }
  rest = rest.replace(/^[\s.:;–—-]+/, '');
  // "(27.12.2026, Mockup 1)" behind the name of something finished
  if (!datum && fertig) datum = erledigt(roh.slice(0, ZEILE)) || tag(DATUM.exec((/\((\d[\d.-]{7,9})(?=[,;)])/.exec(titel) || [])[1] || ''));
  return { titel: titel.replace(/[.:;]$/, '').trim(), rest: [vorn && reinerText(vorn), rest].filter(Boolean).join('\n'), datum };
}
/** A date that says when something was done; "Fertig, wenn …" does not. */
function erledigt(t) {
  const m = /(?:erledigt|fertig|abgeschlossen|gebaut|umgesetzt)(?!,? wenn)(?: seit| am|:)?[ *(]{0,4}(\d{4}-\d\d-\d\d|\d\d?\.\d\d?\.\d{4})/i.exec(t);
  return m ? tag(DATUM.exec(m[1])) : null;
}

/** The phase stands under every entry: a long remark in brackets after its name is left out there. */
function kurzePhase(text) {
  const klammer = text.length > 80 ? text.indexOf(' (') : -1;
  return klammer >= 5 ? text.slice(0, klammer).trim() : text;
}

const THEMEN = 2000, ERKLAERUNG = 600, REIHE = { offen: 0, bau: 1, fertig: 2 };

/**
 * The topics one by one, for the page of the mockups: open, being built, done, the newest first in each. Where a data file
 * knows no "stand", everything that is not open counts as done.
 */
function themenListe(liste) {
  const kennt = kenntStand(liste);
  const erklaerung = (t) => {
    for (const s of [t.about, t.note]) {
      const r = typeof s === 'string' ? reinerText(s) : '';
      if (r) return kuerzen(r, ERKLAERUNG);
    }
    return null;
  };
  const tagDes = (d) => (typeof d === 'string' && d.length === 10 ? tag(DATUM.exec(d)) : null);
  return liste.map((t) => ({
    t,
    nr: nummerVon(t),
    stand: wartetAuf(t) ? 'offen' : kennt && t.stand !== 'fertig' ? 'bau' : 'fertig',
    // the day it was decided, else the day of the mockup, as the Zentrale shows it; "9999" stands for no date
    datum: tagDes(t.chosenDate) || tagDes(t.date),
  })).sort((a, b) => REIHE[a.stand] - REIHE[b.stand] || ((a.datum || '') < (b.datum || '') ? 1 : (a.datum || '') > (b.datum || '') ? -1 : (b.nr || 0) - (a.nr || 0)))
    .slice(0, THEMEN)
    // "thema" is the address of the topic: taken out without a replacement, so that every real folder name stays as it is
    .map((x) => ({ nr: x.nr, thema: wort(x.t.topic, NAME).replace(UNSICHTBAR, ''), name: sichtbar(wort(x.t.name, NAME)), stand: x.stand, datum: x.datum, text: erklaerung(x.t) }));
}

/** A line of the text below a sub-phase as plain text: without quote signs, callout markers and list signs; '' for nothing. */
function textZeile(zeile) {
  let t = zeile.slice(0, ZEILE).trim();
  const zitat = /^[ \t]*>[ \t>]*/.exec(t);
  if (zitat) t = t.slice(zitat[0].length).replace(/^\[![A-Za-z]{1,20}\][+-]?/, '').replace(/^[ \t]*#{1,6}[ \t]/, '');
  if (/^[ \t|:-]*$/.test(t)) return ''; // empty, a rule or the line below the head of a table
  const punkt = /^[ \t]*(?:[-*+]|\d{1,3}[.)])[ \t]+(?:\[([ ~xX])\][ \t]+)?/.exec(t);
  const inhalt = reinerText(punkt ? t.slice(punkt[0].length) : /^[ \t]*\|/.test(t) ? zellen(t).filter(Boolean).join(' · ') : t);
  if (!inhalt || /^[-|:\s]+$/.test(inhalt)) return '';
  return (punkt ? (punkt[1] === 'x' || punkt[1] === 'X' ? '✓ ' : punkt[1] ? '○ ' : '• ') : '') + inhalt;
}

/** A heading or title reduced to its words: no brackets, no numbering in front, no punctuation, lower case. */
function woerter(t) {
  return ' ' + t.toLowerCase().replace(/\([^()]{0,300}\)|\[[^[\]]{0,300}\]/g, ' ').replace(/^\s*(?:(?:phase|stufe|teil)\s*)?\d{1,4}(?:\.\d{1,4}[a-z]?){0,5}(?![a-z0-9])/, '')
    .replace(/[\s!-\/:-@[-`{-~\u00a0-\u00bf\u2010-\u206f]+/g, ' ').trim() + ' ';
}
/** True when the phase says nothing, or hardly anything, beyond the title. "Body and timeline" does say more than "Timeline". */
function sagtDasselbe(phase, titel) {
  const a = woerter(phase), b = woerter(titel);
  return a.length > 2 && b.length > 2 && (b.includes(a) || (a.includes(b) && b.length >= a.length * 0.6));
}

/**
 * Sub-phases of a roadmap: { zahlen, punkte, gekuerzt }. Tile and page both come from here, so their numbers cannot differ.
 * `zahlen` ({ alle, offen, arbeit, fertig }) is null when there is none, and also when a heading names a sub-phase that has no
 * box anywhere: half a count would look like a finished project. The texts are only put together with `mitText`.
 */
function roadmapLesen(text, mitText) {
  const inhalt = String(text), gezaehlt = new Set(), ohne = new Set();
  const zahlen = { alle: 0, offen: 0, arbeit: 0, fertig: 0 };
  let punkte = [], gekuerzt = false, menge = 0, ueberschriften = [], ersteUeberschrift = true, kopf = [], vorige = '';
  let jetzt = null, zaun = ''; // jetzt: the sub-phase whose text is still being read
  // struck through: lines indented deeper than this, or everything below a heading of this level, are left out
  let wegEinzug = -1, wegEbene = 0;
  const setzen = (punkt, zeilen) => {
    const mehr = kuerzen(zeilen.join('\n').trim(), MEHR), bisher = punkt.mehr ? punkt.mehr.length : 0;
    // what no longer fits keeps what it has
    if (menge - bisher + mehr.length > MEHR_ALLE) { gekuerzt = gekuerzt || mehr !== ''; return; }
    menge += mehr.length - bisher;
    punkt.mehr = mehr || null;
  };
  const fertigLesen = () => {
    if (!jetzt) return;
    setzen(jetzt.punkt, jetzt.zeilen);
    jetzt = null;
  };
  const dazu = (ziel, zeile) => { if (zeile && ziel.laenge <= MEHR) { ziel.zeilen.push(zeile); ziel.laenge += zeile.length + 1; } };
  // Every open heading also collects the text of its whole section: where it holds one sub-phase only, that text is its own,
  // indented or not. As soon as a second number shows up in it, the section belongs to nobody.
  const sammelt = () => ueberschriften.some((u) => !u.mehrere && u.laenge <= MEHR);
  const inAbschnitte = (zeile) => { for (const u of ueberschriften) if (!u.mehrere) dazu(u, zeile); };
  const schliessen = (ebene) => {
    while (ueberschriften.length && ueberschriften[ueberschriften.length - 1].ebene >= ebene) {
      const u = ueberschriften.pop();
      if (u.punkt && !u.mehrere) setzen(u.punkt, u.zeilen);
    }
  };

  // one line at a time: splitting a large file into an array costs too much of the 64 MB
  for (let von = inhalt.charCodeAt(0) === 0xfeff ? 1 : 0, bis; von < inhalt.length; von = bis + 1) {
    bis = inhalt.indexOf('\n', von);
    if (bis < 0) bis = inhalt.length;
    const zeile = inhalt.slice(von, bis);
    let m = ZAUN.exec(zeile);
    if (zaun) {
      // a code block ends with the same sign, at least as often, and nothing else on the line
      if (m && m[1].startsWith(zaun) && zeile.trim() === m[1]) zaun = '';
      continue;
    }
    // three backticks around a word within a line are no code block
    if (m && !(m[1][0] === '`' && zeile.indexOf('`', m[0].length) >= 0)) { zaun = m[1]; continue; }
    m = TEILPHASE.exec(zeile);
    const ohneKasten = m ? null : OHNE_KASTEN.exec(zeile);
    if (ohneKasten) ohne.add(ohneKasten[1]);
    const neu = m && !gezaehlt.has(m[2]), stand = m && (m[1] === ' ' ? 'offen' : m[1] === '~' ? 'arbeit' : 'fertig');
    if (neu) { gezaehlt.add(m[2]); zahlen.alle++; zahlen[stand]++; }
    if (!mitText) continue;

    const h = /^(#{1,6})[ \t]/.exec(zeile), ebene = h ? h[1].length : 0;
    if (h) {
      fertigLesen();
      schliessen(ebene);
      wegEinzug = -1;
      if (ebene <= wegEbene) wegEbene = 0;
    }
    const nummer = m ? m[2] : ohneKasten ? ohneKasten[1] : null;
    // the columns of a table row are its text already
    if (nummer) for (const u of ueberschriften) { if ((u.nummer !== null && u.nummer !== nummer) || /^[ \t]*\|/.test(zeile)) u.mehrere = true; u.nummer = nummer; }
    if (neu) {
      fertigLesen();
      const tabelle = /^[ \t]*\|/.test(zeile);
      const oben = ueberschriften.length ? ueberschriften[ueberschriften.length - 1] : null;
      if (punkte.length >= PUNKTE) { gekuerzt = true; continue; }
      // "| [x] 1.1 | name | goal |" and "| [x] 1.1 name | goal |"
      const dahinter = zeile.slice(m[0].length), eigene = /^[\s*_]*\|/.test(dahinter) ? 1 : 0;
      const spalten = tabelle ? zellen(eigene ? dahinter.slice(dahinter.indexOf('|')) : dahinter) : null;
      const t = titelUnd(spalten ? spalten[0] : zeile.slice(m[0].length), stand === 'fertig');
      const zeilen = t.rest ? [t.rest] : [];
      if (spalten) {
        for (let i = 1; i < spalten.length; i++) { const w = reinerText(spalten[i]); if (w) zeilen.push((kopf[i + eigene] ? kopf[i + eigene] + ': ' : '') + w); }
        if (!t.datum && stand === 'fertig') t.datum = erledigt(spalten.slice(1).join(' | '));
      }
      const titel = t.titel || 'Unterphase ' + m[2];
      const phase = oben && !sagtDasselbe(oben.text, titel) ? kurzePhase(oben.text) : null;
      const punkt = { nummer: m[2], stand, phase, titel, mehr: null, datum: t.datum };
      punkte.push(punkt);
      if (oben && !oben.punkt) oben.punkt = punkt;
      for (const z of zeilen) inAbschnitte(z);
      jetzt = { punkt, zeilen, laenge: zeilen.join('\n').length, einzug: tabelle ? -1 : h ? 0 : /^[ \t]*/.exec(zeile)[0].length, ueberschrift: !!h };
      if (tabelle) fertigLesen();
      continue;
    }
    if (h) {
      const roh = zeile.slice(ebene, ZEILE).trim().replace(/[ \t]#+[ \t]*$/, '');
      const name = reinerText(roh).replace(/^\[[ ~xX]\]\s*/, '').slice(0, 200);
      if (!wegEbene && /^(?:\[[ ~xX]\][ \t]*)?(?:\*\*|__)?~~/.test(roh)) wegEbene = ebene;
      else if (!wegEbene) inAbschnitte(name);
      // the title of the file is no phase
      if (!(ersteUeberschrift && ebene === 1) && name) ueberschriften.push({ ebene, text: name, nummer: null, mehrere: false, punkt: null, zeilen: [], laenge: 0 });
      ersteUeberschrift = false;
      continue;
    }
    if (/^[ \t]*\|/.test(zeile) && /^[\s|:-]+$/.test(zeile.slice(0, ZEILE)) && zeile.includes('-')) kopf = zellen(vorige).map(reinerText);
    vorige = /^[ \t]*\|/.test(zeile) ? zeile : '';
    if (!zeile.trim()) continue;
    const einzug = /^[ \t]*/.exec(zeile)[0].length;
    // struck through, or the same number once more: only the second belongs to this one
    const kasten = /^[ \t]*(?:[-*+]|\|)[ \t]*\[[ ~xX]\][ \t]*(?:\*\*|__)?~~/.test(zeile);
    if (jetzt && (kasten || (m && m[2] !== jetzt.punkt.nummer) || (!jetzt.ueberschrift && einzug <= jetzt.einzug))) fertigLesen();
    if (wegEinzug >= 0 && einzug <= wegEinzug) wegEinzug = -1;
    if (kasten && wegEinzug < 0) wegEinzug = einzug;
    const imAbschnitt = wegEinzug < 0 && !wegEbene && sammelt();
    if (!jetzt && !imAbschnitt) continue;
    if (jetzt && !jetzt.punkt.datum && jetzt.punkt.stand === 'fertig' && m) jetzt.punkt.datum = erledigt(zeile.slice(0, ZEILE));
    const inhaltDerZeile = textZeile(zeile);
    if (jetzt) dazu(jetzt, inhaltDerZeile);
    if (imAbschnitt) inAbschnitte(inhaltDerZeile);
  }
  fertigLesen();
  schliessen(1);
  if (!zahlen.alle || [...ohne].some((nummer) => !gezaehlt.has(nummer))) return { zahlen: null, punkte: [], gekuerzt: false };
  return { zahlen, punkte, gekuerzt };
}
const roadmap = (text) => roadmapLesen(text, false).zahlen;
/** Numbers and what comes next: the first sub-phase in progress, otherwise the first open one. */
function roadmapKurz(text) {
  const { zahlen, punkte } = roadmapLesen(text, true);
  const p = punkte.find((x) => x.stand === 'arbeit') || punkte.find((x) => x.stand === 'offen');
  return { zahlen, naechstes: p ? { nummer: p.nummer, titel: p.titel, stand: p.stand } : null };
}
const roadmapListe = (text) => roadmapLesen(text, true);

const ganz = (n, von, bis) => typeof n === 'number' && Number.isInteger(n) && n >= von && n <= bis;

/** Registration of an open list for exactly this project, or null as soon as one field is not as agreed. */
function anmeldung(text, slug) {
  let a;
  try { a = JSON.parse(text); } catch (fehler) { return null; }
  if (!a || typeof a !== 'object' || a.version !== 1 || a.slug !== slug) return null;
  if (!ganz(a.port, 1024, 65535) || !ganz(a.zeilen, 0, 100000) || !ganz(a.pid, 1, 4294967295)) return null;
  if (typeof a.token !== 'string' || a.token.length !== 48 || !/^[0-9a-f]+$/.test(a.token)) return null;
  if (!KANAELE.includes(a.kanal)) return null;
  if (typeof a.gestartet !== 'string' || !/^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/.test(a.gestartet)) return null;
  return { port: a.port, token: a.token, kanal: a.kanal, zeilen: a.zeilen };
}

// ---------- days with work, from Git's log ----------
const TAGE = 14, TAGLAENGE = 86400000;
// more days than are ever shown, so that a clock that was ahead cannot push the real ones out
const LOGTAGE_MERKEN = 64, LOGZEILE = 16384;
const EINTRAG = /^[0-9a-f]{40,64} [0-9a-f]{40,64} [^\t]*> (\d{1,11}) ([+-](?:0\d|1[0-4])[0-5]\d)(?:\t([\s\S]*))?$/;
// "commit:", "commit (initial):", "commit (amend):", "commit (merge):", "commit (cherry-pick):". Clone, pull, fetch, checkout,
// reset and fast-forwards only move what exists; so does a rebase, whose lines read "rebase (start): …", "rebase (pick): …".
const ARBEIT = /^commit(?: \([^)]*\))?:/;

/** Minutes east of UTC of a zone as Git writes it, for example "+0100". */
const versatz = (zone) => (zone.charAt(0) === '-' ? -1 : 1) * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(3)));
/** Number of the calendar day a moment falls on in that zone. */
const tagIn = (ms, zone) => Math.floor((ms + versatz(zone) * 60000) / TAGLAENGE);

/** Zone of this machine at that moment, written as Git writes it. */
function ortszone(ms) {
  const v = -new Date(ms).getTimezoneOffset(), b = Math.abs(v), zwei = (n) => (n < 10 ? '0' : '') + n;
  return (v < 0 ? '-' : '+') + zwei(Math.floor(b / 60)) + zwei(b % 60);
}

/**
 * The work in the end of Git's log: { bekannt, tage: [[seconds, zone]] }, one entry for each calendar day, the latest lines
 * first. Nothing else of a line is kept. `ganz` is false when the text starts in the middle of the file.
 * `bekannt` is false for a log without a single message: the server wrote it from a source that does not tell the days.
 */
function logArbeit(text, ganz) {
  const zeilen = String(text).split('\n'), tage = [], gesehen = {};
  let eintraege = 0, meldungen = 0;
  for (let i = zeilen.length - 1; i >= (ganz ? 0 : 1) && tage.length < LOGTAGE_MERKEN; i--) {
    if (!zeilen[i] || zeilen[i].length > LOGZEILE) continue;
    const m = EINTRAG.exec(zeilen[i]);
    if (!m) continue;
    eintraege++;
    if (!m[3]) continue;
    meldungen++;
    if (!ARBEIT.test(m[3])) continue;
    const zeit = Number(m[1]), tag = tagIn(zeit * 1000, m[2]);
    if (!gesehen[tag]) { gesehen[tag] = true; tage.push([zeit, m[2]]); }
  }
  return { bekannt: !eintraege || meldungen > 0, tage };
}

/**
 * Which of the last 14 days these [seconds, zone] entries fall on: [["YYYY-MM-DD", zone]], newest first. Day and today are
 * both taken in the zone of the entry. A time far ahead is a wrong clock and says nothing.
 */
function arbeitstage(eintraege, jetzt) {
  const tage = {};
  for (const [sekunden, zone] of eintraege) {
    const zeit = sekunden * 1000;
    if (!(zeit > 0 && zeit < jetzt + TAGLAENGE)) continue;
    // a little ahead are only two clocks that differ
    const tag = tagIn(Math.min(zeit, jetzt), zone);
    if (tagIn(jetzt, zone) - tag >= TAGE) continue;
    const datum = new Date(tag * TAGLAENGE).toISOString().slice(0, 10);
    if (!tage[datum]) tage[datum] = zone;
  }
  return Object.keys(tage).sort().reverse().slice(0, TAGE).map((datum) => [datum, tage[datum]]);
}

/** Parts of a decoded path below a folder, or null when one of them is not a plain name. */
function teile(rest) {
  const namen = rest.split('/');
  for (const name of namen) {
    // hidden names; characters Windows treats specially (also in the private range Docker maps them to); short names such as GIT~1
    if (!name || name[0] === '.' || /[\u0000-\u001f\u007f\\:*?"<>|\uf000-\uf0ff\ufffd]/.test(name) || /[. ]$/.test(name) || /~\d/.test(name)) return null;
  }
  return namen;
}

export default { KANAELE, changelog, versionen, uebersicht, themen, kennung, zahlen, themenListe, bilder, roadmap, roadmapKurz, roadmapListe, anmeldung, teile, ortszone, logArbeit, arbeitstage };
