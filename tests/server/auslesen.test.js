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
    { n: 7, topic: 'w', name: 'wartet', group: 'offen', stand: 'offen', choice: {} },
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

const liste = (text) => a.roadmapListe(text).punkte;
const einer = (text) => { const p = liste(text); assert.equal(p.length, 1, text); return p[0]; };

test('Roadmap-Liste: Titel, Rest und Datum', () => {
  for (const [zeile, titel, mehr, datum] of [
    ['- [x] 1.1 Kurzer Name (27.12.2026). Fertig, wenn alles steht.', 'Kurzer Name', 'Fertig, wenn alles steht.', '2026-12-27'],
    ['- [x] 1.1 (27.12.2026) Name. Rest.', 'Name', 'Rest.', '2026-12-27'],
    ['- [x] 1.1 2026-12-27 Name', 'Name', null, '2026-12-27'],
    ['- [ ] 1.1 (Nutzer, 27.12.2026) Name', 'Name', 'Nutzer, 27.12.2026', null],
    ['- [ ] **1.1 Fetter Name** — *Ziel:* Etwas `a_b_c`. *Fertig wenn:* x', 'Fetter Name', 'Ziel: Etwas a_b_c. Fertig wenn: x', null],
    ['- [ ] 1.1 **Fetter Name.** Und mehr', 'Fetter Name', 'Und mehr', null],
    ['- [ ] 1.1 Für z. B. Müller. Dann weiter', 'Für z. B. Müller', 'Dann weiter', null],
    ['- [ ] 1.1 Umfang (Zusage: erst alles. Dann B) und C', 'Umfang', '(Zusage: erst alles. Dann B) und C', null],
    ['- [x] 1.1 Name. Fertig, wenn X da ist (2026-12-28)', 'Name', 'Fertig, wenn X da ist (2026-12-28)', null],
    ['- [x] 1.1 Name, erledigt am 2026-12-28', 'Name, erledigt am 2026-12-28', null, '2026-12-28'],
    ['- [x] 1.1 (99.99.2026) Name', 'Name', null, null],
    ['- [ ] 1.1', 'Unterphase 1.1', null, null],
    ['- [ ] 1.1 [Text](https://a.example/b) und ![Bild](x.png) <b>roh</b>', 'Text und Bild <b>roh</b>', null, null],
    ['- [ ] 1.1 Name mit ~~altem~~ Wort\u202e', 'Name mit Wort', null, null],
  ]) { const p = einer(zeile); assert.deepEqual([p.titel, p.mehr, p.datum], [titel, mehr, datum], zeile); }
  const lang = einer('- [ ] 1.1 ' + 'Wort '.repeat(100));
  assert.ok(lang.titel.length <= 160 && /Wort…$/.test(lang.titel) && lang.mehr.startsWith('Wort'));
});

test('Roadmap-Liste: Phase, eingerückter Text, Überschriften, Tabellen, Code', () => {
  const p = liste(['# Fahrplan', '- [ ] 0.1 davor', '## Phase 1: **A**', '- [x] 1.1 Eins', '  - [x] Teil', '  - Rest', '', '  Absatz', '  ```', '  geheim', '  ```', '- nicht dazu', '  - auch nicht',
    '### [~] 1.2 Zwei', 'Text darunter', '- Punkt', '- [ ] ~~1.3 weg~~', 'gehört zu nichts', '## Phase 2 ##', '| Nr | Name | Ziel |', '|---|:--|---|', '| [x] 2.1 | Drei | Dies \\| das | ', '| [ ] 2.2 | Vier | |',
    '| Name | Ziel |', '|---|---|', '| [ ] 2.3 Fünf | Jenes |', '- [x] 1.1 noch einmal'].join('\r\n'));
  assert.deepEqual(p.map((x) => [x.nummer, x.phase, x.titel, x.mehr]), [
    ['0.1', null, 'davor', null],
    ['1.1', 'Phase 1: A', 'Eins', '✓ Teil\n• Rest\nAbsatz'],
    ['1.2', 'Phase 1: A', 'Zwei', 'Text darunter\n• Punkt'],
    ['2.1', 'Phase 2', 'Drei', 'Ziel: Dies | das'],
    ['2.2', 'Phase 2', 'Vier', null],
    ['2.3', 'Phase 2', 'Fünf', 'Ziel: Jenes'],
  ]);
});

