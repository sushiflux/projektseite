// "zuletzt", "arbeitstage" and "naechstes" of the overview, and that nothing kept in memory ever hides a change.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { GEHEIM, hole, logzeile, starten } from './umgebung.js';

const PORT = 18487, LOGDATEI = '.git/logs/HEAD', ROADMAP = 'intern/ROADMAP.md';
const iso = (sekunden) => new Date(sekunden * 1000).toISOString();
let u;
const ziel = (projekt, datei) => join(u.ordner.projekte, projekt, datei);
/** Writes a file with an old date, so that it counts as finished and its result is kept. */
const schreib = (projekt, datei, inhalt, sekunden = 1600000000) => { const z = ziel(projekt, datei); mkdirSync(dirname(z), { recursive: true }); writeFileSync(z, inhalt); utimesSync(z, sekunden, sekunden); };
const neu = (projekt, dateien) => { schreib(projekt, 'CHANGELOG.md', '# Deutsch\n## v1.0\n- x\n'); for (const [d, i] of Object.entries(dateien)) schreib(projekt, d, i); };
const docker = (befehl) => execFileSync('docker', ['run', '--rm', '--name', 'projektseite-test-h-git', '--label', 'description=Verweise im Testordner von Projuvo.', '-v', u.ordner.projekte.replace(/\\/g, '/') + ':/f', '--entrypoint', 'sh', 'nginx:alpine', '-c', befehl]);
async function lies() {
  const a = await hole(PORT, '/_api/projekte');
  assert.equal(a.status, 200);
  assert.ok(!a.text.includes(GEHEIM) && !a.text.includes('c0ffee') && !a.text.includes('example.org'), 'nur der Zeitpunkt');
  return Object.fromEntries(JSON.parse(a.text).projekte.map((p) => [p.ordner, p]));
}

before(async () => { u = await starten('h', PORT); });
after(() => { if (!u) return; try { docker('rm -rf /f/GitLink/.git /f/LogLink/.git/logs/HEAD'); } finally { u.beenden(); } });

