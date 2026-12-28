// The addresses of the sign-in: /_api/konto/* for the browser, and the question nginx asks before every other request.
import { bremse, netzVon } from './bremse.mjs';
import { anmeldeseite, ausKeks, GERAET, herkunft, inhalt, ipVon, keks, keksWeg, SITZUNG } from './anfrage.mjs';
import { Abgelehnt, konto as neuesKonto } from './konto.mjs';
import { LAENGE } from './kennwort.mjs';
import { GERAET as GERAET_MS, HOECHSTENS, sitzungen as neueSitzungen } from './sitzungen.mjs';
import * as totp from './totp.mjs';

const BEGONNEN = 10 * 60_000; // how long a new second factor waits for its first code

export function antworte(a, status, inhalt, kopf = {}) {
  a.writeHead(status, { 'Cache-Control': 'no-store', ...(inhalt === undefined ? {} : { 'Content-Type': 'application/json; charset=utf-8' }), ...kopf });
  a.end(inhalt === undefined ? undefined : JSON.stringify(inhalt));
}

export async function anmeldung({ ordner, melde, jetzt = Date.now }) {
  const konto = await neuesKonto({ ordner, melde, jetzt });
  const sitzungen = await neueSitzungen({ ordner, stand: konto.stand, melde, jetzt });
  const br = bremse(jetzt), begonnen = new Map();
  let zuletztGebremst = 0;

  const sitzungVon = (kopf) => ausKeks(kopf, SITZUNG, sitzungen.finde);
  const geraetVon = (kopf) => ausKeks(kopf, GERAET, (wert) => sitzungen.kenntGeraet(wert));

  function nimm(q, ...wer) {
    const n = br.nimm(...wer);
    if (n.ok) return n;
    // one line a minute: a flood of attempts must not fill the log
    if (jetzt() - zuletztGebremst > 60_000) { zuletztGebremst = jetzt(); melde(`Zu viele Versuche, gebremst: ${netzVon(ipVon(q))}`); }
    throw new Abgelehnt(429, 'warten', 'Zu viele Versuche. Bitte warte kurz.', { warten: n.warten });
  }

  /** Runs a password check with the brakes on: `tun(vorCode)` may be tried again at once only when it was right. */
  async function gebremst(q, tun) {
    const geraet = geraetVon(q.headers);
    const versuch = geraet ? nimm(q, ['geraet', geraet]) : nimm(q, ['ip', netzVon(ipVon(q))], ['konto', '-']);
    let codeVersuch = null;
    try {
      const r = await tun(() => { if (!geraet) codeVersuch = nimm(q, ['zweiter', '-']); });
      versuch.zurueck();
      codeVersuch?.zurueck();
      return r;
    } catch (fehler) {
      // no guess at all: password right and code still missing, wrong form, busy, or a fault of ours
      if (!(fehler instanceof Abgelehnt) || fehler.status !== 401) { versuch.zurueck(); codeVersuch?.zurueck(); }
      else if (fehler.inhalt.fehler === 'zweiter' && !fehler.inhalt.falsch) versuch.zurueck();
      else melde(`Anmeldung abgewiesen: ${netzVon(ipVon(q))}`);
      throw fehler;
    }
  }

  /** New session for this browser, and the cookie that keeps it apart from strangers in the throttle. */
  async function anmeldenLassen(q, sicher, stand) {
    const alt = sitzungVon(q.headers), bekannt = geraetVon(q.headers), geraet = bekannt ? null : sitzungen.neuesGeraet();
    const wert = await sitzungen.neu(sicher, stand);
    if (alt) await sitzungen.beende(alt);
    return { 'Set-Cookie': [keks(SITZUNG, wert, sicher, HOECHSTENS), ...(geraet ? [keks(GERAET, geraet, sicher, GERAET_MS)] : [])] };
  }
  /** After a new password or second factor: every session is void, this browser gets a new one. */
  async function neuBeginnen(q, sicher, stand) {
    sitzungen.vergissGeraeteAusser(geraetVon(q.headers));
    begonnen.clear();
    return anmeldenLassen(q, sicher, stand);
  }

  const wege = {
    async einrichten(q, a, sicher) {
      const { code, passwort } = await inhalt(q, { code: 'string', passwort: 'string' });
      const versuch = nimm(q, ['code', netzVon(ipVon(q))]);
      let stand;
      try { stand = await konto.einrichten(code, passwort); } catch (fehler) {
        if (fehler.inhalt?.codeRichtig) { versuch.zurueck(); delete fehler.inhalt.codeRichtig; }
        throw fehler;
      }
      antworte(a, 204, undefined, await neuBeginnen(q, sicher, stand));
    },
    async anmelden(q, a, sicher) {
      const { passwort, zweiter } = await inhalt(q, { passwort: 'string', zweiter: 'string?' });
      const stand = await gebremst(q, (vorCode) => konto.anmelden(passwort, zweiter, vorCode));
      antworte(a, 204, undefined, await anmeldenLassen(q, sicher, stand));
    },
    async abmelden(q, a) {
      const { ueberall } = await inhalt(q, { ueberall: 'boolean?' });
      const id = sitzungVon(q.headers);
      if (id && ueberall) await sitzungen.beendeAlle();
      else if (id) await sitzungen.beende(id);
      begonnen.delete(id);
      antworte(a, 204, undefined, { 'Set-Cookie': keksWeg(SITZUNG) });
    },
    async passwort(q, a, sicher) {
      const { alt, neu, zweiter } = await inhalt(q, { alt: 'string', neu: 'string', zweiter: 'string?' });
      const stand = await gebremst(q, (vorCode) => konto.passwort(alt, neu, zweiter, vorCode));
      antworte(a, 204, undefined, await neuBeginnen(q, sicher, stand));
    },
    async 'zweiter/beginnen'(q, a, sicher, sitzung) {
      const { passwort } = await inhalt(q, { passwort: 'string' });
      const geheimnis = await gebremst(q, () => konto.zweiterBeginnen(passwort));
      for (const [k, b] of begonnen) if (jetzt() - b.seit > BEGONNEN) begonnen.delete(k);
      begonnen.set(sitzung, { geheimnis, seit: jetzt() });
      antworte(a, 200, { geheimnis: totp.base32(geheimnis), adresse: totp.adresse(geheimnis, q.headers.host) });
    },
    async 'zweiter/bestaetigen'(q, a, sicher, sitzung) {
      const { passwort, zweiter } = await inhalt(q, { passwort: 'string', zweiter: 'string' });
      const b = begonnen.get(sitzung);
      if (!b || jetzt() - b.seit > BEGONNEN) throw new Abgelehnt(409, 'abgelaufen', 'Das Einrichten hat zu lange gedauert. Bitte beginne noch einmal.');
      const { codes, stand } = await gebremst(q, () => konto.zweiterBestaetigen(passwort, b.geheimnis, zweiter));
      antworte(a, 200, { ersatz: codes }, await neuBeginnen(q, sicher, stand));
    },
    async 'zweiter/aus'(q, a, sicher) {
      const { passwort, zweiter } = await inhalt(q, { passwort: 'string', zweiter: 'string?' });
      const stand = await gebremst(q, (vorCode) => konto.zweiterAus(passwort, zweiter, vorCode));
      antworte(a, 204, undefined, await neuBeginnen(q, sicher, stand));
    },
  };
  const OFFEN = ['einrichten', 'anmelden', 'abmelden'];

  /** /_api/konto/<weg> */
  async function weg(q, a, name) {
    try {
      if (name === 'stand') {
        if (q.method !== 'GET' && q.method !== 'HEAD') throw new Abgelehnt(405, 'anfrage', 'Hier wird nur gelesen.');
        const angemeldet = !!sitzungVon(q.headers);
        // whether there is a second factor is nobody's business before the sign-in
        antworte(a, 200, { eingerichtet: konto.eingerichtet(), angemeldet, zweiter: angemeldet && konto.zweiter(), regeln: { laenge: LAENGE } });
        return;
      }
      if (!Object.hasOwn(wege, name)) throw new Abgelehnt(404, 'adresse', 'Nicht gefunden.');
      if (q.method !== 'POST') throw new Abgelehnt(405, 'anfrage', 'Diese Adresse nimmt nur POST an.');
      const art = herkunft(q.headers);
      if (!art) throw new Abgelehnt(403, 'herkunft', 'Diese Anfrage kam nicht von der Seite selbst. Hinter einem Reverse Proxy muss er den Kopf „Host“ unverändert weitergeben.');
      const sitzung = sitzungVon(q.headers);
      if (!sitzung && !OFFEN.includes(name)) throw new Abgelehnt(401, 'sitzung', 'Bitte melde dich an.');
      await wege[name](q, a, art === 'https', sitzung);
    } catch (fehler) {
      if (!(fehler instanceof Abgelehnt)) throw fehler;
      q.resume();
      const { falsch, ...aussen } = fehler.inhalt;
      antworte(a, fehler.status, aussen, fehler.inhalt.warten ? { 'Retry-After': String(fehler.inhalt.warten) } : {});
    }
  }

  /** Asked by nginx before every request: 204 lets it pass, 401 without a session, 403 for a change that a foreign page wants. */
  function frage(q, a) {
    q.resume();
    const kopf = q.headers;
    if (!sitzungVon(kopf)) { const ziel = anmeldeseite(kopf); antworte(a, 401, undefined, ziel ? { 'X-Anmelden': ziel } : {}); return; }
    antworte(a, /^(GET|HEAD)$/.test(kopf['x-methode'] ?? '') || herkunft(kopf) ? 204 : 403);
  }

  return { weg, frage, ende: () => sitzungen.fertig() };
}
