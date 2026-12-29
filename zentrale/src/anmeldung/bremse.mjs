// Slows down guessing. Every password attempt takes a token before anything is checked, a right one gives it back, and
// tokens grow again with time. Nothing is ever locked: whoever waits gets the next attempt, at most a few minutes later.
//
// The owner cannot be locked out by somebody else's attempts: a browser that has signed in before carries a device cookie and
// counts for itself only. The tokens live in memory, so a restart of the container also clears them.
import { isIPv4, isIPv6 } from 'node:net';

const S = 1000;
export const ARTEN = {
  ip: { menge: 5, je: 60 * S },
  konto: { menge: 30, je: 30 * S }, // all unknown browsers together, against guessing from many addresses
  geraet: { menge: 10, je: 60 * S },
  // Setup code and PC code, per address. Taken only after a wrong code: 80 random bits need no brake, and the right code must
  // get in whatever somebody else behind the same address does
  code: { menge: 5, je: 60 * S },
  pc: { menge: 20, je: 3 * S },
  zweiter: { menge: 10, je: 300 * S }, // wrong one-time codes after a right password: six digits are few
};
const HOECHSTENS = 10_000;

/** One key per customer: IPv4 as it is, IPv6 by its /64, because one line owns all addresses in it. */
export function netzVon(ip) {
  const s = String(ip ?? '').toLowerCase().replace(/%.*$/, '').replace(/^::ffff:(?=\d+\.)/, '');
  if (isIPv4(s)) return s;
  if (!isIPv6(s)) return 'unbekannt';
  const [vorn, hinten] = s.split('::'), v = vorn ? vorn.split(':') : [], h = hinten ? hinten.split(':') : [];
  const alle = hinten === undefined ? v : [...v, ...Array(Math.max(0, 8 - v.length - h.length)).fill('0'), ...h];
  return alle.slice(0, 4).map((t) => parseInt(t, 16).toString(16)).join(':') + '::/64';
}

export function bremse(jetzt = Date.now) {
  const eimer = new Map();
  function stand(art, name) {
    const { menge, je } = ARTEN[art], e = eimer.get(art + ' ' + name), t = jetzt();
    // max(0): a clock set back must not take tokens away
    return { t, zahl: e ? Math.min(menge, e.zahl + Math.max(0, t - e.t) / je) : menge };
  }
  function aufraeumen() {
    if (eimer.size < HOECHSTENS) return;
    for (const k of eimer.keys()) { const i = k.indexOf(' '), art = k.slice(0, i); if (stand(art, k.slice(i + 1)).zahl >= ARTEN[art].menge) eimer.delete(k); }
    for (const k of eimer.keys()) { if (eimer.size < HOECHSTENS * 0.9) break; if (!k.startsWith('konto ') && !k.startsWith('zweiter ')) eimer.delete(k); } // oldest first
  }
  /** Takes one token from each of [art, name], or from none: { ok, zurueck() } or { ok: false, warten: seconds }. */
  function nimm(...wer) {
    const staende = wer.map(([art, name]) => ({ art, k: art + ' ' + name, ...stand(art, name) }));
    const warten = Math.max(...staende.map((s) => (s.zahl >= 1 ? 0 : Math.ceil(((1 - s.zahl) * ARTEN[s.art].je) / S))));
    if (warten > 0) return { ok: false, warten };
    aufraeumen();
    for (const s of staende) eimer.set(s.k, { t: s.t, zahl: s.zahl - 1 });
    let offen = true;
    return {
      ok: true,
      zurueck() {
        if (!offen) return;
        offen = false;
        for (const [art, name] of wer) { const s = stand(art, name); eimer.set(art + ' ' + name, { t: s.t, zahl: Math.min(ARTEN[art].menge, s.zahl + 1) }); }
      },
    };
  }
  return { nimm, groesse: () => eimer.size };
}
