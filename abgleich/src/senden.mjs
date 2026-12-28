// Talks to the receiver: one encrypted message after the other, every failure as a sentence the owner can do something with.
import { oeffnen, auspacken, packen, schluesselpaar, verschliessen, WEG, zusatz } from '../../zentrale/src/quellen/nachricht.mjs';

export class Sendefehler extends Error { constructor(art, text) { super(text); this.art = art; } }

/** http(s)://name[:port] and nothing else. */
export function adresseLesen(text) {
  const u = URL.parse(String(text ?? '').trim());
  if (!u || !['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.pathname !== '/' || u.search || u.hash) throw new Sendefehler('adresse', 'Die Adresse muss so aussehen: http://name-oder-ip:port');
  return u.origin;
}

const uhrzeit = (ms) => new Date(ms).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'medium' });

export function sender({ adresse, schluessel, jetzt = Date.now, frist = 90_000 }) {
  const ziel = adresseLesen(adresse), paar = schluesselpaar(schluessel);
  let nummer = 0;
  const statistik = { nachrichten: 0, bytes: 0 };

  async function sende(was, kopf, stuecke = [], nochmal = true) {
    const weg = WEG + was, zeit = jetzt();
    nummer = Math.max(nummer + 1, zeit * 1000);
    const nr = nummer, inhalt = verschliessen(paar.hin, packen(kopf, stuecke), zusatz('hin', weg, zeit, nr));
    let a, roh;
    try {
      a = await fetch(ziel + weg, { method: 'POST', body: inhalt, redirect: 'manual', signal: AbortSignal.timeout(frist), headers: { 'Content-Type': 'application/octet-stream', 'X-Zeit': String(zeit), 'X-Nummer': String(nr) } });
      const laenge = Number(a.headers.get('content-length') ?? 0);
      if (laenge > 16 * 1024 * 1024) throw new Error('groesse');
      roh = Buffer.from(await a.arrayBuffer());
    } catch (f) {
      const grund = f.name === 'TimeoutError' ? 'keine Antwort' : f.cause?.code ?? f.cause?.message ?? f.name;
      if (['ENOTFOUND', 'EAI_AGAIN'].includes(grund)) throw new Sendefehler('netz', 'Der Name von Unraid ist nicht auffindbar. Mit der IP-Adresse geht es sicher.');
      throw new Sendefehler('netz', /CERT|SELF_SIGNED|TLS|SSL/i.test(String(grund)) ? 'Das Zertifikat der Projektseite auf Unraid ist ungültig (' + grund + ').' : 'Unraid ist nicht erreichbar (' + grund + ').');
    }
    statistik.nachrichten++; statistik.bytes += inhalt.length;
    if (a.status !== 200) {
      let kennung = null;
      try { kennung = JSON.parse(roh.toString('utf8')).fehler; } catch { /* not one of ours */ }
      if (a.status === 403 && kennung === 'schluessel') throw new Sendefehler('schluessel', 'Unraid lehnt den Schlüssel ab. Dort muss als PC_SCHLUESSEL genau der Inhalt der Schlüsseldatei stehen.');
      if (a.status === 404 && kennung === 'aus') throw new Sendefehler('aus', 'Auf Unraid ist der Empfang nicht eingeschaltet: PC_SCHLUESSEL ist dort leer.');
      if (a.status === 421) throw new Sendefehler('name', 'Die Projektseite auf Unraid kennt diese Adresse nicht. Sie muss dort unter ADRESSEN stehen.');
      if (a.status === 413) throw new Sendefehler('groesse', 'Die Nachricht ist dem Server zu groß. Ein Proxy davor muss mindestens 9 MB durchlassen.');
      if (a.status === 503 || a.status === 429) throw new Sendefehler('beschaeftigt', 'Unraid ist gerade beschäftigt.');
      if (a.status >= 502) throw new Sendefehler('netz', 'Die Projektseite auf Unraid startet gerade oder ist ausgefallen (Status ' + a.status + ').');
      throw new Sendefehler('adresse', 'Unter dieser Adresse antwortet keine Projektseite, die Daten vom PC annimmt (Status ' + a.status + ').');
    }
    const offen = oeffnen(paar.zurueck, roh, zusatz('zurueck', weg, zeit, nr));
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
