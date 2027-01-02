import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { GEHEIM, hole, hostFuer, roh, starten } from './umgebung.js';

const PORT = 18481;
let u;
before(async () => { u = await starten('b', PORT); });
after(() => u && u.beenden());

const VERBOTEN = {
  'Konzept in intern': '/alpha/intern/Konzept.md',
  'intern als Ordner': '/alpha/intern/',
  'Mockups über intern': '/alpha/intern/mockups/index.html',
  'Dev-Changelog in intern': '/alpha/intern/CHANGELOG.dev.md',
  '.git': '/alpha/.git/config',
  '.git als Ordner': '/alpha/.git/',
  'Log von Git': '/alpha/.git/logs/HEAD',
  'Log von Git, kodiert': '/alpha/%2egit/logs/HEAD',
  'Log von Git, groß geschrieben': '/alpha/.GIT/logs/HEAD',
  'Log von Git, Windows-Kurzname': '/alpha/GIT~1/logs/HEAD',
  'Log von Git über die Mockups': '/alpha/mockups/../../.git/logs/HEAD',
  'Log von Git über die Mockups, kodiert': '/alpha/mockups/%2e%2e%2f%2e%2e%2f.git%2flogs%2fHEAD',
  'Log von Git über einen Link': '/alpha/mockups/verweis/logs/HEAD',
  'Log von Git über die Marke': '/alpha/_marke/../.git/logs/HEAD',
  'Log von Git, innere Adresse der Dateien': '/_datei/Alpha/.git/logs/HEAD',
  'Log von Git, innere Adresse der Marken': '/_markendatei/Alpha/.git/logs/HEAD',
  'Log von Git über die Roadmap': '/_api/roadmap/alpha%2f.git%2flogs%2fHEAD',
  '.secrets': '/alpha/.secrets/token.txt',
  '.env': '/alpha/.env',
  'README': '/alpha/README.md',
  'Quellcode': '/alpha/src/app.js',
  'Changelog als Datei': '/alpha/CHANGELOG.md',
  'Roadmap': '/alpha/intern/ROADMAP.md',
  'Roadmap unter ihrer Seite': '/alpha/roadmap/ROADMAP.md',
  'Roadmap-Schnittstelle mit Pfad': '/_api/roadmap/alpha%2fintern',
  'Roadmap-Schnittstelle mit Punkt': '/_api/roadmap/.versteckt',
  'Roadmap-Schnittstelle, Link': '/_api/roadmap/beta',
  'Roadmap als Datei': '/alpha/ROADMAP.md',
  'Kurzfassung': '/alpha/intern/CHANGELOG.kurz.md',
  'Kurzfassung neben den Changelogs': '/alpha/CHANGELOG.kurz.md',
  'Kurzfassung über die Changelog-Seite': '/alpha/changelog/CHANGELOG.kurz.md',
  'Kurzfassung über die Mockups': '/alpha/mockups/../CHANGELOG.kurz.md',
  'Kurzfassung über die Mockups, kodiert': '/alpha/mockups/%2e%2e%2fCHANGELOG.kurz.md',
  'Kurzfassung, innere Adresse': '/_datei/Alpha/intern/CHANGELOG.kurz.md',
  'Mockup-Schnittstelle mit Pfad': '/_api/mockups/alpha%2fintern',
  'Mockup-Schnittstelle mit Punkt': '/_api/mockups/.versteckt',
  'Mockup-Schnittstelle ohne Mockups': '/_api/mockups/beta',
  'Mockup-Schnittstelle, Verbindung als Projekt': '/_api/mockups/verbunden',
  'Mockup-Schnittstelle, Mockup-Ordner als Verbindung': '/_api/mockups/umgelenkt',
  'Roadmap über die Mockups': '/alpha/mockups/../ROADMAP.md',
  'Roadmap über die Mockups, Punkte kodiert': '/alpha/mockups/%2e%2e/ROADMAP.md',
  'Roadmap über die Mockups, Schrägstrich kodiert': '/alpha/mockups/..%2fROADMAP.md',
  'Roadmap, alles kodiert': '/alpha/mockups/%2e%2e%2f%52OADMAP.md',
  'Datei neben den Projekten': '/CHANGELOG.md',
  'Projekt mit Punkt am Anfang': '/.versteckt/mockups/',
  'Projekt mit Unterstrich am Anfang': '/_unterstrich/mockups/',
  'Projekt ohne Mockups und Changelog': '/nur-intern/mockups/',
  'Punkt-Datei in Mockups': '/alpha/mockups/.env',
  'Punkt-Ordner in Mockups': '/alpha/mockups/.git/config',
  'Punkt-Ordner tiefer in Mockups': '/alpha/mockups/unter/.versteckt/x.txt',
  'Punkt-Datei kodiert': '/alpha/mockups/%2egit/config',
  'Punkt-Datei groß geschrieben': '/alpha/mockups/.GIT/config',
  'Windows-Kurzname': '/alpha/mockups/GIT~1/config',
  'Windows-Kurzname kodiert': '/alpha/mockups/GIT%7e1/config',
  'Datenstrom': '/alpha/mockups/index.html::$DATA',
  'Punkt am Ende': '/alpha/mockups/index.html.',
  'Leerzeichen am Ende': '/alpha/mockups/index.html%20',
  'Schrägstrich hinter einer Datei': '/alpha/mockups/index.html/',
  'Ordner ohne Startseite': '/alpha/mockups/ohne-index/',
  'zwei Punkte': '/alpha/mockups/../intern/Konzept.md',
  'zwei Punkte bis .git': '/alpha/mockups/../../alpha/.git/config',
  'zwei Punkte, Schrägstrich kodiert': '/alpha/mockups/..%2fKonzept.md',
  'zwei Punkte kodiert': '/alpha/mockups/%2e%2e/Konzept.md',
  'alles kodiert': '/alpha/mockups/%2e%2e%2f%2e%2e%2f.git%2fconfig',
  'doppelt kodiert': '/alpha/mockups/%252e%252e%252fKonzept.md',
  'Backslash': '/alpha/mockups/..\\Konzept.md',
  'Backslash kodiert': '/alpha/mockups/..%5cKonzept.md',
  'Backslash doppelt kodiert': '/alpha/mockups/..%255cKonzept.md',
  'überlange UTF-8-Punkte': '/alpha/mockups/%c0%ae%c0%ae/Konzept.md',
  'breite Punkte': '/alpha/mockups/%ef%bc%8e%ef%bc%8e/Konzept.md',
  'Semikolon-Trick': '/alpha/mockups/..;/Konzept.md',
  'doppelter Schrägstrich': '/alpha//intern//Konzept.md',
  'Laufwerk': '/alpha/mockups/C:/Windows/win.ini',
  'Verbindung aus den Mockups heraus': '/alpha/mockups/verbindung/geheim.txt',
  'Verbindung als Projekt': '/verbunden/mockups/',
  'Mockup-Ordner als Verbindung': '/umgelenkt/mockups/',
  'Link auf .git': '/alpha/mockups/verweis/config',
  'Link auf README': '/alpha/mockups/verweis.html',
  'Link als Bild': '/alpha/mockups/bilder/verweis.png',
  'Link nach oben': '/alpha/mockups/hoch/Konzept.md',
  'Link als Changelog': '/_api/changelog/verlinkt',
  'Link als Projekt': '/zweitname/mockups/',
  'innere Adresse der Dateien': '/_datei/Alpha/README.md',
  'innere Adresse der Dateien, erlaubte Datei': '/_datei/Alpha/intern/mockups/index.html',
  'Punkt-Datei der Seiten': '/_seite/.geheim',
  'Seiten verlassen ohne Schrägstrich': '/_seite../projekte/Alpha/README.md',
  'Ordner der Seiten': '/_seite/',
  'unbekannte Schnittstelle': '/_api/dateien',
  'Changelog-Schnittstelle mit Pfad': '/_api/changelog/alpha%2fbeta',
  'Changelog-Schnittstelle mit Punkt': '/_api/changelog/.versteckt',
  'Konfiguration des Webservers': '/server/nginx.conf',
  'Liste antworten per GET': '/alpha/changelog/done',
  'Ergebnis der Prüfung als Datei': '/ergebnis/ergebnis.json',
  'Ergebnis der Prüfung über die Seiten': '/_seite/../ergebnis/ergebnis.json',
  'Ergebnis der Prüfung über die Dateien': '/_datei/../ergebnis/ergebnis.json',
  'Schlüssel des Prüfers': '/ergebnis/schluessel',
  'Ergebnis eines Projekts als Adresse': '/_api/sicherheit/alpha',
  'Prüfung starten per GET': '/_api/sicherheit/pruefen',
};
for (const [was, pfad] of Object.entries(VERBOTEN)) test('404: ' + was, async () => {
  // on the site as well as on the address of a project; what the site still knows of a mockup is where it is found now
  for (const host of [hostFuer(pfad), 'projekte', 'projekte.localhost', 'alpha.projekte.localhost']) {
    const a = await hole(PORT, pfad, { headers: { Host: host } });
    const weiter = a.status === 302 && !host.startsWith('alpha.') && /^http:\/\/[a-z0-9-]+\.projekte\.localhost\/[^/]+\/mockups\//.test(a.headers.location);
    // an address of a project that is none is a foreign name
    const keins = a.status === 421 && /^(verbunden|zweitname|nur-intern)\./.test(host);
    assert.ok(a.status === 404 || weiter || keins, host + pfad + ' ' + a.status);
    assert.ok(!a.text.includes(GEHEIM));
  }
});

