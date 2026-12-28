// Throwaway containers of the server image: own names (pspt-img-…), own volumes, a network without a way out, so that
// nothing is downloaded during the tests. Requests are made from inside the container, through the gate on port 8080.
import { execFile, execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

export const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const IMAGE = 'pspt-img-test', NETZ = 'pspt-img-netz', HOST = 'projekte.example.org', PASSWORT = 'richtig langes Passwort';
export const RECHTE = ['CHOWN', 'SETUID', 'SETGID', 'KILL'];
const lauf = promisify(execFile);
const ETIKETT = (wozu) => ['--label', 'description=Test des Images der Projektseite (' + wozu + '), darf gelöscht werden.'];

export const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1e8 });
export const dockerAsync = async (...a) => (await lauf('docker', a, { encoding: 'utf8', maxBuffer: 1e8 })).stdout;
const still = (...a) => { try { return docker(...a); } catch { return ''; } };
export const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));

let gebaut = false;
/** The image is built from the working copy; Docker's cache makes this quick the second time. */
export function bauen() {
  if (gebaut) return;
  execFileSync('docker', ['build', '-q', '-t', IMAGE, '--label', 'description=Testimage der Projektseite, darf gelöscht werden.', repo], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 20 * 60_000 });
  if (!still('network', 'inspect', NETZ)) still('network', 'create', '--internal', ...ETIKETT('Netz ohne Internet'), NETZ);
  gebaut = true;
}

const angelegt = { container: new Set(), volumes: new Set() };
export function aufraeumen() {
  for (const c of angelegt.container) still('rm', '-f', c);
  for (const v of angelegt.volumes) still('volume', 'rm', '-f', v);
  still('network', 'rm', NETZ); // stays while another test file uses it
  angelegt.container.clear(); angelegt.volumes.clear();
}

/** A new data folder, owned as Unraid creates it. */
export function datenordner(name, eigner = '99:100') {
  const v = 'pspt-img-' + name;
  still('volume', 'rm', '-f', v);
  docker('volume', 'create', ...ETIKETT('Datenordner'), v);
  angelegt.volumes.add(v);
  if (eigner) docker('run', '--rm', '--name', 'pspt-img-' + name + '-eigner', '--entrypoint', 'sh', '--mount', 'type=volume,source=' + v + ',target=/daten,volume-nocopy', IMAGE, '-c', `chown ${eigner} /daten && chmod 755 /daten`);
  return v;
}

/** Starts a container as the Unraid template does: read-only, all capabilities dropped but four. */
export function starte(name, daten, { env = { ADRESSEN: HOST }, nurLesen = true, netz = NETZ, mehr = [] } = {}) {
  const c = 'pspt-img-' + name;
  still('rm', '-f', c);
  angelegt.container.add(c);
  docker('run', '-d', '--name', c, ...ETIKETT('Container'), '--network', netz, '--cap-drop', 'ALL', ...RECHTE.flatMap((r) => ['--cap-add', r]),
    '--security-opt', 'no-new-privileges:true', ...(nurLesen ? ['--read-only', '--tmpfs', '/tmp:size=64m,mode=1777,noexec,nosuid,nodev'] : []),
    // like the bind mount of Unraid: an empty volume must not take over the owner of the folder in the image
    '--mount', 'type=volume,source=' + daten + ',target=/daten,volume-nocopy', ...Object.entries(env).flatMap(([k, v]) => ['-e', k + '=' + v]), ...mehr, IMAGE);
  return c;
}
/** Both output streams of a container. */
export async function ausgabe(c) { const r = await lauf('docker', ['logs', c], { encoding: 'utf8', maxBuffer: 1e8 }); return r.stdout + r.stderr; }
export const zustand = (c) => JSON.parse(docker('inspect', c, '--format', '{{json .State}}'));
export const exec = (c, befehl, { user } = {}) => docker('exec', ...(user ? ['-u', user] : []), c, 'sh', '-c', befehl);

export async function bis(pruefung, ms = 30_000, was = 'Bedingung') {
  const ende = Date.now() + ms;
  for (;;) {
    try { const w = await pruefung(); if (w) return w; } catch (fehler) { if (Date.now() > ende) throw fehler; }
    if (Date.now() > ende) throw new Error('Zeit abgelaufen: ' + was);
    await warte(300);
  }
}

/** One request through the gate, made inside the container. */
export function frage(c, path, { method = 'GET', headers = {}, body } = {}) {
  const p = JSON.stringify({ path, method, headers: { Host: HOST, ...headers }, body });
  const prog = `const p = JSON.parse(process.argv[1]); const r = require('http').request({ host: '127.0.0.1', port: 8080, path: p.path, method: p.method, headers: p.headers, agent: false }, (a) => { const t = []; a.on('data', (d) => t.push(d)); a.on('end', () => console.log(JSON.stringify({ status: a.statusCode, headers: a.headers, text: Buffer.concat(t).toString() }))); }); r.on('error', (e) => { console.error(e.message); process.exit(1); }); r.end(p.body);`;
  return JSON.parse(docker('exec', c, 'node', '-e', prog, p));
}
export const bereit = (c) => bis(() => frage(c, '/_api/lebt').status === 200, 60_000, 'Seite bereit (' + c + ')');

const poste = (c, name, inhalt, keks) => frage(c, '/_api/konto/' + name, { method: 'POST', body: JSON.stringify(inhalt), headers: { 'Content-Type': 'application/json', Origin: 'http://' + HOST, ...(keks ? { Cookie: keks } : {}) } });
export const kekse = (a) => (a.headers['set-cookie'] ?? []).map((k) => k.split(';')[0]).filter((k) => !k.endsWith('=')).join('; ');
export const code = async (c) => /Einrichtungscode: ([A-Z2-7]{4}(?:-[A-Z2-7]{4}){3})/.exec(await ausgabe(c))?.[1];
export async function einrichten(c) {
  const a = poste(c, 'einrichten', { code: await code(c), passwort: PASSWORT });
  if (a.status !== 204) throw new Error('Einrichten: ' + a.status + ' ' + a.text);
  return kekse(a);
}
export const anmelden = (c, passwort = PASSWORT) => poste(c, 'anmelden', { passwort });

/** Every process: name, user, group, capabilities and no_new_privs. */
export function prozesse(c) {
  const zeilen = exec(c, 'for p in /proc/[0-9]*; do [ -r $p/status ] || continue; echo "PID:${p#/proc/}"; echo "Cmd:$(tr "\\0" " " < $p/cmdline 2>/dev/null)"; grep -E "^(State|Uid|Gid|Groups|CapEff|CapPrm|CapInh|CapAmb|NoNewPrivs|VmRSS):" $p/status; done');
  const alle = [];
  for (const zeile of zeilen.split('\n')) {
    const [k, ...r] = zeile.split(':'), v = r.join(':').trim();
    if (k === 'PID') alle.push({ pid: Number(v) });
    else if (alle.length && v !== undefined) alle.at(-1)[k] = v;
  }
  return alle;
}
export const teil = (alle, was) => alle.filter((p) => ({ zentrale: /zentrale\/src\/dienst/, pruefer: /pruefer\/src\/dienst/, nginx: /nginx: (master|worker)|^nginx / })[was].test(p.Cmd ?? ''));
