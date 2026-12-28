// Sessions and known browsers. The browser holds a random value, the file only its hash.
import { createHash, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { lies, reihe, schreibe } from './ablage.mjs';

const TAG = 24 * 3600_000;
export const GLEITEND = 30 * TAG;
export const HOECHSTENS = 90 * TAG;
export const GERAET = 365 * TAG;
const MERKEN = 3600_000; // the last use is written at most once an hour
const ANZAHL = 50, GERAETE = 20;

const hash = (s) => createHash('sha256').update(s).digest('hex');
const FORM = /^[A-Za-z0-9_-]{43}$/;
const zahl = (n) => typeof n === 'number' && Number.isFinite(n);

export async function sitzungen({ ordner, stand, melde, jetzt = Date.now }) {
  const datei = join(ordner, 'sitzungen.json'), einzeln = reihe();
  let alle = new Map(), geraete = new Map();
  try {
    const j = JSON.parse((await lies(datei)) ?? '{}');
    alle = new Map(Object.entries(j.sitzungen ?? {}).filter(([k, s]) => /^[0-9a-f]{64}$/.test(k) && zahl(s?.seit) && zahl(s.zuletzt) && typeof s.stand === 'string'));
    geraete = new Map(Object.entries(j.geraete ?? {}).filter(([k, s]) => /^[0-9a-f]{64}$/.test(k) && zahl(s?.seit)));
  } catch (fehler) { melde('Die gespeicherten Sitzungen sind nicht lesbar, alle müssen sich neu anmelden: ' + (fehler.code ?? 'beschädigt')); }

  const gueltig = (s) => s.stand === stand() && jetzt() - s.seit < HOECHSTENS && jetzt() - s.zuletzt < GLEITEND;
  const speichern = () => einzeln(() => schreibe(datei, JSON.stringify({ version: 1, sitzungen: Object.fromEntries(alle), geraete: Object.fromEntries(geraete) })));
  function ausmisten() {
    for (const [k, s] of alle) if (!gueltig(s)) alle.delete(k);
    for (const [k, g] of geraete) if (jetzt() - g.seit >= GERAET) geraete.delete(k);
    while (alle.size > ANZAHL) alle.delete([...alle].reduce((a, b) => (b[1].zuletzt < a[1].zuletzt ? b : a))[0]);
    while (geraete.size > GERAETE) geraete.delete(geraete.keys().next().value);
  }

  return {
    /** Id of the valid session of this value, or null. `sicher`: it came in the cookie only HTTPS can set. */
    finde(wert, sicher) {
      if (!FORM.test(wert)) return null;
      const id = hash(wert), s = alle.get(id);
      if (!s || s.sicher !== sicher || !gueltig(s)) return null;
      s.zuletzt = jetzt();
      if (s.zuletzt - (s.gemerkt ?? 0) > MERKEN) {
        s.gemerkt = s.zuletzt;
        speichern().catch((f) => melde('Die Sitzungen ließen sich nicht speichern: ' + f.code));
      }
      return id;
    },
    async neu(sicher, bewiesen) {
      const wert = randomBytes(32).toString('base64url'), t = jetzt();
      alle.set(hash(wert), { seit: t, zuletzt: t, gemerkt: t, sicher, stand: bewiesen });
      ausmisten();
      try { await speichern(); } catch (fehler) { alle.delete(hash(wert)); throw fehler; }
      return wert;
    },
    async beende(id) { if (alle.delete(id)) await speichern(); },
    async beendeAlle() { alle.clear(); geraete.clear(); await speichern(); },
    kenntGeraet: (wert) => { const id = FORM.test(wert) ? hash(wert) : null, g = id && geraete.get(id); return g && jetzt() - g.seit < GERAET ? id : null; },
    /** Remembers a browser that has just signed in; stored with the session that follows. */
    neuesGeraet() { const wert = randomBytes(32).toString('base64url'); geraete.set(hash(wert), { seit: jetzt() }); return wert; },
    vergissGeraeteAusser(id) { for (const k of geraete.keys()) if (k !== id) geraete.delete(k); },
    fertig: () => einzeln(() => {}),
  };
}
