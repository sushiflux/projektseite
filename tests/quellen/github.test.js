// GitHub as a source, always against the invented one: no real key exists here and none is needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { STILLE } from '../../zentrale/src/quellen/zusammen.mjs';
import auslesen from '../../server/njs/auslesen.js';
import { abgleich } from '../../abgleich/src/dienst.mjs';
import { alles, alsRepos, arbeitsordner, bis, blob, COMMIT, danach, falschesGithub, herkunft, KONTO, PROBE, schreib, sichtbar, TOKEN, VERBOTEN, warte, zeitVon, zentrale } from './hilfen.js';

async function aufbau(t, repos, mehr = {}) {
  const o = arbeitsordner(t), g = await falschesGithub(t, repos), github = g;
  const z = await zentrale(t, { projekte: o('p'), daten: o('d'), github, githubTakt: mehr.takt ?? 200, pc: mehr.pc, jetzt: mehr.jetzt });
  return { o, g, z, ziel: z.projekte };
}
const da = (a, p) => { try { return readFileSync(join(a.ziel, p), 'utf8'); } catch { return null; } };
const fertig = (a, n = 'alpha') => bis(() => herkunft(a.ziel)[n]?.fehler === null && existsSync(join(a.ziel, n)), 15_000, 'von GitHub geladen');
/** What the web server makes of the log in the tree. */
const tage = (a, n = 'alpha') => { const l = auslesen.logArbeit(da(a, n + '/.git/logs/HEAD') ?? '', true); return l.bekannt ? auslesen.arbeitstage(l.tage, Date.now()).map((t) => t[0]) : null; };
/** So many days ago at noon, and the name of that day, both on the calendar of this computer. */
const vorTagen = (vor) => { const d = new Date(); d.setDate(d.getDate() - vor); d.setHours(12, 0, 0, 0); return d; };
const sekunden = (vor) => Math.floor(Math.min(vorTagen(vor).getTime(), Date.now() - 1000) / 1000);
const datum = (vor) => { const d = vorTagen(vor); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, '0')).join('-'); };

test('Tage mit Commits: aus derselben einen Frage wie der neueste, die auch danach nur bedingt ist', async (t) => {
  const repos = alsRepos(PROBE, 'alpha', sekunden(2));
  repos.alpha.frueher = [sekunden(2), sekunden(6), sekunden(13), sekunden(14), sekunden(60)];
  repos.alpha.lang = 70_000; // an answer far larger than what is kept of others
  const a = await aufbau(t, repos);
  await fertig(a);
  assert.deepEqual(tage(a), [datum(2), datum(6), datum(13)]);
  assert.ok(!da(a, 'alpha/.git/logs/HEAD').includes('STRENG-GEHEIM'));
  const fragen = () => a.g.anfragen.filter((x) => x.weg.startsWith(`/repos/${KONTO}/alpha/commits`));
  a.g.anfragen.length = 0;
  await warte(700);
  assert.ok(fragen().length > 1 && fragen().every((x) => x.bedingt && x.weg.includes('per_page=100')), JSON.stringify(fragen().slice(0, 3)));
  // one question for the branch per round, as before
  assert.equal(new Set(fragen().map((x) => x.weg)).size, 1);
  a.g.repos.alpha.zeit = sekunden(0);
  await bis(() => tage(a)?.[0] === datum(0));
});

