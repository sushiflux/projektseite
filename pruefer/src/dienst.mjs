// The service: runs a check every day and on request, and answers the web server. Nothing else listens or talks here.
import { mkdir, rm } from 'node:fs/promises';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { setTimeout as warte } from 'node:timers/promises';
import { ergebnisAblage } from './ablage.mjs';
import { bsi } from './bsi.mjs';
import { cppdaten } from './cppdaten.mjs';
import { dringlichkeit } from './dringlichkeit.mjs';
import { einstellungen } from './einstellungen.mjs';
import { geheimnisse } from './geheimnisse.mjs';
import { lauf } from './lauf.mjs';
import { lizenzen } from './lizenzen.mjs';
import { netz } from './netz.mjs';
import { neueste, unterstuetzung } from './neueste.mjs';
import { osv } from './osv.mjs';
import { alleBeenden } from './prozess.mjs';
import { ordnerQuelle } from './quelle/ordner.mjs';
import { registry } from './registry.mjs';
import { trivy } from './trivy.mjs';

const melde = (text) => console.log(new Date().toISOString() + ' ' + text);

/** Everything a check asks from outside, put together once. */
export function dienste(e, sag = melde) {
  const n = netz({ ordner: e.datenbank, zeiten: e.zeiten, adressen: e.adressen });
  const o = osv({ e, netz: n, melde: sag }), t = trivy({ e, melde: sag }), dr = dringlichkeit({ e, netz: n, melde: sag }), b = bsi({ e, netz: n, melde: sag });
  let geladen = null, amt = null;
  return {
    osv: o, trivy: t, registry: registry({ e, netz: n }), neueste: neueste({ e, netz: n }), unterstuetzung: unterstuetzung({ e, netz: n }),
    cpp: cppdaten({ e, osv: o, melde: sag }), geheimnisse: e.gitleaks ? geheimnisse({ e }) : null, lizenzen: lizenzen({ e, netz: n }), melde: sag,
    dringlichkeit: () => (geladen ??= dr.laden()), bsi: () => (amt ??= b.laden()), neuerLauf() { o.neuerLauf(); t.neuerLauf(); geladen = amt = null; },
  };
}

export async function dienst(e = einstellungen()) {
  process.umask(0o027);
  const ablage = ergebnisAblage(e.ergebnis), quelle = ordnerQuelle(e.projekte, e.weitere), d = dienste(e);
  await rm(join(e.datenbank, 'tmp'), { recursive: true, force: true }); // left behind by a crash
  await mkdir(join(e.datenbank, 'tmp'), { recursive: true });
  // Only who can read the result folder can start a check: a new key for every start
  const schluessel = randomBytes(24).toString('hex');
  await ablage.schluessel(schluessel);
  const stand = await ablage.lesen();
  let laeuft = false;

  async function pruefe(anlass) {
    if (laeuft) return false;
    laeuft = true;
    // whoever asked for the run must be able to see it, also when it fails at once
    const sichtbar = warte(e.zeiten.sichtbar);
    melde('Prüfung beginnt (' + anlass + ').');
    try { await lauf({ e, quelle, dienste: d, stand, speichern: () => ablage.schreiben(stand), melde }); } catch (fehler) {
      melde('Prüfung gescheitert: ' + (fehler.stack ?? fehler));
      for (const p of Object.values(stand.projekte)) { p.stand = 'fehler'; p.fehler = 'Die letzte Prüfung ist gescheitert, der Grund steht in den Meldungen des Prüfers.'; }
      stand.fehlversuche++;
      stand.naechste = new Date(Date.now() + (e.zeiten.fehlversuche[stand.fehlversuche - 1] ?? e.zeiten.takt)).toISOString();
      await ablage.schreiben(stand).catch((f) => melde('Das Ergebnis ließ sich nicht speichern: ' + f.message));
    } finally { await sichtbar; laeuft = false; }
    return true;
  }

  const gleich = (a) => typeof a === 'string' && a.length === schluessel.length && timingSafeEqual(Buffer.from(a), Buffer.from(schluessel));
  const server = createServer((q, a) => {
    const antwort = (status, inhalt) => { a.writeHead(status, { 'Content-Type': 'application/json', Connection: 'close' }); a.end(JSON.stringify(inhalt)); };
    q.resume();
    if (q.method === 'GET' && q.url === '/stand') antwort(200, { ok: true, laeuft });
    else if (q.method === 'POST' && q.url === '/pruefen') {
      if (!gleich(q.headers['x-schluessel'])) antwort(403, {});
      else if (laeuft) antwort(409, {});
      else { void pruefe('auf Wunsch'); antwort(202, {}); }
    } else antwort(404, {});
  });
  server.headersTimeout = server.requestTimeout = 5000;
  server.maxConnections = 20;
  await new Promise((ok) => server.listen(e.port, e.adresse, ok));

  // Looked at every minute instead of one long timer: after standby or a stopped Docker a missed run is caught up at once
  const faellig = () => !stand.naechste || !(Date.parse(stand.naechste) > Date.now()) || Date.parse(stand.naechste) - Date.now() > 2 * e.zeiten.takt;
  const schau = () => { if (!laeuft && faellig()) void pruefe(stand.gelungen ? 'fällig' : 'zum ersten Mal'); };
  const uhr = setInterval(schau, Math.min(60_000, e.zeiten.takt));
  melde('Prüfer bereit. ' + (faellig() ? 'Eine Prüfung ist fällig.' : 'Nächste Prüfung: ' + stand.naechste + '.'));
  schau();

  const ende = () => { clearInterval(uhr); alleBeenden(); process.exit(0); };
  process.on('SIGTERM', ende);
  process.on('SIGINT', ende);
}

if (process.argv[1] && import.meta.url.endsWith('/dienst.mjs') && process.argv[1].replace(/\\/g, '/').endsWith('/dienst.mjs')) await dienst();