test('Roadmap-Liste: Zahlen und Liste gehen nie auseinander', () => {
  const teile = ['- [ ] ', '- [x] ', '## [~] ', '| [X] ', '1.1', '1.2 ', '2.1a', '**', '~~', '\n', '\n', '\n## ', '```', '|', ' x ', '\r', '(', ')', '2026-12-28', '`'];
  let z = 7;
  for (let i = 0; i < 3000; i++) {
    let t = '';
    for (let k = 0; k < 25; k++) { z = (z * 1103515245 + 12345) % 2147483648; t += teile[Math.floor(z / 65536) % teile.length]; }
    const l = a.roadmapListe(t), n = a.roadmap(t);
    assert.deepEqual(l.zahlen, n, JSON.stringify(t));
    assert.equal(l.punkte.length, n ? n.alle : 0);
    if (n) for (const s of ['offen', 'arbeit', 'fertig']) assert.equal(l.punkte.filter((p) => p.stand === s).length, n[s]);
  }
  assert.deepEqual(a.roadmapListe('- [x] 1.1\n### 1.2 B'), { zahlen: null, punkte: [], gekuerzt: false });
});

test('Roadmap-Liste: Grenzen, und feindliche Texte dauern nicht', () => {
  const viele = a.roadmapListe(Array.from({ length: 2500 }, (_, i) => `- [ ] 1.${i} x`).join('\n'));
  assert.deepEqual([viele.zahlen.alle, viele.punkte.length, viele.gekuerzt], [2500, 2000, true]);
  assert.ok(einer('- [ ] 1.1 x\n' + '  viel Text hier\n'.repeat(9000)).mehr.length <= 2000);
  const beginn = Date.now(), n = 1024 * 1024;
  for (const s of ['(', '**', '*', '_', '`', '[', '![', '](', '~~', '<!--', '\\|', '|', ' ', '. ', 'A. ', '((', '[a](', ' _a', '1.', '\u202e']) {
    const viel = s.repeat(Math.floor(n / s.length));
    for (const vor of ['- [x] 1.1 ', '- [x] 1.1 **', '| [x] 1.1 |', '# ', '- [x] 1.1 a\n  ']) a.roadmapListe(vor + viel);
    a.roadmapListe(('- [x] 1.1 a\n  ' + s.repeat(200) + '\n').repeat(4000));
  }
  assert.ok(Date.now() - beginn < 8000, String(Date.now() - beginn));
});

test('Roadmap-Liste: eine lange Bemerkung hinter dem Namen der Phase entfällt', () => {
  const p = liste(['## Phase 1: Kurz (heute)', '- [ ] 1.1 Eins', '## Phase 2: Lang (' + 'Wort '.repeat(30) + ')', '- [ ] 2.1 Zwei'].join('\n'));
  assert.deepEqual(p.map((x) => x.phase), ['Phase 1: Kurz (heute)', 'Phase 2: Lang']);
});

test('Themenliste: offen, im Bau, fertig, je das Neueste zuerst, mit Datum und Text', () => {
  const l = a.themenListe([
    { n: 1, topic: 'alt', name: 'Alt fertig', date: '2026-01-01', group: 'entschieden', stand: 'fertig', note: 'Nur eine **Notiz**' },
    { n: 2, topic: 'neu', name: 'Neu fertig', date: '2026-02-01', group: 'entschieden', stand: 'fertig', about: '', note: '' },
    { n: 3, topic: 'bau', name: 'Im Bau', date: '9999', group: 'offen', stand: 'bau', choice: null, about: 'Worum es geht.\nZweite <b>Zeile</b>\u202e', note: 'nicht diese' },
    { n: '4', topic: 'x', name: 'Wartet alt', date: '2026-01-01', group: 'offen', stand: 'offen', choice: {}, about: 7 },
    { n: 5, topic: 'y', name: 'Wartet neu', date: '2026-01-01', group: 'offen', stand: 'offen', choice: {} }]);
  assert.deepEqual(l.map((p) => [p.name, p.stand, p.nr, p.datum, p.text]), [
    ['Wartet neu', 'offen', 5, '2026-01-01', null], ['Wartet alt', 'offen', 4, '2026-01-01', null],
    ['Im Bau', 'bau', 3, null, 'Worum es geht. Zweite <b>Zeile</b>'],
    ['Neu fertig', 'fertig', 2, '2026-02-01', null], ['Alt fertig', 'fertig', 1, '2026-01-01', 'Nur eine Notiz']]);
  assert.deepEqual(Object.keys(l[0]), ['nr', 'thema', 'name', 'stand', 'datum', 'text']);
});

