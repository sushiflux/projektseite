// The settings service on the PC: GitHub, the connection to Unraid and the mailbox to the helper on Windows. It sees neither the
// projects nor Docker and has no port on the computer; only the web server shares a network with it, and that is where every
// request comes from. Its own checks still count: origin, own header, agreed content.
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { ordnerAnlegen } from './anmeldung/ablage.mjs';
import { antworte } from './anmeldung/wege.mjs';
import { auftraege } from './einstellen/auftraege.mjs';
import { briefkasten } from './einstellen/briefkasten.mjs';
import { einstellen, WEG } from './einstellen/wege.mjs';
import { github as githubQuelle } from './quellen/github.mjs';
import { zugang as githubZugang } from './quellen/zugang.mjs';
import { zusammen } from './quellen/zusammen.mjs';

const AUFRAEUMEN = 6 * 3600_000;

/** `github` ({ adressen, takt, pause }), `verbinde` and `annahme` are for the tests. */
export async function pcDienst({ ablage, post: postOrdner, schluessel, abgleich, port = 8092, adresse, melde = () => {}, jetzt = Date.now, github = {}, verbinde, annahme }) {
  const daten = join(ablage, 'daten'), projekte = join(ablage, 'projekte');
  await ordnerAnlegen(daten);
  await mkdir(projekte, { recursive: true, mode: 0o755 });
  const post = briefkasten({ ordner: postOrdner, jetzt }), auf = auftraege({ post, schluessel, abgleich, melde, jetzt, ...(verbinde ? { verbinde } : {}), ...(annahme ? { annahme } : {}) });
  await post.lesen();
  const zugang = await githubZugang({ ordner: daten, schluesselDatei: join(schluessel, 'github-schluessel'), melde, jetzt, ...(github.adressen ? { adressen: github.adressen } : {}), ...(github.pause ? { pause: github.pause } : {}) });
  const z = zusammen({ projekte, daten, melde, jetzt }), bereit = z.start();
  bereit.catch((f) => melde('Der Ordner für die Projekte von GitHub ist nicht benutzbar (' + (f.code ?? f.name) + ').'));
  const gh = githubQuelle({ z, zugang, ordner: daten, amPc: auf.projekte, melde, jetzt, ...(github.takt ? { takt: github.takt } : {}), ...(github.adressen ? { adresse: github.adressen.api } : {}) });
  gh.start(bereit);
  const weg = einstellen({ ort: 'pc', zugang, github: gh, auftraege: auf, unraid: auf.unraid, jetzt });
  const uhr = setInterval(() => { z.aufraeumen().catch(() => {}); }, AUFRAEUMEN);

  const server = createServer((q, a) => {
    const pfad = q.url.split('?')[0];
    if (pfad === '/lebt') { q.resume(); a.writeHead(200, { 'Content-Type': 'text/plain' }); a.end('ok\n'); return; }
    if (pfad !== WEG && !pfad.startsWith(WEG + '/')) { q.resume(); antworte(a, 404, { fehler: 'adresse_unbekannt', kopf: 'Das ging nicht', text: 'Nicht gefunden.' }); return; }
    weg(q, a, pfad).catch((f) => {
      melde(`Fehler bei ${q.method} ${pfad.slice(0, 100)}: ${f.stack ?? f}`);
      if (a.headersSent) a.destroy(); else antworte(a, 500, { fehler: 'innen', kopf: 'Das hat nicht geklappt', text: 'Der Grund steht in den Meldungen: .\\projektseite.ps1 logs' });
    });
  });
  server.headersTimeout = server.requestTimeout = 10_000;
  server.maxConnections = 50;
  await new Promise((ok, nein) => { server.once('error', nein); server.listen(port, adresse, ok); });
  return {
    port: server.address().port,
    async ende() {
      clearInterval(uhr); auf.ende();
      server.close(); server.closeAllConnections();
      await Promise.all([gh.ende(), zugang.ende()]);
      await z.ende().catch(() => {});
    },
  };
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('/pc.mjs')) {
  const melde = (text) => console.log(new Date().toISOString() + ' ' + text);
  try {
    const d = await pcDienst({ ablage: '/home/node', post: '/post', schluessel: '/schluessel', abgleich: '/abgleich/seite', melde });
    const ende = () => { setTimeout(() => process.exit(0), 4500).unref(); d.ende().catch(() => {}).finally(() => process.exit(0)); };
    process.once('SIGTERM', ende);
    process.once('SIGINT', ende);
    melde('Einstellungen bereit.');
  } catch (f) { melde('Die Einstellungen starten nicht: ' + (f.stack ?? f)); process.exit(1); }
}
