// Takes in what the sender on the PC delivers. Whoever cannot encrypt with the shared key is turned away before anything of the
// message is looked at.
import { GRENZEN, ordnerErlaubt, pruefeListe, TEILE } from './erlaubt.mjs';
import { auspacken, ausweisGilt, FENSTER, HOECHSTENS, klartext as antwort, koerper, oeffnen, packen, schluesselpaar, verschliessen, WEG, zusatz } from './nachricht.mjs';
import { Quellenfehler } from './fehler.mjs';

const GLEICHZEITIG = 2;
const klartext = (res, status, fehler) => antwort(res, status, { fehler });

const KANAELE = ['release', 'beta', 'nightly'];
const pruefe = (gut) => { if (!gut) throw new Quellenfehler('nachricht'); };
const marke = (m) => { pruefe(m === null || (typeof m === 'string' && /^[0-9a-f]{32}$/.test(m))); return m; };
const oder = (wert, muster) => { pruefe(wert === null || (typeof wert === 'string' && muster.test(wert))); return wert; };

/** Days with work, "YYYY-MM-DD +0100". Optional: an older sender does not know them, then null. */
function tage(liste) {
  if (liste === undefined || liste === null) return null;
  pruefe(Array.isArray(liste) && liste.length <= 14);
  for (const t of liste) {
    pruefe(typeof t === 'string' && /^(?:19[7-9]\d|[2-9]\d{3})-\d\d-\d\d [+-](?:0\d|1[0-4])[0-5]\d$/.test(t));
    const tag = t.slice(0, 10), zeit = Date.parse(tag);
    pruefe(!Number.isNaN(zeit) && new Date(zeit).toISOString().startsWith(tag));
  }
  return [...liste];
}

function meldung(p, jetzt) {
  pruefe(p && typeof p === 'object' && ordnerErlaubt(p.ordner));
  pruefe(p.zuletzt === null || (Number.isSafeInteger(p.zuletzt) && p.zuletzt > 0));
  const l = p.liste ?? null;
  if (l !== null) pruefe(typeof l === 'object' && KANAELE.includes(l.kanal) && Number.isInteger(l.zeilen) && l.zeilen >= 0 && l.zeilen <= 100_000);
  return { ordner: p.ordner, repo: oder(p.repo, /^[\w.-]{1,100}$/), konto: oder(p.konto, /^[a-z0-9_.-]{1,100}$/), zuletzt: p.zuletzt !== null && p.zuletzt < jetzt + 366 * 86400_000 ? p.zuletzt : null,
    arbeitstage: tage(p.arbeitstage), liste: l && { kanal: l.kanal, zeilen: l.zeilen }, klein: marke(p.klein), mockups: marke(p.mockups) };
}

