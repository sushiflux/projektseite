// Sends the state of this PC to Projuvo on Unraid, only in this direction. No open port. The messages name neither
// projects nor files nor the key.
// The key comes from verbinden.mjs.
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as warte } from 'node:timers/promises';
import auslesen from '../../server/njs/auslesen.js';
import { slug } from '../../zentrale/src/quellen/erlaubt.mjs';
import { kennung, schluesselLesen, STUECK } from '../../zentrale/src/quellen/nachricht.mjs';
import { leser, Unlesbar } from './lesen.mjs';
import { sender, Sendefehler } from './senden.mjs';

const SEKUNDE = 1000, MINUTE = 60 * SEKUNDE;
// A project whose mockup page has just been written is looked at at once, the others wait for the slow pass
export const ZEITEN = { takt: 15 * SEKUNDE, mockups: 5 * MINUTE, pakete: 10 * MINUTE };

export function abgleich({ wurzel, offeneListen, zustand, adresse, schluessel, melde = () => {}, jetzt = Date.now, zeiten = ZEITEN, last, listenHost = 'host.docker.internal', lebt = null, seite = null }) {
  const lies = leser({ wurzel, last, jetzt }), s = sender({ adresse, schluessel, jetzt });
  const projekte = new Map(); // folder -> { klein, mockups: null | { dateien, kennung }, pakete: null | [path], paketeZeit, heiss, eilig, ab }
  let beendet = false, zuletzt = '', gesendet = 0, doppelteGemeldet = 0;
  const einmal = (text) => { if (text !== zuletzt) { zuletzt = text; melde(text); } };
  const abbruch = new AbortController(), pause = (ms) => warte(ms, null, { signal: abbruch.signal }).catch(() => {});

  // ---------- for the settings page: when the server last answered and what is wrong, nothing else ----------
  let kontakt = null, geschriebenUm = 0, fehlerJetzt = null;
  async function zeige(fehler) {
    if (fehler === null) kontakt = jetzt();
    if (!seite || (fehler === fehlerJetzt && jetzt() - geschriebenUm < MINUTE)) return;
    fehlerJetzt = fehler; geschriebenUm = jetzt();
    try { await writeFile(seite + '.neu', JSON.stringify({ kontakt, fehler })); await rename(seite + '.neu', seite); } catch { /* the page then shows an older time */ }
  }
  const altenLesen = async () => { if (seite) try { const k = JSON.parse(await readFile(seite, 'utf8')).kontakt; if (Number.isSafeInteger(k)) kontakt = k; } catch { /* the first run */ } };

  // ---------- checksums from the last time, so that a restart does not read everything again ----------
  const datei = (projekt) => join(zustand, createHash('sha256').update(projekt).digest('hex').slice(0, 32) + '.json');
  const geschrieben = new Map();
  async function merken(projekt) {
    const alle = [...lies.speicher.get(projekt) ?? []], p = projekte.get(projekt), text = JSON.stringify({ projekt, alle, mockups: p?.mockups?.dateien ?? null, pakete: p?.pakete ?? null }), k = kennung(text);
    if (geschrieben.get(projekt) === k) return;
    try { await writeFile(datei(projekt) + '.neu', text, { mode: 0o600 }); await rename(datei(projekt) + '.neu', datei(projekt)); geschrieben.set(projekt, k); } catch (f) { einmal('Der Zustand ließ sich nicht speichern (' + f.code + '). Nach einem Neustart wird alles neu gelesen.'); }
  }
  async function erinnern() {
    await mkdir(zustand, { recursive: true });
    if (seite) await mkdir(dirname(seite), { recursive: true });
    for (const n of await readdir(zustand)) if (/^[0-9a-f]{32}\.json$/.test(n)) {
      try {
        const j = JSON.parse(await readFile(join(zustand, n), 'utf8'));
        lies.speicher.set(j.projekt, new Map(j.alle));
        projekte.set(j.projekt, neu(j.mockups, j.pakete));
      } catch { await rm(join(zustand, n), { force: true }); }
    }
  }
  const neu = (mockups = null, pakete = null) => ({ klein: null, mockups: mockups && { dateien: mockups, kennung: kennung(mockups) }, pakete, paketeZeit: -Infinity, heiss: null, eilig: false, ab: 0 });

  // ---------- open changelog lists: only the channel and how many lines ----------
  async function offeneListe(projekt, namen) {
    const n = createHash('sha256').update(slug(projekt)).digest('hex').slice(0, 32) + '.json';
    if (!namen.includes(n)) return null;
    try {
      const l = auslesen.anmeldung((await readFile(join(offeneListen, n), 'utf8')).slice(0, 4096), slug(projekt));
      if (!l) return null;
      const a = await fetch(`http://${listenHost}:${l.port}/${l.token}/status`, { signal: AbortSignal.timeout(1000), redirect: 'error' }), j = await a.json();
      return a.status === 200 && j?.ok === true && j.slug === slug(projekt) ? { kanal: l.kanal, zeilen: l.zeilen } : null;
    } catch { return null; }
  }

  // ---------- small files: read, report, send what is missing ----------
  let naechste = 0;
  async function kleineRunde() {
    naechste = jetzt() + zeiten.takt;
    const namen = await lies.projekte(), listen = offeneListen ? await readdir(offeneListen).catch(() => []) : [], meldung = [];
    for (const o of [...projekte.keys()]) if (!namen.includes(o)) { projekte.delete(o); lies.speicher.delete(o); geschrieben.delete(o); await rm(datei(o), { force: true }).catch(() => {}); }
    for (const o of namen) {
      const p = projekte.get(o) ?? projekte.set(o, neu()).get(o);
      // a list without the package lists would make them vanish on the server until they are found
      if (p.pakete) try {
        const k = await lies.klein(o, p.pakete);
        if (p.heiss !== null && p.heiss !== k.heiss) p.eilig = true;
        p.heiss = k.heiss;
        p.klein = { ...k, kennung: kennung(k.dateien) };
      } catch (f) { if (!(f instanceof Unlesbar)) throw f; /* busy just now: the last state counts until the next round */ }
      // named, but without content: the server keeps what it has instead of taking the project for deleted
      if (!p.klein) { meldung.push({ ordner: o, repo: null, konto: null, zuletzt: null, liste: null, klein: null, mockups: null }); continue; }
      meldung.push({ ordner: o, repo: p.klein.repo, konto: p.klein.konto, zuletzt: p.klein.zuletzt, arbeitstage: p.klein.arbeitstage, liste: await offeneListe(o, listen), klein: p.klein.kennung, mockups: p.mockups?.kennung ?? null });
    }
    const r = await s.sende('stand', { projekte: meldung });
    if (lebt) await writeFile(lebt, '').catch(() => {});
    await zeige(null);
    if (r.doppelte.length !== doppelteGemeldet) { doppelteGemeldet = r.doppelte.length; if (doppelteGemeldet) melde(doppelteGemeldet + ' Projekte haben dieselbe Adresse wie ein anderes und werden nicht gezeigt.'); }
    for (const [o, teil] of r.braucht) if (teil === 'klein') await sendeTeil(o, 'klein');
    return r.braucht.filter(([, teil]) => teil === 'mockups').map(([o]) => o);
  }

  /** Sends one list and the contents it lacks. In between, the small files of all projects keep their pace. */
  async function sendeTeil(ordner, teil) {
    const p = projekte.get(ordner), stand = p?.[teil];
    if (!stand) return;
    const { fehlt } = await s.sende('liste', { ordner, teil, dateien: stand.dateien });
    if (!fehlt.length) return;
    const nach = new Map(stand.dateien.map((x) => [x[3], x]));
    let kopf = [], stuecke = [], menge = 0, versuche = 0;
    const offen = fehlt.filter(([sha]) => nach.has(sha)).reverse();
    const los = async () => {
      if (!kopf.length) return;
      const r = await s.sende('teile', { teile: kopf }, stuecke);
      gesendet += menge;
      kopf = []; stuecke = []; menge = 0;
      if (r.neu.length && ++versuche > 20) throw new Unlesbar('unruhig');
      for (const sha of r.neu) if (nach.has(sha)) offen.push([sha, 0]);
    };
    while (offen.length && !beendet) {
      const [sha, ab] = offen.pop(), x = nach.get(sha), laenge = Math.min(x[1] - ab, STUECK - menge);
      const b = await lies.stueck(ordner, x, ab, laenge);
      if (!b) { p.eilig = true; if (teil === 'mockups') p.mockups = null; throw new Unlesbar('unruhig'); } // changed meanwhile: a new list follows
      kopf.push([sha, x[1], ab, b.length]); stuecke.push(b); menge += b.length;
      if (ab + b.length < x[1]) offen.push([sha, ab + b.length]);
      if (menge >= STUECK || kopf.length >= 2000) await los();
      if (!offen.length) await los();
      if (teil === 'mockups' && jetzt() >= naechste) await kleineRunde();
    }
  }

  // ---------- slow pass over mockups and package lists ----------
  async function langsam() {
    let faellig = 0;
    while (!beendet) {
      // first the package lists of new projects, because their small files wait for them
      for (const [o, p] of projekte) if (!p.pakete && !beendet) try { p.pakete = await lies.suchePakete(o, true); p.paketeZeit = jetzt(); } catch { /* tried again in the next round */ }
      for (const [o, p] of [...projekte]) {
        if (beendet) return;
        if (!p.klein || jetzt() < p.ab || !(p.eilig || jetzt() >= faellig || !p.mockups)) continue;
        const eilig = p.eilig;
        p.eilig = false;
        try {
          if (jetzt() - p.paketeZeit > zeiten.pakete) { p.pakete = await lies.suchePakete(o); p.paketeZeit = jetzt(); }
          // the first pass reads every file once and may take minutes: what it knows is kept in between, for a restart
          let zwischen = Promise.resolve(), l;
          const uhr = setInterval(() => { zwischen = zwischen.then(() => merken(o)); }, MINUTE);
          try { l = await lies.mockups(o, eilig || !p.mockups); } finally { clearInterval(uhr); await zwischen; }
          if (l) p.mockups = { dateien: l, kennung: kennung(l) }; else { p.eilig = true; p.ab = jetzt() + zeiten.takt; } // somebody is writing, look again in a moment
        } catch (f) { if (!(f instanceof Unlesbar)) { p.eilig = false; melde('Ein Projekt ließ sich nicht ganz lesen (' + (f.code ?? f.name) + ').'); } else if (f.message !== 'viele') p.eilig = eilig; }
        if (projekte.has(o)) await merken(o);
      }
      const jetztFaellig = jetzt() >= faellig;
      if (jetztFaellig) faellig = jetzt() + zeiten.mockups;
      await pause(Math.min(2000, zeiten.takt));
    }
  }

  async function laufe() {
    await erinnern();
    await altenLesen();
    let fehlversuche = 0;
    const nebenher = langsam();
    while (!beendet) {
      try {
        const vorher = gesendet;
        for (const o of await kleineRunde()) await sendeTeil(o, 'mockups').catch((f) => { if (!(f instanceof Unlesbar)) throw f; });
        if (fehlversuche || !zuletzt || gesendet - vorher > 0) { zuletzt = ''; einmal('Verbunden. ' + (gesendet - vorher ? Math.max(1, Math.round((gesendet - vorher) / 1024)) + ' KB gesendet.' : [...projekte.values()].every((p) => p.klein && p.mockups) ? 'Alles ist auf dem neuesten Stand.' : 'Die Projekte werden gelesen.')); }
        fehlversuche = 0;
      } catch (f) {
        if (beendet) break;
        fehlversuche++;
        if (f instanceof Unlesbar) { if (fehlversuche > 2) einmal('Der Projektordner ist gerade nicht lesbar (' + f.message + '). Ich versuche es weiter.'); }
        else if (f instanceof Sendefehler) { if (f.art !== 'beschaeftigt' || fehlversuche > 4) einmal(f.message + ' Ich versuche es weiter.'); }
        else einmal('Der Abgleich ist gestolpert (' + (f.code ?? f.name) + '). Ich versuche es weiter.');
        if (fehlversuche > 2) await zeige(f instanceof Sendefehler ? f.message : 'Der Projektordner ist gerade nicht lesbar.');
      }
      await pause(Math.max(200, naechste - jetzt()));
    }
    await nebenher;
  }
  return { laufe, statistik: s.statistik, projekte, ende() { beendet = true; abbruch.abort(); } };
}

