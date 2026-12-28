// The only way out for the checker's own questions: known addresses, few at a time, with a copy on disk.
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as warte } from 'node:timers/promises';
import { liesJson, schreibe } from './ablage.mjs';

const KENNUNG = 'dependency-check/1.0'; // says nothing about who asks
const GLEICHZEITIG = 4, VERSUCHE = 3, FRIST = 30_000, MAX = 20 * 1024 * 1024;

/** The source did not answer, or not in a usable way. */
export class Netzfehler extends Error {
  constructor(text, status = 0) { super(text); this.status = status; }
}

export function netz({ ordner, zeiten, adressen }) {
  const erlaubt = new Set([adressen.osv, adressen.kev, adressen.epss, adressen.ende, adressen.npm, adressen.nuget, adressen.pypi, adressen.go,
    ...Object.values(adressen.registry), ...Object.values(adressen.anmeldung)].map((a) => new URL(a).origin));
  let frei = GLEICHZEITIG;
  const schlange = [];
  const platz = () => (frei > 0 ? (frei--, Promise.resolve()) : new Promise((ok) => schlange.push(ok)));
  const fertig = () => { const n = schlange.shift(); if (n) n(); else frei++; };

  async function einmal(adresse, { methode, kopf, frist }) {
    let ziel = adresse;
    for (let i = 0; i < 4; i++) {
      if (!erlaubt.has(new URL(ziel).origin)) throw new Netzfehler('Adresse nicht erlaubt: ' + new URL(ziel).origin, -1);
      const a = await fetch(ziel, { method: methode, headers: { 'User-Agent': KENNUNG, ...kopf }, redirect: 'manual', signal: AbortSignal.timeout(frist) });
      if (![301, 302, 303, 307, 308].includes(a.status)) return a;
      await a.body?.cancel();
      ziel = new URL(a.headers.get('location') ?? '', ziel).href;
    }
    throw new Netzfehler('zu viele Weiterleitungen');
  }

  /** Calls `nimm(answer)` for a usable answer (2xx, 304, 401, 403, 404); tries again when the source is busy or gone. */
  async function frage(adresse, nimm, { methode = 'GET', kopf = {}, frist = FRIST } = {}) {
    await platz();
    try {
      for (let versuch = 1; ; versuch++) {
        let grund, pause = 500 * 4 ** (versuch - 1);
        try {
          const a = await einmal(adresse, { methode, kopf, frist });
          if (a.ok || [304, 401, 403, 404, 410].includes(a.status)) return await nimm(a);
          await a.body?.cancel();
          grund = new Netzfehler('Status ' + a.status, a.status);
          if (a.status !== 429 && a.status < 500) throw Object.assign(grund, { endgueltig: true });
          const verlangt = Number(a.headers.get('retry-after'));
          if (verlangt > 0) pause = verlangt * 1000;
          if (pause > FRIST) throw Object.assign(grund, { endgueltig: true });
        } catch (fehler) {
          if (fehler.endgueltig || fehler.status === -1) throw fehler;
          grund = fehler instanceof Netzfehler ? fehler : new Netzfehler(fehler.cause?.code ?? fehler.name + ': ' + fehler.message);
        }
        if (versuch >= VERSUCHE) throw grund;
        await warte(pause);
      }
    } finally { fertig(); }
  }

  async function inhalt(a, max = MAX) {
    const teile = [];
    let menge = 0;
    for await (const t of a.body ?? []) { menge += t.length; if (menge > max) throw new Netzfehler('Antwort zu groß', -1); teile.push(t); }
    return Buffer.concat(teile);
  }

  const kopie = (adresse) => join(ordner, 'netz', createHash('sha256').update(adresse).digest('hex') + '.json');

  /**
   * JSON of a public address, or null when the source says there is no such thing (404). Kept on disk: a fresh copy is used
   * without asking, an older one is asked for with its ETag, and it still counts for a while when the source is down.
   * `kuerze` keeps only what is needed of a large answer.
   */
  async function json(adresse, { frisch = zeiten.frischNeueste, kopf = {}, kuerze = (x) => x } = {}) {
    const datei = kopie(adresse), alt = await liesJson(datei), alter = alt ? Date.now() - alt.geholt : Infinity;
    if (alter >= 0 && alter < frisch) return alt.wert;
    try {
      return await frage(adresse, async (a) => {
        let wert;
        if (a.status === 304 && alt) { await a.body?.cancel(); wert = alt.wert; }
        else if (a.status === 404 || a.status === 410) { await a.body?.cancel(); wert = null; }
        else if (!a.ok) { await a.body?.cancel(); throw new Netzfehler('Status ' + a.status, a.status); }
        else try { wert = kuerze(JSON.parse((await inhalt(a)).toString('utf8'))); } catch (fehler) { throw fehler instanceof Netzfehler ? fehler : new Netzfehler('Antwort nicht lesbar'); }
        await schreibe(datei, JSON.stringify({ geholt: Date.now(), etag: a.headers.get('etag') ?? alt?.etag ?? null, wert }));
        return wert;
      }, { kopf: alt?.etag ? { ...kopf, 'If-None-Match': alt.etag } : kopf });
    } catch (fehler) {
      if (alter >= 0 && alter < zeiten.notvorrat) return alt.wert;
      throw fehler;
    }
  }

  /** Downloads a file completely or not at all: { status: 304 } or { status: 200, etag, groesse, md5 }. */
  async function datei(adresse, ziel, { etag, max, frist }) {
    return frage(adresse, async (a) => {
      if (a.status === 304) { await a.body?.cancel(); return { status: 304 }; }
      if (!a.ok) { await a.body?.cancel(); throw new Netzfehler('Status ' + a.status, a.status); }
      const md5 = createHash('md5');
      let groesse = 0;
      await pipeline(Readable.fromWeb(a.body), new Transform({ transform(t, _, weiter) {
        groesse += t.length;
        if (groesse > max) { weiter(new Netzfehler('Datei zu groß', -1)); return; }
        md5.update(t);
        weiter(null, t);
      } }), createWriteStream(ziel, { mode: 0o600 }));
      const soll = a.headers.get('content-length');
      if (soll && !a.headers.get('content-encoding') && Number(soll) !== groesse) throw new Netzfehler('Datei unvollständig');
      const summe = /md5=([A-Za-z0-9+/=]+)/.exec(a.headers.get('x-goog-hash') ?? '')?.[1];
      if (summe && summe !== md5.digest('base64')) throw new Netzfehler('Prüfsumme falsch');
      return { status: 200, etag: a.headers.get('etag'), groesse };
    }, { kopf: etag ? { 'If-None-Match': etag } : {}, frist });
  }

  return { frage, json, datei, inhalt };
}
