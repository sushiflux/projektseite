// Throwaway stack for the HTTP tests: invented projects in the temp folder, own container name, own port.
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import schilder from '../../server/njs/schild.js';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const lauf = promisify(execFile);

export const GEHEIM = 'STRENG-GEHEIM';
export const LOG = '# Changelog\n# Deutsch\n## v2026.1.3 (α) · 2026-01-03\n### Neu\n- Zeile <script>alert(1)</script>\n';

/** A line as Git writes it to logs/HEAD; everything but the time is marked as secret. */
export const logzeile = (sekunden, nachricht = GEHEIM, zone = '+0100') => `${'0'.repeat(40)} ${'c0ffee'.repeat(6)}abcd ${GEHEIM} Name <${GEHEIM}@example.org> ${sekunden} ${zone}\t${nachricht}\n`;

function projekte(wurzel, aussen) {
  const schreib = (pfad, inhalt) => { const ziel = join(wurzel, pfad); mkdirSync(dirname(ziel), { recursive: true }); writeFileSync(ziel, inhalt); };
  schreib('Alpha/CHANGELOG.md', '# Changelog\n# Deutsch\n## v2026.1.2\n- Fertig\n');
  schreib('Alpha/CHANGELOG.nightly.md', LOG);
  for (const f of ['README.md', '.env', '.git/config', '.secrets/token.txt', 'src/app.js', 'intern/Konzept.md', 'intern/CHANGELOG.dev.md', 'intern/.versteckt/x.txt',
    'intern/mockups/.env', 'intern/mockups/.git/config', 'intern/mockups/unter/.versteckt/x.txt']) schreib('Alpha/' + f, GEHEIM);
  schreib('Alpha/intern/mockups/index.html', '<!doctype html><title>Zentrale Alpha</title>');
  schreib('Alpha/intern/mockups/unter/index.html', 'Unterseite');
  schreib('Alpha/intern/mockups/ohne-index/bild.png', 'png');
  schreib('Alpha/intern/mockups/zahlen.txt', '0123456789');
  schreib('Alpha/intern/mockups/100% ü+a;b.html', 'Sonderzeichen');
  schreib('Alpha/intern/mockups/modul.mjs', 'export default 1;');
  schreib('Alpha/intern/mockups/bilder/hell.png', 'png');
  schreib('Alpha/intern/mockups/_zentrale/daten.js', '// Generated\nwindow.ZENTRALE_DATA = ' + JSON.stringify({ topics: [
    { n: 1, topic: 'eins', name: 'Eins', date: '2026-01-01', group: 'offen', stand: 'offen', choice: {}, about: 'Um was es geht.', hero: { image: 'bilder/hell.png' } },
    { n: 2, topic: 'zwei', name: 'Zwei', date: '2026-01-02', group: 'entschieden', stand: 'bau', hero: { image: '../Konzept.png' } },
    { n: 3, topic: 'drei', name: 'Drei', date: '2026-01-03', group: 'entschieden', stand: 'fertig', hero: { image: 'https://boese.example/x.png' } }] }) + ';\n');
  // neither the file itself nor what is said about other versions may show up
  schreib('Alpha/intern/CHANGELOG.kurz.md', '<!-- ' + GEHEIM + ' -->\n## v2026.1.3\nDie <b>neueste</b> Fassung.\n\n## v2026.0.9\n' + GEHEIM + '\n');
  schreib('Alpha/.git/logs/HEAD', logzeile(1700000000, 'commit (initial): ' + GEHEIM) + logzeile(1750000000, 'commit: ' + GEHEIM));
  // the titles carry the marker: the overview may name only the one that comes next
  schreib('Alpha/intern/ROADMAP.md', ['# Fahrplan', '## Phase 1: ' + GEHEIM, '- [x] 1.1 ' + GEHEIM, '- [~] 1.2 Naht prüfen. ' + GEHEIM, '- [ ] 1.3 ' + GEHEIM, '- [ ] ' + GEHEIM, ''].join('\r\n'));
  schreib('Übung/intern/ROADMAP.md', '# Fahrplan\n- [ ] ' + GEHEIM + ' ohne Nummer\n');
  schreib('Nur-Intern/intern/ROADMAP.md', '- [ ] 1.1 ' + GEHEIM + '\n');
  schreib('Beta/CHANGELOG.beta.md', '# Deutsch\n## v2026.1.1 (β)\n- Beta-Zeile\n');
  schreib('Mit Leer;100%/intern/mockups/index.html', 'Leerzeichen');
  schreib('Mit Leer;100%/CHANGELOG.md', '# Deutsch\n## v1.0\n- Eins\n');
  schreib('Übung/intern/mockups/index.html', 'Umlaut');
  schreib('Defekt/intern/mockups/index.html', 'Defekt');
  schreib('Defekt/intern/mockups/_zentrale/daten.js', 'window.ZENTRALE_DATA = {"topics":[]}; while (true) {}');
  schreib('Leer/notiz.txt', GEHEIM);
  schreib('Nur-Intern/intern/Konzept.md', GEHEIM);
  schreib('.versteckt/intern/mockups/index.html', GEHEIM);
  schreib('_unterstrich/intern/mockups/index.html', GEHEIM);
  writeFileSync(join(wurzel, 'CHANGELOG.md'), GEHEIM);
  writeFileSync(join(aussen, 'geheim.txt'), GEHEIM);
  writeFileSync(join(aussen, 'index.html'), GEHEIM);
  mkdirSync(join(aussen, 'intern/mockups'), { recursive: true });
  writeFileSync(join(aussen, 'intern/mockups/index.html'), GEHEIM);
  symlinkSync(aussen, join(wurzel, 'Alpha/intern/mockups/verbindung'), 'junction');
  symlinkSync(aussen, join(wurzel, 'Verbunden'), 'junction');
  mkdirSync(join(wurzel, 'Umgelenkt/intern'), { recursive: true });
  symlinkSync(join(aussen, 'intern/mockups'), join(wurzel, 'Umgelenkt/intern/mockups'), 'junction');
}