test('Alles Erlaubte aus beiden Repos, sonst nichts; danach nur bedingte Fragen', async (t) => {
  const a = await aufbau(t, alsRepos({ ...PROBE, ...VERBOTEN }, 'alpha', COMMIT, { 'fremd/ROADMAP.md': 'STRENG-GEHEIM' }));
  await fertig(a);
  const s = sichtbar(join(a.ziel, 'alpha'));
  assert.deepEqual(Object.keys(s).filter((p) => !p.startsWith('.git/')).sort(), Object.keys(PROBE).sort());
  assert.equal(s['intern/mockups/eins/ü b+c.css'], 'a{}');
  assert.equal(zeitVon(a.ziel, 'alpha/intern/ROADMAP.md'), 1790000000, 'das Datum der Roadmap selbst');
  const h = herkunft(a.ziel).alpha;
  assert.deepEqual([h.quelle, h.stand, h.liste], ['github', new Date(COMMIT * 1000).toISOString(), null]);
  // 10.2
  const ueberall = JSON.stringify([alles(a.o('.')), a.z.log]);
  for (const x of [TOKEN, 'STRENG-GEHEIM']) assert.ok(!ueberall.includes(x), x);
  assert.ok(!a.z.log.join().includes('alpha') && !a.z.log.join().includes(KONTO));
  assert.ok(a.g.anfragen.every((x) => x.methode === 'GET' && x.auth === 'Bearer ' + TOKEN && !x.weg.includes(TOKEN)));
  a.g.anfragen.length = 0;
  await warte(700);
  assert.ok(a.g.anfragen.length > 3 && a.g.anfragen.every((x) => x.bedingt && !x.weg.includes('/blobs/')), JSON.stringify(a.g.anfragen.slice(0, 5)));
});

test('Nur Geändertes wird geladen, Gelöschtes verschwindet', async (t) => {
  const a = await aufbau(t, alsRepos(PROBE, 'alpha'));
  await fertig(a);
  a.g.anfragen.length = 0;
  const { 'intern/mockups/eins/hell.png': _, ...rest } = PROBE;
  a.g.repos = alsRepos({ ...rest, 'intern/ROADMAP.md': '- [ ] 2.1 Neu\n', 'intern/mockups/umbenannt.png': 'png-hell' }, 'alpha', COMMIT + 100);
  await bis(() => da(a, 'alpha/intern/ROADMAP.md') === '- [ ] 2.1 Neu\n' && da(a, 'alpha/intern/mockups/umbenannt.png') === 'png-hell');
  assert.ok(!existsSync(join(a.ziel, 'alpha/intern/mockups/eins/hell.png')));
  assert.equal(a.g.anfragen.filter((x) => x.weg.includes('/blobs/')).length, 1, 'das umbenannte Bild ist schon da');
});

test('Ein zu großer Baum wird Zweig für Zweig gelesen, nur wo Erlaubtes liegen kann', async (t) => {
  const viele = Object.fromEntries(Array.from({ length: 60 }, (_, i) => ['node_modules/' + i + '/x.js', String(i)]));
  const repos = alsRepos({ ...PROBE, ...viele }, 'alpha'), o = arbeitsordner(t), g = await falschesGithub(t, repos);
  g.grenzeBaum = 25;
  const z = await zentrale(t, { projekte: o('p'), daten: o('d'), github: g, githubTakt: 200 });
  await fertig({ ziel: z.projekte });
  assert.deepEqual(Object.keys(sichtbar(join(z.projekte, 'alpha'))).filter((p) => !p.startsWith('.git/')).sort(), Object.keys(PROBE).sort());
});

