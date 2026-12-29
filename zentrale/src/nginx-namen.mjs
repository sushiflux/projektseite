// Prints the names from ADRESSEN as lines for the map $eigener_name in image/nginx.conf, nothing without the setting. The
// start script runs this before nginx starts: with wrong settings it prints the reasons and ends with 1, and nothing is ever served.
import { einstellungen, Startfehler } from './einstellungen.mjs';

const wort = (s) => s.replace(/[.[\]]/g, '\\$&');

/** Only letters, digits, "-", ".", ":" and brackets can get this far (see adresse()), so nothing can leave the quotes. */
export const zeilen = (adressen) => adressen.map(({ name, port }) => `"~*^${wort(name)}${port === null ? '(:[0-9]+)?' : ':' + port}$" 1;\n`).join('');

if (process.argv[1]?.replace(/\\/g, '/').endsWith('/nginx-namen.mjs')) {
  try { process.stdout.write(zeilen(einstellungen().adressen)); } catch (fehler) {
    if (!(fehler instanceof Startfehler)) throw fehler;
    console.error('Die Projektseite startet nicht:\n' + fehler.saetze.map((s) => '- ' + s).join('\n'));
    process.exitCode = 1;
  }
}
