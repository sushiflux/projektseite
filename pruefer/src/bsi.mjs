// Advisories of the German BSI ("Warn- und Informationsdienst"), matched by CVE number only. The whole list is loaded, so no
// CVE number of a project is ever asked for. Only what the BSI publishes without restriction (TLP:WHITE) is used.
import { join } from 'node:path';
import { liesJson, schreibe } from './ablage.mjs';

const STUFEN = ['kritisch', 'hoch', 'mittel', 'niedrig'];
const SEITE = 2000, KENNUNG = /^WID-SEC-\d{4}-\d{1,6}$/;

export function bsi({ e, netz, melde }) {
  const datei = join(e.datenbank, 'listen', 'bsi.json');

  async function hole() {
    const frei = new Set((await netz.frage(e.adressen.bsiFrei, async (a) => { if (!a.ok) throw new Error('Status ' + a.status); return (await netz.inhalt(a)).toString('latin1'); }))
      .split('\n').map((z) => /^\d{4}\/(wid-sec-w-\d{4}-\d{1,6})\.json\s*$/i.exec(z)?.[1].toUpperCase().replace('-W-', '-')).filter(Boolean));
    if (frei.size < e.mindestens.bsi) throw new Error('Die Liste der freien Meldungen ist unvollständig');
    const nach = new Map();
    let gelesen = 0, gesamt = Infinity;
    for (let s = 0; s < 100 && s * SEITE < gesamt; s++) {
      const j = await netz.frage(`${e.adressen.bsi}?size=${SEITE}&page=${s}&sort=published%2Cdesc&aboFilter=false`, async (a) => { if (!a.ok) throw new Error('Status ' + a.status); return JSON.parse((await netz.inhalt(a)).toString('utf8')); });
      if (!Array.isArray(j?.content) || !Number.isInteger(j.page?.totalElements)) throw new Error('Antwort nicht lesbar');
      gesamt = j.page.totalElements;
      gelesen += j.content.length;
      for (const m of j.content) {
        if (!frei.has(m?.name) || !KENNUNG.test(m.name) || !STUFEN.includes(m.classification) || typeof m.title !== 'string' || !Array.isArray(m.cves)) continue;
        for (const cve of m.cves) {
          if (typeof cve !== 'string' || !/^CVE-\d{4}-\d{4,}$/.test(cve)) continue;
          // the advisory that is most about this flaw: the one naming the fewest, then the newest (they come newest first)
          const da = nach.get(cve);
          if (!da || m.cves.length < da[3]) nach.set(cve, [m.name, m.title.slice(0, 300), m.classification, m.cves.length]);
        }
      }
      if (!j.content.length) break;
    }
    // one or two may be published while the pages are read
    if (gelesen < gesamt * 0.99 || gelesen < e.mindestens.bsi) throw new Error('Die Liste ist unvollständig');
    return [...nach].map(([cve, [id, titel, stufe]]) => [cve, id, titel, stufe]);
  }

  /** { zu(cve), da }: advisory for a CVE number or null; `da` is false without a whole, recent list. */
  async function laden() {
    let alt = await liesJson(datei);
    if (!Array.isArray(alt?.liste) || !alt.liste.length) alt = null;
    if (!alt || !(Date.now() - alt.geholt < e.zeiten.frisch) || alt.geholt > Date.now()) try {
      const liste = await hole();
      alt = { geholt: Date.now(), liste };
      await schreibe(datei, JSON.stringify(alt));
    } catch (fehler) { melde('BSI-Meldungen nicht geladen: ' + fehler.message); }
    const da = !!alt && Date.now() - alt.geholt < e.zeiten.notvorrat, nach = new Map(da ? alt.liste.map(([cve, id, titel, stufe]) => [cve, { id, titel, stufe }]) : []);
    return { da, zu: (cve) => nach.get(cve) ?? null };
  }
  return { laden };
}