// links the container can really follow; Windows itself only makes them with special rights
const LINKS = 'cd /f/Alpha && ln -s ../../../.git intern/mockups/verweis && ln -s ../../README.md intern/mockups/verweis.html && ln -s ../README.md intern/mockups/bilder/verweis.png'
  + ' && ln -s .. intern/mockups/hoch && mkdir /f/Verlinkt && ln -s ../Alpha/README.md /f/Verlinkt/CHANGELOG.md && ln -s Alpha /f/Zweitname'
  + ' && mkdir -p /f/Beta/intern && ln -s ../../Alpha/intern/ROADMAP.md /f/Beta/intern/ROADMAP.md && ln -s ../../Alpha/intern/CHANGELOG.kurz.md /f/Beta/intern/CHANGELOG.kurz.md';

// Windows cannot delete such links itself
const LINKS_WEG = 'cd /f && rm -f Alpha/intern/mockups/verweis Alpha/intern/mockups/verweis.html Alpha/intern/mockups/bilder/verweis.png Alpha/intern/mockups/hoch Verlinkt/CHANGELOG.md Zweitname Beta/intern/ROADMAP.md Beta/intern/CHANGELOG.kurz.md';

/** web: a folder with the pages instead of the invented one, for tests of the pages themselves. */
export async function starten(teil, port, { web } = {}) {
  const basis = mkdtempSync(join(tmpdir(), 'projektseite-test-'));
  const ordner = { projekte: join(basis, 'projekte'), listen: join(basis, 'listen'), web: join(basis, 'web'), aussen: join(basis, 'aussen') };
  Object.values(ordner).forEach((o) => mkdirSync(o));
  projekte(ordner.projekte, ordner.aussen);
  writeFileSync(join(ordner.web, 'index.html'), '<!doctype html><title>Testseite</title>');
  writeFileSync(join(ordner.web, 'ueber.html'), '<!doctype html><title>Info</title>');
  writeFileSync(join(ordner.web, 'app.js'), '1;');
  writeFileSync(join(ordner.web, '.geheim'), GEHEIM);
  const name = 'projektseite-test-' + teil, slash = (p) => p.replace(/\\/g, '/');
  const env = { ...process.env, PROJEKTE_ORDNER: slash(ordner.projekte), LISTEN_ORDNER: slash(ordner.listen), WEB_ORDNER: slash(web || ordner.web), PROJEKTSEITE_NAME: name, PROJEKTSEITE_PORT: String(port) };
  const leer = join(basis, 'leer.env');
  writeFileSync(leer, '');
  const compose = (...args) => ['compose', '-p', name, '--project-directory', repo, '-f', join(repo, 'docker-compose.yml'), '--env-file', leer, ...args];
  const links = (befehl) => ['run', '--rm', '--name', name + '-links', '--label', 'description=Verweise im Testordner von Projuvo.', '-v', slash(ordner.projekte) + ':/f', '--entrypoint', 'sh', 'nginx:alpine', '-c', befehl];
  let beendet = false;
  const beenden = () => {
    if (beendet) return;
    beendet = true;
    try {
      execFileSync('docker', compose('down', '--timeout', '1'), { env, stdio: 'ignore' });
      execFileSync('docker', ['volume', 'rm', '-f', name + '-ergebnis', name + '-github'], { stdio: 'ignore' }); // by its own name, never "down -v"
    } finally {
      execFileSync('docker', links(LINKS_WEG), { stdio: 'ignore' });
      rmSync(basis, { recursive: true, force: true, maxRetries: 5 });
    }
  };
  process.on('exit', beenden); // also when a slow start ran into the time limit and no test ever got the stack
  try {
    await lauf('docker', links(LINKS));
    await lauf('docker', compose('down', '--timeout', '1'), { env }); // leftovers of a run that was cut off
    await lauf('docker', compose('up', '-d', '--wait', '--wait-timeout', '30', 'projektseite'), { env }); // the page alone, without the checker
  } catch (fehler) { beenden(); throw fehler; }
  /** Puts files into the volume the checker would write: { name: text }, null deletes. */
  const ergebnis = async (dateien) => {
    const befehle = Object.entries(dateien).map(([n, t]) => (t === null ? `rm -f /e/${n}` : `echo ${Buffer.from(t).toString('base64')} | base64 -d > /e/${n}`)).join(' && ');
    await new Promise((ok, nein) => {
      const p = execFile('docker', ['run', '--rm', '-i', '--name', name + '-schreiber', '--label', 'description=Schreibt ein Testergebnis für Projuvo.', '-v', name + '-ergebnis:/e', '--entrypoint', 'sh', 'nginx:alpine'], (f) => (f ? nein(f) : ok()));
      p.stdin.end(befehle + '\n');
    });
  };
  /** Puts projects where the settings service would: { path below "projekte": text }. */
  const github = (dateien) => new Promise((ok, nein) => {
    const befehle = Object.entries(dateien).map(([n, t]) => `mkdir -p "/g/projekte/$(dirname "${n}")" && echo ${Buffer.from(t).toString('base64')} | base64 -d > "/g/projekte/${n}"`).join(' && ');
    const p = execFile('docker', ['run', '--rm', '-i', '--name', name + '-schreiber', '--label', 'description=Schreibt Testprojekte für Projuvo.', '-v', name + '-github:/g', '--entrypoint', 'sh', 'nginx:alpine'], (f) => (f ? nein(f) : ok()));
    p.stdin.end(befehle + '\n');
  });
  return { port, name, ordner, beenden, ergebnis, github };
}

