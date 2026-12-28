// go.mod and requirements.txt: direct packages.

/** { modul, go, direkt: [{ name, version }], fremd: Set(name) }: "fremd" is replaced by a folder of the project. */
export function goMod(inhalt) {
  let modul = null, go = null, block = '';
  const direkt = [], fremd = new Set();
  for (const roh of inhalt.split(/\r?\n/)) {
    const indirekt = /\/\/\s*indirect/.test(roh);
    let z = roh.replace(/\/\/.*$/, '').trim();
    if (!z) continue;
    if (block && z === ')') { block = ''; continue; }
    let art = block;
    if (!art) {
      const m = /^(module|go|toolchain|require|replace|exclude|retract)\b\s*(.*)$/.exec(z);
      if (!m) continue;
      if (m[2] === '(') { block = m[1]; continue; }
      art = m[1]; z = m[2].trim();
    }
    const teile = z.split(/\s+/);
    if (art === 'module') modul = teile[0];
    else if (art === 'go') go = teile[0];
    else if (art === 'require' && teile[1] && !indirekt) direkt.push({ name: teile[0], version: teile[1], dev: false });
    else if (art === 'replace') { const i = teile.indexOf('=>'); if (i > 0 && /^(\.|\/)/.test(teile[i + 1] ?? '')) fremd.add(teile[0]); }
  }
  return { modul, go, direkt: direkt.filter((d) => !fremd.has(d.name)), fremd };
}

/** Pinned packages; `offen` counts lines without a fixed version, `fremdeQuelle` is true with another package index. */
export function requirements(inhalt) {
  const direkt = [];
  let offen = 0, fremdeQuelle = false;
  for (const roh of inhalt.split(/\r?\n/)) {
    const z = roh.replace(/(^|\s)#.*$/, '').trim();
    if (!z) continue;
    if (/^(-i|--index-url|--extra-index-url|--find-links|-f)\b/.test(z)) { fremdeQuelle = true; continue; }
    if (/^--?/.test(z)) continue;
    const m = /^([A-Za-z0-9][\w.-]{0,100})(?:\[[^\]]{0,200}\])?\s*==\s*([\w.!+-]{1,60})\s*(?:;.*|\\|--hash.*)?$/.exec(z);
    if (m) direkt.push({ name: m[1], version: m[2], dev: false }); else offen++;
  }
  return { direkt, offen, fremdeQuelle };
}
