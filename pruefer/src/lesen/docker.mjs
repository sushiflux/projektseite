// Dockerfile and compose file: which images are used, and for what. Values are only looked up in the file itself, never in .env.

// A chain of ARGs doubling each other ("ARG a=$b$b") grows exponentially. Nothing a real image name needs comes close, so
// anything past this is treated as unresolvable instead of built to the end.
const EINSATZ_MAX = 100_000;

/** Replaces $VAR, ${VAR}, ${VAR:-default}; null when a value is missing or the result would grow out of bounds. */
export function einsetzen(roh, werte) {
  let fehlt = false;
  const ersetzen = (text, tiefe) => {
    let aus = '';
    for (let i = 0; i < text.length; i++) {
      if (aus.length > EINSATZ_MAX) { fehlt = true; break; }
      if (text[i] !== '$') { aus += text[i]; continue; }
      if (text[i + 1] === '$') { aus += '$'; i++; continue; }
      let name, vorgabe = null, m;
      if (text[i + 1] === '{') {
        let auf = 1, j = i + 2;
        for (; j < text.length && auf; j++) { if (text[j] === '{') auf++; else if (text[j] === '}') auf--; }
        m = /^([A-Za-z_]\w*)(?:(:?[-+?])([\s\S]*))?$/.exec(text.slice(i + 2, j - 1));
        i = j - 1;
        if (!m) { fehlt = true; continue; }
        name = m[1];
        if (m[2]?.endsWith('+')) continue; // only applies when somebody sets the value
        if (m[2]?.endsWith('-')) vorgabe = m[3];
      } else {
        m = /^[A-Za-z_]\w*/.exec(text.slice(i + 1));
        if (!m) { aus += '$'; continue; }
        name = m[0];
        i += name.length;
      }
      const wert = werte.get(name) || vorgabe;
      if (wert === null || wert === undefined || tiefe > 4) fehlt = true; else aus += ersetzen(wert, tiefe + 1);
    }
    return aus;
  };
  const text = ersetzen(roh, 0);
  return fehlt || !text ? null : text;
}

