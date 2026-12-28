import { test } from 'node:test';
import assert from 'node:assert/strict';
import a from '../../server/njs/auslesen.js';

const TEXT = `\uFEFF# Changelog
# English
## v2026.1.2 · Docker
- English line
# Deutsch
## vNEXT
- Kommt noch
## v2026.1.10 (α) · 2026-01-10 · Docker
### ✨ Neu
**Gruppe**
- Erste Zeile
  geht hier weiter
  - Tiefer
#### Kleiner

Ein Absatz
über zwei Zeilen
---
## v2026.1.9 (β)
- <b>Kein HTML</b>
`;

test('Changelog: nur der deutsche Teil, Blöcke, Datum und Ziel', () => {
  const v = a.changelog(TEXT);
  assert.deepEqual(v.map((x) => x.v), ['vNEXT', 'v2026.1.10', 'v2026.1.9']);
  assert.equal(v[1].datum, '2026-01-10');
  assert.equal(v[1].ziel, 'Docker');
  assert.deepEqual(v[1].blocks, [
    { t: 'h', s: '✨ Neu' }, { t: 'sub', s: 'Gruppe' }, { t: 'li', s: 'Erste Zeile geht hier weiter' }, { t: 'li', s: 'Tiefer', tief: 1 },
    { t: 'sub', s: 'Kleiner' }, { t: 'p', s: 'Ein Absatz über zwei Zeilen' }]);
  assert.equal(v[2].blocks[0].s, '<b>Kein HTML</b>');
});

test('Changelog ohne deutschen Teil hat keine Versionen', () => assert.deepEqual(a.changelog('# Changelog\n## v1\n- x'), []));

test('Übersicht: höchste Nummer aller Kanäle, vNEXT zählt nur in der Summe', () => {
  const u = a.uebersicht({ release: '# Deutsch\n## v2026.1.9\n- alt', nightly: TEXT });
  assert.equal(u.neueste.v, 'v2026.1.10');
  assert.equal(u.neueste.kanal, 'nightly');
  assert.deepEqual(u.neueste.zeilen, ['Erste Zeile geht hier weiter', 'Tiefer']);
  assert.deepEqual(u.davor.map((d) => d.kanal), ['release', 'nightly']);
  assert.equal(u.versionen, 4);
  assert.deepEqual(u.kanaele, ['release', 'nightly']);
});

const daten = (inhalt) => `// Generated\nwindow.ZENTRALE_DATA = ${inhalt};\n`;

test('Zentrale: wird als JSON gelesen und nie ausgeführt', () => {
  assert.equal(a.themen(daten('{"topics":[{"name":"x"}]}')).length, 1);
  assert.equal(a.themen(daten('{"topics":[]}; globalThis.boese = 1')), null);
  assert.equal(a.themen('globalThis.boese = 1;\n' + daten('{"topics":[]}')), null);
  assert.equal(a.themen(daten('{"topics":(globalThis.boese = 1, [])}')), null);
  assert.equal(a.themen(daten('{"topics":{}}')), null);
  assert.equal(globalThis.boese, undefined);
});

test('Zentrale: viele Leerzeichen am Ende halten nichts auf', () => {
  const start = Date.now();
  assert.equal(a.themen('window.ZENTRALE_DATA = {"topics":[]}' + ' '.repeat(100000) + 'x'), null);
  assert.deepEqual(a.themen('window.ZENTRALE_DATA = {"topics":[]} ;' + ' \n'.repeat(50000)), []);
  assert.ok(Date.now() - start < 1000, Date.now() - start + ' ms');
});

test('Zentrale: Offen, Im Bau und Fertig ergeben zusammen alle', () => {
  const z = a.zahlen([
    { name: 'wartet', group: 'offen', stand: 'offen', choice: {} },
    { name: 'ohne Fragen', group: 'offen', stand: 'bau', choice: null },
    { name: 'als offen markiert, aber ohne Fragen', group: 'offen', stand: 'offen', choice: null },
    { name: 'gewählt', group: 'entschieden', stand: 'bau' },
    { name: 'gebaut', group: 'entschieden', stand: 'fertig' },
    { name: 'verworfen', group: 'entschieden', stand: 'fertig', build: 'dropped' }]);
  assert.deepEqual(z, { alle: 6, offen: 1, bau: 3, fertig: 2, namen: ['wartet'] });
  assert.equal(z.offen + z.bau + z.fertig, z.alle);
});