/** The address of a project, where its mockups are. */
export const projektHost = (slug) => schilder.schild(slug) + '.projekte.localhost';
/** The host a path belongs to: that of the project for its mockups, otherwise the site. */
export function hostFuer(pfad) {
  const m = /^\/([^/_.][^/]*)\/mockups\//.exec(pfad);
  try { return m ? projektHost(decodeURIComponent(m[1]).toLowerCase()) : 'projekte'; } catch { return 'projekte'; }
}

/** Request that sends the path exactly as given, unlike fetch. Without a host it goes to the one the path belongs to. */
export function hole(port, path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((ok, nein) => {
    const r = http.request({ host: '127.0.0.1', port, path, method, agent: false, headers: { Host: hostFuer(path), ...headers } }, (a) => {
      const teile = [];
      a.on('data', (d) => teile.push(d));
      a.on('end', () => ok({ status: a.statusCode, headers: a.headers, text: Buffer.concat(teile).toString('utf8') }));
      a.on('error', nein);
    });
    r.on('error', nein);
    r.end(body);
  });
}

/** Sends bytes as they are and returns everything that comes back. */
export function roh(port, text) {
  return new Promise((ok, nein) => {
    const s = net.connect(port, '127.0.0.1', () => s.write(text, 'latin1'));
    let antwort = '';
    s.setTimeout(5000, () => s.destroy());
    s.on('data', (d) => { antwort += d.toString('utf8'); });
    s.on('close', () => ok(antwort));
    s.on('error', nein);
  });
}
