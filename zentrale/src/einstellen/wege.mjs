// The addresses of the settings page: /_api/einstellungen and what lies below it. The same code runs on the PC (pc.mjs, no
// sign-in, only for this computer) and in the server image (dienst.mjs, behind the sign-in); `ort` tells them apart.
import { antworte } from '../anmeldung/wege.mjs';
import { herkunft, inhalt } from '../anmeldung/anfrage.mjs';
import { Abgelehnt } from '../anmeldung/konto.mjs';
import { Zugangsfehler } from '../quellen/zugang.mjs';

export const WEG = '/_api/einstellungen';
const EIGEN = 'einstellungen'; // value of the header X-Projektseite; a foreign page cannot send it without being asked first
const NACHSEHEN = 30_000;
const STATUS = { warten: 429, netz: 503 };
const NICHT = 'Das ging nicht';

/**
 * ort: 'pc' | 'unraid'. github: the source (github.mjs). auftraege, unraid: only on the PC (auftraege.mjs). pc: only on the server,
 * gives { stand, code, projekte, kontakt }. angemeldet(headers): only on the server, asked again behind the gate.
 */
export function einstellen({ ort, zugang, github, auftraege = null, unraid = null, pc = null, angemeldet = () => true, jetzt = Date.now }) {
  let nachgesehen = -Infinity;
  zugang.beiVerbindung(() => github.wecken());

  const id = (q) => inhalt(q, { id: 'string' });
  const leer = (q) => inhalt(q, {});
  const wege = {
    async 'github/kennung'(q) { await zugang.kennungSetzen((await inhalt(q, { kennung: 'string' })).kennung.trim()); },
    async 'github/verbinden'(q) { await leer(q); return [200, await zugang.beginnen()]; },
    async 'github/abbrechen'(q) { await leer(q); await zugang.abbrechen(); },
    async 'github/trennen'(q) { await leer(q); await zugang.trennen(); await github.leeren(); },
    async 'github/abrufen'(q) {
      await leer(q);
      if (jetzt() - nachgesehen < NACHSEHEN) throw new Abgelehnt(429, 'warten', 'Es wurde gerade erst nachgesehen. Bitte warte einen Moment.', { kopf: 'Bitte kurz warten' });
      nachgesehen = jetzt();
      github.wecken();
      return [202, {}];
    },
    ...(auftraege ? {
      async 'ordner/waehlen'(q) { await leer(q); return [202, { id: await auftraege.waehlen() }]; },
      async 'ordner/uebernehmen'(q) { return [202, { id: await auftraege.uebernehmen((await id(q)).id) }]; },
      async 'unraid/verbinden'(q) { const { adresse, code } = await inhalt(q, { adresse: 'string', code: 'string?' }); return [202, { id: await auftraege.verbinden(adresse, code) }]; },
      async 'unraid/trennen'(q) { await leer(q); return [202, { id: await auftraege.trennen() }]; },
      async 'auftrag/schliessen'(q) { auftraege.schliessen((await id(q)).id); },
    } : {}),
  };

  async function stand() {
    const g = zugang.stand(), s = auftraege ? await auftraege.stand() : null;
    const github1 = { ...g, ...(g.stand === 'an' || g.stand === 'abgelaufen' ? github.zeige() : { abgerufen: null, meldung: null, auswaehlen: null, repos: [] }) };
    return { ort, helfer: s?.helfer ?? null, ordner: s?.ordner ?? null, auftrag: s?.auftrag ?? null, unraid: unraid ? await unraid() : null, pc: pc ? pc() : null, github: github1 };
  }

  return async function weg(q, a, pfad) {
    try {
      if (!angemeldet(q.headers)) throw new Abgelehnt(401, 'sitzung', 'Bitte melde dich an.');
      if (pfad === WEG) {
        if (q.method !== 'GET' && q.method !== 'HEAD') throw new Abgelehnt(405, 'anfrage', 'Hier wird nur gelesen.', { kopf: NICHT });
        q.resume();
        antworte(a, 200, await stand());
        return;
      }
      const name = pfad.slice(WEG.length + 1);
      if (!pfad.startsWith(WEG + '/') || !Object.hasOwn(wege, name)) throw new Abgelehnt(404, 'adresse_unbekannt', 'Nicht gefunden.', { kopf: NICHT });
      if (q.method !== 'POST') throw new Abgelehnt(405, 'anfrage', 'Diese Adresse nimmt nur POST an.', { kopf: NICHT });
      if (!herkunft(q.headers) || q.headers['x-projektseite'] !== EIGEN) throw new Abgelehnt(403, 'herkunft', 'Diese Anfrage kam nicht von der Einstellungsseite selbst. Es wurde nichts geändert.', { kopf: NICHT });
      const r = await wege[name](q);
      if (r) antworte(a, ...r); else antworte(a, 204);
    } catch (fehler) {
      q.resume();
      if (fehler instanceof Zugangsfehler) antworte(a, STATUS[fehler.art] ?? 400, { fehler: fehler.art, kopf: fehler.kopf, text: fehler.message });
      else if (fehler instanceof Abgelehnt) antworte(a, fehler.status, { kopf: NICHT, ...fehler.inhalt });
      else throw fehler;
    }
  };
}
