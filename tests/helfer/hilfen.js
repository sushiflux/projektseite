// For the tests of the helper on Windows: a copy of the program in the temp folder, with its own place for the shortcut, a
// played folder window and other names for everything in Docker. No window opens and nothing of this computer is touched.
import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const NUR_WINDOWS = { skip: process.platform !== 'win32' && 'nur unter Windows' };
export const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
export async function bis(pruef, was, ms = 30_000) { for (const ende = Date.now() + ms; ;) { const r = await pruef(); if (r) return r; if (Date.now() > ende) throw new Error('nicht eingetreten: ' + was); await warte(100); } }

export function arbeitsordner(t) {
  const basis = mkdtempSync(join(tmpdir(), 'pspt-helf-'));
  t.after(() => rmSync(basis, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  return (...n) => { const p = join(basis, ...n); mkdirSync(p, { recursive: true }); return p; };
}
// the temp folder lies inside the folder for local program data, which the rules rightly refuse
export const umgebung = (o, mehr = {}) => ({ ...process.env, LOCALAPPDATA: o('lokal'), ...mehr });
const lauf = (argumente, env, ms = 180_000) => new Promise((ok) => { execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', ...argumente], { env, encoding: 'utf8', timeout: ms, windowsHide: true, maxBuffer: 1 << 26 }, (f, aus, fehler) => ok({ ende: f ? f.code ?? 1 : 0, text: aus + fehler })); });
export const powershell = (befehl, env) => lauf(['-Command', befehl], env);

/** The program beside a folder with projects, as on a real PC. `wie` changes a file while it is copied. */
export function kopie(o, name, wie = {}) {
  const seite = o('pc', 'Seite'), ersetze = (datei, tun) => { const p = join(seite, datei), alt = readFileSync(p, 'utf8'), neu = tun(alt); if (alt === neu) throw new Error('nichts ersetzt in ' + datei); writeFileSync(p, neu); };
  for (const x of ['windows', 'server', 'web', 'zentrale/src', 'abgleich/src', 'pruefer', 'projektseite.ps1', 'docker-compose.yml']) cpSync(join(repo, x), join(seite, x), { recursive: true });
  // the chosen path comes from a file the test writes; without it the window counts as closed
  const wahl = join(o('.'), 'gewaehlt.txt');
  writeFileSync(join(seite, 'windows/ordner-dialog.ps1'), `param([string]$Ziel, [string]$Start)\nStart-Sleep -Milliseconds 700\nif (Test-Path -LiteralPath '${wahl}') { Copy-Item -LiteralPath '${wahl}' -Destination $Ziel }\n`);
  ersetze('projektseite.ps1', (s) => s.replaceAll("'projektseite-", `'${name}-`).replace("[Environment]::GetFolderPath('Startup')", `'${o('autostart')}'`));
  for (const [datei, tun] of Object.entries(wie)) ersetze(datei, tun);
  const env = umgebung(o, { PROJEKTSEITE_NAME: name, COMPOSE_PROJECT_NAME: name }), post = join(seite, '.run', 'post');
  return {
    seite, env, waehle: (pfad) => (pfad === null ? rmSync(wahl, { force: true }) : writeFileSync(wahl, pfad)),
    ps: (...a) => lauf(['-File', join(seite, 'projektseite.ps1'), ...a], env),
    stand: () => { try { return JSON.parse(readFileSync(join(post, 'antwort', 'stand.json'), 'utf8')); } catch { return null; } },
    lege: (inhalt, datei = 'auftrag.json') => { const z = join(post, 'auftrag', datei); mkdirSync(dirname(z), { recursive: true }); writeFileSync(z + '.neu', typeof inhalt === 'string' || Buffer.isBuffer(inhalt) ? inhalt : JSON.stringify(inhalt)); renameSync(z + '.neu', z); },
    briefkasten: join(post, 'auftrag', 'auftrag.json'), da: (...n) => existsSync(join(seite, ...n)), lies: (...n) => readFileSync(join(seite, ...n), 'utf8'),
  };
}
