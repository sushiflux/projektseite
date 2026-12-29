// The Zentrale: sign-in, and the sources of the projects behind it. Listens on the loopback only; nginx is in front of it.
import { createServer } from 'node:http';
import { anmeldung, antworte } from './anmeldung/wege.mjs';
import { einstellungen, Startfehler } from './einstellungen.mjs';
import { pcVerbindung } from './quellen/verbindung.mjs';

const melde = (text) => console.log(new Date().toISOString() + ' ' + text);
const FRIST_ENDE = 5000;

/** Every code that still works, with what it is for, as one entry in the log; null when there is nothing left to do. */
export function hinweis(einrichtung, pc) {
  const teile = [];
  if (einrichtung) teile.push(`  Einrichtungscode: ${einrichtung}\n  Damit legst du im Browser dein Passwort fest: http://ADRESSE:8080/ öffnen und den Code eingeben.`);
  if (pc) teile.push(`  PC-Code: ${pc}\n  Damit verbindest du deinen PC, wenn er seine Projekte hierher senden soll. Dort im Ordner der Projektseite ausführen:\n  .\\projektseite.ps1 verbinden http://ADRESSE:8080 ${pc}`);
  if (!teile.length) return null;
  return ['Codes zum Einrichten. Jeder gilt nur einmal und ist danach wertlos.', ...teile, '  ADRESSE ist die IP-Adresse dieses Servers, 8080 der eingestellte Webport.\n'].join('\n\n');
}

/**
 * Starts everything. `quellen({ e, verbindung, melde })` gives { empfang(req, res), ende() }; what they fetch is their own business, a
 * source that does not answer must not throw here. Tests pass their own.
 */
export async function dienst({ e = einstellungen(), quellen, sag = melde, jetzt } = {}) {
  // what the sources write is read by nginx and the checker through the group; the sign-in sets its own, stricter rights
  process.umask(0o027);
  const an = await anmeldung({ ordner: e.daten, melde: sag, jetzt });
  const verbindung = await pcVerbindung({ ordner: e.daten, melde: sag, jetzt });
  let q2 = null;

  async function beantworte(q, a) {
    const weg = q.url.split('?')[0];
    if (weg === '/_api/lebt') { q.resume(); a.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }); a.end('ok\n'); }
    else if (weg === '/innen/frage') an.frage(q, a);
    else if (weg.startsWith('/_api/konto/')) await an.weg(q, a, weg.slice('/_api/konto/'.length));
    // nginx hands this address on as it was sent, so nothing in it may lead elsewhere
    else if (weg.startsWith('/_api/empfang/') && !/(\/|\\|%2f|%5c)(\.|%2e){1,2}(\/|\\|%2f|%5c|$)/i.test(weg)) {
      if (q2) await q2.empfang(q, a);
      else { q.resume(); antworte(a, 503, { fehler: 'start', text: 'Die Projektseite startet noch.' }); }
    } else { q.resume(); antworte(a, 404, { fehler: 'adresse', text: 'Nicht gefunden.' }); }
  }

  const server = createServer((q, a) => {
    beantworte(q, a).catch((fehler) => {
      // the page gets a sentence, the log the reason; neither gets what was sent
      sag(`Fehler bei ${q.method} ${q.url.split('?')[0]}: ${fehler.stack ?? fehler}`);
      if (a.headersSent) a.destroy();
      else antworte(a, 500, { fehler: 'innen', text: 'Das hat nicht geklappt. Der Grund steht im Log des Containers.' });
    });
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 10 * 60_000; // a large mockup file over a slow line; nginx ends what stands still
  server.keepAliveTimeout = 75_000; // longer than nginx keeps its side, or it would write into a closed connection
  await new Promise((ok, nein) => { server.once('error', nein); server.listen(e.port, '127.0.0.1', ok); });
  const codes = hinweis(an.code(), verbindung.code());
  if (codes) sag(codes);
  sag('Zentrale bereit.');

  const starten = quellen ?? (await import('./quellen/start.mjs')).quellen;
  q2 = await starten({ e, verbindung, melde: sag });

  return {
    port: server.address().port,
    async ende() {
      const zu = new Promise((ok) => server.close(ok));
      server.closeIdleConnections();
      await Promise.race([Promise.all([zu, q2.ende(), an.ende()]), new Promise((ok) => setTimeout(ok, FRIST_ENDE).unref())]);
      server.closeAllConnections();
    },
  };
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('/dienst.mjs')) {
  try {
    const d = await dienst();
    const ende = () => { d.ende().catch((f) => melde('Beim Beenden: ' + (f.stack ?? f))).finally(() => process.exit(0)); };
    process.once('SIGTERM', ende);
    process.once('SIGINT', ende);
  } catch (fehler) {
    console.error('Die Projektseite startet nicht:\n' + (fehler instanceof Startfehler ? fehler.saetze.map((s) => '- ' + s).join('\n') : (fehler.stack ?? fehler)));
    process.exit(1);
  }
}
