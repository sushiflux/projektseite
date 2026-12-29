// Access to GitHub through the owner's own GitHub App, confirmed with a short code (device flow). No client secret exists here.
// GitHub replaces both tokens at every renewal and the old ones stop working at once. So there is only one renewal at a time,
// the disk is proven to take the file before the old token is used up, and the new pair is on the disk before anybody gets it.
// No token ever stands in a message, an error, an address or the state for the page.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readdir, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { setTimeout as warten } from 'node:timers/promises';
import { lies, schreibe } from '../anmeldung/ablage.mjs';
import { Quellenfehler } from './fehler.mjs';

const SEKUNDE = 1000, MINUTE = 60 * SEKUNDE;
const VORHER = 10 * MINUTE; // so long before its end a token is renewed
const MAX_ANTWORT = 64 * 1024, FRIST = 15 * SEKUNDE;
const ZEICHEN = /^[\x21-\x7e]{10,2000}$/;
export const KENNUNG = /^[A-Za-z0-9][A-Za-z0-9._-]{9,63}$/;
const KONTO = /^[A-Za-z0-9](?:-?[A-Za-z0-9]){0,38}$/;
export const ADRESSEN = { web: 'https://github.com', api: 'https://api.github.com' };

/** Refusals in words for the page: [head, text]. */
export const TEXTE = {
  kennung: ['Diese Kennung stimmt nicht', 'GitHub kennt keine App mit dieser Kennung. Gemeint ist die „Client ID“ auf der Seite deiner App, nicht die „App ID“ und nicht der Name.'],
  verfahren: ['Der App fehlt eine Einstellung', 'In deiner App ist „Enable Device Flow“ nicht angehakt. Öffne sie bei GitHub (Settings, Developer settings, GitHub Apps, Edit), setze den Haken, speichere und versuche es noch einmal.'],
  abgelaufen: ['Der Code ist abgelaufen', 'Ein Code gilt nur etwa 15 Minuten. Bitte beginne noch einmal.'],
  abgelehnt: ['Du hast bei GitHub abgelehnt', 'Die Bestätigung wurde bei GitHub abgebrochen. Es wurde nichts verbunden.'],
  netz: ['GitHub ist nicht erreichbar', 'Die Seite kommt gerade nicht zu GitHub durch. Bitte prüfe die Internetverbindung und versuche es noch einmal.'],
  github: ['GitHub hat abgelehnt', 'GitHub hat die Verbindung nicht zugelassen. Bitte beginne noch einmal.'],
  warten: ['Bitte kurz warten', 'GitHub nimmt gerade keine weiteren Versuche an. Bitte warte ein paar Minuten.'],
};
export class Zugangsfehler extends Error { constructor(art) { super(TEXTE[art][1]); this.art = art; this.kopf = TEXTE[art][0]; } }

/** The form for a new app at GitHub, filled in as far as its address allows; "Enable Device Flow" has to be ticked by hand. */
export const vorbereiten = (web = ADRESSEN.web) => web + '/settings/apps/new?' + new URLSearchParams({
  name: 'Projektseite ' + randomBytes(3).toString('hex'), description: 'Liest Changelogs, Mockups und Roadmaps für die eigene Projektseite.', url: 'https://github.com/sushiflux/projektseite',
  public: 'false', webhook_active: 'false', contents: 'read', metadata: 'read' });

/**
 * After a crash between writing and renaming, the only pair of tokens that still works lies in the file beside the real one. A
 * complete file there is always the later one, so it takes its place; half a file is thrown away.
 */
async function nachAbsturz(datei) {
  const ordner = dirname(datei), daneben = [];
  for (const n of await readdir(ordner)) {
    if (!n.startsWith(basename(datei) + '.neu-')) continue;
    const pfad = join(ordner, n);
    let ganz = false;
    try { ganz = JSON.parse(await lies(pfad))?.fassung === 1; } catch { /* half a file */ }
    if (ganz) daneben.push({ pfad, zeit: (await stat(pfad)).mtimeMs }); else await rm(pfad, { force: true });
  }
  daneben.sort((a, b) => b.zeit - a.zeit);
  if (daneben.length) await rename(daneben.shift().pfad, datei);
  for (const d of daneben) await rm(d.pfad, { force: true });
}

/**
 * ordner: where github.json lies. schluesselDatei: a place outside of it for the key the tokens are encrypted with, or null when
 * there is none (then only the rights of the file protect them).
 */
