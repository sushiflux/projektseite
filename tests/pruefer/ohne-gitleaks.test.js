// An empty PRUEFER_GITLEAKS (server image: no source code there) switches the search for keys off. The result then says
// nothing about keys: no error, no "searched and found nothing".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dienste } from '../../pruefer/src/dienst.mjs';
import { einstellungen } from '../../pruefer/src/einstellungen.mjs';
import { lauf } from '../../pruefer/src/lauf.mjs';
import { pruefeProjekt } from '../../pruefer/src/projekt.mjs';

test('Ohne PRUEFER_GITLEAKS bleibt das Programm, leer ist die Suche aus', () => {
  assert.equal(einstellungen({}).gitleaks, 'gitleaks');
  assert.equal(einstellungen({ PRUEFER_GITLEAKS: '' }).gitleaks, '');
  assert.ok(dienste(einstellungen({}), () => {}).geheimnisse);
  assert.equal(dienste(einstellungen({ PRUEFER_GITLEAKS: '' }), () => {}).geheimnisse, null);
});

test('Ein Projekt ohne Paketlisten: nichts zu prüfen, ohne Meldung über Schlüssel', async () => {
  const leer = { ordner: 'Alpha', pruefbar: false, gescheitert: false, hinweise: [], luecken: [] };
  const r = await pruefeProjekt(leer, { geheimnisse: null, melde: () => assert.fail('keine Meldung erwartet') }, null, { quelle: null, alt: null });
  assert.equal(r.stand, 'nichts');
  assert.equal(r.geheimnisse, null);
  assert.equal(r.fehler, null);
  assert.deepEqual([r.hinweise, r.luecken_im_blick], [[], []]);
  assert.deepEqual(Object.values(r.zahlen), [0, 0, 0, 0]);
});

test('Ein ganzer Lauf mit einem prüfbaren Projekt gelingt auch ohne die Suche', async () => {
  const dateien = { 'package.json': '{"name":"alpha","dependencies":{"eins":"1.0.0"}}', 'package-lock.json': JSON.stringify({ name: 'alpha', lockfileVersion: 3, packages: { '': { name: 'alpha', dependencies: { eins: '1.0.0' } }, 'node_modules/eins': { version: '1.0.0', license: 'MIT' } } }) };
  const quelle = {
    projekte: async () => ['Alpha'], eigentuemer: async () => null, dateien: async () => ({ pfade: Object.keys(dateien), ausgelassen: [], voll: null }),
    lesen: async (_, pfad) => { if (dateien[pfad]) return Buffer.from(dateien[pfad]); throw Object.assign(new Error('weg'), { grund: 'weg' }); },
  };
  // nothing goes out: every service answers "nothing known"
  const e = { ...einstellungen({ PRUEFER_GITLEAKS: '' }), datenbank: 'gibt-es-nicht' };
  const meldungen = [], stand = { projekte: {}, fehlversuche: 0 };
  const ersatz = {
    geheimnisse: dienste(e, () => {}).geheimnisse, neuerLauf() {}, melde() {},
    osv: { datenbank: async () => ({ alter: 0 }), pruefe: async () => ({ pakete: [], kaputt: [] }) }, neueste: async () => null, unterstuetzung: async () => null,
    dringlichkeit: async () => ({ luecken: [], ausgenutzt: () => false }), bsi: async () => ({ luecken: [], zu: () => null }),
    lizenzen: { merken: async () => {}, lizenz: async () => null },
  };
  const gut = await lauf({ e, quelle, dienste: ersatz, stand, speichern: async () => {}, melde: (t) => meldungen.push(t) });
  assert.equal(gut, true, meldungen.join('\n'));
  assert.equal(stand.projekte.Alpha.stand, 'ok');
  assert.equal(stand.projekte.Alpha.geheimnisse, null);
  assert.match(meldungen[0], /Passwörter nicht gesucht/);
});