test('Verknüpfungen, Untermodule und böse Pfade im Baum werden nie zu Dateien', async (t) => {
  const repos = alsRepos(PROBE, 'alpha'), sha = blob('png-hell'), x = (path, mode = '100644', type = 'blob', mehr = {}) => ({ path, mode, type, sha, size: 8, ...mehr });
  repos.alpha.mehr = [x('CHANGELOG.beta.md', '120000'), x('modul/package.json', '160000', 'commit'), x('../package.json'), x('a/../../package.json'), x('/package.json'), x('.git/config'), x('.git/hooks/package.json'), x('con/package.json'), x('a\\b\\package.json'), x('intern/ROADMAP.md'), x('intern/CHANGELOG.kurz.md'), x('intern/mockups/fremd.html'), x('changelog.MD'), x('gross/package.json', '100644', 'blob', { size: 1e12 }), x('minus/package.json', '100644', 'blob', { size: -1 }), x('schein/package.json', '100644', 'blob', { sha: '../../../../x' }), x('PACKAGE-LOCK.json'), { path: 5 }, x('ok/package.json')];
  repos.intern.mehr = [{ path: 'alpha', mode: '120000', type: 'blob', sha, size: 3 }];
  const a = await aufbau(t, repos);
  await fertig(a);
  const n = Object.keys(sichtbar(a.ziel)).map((p) => p.replace(/^alpha\//, '')).filter((p) => !p.startsWith('.git/'));
  assert.deepEqual(n.filter((p) => !(p in PROBE)).sort(), ['PACKAGE-LOCK.json', 'ok/package.json'].filter((p) => n.includes(p)).sort());
  assert.ok(n.includes('ok/package.json') && n.filter((p) => p.toLowerCase() === 'package-lock.json').length === 1, 'nur eine von zwei gleichen Schreibweisen');
  for (const p of ['intern/ROADMAP.md', 'intern/CHANGELOG.kurz.md']) assert.equal(da(a, 'alpha/' + p), PROBE[p], 'Privates nur aus dem privaten Repo');
});

test('401, 403, 404, leeres Repo, Ausfall: ein klarer Satz, der letzte Stand bleibt', async (t) => {
  const a = await aufbau(t, alsRepos(PROBE, 'alpha'));
  await fertig(a);
  const stand = sichtbar(a.ziel);
  for (const [antwort, satz] of [[[401], /Zugang zu GitHub ist abgelaufen/], [[403], /Contents: Read-only/], [[404], /nicht ausgewählt/], [[409], /noch leer/], [[500], /Status 500/], [[200, Buffer.from('<html>')], /Unverständliches/], [[200, []], /Unverständliches/]]) {
    a.g.stoerung = () => antwort;
    await bis(() => satz.test(herkunft(a.ziel).alpha.fehler), 5000, String(satz));
    assert.deepEqual(sichtbar(a.ziel), stand);
  }
  a.g.stoerung = null;
  await fertig(a);
  a.g.stoerung = (q) => (q.url.includes('/Beispiel/intern') ? [404] : null);
  await bis(() => /Das Repo „intern“ ist bei GitHub/.test(herkunft(a.ziel).alpha.fehler));
  const text = a.z.log.join() + JSON.stringify(herkunft(a.ziel));
  assert.ok(!text.includes('STRENG-GEHEIM') && !text.includes(TOKEN));
});

test('Grenze erreicht (403 und 429): Pause bis zur genannten Zeit, dann geht es von selbst weiter', async (t) => {
  const viele = Object.fromEntries(Array.from({ length: 40 }, (_, i) => ['intern/mockups/b' + i + '.png', 'bild' + i])), repos = alsRepos({ ...PROBE, ...viele }, 'alpha');
  const o = arbeitsordner(t), g = await falschesGithub(t, repos);
  let blobs = 0, gesperrt = 0;
  g.stoerung = (q) => { if (Date.now() < gesperrt) { g.zuFrueh = true; return [403, {}, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.ceil(gesperrt / 1000)) }]; } if (q.url.includes('/blobs/') && ++blobs === 25) { gesperrt = Date.now() + 1500; return [429, {}, { 'retry-after': '2' }]; } return null; };
  const z = await zentrale(t, { projekte: o('p'), daten: o('d'), github: g, githubTakt: 200 });
  await bis(() => z.log.some((x) => /keine weiteren Abrufe/.test(x)));
  assert.ok(existsSync(join(z.projekte, 'alpha/CHANGELOG.md')) && !existsSync(join(z.projekte, 'alpha/intern/mockups')), 'Kleines zuerst, Mockups erst ganz');
  await fertig({ ziel: z.projekte });
  const gesamt = new Set(Object.values({ ...PROBE, ...viele }).map(blob)).size;
  assert.ok(blobs <= gesamt + 6, 'Geladenes wird nicht noch einmal geladen: ' + blobs + ' von ' + gesamt);
});

