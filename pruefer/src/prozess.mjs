// Runs one of the two scanners: arguments as an array, no shell, a small environment, a time limit.
import { spawn } from 'node:child_process';

const laufende = new Set();
export const alleBeenden = () => { for (const p of laufende) p.kill('SIGKILL'); };

/** { code, fehlertext }. Rejects when the program does not start or runs too long. */
export function starte(programm, argumente, { ms, env = {} }) {
  return new Promise((ok, nein) => {
    const p = spawn(programm, argumente, { shell: false, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: { PATH: process.env.PATH, ...env } });
    laufende.add(p);
    let fehlertext = '', zuLang = false;
    const uhr = setTimeout(() => { zuLang = true; p.kill('SIGKILL'); }, ms);
    p.stderr.on('data', (d) => { fehlertext = (fehlertext + d).slice(-4000); });
    p.on('error', (fehler) => { clearTimeout(uhr); laufende.delete(p); nein(fehler); });
    p.on('close', (code) => {
      clearTimeout(uhr);
      laufende.delete(p);
      if (zuLang) nein(new Error(programm + ' brauchte länger als ' + Math.round(ms / 1000) + ' Sekunden')); else ok({ code, fehlertext: fehlertext.trim() });
    });
  });
}
