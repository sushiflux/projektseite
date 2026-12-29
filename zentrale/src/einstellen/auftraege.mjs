// What the settings page asks this PC to do: choose the folder, change it, connect with Unraid, disconnect. One at a time. The work
// on Windows is done by the helper; the PC code is used up here, in memory, and never written down.
import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DATEI, verbinden as mitUnraid } from '../../../abgleich/src/verbinden.mjs';
import { adresseLesen, Sendefehler } from '../../../abgleich/src/senden.mjs';
import { Abgelehnt } from '../anmeldung/konto.mjs';

const MINUTE = 60_000, ANNAHME = 10_000, GILT = 10 * MINUTE, BLICK = 10_000;
export const HELFER_WEG = 'Das Hilfsprogramm auf diesem PC läuft nicht. Es startet mit Windows, oder sofort mit diesem Befehl im Ordner der Projektseite: .\\projektseite.ps1 start';
const NAMEN = { waehlen: 'waehlen', wechseln: 'wechseln', senden: 'verbinden', beenden: 'trennen' };
const KOPF = {
  helfer: 'Das Hilfsprogramm läuft nicht', laeuft: 'Es läuft schon etwas', vorschau: 'Die Auswahl gilt nicht mehr', fehlt: 'Diesen Ordner gibt es nicht', fern: 'Der Ordner ist nicht erreichbar',
  leer: 'In diesem Ordner liegt kein Projekt', gesperrt: 'Dieser Ordner geht nicht', verknuepfung: 'Dieser Ordner ist eine Verknüpfung', rechte: 'Diesen Ordner darf die Seite nicht lesen',
  zeit: 'Das hat zu lange gedauert', docker: 'Docker läuft nicht',
};
const START = { waehlen: 'Das Fenster ließ sich nicht öffnen', wechseln: 'Der Wechsel hat nicht geklappt', verbinden: 'Der Abgleich startet nicht', trennen: 'Das Trennen hat nicht geklappt' };
const UNRAID = { adresse: 'Die Adresse stimmt nicht', netz: 'Unraid ist nicht erreichbar', beschaeftigt: 'Unraid ist gerade beschäftigt', code: 'Der PC-Code fehlt oder ist unvollständig', falsch: 'Der PC-Code stimmt nicht',
  belegt: 'Unraid ist schon verbunden', warten: 'Bitte kurz warten', uhr: 'Die Uhren gehen auseinander', name: 'Unraid kennt diesen Namen nicht' };
const iso = (ms) => (ms ? new Date(ms).toISOString() : null);