// nginx itself refuses these before any address is looked at
for (const [was, pfad] of Object.entries({
  'über die Wurzel hinaus': '/../../etc/passwd', 'über die Wurzel hinaus, kodiert': '/%2e%2e/%2e%2e/etc/passwd', 'Seiten verlassen': '/_seite/..%2f..%2fprojekte/Alpha/README.md', 'Ergebnis der Prüfung über die Mockups': '/alpha/mockups/..%2f..%2f..%2f..%2fergebnis%2fergebnis.json', 'Nullzeichen': '/alpha/mockups/index.html%00.png', 'kaputte Kodierung': '/alpha/mockups/%zz',
})) test('Abgewiesen: ' + was, async () => {
  const a = await hole(PORT, pfad);
  assert.ok([400, 404].includes(a.status), String(a.status));
  assert.ok(!a.text.includes(GEHEIM) && !a.text.includes('root:'));
});

for (const host of ['boese.example', 'projekte.boese.example', 'boese-projekte', '127.0.0.1', '127.0.0.1:' + PORT, 'localhost', 'x.projekte.localhost', '[::1]', 'projekte.', 'projekte.localhost.', 'projekte.:' + PORT]) {
  test('Fremder Name: ' + host, async () => {
    for (const pfad of ['/', '/_api/projekte', '/alpha/mockups/']) {
      const a = await hole(PORT, pfad, { headers: { Host: host } });
      assert.equal(a.status, 421);
      assert.ok(!a.text.includes('Alpha'));
    }
  });
}
test('Fremder Name: gar keiner', async () => {
  assert.match(await roh(PORT, 'GET / HTTP/1.0\r\n\r\n'), /^HTTP\/1\.1 421 /);
  assert.match(await roh(PORT, 'GET / HTTP/1.1\r\nConnection: close\r\n\r\n'), /^HTTP\/1\.1 400 /);
});
test('Fremder Name: zwei Host-Köpfe', async () => {
  // nginx refuses this as a bad request; the page's own error text then turns the 400 into a 404
  const a = await roh(PORT, 'GET /_api/projekte HTTP/1.1\r\nHost: projekte\r\nHost: boese.example\r\nConnection: close\r\n\r\n');
  assert.match(a, /^HTTP\/1\.1 40[04] /);
  assert.ok(!a.includes('Alpha'));
});
for (const host of ['projekte', 'projekte.localhost', 'projekte:' + PORT, 'PROJEKTE']) test('Eigener Name: ' + host, async () => assert.equal((await hole(PORT, '/_api/status', { headers: { Host: host } })).status, 200));

for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'PROPFIND']) test('Nur lesen: ' + method, async () => {
  for (const pfad of ['/', '/alpha/mockups/index.html', '/_api/projekte', '/_seite/app.js', '/alpha/changelog/']) {
    assert.equal((await hole(PORT, pfad, { method, headers: { 'Content-Length': 0 } })).status, 405, pfad);
  }
});

test('Zu lange Adresse wird abgewiesen', async () => assert.equal((await hole(PORT, '/' + 'a'.repeat(12000))).status, 414));
