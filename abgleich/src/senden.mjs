// Talks to the receiver: one encrypted message after the other, every failure as a sentence the owner can do something with.
import { ausweis, oeffnen, auspacken, packen, schluesselpaar, verschliessen, WEG, zusatz } from '../../zentrale/src/quellen/nachricht.mjs';

const HOECHSTENS = 16 * 1024 * 1024; // of an answer

export class Sendefehler extends Error { constructor(art, text) { super(text); this.art = art; } }

/** http(s)://name[:port] and nothing else. */
export function adresseLesen(text) {
  const u = URL.parse(String(text ?? '').trim());
  if (!u || !['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.pathname !== '/' || u.search || u.hash) throw new Sendefehler('adresse', 'Die Adresse muss so aussehen: http://name-oder-ip:port');
  return u.origin;
}

/** One POST: { status, roh, fehler }, where `fehler` is the reason a refusal names. Throws only when there was no answer. */
export async function schicke(ziel, weg, inhalt, kopf, frist) {
  try {
    const a = await fetch(ziel + weg, { method: 'POST', body: inhalt, redirect: 'manual', signal: AbortSignal.timeout(frist), headers: { 'Content-Type': 'application/octet-stream', ...kopf } });
    // counted while it arrives: whatever answers under this address must not fill the memory
    const teile = [];
    let da = 0;
    for await (const t of a.body ?? []) {
      if ((da += t.length) > HOECHSTENS) throw new Sendefehler('adresse', 'Unter dieser Adresse antwortet etwas anderes als deine Projektseite.');
      teile.push(t);
    }
    const roh = Buffer.concat(teile);
    let fehler = null;
    if (a.status !== 200) try { fehler = JSON.parse(roh.toString('utf8')).fehler; } catch { /* not one of ours */ }
    return { status: a.status, roh, fehler };
  } catch (f) {
    if (f instanceof Sendefehler) throw f;
    const grund = f.name === 'TimeoutError' ? 'keine Antwort' : f.cause?.code ?? f.cause?.message ?? f.name;
    if (['ENOTFOUND', 'EAI_AGAIN'].includes(grund)) throw new Sendefehler('netz', 'Der Name von Unraid ist nicht auffindbar. Mit der IP-Adresse geht es sicher.');
    throw new Sendefehler('netz', /CERT|SELF_SIGNED|TLS|SSL/i.test(String(grund)) ? 'Das Zertifikat der Projektseite auf Unraid ist ungültig (' + grund + ').' : 'Unraid ist nicht erreichbar (' + grund + ').');
  }
}

/** The sentence for an answer that refuses a message. */
export function ablehnung({ status, fehler }) {
  if (status === 403 && fehler === 'schluessel') return new Sendefehler('schluessel', 'Unraid kennt den Schlüssel dieses PCs nicht, dort ist ein anderer PC verbunden. Bitte neu verbinden, siehe README unter „Anderer oder verlorener PC“.');
  if (status === 404 && fehler === 'aus') return new Sendefehler('aus', 'Unraid ist noch mit keinem PC verbunden. Bitte am PC „projektseite.ps1 verbinden“ mit dem PC-Code aus dem Log des Containers ausführen.');
  if (status === 421) return new Sendefehler('name', 'Die Projektseite auf Unraid kennt diesen Namen nicht. Bitte die IP-Adresse nehmen oder den Namen dort unter ADRESSEN eintragen.');
  if (status === 413) return new Sendefehler('groesse', 'Die Nachricht ist dem Server zu groß. Ein Proxy davor muss mindestens 9 MB durchlassen.');
  if (status === 503 || status === 429) return new Sendefehler('beschaeftigt', 'Unraid ist gerade beschäftigt.');
  if (status >= 502) return new Sendefehler('netz', 'Die Projektseite auf Unraid startet gerade oder ist ausgefallen (Status ' + status + ').');
  return new Sendefehler('adresse', 'Unter dieser Adresse antwortet keine Projektseite, die Daten vom PC annimmt (Status ' + status + ').');
}

const uhrzeit = (ms) => new Date(ms).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'medium' });

export function sender({ adresse, schluessel, jetzt = Date.now, frist = 90_000 }) {
  const ziel = adresseLesen(adresse), paar = schluesselpaar(schluessel);
  let nummer = 0;
  const statistik = { nachrichten: 0, bytes: 0 };

  async function sende(was, kopf, stuecke = [], nochmal = true) {
    const weg = WEG + was, zeit = jetzt();
    nummer = Math.max(nummer + 1, zeit * 1000);
    const nr = nummer, dazu = zusatz('hin', weg, zeit, nr), inhalt = verschliessen(paar.hin, packen(kopf, stuecke), dazu);
    const a = await schicke(ziel, weg, inhalt, { 'X-Zeit': String(zeit), 'X-Nummer': String(nr), 'X-Ausweis': ausweis(paar.ausweis, dazu, inhalt.length) }, frist);
    statistik.nachrichten++; statistik.bytes += inhalt.length;
    if (a.status !== 200) throw ablehnung(a);
    const offen = oeffnen(paar.zurueck, a.roh, zusatz('zurueck', weg, zeit, nr));
    if (!offen) throw new Sendefehler('adresse', 'Unter dieser Adresse antwortet etwas anderes als deine Projektseite.');
    const r = auspacken(offen).kopf;
    if (r.fehler === 'nummer' && nochmal && Number.isSafeInteger(r.letzte)) { nummer = r.letzte; return sende(was, kopf, stuecke, false); }
    if (r.fehler === 'uhr') throw new Sendefehler('uhr', `Die Uhren gehen ${Math.round(Math.abs(jetzt() - r.zeit) / 60_000)} Minuten auseinander: am PC ist es ${uhrzeit(jetzt())}, auf Unraid ${uhrzeit(r.zeit)}. Bitte die falsche Uhr stellen, vorher wird nichts übertragen.`);
    if (r.fehler === 'voll') throw new Sendefehler('voll', 'Auf Unraid ist zu wenig Speicher frei. Der letzte Stand bleibt dort sichtbar.');
    if (r.fehler) throw new Sendefehler('abgelehnt', 'Unraid hat eine Nachricht abgelehnt (' + String(r.fehler).slice(0, 40) + '). Laufen am PC und auf Unraid verschiedene Versionen?');
    return r;
  }
  return { sende, statistik };
}