/** post: the mailbox. schluessel: folder of the shared key. abgleich: folder in which the sender leaves its state. */
export function auftraege({ post, schluessel, abgleich, melde = () => {}, jetzt = Date.now, verbinde = mitUnraid, annahme = ANNAHME }) {
  let mein = null, geschlossen = null; // mein: { id, was, stand, seit, fehler, angenommen, ende }
  const uhr = setInterval(() => { post.lesen().catch(() => {}); }, BLICK);
  uhr.unref?.();

  const fehlerVon = (was, art, text) => ({ fehler: art, kopf: KOPF[art] ?? START[was], text });
  /** The one request that counts, in the words of the page; null when there is none. */
  function aktuell(h) {
    const a = h?.auftrag, vomHelfer = a && (!mein || mein.id === a.id);
    let r = null;
    if (vomHelfer) {
      const was = NAMEN[a.was], stockt = a.stand === 'laeuft' && !post.lebt();
      r = { id: a.id, was, stand: stockt ? 'fehler' : a.stand, seit: iso(mein?.seit ?? a.seit), vorschau: a.stand === 'fertig' ? a.vorschau : null, pfad: a.pfad, abgebrochen: a.abgebrochen, wahl: a.wahl,
        fehler: stockt ? fehlerVon(was, 'helfer', HELFER_WEG) : a.fehler && fehlerVon(was, a.fehler.art, a.fehler.text) };
      if (mein && r.stand !== 'laeuft') mein.ende = r;
    } else if (mein?.ende) r = { ...mein.ende };
    // the helper was started anew in the middle of it
    else if (mein?.angenommen) r = { id: mein.id, was: mein.was, stand: 'fehler', seit: iso(mein.seit), vorschau: null, pfad: null, abgebrochen: false, wahl: null, fehler: fehlerVon(mein.was, 'start', 'Das Hilfsprogramm wurde mittendrin beendet. Bitte sieh nach, was jetzt gilt, und versuche es noch einmal.') };
    else if (mein) r = { id: mein.id, was: mein.was, stand: mein.stand, seit: iso(mein.seit), vorschau: null, pfad: null, abgebrochen: false, wahl: null, fehler: mein.fehler };
    if (!r || r.id === geschlossen || (r.stand !== 'laeuft' && jetzt() - Date.parse(r.seit) > GILT)) return null;
    return r;
  }
  const nein = (status, art, text) => new Abgelehnt(status, art, text, { kopf: KOPF[art] });

  /** Starts a request; `vorher` runs first and may give more to say to the helper. The page sees every end in the state. */
  async function starte(was, beimHelfer, vorher = () => ({})) {
    const h = await post.lesen();
    if (!post.lebt()) throw nein(503, 'helfer', HELFER_WEG);
    if (aktuell(h)?.stand === 'laeuft') throw nein(409, 'laeuft', was === 'waehlen' && aktuell(h).was === 'waehlen' ? 'Das Fenster zum Auswählen ist schon offen. Vielleicht liegt es hinter einem anderen Fenster.' : 'Bitte warte, bis das andere fertig ist.');
    const m = mein = { id: post.neueId(), was, stand: 'laeuft', seit: jetzt(), fehler: null };
    void (async () => {
      try {
        const mehr = await vorher();
        await post.legen(beimHelfer, m.id, mehr);
        for (const bis = Date.now() + annahme; (await post.lesen())?.auftrag?.id !== m.id;) {
          if (Date.now() > bis) { await post.wegnehmen(); throw new Abgelehnt(503, 'helfer', HELFER_WEG); }
          await new Promise((ok) => setTimeout(ok, 200));
        }
        m.angenommen = true;
      } catch (f) {
        m.stand = 'fehler';
        if (f instanceof Sendefehler) m.fehler = { fehler: f.art, kopf: UNRAID[f.art] ?? 'Verbinden hat nicht geklappt', text: f.message };
        else if (f instanceof Abgelehnt) m.fehler = fehlerVon(was, f.inhalt.fehler, f.message);
        else { melde('Einstellungen: Ein Auftrag ist gescheitert (' + (f.code ?? f.name) + ').'); m.fehler = fehlerVon(was, 'start', 'Der Auftrag ließ sich nicht an das Hilfsprogramm geben (' + (f.code ?? f.name) + ').'); }
      }
    })();
    return m.id;
  }

  const gibtSchluessel = () => access(join(schluessel, DATEI)).then(() => true, () => false);
  return {
    async stand() {
      const h = await post.lesen(), lebt = post.lebt(), a = aktuell(h);
      if (a) delete a.wahl;
      return { helfer: { laeuft: lebt, text: lebt ? null : HELFER_WEG }, ordner: h?.ordner ? { pfad: h.ordner.pfad, da: h.ordner.da, projekte: h.ordner.anzahl } : null, auftrag: a };
    },
    /** Folders on this PC, or null while they are not known: then nothing is loaded that might lie here already. */
    projekte: () => (post.letzte()?.ordner?.da ? post.letzte().ordner.namen : null),
    waehlen: () => starte('waehlen', 'waehlen'),
    async uebernehmen(id) {
      const a = aktuell(await post.lesen());
      if (!a || a.id !== id || a.was !== 'waehlen' || a.stand !== 'fertig' || !a.vorschau || a.vorschau.gleich || !a.wahl) throw nein(409, 'vorschau', 'Die Auswahl ist älter als 10 Minuten oder schon benutzt. Bitte wähle den Ordner noch einmal.');
      return starte('wechseln', 'wechseln', () => ({ wahl: a.wahl }));
    },
    verbinden(adresse, code = '') {
      let ziel = adresse.trim().replace(/\/+$/, '');
      if (ziel && !/^[a-z][a-z0-9+.-]*:\/\//i.test(ziel)) ziel = 'http://' + ziel;
      return starte('verbinden', 'senden', async () => {
        ziel = adresseLesen(ziel);
        // the form the helper accepts too; everything else would only fail there
        if (!/^https?:\/\/(\[[0-9a-f:]+\]|[a-z0-9.-]+)(:[0-9]{1,5})?$/.test(ziel)) throw new Sendefehler('adresse', 'Die Adresse muss so aussehen: http://name-oder-ip:port');
        await verbinde({ adresse: ziel, code, ordner: schluessel });
        code = '';
        return { adresse: ziel };
      });
    },
    trennen: () => starte('trennen', 'beenden'),
    schliessen(id) { if (/^[0-9a-f]{32}$/.test(id) && !(mein?.id === id && mein.stand === 'laeuft' && post.letzte()?.auftrag?.id !== id)) geschlossen = id; },
    /** The card "Unraid". */
    async unraid() {
      const h = await post.lesen(), bekannt = await gibtSchluessel(), an = !!h?.adresse && bekannt;
      let s = null;
      if (an) try { s = JSON.parse(await readFile(join(abgleich, 'stand.json'), 'utf8')); } catch { /* the sender has not written one yet */ }
      const kontakt = Number.isSafeInteger(s?.kontakt) ? s.kontakt : null, fehler = typeof s?.fehler === 'string' ? s.fehler.slice(0, 600) : null;
      const still = kontakt && jetzt() - kontakt > 15 * MINUTE ? 'Seit längerer Zeit wurde nichts gesendet. Läuft der Abgleich? Das zeigt dieser Befehl im Ordner der Projektseite: .\\projektseite.ps1 status' : null;
      return { stand: an ? 'an' : 'aus', adresse: h?.adresse ?? null, bekannt, gesendet: iso(kontakt), fehler: fehler ?? still };
    },
    ende() { clearInterval(uhr); },
  };
}
