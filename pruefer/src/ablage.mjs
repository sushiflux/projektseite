// Files of the checker itself: always written beside and then renamed, so that a crash never leaves half a file.
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';

export async function schreibe(ziel, inhalt, mode = 0o600) {
  await mkdir(dirname(ziel), { recursive: true });
  const neben = ziel + '.neu-' + randomBytes(4).toString('hex');
  try { await writeFile(neben, inhalt, { mode }); await rename(neben, ziel); } catch (fehler) { await rm(neben, { force: true }); throw fehler; }
}
export async function liesJson(pfad) {
  try { return JSON.parse(await readFile(pfad, 'utf8')); } catch { return null; }
}

const LEER = () => ({ version: 1, letzte: null, gelungen: null, naechste: null, fehlversuche: 0, projekte: {} });

/** The result file. The web server reads it through its group and nobody else can. */
export function ergebnisAblage(ordner) {
  const datei = join(ordner, 'ergebnis.json');
  return {
    async lesen() {
      const e = await liesJson(datei);
      return e?.version === 1 && e.projekte && typeof e.projekte === 'object' ? { ...LEER(), ...e } : LEER();
    },
    schreiben: (e) => schreibe(datei, JSON.stringify(e), 0o640),
    schluessel: (wert) => schreibe(join(ordner, 'schluessel'), wert, 0o640),
  };
}
