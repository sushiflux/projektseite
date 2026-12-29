// The server's side of connecting the PC: keeps the one-time PC code and, once a PC has used it, the shared key. Either one
// exists, never both for longer than a crash.
import { timingSafeEqual } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { lies, ordnerAnlegen, reihe, schreibe } from '../anmeldung/ablage.mjs';
import { ipVon } from '../anmeldung/anfrage.mjs';
import { bremse, netzVon } from '../anmeldung/bremse.mjs';
import { glatt, gruppen, istCode, neuerCode } from '../code.mjs';
import { ableiten, ENDE, LAENGE, neuesPaar, START } from './kopplung.mjs';
import { klartext, koerper, schluesselLesen, WEG } from './nachricht.mjs';

const GLEICHZEITIG = 8, FRIST = 5000;

export async function pcVerbindung({ ordner, melde = () => {}, jetzt = Date.now }) {
  const datei = join(ordner, 'pc-schluessel'), codeDatei = join(ordner, 'pc-code');
  const einzeln = reihe(), br = bremse(jetzt);
  let schluessel = null, eigenes = null, code = null, laufend = 0, gewarnt = -Infinity;
  await ordnerAnlegen(ordner);

  const text = await lies(datei);
  if (text !== null) {
    // Not taken for "no PC yet": only the owner decides that another PC may connect. The pages themselves keep running.
    try { schluessel = schluesselLesen(text); } catch { melde(`Die Datei ${datei} ist beschädigt, vom PC wird nichts angenommen. Bitte die Datei löschen und die Seite neu starten, dann steht hier ein neuer PC-Code.`); }
    await rm(codeDatei, { force: true }); // a crash between key and deletion
  } else {
    code = glatt((await lies(codeDatei)) ?? '');
    if (!istCode(code)) { code = glatt(neuerCode()); await schreibe(codeDatei, gruppen(code) + '\n'); }
    // Lives in memory only and until a PC is connected; without it a recorded connection stays closed for good
    eigenes = neuesPaar();
  }

  const nein = (res, status, fehler, mehr = {}) => klartext(res, status, { fehler, ...mehr });
  const abgelehnt = (req) => { if (jetzt() - gewarnt > 60_000) { gewarnt = jetzt(); melde(`Ein PC wollte sich mit einem falschen oder benutzten PC-Code verbinden: ${netzVon(ipVon(req))}`); } };

  /** One after the other, so that exactly one PC gets in. Gives the status of the answer. */
  const abschliessen = (roh) => einzeln(async () => {
    if (!eigenes) return 403;
    const [server, pc, beweis] = [0, 1, 2].map((i) => roh.subarray(i * LAENGE, (i + 1) * LAENGE));
    if (!server.equals(eigenes.oeffentlich)) return 409; // restarted in between: the PC asks for the new public key
    // checked against the file only; what an old log says does not count
    const soll = glatt((await lies(codeDatei)) ?? '');
    if (!istCode(soll)) return 403;
    let k;
    try { k = ableiten({ privat: eigenes.privat, fremd: pc, server, pc, code: soll }); } catch { return 403; }
    if (!timingSafeEqual(k.beweis, beweis)) return 403;
    await schreibe(datei, k.schluessel.toString('hex') + '\n');
    schluessel = k.schluessel; eigenes = null; code = null;
    // the key counts from here on; a file that cannot be deleted is worthless and goes at the next start
    await rm(codeDatei, { force: true }).catch((f) => melde('Die Datei mit dem PC-Code ließ sich nicht löschen: ' + f.code));
    melde('Ein PC hat sich mit dem PC-Code verbunden. Der Code ist jetzt wertlos.');
    return 204;
  });

  /** kopplung/start and kopplung/ende. The refusals do not say what was wrong. */
  async function empfang(req, res) {
    const weg = String(req.url).slice(WEG.length), laenge = Number(req.headers['content-length'] ?? 0);
    if (weg !== START && weg !== ENDE) { req.resume(); nein(res, 404, 'weg'); return; }
    if (req.method !== 'POST') { req.resume(); nein(res, 405, 'methode'); return; }
    if (req.headers['transfer-encoding'] || laenge !== (weg === START ? 0 : 3 * LAENGE)) { req.resume(); nein(res, 413, 'groesse'); return; }
    if (weg === START) {
      req.resume();
      if (!eigenes) { nein(res, 403, 'kopplung'); return; }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': LAENGE, 'Cache-Control': 'no-store' });
      res.end(eigenes.oeffentlich);
      return;
    }
    if (laufend >= GLEICHZEITIG) { req.resume(); nein(res, 503, 'beschaeftigt'); return; }
    laufend++;
    try {
      let roh;
      try { roh = await koerper(req, laenge, FRIST); } catch { if (!res.headersSent && !res.destroyed) nein(res, 400, 'abgebrochen'); return; }
      const status = await abschliessen(roh);
      if (status === 403) {
        abgelehnt(req);
        // Only wrong proofs are slowed down. A right one always gets in, or a stranger behind the same address (reverse proxy)
        // could keep the owner out for good; 80 random bits need no brake.
        const versuch = br.nimm(['pc', netzVon(ipVon(req))]);
        if (!versuch.ok) { nein(res, 429, 'warten', { warten: versuch.warten }); return; }
      }
      if (status === 204) { res.writeHead(204, { 'Cache-Control': 'no-store' }); res.end(); } else nein(res, status, status === 409 ? 'neu' : 'kopplung');
    } finally { laufend--; }
  }

  return {
    /** The shared key, or null as long as no PC is connected. */
    schluessel: () => schluessel,
    /** The code that still works, for the log; null once it is used. */
    code: () => code && gruppen(code),
    empfang,
  };
}
