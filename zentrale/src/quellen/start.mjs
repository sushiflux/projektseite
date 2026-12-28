// The sources of the server image: GitHub and the PC, joined into one project tree.
//   quellen({ e, melde }) -> { empfang(req, res), ende(), bereit }
// e is what einstellungen.mjs returns: { github: null | { schluessel, konto, privat, projekte: [{ repo, ordner }] }, pc: null | { schluessel }, daten, projekte }
import { github } from './github.mjs';
import { pcQuelle } from './pc.mjs';
import { zusammen } from './zusammen.mjs';

const TAKT = 20_000, AUFRAEUMEN = 6 * 3600_000;

export function quellen({ e, melde = () => {}, jetzt = Date.now, githubTakt }) {
  const z = zusammen({ projekte: e.projekte, daten: e.daten, melde, jetzt });
  const bereit = z.start();
  bereit.catch((f) => melde('Der Ordner für die Projekte ist nicht benutzbar (' + (f.code ?? f.name) + '). Bitte die Rechte des Datenordners prüfen.'));
  const pc = pcQuelle({ schluessel: e.pc?.schluessel ?? null, z, bereit, melde, jetzt });
  const gh = e.github ? github({ e, z, melde, jetzt, ...(githubTakt ? { takt: githubTakt } : {}) }) : null;
  gh?.start(bereit);
  if (!e.github && !e.pc) melde('Weder GITHUB_SCHLUESSEL noch PC_SCHLUESSEL ist gesetzt: Es kommen keine Projekte an.');
  // how long ago the PC was last heard of also counts while nothing arrives
  const still = (tun) => () => { tun().catch(() => {}); };
  const uhren = [setInterval(still(z.herkunft), TAKT), setInterval(still(z.aufraeumen), AUFRAEUMEN)];
  return {
    bereit, empfang: pc.empfang,
    async ende() { uhren.forEach(clearInterval); await gh?.ende(); await z.ende().catch(() => {}); },
  };
}
