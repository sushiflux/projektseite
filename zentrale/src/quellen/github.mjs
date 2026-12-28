// Reads the chosen repositories through the GitHub API, only reading and only from its one address. The tree of a repository
// lists every file with its checksum, so only what has changed is loaded. Messages name neither key nor file nor repository.
import { Readable } from 'node:stream';
import { setTimeout as warte } from 'node:timers/promises';
import { art, begrenzt, bereinigt, betretbar, GRENZEN, mussBereinigt, ohneZusammenstoss, passt, teilVon } from './erlaubt.mjs';
import { kennung } from './nachricht.mjs';
import { Quellenfehler } from './zusammen.mjs';

const MINUTE = 60_000, MB = 1024 * 1024;
const TAKT = 10 * MINUTE, UEBRIG = 100, GLEICHZEITIG = 4, MAX_ANTWORT = 40 * MB, MAX_EINTRAEGE = 100_000, MAX_ZWEIGE = 1500;
const SHA = /^[0-9a-f]{40}$/;
class Pause extends Error { constructor(bis) { super('pause'); this.bis = bis; } }

export function github({ e, z, melde = () => {}, jetzt = Date.now, takt = TAKT }) {
  const { konto, privat, projekte } = e.github, basis = new URL(e.github.adresse ?? 'https://api.github.com').origin;
  const marken = new Map(); // address -> { etag, wert }; an unchanged answer does not count against the limit
  let pauseBis = 0, beendet = false, zuletztGemeldet = '';
  const abbruch = new AbortController();

  async function hole(weg, accept) {
    let url = new URL(basis + weg);
    for (let sprung = 0; ; sprung++) {
      if (pauseBis > jetzt()) throw new Pause(pauseBis);
      const alt = accept ? null : marken.get(url.href);
      let a;
      try {
        a = await fetch(url, { redirect: 'manual', signal: AbortSignal.any([abbruch.signal, AbortSignal.timeout(5 * MINUTE)]),
          headers: { Authorization: 'Bearer ' + e.github.schluessel, Accept: accept ?? 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'node', ...(alt ? { 'If-None-Match': alt.etag } : {}) } });
      } catch { throw new Quellenfehler('netz', 'GitHub ist nicht erreichbar.'); }
      const uebrig = a.headers.get('x-ratelimit-remaining'), neu = Number(a.headers.get('x-ratelimit-reset')) * 1000;
      if (uebrig !== null && Number(uebrig) < UEBRIG && neu > jetzt()) pauseBis = Math.min(neu + 2000, jetzt() + 65 * MINUTE);
      if ([301, 302, 307, 308].includes(a.status)) {
        await a.body?.cancel();
        // a renamed repository; the key goes to no other address
        const ziel = URL.parse(a.headers.get('location') ?? '', url);
        if (!ziel || ziel.origin !== basis || sprung > 2) throw new Quellenfehler('umleitung', 'GitHub hat an eine fremde Adresse verwiesen. Das wurde abgelehnt.');
        url = ziel;
        continue;
      }
      if (a.status === 304 && alt) { await a.body?.cancel(); return alt.wert; }
      if (a.status !== 200) {
        await a.body?.cancel();
        const spaeter = Number(a.headers.get('retry-after'));
        if (a.status === 429 || (a.status === 403 && (spaeter > 0 || uebrig === '0'))) {
          pauseBis = Math.max(pauseBis, spaeter > 0 ? jetzt() + Math.min(spaeter * 1000, 65 * MINUTE) : uebrig === '0' && neu > jetzt() ? Math.min(neu + 2000, jetzt() + 65 * MINUTE) : jetzt() + MINUTE);
          throw new Pause(pauseBis);
        }
        if (a.status === 401) throw new Quellenfehler('schluessel', 'GitHub lehnt den Schlüssel ab. Er ist falsch oder abgelaufen.');
        if (a.status === 403) throw new Quellenfehler('rechte', 'Der GitHub-Schlüssel darf dieses Repo nicht lesen. Er braucht das Recht „Contents: read“.');
        if (a.status === 404) throw new Quellenfehler('fehlt', 'GitHub kennt dieses Repo nicht oder der Schlüssel ist dafür nicht freigegeben.');
        if (a.status === 409) throw new Quellenfehler('leer', 'Das Repo auf GitHub ist noch leer.');
        throw new Quellenfehler('netz', 'GitHub antwortet mit Status ' + a.status + '.');
      }
      if (accept) return a.body ? Readable.fromWeb(a.body) : Readable.from([]);
      const teile = [];
      let menge = 0;
      try { for await (const s of a.body) { menge += s.length; if (menge > MAX_ANTWORT) throw new Quellenfehler('gross', 'Die Antwort von GitHub ist zu groß.'); teile.push(s); } } catch (f) { throw f instanceof Quellenfehler ? f : new Quellenfehler('netz', 'Die Verbindung zu GitHub ist abgerissen.'); }
      let wert;
      try { wert = JSON.parse(Buffer.concat(teile).toString('utf8')); } catch { throw new Quellenfehler('inhalt', 'GitHub hat etwas Unverständliches geantwortet.'); }
      const etag = a.headers.get('etag');
      // trees are named by their content and asked for once; keeping them would only fill the memory
      if (etag && menge < 256 * 1024) marken.set(url.href, { etag, wert });
      return wert;
    }
  }
  const repoWeg = (repo) => `/repos/${encodeURIComponent(konto)}/${encodeURIComponent(repo)}`;

  /** Newest commit, also of one folder only: { zeit, baum } or null. */
  async function commit(repo, zweig, pfad) {
    const l = await hole(`${repoWeg(repo)}/commits?sha=${encodeURIComponent(zweig)}&per_page=1${pfad ? '&path=' + encodeURIComponent(pfad) : ''}`);
    const c = Array.isArray(l) ? l[0] : null;
    if (!c) return null;
    const zeit = Date.parse(c.commit?.committer?.date), baum = c.commit?.tree?.sha;
    if (!zeit || !SHA.test(baum ?? '')) throw new Quellenfehler('inhalt', 'GitHub hat etwas Unverständliches geantwortet.');
    return { zeit: Math.min(zeit, jetzt()), baum };
  }
  async function zweigVon(repo) {
    const r = await hole(repoWeg(repo));
    if (typeof r?.default_branch !== 'string' || !r.default_branch) throw new Quellenfehler('inhalt', 'GitHub hat etwas Unverständliches geantwortet.');
    return r.default_branch;
  }

  /** All entries below a tree as [path, mode, type, size, sha]. A tree too large for one answer is walked, but only where something allowed can lie. */
  async function baum(repo, wurzel, vor = '') {
    const aus = [];
    let fragen = 0;
    const lies = async (sha, alles) => {
      const t = await hole(`${repoWeg(repo)}/git/trees/${sha}${alles ? '?recursive=1' : ''}`);
      if (!Array.isArray(t?.tree)) throw new Quellenfehler('inhalt', 'GitHub hat etwas Unverständliches geantwortet.');
      return t;
    };
    const zuViel = () => new Quellenfehler('gross', 'Das Repo auf GitHub hat zu viele Dateien.');
    const nimm = (x, oben) => { if (aus.length >= MAX_EINTRAEGE) throw zuViel(); aus.push([oben + x.path, x.mode, x.type, x.size, x.sha]); };
    async function gehe(sha, oben, ganz) {
      if (++fragen > MAX_ZWEIGE || oben.split('/').length > GRENZEN.tiefe + 1) throw zuViel();
      if (ganz) { const t = await lies(sha, true); if (!t.truncated) { for (const x of t.tree) if (typeof x.path === 'string') nimm(x, oben); return; } }
      const t = await lies(sha, false);
      if (t.truncated) throw zuViel();
      for (const x of t.tree) {
        if (typeof x.path !== 'string') continue;
        if (x.type === 'tree' && SHA.test(x.sha)) { if (betretbar(oben + x.path)) await gehe(x.sha, oben + x.path + '/', true); } else nimm(x, oben);
      }
    }
    await gehe(wurzel, vor, true);
    return aus;
  }
  /** Ordinary files that may travel, as [path, size, time, null, git's checksum]. Links and submodules are no files. */
  const brauchbar = (eintraege, zeit, will) => eintraege.filter(([pfad, modus, typ, groesse, sha]) => typ === 'blob' && (modus === '100644' || modus === '100755') && SHA.test(sha) && passt(art(pfad), groesse) && will(art(pfad)))
    .map(([pfad, , , groesse, sha]) => [pfad, groesse, zeit, null, sha]);

  /** Loads what is not there yet. The first failure stops the rest; what has arrived stays and is not loaded again. */
  async function lade(repoVon, liste, ganz) {
    const offen = [...new Map(liste.map((x) => [x[4], x])).values()].sort((a, b) => a[1] - b[1]);
    if (!offen.length) return;
    await z.platz(offen.reduce((s, x) => s + x[1], 0), new Set(ganz.map((x) => x[4])));
    let fehler = null;
    const arbeiter = async () => {
      while (offen.length && !fehler && !beendet) {
        const x = offen.shift();
        try {
          const s = await hole(`${repoWeg(repoVon(x[0]))}/git/blobs/${x[4]}`, 'application/vnd.github.raw+json');
          await z.strom(s, x[1], x[4], mussBereinigt(x[0]) ? bereinigt : null);
        } catch (f) { fehler ??= f instanceof Pause || f instanceof Quellenfehler ? f : new Quellenfehler('netz', 'Die Verbindung zu GitHub ist abgerissen.'); if (fehler.art === 'inhalt') fehler = new Quellenfehler('inhalt', 'Eine Datei von GitHub kam beschädigt an, sie wird neu geladen.'); }
      }
    };
    await Promise.all(Array.from({ length: GLEICHZEITIG }, arbeiter));
    if (fehler) throw fehler;
  }

  const gemerkt = new Map(); // repository -> { marke, klein, mockups }, so that an unchanged tree is not asked for again
  async function projekt(wahl) {
    const kopf = await commit(wahl.repo, await zweigVon(wahl.repo));
    if (!kopf) throw new Quellenfehler('leer', 'Das Repo auf GitHub ist noch leer.');
    // the private folders of all projects lie in one repository, one folder each
    let innen = null, privatFehler = null, privatZweig = null, privatName = wahl.repo;
    try {
      privatZweig = await zweigVon(privat);
      const k = await commit(privat, privatZweig), oben = k && (await hole(`${repoWeg(privat)}/git/trees/${k.baum}`)).tree;
      const o = Array.isArray(oben) ? oben.find((x) => x.type === 'tree' && x.path === wahl.repo) ?? oben.find((x) => x.type === 'tree' && String(x.path).toLowerCase() === wahl.repo.toLowerCase()) : null;
      if (o && SHA.test(o.sha)) { privatName = o.path; innen = { baum: o.sha, zeit: (await commit(privat, privatZweig, privatName))?.zeit ?? k.zeit }; }
    } catch (f) {
      if (!(f instanceof Quellenfehler) || !['fehlt', 'rechte', 'leer'].includes(f.art)) throw f;
      privatFehler = 'Mockups und Roadmap fehlen: Der GitHub-Schlüssel darf das Repo mit den privaten Ordnern nicht lesen.';
    }
    const neuester = Math.max(kopf.zeit, innen?.zeit ?? 0), dazu = { commit: neuester, zuletzt: kopf.zeit, konto };
    const { ordner, laden, doppelt } = await z.githubMeldung(wahl, konto, { commit: neuester, geprueft: jetzt(), fehler: privatFehler });
    if (doppelt) throw new Quellenfehler('doppelt', 'Ein anderes Projekt hat schon dieselbe Adresse.');
    if (!laden) return null;

    const marke = kopf.baum + (innen?.baum ?? '-') + ordner;
    let g = gemerkt.get(wahl.repo);
    if (g?.marke !== marke) {
      const aussen = brauchbar(await baum(wahl.repo, kopf.baum), kopf.zeit, (a) => a !== 'roadmap' && a !== 'mockup');
      const drin = innen ? brauchbar(await baum(privat, innen.baum, 'intern/'), innen.zeit, (a) => a === 'roadmap' || a === 'mockup') : [];
      const plan = drin.find((x) => x[0] === 'intern/ROADMAP.md');
      if (plan) plan[2] = (await commit(privat, privatZweig, privatName + '/ROADMAP.md'))?.zeit ?? plan[2];
      const alle = ohneZusammenstoss([...aussen, ...drin]), teil = (t) => begrenzt(alle.filter((x) => teilVon(art(x[0])) === t), t);
      g = { marke, klein: teil('klein'), mockups: teil('mockups') };
      gemerkt.set(wahl.repo, g);
    }
    const repoVon = (pfad) => (pfad.startsWith('intern/') ? privat : wahl.repo);
    const hole1 = async (teil) => {
      const m = kennung(g[teil]);
      if (z.githubHat(ordner, teil, m)) return;
      for (let versuch = 0; versuch < 2; versuch++) {
        await lade(repoVon, z.fehlende(ordner, g[teil]), g[teil]);
        if (await z.githubFertig(ordner, teil, g[teil], m, dazu)) return;
      }
    };
    await hole1('klein');
    return () => hole1('mockups'); // after the small files of all projects
  }

  async function runde() {
    const spaeter = [], fehler = new Set();
    let gut = 0;
    const versuche = async (wahl, tun) => {
      try { return await tun(); } catch (f) {
        if (f instanceof Pause || beendet) throw f;
        const text = f instanceof Quellenfehler ? f.message : 'Das Projekt ließ sich nicht von GitHub holen (' + (f.code ?? f.name) + ').';
        fehler.add(text);
        await z.githubMeldung(wahl, konto, { fehler: text });
        return undefined;
      }
    };
    try {
      for (const wahl of projekte) { const r = await versuche(wahl, () => projekt(wahl)); if (r !== undefined) gut++; if (typeof r === 'function') spaeter.push([wahl, r]); if (beendet) return; }
      for (const [wahl, tun] of spaeter) { await versuche(wahl, tun); if (beendet) return; }
    } catch (f) { if (!(f instanceof Pause)) throw f; fehler.add('GitHub erlaubt gerade keine weiteren Abrufe. Es geht von selbst weiter.'); }
    const text = fehler.size ? 'GitHub: ' + [...fehler].join(' ') : 'GitHub: ' + gut + ' Projekte sind aktuell.';
    if (text !== zuletztGemeldet) { zuletztGemeldet = text; melde(text); }
  }

  let schleife = null;
  return {
    runde,
    start(bereit) {
      schleife = (async () => {
        await bereit;
        await z.githubNur(new Set(projekte.map((p) => p.repo)));
        while (!beendet) {
          try { await runde(); } catch (f) { if (!beendet) melde('Der Abruf von GitHub ist gescheitert (' + (f.code ?? f.name) + ').'); }
          await warte(pauseBis > jetzt() ? Math.max(1000, Math.min(pauseBis - jetzt(), 65 * MINUTE)) : takt, null, { signal: abbruch.signal }).catch(() => {});
        }
      })();
    },
    async ende() { beendet = true; abbruch.abort(); await schleife; },
  };
}
