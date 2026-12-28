// Vulnerabilities in images: Trivy reads them straight from the registry, without Docker.
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { liesJson, schreibe } from './ablage.mjs';
import { GRENZEN, Klartext } from './einstellungen.mjs';
import { starte } from './prozess.mjs';
import { vergleich } from './versionen.mjs';

const STUFEN = { CRITICAL: 'kritisch', HIGH: 'hoch', MEDIUM: 'mittel', LOW: 'niedrig' };
const LEISE = ['--quiet', '--disable-telemetry', '--skip-version-check'];

// Known false alarms, each with its reason. They are left out for these files or packages only.
const FEHLALARME = [
  // gosu only changes the user and starts a program. Its makers do not rebuild it for flaws in Go parts it never calls:
  // https://github.com/tianon/gosu/blob/master/SECURITY.md
  (r) => r.Type === 'gobinary' && /(^|\/)gosu$/.test(r.Target ?? ''),
  // header files of the Linux kernel, not the kernel: a container always runs on the kernel of its host
  (r, v) => r.Class === 'os-pkgs' && /^linux-(libc-dev|headers)/.test(v?.PkgName ?? ''),
];

export function trivy({ e, melde }) {
  const cache = join(e.datenbank, 'trivy'), zettel = join(cache, 'db', 'metadata.json');
  let bereit = null;

  const ganz = async () => { const m = await liesJson(zettel), db = await stat(join(cache, 'db', 'trivy.db')).catch(() => null); return m?.UpdatedAt && db && db.size >= e.mindestens.trivyBytes ? m : null; };

  /** Brings the database up to date; returns its date. Throws without a whole, recent one. */
  async function datenbank() {
    if (bereit) return bereit;
    await mkdir(join(e.datenbank, 'tmp'), { recursive: true });
    const vorher = await ganz();
    if (!vorher || !(Date.parse(vorher.NextUpdate) > Date.now())) {
      // a damaged file would otherwise be kept, because its note says it is current
      if (!vorher) await rm(join(cache, 'db'), { recursive: true, force: true });
      const a = await starte(e.trivy, ['image', '--download-db-only', '--cache-dir', cache, ...LEISE], { ms: GRENZEN.datenbankMs, env: umgebung() }).catch((fehler) => ({ code: -1, fehlertext: fehler.message }));
      melde(a.code === 0 ? 'Datenbank für Images geladen.' : 'Datenbank für Images nicht geladen: ' + a.fehlertext.split('\n').at(-1).slice(0, 300));
    }
    const m = await ganz();
    if (!m || Date.now() - Date.parse(m.UpdatedAt) > e.zeiten.notvorrat) throw new Klartext('Die Datenbank der Sicherheitslücken für Images ließ sich nicht laden.');
    return (bereit = m.UpdatedAt);
  }

  const umgebung = () => ({ TMPDIR: join(e.datenbank, 'tmp'), HOME: join(e.datenbank, 'tmp') });

  /** Vulnerabilities of one image, by its digest: { funde: [{ id, paket, version, behoben, stufe, titel, datei }], os, vorbei }. */
  async function pruefe(img, digest) {
    const db = await datenbank();
    const datei = join(e.datenbank, 'images', createHash('sha256').update(img.host + '/' + img.pfad + '@' + digest + ' ' + db + ' ' + FASSUNG).digest('hex') + '.json');
    const da = await liesJson(datei);
    if (da?.funde) return da;
    const ordner = await mkdtemp(join(e.datenbank, 'tmp', 'image-')), aus = join(ordner, 'ergebnis.json');
    try {
      const a = await starte(e.trivy, ['image', '--image-src', 'remote', '--scanners', 'vuln', '--skip-db-update', '--skip-java-db-update', '--offline-scan', '--no-progress', '--cache-dir', cache, ...LEISE,
        '--format', 'json', '--output', aus, `${img.host}/${img.pfad}@${digest}`], { ms: GRENZEN.imageMs, env: umgebung() });
      if (a.code !== 0) throw new Error('Trivy endete mit ' + a.code + ': ' + a.fehlertext.split('\n').at(-1).slice(0, 300));
      if ((await stat(aus)).size > GRENZEN.werkzeugAusgabe) throw new Error('Ausgabe von Trivy zu groß');
      const j = JSON.parse(await readFile(aus, 'utf8'));
      if (!j.ArtifactName) throw new Error('Trivy lieferte kein Ergebnis');
      const ergebnis = auswerten(j);
      await schreibe(datei, JSON.stringify(ergebnis));
      return ergebnis;
    } finally { await rm(ordner, { recursive: true, force: true }); }
  }

  return { datenbank, pruefe, neuerLauf: () => { bereit = null; } };
}

// Raise this whenever auswerten() keeps something else: results kept from an older version are then worked out again.
const FASSUNG = 2;

/** One repair per supported line ("1.26.12, 1.27.5"): the lowest above the installed version is the one that fits. */
function repariert(v) {
  const alle = String(v.FixedVersion ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (alle.length < 2) return alle[0] ?? null;
  const hoeher = alle.filter((s) => vergleich(s, v.InstalledVersion) > 0).sort(vergleich);
  return hoeher[0] ?? alle.at(-1);
}

export function auswerten(j) {
  const funde = [];
  for (const r of j.Results ?? []) for (const v of r.Vulnerabilities ?? []) {
    if (FEHLALARME.some((f) => f(r, v)) || typeof v.VulnerabilityID !== 'string') continue;
    funde.push({ id: v.VulnerabilityID, paket: String(v.PkgName ?? ''), version: String(v.InstalledVersion ?? ''), behoben: repariert(v),
      stufe: STUFEN[v.Severity] ?? 'unbekannt', titel: String(v.Title ?? v.VulnerabilityID), datei: r.Class === 'os-pkgs' ? null : String(v.PkgPath || r.Target || '') });
  }
  const os = j.Metadata?.OS;
  return { funde, os: os?.Family ? os.Family + ' ' + (os.Name ?? '') : null, vorbei: os?.EOSL === true };
}
