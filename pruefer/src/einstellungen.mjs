// Limits, places and addresses. Everything that differs between the PC, a combined image and the tests stands here.
import { readFileSync } from 'node:fs';

const MB = 1024 * 1024, MINUTE = 60_000, STUNDE = 60 * MINUTE;

export const GRENZEN = {
  // one project folder: a hostile or broken one must neither hang the run nor fill the memory
  tiefe: 10, eintraege: 60_000, dateien: 500, sammelnMs: 3 * MINUTE,
  sperrdatei: 20 * MB, textdatei: 1 * MB, projektMenge: 80 * MB,
  pfadLaenge: 250,
  scanMs: 5 * MINUTE, imageMs: 5 * MINUTE, datenbankMs: 20 * MINUTE, werkzeugAusgabe: 200 * MB,
  // what ends up in the result file; the web server refuses a larger one
  funde: 400, geheimnisse: 200, lizenzen: 200, meldungen: 60, orte: 30, luecken: 25, text: 300,
};

export const ZEITEN = {
  takt: 24 * STUNDE, // daily
  fehlversuche: [30 * MINUTE, STUNDE, 2 * STUNDE, 4 * STUNDE, 8 * STUNDE],
  frisch: 6 * STUNDE, // a copy younger than this is not asked for again
  frischNeueste: 20 * STUNDE,
  notvorrat: 72 * STUNDE, // how old a copy may be when its source does not answer
  sichtbar: 5000, // a run counts as running at least this long, the page asks every two seconds
  bald: 90 * 24 * STUNDE, // end of support is reported this long before
};

export const ADRESSEN = {
  osv: 'https://osv-vulnerabilities.storage.googleapis.com',
  kev: 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json',
  epss: 'https://epss.empiricalsecurity.com/epss_scores-current.csv.gz',
  ende: 'https://endoflife.date/api',
  npm: 'https://registry.npmjs.org',
  nuget: 'https://azuresearch-usnc.nuget.org/query',
  nugetLizenz: 'https://api.nuget.org/v3/registration5-gz-semver2',
  maven: 'https://repo1.maven.org/maven2',
  mavenGoogle: 'https://dl.google.com/dl/android/maven2',
  bsi: 'https://wid.cert-bund.de/content/public/securityAdvisory',
  bsiFrei: 'https://wid.cert-bund.de/.well-known/csaf/white/index.txt',
  pypi: 'https://pypi.org/pypi',
  go: 'https://proxy.golang.org',
  registry: { 'docker.io': 'https://registry-1.docker.io', 'ghcr.io': 'https://ghcr.io', 'mcr.microsoft.com': 'https://mcr.microsoft.com', 'quay.io': 'https://quay.io' },
  anmeldung: { 'docker.io': 'https://auth.docker.io/token?service=registry.docker.io', 'ghcr.io': 'https://ghcr.io/token?service=ghcr.io', 'quay.io': 'https://quay.io/v2/auth?service=quay.io' },
};

// Fewest entries a downloaded database must have. The real ones hold far more; an emptied one must not pass as "nothing found".
export const MINDESTENS = { npm: 50_000, NuGet: 500, Go: 1000, PyPI: 5000, 'crates.io': 500, Packagist: 1000, RubyGems: 300, Maven: 1000, Pub: 3, Hex: 10, GIT: 50_000, bsi: 10_000, kev: 1000, epss: 100_000, trivyBytes: 100 * MB };

/** Settings of this process. PRUEFER_TEST names a JSON file with other addresses and minimums, for the tests only. */
export function einstellungen(env = process.env) {
  const e = {
    projekte: env.PRUEFER_PROJEKTE || '/projekte', weitere: env.PRUEFER_WEITERE || null, ergebnis: env.PRUEFER_ERGEBNIS || '/ergebnis', datenbank: env.PRUEFER_DATENBANK || '/datenbank',
    // address to listen on; unset means all of them, the combined image sets the loopback
    adresse: env.PRUEFER_ADRESSE || undefined, port: Number(env.PRUEFER_PORT || 8080), osv: env.PRUEFER_OSV || 'osv-scanner', trivy: env.PRUEFER_TRIVY || 'trivy', 
    // set and empty: no search for passwords and keys (the server image has no source code to search)
    gitleaks: env.PRUEFER_GITLEAKS ?? 'gitleaks',
    adressen: ADRESSEN, mindestens: MINDESTENS, zeiten: ZEITEN,
  };
  if (env.PRUEFER_TEST) {
    const t = JSON.parse(readFileSync(env.PRUEFER_TEST, 'utf8'));
    for (const teil of ['adressen', 'mindestens', 'zeiten']) e[teil] = { ...e[teil], ...t[teil] };
  }
  return e;
}

/** An error whose text is meant for the page: a short German sentence. */
export class Klartext extends Error {}
