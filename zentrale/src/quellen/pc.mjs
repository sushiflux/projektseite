// Takes in what the sender on the PC delivers. Whoever cannot encrypt with the shared key is turned away before anything of the
// message is looked at.
import { GRENZEN, ordnerErlaubt, pruefeListe, TEILE } from './erlaubt.mjs';
import { auspacken, FENSTER, HOECHSTENS, oeffnen, packen, schluesselLesen, schluesselpaar, verschliessen, WEG, zusatz } from './nachricht.mjs';
import { Quellenfehler } from './zusammen.mjs';

const GLEICHZEITIG = 2, FRIST = 60_000;
const klartext = (res, status, fehler) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'close' }); res.end(JSON.stringify({ fehler })); };

function koerper(req, laenge) {
  return new Promise((ok, nein) => {
    const teile = [];
    let da = 0;
    const uhr = setTimeout(() => { req.destroy(); nein(new Error('frist')); }, FRIST);
    const ende = (tun, wert) => { clearTimeout(uhr); tun(wert); };
    req.on('data', (d) => { da += d.length; if (da > laenge) { req.destroy(); ende(nein, new Error('groesse')); } else teile.push(d); });
    req.on('end', () => (da === laenge ? ende(ok, Buffer.concat(teile)) : ende(nein, new Error('groesse'))));
    req.on('error', (f) => ende(nein, f));
    req.on('close', () => ende(nein, new Error('abgebrochen')));
  });
}

const KANAELE = ['release', 'beta', 'nightly'];
const pruefe = (gut) => { if (!gut) throw new Quellenfehler('nachricht'); };
const marke = (m) => { pruefe(m === null || (typeof m === 'string' && /^[0-9a-f]{32}$/.test(m))); return m; };
const oder = (wert, muster) => { pruefe(wert === null || (typeof wert === 'string' && muster.test(wert))); return wert; };

function meldung(p, jetzt) {
  pruefe(p && typeof p === 'object' && ordnerErlaubt(p.ordner));
  pruefe(p.zuletzt === null || (Number.isSafeInteger(p.zuletzt) && p.zuletzt > 0));
  const l = p.liste ?? null;
  if (l !== null) pruefe(typeof l === 'object' && KANAELE.includes(l.kanal) && Number.isInteger(l.zeilen) && l.zeilen >= 0 && l.zeilen <= 100_000);
  return { ordner: p.ordner, repo: oder(p.repo, /^[\w.-]{1,100}$/), konto: oder(p.konto, /^[a-z0-9_.-]{1,100}$/), zuletzt: p.zuletzt !== null && p.zuletzt < jetzt + 366 * 86400_000 ? p.zuletzt : null,
    liste: l && { kanal: l.kanal, zeilen: l.zeilen }, klein: marke(p.klein), mockups: marke(p.mockups) };
}

export function pcQuelle({ schluessel, z, bereit = Promise.resolve(), melde = () => {}, jetzt = Date.now }) {
  const paar = schluessel ? schluesselpaar(Buffer.isBuffer(schluessel) ? schluessel : schluesselLesen(schluessel)) : null;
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
    if (!paar) { req.resume(); klartext(res, 404, 'aus'); return; }
    if (!Object.hasOwn(AUFGABEN, was)) { req.resume(); klartext(res, 404, 'weg'); return; }
    if (req.method !== 'POST') { req.resume(); klartext(res, 405, 'methode'); return; }
    const laenge = Number(req.headers['content-length']), zeit = Number(req.headers['x-zeit']), nummer = Number(req.headers['x-nummer']);
    if (!Number.isSafeInteger(laenge) || laenge < 28 || laenge > HOECHSTENS) { req.resume(); klartext(res, 413, 'groesse'); return; }
    if (!Number.isSafeInteger(zeit) || !Number.isSafeInteger(nummer)) { req.resume(); klartext(res, 403, 'schluessel'); return; }
    if (laufend >= GLEICHZEITIG) { req.resume(); klartext(res, 503, 'beschaeftigt'); return; }
    laufend++;
    try {
      let roh;
      try { roh = await koerper(req, laenge); } catch { if (!res.headersSent && !res.destroyed) klartext(res, 400, 'abgebrochen'); return; }
      const inhalt = oeffnen(paar.hin, roh, zusatz('hin', weg, zeit, nummer));
      roh = null;
      if (!inhalt) { warne('Eine Nachricht mit falschem Schlüssel wurde abgelehnt.'); klartext(res, 403, 'schluessel'); return; }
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