test('Themenliste: der Tag der Entscheidung zählt, sonst der des Mockups', () => {
  const l = a.themenListe([
    { n: 1, name: 'Spät entschieden', date: '2026-01-01', chosenDate: '2026-03-01', group: 'entschieden', stand: 'fertig' },
    { n: 2, name: 'Ohne Tag der Wahl', date: '2026-02-01', chosenDate: '', group: 'entschieden', stand: 'fertig' }]);
  assert.deepEqual(l.map((p) => [p.name, p.datum]), [['Spät entschieden', '2026-03-01'], ['Ohne Tag der Wahl', '2026-02-01']]);
});

test('Themenliste: ohne Stand ist alles nicht Offene fertig, die Zahlen bleiben ohne', () => {
  const themen = [{ name: 'a', group: 'offen', choice: {} }, { name: 'b', group: 'entschieden' }, { name: 'c', group: 'offen', stand: 'bau' }];
  assert.deepEqual(a.themenListe(themen).map((p) => [p.name, p.stand]), [['a', 'offen'], ['b', 'fertig'], ['c', 'fertig']]);
  assert.equal(a.zahlen(themen).fertig, null);
});

test('Themenliste: Grenzen und unerwartete Werte', () => {
  const l = a.themenListe([{ n: {}, name: { toString: 1 }, topic: 5, date: 20260101, about: 'Wort '.repeat(500) }]);
  assert.deepEqual([l[0].nr, l[0].name, l[0].thema, l[0].datum], [null, '', '', null]);
  assert.ok(l[0].text.length <= 600 && /Wort…$/.test(l[0].text));
  assert.equal(a.themenListe(Array.from({ length: 2100 }, () => ({}))).length, 2000);
  const beginn = Date.now();
  for (const s of ['<!--', '**', '![', '](', '~~', ' _a', ' ']) a.themenListe(Array.from({ length: 100 }, () => ({ about: s.repeat(3000) })));
  assert.ok(Date.now() - beginn < 4000, String(Date.now() - beginn));
});

test('Roadmap-Liste: eine Phase mit nur einer Unterphase gibt ihr den Text des ganzen Abschnitts', () => {
  const p = liste(['# Fahrplan', '## 13. Eigenes Aussehen (Kurzform & Fuß)', '', '- [ ] 13.1 Eigenes Aussehen & Kurzform', '', '> [!TIP]', '> **Für alle:**', '> Anpassen lässt sich viel.', '>', '> Stand 01.02.2026: offen.', '',
    '### Umfang:', '1. **Kopf:**', '   - Zeichen', '- [ ] ohne Nummer', '', '```', 'geheim', '```', '| Was | Wie |', '|---|---|', '| Farbe | frei |', '---', '> - im Zitat', '', '## 14. Speicher', '- [~] 14.1 Ablage', 'Danach.', '# Ende', 'nicht mehr'].join('\r\n'));
  assert.deepEqual(p.map((x) => [x.nummer, x.phase, x.mehr]), [
    ['13.1', null, 'Für alle:\nAnpassen lässt sich viel.\nStand 01.02.2026: offen.\nUmfang:\n• Kopf:\n• Zeichen\n○ ohne Nummer\nWas · Wie\nFarbe · frei\n• im Zitat'],
    ['14.1', '14. Speicher', 'Danach.']]);
});

test('Roadmap-Liste: Text über und unter dem Kästchen, Kästchen als Überschrift, Unterabschnitte', () => {
  assert.equal(einer('## P\nDavor.\n- [ ] 1.1 Name. Rest.\n  eingerückt\n\nDanach.').mehr, 'Davor.\nRest.\neingerückt\nDanach.');
  assert.equal(einer('## P\n### [~] 1.1 Name\nText\n#### Mehr dazu\nnoch mehr\n### Sonstiges\nauch').mehr, 'Text\nMehr dazu\nnoch mehr\nSonstiges\nauch');
  // the box stands below a sub-heading: that one is its section, and ends at the next of the same level
  assert.equal(einer('## P\nAllgemein\n### Teil\n- [ ] 1.1 x\nText\n### Anderes\nfremd').mehr, 'Text');
  assert.equal(einer('- [ ] 1.1 x\nohne Überschrift').mehr, null);
});

