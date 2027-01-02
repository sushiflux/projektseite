// The rules of windows/gemeinsam.ps1: which folder may be taken, and that Windows and the web server find the same projects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { leser } from '../../abgleich/src/lesen.mjs';
import { arbeitsordner, NUR_WINDOWS, powershell, repo, umgebung } from './hilfen.js';

const json = async (o, befehle) => {
  const r = await powershell(`. '${join(repo, 'windows/gemeinsam.ps1')}'; [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false; $a = New-Object Collections.ArrayList; ${befehle.map((b) => `[void]$a.Add((${b}))`).join('; ')}; ConvertTo-Json -Compress -Depth 5 -InputObject $a`, umgebung(o));
  try { return JSON.parse(r.text); } catch { throw new Error(r.text); }
};
const zitat = (s) => `'${s.replaceAll("'", "''")}'`;
function baum(t) {
  const o = arbeitsordner(t);
  return { o, schreib: (p, i = 'x') => { const z = join(o('.'), p); mkdirSync(dirname(z), { recursive: true }); writeFileSync(z, i); }, link: (auf, von) => { mkdirSync(dirname(join(o('.'), von)), { recursive: true }); symlinkSync(join(o('.'), auf), join(o('.'), von), 'junction'); } };
}

test('Welcher Ordner geht, welcher nicht', NUR_WINDOWS, async (t) => {
  const { o, schreib, link } = baum(t), n = "gut'e Projekte $x";
  schreib(n + '/Übung/CHANGELOG.md'); schreib(n + '/Alpha/intern/mockups/index.html'); schreib(n + '/Ohne/notiz.txt'); schreib('leer/Ohne/notiz.txt'); schreib('eine-datei');
  link(n, 'verbindung'); link('.', 'leer/oben');
  const gut = o(n), unten = o('.'), faelle = [
    [gut, null], [gut + '\\', null], [gut.replaceAll('\\', '/'), null], [join(unten, 'fehlt'), 'fehlt'], [o('leer'), 'leer'], [join(unten, 'eine-datei'), 'fehlt'],
    [join(unten, 'verbindung'), 'verknuepfung'], [join(unten, 'leer', 'oben', n), 'verknuepfung'], [gut + '\\..\\leer', 'leer'],
    ['C:\\', 'gesperrt'], ['C:', 'gesperrt'], ['c:/', 'gesperrt'], [process.env.SystemRoot, 'gesperrt'], [process.env.SystemRoot + '\\System32', 'gesperrt'], [homedir(), 'gesperrt'], [dirname(homedir()), 'gesperrt'], [process.env.ProgramFiles, 'gesperrt'],
    ['\\\\server\\freigabe', 'fern'], ['\\\\?\\C:\\Windows', 'fern'], ['', 'gesperrt'], ['relativ\\weg', 'gesperrt'], ['C:\\Users\\..\\Windows', 'gesperrt'], ['C:\\a|b', 'gesperrt'], ['C:relativ', 'gesperrt'],
  ];
  const aus = await json(o, faelle.map(([p]) => 'Pruefe-Ordner ' + zitat(p)));
  faelle.forEach(([p, art], i) => { assert.equal(aus[i].Art, art, p + ': ' + aus[i].Text); if (art) assert.ok(aus[i].Text.includes('Ordner: ')); });
  assert.deepEqual([aus[0].Pfad, aus[1].Pfad, aus[2].Pfad, aus[0].Projekte], [gut, gut, gut, ['Alpha', 'Übung']]);
});

test('Dieselben Projekte wie der Webserver, dieselbe Adresse bei GitHub wie der Abgleich', NUR_WINDOWS, async (t) => {
  const { o, schreib, link } = baum(t), url = (u) => `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${u}\n`;
  schreib('p/Alpha/intern/mockups/index.html'); schreib('p/Alpha/.git/config', url('https://github.com/Beispiel/Alpha-Repo.git'));
  schreib('p/Beta/CHANGELOG.beta.md'); schreib('p/Beta/.git/config', url('git@github.com:Beispiel/beta'));
  schreib('p/Klein/changelog.md'); schreib('p/Klein/.git/config', 'url = nicht richtig');
  schreib('p/Falsch/CHANGELOG.mdx'); schreib('p/.versteckt/CHANGELOG.md'); schreib('p/_unten/CHANGELOG.md'); schreib('p/CHANGELOG.md');
  mkdirSync(join(o('p'), 'OrdnerStattDatei/CHANGELOG.md'), { recursive: true }); mkdirSync(join(o('p'), 'Seite/intern/mockups/index.html'), { recursive: true });
  schreib('fremd/intern/mockups/index.html'); schreib('fremd/CHANGELOG.md'); link('fremd', 'p/Verbunden'); link('fremd/intern', 'p/Umgelenkt/intern'); link('fremd/intern/mockups', 'p/Auch/intern/mockups');
  const [alle, ...her] = await json(o, ['@{ a = Finde-Projekte ' + zitat(o('p')) + ' }', ...['Alpha', 'Beta', 'Klein'].map((n) => 'Lies-Herkunft ' + zitat(o('p', n)))]);
  // the module of the web server, with the root of this test
  const js = readFileSync(join(repo, 'server/njs/projekte.js'), 'utf8').replace("const WURZEL = '/projekte'", 'const WURZEL = ' + JSON.stringify(o('p').replaceAll('\\', '/')));
  for (const d of ['name', 'schild', 'auslesen']) schreib(`njs/${d}.js`, readFileSync(join(repo, `server/njs/${d}.js`), 'utf8'));
  schreib('njs/projekte.js', js); schreib('njs/package.json', '{"type":"module"}');
  const web = (await import('file:///' + join(o('njs'), 'projekte.js').replaceAll('\\', '/'))).default;
  const auf = (l) => Object.fromEntries(l.sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  const hier = auf(alle.a.map((p) => [p.Name, p.Zeigt])), dort = auf(web.ordner().map((p) => [p.ordner, web.hatMockups(p) || web.hatChangelog(p)]));
  assert.deepEqual(hier, dort);
  assert.deepEqual([hier.Alpha, hier.Beta, hier.Klein, hier.Falsch, hier.OrdnerStattDatei, hier.Seite, 'Verbunden' in hier, hier.Umgelenkt, hier.Auch], [true, true, false, false, false, false, false, false, false]);
  const l = leser({ wurzel: o('p') });
  for (const [i, n] of ['Alpha', 'Beta', 'Klein'].entries()) { const k = await l.klein(n, []); assert.deepEqual(her[i], { konto: k.konto, repo: k.repo }, n); }
  assert.deepEqual(her[0], { konto: 'beispiel', repo: 'Alpha-Repo' });
});

test('Das Windows-Fenster lässt sich vorbereiten, ohne es zu zeigen', NUR_WINDOWS, async (t) => {
  const o = arbeitsordner(t), r = await powershell(`& '${join(repo, 'windows/ordner-dialog.ps1')}' -Ziel '${join(o('.'), 'x')}' -Start '${o('.')}' -NurPruefen; exit $LASTEXITCODE`, umgebung(o));
  assert.equal(r.ende, 0, r.text);
});
