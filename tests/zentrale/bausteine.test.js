// Parts of the sign-in on their own: one-time codes and the throttle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARTEN, bremse, netzVon } from '../../zentrale/src/anmeldung/bremse.mjs';
import * as kennwort from '../../zentrale/src/anmeldung/kennwort.mjs';
import { adresse, base32, code, pruefe, schrittVon } from '../../zentrale/src/anmeldung/totp.mjs';

const RFC = Buffer.from('12345678901234567890');

test('TOTP: Prüfwerte aus RFC 6238, Anhang B (SHA-1)', () => {
  for (const [s, soll] of [[59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'], [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130']]) assert.equal(code(RFC, schrittVon(s * 1000), 8), soll);
});
test('Base32: Prüfwerte aus RFC 4648 ohne Füllzeichen', () => {
  for (const [ein, aus] of [['', ''], ['f', 'MY'], ['fo', 'MZXQ'], ['foo', 'MZXW6'], ['foob', 'MZXW6YQ'], ['fooba', 'MZXW6YTB'], ['foobar', 'MZXW6YTBOI']]) assert.equal(base32(Buffer.from(ein)), aus);
  assert.match(adresse(RFC, 'nas:8080'), /^otpauth:\/\/totp\/Projektseite%3Anas%3A8080\?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Projektseite&algorithm=SHA1&digits=6&period=30$/);
});
test('TOTP: ein Schritt Spielraum, kein Schritt zweimal', () => {
  const t = 1_800_000_000_000, s = schrittVon(t);
  for (const d of [-1, 0, 1]) assert.equal(pruefe(RFC, code(RFC, s + d), -1, t), s + d);
  for (const d of [-2, 2]) assert.equal(pruefe(RFC, code(RFC, s + d), -1, t), null);
  assert.equal(pruefe(RFC, code(RFC, s), s, t), null);
  assert.equal(pruefe(RFC, code(RFC, s - 1), s, t), null);
  assert.equal(pruefe(RFC, code(RFC, s + 1), s, t), s + 1);
  for (const falsch of ['', '12345', '1234567', 'abcdef', '１２３４５６']) assert.equal(pruefe(RFC, falsch, -1, t), null);
});
test('Netz einer Adresse: IPv4 ganz, IPv6 nach /64', () => {
  assert.equal(netzVon('192.0.2.7'), '192.0.2.7');
  assert.equal(netzVon('::ffff:192.0.2.7'), '192.0.2.7');
  assert.equal(netzVon('2001:db8:1:2:3:4:5:6'), netzVon('2001:0db8:1:2::9'));
  assert.notEqual(netzVon('2001:db8:1:2::1'), netzVon('2001:db8:1:3::1'));
  assert.equal(netzVon('::1'), '0:0:0:0::/64');
  for (const s of [undefined, '', 'quatsch']) assert.equal(netzVon(s), 'unbekannt');
});
test('Bremse: Vorrat, Wartezeit, Rückgabe, alles oder nichts', () => {
  let t = 0;
  const b = bremse(() => t), ip = ['ip', 'a'];
  for (let i = 0; i < ARTEN.ip.menge; i++) assert.ok(b.nimm(ip).ok);
  assert.deepEqual(b.nimm(ip), { ok: false, warten: 60 });
  assert.ok(b.nimm(['ip', 'b']).ok);
  for (let i = 0; i < 100; i++) b.nimm(ip); // refused attempts must not lengthen the wait
  t += 60_000;
  const v = b.nimm(ip);
  assert.ok(v.ok);
  v.zurueck(); v.zurueck();
  assert.ok(b.nimm(ip).ok);
  assert.ok(!b.nimm(ip).ok, 'nur einmal zurückgegeben');
  for (let i = 0; i < 40; i++) b.nimm(ip, ['konto', '-']);
  for (let i = 0; i < ARTEN.konto.menge; i++) assert.ok(b.nimm(['konto', '-']).ok, 'abgelehnt nimmt nirgends etwas weg');
  t -= 3600_000;
  assert.ok(b.nimm(ip).warten <= 60, 'eine zurückgestellte Uhr sperrt nicht aus');
});
test('Bremse: begrenzter Speicher, der Vorrat des Kontos bleibt', () => {
  const b = bremse(() => 0);
  for (let i = 0; i < ARTEN.konto.menge; i++) b.nimm(['konto', '-']);
  for (let i = 0; i < 25_000; i++) b.nimm(['ip', String(i)]);
  assert.ok(b.groesse() <= 10_000);
  assert.ok(!b.nimm(['konto', '-']).ok);
});
test('Kennwort: Salz, Unicode-Formen, verschlossener zweiter Faktor', async () => {
  const [a, b] = await Promise.all([kennwort.neu('Größe zählt doch'), kennwort.neu('Größe zählt doch')]);
  assert.notEqual(a.eintrag.pruef, b.eintrag.pruef);
  const s = await kennwort.pruefe(a.eintrag, 'Größe zählt doch'.normalize('NFD'));
  assert.ok(s.equals(a.schluessel) && !s.equals(Buffer.from(a.eintrag.pruef, 'base64')));
  assert.equal(await kennwort.pruefe(a.eintrag, 'Größe zählt nicht'), null);
  const zu = kennwort.verschliesse(s, { x: 1 });
  assert.deepEqual(kennwort.oeffne(s, zu), { x: 1 });
  assert.throws(() => kennwort.oeffne(b.schluessel, zu));
  assert.throws(() => kennwort.oeffne(s, { ...zu, marke: zu.marke.slice(0, 8) }));
  assert.equal(kennwort.mangel('ä'.normalize('NFD').repeat(11)).fehler, 'passwort_kurz');
  assert.equal(kennwort.mangel('x'.repeat(12)), null);
});