test('Zentrale: alte Datendatei ohne Stand kennt weder Im Bau noch Fertig', () => {
  assert.deepEqual(a.zahlen([{ name: 'a', group: 'offen', choice: {} }, { name: 'b', group: 'entschieden' }]), { alle: 2, offen: 1, bau: null, fertig: null, namen: ['a'] });
  assert.equal(a.zahlen([{ group: 'entschieden', stand: 'fertig' }, { group: 'entschieden' }]).fertig, null);
});

test('Zentrale: ohne Themen sind alle Zahlen null im Sinn von 0', () => assert.deepEqual(a.zahlen([]), { alle: 0, offen: 0, bau: 0, fertig: 0, namen: [] }));

test('Bilder: neuestes Thema zuerst, kleines Bild vor dem eigenen', () => {
  const b = a.bilder([
    { n: 1, topic: 'alt', name: 'Alt', date: '2026-01-01', preview: { light: 'p.jpg' } },
    { n: 2, topic: 'neu', name: 'Neu', date: '2026-02-01', hero: { image: 'h.png', imageDark: 'd.png' }, variants: [{ image: 'v.png' }, null] },
    { n: 3, topic: 'x', name: 'Ohne Datum', date: '9999' }]);
  assert.deepEqual(b[0], { hell: 'h.png', dunkel: 'd.png', titel: 'Neu' });
  assert.deepEqual(b[1], { hell: 'neu/h.png', dunkel: 'neu/d.png', titel: 'Neu' });
  assert.deepEqual(b[4], { hell: 'p.jpg', dunkel: 'p.jpg', titel: 'Alt' });
});

const GUT = { version: 1, slug: 'alpha', port: 51234, token: 'a1'.repeat(24), kanal: 'nightly', zeilen: 12, pid: 4711, gestartet: '2026-01-01T10:00:00.000Z' };

test('Anmeldung: eine richtige wird angenommen', () => {
  assert.deepEqual(a.anmeldung(JSON.stringify(GUT), 'alpha'), { port: 51234, token: GUT.token, kanal: 'nightly', zeilen: 12 });
});

const FALSCH = {
  version: [0, 2, '1', null], slug: ['beta', '', null, 1], port: [80, 1023, 65536, -1, 1.5, '51234', '51234@boese.example', null],
  token: ['', 'a1'.repeat(23), 'a1'.repeat(25), 'A1'.repeat(24), 'a1'.repeat(23) + '/.', 'a1'.repeat(23) + 'a\n', 5, null],
  kanal: ['dev', '', null, 'constructor'], zeilen: [-1, 1.5, '12', null], pid: [0, -1, '1', null], gestartet: ['', 'gestern', 5, null],
};
for (const [feld, werte] of Object.entries(FALSCH)) test('Anmeldung: falsches Feld ' + feld, () => {
  for (const wert of werte) assert.equal(a.anmeldung(JSON.stringify({ ...GUT, [feld]: wert }), 'alpha'), null, JSON.stringify(wert));
  const ohne = { ...GUT };
  delete ohne[feld];
  assert.equal(a.anmeldung(JSON.stringify(ohne), 'alpha'), null, 'fehlt');
});
test('Anmeldung: kein JSON oder kein Objekt', () => { for (const t of ['', '{', '[]', 'null', '1', '"x"']) assert.equal(a.anmeldung(t, 'alpha'), null, t); });

test('Pfadteile: gewöhnliche Namen gehen', () => assert.deepEqual(a.teile('ordner/100% ü+a;b.html'), ['ordner', '100% ü+a;b.html']));
for (const [was, pfad] of Object.entries({
  'zwei Punkte': 'a/../b', 'ein Punkt': './a', 'Punkt-Datei': '.env', 'Punkt-Ordner': 'a/.git/config', 'leerer Teil': 'a//b', 'Backslash': 'a\\b', 'Nullzeichen': 'a\0b',
  'Windows-Kurzname': 'GIT~1/config', 'Datenstrom': 'a.html::$DATA', 'Punkt am Ende': 'a.html.', 'Leerzeichen am Ende': 'a.html ', 'ersetztes Zeichen': 'a\uf03ab', 'kaputtes UTF-8': 'a\ufffd',
})) test('Pfadteile abgelehnt: ' + was, () => assert.equal(a.teile(pfad), null));

