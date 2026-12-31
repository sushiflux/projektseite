// Which findings can be closed in the project and which wait for the maker of the program. Decided here alone, so that the
// numbers and the lists agree everywhere, on the PC as in the server image.
const GRUPPEN = ['dringend', 'luecke', 'ende', 'update'];

/**
 * false only for a hole with no way out yet: a package needs a version that repairs something, an image one with fewer
 * holes (the checker names no other). A malicious package can always be removed, an end of support always be acted on.
 */
function machbar(f) {
  if ((f.gruppe !== 'dringend' && f.gruppe !== 'luecke') || f.schad) return true;
  return !!f.ziel && (f.art === 'image' || f.meldungen.some((m) => !!m.behoben));
}

/** Waits for the maker. What is urgent never does: it stays on top even without a repair, there is always switching off. */
const wartet = (f) => f.gruppe === 'luecke' && !machbar(f);

/** Programs per group, each counted once in its highest group; a file with a key in it counts like a program. */
function zaehle(funde, geheim) {
  const hoch = {}, zahlen = { dringend: 0, luecke: 0, update: 0, ende: 0 };
  const merke = (k, g) => { if (hoch[k] === undefined || GRUPPEN.indexOf(g) < GRUPPEN.indexOf(hoch[k])) hoch[k] = g; };
  for (const g of geheim) merke('datei|' + g.datei, g.sicher ? 'dringend' : 'luecke');
  for (const f of funde) merke('programm|' + f.art + '|' + f.programm, f.gruppe);
  for (const k of Object.keys(hoch)) zahlen[hoch[k]]++;
  return zahlen;
}

/**
 * The numbers of the checker without what waits; `hersteller` counts that on its own. A program that is open in one place
 * and waits in another counts on both sides. Corrected instead of counted anew: a very long result names only its first findings.
 */
function zahlen(roh, funde, geheim) {
  const vorher = zaehle(funde, geheim), jetzt = zaehle(funde.filter((f) => !wartet(f)), geheim), aus = {};
  for (const g of GRUPPEN) aus[g] = Math.max(0, roh[g] + jetzt[g] - vorher[g]);
  aus.hersteller = zaehle(funde.filter(wartet), []).luecke;
  return aus;
}

export default { machbar, wartet, zaehle, zahlen };
