// A full disk on the server. Needs Docker: only a small file system of its own can really run full.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { abgleich } from '../../abgleich/src/dienst.mjs';
import { arbeitsordner, bis, danach, PROBE, schreib, warte } from './hilfen.js';

const repo = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/'), lauf = promisify(execFile);
const EMPFANG = `const { quellen } = await import('/programm/zentrale/src/quellen/start.mjs'); const { createServer } = await import('node:http'); const { mkdirSync, writeFileSync } = await import('node:fs'); const { pcVerbindung } = await import('/programm/zentrale/src/quellen/verbindung.mjs');
mkdirSync('/platte/p', { recursive: true }); mkdirSync('/platte/d', { recursive: true }); writeFileSync('/platte/d/pc-schluessel', process.env.TESTSCHLUESSEL); const q = quellen({ e: { projekte: '/platte/p', daten: '/platte/d' }, zugang: { verbunden: () => false }, verbindung: await pcVerbindung({ ordner: '/platte/d' }), melde: (x) => console.log(x) }); await q.bereit; createServer((a, b) => q.empfang(a, b)).listen(8090);`;

test('Platte voll: klarer Satz, der letzte Stand bleibt, und mit Platz geht es von selbst weiter', { timeout: 120_000 }, async (t) => {
  const o = arbeitsordner(t), pc = o('pc'), schluessel = randomBytes(32), name = 'pspt-quel-' + randomBytes(3).toString('hex') + '-voll', log = [];
  danach(t, () => { try { execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' }); } catch { /* never started */ } });
  await lauf('docker', ['run', '-d', '--name', name, '--label', 'description=Test der Quellen der Projektseite, darf weg.', '-p', '127.0.0.1::8090', '--memory', '700m', '-e', 'TESTSCHLUESSEL=' + schluessel.toString('hex'), '--tmpfs', '/platte:size=1200m,nr_inodes=70,mode=1777',
    ...['zentrale/src', 'pruefer/src', 'server/njs'].flatMap((p) => ['-v', repo + p + ':/programm/' + p + ':ro']), 'node:26-alpine', 'node', '--input-type=module', '-e', EMPFANG]);
  const im = async (befehl) => (await lauf('docker', ['exec', name, 'sh', '-c', befehl])).stdout.trim();
  const port = (await lauf('docker', ['port', name, '8090'])).stdout.trim().split(':').at(-1);
  schreib(pc, Object.fromEntries(Object.entries(PROBE).map(([p, i]) => ['Alpha/' + p, i])));
  await bis(() => fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false), 20_000, 'Empfänger');
  const s = abgleich({ wurzel: pc, zustand: o('zustand'), adresse: 'http://127.0.0.1:' + port, schluessel, melde: (x) => log.push(x), zeiten: { takt: 200, mockups: 300, pakete: 300 }, last: 1 }), fertig = s.laufe();
  danach(t, () => { s.ende(); return fertig; });
  await bis(() => im('cat /platte/p/Alpha/intern/mockups/eins/hell.png').then((x) => x === 'png-hell', () => false), 20_000, 'erster Stand');
  const summen = () => im('cd /platte/p/Alpha/intern/mockups && find . -type f -exec md5sum {} + | sort'), vorher = await summen();
  // no free file entries left: the file system itself refuses
  schreib(pc, Object.fromEntries(Array.from({ length: 80 }, (_, i) => ['Alpha/intern/mockups/viele/' + i + '.png', 'bild ' + i])), 1790000100);
  await bis(() => log.some((x) => /zu wenig Speicher frei/.test(x)), 20_000, 'Meldung');
  await warte(600);
  assert.equal(await summen(), vorher);
  schreib(pc, { 'Alpha/intern/ROADMAP.md': '- [x] 9.9 trotzdem\n' }, 1790000200);
  for (let i = 10; i < 80; i++) rmSync(join(pc, 'Alpha/intern/mockups/viele/' + i + '.png'));
  await bis(() => im('cat /platte/p/Alpha/intern/mockups/viele/3.png; cat /platte/p/Alpha/intern/ROADMAP.md').then((x) => x === 'bild 3- [x] 9.9 trotzdem', () => false), 20_000, 'geht weiter');
});
