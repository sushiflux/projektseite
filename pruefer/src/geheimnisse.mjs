// Passwords and keys in files Git knows. Gitleaks looks for them in a copy that is deleted at once. It only reports the rule, the
// file and the line, so the value never gets into a result, a message or an argument.
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { liesJson, schreibe } from './ablage.mjs';
import { istProbe } from './auswahl.mjs';
import { GRENZEN } from './einstellungen.mjs';
import { gitIndex } from './lesen/git.mjs';
import { starte } from './prozess.mjs';

const HIER = dirname(fileURLToPath(import.meta.url));
const FASSUNG = 3; // raise it with every new version of Gitleaks and every change of the rules
const MB = 1024 * 1024;
const BINAER = /\.(png|jpe?g|gif|bmp|ico|icns|webp|avif|tiff?|psd|svgz|woff2?|ttf|otf|eot|mp[34]|m4a|ogg|wav|webm|mov|avi|mkv|pdf|docx?|xlsx?|pptx?|zip|gz|tgz|bz2|xz|7z|rar|jar|aar|apk|exe|dll|so|dylib|lib|pdb|obj|o|a|bin|dat|wasm|class|nupkg|snupkg|msi|iso|step|stp|stl|3mf|3dm|brep|glb|fbx|blend|usd[acz]?|exr|hdr|db|sqlite3?|pyc)$/i;
const ZERTIFIKAT = /\.(p12|pfx)$/i;
// would make Gitleaks leave something out
const AUSNAHMEN = /(^|\/)\.gitleaks(ignore|\.toml)$/i;

// Rules for a form only one provider uses, with the name shown. Everything else is a suspicion.
const SICHER = [
  [/^github-/, 'GitHub-Token'], [/^gitlab-/, 'GitLab-Token'], [/^private-key$/, 'Privater Schlüssel'], [/^aws-/, 'AWS-Schlüssel'], [/^anthropic-/, 'Anthropic-Schlüssel'], [/^openai-/, 'OpenAI-Schlüssel'],
  [/^gcp-api-key$/, 'Google-API-Schlüssel'], [/^slack-/, 'Slack-Zugang'], [/^stripe-/, 'Stripe-Schlüssel'], [/^npm-access-token$/, 'npm-Token'], [/^pypi-/, 'PyPI-Token'], [/^rubygems-/, 'RubyGems-Token'],
  [/^huggingface-/, 'Hugging-Face-Token'], [/^sendgrid-/, 'SendGrid-Schlüssel'], [/^sendinblue-/, 'Brevo-Schlüssel'], [/^shopify-/, 'Shopify-Schlüssel'], [/^digitalocean-/, 'DigitalOcean-Token'], [/^databricks-/, 'Databricks-Token'],
  [/^doppler-/, 'Doppler-Token'], [/^dynatrace-/, 'Dynatrace-Token'], [/^grafana-/, 'Grafana-Schlüssel'], [/^linear-api-key$/, 'Linear-Schlüssel'], [/^notion-/, 'Notion-Token'], [/^planetscale-/, 'PlanetScale-Zugang'],
  [/^postman-/, 'Postman-Schlüssel'], [/^pulumi-/, 'Pulumi-Token'], [/^sentry-(org|user)-token$/, 'Sentry-Token'], [/^twilio-/, 'Twilio-Schlüssel'], [/^vault-/, 'Vault-Token'], [/^1password-/, '1Password-Schlüssel'],
  [/^age-secret-key$/, 'age-Schlüssel'], [/^artifactory-/, 'Artifactory-Zugang'], [/^clojars-/, 'Clojars-Token'], [/^cloudflare-origin-ca-key$/, 'Cloudflare-Schlüssel'], [/^flyio-/, 'Fly.io-Token'], [/^heroku-api-key-v2$/, 'Heroku-Schlüssel'],
  [/^infracost-/, 'Infracost-Schlüssel'], [/^perplexity-/, 'Perplexity-Schlüssel'], [/^hashicorp-tf-api-token$/, 'Terraform-Token'], [/^microsoft-teams-webhook$/, 'Teams-Webhook'], [/^octopus-/, 'Octopus-Schlüssel'], [/^openshift-/, 'OpenShift-Token'],
];
const VERDACHT = {
  'generic-api-key': 'Passwort oder Schlüssel', jwt: 'Anmelde-Token (JWT)', 'jwt-base64': 'Anmelde-Token (JWT)', 'curl-auth-header': 'Zugang in einem curl-Aufruf', 'curl-auth-user': 'Zugang in einem curl-Aufruf',
  'kubernetes-secret-yaml': 'Kubernetes-Geheimnis', 'nuget-config-password': 'NuGet-Passwort', 'hashicorp-tf-password': 'Terraform-Passwort', 'pkcs12-file': 'Zertifikat mit Schlüssel',
};
export function einordnung(regel) {
  const s = SICHER.find(([r]) => r.test(regel));
  if (s) return { art: s[1], sicher: true };
  if (Object.hasOwn(VERDACHT, regel)) return { art: VERDACHT[regel], sicher: false };
  const wer = regel.split('-')[0].replace(/[^a-z0-9]/gi, '');
  return { art: wer ? wer.charAt(0).toUpperCase() + wer.slice(1) + '-Schlüssel' : 'Unbekannter Schlüssel', sicher: false };
}

