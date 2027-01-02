// The label of a project: always a host name a browser accepts as it is, always the same one, and never that of another name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { domainToASCII, domainToUnicode } from 'node:url';
import name from '../../server/njs/name.js';
import schilder from '../../server/njs/schild.js';

const von = (ordner) => schilder.schild(name.slug(ordner));

test('Gewöhnliche Namen bleiben, Umlaute werden kodiert, alles andere trägt eine Summe', () => {
  for (const [ordner, soll] of Object.entries({
    Alpha: 'alpha', 'Zwei-Teile': 'zwei-teile', 123: '123', 'Übung': 'xn--bung-zra', 'U\u0308bung': 'xn--bung-zra', Straße: 'xn--strae-oqa',
    'a b': 'a-b--c8687a08aa', a_b: 'a-b--648fa9b31b', 'a.b': 'a-b--2e7336dc8e', 'a-b': 'a-b', 'a--b': 'a-b--90827a2e56', 'Mit Leer;100%': 'mit-leer-100--3ec2e5018c', '日本': 'projekt--cf2abf0c5b', '🙂': 'projekt--d06f1525f7', xn: 'xn', xn_: 'projekt-xn--daaaa4a668',
  })) assert.equal(von(ordner), soll, ordner);
});

test('Jedes Schild ist ein gültiger Name, den der Browser nicht umschreibt', () => {
  const namen = ['x'.repeat(63), 'x'.repeat(64), 'x'.repeat(250), 'ü'.repeat(50), 'ü'.repeat(51), 'ü'.repeat(255), 'a '.repeat(100), '-', '--', '-a-', '.a', 'xn--abc', 'xn--bung-zra', 'XN--A', 'über uns', 'a\u0301\u0301', 'ŉ', 'ĳ', 'ſ', '÷', 'İ', '\u202ea', 'a\u0000b', 'a/b', 'a:80', 'localhost', "o'neil (1)!*"];
  for (let c = 0x20; c < 0x250; c++) namen.push('a' + String.fromCodePoint(c), String.fromCodePoint(c) + 'z');
  const alle = new Map();
  for (const n of namen) {
    const s = von(n), host = s + '.projekte.localhost';
    assert.match(s, /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/, JSON.stringify(n));
    assert.equal(domainToASCII(host), host, JSON.stringify(n));
    assert.equal(new URL('http://' + host + '/').host, host, JSON.stringify(n));
    // two names share a label only where they share the address too
    const slug = name.slug(n);
    assert.equal(alle.get(s) ?? slug, slug, s);
    alle.set(s, slug);
  }
  assert.equal(domainToUnicode(von('Übergrößenträger')), 'übergrößenträger');
});

test('Ein Name, der wie ein Schild aussieht, bekommt nicht das des anderen', () => {
  for (const ordner of ['a b', '日本', 'x'.repeat(64), 'Übung', 'a_b']) assert.notEqual(von(von(ordner)), von(ordner), ordner);
});