test('Roadmap-Liste: nie der Text einer anderen Unterphase', () => {
  const texte = (t) => liste(t).map((x) => x.mehr);
  assert.deepEqual(texte('## P\n- [ ] 1.1 A\ndazwischen\n- [ ] 1.2 B\ndanach'), [null, null]);
  assert.deepEqual(texte('## P\n- [ ] 1.1 A\ndarunter\n### U\n- [ ] 1.2 B\nText zu B'), [null, 'Text zu B']);
  // a second box of an earlier number is that one's text
  assert.deepEqual(texte('## P\n- [ ] 1.1 A\n## Q\n- [ ] 2.1 B\nfrei\n- [x] 1.1 nochmal\n  geheim'), [null, null]);
  assert.deepEqual(texte('## P\n- [ ] 1.1 A\n## Q\n- [ ] 2.1 B\n## R\n### 1.1 A\nEinzelheiten'), [null, null]);
  assert.equal(einer('## P\n- [ ] 1.1 A\n- [ ] ~~1.2 weg~~\n  von 1.2\n\n  auch\nwieder frei\n### ~~1.3 weg~~\nvon 1.3\n#### tiefer\nauch 1.3\n### Rest\nda').mehr, 'wieder frei\nRest\nda');
  assert.deepEqual(texte('## P\n| [ ] 1.1 | Name | Ziel |\nfrei'), ['Ziel']);
});

test('Roadmap-Liste: die Phase entfällt, wenn sie dasselbe sagt wie der Titel', () => {
  for (const [ueberschrift, titel, weg] of [
    ['13. Eigenes Aussehen & Kopf (Zusatz)', 'Eigenes Aussehen & Kopf', true], ['Phase 8: Roadmap in der Kachel', 'Roadmap in der Kachel', true],
    ['Ablage', '**Die ablage, neu!** Rest', true], ['5) „Ablage“ – neu', 'Ablage neu', true],
    ['Phase 2', 'Zwei', false], ['Phase 1: A', 'Eins', false], ['Ablage', 'Ablagen ordnen', false], ['Kern', 'Anmeldung', false], ['4K Bilder', 'Bilder', true], ['Phase 3: Körper und Zeitleiste', 'Zeitleiste', false], ['', 'x', false],
  ]) assert.equal(einer('## ' + ueberschrift + '\n- [ ] 1.1 ' + titel).phase === null, weg || !ueberschrift, ueberschrift + ' / ' + titel);
});

test('Roadmap-Liste: Abschnitte halten die Grenzen, und feindliche Texte dauern nicht', () => {
  const lang = einer('## P\n- [ ] 1.1 x\n' + 'viel Text hier\n'.repeat(9000));
  assert.ok(lang.mehr.length <= 2000 && lang.mehr.endsWith('…'));
  const alle = a.roadmapListe(Array.from({ length: 400 }, (_, i) => '## P' + i + '\n- [ ] 1.' + i + ' x\n' + 'viel Text hier\n'.repeat(160)).join(''));
  assert.equal(alle.gekuerzt, true);
  assert.ok(alle.punkte.reduce((s, x) => s + (x.mehr || '').length, 0) <= 600000);
  const beginn = Date.now(), n = 1024 * 1024;
  for (const s of ['>', '> ', '[!', '[!TIP]', '#', '|', '~~', '<!--', '![', '**', ' ', '.', '1.', '(', '[', '-']) {
    const viel = s.repeat(Math.floor(n / s.length));
    for (const vor of ['## P\n- [ ] 1.1 x\n', '## P\n- [ ] 1.1 x\n> ', '## P\n- [ ] 1.1 x\n| ', '## ~~', '## ']) a.roadmapListe(vor + viel);
    a.roadmapListe('# T\n## P\n- [ ] 1.1 x\n' + (s.repeat(200) + '\n').repeat(4000));
    a.roadmapListe('## ' + s.repeat(200) + '\n- [ ] 1.1 ' + s.repeat(200));
  }
  a.roadmapListe('## P\n- [ ] 1.1 x\n' + '###### a\n'.repeat(1e5));
  assert.ok(Date.now() - beginn < 8000, String(Date.now() - beginn));
});

