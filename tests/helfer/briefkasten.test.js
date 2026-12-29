// The helper alone, without Docker: what it takes from its mailbox and what not. The script that does the work is a stub which
// writes down what it was told.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { arbeitsordner, bis, kopie, NUR_WINDOWS, warte } from './hilfen.js';

const neueId = () => randomBytes(16).toString('hex');
const auftrag = (was, mehr = {}) => ({ fassung: 1, id: neueId(), was, zeit: Date.now(), ...mehr });

test('Briefkasten: nur frische, bekannte Aufträge; der Pfad kommt nur aus dem Fenster', NUR_WINDOWS, async (t) => {
  const o = arbeitsordner(t), k = kopie(o, 'pspt-helf-post'), wo = join(o('.'), 'getan.txt');
  writeFileSync(join(k.seite, 'projektseite.ps1'), `\ufeffparam([string]$Befehl)\n$e = Join-Path $PSScriptRoot '.run\\helfer'\n[IO.File]::AppendAllText('${wo}', [IO.File]::ReadAllText((Join-Path $e 'arbeit.json')) + "\`n")\n[IO.File]::WriteAllText((Join-Path $e 'ergebnis.json'), '{"ok":true}')\n`);
  const getan = () => (existsSync(wo) ? readFileSync(wo, 'utf8').trim().split('\n').map((x) => JSON.parse(x)) : []);
  for (const n of ['Alpha', 'Übung']) { mkdirSync(o('neu', n), { recursive: true }); writeFileSync(join(o('neu', n), 'CHANGELOG.md'), 'x'); }
  writeFileSync(join(o('pc', 'Alt'), 'CHANGELOG.md'), 'x');
  writeFileSync(join(k.seite, '.env'), `PROJEKTE_ORDNER='${o('pc').replaceAll('\\', '/')}'\n`);
  const starte = () => spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(k.seite, 'windows/helfer.ps1')], { env: k.env, windowsHide: true, stdio: 'ignore' });
  const helfer = starte();
  t.after(async () => { if (helfer.exitCode === null) { helfer.kill(); await new Promise((ok) => helfer.once('exit', ok)); } });
  const weg = () => bis(() => !existsSync(k.briefkasten), 'Auftrag abgeholt');
  const fertig = (id) => bis(() => { const a = k.stand()?.auftrag; return a?.id === id && a.stand !== 'laeuft' && a; }, 'Auftrag fertig');

  await bis(() => k.stand()?.ordner, 'erster Stand');
  assert.deepEqual([k.stand().ordner.da, k.stand().ordner.projekte.map((p) => p.name)], [true, ['Alt', 'Seite']]);
  await t.test('es gibt ihn nur einmal', async () => { const z = starte(); assert.equal(await new Promise((ok) => z.once('exit', ok)), 0); assert.equal(helfer.exitCode, null); });

  await t.test('Gefälschtes wird weggenommen und nicht getan', async () => {
    const w = neueId();
    for (const x of [
      'kein json', '', '[]', 'null', '"waehlen"', Buffer.from([0xff, 0xfe, 0x7b]), 'x'.repeat(5000), { ...auftrag('waehlen'), pfad: 'C:\\Windows' }, auftrag('WAEHLEN'), auftrag('einbinden'), auftrag('loeschen'), auftrag(['waehlen']), { ...auftrag('waehlen'), fassung: 2 },
      { ...auftrag('waehlen'), id: '../../x' }, { ...auftrag('waehlen'), id: w + '\n' }, { ...auftrag('waehlen'), zeit: Date.now() - 3600_000 }, { ...auftrag('waehlen'), zeit: Date.now() + 3600_000 }, { ...auftrag('waehlen'), zeit: 'jetzt' },
      auftrag('wechseln'), auftrag('wechseln', { wahl: 'C:\\Windows' }), auftrag('wechseln', { wahl: w, pfad: 'C:\\Windows' }),
      ...['', 'http://x/pfad', 'ftp://x', 'http://a:b@x', "http://x' ; calc", 'http://x\n', 'HTTP://X'].map((adresse) => auftrag('senden', { adresse })),
    ]) { k.lege(x); await weg(); }
    mkdirSync(k.briefkasten); await weg();
    await warte(700);
    assert.deepEqual([k.stand().auftrag, getan()], [null, []]);
    assert.ok(!k.lies('.run', 'helfer', 'meldungen.log').includes('Windows'), 'das Log wiederholt nichts Fremdes');
  });

  await t.test('eine erfundene Auswahl ändert nichts', async () => {
    const a = auftrag('wechseln', { wahl: neueId() });
    k.lege(a);
    assert.equal((await fertig(a.id)).fehler.art, 'vorschau');
    assert.deepEqual(getan(), []);
  });

  await t.test('wählen, ein zweites Fenster gibt es nicht, einmal wechseln', async () => {
    k.waehle(o('neu'));
    const a = auftrag('waehlen'), b = auftrag('waehlen');
    k.lege(a); await bis(() => k.stand().auftrag?.id === a.id, 'angenommen');
    k.lege(b); await weg();
    const f = await fertig(a.id);
    assert.deepEqual([f.stand, f.pfad, f.vorschau], ['fertig', o('neu'), { pfad: o('neu'), gleich: false, projekte: 2, namen: ['Alpha', 'Übung'] }]);
    k.lege(a); await weg(); // the same one again
    const w = auftrag('wechseln', { wahl: f.wahl });
    k.lege(w);
    assert.equal((await fertig(w.id)).stand, 'fertig');
    assert.deepEqual(getan(), [{ was: 'wechseln', pfad: o('neu') }]);
    const n = auftrag('wechseln', { wahl: f.wahl });
    k.lege(n);
    assert.equal((await fertig(n.id)).fehler.art, 'vorschau', 'eine Auswahl gilt einmal');
    assert.equal(getan().length, 1);
  });

  await t.test('abgebrochen, derselbe Ordner, ein verbotener Ordner', async () => {
    for (const [pfad, soll] of [[null, ['fertig', true, null, null]], [o('pc'), ['fertig', false, true, null]], ['C:\\', ['fehler', false, null, 'gesperrt']], [o('leer'), ['fehler', false, null, 'leer']]]) {
      k.waehle(pfad);
      const a = auftrag('waehlen');
      k.lege(a);
      const f = await fertig(a.id);
      assert.deepEqual([f.stand, f.abgebrochen, f.vorschau?.gleich ?? null, f.fehler?.art ?? null], soll, pfad);
      assert.equal(f.wahl, null);
    }
  });

  await t.test('Unraid: Adresse geht weiter, trennen auch', async () => {
    for (const [a, soll] of [[auftrag('senden', { adresse: 'http://192.0.2.10:8080' }), { was: 'senden', adresse: 'http://192.0.2.10:8080' }], [auftrag('beenden'), { was: 'beenden' }]]) { k.lege(a); await fertig(a.id); assert.deepEqual(getan().at(-1), soll); }
  });

  await t.test('der Ordner verschwindet: der Stand sagt es', async () => {
    writeFileSync(join(k.seite, '.env'), `PROJEKTE_ORDNER='${join(o('.'), 'weg').replaceAll('\\', '/')}'\n`);
    await bis(() => k.stand()?.ordner?.da === false, 'fehlt', 40_000);
    assert.equal(k.stand().ordner.pfad, join(o('.'), 'weg'));
  });
});
