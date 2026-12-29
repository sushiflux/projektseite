// Parsers without file access: changelog text, data file of the Mockup-Zentrale, registration of an open list.

const STAENDE = ['offen', 'bau', 'fertig'];
const KANAELE = ['release', 'beta', 'nightly'];

/** German part of a changelog as versions with blocks: h (area), sub (group), li (entry), p (text). */
function changelog(text) {
  const zeilen = String(text).replace(/^\uFEFF/, '').split(/\r?\n/);
  const start = zeilen.findIndex((z) => /^#{1,2} Deutsch\s*$/.test(z));
  if (start < 0) return [];
  const versionen = [];
  let version = null, offen = null;
  for (const zeile of zeilen.slice(start + 1)) {
    let m;
    if ((m = /^## (v\S.*)$/.exec(zeile))) {
      const teile = m[1].split(' · ').map((s) => s.trim());
      const datum = teile.slice(1).find((s) => /^\d{4}-\d{2}-\d{2}$/.test(s)) || '';
      version = { v: teile[0].replace(/\s*\((α|β)\)$/, ''), datum, ziel: teile.slice(1).filter((s) => s !== datum).join(' · '), blocks: [] };
      versionen.push(version);
      offen = null;
      continue;
    }
    if (!version) continue;
    const kurz = zeile.trim();
    if (!kurz || /^---+$/.test(kurz) || /^<a /.test(zeile)) { offen = null; continue; }
    if ((m = /^### (.*)$/.exec(zeile))) { version.blocks.push({ t: 'h', s: m[1].trim() }); offen = null; continue; }
    if ((m = /^#{4,} (.*)$/.exec(zeile)) || (m = /^\*\*([^*]+)\*\*\s*$/.exec(zeile))) { version.blocks.push({ t: 'sub', s: m[1].trim() }); offen = null; continue; }
    if ((m = /^(\s*)[-*] (.*)$/.exec(zeile))) {
      offen = { t: 'li', s: m[2].trim() };
      if (m[1].length >= 2) offen.tief = 1;
      version.blocks.push(offen);
      continue;
    }
    if (offen) { offen.s += ' ' + kurz; continue; }
    offen = { t: 'p', s: kurz };
    version.blocks.push(offen);
  }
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

/** All versions of all channels, the highest number first. `texte` maps a channel to the text of its file. */
function versionen(texte) {
  const alle = [];
  for (const kanal of KANAELE) {
    if (typeof texte[kanal] !== 'string') continue;
    for (const v of changelog(texte[kanal])) alle.push({ v: v.v, kanal, datum: v.datum, ziel: v.ziel, blocks: v.blocks });
  }
  return alle.sort((a, b) => neuerZuerst(a.v, b.v));
}

/** What the overview shows of the changelogs; "vNEXT" is no version yet, but counts in the total. */
function uebersicht(texte) {
  const alle = versionen(texte);
  const fertige = alle.filter((v) => !istNaechste(v.v));
  const neueste = fertige[0];
  return {
    neueste: neueste ? { v: neueste.v, kanal: neueste.kanal, datum: neueste.datum, zeilen: neueste.blocks.filter((b) => b.t === 'li').map((b) => b.s) } : null,
    davor: fertige.slice(1).map((v) => ({ v: v.v, kanal: v.kanal, datum: v.datum })),
    versionen: alle.length,
    kanaele: KANAELE.filter((k) => typeof texte[k] === 'string'),
  };
}

/** Topics of a data file of the Mockup-Zentrale, or null. The file is parsed as JSON and never run. */
function themen(text) {
  // only the beginning is matched: a pattern across the whole file takes minutes on a file with a long run of spaces
  const m = /^\uFEFF?(?:\s*\/\/[^\n]*\n)*\s*window\.ZENTRALE_DATA\s*=\s*(?=\{)/.exec(text);
  if (!m) return null;
  try {
    const liste = JSON.parse(text.slice(m[0].length).trimEnd().replace(/;$/, '')).topics;
    return Array.isArray(liste) ? liste.filter((t) => t && typeof t === 'object') : null;
  } catch (fehler) {
    return null;
  }
}

/** Counts as the Zentrale does: open is what waits for an answer; an open topic without questions is still being built. */
function zahlen(liste) {
  const wartet = liste.filter((t) => t.group === 'offen' && !!t.choice);
  // data files written before "Im Bau" existed have no "stand": then only the open ones are known
  const kennt = liste.every((t) => STAENDE.includes(t.stand));
  const fertig = kennt ? liste.filter((t) => !wartet.includes(t) && t.stand === 'fertig').length : null;
  const punkt = (stand) => (t) => ({ nr: Number(t.n) || null, thema: String(t.topic || ''), name: String(t.name || ''), stand });
  const imBau = kennt ? liste.filter((t) => !wartet.includes(t) && t.stand !== 'fertig') : [];
  return {
    alle: liste.length,
    offen: wartet.length,
    bau: kennt ? liste.length - wartet.length - fertig : null,
    fertig,
    namen: wartet.map((t) => String(t.name || '')),
    // what is not done yet, by title: waiting for an answer first, then what is being built
    punkte: wartet.map(punkt('offen')).concat(imBau.map(punkt('bau'))),
  };
}

/** Possible pictures, the newest topic first: { hell, dunkel, titel } with paths relative to the mockup folder. */
function bilder(liste) {
  const tag = (t) => (typeof t.date === 'string' && t.date !== '9999' ? t.date : '');
  const text = (s) => typeof s === 'string' && s !== '';
  const funde = [];
  const sortiert = liste.slice().sort((a, b) => (tag(a) < tag(b) ? 1 : tag(a) > tag(b) ? -1 : (Number(b.n) || 0) - (Number(a.n) || 0)));
  for (const t of sortiert) {
    const titel = String(t.name || '');
    if (t.preview && text(t.preview.light)) funde.push({ hell: t.preview.light, dunkel: text(t.preview.dark) ? t.preview.dark : t.preview.light, titel });
    for (const o of [t.hero].concat(Array.isArray(t.variants) ? t.variants : [])) {
      if (!o || !text(o.image)) continue;
      const dunkel = text(o.imageDark) ? o.imageDark : o.image;
      funde.push({ hell: o.image, dunkel, titel });
      // older data files name the picture from the folder of the topic
      if (text(t.topic)) funde.push({ hell: t.topic + '/' + o.image, dunkel: t.topic + '/' + dunkel, titel });
    }
  }
  return funde;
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

/** Markdown of one line as plain text. What stands in `code` stays as it is; what is struck through is gone. */
function reinerText(roh) {
  const teile = roh.slice(0, ZEILE).split('`');
  let aus = '';
  teile.forEach((t, i) => {
    if (i % 2 && i < teile.length - 1) { aus += t; return; }
    aus += t.replace(/<!--.{0,2000}?-->/g, '').replace(/<br ?\/?>/gi, ' ').replace(/~~[^~]{0,2000}~~/g, '')
      .replace(/!?\[([^[\]]{0,500})\]\([^()\s]{0,1000}\)/g, '$1').replace(/\*{1,3}/g, '').replace(/(^|[\s(„"])_{1,2}(?=\S)|(\S)_{1,2}(?=[\s).,:;!?“"]|$)/g, '$1$2').replace(/\\([|*_`[\]#~])/g, '$1');
  });
  return aus.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ').replace(/ {2,}/g, ' ').trim();
}

/** Cells of a table row, without the empty ones at both ends. */
const zellen = (zeile) => zeile.slice(0, ZEILE).trim().replace(/^\|/, '').replace(/\\\|/g, '\u0001').replace(/\|$/, '').split('|').map((z) => z.replace(/\u0001/g, '|').trim());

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
  const am = /\s*\((\d{4}-\d\d-\d\d|\d\d?\.\d\d?\.\d{4})\)\.?$/.exec(titel);
  if (am) { titel = titel.slice(0, am.index); if (!datum) datum = tag(DATUM.exec(am[1])); }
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
  const fertigLesen = () => {
    if (!jetzt) return;
    let mehr = jetzt.zeilen.join('\n').trim();
    if (mehr.length > MEHR) { const g = mehr.lastIndexOf(' ', MEHR - 1); mehr = mehr.slice(0, g > MEHR / 2 ? g : MEHR - 1) + '…'; }
    if (menge + mehr.length > MEHR_ALLE) { gekuerzt = gekuerzt || mehr !== ''; mehr = ''; }
    menge += mehr.length;
    jetzt.punkt.mehr = mehr || null;
    jetzt = null;
  };
  const dazu = (zeile) => { if (zeile && jetzt.laenge <= MEHR) { jetzt.zeilen.push(zeile); jetzt.laenge += zeile.length + 1; } };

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
    if (neu) {
      fertigLesen();
      const tabelle = /^[ \t]*\|/.test(zeile);
      if (h) ueberschriften = ueberschriften.filter((u) => u.ebene < ebene);
      const phase = ueberschriften.length ? kurzePhase(ueberschriften[ueberschriften.length - 1].text) : null;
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
      const punkt = { nummer: m[2], stand, phase, titel: t.titel || 'Unterphase ' + m[2], mehr: null, datum: t.datum };
      punkte.push(punkt);
      jetzt = { punkt, zeilen, laenge: zeilen.join('\n').length, einzug: tabelle ? -1 : h ? 0 : /^[ \t]*/.exec(zeile)[0].length, ueberschrift: !!h };
      if (tabelle) fertigLesen();
      continue;
    }
    if (h) {
      fertigLesen();
      const name = reinerText(zeile.slice(ebene, ZEILE).trim().replace(/[ \t]#+[ \t]*$/, '')).replace(/^\[[ ~xX]\]\s*/, '').slice(0, 200);
      ueberschriften = ueberschriften.filter((u) => u.ebene < ebene);
      // the title of the file is no phase
      if (!(ersteUeberschrift && ebene === 1) && name) ueberschriften.push({ ebene, text: name });
      ersteUeberschrift = false;
      continue;
    }
    if (/^[ \t]*\|/.test(zeile) && /^[\s|:-]+$/.test(zeile.slice(0, ZEILE)) && zeile.includes('-')) kopf = zellen(vorige).map(reinerText);
    vorige = /^[ \t]*\|/.test(zeile) ? zeile : '';
    if (!jetzt || !zeile.trim()) continue;
    // struck through, or the same number once more: only the second belongs to this one
    const kasten = /^[ \t]*(?:[-*+]|\|)[ \t]*\[[ ~xX]\][ \t]*(?:\*\*|__)?~~/.test(zeile);
    if (kasten || (m && m[2] !== jetzt.punkt.nummer) || (!jetzt.ueberschrift && /^[ \t]*/.exec(zeile)[0].length <= jetzt.einzug)) { fertigLesen(); continue; }
    const punktzeile = /^[ \t]*(?:[-*+]|\d{1,3}[.)])[ \t]+(?:\[([ ~xX])\][ \t]+)?/.exec(zeile);
    if (!jetzt.punkt.datum && jetzt.punkt.stand === 'fertig' && m) jetzt.punkt.datum = erledigt(zeile.slice(0, ZEILE));
    const inhaltDerZeile = reinerText(punktzeile ? zeile.slice(punktzeile[0].length) : zeile.replace(/^[ \t]*>?[ \t]*/, ''));
    if (inhaltDerZeile && !/^[-|:\s]+$/.test(inhaltDerZeile)) dazu((punktzeile ? (punktzeile[1] === 'x' || punktzeile[1] === 'X' ? '✓ ' : punktzeile[1] ? '○ ' : '• ') : '') + inhaltDerZeile);
  }
  fertigLesen();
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

/** Parts of a decoded path below a folder, or null when one of them is not a plain name. */
function teile(rest) {
  const namen = rest.split('/');
  for (const name of namen) {
    // hidden names; characters Windows treats specially (also in the private range Docker maps them to); short names such as GIT~1
    if (!name || name[0] === '.' || /[\u0000-\u001f\u007f\\:*?"<>|\uf000-\uf0ff\ufffd]/.test(name) || /[. ]$/.test(name) || /~\d/.test(name)) return null;
  }
  return namen;
}

export default { KANAELE, changelog, versionen, uebersicht, themen, zahlen, bilder, roadmap, roadmapKurz, roadmapListe, anmeldung, teile };