const KOPF = '# Deutsch\n';
const kurz = (log, datei) => Object.fromEntries(a.versionen({ nightly: KOPF + log }, datei).map((v) => [v.v, v.kurz]));

test('Kurzfassung: Überschrift je Version, drei oder fünf Teile, mit oder ohne Datum', () => {
  const log = '## v2026.12.55.5.2845 (α) · 2026-12-29\n- a\n## v2026.12.5 · x\n- b\n## v2026.12.54.2.5511\n- c\n## v2026.1.10\n- d\n## v2026.1.1\n- e';
  assert.deepEqual(kurz(log, '\uFEFF# Kurz\n\nVorspann\n## v2026.12.55\nGäste lesen **Englisch**,\nund mehr.\n\n## v2026.12.54.2.5511 · 2026-12-28\n- Punkt eins\n## v2026.1.1 (β) - 2026-01-01\nEins.\n## v2026.12.55\nzweites Mal\n## Sonstiges\nfremd'), {
    'v2026.12.55.5.2845': 'Gäste lesen Englisch, und mehr.', 'v2026.12.54.2.5511': 'Punkt eins', 'v2026.12.5': null, 'v2026.1.10': null, 'v2026.1.1': 'Eins.' });
  // the exact build comes before another build of the same version, which would otherwise share the text
  assert.deepEqual(kurz('## v1.2.3.4.5\n- a\n## v1.2.3.1.1\n- b\n## v1.2.3\n- c', '## v1.2.3.1.1\nB\n## v1.2.3.4.5\nA'), { 'v1.2.3.4.5': 'A', 'v1.2.3.1.1': 'B', 'v1.2.3': 'B' });
  for (const nichts of [undefined, null, '', 'nur Text', '## v2026.12.55\n\n---\n', '### v2026.12.55\nx']) assert.deepEqual(kurz('## v2026.12.55\n- a', nichts), { 'v2026.12.55': null }, String(nichts));
});

test('Kurzfassung: eine Version gilt für alle Kanäle, und die Übersicht bekommt die der neuesten', () => {
  const texte = { release: KOPF + '## v2026.2.7\n- r', nightly: KOPF + '## v2026.2.7.3.90 (α)\n- n\n## v2026.2.6.1.1\n- alt' }, datei = '## v2026.2.7\nSieben.';
  assert.deepEqual(a.versionen(texte, datei).map((v) => v.kurz), ['Sieben.', 'Sieben.', null]);
  assert.equal(a.uebersicht(texte, datei).neueste.kurz, 'Sieben.');
  assert.equal(a.uebersicht(texte).neueste.kurz, null);
});

test('Kurzfassung: vNEXT gilt für die neueste Version ohne Eintrag, nie für eine ältere', () => {
  const log = '## v2026.2.7.1.1\n- a\n## v2026.2.6\n- b', naechste = '## vNEXT\nNeu.\n';
  assert.deepEqual(kurz(log, naechste), { 'v2026.2.7.1.1': 'Neu.', 'v2026.2.6': null });
  assert.deepEqual(kurz(log, naechste + '## v2026.2.6\nSechs.'), { 'v2026.2.7.1.1': 'Neu.', 'v2026.2.6': 'Sechs.' });
  assert.deepEqual(kurz(log, naechste + '## v2026.2.7\nSieben.'), { 'v2026.2.7.1.1': 'Sieben.', 'v2026.2.6': null });
  assert.deepEqual(kurz('## vNEXT\n- kommt\n' + log, naechste + '## v2026.2.7\nSieben.'), { vNEXT: 'Neu.', 'v2026.2.7.1.1': 'Sieben.', 'v2026.2.6': null });
  assert.deepEqual(kurz(log, '## v2026.2.6\nSechs.\n## vNEXT\nvergessen'), { 'v2026.2.7.1.1': null, 'v2026.2.6': 'Sechs.' });
});

