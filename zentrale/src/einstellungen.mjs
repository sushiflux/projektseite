// All settings of the server image. They come from the environment only; every one may also be given as <NAME>_FILE.
import { readFileSync } from 'node:fs';
import { isIPv4, isIPv6 } from 'node:net';

/** Settings that cannot be used. Its text names every problem in German and never contains a value that could be secret. */
export class Startfehler extends Error {
  constructor(saetze) { super(saetze.join('\n')); this.name = 'Startfehler'; this.saetze = saetze; }
}

const KONTO = /^[A-Za-z0-9](?:-?[A-Za-z0-9]){0,38}$/;
const REPO = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/;
const NAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;
// what the web server accepts as a project, without anything that is special in a path or on Windows
const ORDNER = /^(?![._ ])[^/\\:*?"<>|\u0000-\u001f\u007f]{1,100}(?<![. ])$/;

/** A secret that no log, JSON or console output of the object around it shows. */
const versteckt = (o, name, wert) => Object.defineProperty(o, name, { value: wert, enumerable: false });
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

/** 32 bytes as 64 hex characters or as Base64 (both alphabets), otherwise null. */
function schluessel32(s) {
  if (/^[0-9a-f]{64}$/i.test(s)) return Buffer.from(s, 'hex');
  const b = /^[A-Za-z0-9+/_-]{43}=?$/.test(s) ? Buffer.from(s, 'base64') : null;
  return b?.length === 32 ? b : null;
}

export function einstellungen(env = process.env) {
  const fehler = [];
  function wert(name) {
    const direkt = (env[name] ?? '').trim(), datei = (env[name + '_FILE'] ?? '').trim();
    if (!datei) return direkt;
    if (direkt) { fehler.push(`${name} und ${name}_FILE sind beide gesetzt. Bitte nur eines davon angeben.`); return ''; }
    let inhalt;
    try { inhalt = readFileSync(datei, 'utf8').trim(); } catch (f) { fehler.push(`Die Datei aus ${name}_FILE ist nicht lesbar (${f.code ?? 'unbekannter Fehler'}).`); return ''; }
    // an empty file is a mistake; read as "not set" it would switch a source off without a word
    if (!inhalt) fehler.push(`Die Datei aus ${name}_FILE ist leer.`);
    return inhalt;
  }

  const adressen = [];
  const angaben = teile(wert('ADRESSEN'));
  if (!angaben.length && !fehler.some((f) => f.includes('ADRESSEN'))) fehler.push('ADRESSEN fehlt: Unter welchen Namen oder IP-Adressen wird die Seite aufgerufen? Beispiel: ADRESSEN=192.0.2.10,projekte.example.org');
  for (const a of angaben) {
    const gelesen = adresse(a);
    if (gelesen) adressen.push(gelesen);
    else fehler.push(`ADRESSEN enthält „${a.slice(0, 100)}“. Erlaubt sind nur Namen oder IP-Adressen, ohne http:// und ohne Pfad.`);
  }

  let github = null;
  const token = wert('GITHUB_SCHLUESSEL'), konto = wert('GITHUB_KONTO'), liste = teile(wert('GITHUB_PROJEKTE')), privat = wert('GITHUB_PRIVAT') || 'intern';
  if (token) {
    if (!/^[\x21-\x7e]{20,500}$/.test(token)) fehler.push('GITHUB_SCHLUESSEL sieht nicht wie ein Schlüssel von GitHub aus (Leerzeichen, Umbruch oder falsche Länge).');
    if (!konto) fehler.push('GITHUB_KONTO fehlt. Es wird gebraucht, sobald GITHUB_SCHLUESSEL gesetzt ist.');
    else if (!KONTO.test(konto)) fehler.push('GITHUB_KONTO ist kein gültiger Kontoname bei GitHub.');
    if (!REPO.test(privat)) fehler.push('GITHUB_PRIVAT ist kein gültiger Repo-Name.');
    if (!liste.length) fehler.push('GITHUB_PROJEKTE fehlt. Es wird gebraucht, sobald GITHUB_SCHLUESSEL gesetzt ist. Beispiel: GITHUB_PROJEKTE=repo-eins,repo-zwei=Ordnername');
    const projekte = [], ordnerNamen = new Set();
    for (const eintrag of liste) {
      const i = eintrag.indexOf('='), repo = (i < 0 ? eintrag : eintrag.slice(0, i)).trim(), ordner = i < 0 ? repo : eintrag.slice(i + 1).trim();
      if (!REPO.test(repo)) fehler.push(`GITHUB_PROJEKTE: „${repo.slice(0, 100)}“ ist kein gültiger Repo-Name (nur der Name, ohne Konto).`);
      else if (!ORDNER.test(ordner)) fehler.push(`GITHUB_PROJEKTE: „${ordner.slice(0, 100)}“ ist kein erlaubter Ordnername.`);
      else if (ordnerNamen.has(ordner.toLowerCase())) fehler.push(`GITHUB_PROJEKTE nennt den Ordner „${ordner}“ doppelt.`);
      else { ordnerNamen.add(ordner.toLowerCase()); projekte.push({ repo, ordner }); }
    }
    github = versteckt({ konto, privat, projekte }, 'schluessel', token);
  }

  let pc = null;
  const gemeinsam = wert('PC_SCHLUESSEL');
  if (gemeinsam) {
    const s = schluessel32(gemeinsam);
    if (!s) fehler.push('PC_SCHLUESSEL muss aus 32 zufälligen Bytes bestehen, als 64 Zeichen Hex oder als Base64.');
    pc = versteckt({}, 'schluessel', s);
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
    adressen, github, pc, puid, pgid, tz: tz || null,
    // places inside the image; only the tests use other ones
    projekte: env.ZENTRALE_PROJEKTE || '/projekte', daten: env.ZENTRALE_DATEN || '/daten/zentrale', port: Number(env.ZENTRALE_PORT || 8090),
  };
}