test('zuletzt: nur der letzte Eintrag in Gits Log, und nie ein Grund für einen Ausfall', async () => {
  const lang = logzeile(1700000000).repeat(30000);
  neu('Einfach', { [LOGDATEI]: logzeile(1790000000) + logzeile(1710000000) });
  neu('Ohne Ende', { [LOGDATEI]: logzeile(1700000000) + logzeile(1710000001).trimEnd() });
  neu('Gross', { [LOGDATEI]: lang + logzeile(1710000002) });
  neu('Lange Nachricht', { [LOGDATEI]: logzeile(1700000000) + logzeile(1710000003, 'x'.repeat(20000)) });
  neu('Zeit im Text', { [LOGDATEI]: logzeile(1710000004, 'a <b@c> 1720000000 +0100') });
  neu('Kaputt', { [LOGDATEI]: logzeile(1700000000) + GEHEIM + ' kein Eintrag 1720000000\n' });
  neu('Leeres Log', { [LOGDATEI]: '' });
  neu('Binaer', { [LOGDATEI]: Buffer.alloc(50000, 0xff) });
  neu('Zukunft', { [LOGDATEI]: logzeile(9999999999) });
  neu('Uhr vor', { [LOGDATEI]: logzeile(Math.floor(Date.now() / 1000) + 3600) });
  neu('Git ist Datei', { '.git': 'gitdir: ../Einfach/.git\n' });
  neu('Log ist Ordner', { [LOGDATEI + '/x']: 'x' });
  neu('Kein Git', {});
  neu('GitLink', {});
  neu('LogLink', { '.git/logs/x': 'x' });
  docker('ln -s ../Einfach/.git /f/GitLink/.git && ln -s ../../../Einfach/.git/logs/HEAD /f/LogLink/.git/logs/HEAD');
  for (const lauf of ['frisch gelesen', 'gemerkt']) {
    const p = await lies();
    const erwartet = { Alpha: null, Einfach: iso(1710000000), 'Ohne Ende': iso(1710000001), Gross: iso(1710000002), 'Lange Nachricht': null, 'Zeit im Text': iso(1710000004), Kaputt: null, 'Leeres Log': null, Binaer: null, Zukunft: null, 'Git ist Datei': null, 'Log ist Ordner': null, 'Kein Git': null, GitLink: null, LogLink: null };
    delete erwartet.Alpha; // its roadmap was written just now, see the next test
    for (const [name, zeit] of Object.entries(erwartet)) assert.equal(p[name].zuletzt, zeit, name + ', ' + lauf);
    const vor = Date.parse(p['Uhr vor'].zuletzt);
    assert.ok(vor <= Date.now() + 5000 && vor > Date.now() - 60000, 'nie in der Zukunft');
  }
  const log = execFileSync('docker', ['logs', u.name + '-web'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.ok(!log.includes(GEHEIM) && !log.includes('c0ffee'), 'nichts davon im Log des Webservers');
});

test('zuletzt: das Spätere aus Log und Roadmap', async () => {
  neu('Spaeter', { [LOGDATEI]: logzeile(1710000000) });
  schreib('Spaeter', ROADMAP, '- [ ] 1.1 Eins\n', 1720000000);
  assert.equal((await lies()).Spaeter.zuletzt, iso(1720000000));
  appendFileSync(ziel('Spaeter', LOGDATEI), logzeile(1730000000));
  assert.equal((await lies()).Spaeter.zuletzt, iso(1730000000));
  schreib('Spaeter', ROADMAP, '- [ ] 1.1 Eins\n', Math.floor(Date.now() / 1000) + 10 * 86400);
  assert.equal((await lies()).Spaeter.zuletzt, iso(1730000000), 'ein Datum weit in der Zukunft zählt nicht');
});

// days relative to today, in the zone the invented log lines carry; noon, so that no test hangs on midnight
const HEUTE = Math.floor((Date.now() / 1000 + 3600) / 86400);
const mittag = (vor) => (HEUTE - vor) * 86400 + 12 * 3600 - 3600;
const tag = (vor) => new Date((HEUTE - vor) * 86400000).toISOString().slice(0, 10);
const commit = (vor, art = '') => logzeile(mittag(vor), 'commit' + art + ': ' + GEHEIM);

test('arbeitstage: die Tage mit Commits der letzten 14, neueste zuerst; holen und wechseln ist keine Arbeit', async () => {
  neu('Tage', { [LOGDATEI]: commit(20) + commit(14) + commit(13) + commit(9, ' (initial)') + commit(7, ' (amend)') + commit(5, ' (merge)') + commit(3, ' (cherry-pick)') + commit(2) + commit(2) + commit(2) });
  const nurHolen = ['clone: from https://example.invalid/' + GEHEIM, 'checkout: moving from main to ' + GEHEIM, 'pull: Fast-forward', 'pull --rebase (pick): ' + GEHEIM, 'fetch origin: fast-forward', 'reset: moving to HEAD~1',
    'rebase (start): checkout main', 'rebase (pick): commit: ' + GEHEIM, 'rebase (finish): returning to refs/heads/main', 'merge main: Fast-forward', 'commitment: ' + GEHEIM];
  neu('Nur geholt', { [LOGDATEI]: nurHolen.map((n) => logzeile(mittag(1), n)).join('') });
  // 23:30 UTC is already the next day where the clock is one hour ahead
  const spaet = (HEUTE - 4) * 86400 - 1800;
  neu('Zonen', { [LOGDATEI]: logzeile(spaet, 'commit: a', '+0100') + logzeile(spaet - 3 * 86400, 'commit: b', '+0000') + logzeile(mittag(1), 'commit: c', '+9999') });
  neu('Kommende', { [LOGDATEI]: commit(6) + logzeile(mittag(-10), 'commit: ' + GEHEIM) });
  // as the server writes it for a source that does not tell the days: no message at all
  neu('Unbekannt', { [LOGDATEI]: logzeile(mittag(1), '') });
  neu('Ohne Log', {});
  const roadmapZeit = mittag(11);
  neu('Plan', { [LOGDATEI]: commit(8) });
  schreib('Plan', ROADMAP, '- [ ] 1.1 Eins\n', roadmapZeit);
  neu('Nur Plan', {});
  schreib('Nur Plan', ROADMAP, '- [ ] 1.1 Eins\n', mittag(4));
  for (const lauf of ['frisch gelesen', 'gemerkt']) {
    const p = await lies();
    assert.deepEqual(p.Tage.arbeitstage, [2, 3, 5, 7, 9, 13].map(tag), 'der 14. Tag zählt nicht mehr, ' + lauf);
    assert.deepEqual(p['Nur geholt'].arbeitstage, [], lauf);
    assert.ok(p['Nur geholt'].zuletzt, 'zuletzt zählt weiter jeden Eintrag');
    assert.deepEqual(p.Zonen.arbeitstage, [tag(4), tag(8)], lauf);
    assert.deepEqual(p.Kommende.arbeitstage, [tag(6)], lauf);
    assert.equal(p.Unbekannt.arbeitstage, null, lauf);
    assert.deepEqual(p['Ohne Log'].arbeitstage, [], lauf);
    assert.deepEqual(p.Plan.arbeitstage, [tag(8), tag(11)], lauf);
    assert.deepEqual(p['Nur Plan'].arbeitstage, [tag(4)], lauf);
  }
  // the next commit is there with the next call
  appendFileSync(ziel('Tage', LOGDATEI), commit(0));
  assert.equal((await lies()).Tage.arbeitstage[0], tag(0));
});

test('arbeitstage: 14 volle Tage passen hinein; riesige und feindliche Logs bremsen und verraten nichts', async () => {
  // twenty commits with a long message on each of the 14 days, older ones before them
  let voll = commit(30).repeat(3000);
  for (let vor = 13; vor >= 0; vor--) voll += logzeile(mittag(vor), 'commit: ' + GEHEIM + 'x'.repeat(150)).repeat(20);
  neu('Voll', { [LOGDATEI]: voll });
  neu('Voller', { [LOGDATEI]: commit(12) + commit(1).repeat(2000) });
  neu('Zeilenmeer', { [LOGDATEI]: commit(3) + '\n'.repeat(400000) });
  neu('Ohne Umbruch', { [LOGDATEI]: '0'.repeat(40) + ' ' + '0'.repeat(40) + ' ' + '> 1 +0100'.repeat(60000) });
  neu('Klammern', { [LOGDATEI]: ('0'.repeat(40) + ' ' + '0'.repeat(40) + ' ' + '>'.repeat(15000) + '\n').repeat(40) + commit(2) });
  neu('Lang', { [LOGDATEI]: commit(5) + logzeile(mittag(1), 'commit: ' + 'x'.repeat(20000)) });
  neu('Muell', { [LOGDATEI]: Buffer.alloc(3 * 1024 * 1024, 0xff) });
  const von = Date.now(), p = await lies();
  assert.ok(Date.now() - von < 10000, 'in ' + (Date.now() - von) + ' ms');
  assert.deepEqual(p.Voll.arbeitstage, Array.from({ length: 14 }, (x, i) => tag(i)));
  // only the end of the log is read
  assert.deepEqual(p.Voller.arbeitstage, [tag(1)]);
  assert.deepEqual([p.Zeilenmeer.arbeitstage, p['Ohne Umbruch'].arbeitstage, p.Klammern.arbeitstage, p.Muell.arbeitstage], [[], [], [tag(2)], []]);
  // a line longer than any real one is left out
  assert.deepEqual(p.Lang.arbeitstage, [tag(5)]);
  const log = spawnSync('docker', ['logs', u.name + '-web'], { encoding: 'utf8' });
  assert.ok(!/signal \d|out of memory/i.test(log.stdout + log.stderr), 'kein Arbeiter wurde beendet');
  assert.ok(!(log.stdout + log.stderr).includes(GEHEIM));
});

test('naechstes: erster in Arbeit, sonst erster offener, derselbe Titel wie auf der Roadmap-Seite', async () => {
  neu('Naechstes', { [ROADMAP]: '## Phase 1\n- [x] 1.1 Fertig\n- [ ] 1.2 **Offen** zuerst\n- [~] 1.3 **In Arbeit** hier\n- [~] 1.4 Später\n' });
  const mit = async () => (await lies()).Naechstes.naechstes;
  assert.deepEqual(await mit(), { nummer: '1.3', titel: 'In Arbeit', stand: 'arbeit' });
  const liste = JSON.parse((await hole(PORT, '/_api/roadmap/naechstes')).text).punkte;
  assert.equal(liste.find((x) => x.nummer === '1.3').titel, 'In Arbeit');
  schreib('Naechstes', ROADMAP, '- [x] 1.1 Fertig\n- [ ] 1.2 **Offen** zuerst\n- [ ] 1.3 Noch einer\n', 1600000001);
  assert.deepEqual(await mit(), { nummer: '1.2', titel: 'Offen', stand: 'offen' });
  schreib('Naechstes', ROADMAP, '- [x] 1.1 Fertig\n', 1600000002);
  assert.equal(await mit(), null, 'alles fertig');
  schreib('Naechstes', ROADMAP, '- [ ] 1.1 Eins\n- 1.2 ohne Kasten\n### 1.3 auch ohne\n', 1600000003);
  const p = (await lies()).Naechstes;
  assert.equal(p.roadmap.zahlen === null, p.naechstes === null, 'ohne Zahlen auch kein nächster Punkt');
});

test('Gemerktes: jede Änderung ist beim nächsten Aufruf da', async () => {
  const daten = (stand) => 'window.ZENTRALE_DATA = ' + JSON.stringify({ topics: [{ n: 1, topic: 'eins', name: 'Eins', date: '2026-01-01', group: stand === 'offen' ? 'offen' : 'entschieden', stand, choice: {}, hero: { image: 'bild.png' } }] }) + ';\n';
  const log = (n) => `# Deutsch\n## v1.${n}\n- Zeile\n`;
  neu('Merken', { [ROADMAP]: '- [ ] 1.1 Eins\n', 'intern/mockups/index.html': 'x', 'intern/mockups/bild.png': 'png', 'intern/mockups/_zentrale/daten.js': daten('offen'), 'CHANGELOG.md': log(1) });
  const kurz = async () => { const p = (await lies()).Merken; return [p.changelog.neueste.v, p.mockups.zahlen && p.mockups.zahlen.offen, !!p.mockups.bild, p.roadmap && p.roadmap.zahlen.fertig, p.naechstes && p.naechstes.titel]; };
  assert.deepEqual([await kurz(), await kurz()], Array(2).fill(['v1.1', 1, true, 0, 'Eins']));
  // same length, other time
  schreib('Merken', ROADMAP, '- [x] 1.1 Eins\n', 1600000005); schreib('Merken', 'CHANGELOG.md', log(2), 1600000005);
  assert.deepEqual(await kurz(), ['v1.2', 1, true, 1, null]);
  // same time, other length
  schreib('Merken', ROADMAP, '- [ ] 1.1 Eins neu\n', 1600000005); schreib('Merken', 'intern/mockups/_zentrale/daten.js', daten('fertig'));
  assert.deepEqual(await kurz(), ['v1.2', 0, true, 0, 'Eins neu']);
  schreib('Merken', 'CHANGELOG.beta.md', log(3)); rmSync(ziel('Merken', 'intern/mockups/bild.png')); rmSync(ziel('Merken', ROADMAP));
  assert.deepEqual(await kurz(), ['v1.3', 0, false, null, null]);
  rmSync(ziel('Merken', 'CHANGELOG.beta.md')); schreib('Merken', ROADMAP, '- [ ] 1.1 Wieder da\n');
  assert.deepEqual(await kurz(), ['v1.2', 0, false, 0, 'Wieder da']);
  // written again and again within the same moment, with the same length
  for (let i = 0; i < 8; i++) { writeFileSync(ziel('Merken', ROADMAP), `- [ ] 1.1 Eins ${i}\n`); assert.equal((await kurz())[4], 'Eins ' + i); }
});

test('Gemerktes: mehr und Größeres, als hineinpasst, stört nicht', async () => {
  const gross = '# Deutsch\n## v2.0\n' + ('- ' + 'x'.repeat(200) + '\n').repeat(4500);
  for (let i = 0; i < 12; i++) neu('Viel ' + i, { 'CHANGELOG.md': gross, [ROADMAP]: `- [ ] 1.1 Punkt ${i}\n` });
  assert.ok(statSync(ziel('Viel 0', 'CHANGELOG.md')).size > 900_000);
  for (let lauf = 0; lauf < 3; lauf++) { const p = await lies(); for (let i = 0; i < 12; i++) assert.deepEqual([p['Viel ' + i].changelog.neueste.v, p['Viel ' + i].naechstes.titel], ['v2.0', 'Punkt ' + i]); }
});

test('Fremde Dateien: übergroße Changelogs und eine Datendatei voller Objekte beenden den Webserver nicht', async () => {
  const fuellen = (s) => s.repeat(Math.floor((1024 * 1024 - 64) / s.length)), log = '# Deutsch\n' + fuellen('## v1.2.3\n- a\n');
  neu('Riesig', { 'CHANGELOG.md': log, 'CHANGELOG.beta.md': log, 'CHANGELOG.nightly.md': log, 'intern/mockups/index.html': 'x', 'intern/mockups/_zentrale/daten.js': 'window.ZENTRALE_DATA = {"topics":[' + fuellen('{},') + '{}]};' });
  // several times: the first one works everything out, the later ones may take it from memory
  for (let lauf = 0; lauf < 3; lauf++) {
    const p = await lies();
    assert.deepEqual([p.Riesig.changelog.versionen, p.Riesig.changelog.neueste.v, p.Riesig.mockups.zahlen], [6000, 'v1.2.3', null]);
    assert.ok(p.Alpha, 'die anderen Projekte bleiben');
    for (const [adresse, liste, menge] of [['changelog', 'versionen', 6000], ['mockups', 'punkte', 0]]) {
      const a = await hole(PORT, '/_api/' + adresse + '/riesig');
      assert.deepEqual([a.status, JSON.parse(a.text)[liste].length], [200, menge], adresse);
    }
  }
  // the most that is still read: just below every limit of the data file
  schreib('Riesig', 'intern/mockups/_zentrale/daten.js', 'window.ZENTRALE_DATA = {"topics":[' + '{"v":[],"n":1},'.repeat(69000) + '{}]};', 1600000009);
  assert.equal((await lies()).Riesig.mockups.zahlen.alle, 69001);
  const gelesen = await Promise.all(Array.from({ length: 4 }, () => hole(PORT, '/_api/mockups/riesig')));
  for (const a of gelesen) assert.deepEqual([a.status, JSON.parse(a.text).punkte.length], [200, 2000]);
  const log_ = spawnSync('docker', ['logs', u.name + '-web'], { encoding: 'utf8' });
  assert.ok(!/signal \d|out of memory/i.test(log_.stdout + log_.stderr), 'kein Arbeiter wurde beendet');
});