/** Splits an image name; null when it is none. No registry named means Docker Hub. */
export function image(ref) {
  const m = /^([a-z0-9][\w.:/-]*?)(?::([\w][\w.-]{0,127}))?(?:@(sha256:[0-9a-f]{64}))?$/i.exec(ref);
  if (!m || ref.length > 300) return null;
  const teile = m[1].split('/');
  const eigene = teile.length > 1 && /[.:]|^localhost$/.test(teile[0]);
  const host = eigene ? teile.shift().toLowerCase().replace(/^(index\.|registry-1\.)?docker\.io$/, 'docker.io') : 'docker.io';
  if (!teile.length || teile.some((t) => !/^[a-z0-9]+(?:[._-]+[a-z0-9]+)*$/.test(t))) return null;
  const pfad = host === 'docker.io' && teile.length === 1 ? 'library/' + teile[0] : teile.join('/');
  return { host, pfad, name: pfad.replace(/^library\//, ''), tag: m[2] ?? (m[3] ? null : 'latest'), digest: m[3] ?? null };
}

// Images one builds with. Their content stays behind, only what was built moves on.
const BAUKASTEN = /(^|\/)(node|golang|python|rust|maven|gradle|gcc|buildpack-deps|eclipse-temurin|dotnet\/sdk|sdk)$/;
// Does a RUN line refresh the system packages? Checked per command (split on the shell separators), and by the presence of
// a package manager and an upgrade word rather than one pattern with a greedy gap: "apk apk apk ..." would otherwise make
// that gap backtrack quadratically. A false positive only means a few OS CVEs are discounted, so order inside one command
// does not have to be exact.
function aktualisiert(rest) {
  for (const befehl of rest.split(/&&|\|\||[;|\n]/)) {
    if (/\bapk\b/.test(befehl) && /\bupgrade\b/.test(befehl)) return true;
    if (/\bapt(-get)?\b/.test(befehl) && /\bupgrade\b/.test(befehl)) return true;
    if (/\b(dnf|microdnf|yum)\b/.test(befehl) && /\b(update|upgrade)\b/.test(befehl)) return true;
  }
  return false;
}

/** Instructions of a Dockerfile: [{ wort, rest }], continuation lines joined, here-documents attached to their instruction. */
function anweisungen(inhalt) {
  const zeilen = inhalt.replace(/^\uFEFF/, '').split(/\r?\n/), liste = [];
  const fort = /^#\s*escape\s*=\s*`/im.test(zeilen.slice(0, 5).join('\n')) ? /`\s*$/ : /\\\s*$/;
  for (let i = 0; i < zeilen.length; i++) {
    if (/^\s*(#|$)/.test(zeilen[i])) continue;
    const teile = [];
    for (; i < zeilen.length; i++) {
      if (/^\s*#/.test(zeilen[i])) continue;
      teile.push(zeilen[i].replace(fort, ' '));
      if (!fort.test(zeilen[i])) break;
    }
    const m = /^\s*([A-Za-z]+)\s+([\s\S]*)$/.exec(teile.join(''));
    if (!m) continue;
    const befehl = { wort: m[1].toUpperCase(), rest: m[2].trim() };
    if (/^(RUN|COPY|ADD)$/.test(befehl.wort)) for (const h of befehl.rest.matchAll(/<<-?\s*["']?(\w+)["']?/g)) {
      const text = [];
      for (i++; i < zeilen.length && zeilen[i].trim() !== h[1]; i++) text.push(zeilen[i]);
      befehl.rest += '\n' + text.join('\n');
    }
    liste.push(befehl);
  }
  return liste;
}

/** Files and folders a RUN line deletes, as far as they are written out in full. */
const geloescht = (rest) => rest.split(/&&|\|\||[;|\n]/).map((b) => b.trim()).filter((b) => /^rm\s/.test(b)).flatMap((b) => b.split(/\s+/).slice(1)).filter((w) => /^\/[\w.@+-]+(\/[\w.@+-]+)+\/?$/.test(w));

/**
 * Images behind a Dockerfile: [{ ref, rolle, pfade?, aktualisiert?, entfernt? }] and `offen` (names that cannot be told).
 * rolle "laeuft": the final image is based on it. "teil": only the named files of it are copied into the final image.
 * "bau": used while building. Stages the final image does not need are left out.
 */
export function dockerfile(inhalt) {
  const vorgaben = new Map(), stufen = [], offen = [];
  for (const { wort, rest } of anweisungen(inhalt)) {
    const s = stufen.at(-1);
    if (wort === 'ARG' && !s) { for (const m of rest.matchAll(/([A-Za-z_]\w*)(?:=("[^"]*"|'[^']*'|\S*))?/g)) vorgaben.set(m[1], einsetzen((m[2] ?? '').replace(/^["']|["']$/g, ''), vorgaben) ?? ''); }
    else if (wort === 'FROM') {
      // resolving stages by name scans all stages, so a file with thousands of them would cost cubic time. A real
      // multi-stage build has a handful; past this the rest is ignored, which can only make the parser report less.
      if (stufen.length >= 400) break;
      const teile = rest.split(/\s+/).filter((t) => !t.startsWith('--'));
      const name = /^as$/i.test(teile[1] ?? '') ? (teile[2] ?? '').toLowerCase() : null;
      stufen.push({ name, roh: teile[0] ?? '', ref: einsetzen(teile[0] ?? '', vorgaben), kopien: [], entfernt: [], aktualisiert: false });
    } else if (s && (wort === 'RUN' || wort === 'COPY' || wort === 'ADD')) {
      const von = /(?:^|\s)--from=(\S+)/.exec(rest)?.[1];
      if (wort === 'RUN') { s.aktualisiert ||= aktualisiert(rest); s.entfernt.push(...geloescht(rest)); }
      if (!von) continue;
      let pfade = rest.split('\n')[0].replace(/(^|\s)--[\w-]+(=\S+)?/g, ' ').trim();
      try { pfade = pfade.startsWith('[') ? JSON.parse(pfade) : pfade.split(/\s+/); } catch { pfade = []; }
      s.kopien.push({ von, pfade: pfade.slice(0, -1).map(String) });
    }
  }
  const finde = (n, vor) => { const k = String(n).toLowerCase(); const i = /^\d+$/.test(k) ? Number(k) : stufen.findLastIndex((s, i) => i < vor && s.name === k); return i >= 0 && i < vor ? i : -1; };
  const images = [], gesehen = new Set();
  const melde = (ref, roh, rolle, mehr = {}) => {
    if (ref === null) { offen.push(roh); return; }
    if (ref !== 'scratch') images.push({ ref, rolle, ...mehr });
  };
  /** Root of a stage: the external image it stands on, and all stages on the way there. */
  const kette = (i) => { const weg = []; for (;;) { weg.push(i); const s = stufen[i], j = s.ref === null ? -1 : finde(s.ref, i); if (j < 0) return { weg, wurzel: s }; i = j; } };
  const besuche = (i, fertig) => {
    const { weg, wurzel } = kette(i);
    if (!gesehen.has(i + ':' + fertig)) {
      gesehen.add(i + ':' + fertig);
      melde(wurzel.ref, wurzel.roh, fertig ? 'laeuft' : 'bau', fertig ? { aktualisiert: weg.some((n) => stufen[n].aktualisiert), entfernt: weg.flatMap((n) => stufen[n].entfernt) } : {});
    } else return;
    for (const n of weg) for (const k of stufen[n].kopien) {
      const j = finde(k.von, n);
      if (j < 0) { melde(einsetzen(k.von, vorgaben), k.von, fertig ? 'teil' : 'bau', fertig ? { pfade: k.pfade } : {}); continue; }
      const q = kette(j);
      // a file taken from a finished image is shipped as it is; one from a build kit was built here
      if (fertig && q.wurzel.ref && !BAUKASTEN.test(image(q.wurzel.ref)?.pfad ?? '')) melde(q.wurzel.ref, q.wurzel.roh, 'teil', { pfade: k.pfade });
      else besuche(j, false);
    }
  };
  if (stufen.length) besuche(stufen.length - 1, true);
  return { images, offen };
}

/** Images of a compose file: [{ ref, eigen }] and `offen`. "eigen": the same service is built here. Reads only the few lines it needs. */
export function compose(inhalt) {
  const dienste = [], offen = [];
  let dienst = null, block = -1;
  for (const roh of inhalt.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const z = roh.replace(/\t/g, '  ');
    if (/^\s*(#|$)/.test(z)) continue;
    const tiefe = z.search(/\S/);
    // text blocks ("command: |") may contain anything, also lines that look like keys
    if (block >= 0) { if (tiefe > block) continue; block = -1; }
    if (/(:|-)\s+[|>][+-]?\d*\s*(#.*)?$/.test(z)) { block = tiefe; }
    const m = /^\s*(image|build):(?:\s+(.*))?$/.exec(z);
    if (!m || tiefe === 0) { if (dienst && tiefe < dienst.tiefe) dienst = null; continue; }
    if (!dienst || dienst.tiefe !== tiefe || dienst[m[1]] !== undefined) { dienst = { tiefe }; dienste.push(dienst); }
    const wert = (m[2] ?? '').trim();
    const q = /^"((?:[^"\\]|\\.)*)"|^'([^']*)'/.exec(wert);
    // strip a trailing " # comment" by a linear search: a greedy /\s+#.../ backtracks quadratically on a long run of spaces
    const h = wert.search(/\s#/);
    dienst[m[1]] = q ? q[1] ?? q[2] : h >= 0 ? wert.slice(0, h).trimEnd() : wert;
  }
  const images = [];
  for (const d of dienste) if (d.image) {
    const ref = einsetzen(d.image, new Map());
    if (ref === null) offen.push(d.image); else images.push({ ref, eigen: d.build !== undefined });
  }
  return { images, offen };
}