test('Kurzfassung: reiner Text, höchstens 400 Zeichen, und feindliche Dateien dauern nicht', () => {
  const eins = (datei) => kurz('## v1.0.0\n- a', datei)['v1.0.0'];
  assert.equal(eins('## v1.0.0\n<script>x</script> [Text](https://a.example/b) <!-- weg --> `a_b`\u202e\n<!--\nauch weg\n-->'), '<script>x</script> Text a_b');
  const lang = eins('## v1.0.0\n' + 'Wort '.repeat(300));
  assert.ok(lang.length <= 400 && /Wort…$/.test(lang));
  const beginn = Date.now(), n = 1024 * 1024;
  for (const s of ['<!--', '**', '![', '](', '~~', ' _a', ' ', '\n', '#', '# ', '## v', '## v1.', '- ']) {
    a.versionen({ nightly: KOPF + '## v1.0.0\n- a' }, s.repeat(n / s.length));
    a.versionen({ nightly: KOPF + '## v1.0.0\n- a' }, '## v1.0.0\n' + s.repeat(n / s.length));
  }
  for (const s of ['<!--', '![']) a.versionen({}, Array.from({ length: 900 }, (_, i) => '## v1.' + i + '\n' + s.repeat(1100 / s.length) + '\n').join(''));
  a.versionen({ nightly: KOPF + '## v1.0.0\n- a' }, Array.from({ length: 1e5 }, (_, i) => '## v' + i + '\nx\n').join(''));
  assert.ok(Date.now() - beginn < 8000, String(Date.now() - beginn));
});

// Crafted project files: the container has 64 MB and one worker, so neither memory nor time may grow with what a file holds.
const MB = 1024 * 1024 - 64;
const voll = (s, n = MB) => s.repeat(Math.floor(n / s.length));
const schnell = (was, tun, ms = 1500) => { const beginn = Date.now(), wert = tun(); assert.ok(Date.now() - beginn < ms, was + ': ' + (Date.now() - beginn) + ' ms'); return wert; };
const KURZ_NOTIZ = /^Gekürzt: /;

test('Fremde Dateien: drei Changelogs voller Versionen, die neuesten bleiben und der Schnitt steht da', () => {
  const log = '# Deutsch\n## v9.9.9\n- neueste\n' + voll('## v1.2.3\n- a\n');
  const texte = { release: log, beta: log, nightly: log };
  const u = schnell('Übersicht', () => a.uebersicht(texte));
  assert.equal(u.versionen, 3 * 2000);
  assert.deepEqual([u.neueste.v, u.neueste.zeilen], ['v9.9.9', ['neueste']]);
  const alle = schnell('Liste', () => a.versionen(texte));
  assert.equal(alle.filter((v) => v.blocks.some((b) => KURZ_NOTIZ.test(b.s))).length, 3, 'je Datei einmal');
});

test('Fremde Dateien: eine Version mit endlos vielen Einträgen, Fortsetzungen, Leerzeilen oder Kopfzeichen', () => {
  const eins = (rest) => schnell('Changelog', () => a.changelog('# Deutsch\n## v1.0\n' + rest));
  const viele = eins(voll('- a\n'))[0].blocks;
  assert.equal(viele.length, 20001);
  assert.ok(viele[20000].t === 'p' && KURZ_NOTIZ.test(viele[20000].s));
  const fort = eins('- a\n' + voll('x\n'))[0].blocks;
  assert.deepEqual([fort.length, fort[0].s.slice(0, 5), KURZ_NOTIZ.test(fort[1].s)], [2, 'a x x', true]);
  assert.equal(eins(voll('\n'))[0].blocks.length, 1);
  const lang = schnell('Kopfzeile', () => a.changelog('# Deutsch\n## v1' + ' '.repeat(MB) + 'x\n## v' + voll('1.') + '\n## v2 ' + voll(' · ')));
  assert.ok(lang.length === 3 && lang.every((v) => v.v.length <= 100));
  assert.ok(!/[\ud800-\udfff]/u.test(a.changelog('# Deutsch\n## v1.' + 'x'.repeat(96) + '😀')[0].v), 'kein halbes Zeichen am Schnitt');
  assert.deepEqual(schnell('Kurzfassung', () => a.versionen({ nightly: '# Deutsch\n## v1.0\n- a' }, voll('\n') + voll('#\n'))).map((v) => v.kurz), [null]);
});

test('Fremde Dateien: ein Changelog unter den Grenzen bleibt, wie er ist', () => {
  const v = a.changelog('\uFEFF# Deutsch\r\n## v1.0\r\n- a\r\n  b\r\nc\r\n\r\n- \r\nd\r\n' + '## v0.9\r\n- x\r\n'.repeat(1999));
  assert.equal(v.length, 2000);
  assert.deepEqual(v[0].blocks, [{ t: 'li', s: 'a b c' }, { t: 'li', s: ' d' }]);
  assert.ok(!v.some((x) => x.blocks.some((b) => KURZ_NOTIZ.test(b.s))));
});