test('Umbenanntes Repo: der Schlüssel folgt nur innerhalb von GitHub', async (t) => {
  const a = await aufbau(t, alsRepos(PROBE, 'alpha'));
  await fertig(a);
  let fremd = 0;
  const boese = http.createServer((q, r) => { fremd++; r.end('{}'); });
  await new Promise((ok) => boese.listen(0, '127.0.0.1', ok));
  danach(t, () => { boese.closeAllConnections(); boese.close(); });
  a.g.stoerung = (q) => (q.url === `/repos/${KONTO}/alpha` ? [301, {}, { location: `http://127.0.0.1:${boese.address().port}/x` }] : null);
  await bis(() => /fremde Adresse/.test(herkunft(a.ziel).alpha.fehler));
  assert.equal(fremd, 0);
  a.g.stoerung = (q) => (q.url === `/repos/${KONTO}/alpha` ? [301, {}, { location: `/repos/${KONTO}/intern` }] : null);
  await fertig(a);
});

test('Beschädigter Inhalt wird nie sichtbar', async (t) => {
  const o = arbeitsordner(t), g = await falschesGithub(t, alsRepos(PROBE, 'alpha')), sha = blob(PROBE['CHANGELOG.md']);
  let kaputt = true;
  g.stoerung = (q) => (kaputt && q.url.endsWith(sha) ? [200, Buffer.from('x'.repeat(Buffer.byteLength(PROBE['CHANGELOG.md'])))] : null);
  const z = await zentrale(t, { projekte: o('p'), daten: o('d'), github: g, githubTakt: 200 });
  await bis(() => z.log.some((x) => /beschädigt/.test(x)));
  assert.ok(!existsSync(join(z.projekte, 'alpha')));
  kaputt = false;
  await fertig({ ziel: z.projekte });
});

test('Vorrang: PC vor GitHub, GitHub erst bei neuerem Commit und stillem PC, und zurück', async (t) => {
  let versatz = 0;
  const jetzt = () => Date.now() + versatz, schluessel = randomBytes(32), alt = Math.floor(Date.now() / 1000) - 86400;
  const a = await aufbau(t, alsRepos({ ...PROBE, 'CHANGELOG.md': 'von GitHub' }, 'alpha-repo', alt), { pc: { schluessel }, jetzt });
  await fertig(a, 'alpha-repo');
  const pc = a.o('pc');
  // the PC was worked on three days ago, in its own zone
  const logzeile = `${'0'.repeat(40)} ${'0'.repeat(40)} Name <n@example.org> ${sekunden(3)} +0100\tcommit: x\n`;
  schreib(pc, Object.fromEntries(Object.entries({ ...PROBE, 'CHANGELOG.md': 'vom PC', '.git/logs/HEAD': logzeile, '.git/config': `[remote "origin"]\n\turl = https://github.com/${KONTO}/Alpha-Repo.git\n` }).map(([p, i]) => ['Mein Projekt/' + p, i])));
  const los = () => { const s = abgleich({ wurzel: pc, zustand: a.o('zustand'), adresse: a.z.adresse, schluessel, zeiten: { takt: 150, mockups: 300, pakete: 300 }, last: 1, jetzt }); s.fertig = s.laufe(); danach(t, () => { s.ende(); return s.fertig; }); return s; };
  let s = los();
  await bis(() => da(a, 'Mein Projekt/CHANGELOG.md') === 'vom PC');
  assert.ok(!existsSync(join(a.ziel, 'alpha-repo')), 'dasselbe Projekt, nicht zweimal');
  await bis(() => herkunft(a.ziel)['Mein Projekt']?.quelle === 'pc');
  await warte(500);
  a.g.anfragen.length = 0;
  await warte(500);
  assert.ok(!a.g.anfragen.some((x) => /recursive|blobs/.test(x.weg)), 'solange der PC gilt, wird nichts geladen');
  s.ende(); await s.fertig;
  versatz = STILLE + 60_000;
  await warte(600);
  assert.equal(da(a, 'Mein Projekt/CHANGELOG.md'), 'vom PC', 'PC aus, aber GitHub ist älter');
  a.g.repos = alsRepos({ ...PROBE, 'CHANGELOG.md': 'neuer Commit' }, 'alpha-repo', Math.floor(Date.now() / 1000) + 300);
  versatz = 0;
  await warte(500);
  assert.equal(da(a, 'Mein Projekt/CHANGELOG.md'), 'vom PC', 'neuer, aber der PC war eben noch da');
  versatz = STILLE + 60_000;
  await bis(() => da(a, 'Mein Projekt/CHANGELOG.md') === 'neuer Commit');
  await bis(() => herkunft(a.ziel)['Mein Projekt'].quelle === 'github');
  // the days of both: the commit on GitHub and the work the PC told about
  await bis(() => tage(a, 'Mein Projekt')?.length === 2);
  assert.equal(tage(a, 'Mein Projekt')[1], datum(3));
  s = los();
  await bis(() => da(a, 'Mein Projekt/CHANGELOG.md') === 'vom PC');
  await bis(() => herkunft(a.ziel)['Mein Projekt'].quelle === 'pc');
  s.ende(); await s.fertig;
  // deleted on the PC: the last state stays until GitHub is newer
  rmSync(join(pc, 'Mein Projekt'), { recursive: true }); schreib(pc, { 'Anderes/CHANGELOG.md': 'x' });
  s = los();
  await bis(() => /auf dem PC nicht mehr/.test(herkunft(a.ziel)['Mein Projekt'].fehler));
  assert.equal(da(a, 'Mein Projekt/CHANGELOG.md'), 'vom PC');
});

