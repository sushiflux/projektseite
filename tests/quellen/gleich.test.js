// Roadmap 10.1: the same project through the folder, through GitHub and from the PC gives the same page. Needs Docker: the
// real web server reads what each way has written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { abgleich } from '../../abgleich/src/dienst.mjs';
import { alsRepos, arbeitsordner, bis, COMMIT, danach, falschesGithub, herkunft, KONTO, logzeile, PROBE, schreib, TOKEN, VERBOTEN, zentrale } from './hilfen.js';

const repo = fileURLToPath(new URL('../../', import.meta.url)), lauf = promisify(execFile);
const hole = (port, weg) => new Promise((ok, nein) => http.get({ host: '127.0.0.1', port, path: weg, headers: { Host: 'projekte' }, timeout: 5000 }, (a) => { const l = []; a.on('data', (d) => l.push(d)); a.on('end', () => ok({ status: a.statusCode, text: Buffer.concat(l).toString() })); }).on('error', nein));

/** The web server of the PC over one folder; "server" makes it pass on the origin, as in the image. */
async function webserver(t, o, art, projekte) {
  const name = 'pspt-quel-' + randomBytes(3).toString('hex') + '-' + art, conf = join(o('conf-' + art), 'nginx.conf'), pfad = (p) => p.replace(/\\/g, '/');
  writeFileSync(conf, (art === 'ordner' ? '' : 'env BETRIEB=server;\n') + readFileSync(join(repo, 'server/nginx.conf'), 'utf8'));
  danach(t, () => { try { execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' }); } catch { /* never started */ } });
  await lauf('docker', ['run', '-d', '--name', name, '--label', 'description=Test der Quellen der Projektseite, darf weg.', '-p', '127.0.0.1::80', '--read-only', '--tmpfs', '/tmp:mode=1777', '--user', '101:101', '--cap-drop', 'ALL', '--entrypoint', 'nginx',
    '-v', pfad(projekte) + ':/projekte:ro', '-v', pfad(o('listen')) + ':/listen:ro', '-v', pfad(join(repo, 'web')) + ':/web:ro', '-v', pfad(join(repo, 'server')) + ':/server:ro', '-v', pfad(conf) + ':/quel.conf:ro', 'nginx:alpine', '-c', '/quel.conf', '-g', 'daemon off;']);
  const port = Number((await lauf('docker', ['port', name, '80'])).stdout.trim().split(':').at(-1));
  await bis(async () => (await hole(port, '/_api/status').catch(() => null))?.status === 200, 20_000, 'Webserver ' + art);
  return port;
}

test('10.1: Ordner, GitHub und PC geben dieselbe Antwort, nur die Herkunft ist anders', { timeout: 120_000 }, async (t) => {
  const o = arbeitsordner(t), schluessel = randomBytes(32), ordner = o('ordner');
  schreib(ordner, Object.fromEntries(Object.entries({ ...PROBE, ...VERBOTEN, '.git/logs/HEAD': logzeile(COMMIT) }).map(([p, i]) => ['alpha/' + p, i])));
  const g = await falschesGithub(t, alsRepos({ ...PROBE, ...VERBOTEN }, 'alpha'));
  const zg = await zentrale(t, { projekte: o('github', 'p'), daten: o('github', 'd'), github: { konto: KONTO, privat: 'intern', projekte: [{ repo: 'alpha', ordner: 'alpha' }], adresse: g.adresse, schluessel: TOKEN } });
  const zp = await zentrale(t, { projekte: o('pc', 'p'), daten: o('pc', 'd'), pc: { schluessel } });
  const s = abgleich({ wurzel: ordner, zustand: o('zustand'), adresse: zp.adresse, schluessel, zeiten: { takt: 200, mockups: 400, pakete: 400 }, last: 1 }), fertig = s.laufe();
  danach(t, () => { s.ende(); return fertig; });
  for (const z of [zg, zp]) await bis(() => existsSync(join(z.projekte, 'alpha/intern/mockups/index.html')) && herkunft(z.projekte).alpha?.fehler === null, 15_000, 'übertragen');
  const ports = await Promise.all([['ordner', ordner], ['github', zg.projekte], ['pc', zp.projekte]].map(([art, p]) => webserver(t, o, art, p)));
  const antworten = await Promise.all(ports.map(async (p) => JSON.parse((await hole(p, '/_api/projekte')).text)));
  const quellen = antworten.map((a) => (Array.isArray(a) ? a : a.projekte).map((x) => { const h = x.herkunft; delete x.herkunft; return h?.quelle ?? null; }));
  assert.deepEqual(quellen, [[null], ['github'], ['pc']]);
  const ohneZeit = antworten.map((a) => { const b = structuredClone(a); for (const k of ['zeit', 'jetzt', 'erzeugt']) delete b[k]; return b; });
  assert.deepEqual(ohneZeit[1], ohneZeit[0]);
  assert.deepEqual(ohneZeit[2], ohneZeit[0]);
  const erst = JSON.stringify(ohneZeit[0]);
  for (const x of ['v2026.1.3', '1.2', new Date(COMMIT * 1000).toISOString().slice(0, 16)]) assert.ok(erst.includes(x), x + ' fehlt in ' + erst);
  for (const weg of ['/_api/roadmap/alpha', '/alpha/mockups/', '/alpha/mockups/eins/hell.png', '/alpha/mockups/_zentrale/daten.js', '/alpha/', '/alpha/changelog/']) {
    const [a, b, c] = await Promise.all(ports.map((p) => hole(p, weg)));
    assert.equal(a.status, 200, weg); assert.deepEqual(b, a, weg); assert.deepEqual(c, a, weg);
  }
  for (const p of ports) for (const weg of ['/.herkunft.json', '/_api/../.herkunft.json', '/alpha/mockups/../../.herkunft.json', '/.eingang/', '/alpha/.git/logs/HEAD', '/alpha/nuget.config']) assert.equal((await hole(p, weg)).status, 404, weg);
});