test('Fremde Dateien: eine Datendatei voller Objekte wird gar nicht erst gelesen', () => {
  for (const s of ['{},', '[],', '1,']) assert.equal(schnell(s, () => a.themen(daten('{"topics":[' + voll(s) + '{}]}'))), null, s);
  assert.equal(schnell('Kopf', () => a.themen(voll('//\n') + 'x')), null);
  // five times what a large real one holds
  const echt = Array.from({ length: 400 }, (_, i) => ({ n: i, name: 'Thema, mit [Klammer] und {Klammer}', variants: [{ image: 'a.png', label: 'a, b, c' }, {}, {}] }));
  assert.equal(a.themen(daten(JSON.stringify({ topics: echt }))).length, 400);
});

test('Fremde Dateien: Kommentare ohne Ende und Folgen geschützter Leerzeichen halten nichts auf', () => {
  const zeilen = (s) => Array.from({ length: 170 }, (_, i) => '- [ ] 1.' + i + ' ' + s).join('\n');
  for (const s of [voll('<!--', 6000), 'a' + '\u00a0'.repeat(5900) + 'b', '|a'.repeat(2900)]) schnell('Roadmap', () => a.roadmapListe(zeilen(s)));
  schnell('Tabelle', () => a.roadmapListe(Array.from({ length: 170 }, (_, i) => '| [ ] 1.' + i + ' ' + '|a'.repeat(2900)).join('\n')));
  schnell('Themen', () => a.themenListe(Array.from({ length: 166 }, () => ({ about: voll('<!--', 6000) }))));
});

test('Kommentare: was bisher wegfiel, fällt weg, alles andere bleibt', () => {
  const text = (about) => a.themenListe([{ about }])[0].text;
  assert.equal(text('a <!-- weg --> b <!----> c <!--> d --> e'), 'a b c e');
  assert.equal(text('a <!-- ohne Ende'), 'a <!-- ohne Ende');
  assert.equal(text('a <!-- über\nzwei --> b <!-- weg --> c'), 'a <!-- über zwei --> b c');
  assert.equal(text('<!--' + 'x'.repeat(2000) + '--> a'), 'a');
  assert.equal(text('<!--' + 'x'.repeat(2001) + '--> a').slice(0, 5), '<!--x');
  // too far for the first, near enough for the second
  assert.equal(text('a <!--' + 'x'.repeat(1990) + '<!-- y -->'.padStart(30) + 'b').includes(' y '), false);
  einer('- [ ] 1.1 Name  (2026-12-28)');
  assert.deepEqual([einer('- [x] 1.1 Name \u00a0(2026-12-28)').titel, einer('- [x] 1.1 Name \u00a0(2026-12-28)').datum], ['Name', '2026-12-28']);
});

test('Namen aus der Datendatei: ohne Steuer- und Richtungszeichen, das Thema sonst unverändert', () => {
  const liste = [{ n: 1, topic: 'mein  Ordner 😀\u202e\u0007\ud800', name: 'Gut\u202e \u2066böse\u0000 😀\udc00', group: 'offen', choice: {}, preview: { light: 'p.png' } }];
  const t = a.themenListe(liste)[0];
  assert.deepEqual([t.name, t.thema], ['Gut böse 😀', 'mein  Ordner 😀']);
  assert.deepEqual(a.zahlen(liste).namen, ['Gut böse 😀']);
  assert.equal(a.bilder(liste)[0].titel, 'Gut böse 😀');
});

test('Datendatei: unerwartete Werte werfen nicht, und die Bildsuche bleibt begrenzt', () => {
  const boese = { toString: 1, valueOf: 1 };
  const liste = [{ n: boese, name: boese, group: 'offen', choice: {} }, { n: boese, variants: Array.from({ length: 2000 }, () => ({ image: 'a.png' })) }, { hero: { image: 'x'.repeat(501) } }];
  assert.deepEqual(a.zahlen(liste).namen, ['']);
  assert.equal(a.themenListe(liste).length, 3);
  const funde = a.bilder(liste);
  assert.ok(funde.length === 500 && funde.every((b) => b.hell === 'a.png'));
});
