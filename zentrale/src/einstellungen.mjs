// Settings of the server image that must be known before it starts. They come from the environment only; every one may also be
// given as <NAME>_FILE. GitHub and the PC are set up on the page.
import { readFileSync } from 'node:fs';
import { isIPv4, isIPv6 } from 'node:net';

/** Settings that cannot be used. Its text names every problem in German and never contains a value that could be secret. */
export class Startfehler extends Error {
  constructor(saetze) { super(saetze.join('\n')); this.name = 'Startfehler'; this.saetze = saetze; }
}

const NAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;
const teile = (s) => s.split(',').map((t) => t.trim()).filter(Boolean);

/** "host", "host:port", an IPv4 or IPv6 address (with a port only in brackets); null when it is none of them. */
export function adresse(s) {
  if (isIPv6(s)) return { name: '[' + s.toLowerCase() + ']', port: null };
  const m = /^(\[[^\]]+\]|[^:[\]]+)(?::(\d{1,5}))?$/.exec(s);
  if (!m) return null;
  const name = m[1].toLowerCase(), port = m[2] === undefined ? null : Number(m[2]);
  if (port !== null && (port < 1 || port > 65535)) return null;
  if (name.startsWith('[')) return isIPv6(name.slice(1, -1)) ? { name, port } : null;
  // only digits and dots, but no address: a typing error, not a name
  if (/^[\d.]+$/.test(name) ? !isIPv4(name) : !NAME.test(name)) return null;
  return { name, port };
}

export function einstellungen(env = process.env) {
  const fehler = [];
  function wert(name) {
    const direkt = (env[name] ?? '').trim(), datei = (env[name + '_FILE'] ?? '').trim();
    if (!datei) return direkt;
    if (direkt) { fehler.push(`${name} und ${name}_FILE sind beide gesetzt. Bitte nur eines davon angeben.`); return ''; }
    let inhalt;
    try { inhalt = readFileSync(datei, 'utf8').trim(); } catch (f) { fehler.push(`Die Datei aus ${name}_FILE ist nicht lesbar (${f.code ?? 'unbekannter Fehler'}).`); return ''; }
    // an empty file is a mistake and must not pass as "not set"
    if (!inhalt) fehler.push(`Die Datei aus ${name}_FILE ist leer.`);
    return inhalt;
  }

  // own names of the page; IP addresses always work, see image/nginx.conf
  const adressen = [];
  for (const a of teile(wert('ADRESSEN'))) {
    const gelesen = adresse(a);
    if (gelesen) adressen.push(gelesen);
    else fehler.push(`ADRESSEN enthält „${a.slice(0, 100)}“. Erlaubt sind nur Namen oder IP-Adressen, ohne http:// und ohne Pfad.`);
  }

  // The start script switches to these users; checked here so that every wrong setting is reported at once
  const nummer = (name, vorgabe) => {
    const s = wert(name) || vorgabe;
    if (/^\d{1,9}$/.test(s) && Number(s) > 0) return Number(s);
    fehler.push(`${name} muss eine Zahl über 0 sein. Als root (0) läuft die Seite nicht.`);
    return null;
  };
  const puid = nummer('PUID', '99'), pgid = nummer('PGID', '100'), tz = wert('TZ');
  if (tz) try { new Intl.DateTimeFormat('de', { timeZone: tz }); } catch { fehler.push('TZ ist keine bekannte Zeitzone. Beispiel: TZ=Europe/Berlin'); }

  if (fehler.length) throw new Startfehler(fehler);
  return {
    adressen, puid, pgid, tz: tz || null,
    // places inside the image; only the tests use other ones
    projekte: env.ZENTRALE_PROJEKTE || '/projekte', daten: env.ZENTRALE_DATEN || '/daten/zentrale', port: Number(env.ZENTRALE_PORT || 8090),
  };
}