/**
 * The rule for passwords of any form also takes names: KEY = "app.menu.collapsed". A line that only speaks of a key, and in which no
 * longer word holds a digit, holds no key: real ones are random.
 */
export const nurName = (zeile) => !/passw|pwd|secret|token|credential|geheim|kennwort|auth/i.test(zeile) && !(zeile.match(/[A-Za-z0-9+/=]{10,}/g) ?? []).some((w) => /\d/.test(w));

/** Lines of a .gitleaksignore: "file:rule:line", also with a commit in front. */
const ausnahmen = (text) => new Set(text.split(/\r?\n/).map((z) => z.trim()).filter((z) => z && !z.startsWith('#')).map((z) => z.replace(/^[0-9a-f]{40}:/, '')));

const inGruppen = async (liste, n, tun) => { let i = 0; await Promise.all(Array.from({ length: Math.min(n, liste.length) }, async () => { while (i < liste.length) await tun(liste[i++]); })); };

export function geheimnisse({ e }) {
  const abbild = (projekt) => join(e.datenbank, 'geheimnisse', createHash('sha256').update(projekt).digest('hex') + '.json');

  /** Copies the files, lets Gitleaks look and takes the copy away: Map(path -> [[rule, line, excepted in the line]]). */
  async function suche(kopien) {
    const wurzel = join(e.datenbank, 'tmp');
    await mkdir(wurzel, { recursive: true });
    const ordner = await mkdtemp(join(wurzel, 'geheim-'));
    try {
      const quelle = join(ordner, 'q'), aus = join(ordner, 'ergebnis.json'), nach = new Map();
      for (const [i, k] of kopien.entries()) {
        // the name stays, because some rules depend on it; the number keeps "A" and "a", or a file and a folder, apart
        const ort = join(quelle, String(i), k.pfad);
        await mkdir(dirname(ort), { recursive: true, mode: 0o700 });
        await writeFile(ort, k.inhalt, { mode: 0o600 });
      }
      const a = await starte(e.gitleaks, ['dir', '--config', join(HIER, 'gitleaks.toml'), '--redact', '--no-banner', '--log-level', 'fatal', '--exit-code', '3', '--ignore-gitleaks-allow', '--gitleaks-ignore-path', ordner,
        '--report-format', 'template', '--report-template', join(HIER, 'gitleaks.tmpl'), '--report-path', aus, quelle], { ms: GRENZEN.scanMs, env: { TMPDIR: ordner, HOME: ordner } });
      // its own words stay out of the message, they could quote a line
      if (a.code !== 0 && a.code !== 3) throw new Error('Gitleaks endete mit ' + a.code);
      if ((await stat(aus)).size > 20 * MB) throw new Error('Ausgabe von Gitleaks zu groß');
      const funde = JSON.parse(await readFile(aus, 'utf8'));
      if (!Array.isArray(funde) || (a.code === 3) !== funde.length > 0) throw new Error('Gitleaks lieferte kein Ergebnis');
      for (const [regel, datei, zeile] of funde) {
        const nummer = /^(\d+)\//.exec(String(datei).slice(quelle.length + 1))?.[1], k = kopien[Number(nummer)];
        if (!k || typeof regel !== 'string' || !Number.isInteger(zeile)) throw new Error('Gitleaks nannte eine unbekannte Datei');
        const text = k.inhalt.toString('utf8').split('\n')[Math.max(0, zeile - 1)] ?? '';
        if (regel === 'generic-api-key' && nurName(text)) continue;
        const liste = nach.get(k.pfad) ?? nach.set(k.pfad, []).get(k.pfad);
        if (liste.length < 200) liste.push([regel, zeile, text.includes('gitleaks:allow')]);
      }
      return nach;
    } finally { await rm(ordner, { recursive: true, force: true }); }
  }

  /**
   * { stand: 'ok' | 'nichts', funde: [{ art, datei, zeile, sicher }], ausgenommen, proben, zuGross: [path], unlesbar: [path] }.
   * Files that did not change since the last time are not read again.
   */
  async function pruefe(quelle, projekt) {
    let roh;
    try { roh = await quelle.lesen(projekt, '.git/index', 64 * MB); } catch (fehler) { if (fehler.grund === 'weg') return { stand: 'nichts', funde: [], ausgenommen: 0, proben: 0, zuGross: [], unlesbar: [] }; throw new Error('Die Dateiliste von Git ist nicht lesbar'); }
    const einstellung = await quelle.lesen(projekt, '.git/config', MB).then(String, () => '');
    const alle = gitIndex(roh, /^\s*objectformat\s*=\s*sha256\s*$/im.test(einstellung) ? 32 : 20);
    if (alle.length > GRENZEN.eintraege) throw new Error('Git kennt zu viele Dateien');
    const pfade = alle.filter((p) => p.length <= 1000 && !/[\u0000-\u001f\u007f]/.test(p) && !BINAER.test(p) && !AUSNAHMEN.test(p) && !p.split('/').some((t) => !t || t === '.' || t === '..' || t.toLowerCase() === '.git'));
    const alt = await liesJson(abbild(projekt)), bekannt = new Map(alt?.fassung === FASSUNG ? alt.dateien : []), jetzt = new Map(), offen = [], zuGross = [], unlesbar = [];
    await inGruppen(pfade, 32, async (pfad) => {
      const z = await quelle.zustand(projekt, pfad), da = bekannt.get(pfad);
      if (!z) return; // deleted, or a link by now
      if (z.groesse > 10 * MB) { zuGross.push(pfad); return; }
      if (da && da[0] === z.groesse && da[1] === z.zeit) jetzt.set(pfad, da); else offen.push({ pfad, ...z });
    });
    offen.sort((a, b) => (a.pfad < b.pfad ? -1 : 1));
    while (offen.length) {
      // in portions, so that neither the memory nor the disk fills up
      const teil = [];
      let menge = 0;
      while (offen.length && teil.length < 1500 && (menge === 0 || menge + offen[0].groesse < 40 * MB)) { menge += offen[0].groesse; teil.push(offen.shift()); }
      const kopien = [];
      await inGruppen(teil, 16, async (d) => {
        let inhalt;
        try { inhalt = await quelle.lesen(projekt, d.pfad, 10 * MB); } catch (fehler) { if (fehler.grund !== 'weg' && fehler.grund !== 'verweis') unlesbar.push(d.pfad); return; }
        // text in UTF-16 would look like a binary file
        if (inhalt[0] === 0xff && inhalt[1] === 0xfe) inhalt = Buffer.from(inhalt.toString('utf16le'));
        jetzt.set(d.pfad, [d.groesse, d.zeit, []]);
        if (ZERTIFIKAT.test(d.pfad) || !inhalt.subarray(0, 8000).includes(0)) kopien.push({ pfad: d.pfad, inhalt });
      });
      if (kopien.length) for (const [pfad, funde] of await suche(kopien)) jetzt.get(pfad)[2] = funde;
    }
    await schreibe(abbild(projekt), JSON.stringify({ fassung: FASSUNG, dateien: [...jetzt] }));

    const eigene = alle.includes('.gitleaksignore') ? ausnahmen(await quelle.lesen(projekt, '.gitleaksignore', MB).then(String, () => '')) : new Set(), funde = new Map();
    let ausgenommen = 0, proben = 0;
    for (const [datei, [, , liste]] of [...jetzt].sort(([a], [b]) => (a < b ? -1 : 1))) for (const [regel, zeile, imText] of liste) {
      if (imText || eigene.has(`${datei}:${regel}:${zeile}`)) { ausgenommen++; continue; }
      const f = { ...einordnung(regel), datei, zeile }, k = datei + '|' + zeile, da = funde.get(k);
      if (!f.sicher && istProbe(datei)) { proben++; continue; }
      if (!da || (f.sicher && !da.sicher)) funde.set(k, { art: f.art, datei, zeile, sicher: f.sicher });
    }
    return { stand: 'ok', funde: [...funde.values()].sort((a, b) => b.sicher - a.sicher), ausgenommen, proben, zuGross, unlesbar };
  }
  return { pruefe };
}