const direkt = process.argv[1]?.replace(/\\/g, '/').endsWith('/abgleich/src/dienst.mjs');
if (direkt) {
  const env = process.env, melde = (text) => console.log(new Date().toISOString() + ' ' + text);
  const beende = (text) => { melde(text); process.exit(1); };
  let schluessel;
  try { schluessel = schluesselLesen(await readFile(env.ABGLEICH_SCHLUESSEL_FILE || '/run/secrets/abgleich', 'utf8')); } catch (f) { beende(f.code ? 'Die Schlüsseldatei ist nicht lesbar (' + f.code + '). Bitte neu verbinden: projektseite.ps1 verbinden' : f.message); }
  let a;
  try { a = abgleich({ wurzel: env.ABGLEICH_PROJEKTE || '/projekte', offeneListen: env.ABGLEICH_LISTEN || '/listen', zustand: env.ABGLEICH_ZUSTAND || '/home/node/zustand', adresse: env.ABGLEICH_ADRESSE, schluessel, melde, lebt: '/tmp/lebt', seite: env.ABGLEICH_SEITE || '/home/node/seite/stand.json' }); } catch (f) { beende(f.message); }
  for (const z of ['SIGTERM', 'SIGINT']) process.on(z, () => { a.ende(); setTimeout(() => process.exit(0), 3000).unref(); });
  melde('Der Abgleich läuft.');
  await a.laufe();
  process.exit(0);
}
