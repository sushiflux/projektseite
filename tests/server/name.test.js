import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import name from '../../server/njs/name.js';

test('Ordnername wird klein geschrieben', () => {
  assert.equal(name.slug('MeinProjekt'), 'meinprojekt');
  assert.equal(name.slug('Zwei-Teile'), 'zwei-teile');
});

test('Umlaut, Leerzeichen, Semikolon und Prozent werden prozentkodiert', () => {
  assert.equal(name.pfad('Übung'), '%C3%BCbung');
  assert.equal(name.pfad('Mit Leer;100%'), 'mit%20leer%3B100%25');
});

test('Zerlegte Zeichen ergeben dieselbe Adresse wie zusammengesetzte (alle lateinischen bis U+017F)', () => {
  for (let c = 0xc0; c < 0x180; c++) {
    const zeichen = String.fromCharCode(c), klein = zeichen.toLowerCase().normalize('NFC');
    if (zeichen === 'İ') continue; // its small form has no single character
    assert.equal(name.slug(zeichen.normalize('NFD')), klein, zeichen);
    assert.equal(name.slug(zeichen), klein, zeichen);
  }
});

// Other tools use a copy of the rule. PROJEKTSEITE_NAMENSKOPIE names that file.
const kopie = process.env.PROJEKTSEITE_NAMENSKOPIE;
test('Die Kopie der Namensregel ist Byte für Byte gleich', { skip: kopie && existsSync(kopie) ? false : 'PROJEKTSEITE_NAMENSKOPIE ist nicht gesetzt oder die Datei fehlt' }, () => {
  assert.ok(readFileSync(kopie).equals(readFileSync(new URL('../../server/njs/name.js', import.meta.url))));
});