const zahl = (offen, arbeit, fertig) => ({ alle: offen + arbeit + fertig, offen, arbeit, fertig });

test('Roadmap: alle Zeilenmarken und Zustände', () => {
  for (const marke of ['- ', '* ', '+ ', '  - ', '\t- ', '# ', '### ', '###### ', '| ', '|']) {
    assert.deepEqual(a.roadmap(`${marke}[ ] 1.1 A\n${marke}[~] 1.2 B\n${marke}[x] 2.3.1 C\n${marke}[X] 1.12a D`), zahl(1, 1, 2), marke);
  }
  assert.deepEqual(a.roadmap('- [ ] **1.1** fett\n- [ ] __1.2__ fett\n- [ ] 1.3. Satzpunkt\n- [ ] 1.4: x\n- [ ] 1.5\n| [ ] 1.6 | x |'), zahl(6, 0, 0));
});

test('Roadmap: was nicht zählt', () => {
  for (const zeile of ['- [ ] ohne Nummer', '- [ ] 1 nur eine Zahl', '- [ ] 1. Punkt', '- [ ] ~~1.2 gestrichen~~', '- [ ] **~~1.2~~**', '[ ] 1.1 ohne Marke',
    'Text - [ ] 1.1', '- 1.1 ohne Kästchen', '- [o] 1.1', '- [] 1.1', '####### [ ] 1.1', '- [ ] 1.1ab', '- [ ] 1.1.2ab', '- [ ] 1.1_x', '- [ ] v1.1']) {
    assert.equal(a.roadmap(zeile), null, zeile);
  }
});

test('Roadmap: Code-Blöcke zählen nicht', () => {
  assert.deepEqual(a.roadmap('```md\n- [ ] 9.1\n~~~\n- [ ] 9.2\n```\n- [ ] 1.1\n  ~~~~\n- [ ] 9.3\n~~~\n- [ ] 9.4\n~~~~\n- [x] 1.2'), zahl(1, 0, 1));
  assert.deepEqual(a.roadmap('```so``` im Satz\n- [ ] 1.1'), zahl(1, 0, 0));
  assert.equal(a.roadmap('```\n- [ ] 1.1'), null);
});

test('Roadmap: eine Unterphase als Überschrift ohne Kästchen, dann keine halben Zahlen', () => {
  assert.equal(a.roadmap('#### 1.1 A\n- [x] 1.1 erledigt\n#### 1.2 B\n- [ ] Punkt'), null);
  assert.equal(a.roadmap('- [x] 1.1\n### **1.2 B**'), null);
  assert.deepEqual(a.roadmap('- [x] 1.1 A\n- [ ] 1.2 B\n## Einzelheiten\n### 1.2 B\n#### 1.1 A'), zahl(1, 0, 1));
  assert.deepEqual(a.roadmap('- [x] 1.1\n## 27.12.2026\n### 2026.1.3\n## 2 Phase\n### ~~1.4 weg~~\n```\n# 1.9\n```'), zahl(0, 0, 1));
});

test('Roadmap: doppelte Nummern zählen einmal, die erste gilt', () => assert.deepEqual(a.roadmap('- [x] 1.1\n- [ ] 1.1 noch einmal\n## [ ] 1.1'), zahl(0, 0, 1)));

test('Roadmap: CRLF, BOM und leer', () => {
  assert.deepEqual(a.roadmap('\uFEFF- [ ] 1.1\r\n```\r\n- [ ] 9.9\r\n```\r\n- [x] 1.2\r\n'), zahl(1, 0, 1));
  for (const text of ['', '\uFEFF', '\n\n', '# Fahrplan\n## Phase 1']) assert.equal(a.roadmap(text), null);
});

test('Roadmap: lange Folgen von Leerzeichen dauern nicht', () => {
  const leer = ' '.repeat(1024 * 1024);
  const beginn = Date.now();
  for (const text of [leer, leer + 'x', '- ' + leer + 'x', '- [ ]' + leer + 'x', '- [ ] **' + leer + '1.1', '```' + leer + 'x', '- [ ] ' + '1.'.repeat(5e5) + 'x', (' '.repeat(1000) + '\n').repeat(1000)]) a.roadmap(text);
  assert.ok(Date.now() - beginn < 2000);
});
