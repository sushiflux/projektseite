// The sources of the server image: GitHub and the PC, joined into one project tree.
//   quellen({ e, verbindung, zugang, melde }) -> { empfang(req, res), github, pc(), ende(), bereit }
// e is what einstellungen.mjs returns; verbindung is what verbindung.mjs returns; zugang is what zugang.mjs returns.
import { github } from './github.mjs';
import { pcQuelle } from './pc.mjs';
import { zusammen } from './zusammen.mjs';

const TAKT = 20_000, AUFRAEUMEN = 6 * 3600_000;

export function quellen({ e, verbindung, zugang, melde = () => {}, jetzt = Date.now, githubTakt, githubAdresse }) {
  const z = zusammen({ projekte: e.projekte, daten: e.daten, melde, jetzt });
  const bereit = z.start();
  bereit.catch((f) => melde('Der Ordner für die Projekte ist nicht benutzbar (' + (f.code ?? f.name) + '). Bitte die Rechte des Datenordners prüfen.'));
  const pc = pcQuelle({ verbindung, z, bereit, melde, jetzt });
  const gh = github({ z, zugang, ordner: e.daten, melde, jetzt, ...(githubTakt ? { takt: githubTakt } : {}), ...(githubAdresse ? { adresse: githubAdresse } : {}) });
  gh.start(bereit);
  // how long ago the PC was last heard of also counts while nothing arrives
  const still = (tun) => () => { tun().catch(() => {}); };
  const uhren = [setInterval(still(z.herkunft), TAKT), setInterval(still(z.aufraeumen), AUFRAEUMEN)];
  return {
    bereit, empfang: pc.empfang, github: gh,
    /** For the page: how many projects the PC sends and when it was last heard of. */
    pc() {
      const da = Object.values(z.projekte()).filter((p) => p.pc && !p.pc.weg), zeiten = Object.values(z.projekte()).map((p) => p.pc?.geprueft ?? 0);
      return { projekte: da.length, kontakt: Math.max(0, ...zeiten) || null };
    },
    async ende() { uhren.forEach(clearInterval); await gh.ende(); await z.ende().catch(() => {}); },
  };
}