export async function zugang({ ordner, schluesselDatei = null, melde = () => {}, jetzt = Date.now, adressen = ADRESSEN, pause = (ms, signal) => warten(ms, null, { signal }) }) {
  const datei = join(ordner, 'github.json'), formular = vorbereiten(adressen.web), abbruch = new AbortController();
  let kennung = null, konto = null, da = null, abgelaufen = false, anmeldung = null, fehler = null, laeuft = null, geaendert = () => {};

  // ---------- storage ----------
  let schluessel = null;
  if (schluesselDatei) {
    const alt = (await lies(schluesselDatei))?.trim();
    if (/^[0-9a-f]{64}$/.test(alt ?? '')) schluessel = Buffer.from(alt, 'hex');
    else { schluessel = randomBytes(32); await schreibe(schluesselDatei, schluessel.toString('hex') + '\n'); }
  }
  function zu(wert) {
    if (!wert || !schluessel) return wert;
    const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', schluessel, iv);
    return Buffer.concat([iv, c.update(JSON.stringify(wert), 'utf8'), c.final(), c.getAuthTag()]).toString('base64');
  }
  function auf(wert) {
    if (typeof wert !== 'string') return schluessel ? null : wert;
    if (!schluessel) return null;
    try {
      const b = Buffer.from(wert, 'base64'), d = createDecipheriv('aes-256-gcm', schluessel, b.subarray(0, 12), { authTagLength: 16 });
      d.setAuthTag(b.subarray(-16));
      return JSON.parse(Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString('utf8'));
    } catch { return null; }
  }
  const speichern = (neu = {}) => { const s = { kennung, konto, abgelaufen, da, ...neu }; return schreibe(datei, JSON.stringify({ fassung: 1, kennung: s.kennung, konto: s.konto, abgelaufen: s.abgelaufen, zugang: zu(s.da) }) + '\n'); };

  await nachAbsturz(datei).catch((f) => melde('Reste neben dem Zugang zu GitHub ließen sich nicht aufräumen (' + (f.code ?? f.name) + ').'));
  const text = await lies(datei);
  if (text !== null) {
    let s = null;
    try { s = JSON.parse(text); } catch { melde('Die Datei mit dem Zugang zu GitHub ist beschädigt. Bitte in den Einstellungen neu verbinden.'); }
    if (KENNUNG.test(s?.kennung ?? '')) kennung = s.kennung;
    if (KONTO.test(s?.konto ?? '')) konto = s.konto;
    const z = s?.zugang ? auf(s.zugang) : null;
    if (z && ZEICHEN.test(z.token ?? '') && konto && kennung) da = z;
    else if (s?.abgelaufen || s?.zugang) { abgelaufen = !!konto; if (s?.zugang) melde('Der Zugang zu GitHub ist nicht mehr lesbar. Bitte in den Einstellungen neu verbinden.'); }
  }

  // ---------- talking to GitHub ----------
  /**
   * One answer as JSON. Never follows a redirect: what is sent here must reach no other address. `zuEnde`: also when the program
   * is being stopped.
   */
  async function sende(url, optionen, signal, zuEnde = false) {
    let a;
    try {
      a = await fetch(url, { ...optionen, redirect: 'manual', signal: AbortSignal.any([...(zuEnde ? [] : [abbruch.signal]), AbortSignal.timeout(FRIST), ...(signal ? [signal] : [])]) });
      const teile = [];
      let menge = 0;
      for await (const s of a.body ?? []) { menge += s.length; if (menge > MAX_ANTWORT) throw new Error('gross'); teile.push(s); }
      let j = null;
      try { j = JSON.parse(Buffer.concat(teile).toString('utf8')); } catch { /* an error page: only its status counts */ }
      return { status: a.status, j: j && typeof j === 'object' ? j : {} };
    } catch { throw new Zugangsfehler('netz'); }
  }
  // in the body, never in the address, where every log on the way would keep it
  const formularSenden = (weg, felder, signal, zuEnde) => sende(adressen.web + weg, { method: 'POST', headers: { Accept: 'application/json', 'User-Agent': 'node' }, body: new URLSearchParams(felder) }, signal, zuEnde);
  const ausAntwort = (j) => {
    if (!ZEICHEN.test(j.access_token ?? '')) return null;
    const dauer = (s) => (Number(s) > 0 ? jetzt() + Number(s) * SEKUNDE : null), erneuern = ZEICHEN.test(j.refresh_token ?? '') ? j.refresh_token : null;
    return { token: j.access_token, bis: dauer(j.expires_in), erneuern, erneuernBis: erneuern ? dauer(j.refresh_token_expires_in) : null, seit: jetzt() };
  };
  /** What an answer that is no success means. */
  function deutung({ status, j }) {
    const e = String(j.error ?? '');
    if (e === 'device_flow_disabled') return 'verfahren';
    // an unknown id is answered with 404
    if (status === 404 || e === 'incorrect_client_credentials') return 'kennung';
    if (status === 429 || status === 403) return 'warten';
    return status >= 500 ? 'netz' : 'github';
  }

  // ---------- signing in ----------
  const ende = (a) => { if (anmeldung === a) anmeldung = null; a.weg = true; a.stopp.abort(); };
  async function nachfragen(a) {
    let takt = a.takt;
    while (!a.weg) {
      await pause(takt, a.stopp.signal);
      if (a.weg) return;
      if (jetzt() >= a.bis) throw new Zugangsfehler('abgelaufen');
      let r;
      try { r = await formularSenden('/login/oauth/access_token', { client_id: a.kennung, device_code: a.geraet, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }, a.stopp.signal); } catch (f) { if (a.weg) return; takt = Math.min(takt + 5 * SEKUNDE, MINUTE); continue; }
      if (a.weg) return;
      const neu = r.status === 200 ? ausAntwort(r.j) : null;
      if (neu) { await abschliessen(a, neu); return; }
      const e = r.j.error;
      if (e === 'authorization_pending') continue;
      // GitHub names the new pause; without it the documented five seconds more
      if (e === 'slow_down') { takt = Math.min(Math.max(Number(r.j.interval) * SEKUNDE || 0, takt + 5 * SEKUNDE), MINUTE); continue; }
      if (r.status === 429 || r.status >= 500) { takt = Math.min(takt * 2, MINUTE); continue; }
      throw new Zugangsfehler(e === 'expired_token' || e === 'incorrect_device_code' || e === 'bad_verification_code' ? 'abgelaufen' : e === 'access_denied' ? 'abgelehnt' : deutung(r));
    }
  }
  async function abschliessen(a, neu) {
    a.stand = 'bestaetigt';
    const r = await sende(adressen.api + '/user', { headers: { Authorization: 'Bearer ' + neu.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'node' } }, a.stopp.signal);
    if (a.weg) return;
    if (r.status !== 200 || !KONTO.test(r.j.login ?? '')) throw new Zugangsfehler('github');
    const wird = { konto: r.j.login, da: neu, abgelaufen: false };
    await speichern(wird);
    if (a.weg) { await speichern(); return; }
    ({ konto, da, abgelaufen } = wird);
    melde('Mit GitHub verbunden.');
    geaendert();
  }

  async function beginnen() {
    if (!kennung) throw new Zugangsfehler('kennung');
    // a second tab or a reloaded page gets the same code
    if (anmeldung && jetzt() < anmeldung.bis) { if (anmeldung.bereit) await anmeldung.bereit; if (anmeldung) return oeffentlich(anmeldung); }
    fehler = null;
    const a = anmeldung = { kennung, code: null, geraet: null, bis: jetzt() + MINUTE, takt: 0, stand: 'wartet', weg: false, stopp: new AbortController(), bereit: null };
    a.bereit = (async () => {
      const r = await formularSenden('/login/device/code', { client_id: a.kennung }, a.stopp.signal), j = r.j;
      if (r.status !== 200 || !/^[A-Z0-9]{4}-?[A-Z0-9]{4}$/.test(j.user_code ?? '') || !ZEICHEN.test(j.device_code ?? '')) throw new Zugangsfehler(deutung(r));
      Object.assign(a, { code: j.user_code, geraet: j.device_code, bis: jetzt() + Math.min(Number(j.expires_in) || 900, 1800) * SEKUNDE, takt: Math.min(Math.max(Number(j.interval) || 5, 1), 60) * SEKUNDE });
    })();
    try { await a.bereit; } catch (f) { ende(a); throw f; }
    if (a.weg) throw new Zugangsfehler('github');
    a.bereit = null;
    a.fertig = nachfragen(a).catch((f) => {
      if (a.weg) return;
      const art = f instanceof Zugangsfehler ? f.art : 'github';
      if (!(f instanceof Zugangsfehler)) melde('Die Verbindung mit GitHub ließ sich nicht speichern (' + (f.code ?? f.name) + ').');
      fehler = { fehler: art, kopf: TEXTE[art][0], text: TEXTE[art][1] };
    }).finally(() => ende(a));
    return oeffentlich(a);
  }
  // the address is always the documented one, never what an answer says
  const oeffentlich = (a) => ({ code: a.code, adresse: adressen.web + '/login/device', bis: new Date(a.bis).toISOString() });

  // ---------- using it ----------
  const vorbei = async () => {
    da = null; abgelaufen = true;
    await speichern().catch((f) => melde('Der Zustand von GitHub ließ sich nicht speichern (' + f.code + ').'));
    melde('Der Zugang zu GitHub ist abgelaufen. Bitte in den Einstellungen neu verbinden.');
  };
  const weg = () => new Quellenfehler('zugang', 'Der Zugang zu GitHub ist abgelaufen.');

  function erneuern() {
    laeuft ??= (async () => {
      const alt = da;
      if (!alt) throw weg();
      if (!alt.erneuern || (alt.erneuernBis && alt.erneuernBis <= jetzt())) { await vorbei(); throw weg(); }
      try { await speichern(); } catch (f) { throw new Quellenfehler('platte', 'Der Zugang zu GitHub ließ sich nicht erneuern, weil sich nichts speichern lässt (' + f.code + ').'); }
      let r;
      // An answer that got lost may mean the old token is used up. It is tried again; only GitHub's own word ends the access.
      try { r = await formularSenden('/login/oauth/access_token', { client_id: kennung, grant_type: 'refresh_token', refresh_token: alt.erneuern }, null, true); } catch { throw new Quellenfehler('netz', 'GitHub ist nicht erreichbar.'); }
      if (da !== alt) throw weg(); // disconnected or connected anew meanwhile
      const neu = r.status === 200 ? ausAntwort(r.j) : null;
      if (!neu) {
        if (['bad_refresh_token', 'incorrect_client_credentials', 'unauthorized_client'].includes(r.j.error)) { await vorbei(); throw weg(); }
        throw new Quellenfehler('netz', 'GitHub hat den Zugang gerade nicht erneuert. Es wird wieder versucht.');
      }
      for (let versuch = 0; ; versuch++) {
        try { await speichern({ da: neu }); break; } catch (f) {
          if (versuch >= 4) { melde('Der erneuerte Zugang zu GitHub ließ sich nicht speichern (' + f.code + '). Er gilt bis zum nächsten Neustart.'); break; }
          await warten(200 * 2 ** versuch);
        }
      }
      if (da !== alt) throw weg(); // whoever disconnected waits for this and then writes its own state
      da = neu;
    })().finally(() => { laeuft = null; });
    return laeuft;
  }

  return {
    /** For the page. No token, no device code. */
    stand: () => ({ stand: da ? 'an' : abgelaufen ? 'abgelaufen' : kennung ? 'aus' : 'vorbereiten', kennung, vorbereiten: formular, anmeldung: anmeldung?.code ? { ...oeffentlich(anmeldung), stand: anmeldung.stand } : null, fehler, konto: da || abgelaufen ? konto : null }),
    verbunden: () => !!da,
    konto: () => (da ? konto : null),
    /** Called after every new connection. */
    beiVerbindung(tun) { geaendert = tun; },
    async kennungSetzen(wert) {
      if (!KENNUNG.test(wert) || /^\d+$/.test(wert)) throw new Zugangsfehler('kennung');
      if (wert === kennung) return;
      if (anmeldung) ende(anmeldung);
      await laeuft?.catch(() => {});
      const alt = kennung;
      // tokens belong to the app that made them
      const war = da, warAbgelaufen = abgelaufen;
      kennung = wert; fehler = null; if (war) { da = null; abgelaufen = true; }
      try { await speichern(); } catch (f) { kennung = alt; da = war; abgelaufen = warAbgelaufen; throw f; }
    },
    beginnen,
    async abbrechen() { fehler = null; if (anmeldung) ende(anmeldung); },
    async trennen() {
      if (anmeldung) ende(anmeldung);
      da = null; abgelaufen = false; konto = null; fehler = null;
      await laeuft?.catch(() => {});
      await speichern();
      melde('Die Verbindung zu GitHub ist getrennt.');
    },
    /** A token that works, renewed first when it ends soon. */
    async token() {
      if (!da) throw weg();
      if (da.bis && da.bis - jetzt() < VORHER) {
        try { await erneuern(); } catch (f) { if (!da || da.bis <= jetzt()) throw f; } // still good for some minutes
      }
      if (!da) throw weg();
      return da.token;
    },
    /** GitHub refused this token before its time, for example because the owner revoked it. True: try again with token(). */
    async verworfen(token) {
      if (!da) return false;
      if (da.token !== token) return true;
      if (!da.erneuern || jetzt() - da.seit < MINUTE) { await vorbei(); return false; }
      await erneuern();
      return true;
    },
    /** A renewal under way is waited for: GitHub may have replaced the old pair already, and its answer is the only copy of the new one. */
    async ende() { if (anmeldung) ende(anmeldung); abbruch.abort(); await laeuft?.catch(() => {}); },
  };
}