test('Bei GitHub abgewählt: weg, der Rest bleibt; wieder gewählt: wieder da', async (t) => {
  const repos = { ...alsRepos(PROBE, 'alpha'), beta: { dateien: { 'CHANGELOG.md': 'b' }, zeit: COMMIT } }, a = await aufbau(t, repos);
  await fertig(a); await fertig(a, 'beta');
  a.g.auswahl = ['alpha', 'intern'];
  await bis(() => !existsSync(join(a.ziel, 'beta')) && !herkunft(a.ziel).beta);
  assert.ok(existsSync(join(a.ziel, 'alpha/CHANGELOG.md')));
  assert.deepEqual(a.z.q.github.zeige().repos, [{ repo: 'alpha', projekt: 'alpha', art: 'github' }, { repo: 'intern', projekt: null, art: 'privat' }]);
  a.g.auswahl = null;
  await fertig(a, 'beta');
});

test('Nur eigene Repos, über mehrere Seiten; angehaltene App und fremde Installation zählen nicht', async (t) => {
  const viele = Object.fromEntries(Array.from({ length: 130 }, (_, i) => ['r' + String(i).padStart(3, '0'), { dateien: { 'CHANGELOG.md': String(i) }, zeit: COMMIT }]));
  const a = await aufbau(t, viele, { takt: 60_000 });
  await bis(() => a.z.q.github.zeige().repos.length === 130);
  assert.ok(!a.z.q.github.zeige().repos.some((r) => /fremd/.test(r.repo)));
  assert.equal(a.z.q.github.zeige().auswaehlen, 'https://github.com/settings/installations/1');
  a.g.angehalten = true;
  a.z.q.github.wecken();
  await bis(() => /angehalten/.test(a.z.q.github.zeige().meldung ?? ''));
  assert.equal(a.z.q.github.zeige().repos.length, 130, 'der letzte Stand bleibt');
});

test('Getrennt: alles nur von GitHub verschwindet auch mitten im Abruf, der PC-Stand bleibt', async (t) => {
  const a = await aufbau(t, { ...alsRepos(PROBE, 'alpha'), beta: { dateien: { 'CHANGELOG.md': 'b' }, zeit: COMMIT } }, { takt: 100 });
  await fertig(a);
  a.g.verbunden = false;
  await a.z.q.github.leeren();
  assert.deepEqual([sichtbar(a.ziel), a.z.q.github.zeige().repos, a.z.q.github.zeige().abgerufen], [{}, [], null]);
  a.g.anfragen.length = 0;
  await warte(400);
  assert.equal(a.g.anfragen.length, 0, 'ohne Verbindung keine Frage an GitHub');
});
