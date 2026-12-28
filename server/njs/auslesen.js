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
  return {
    alle: liste.length,
    offen: wartet.length,
    bau: kennt ? liste.length - wartet.length - fertig : null,
    fertig,
    namen: wartet.map((t) => String(t.name || '')),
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

/**
 * Sub-phases of a roadmap, only counted: { alle, offen, arbeit, fertig }, or null when there is none. Also null when a
 * heading names a sub-phase that has no box anywhere: half a count would look like a finished project.
 */
function roadmap(text) {
  const inhalt = String(text), gezaehlt = new Set(), ohne = new Set();
  const zahlen = { alle: 0, offen: 0, arbeit: 0, fertig: 0 };
  let zaun = '';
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
    if (!m) {
      m = OHNE_KASTEN.exec(zeile);
      if (m) ohne.add(m[1]);
      continue;
    }
    if (gezaehlt.has(m[2])) continue;
    gezaehlt.add(m[2]);
    zahlen.alle++;
    zahlen[m[1] === ' ' ? 'offen' : m[1] === '~' ? 'arbeit' : 'fertig']++;
  }
  for (const nummer of ohne) if (!gezaehlt.has(nummer)) return null;
  return zahlen.alle ? zahlen : null;
}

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

export default { KANAELE, changelog, versionen, uebersicht, themen, zahlen, bilder, roadmap, anmeldung, teile };