/** `verbindung` is what verbindung.mjs returns; its key appears as soon as a PC has used the code, without a restart. */
export function pcQuelle({ verbindung, z, bereit = Promise.resolve(), melde = () => {}, jetzt = Date.now }) {
  let paar = null;
  // Numbers only ever rise. After a start the last one is unknown, so everything that could have been sent before is below this.
  let letzte = (jetzt() + 2 * FENSTER) * 1000, laufend = 0, gewarnt = 0, kontakt = false;
  const warne = (text) => { if (jetzt() - gewarnt > 10 * 60_000) { gewarnt = jetzt(); melde(text); } };

  const AUFGABEN = {
    probe: async () => ({ ok: true }),
    stand: async ({ projekte }) => {
      pruefe(Array.isArray(projekte) && projekte.length > 0 && projekte.length <= GRENZEN.projekte);
      const m = projekte.map((p) => meldung(p, jetzt()));
      pruefe(new Set(m.map((p) => p.ordner)).size === m.length);
      const r = await z.pcMeldung(m);
      if (!kontakt) { kontakt = true; melde('Der PC ist verbunden.'); }
      return r;
    },
    liste: async ({ ordner, teil, dateien }) => {
      pruefe(ordnerErlaubt(ordner) && TEILE.includes(teil));
      let l;
      try { l = pruefeListe(teil, dateien, jetzt()); } catch { throw new Quellenfehler('nachricht'); }
      return { fehlt: await z.pcListe(ordner, teil, l) };
    },
    teile: async ({ teile }, rest) => {
      pruefe(Array.isArray(teile) && teile.length > 0 && teile.length <= 5000);
      let von = 0;
      const stuecke = teile.map((t) => {
        pruefe(Array.isArray(t) && t.length === 4 && typeof t[0] === 'string' && /^[0-9a-f]{64}$/.test(t[0]) && t.slice(1).every((n) => Number.isSafeInteger(n) && n >= 0) && t[2] + t[3] <= t[1]);
        const [sha, groesse, ab, laenge] = t, bytes = rest.subarray(von, von += laenge);
        return { sha, groesse, ab, bytes };
      });
      pruefe(von === rest.length);
      return z.pcStuecke(stuecke);
    },
  };

  async function empfang(req, res) {
    req.on('error', () => {});
    const weg = String(req.url).split('?')[0], was = weg.startsWith(WEG) ? weg.slice(WEG.length) : '';
    if (was.startsWith('kopplung/')) { await verbindung.empfang(req, res); return; }
    if (!paar && verbindung.schluessel()) paar = schluesselpaar(verbindung.schluessel());
    if (!paar) { req.resume(); klartext(res, 404, 'aus'); return; }
    if (!Object.hasOwn(AUFGABEN, was)) { req.resume(); klartext(res, 404, 'weg'); return; }
    if (req.method !== 'POST') { req.resume(); klartext(res, 405, 'methode'); return; }
    const laenge = Number(req.headers['content-length']), zeit = Number(req.headers['x-zeit']), nummer = Number(req.headers['x-nummer']);
    if (!Number.isSafeInteger(laenge) || laenge < 28 || laenge > HOECHSTENS) { req.resume(); klartext(res, 413, 'groesse'); return; }
    if (!Number.isSafeInteger(zeit) || !Number.isSafeInteger(nummer)) { req.resume(); klartext(res, 403, 'schluessel'); return; }
    const falsch = () => { warne('Eine Nachricht mit falschem Schlüssel wurde abgelehnt.'); klartext(res, 403, 'schluessel'); };
    // before the places are counted: a stranger with a few unfinished messages would otherwise keep the PC out
    if (!ausweisGilt(paar.ausweis, zusatz('hin', weg, zeit, nummer), laenge, req.headers['x-ausweis'])) { req.resume(); falsch(); return; }
    if (laufend >= GLEICHZEITIG) { req.resume(); klartext(res, 503, 'beschaeftigt'); return; }
    laufend++;
    try {
      let roh;
      try { roh = await koerper(req, laenge); } catch { if (!res.headersSent && !res.destroyed) klartext(res, 400, 'abgebrochen'); return; }
      const inhalt = oeffnen(paar.hin, roh, zusatz('hin', weg, zeit, nummer));
      roh = null;
      if (!inhalt) { falsch(); return; }
      const antworte = (wert) => {
        const b = verschliessen(paar.zurueck, packen(wert), zusatz('zurueck', weg, zeit, nummer));
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': b.length, 'Cache-Control': 'no-store' });
        res.end(b);
      };
      if (Math.abs(zeit - jetzt()) > FENSTER) { warne('Die Uhr des PCs und die Uhr dieses Servers gehen mehr als 5 Minuten auseinander. Bitte beide stellen.'); antworte({ fehler: 'uhr', zeit: jetzt() }); return; }
      if (nummer <= letzte) { antworte({ fehler: 'nummer', letzte }); return; }
      letzte = nummer;
      await bereit;
      try {
        const { kopf, rest } = auspacken(inhalt);
        antworte(await AUFGABEN[was](kopf, rest));
      } catch (fehler) {
        if (!(fehler instanceof Quellenfehler) && !(fehler instanceof SyntaxError) && fehler.message !== 'nachricht') melde('Eine Nachricht vom PC ließ sich nicht verarbeiten (' + (fehler.code ?? fehler.name) + ').');
        if (fehler.art === 'voll') warne(fehler.message);
        antworte({ fehler: fehler instanceof Quellenfehler ? fehler.art : fehler instanceof SyntaxError || fehler.message === 'nachricht' ? 'nachricht' : 'intern' });
      }
    } finally { laufend--; }
  }
  return { empfang };
}
