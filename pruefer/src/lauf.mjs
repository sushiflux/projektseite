// One run over all projects, one project after the other, each written down at once: a crash loses only the current one.
import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { einsammeln } from './einsammeln.mjs';
import { Klartext } from './einstellungen.mjs';
import { pruefeProjekt } from './projekt.mjs';

const einfach = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Copies nobody asked for in a month: programs that are no longer used. */
async function aufraeumen(datenbank, tage = 30) {
  for (const teil of ['netz', 'images', 'tags', 'geheimnisse']) for (const n of await readdir(join(datenbank, teil)).catch(() => [])) {
    const pfad = join(datenbank, teil, n), info = await stat(pfad).catch(() => null);
    if (info && Date.now() - info.mtimeMs > tage * 24 * 3600_000) await rm(pfad, { force: true });
  }
}

/** Changes `stand` (the content of the result file) and saves it after every project. True when everything went well. */
export async function lauf({ e, quelle, dienste, stand, speichern, melde }) {
  const beginn = Date.now();
  dienste.neuerLauf();
  const namen = await quelle.projekte();
  for (const n of Object.keys(stand.projekte)) if (!namen.includes(n)) delete stand.projekte[n];

  // all of them first: the names of one's own packages must be known before the first question goes out
  const gesammelt = new Map();
  for (const n of namen) try { gesammelt.set(n, await einsammeln(quelle, n)); } catch (fehler) { gesammelt.set(n, fehler); }
  const gute = [...gesammelt.values()].filter((p) => !(p instanceof Error));
  const eigene = { pakete: new Set(gute.flatMap((p) => [...p.eigeneNamen])), konten: new Set(gute.map((p) => p.eigentuemer).filter(Boolean)), namen: new Set(namen.map(einfach).filter((x) => x.length > 2)) };

  let gut = 0;
  for (const n of namen) {
    const start = Date.now();
    try {
      const p = gesammelt.get(n);
      if (p instanceof Error) throw p;
      const r = stand.projekte[n] = await pruefeProjekt(p, dienste, eigene, { quelle, alt: stand.projekte[n] });
      gut++;
      melde(r.stand === 'nichts' ? `${n}: nichts zu prüfen.` : `${n}: ${r.zahlen.dringend} dringend, ${r.zahlen.luecke} Lücken, ${r.zahlen.ende} Support-Ende, ${r.zahlen.update} Updates (${r.umfang.pakete} Pakete, ${r.umfang.images} Images, ${r.geheimnisse ? r.geheimnisse.funde.length + ' mögliche Passwörter' : 'Passwörter nicht gesucht'}, ${r.lizenzen.funde.length} Lizenzen, ${((Date.now() - start) / 1000).toFixed(1)} s).`);
    } catch (fehler) {
      const text = fehler instanceof Klartext ? fehler.message : 'Die Prüfung ist abgebrochen, der Grund steht in den Meldungen des Prüfers.';
      const alt = stand.projekte[n];
      // the findings of the last good check stay; without one there is nothing to show but the failure
      stand.projekte[n] = { stand: 'fehler', geprueft: alt?.geprueft ?? null, fehler: text, luecken_im_blick: alt?.luecken_im_blick ?? [], hinweise: alt?.hinweise ?? [], umfang: alt?.umfang ?? { pakete: 0, images: 0 }, zahlen: alt?.zahlen ?? { dringend: 0, luecke: 0, update: 0, ende: 0 }, funde: alt?.funde ?? [],
        ...(alt?.geheimnisse ? { geheimnisse: alt.geheimnisse } : {}), ...(alt?.lizenzen ? { lizenzen: alt.lizenzen } : {}) };
      melde(`${n}: FEHLER, ${fehler instanceof Klartext ? fehler.message : fehler.stack ?? fehler.message}`);
    }
    await speichern();
  }
  const jetzt = Date.now(), alles = gut === namen.length;
  if (gut || !namen.length) stand.letzte = new Date(jetzt).toISOString();
  stand.fehlversuche = alles ? 0 : stand.fehlversuche + 1;
  if (alles) stand.gelungen = stand.letzte;
  const pause = alles ? e.zeiten.takt : e.zeiten.fehlversuche[stand.fehlversuche - 1] ?? e.zeiten.takt;
  stand.naechste = new Date(jetzt + pause).toISOString();
  await speichern();
  await dienste.lizenzen.merken();
  await aufraeumen(e.datenbank);
  melde(`Prüfung fertig: ${gut} von ${namen.length} Projekten in ${Math.round((jetzt - beginn) / 1000)} s. Nächste: ${stand.naechste}.`);
  return alles;
}
