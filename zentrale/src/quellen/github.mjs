// Reads the repositories the owner has chosen for his GitHub App, only reading and only from the one address of the API. The tree
// of a repository lists every file with its checksum, so only what has changed is loaded. Messages name neither token nor file.
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { setTimeout as warte } from 'node:timers/promises';
import { lies, schreibe } from '../anmeldung/ablage.mjs';
import { art, begrenzt, bereinigt, betretbar, GRENZEN, mussBereinigt, ohneZusammenstoss, ordnerErlaubt, passt, slug, teilVon } from './erlaubt.mjs';
import { kennung } from './nachricht.mjs';
import { ADRESSEN } from './zugang.mjs';
import { Quellenfehler } from './fehler.mjs';
import auslesen from '../../../server/njs/auslesen.js';

const MINUTE = 60_000, MB = 1024 * 1024;
const TAKT = 10 * MINUTE, UEBRIG = 100, GLEICHZEITIG = 4, MAX_ANTWORT = 40 * MB, MAX_EINTRAEGE = 100_000, MAX_ZWEIGE = 1500;
const PRIVAT = 'intern'; // the repository with the private folders of all projects, one folder each
// taken from that repository only: what lies under these names in a project repository is ignored
const NUR_PRIVAT = ['roadmap', 'kurz', 'mockup'];
const MAX_REPOS = 500, REPO = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/;
const SHA = /^[0-9a-f]{40}$/;
class Pause extends Error { constructor(bis) { super('pause'); this.bis = bis; } }

/**
 * z: the project tree (zusammen.mjs). zugang: who is connected and the token (zugang.mjs). ordner: where the last state is kept for
 * the page. amPc: on the PC gives the folders there as [{ name, repo, konto }] or null while they are not known; a folder always wins,
 * so such a repository is not loaded at all. On the server it is null, there zusammen.mjs knows what the PC sends.
 */
export function github({ z, zugang, ordner: ablage, amPc = null, melde = () => {}, jetzt = Date.now, takt = TAKT, adresse = ADRESSEN.api }) {
  const basis = new URL(adresse).origin, STAND = join(ablage, 'github-stand.json');
  let konto = '', privat = PRIVAT;
  const marken = new Map(); // address -> { etag, wert }; an unchanged answer does not count against the limit
  let pauseBis = 0, beendet = false, zuletztGemeldet = '', abbruch = new AbortController();

  /** `kuerzen` makes a large answer small before it is kept, so that it too is asked for with its ETag next time. */
  async function hole(weg, accept, kuerzen) {
    let url = new URL(basis + weg), abgewiesen = false;
    for (let sprung = 0; ; sprung++) {
      if (pauseBis > jetzt()) throw new Pause(pauseBis);
      const alt = accept ? null : marken.get(url.href);
      const token = await zugang.token();
      let a;
      try {
        a = await fetch(url, { redirect: 'manual', signal: AbortSignal.any([abbruch.signal, AbortSignal.timeout(5 * MINUTE)]),
          headers: { Authorization: 'Bearer ' + token, Accept: accept ?? 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'node', ...(alt ? { 'If-None-Match': alt.etag } : {}) } });
      } catch { throw new Quellenfehler('netz', 'GitHub ist nicht erreichbar.'); }
      const uebrig = a.headers.get('x-ratelimit-remaining'), neu = Number(a.headers.get('x-ratelimit-reset')) * 1000;
      if (uebrig !== null && Number(uebrig) < UEBRIG && neu > jetzt()) pauseBis = Math.min(neu + 2000, jetzt() + 65 * MINUTE);
      if ([301, 302, 307, 308].includes(a.status)) {
        await a.body?.cancel();
        // a renamed repository; the token goes to no other address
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
        if (a.status === 401) {
          if (!abgewiesen && await zugang.verworfen(token)) { abgewiesen = true; sprung--; continue; }
          throw new Quellenfehler('zugang', 'Der Zugang zu GitHub ist abgelaufen.');
        }
        if (a.status === 403) throw new Quellenfehler('rechte', 'Deine App bei GitHub darf dieses Repo nicht lesen. Sie braucht das Recht „Contents: Read-only“.');
        if (a.status === 404) throw new Quellenfehler('fehlt', 'GitHub kennt dieses Repo nicht, oder es ist für deine App nicht ausgewählt.');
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
      if (kuerzen) wert = kuerzen(wert);
      // trees are named by their content and asked for once; keeping them would only fill the memory
      if (etag && (kuerzen || menge < 256 * 1024)) marken.set(url.href, { etag, wert });
      return wert;
    }
  }
  const repoWeg = (repo) => `/repos/${encodeURIComponent(konto)}/${encodeURIComponent(repo)}`;

  /** Of a list of commits only what is used: the newest, and the times of all. */
  function knapp(l) {
    const c = Array.isArray(l) ? l[0]?.commit : null;
    if (!c) return l;
    return [{ commit: { committer: { date: c.committer?.date }, tree: { sha: c.tree?.sha } }, zeiten: l.map((x) => Date.parse(x?.commit?.committer?.date)).filter(Boolean) }];
  }

  /**
   * Newest commit, also of one folder only: { zeit, baum, zeiten } or null. `viele` asks in the same one request for up to
   * 100 commits, so that their days are known without a single request more.
   */
  async function commit(repo, zweig, pfad, viele) {
    const l = await hole(`${repoWeg(repo)}/commits?sha=${encodeURIComponent(zweig)}&per_page=${viele ? 100 : 1}${pfad ? '&path=' + encodeURIComponent(pfad) : ''}`, undefined, viele ? knapp : undefined);
    const c = Array.isArray(l) ? l[0] : null;
    if (!c) return null;
    const zeit = Date.parse(c.commit?.committer?.date), baum = c.commit?.tree?.sha;
    if (!zeit || !SHA.test(baum ?? '')) throw new Quellenfehler('inhalt', 'GitHub hat etwas Unverständliches geantwortet.');
    return { zeit: Math.min(zeit, jetzt()), baum, zeiten: c.zeiten ?? [] };
  }
  /** The days with work of these commits as "YYYY-MM-DD +0100". GitHub names no zone, so that of this server (TZ) counts. */
  const tageVon = (zeiten) => auslesen.arbeitstage(zeiten.map((ms) => [Math.floor(ms / 1000), auslesen.ortszone(ms)]), jetzt()).map((t) => t.join(' '));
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
      while (offen.length && !fehler && !abbruch.signal.aborted) {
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
    const kopf = await commit(wahl.repo, await zweigVon(wahl.repo), null, true);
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
      privatFehler = 'Mockups und Roadmap fehlen: Das Repo „intern“ ist bei GitHub für deine App nicht ausgewählt oder leer.';
    }
    const neuester = Math.max(kopf.zeit, innen?.zeit ?? 0), arbeitstage = tageVon(kopf.zeiten), dazu = { commit: neuester, zuletzt: kopf.zeit, arbeitstage, konto };
    const { ordner, laden, doppelt } = await z.githubMeldung(wahl, konto, { commit: neuester, geprueft: jetzt(), fehler: privatFehler, arbeitstage });
    if (doppelt) throw new Quellenfehler('doppelt', 'Ein anderes Projekt hat schon dieselbe Adresse.');
    if (!laden) return null;

    const marke = kopf.baum + (innen?.baum ?? '-') + ordner;
    let g = gemerkt.get(wahl.repo);
    if (g?.marke !== marke) {
      const aussen = brauchbar(await baum(wahl.repo, kopf.baum), kopf.zeit, (a) => !NUR_PRIVAT.includes(a));
      const drin = innen ? brauchbar(await baum(privat, innen.baum, 'intern/'), innen.zeit, (a) => NUR_PRIVAT.includes(a)) : [];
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

  // ---------- which repositories ----------
  /** All pages of a list; the answer names how many there are. */
  async function seiten(weg, name) {
    const aus = [];
    for (let seite = 1; seite <= MAX_REPOS / 100; seite++) {
      const j = await hole(`${weg}?per_page=100&page=${seite}`);
      if (!Array.isArray(j?.[name])) throw new Quellenfehler('inhalt', 'GitHub hat etwas Unverständliches geantwortet.');
      aus.push(...j[name]);
      if (j[name].length < 100 || aus.length >= Number(j.total_count)) break;
    }
    return aus;
  }
  /** What the owner has chosen: his own repositories only. Confirming the app and choosing are two steps at GitHub, so this may be empty. */
  async function auswahl() {
    const mein = (x) => String(x ?? '').toLowerCase() === konto.toLowerCase();
    const da = (await seiten('/user/installations', 'installations')).filter((i) => Number.isInteger(i?.id) && mein(i.account?.login)), namen = new Set();
    if (da.length && da.every((i) => i.suspended_at)) throw new Quellenfehler('angehalten', 'Deine App ist bei GitHub angehalten (Suspended). Dort lässt sie sich wieder einschalten.');
    for (const i of da) if (!i.suspended_at) for (const r of await seiten(`/user/installations/${i.id}/repositories`, 'repositories')) if (mein(r?.owner?.login) && REPO.test(r.name ?? '')) namen.add(r.name);
    // shown as a link, so only an address of GitHub itself
    const seite = da.map((i) => i.html_url).find((u) => /^https:\/\/github\.com\/[A-Za-z0-9/_-]+$/.test(u ?? ''));
    return { repos: [...namen].sort((a, b) => a.localeCompare(b, 'de')), seite: seite ?? null };
  }
  const istPrivat = (repo) => repo.toLowerCase() === PRIVAT;
  /** The folder on this PC a repository belongs to: the same address at GitHub, else the same name. */
  function pcOrdner(repo) {
    const l = amPc?.() ?? [], r = repo.toLowerCase(), k = konto.toLowerCase();
    return (l.find((p) => p.repo?.toLowerCase() === r && p.konto?.toLowerCase() === k) ?? l.find((p) => slug(p.name) === slug(repo)))?.name ?? null;
  }

  // ---------- the last state, for the page ----------
  const LEER = { abgerufen: null, meldung: null, seite: null, repos: [] };
  let stand = { ...LEER };
  const geladen = lies(STAND).then((t) => {
    const s = t && JSON.parse(t);
    if (Array.isArray(s?.repos)) stand = { abgerufen: Number(s.abgerufen) || null, meldung: null, seite: typeof s.seite === 'string' ? s.seite : null, repos: s.repos.filter((x) => typeof x === 'string' && REPO.test(x)) };
  }).catch(() => {});
  async function merke(neu) {
    stand = { ...stand, ...neu };
    await schreibe(STAND, JSON.stringify(stand)).catch(() => {});
  }
  /** For the page: what was chosen, which project it became and which source counts. */
  function zeige() {
    const alle = Object.entries(z.projekte());
    return {
      abgerufen: stand.abgerufen && new Date(stand.abgerufen).toISOString(), meldung: stand.meldung, auswaehlen: stand.seite ?? ADRESSEN.web + '/settings/apps',
      repos: stand.repos.map((repo) => {
        if (istPrivat(repo)) return { repo, projekt: null, art: 'privat' };
        const hier = pcOrdner(repo);
        if (hier) return { repo, projekt: hier, art: 'ordner' };
        const p = alle.find(([, x]) => x.github?.repo === repo);
        return { repo, projekt: p?.[0] ?? repo, art: p?.[1].da?.quelle === 'pc' ? 'pc' : 'github' };
      }),
    };
  }

  // ---------- the rounds ----------
  async function runde() {
    await geladen;
    if (!zugang.verbunden()) return;
    const spaeter = [], fehler = new Set(), signal = abbruch.signal;
    let gut = 0, vollstaendig = false;
    const versuche = async (wahl, tun) => {
      try { return await tun(); } catch (f) {
        if (f instanceof Pause || signal.aborted || f.art === 'zugang') throw f;
        const text = f instanceof Quellenfehler ? f.message : 'Das Projekt ließ sich nicht von GitHub holen (' + (f.code ?? f.name) + ').';
        fehler.add(text);
        await z.githubMeldung(wahl, konto, { fehler: text });
        return undefined;
      }
    };
    try {
      konto = zugang.konto() ?? konto;
      const w = await auswahl();
      if (signal.aborted) return;
      privat = w.repos.find(istPrivat) ?? PRIVAT;
      await merke({ repos: w.repos, seite: w.seite });
      if (amPc && !amPc()) throw new Quellenfehler('ordner', 'Die Projekte auf diesem PC sind gerade nicht bekannt. Bis dahin wird nichts von GitHub geholt.');
      const projekte = w.repos.filter((r) => !istPrivat(r) && !pcOrdner(r) && ordnerErlaubt(r)).map((repo) => ({ repo }));
      await z.githubNur(new Set(projekte.map((p) => p.repo)));
      for (const wahl of projekte) { const r = await versuche(wahl, () => projekt(wahl)); if (r !== undefined) gut++; if (typeof r === 'function') spaeter.push([wahl, r]); if (signal.aborted) return; }
      for (const [wahl, tun] of spaeter) { await versuche(wahl, tun); if (signal.aborted) return; }
      vollstaendig = true;
    } catch (f) {
      if (signal.aborted) return;
      if (f instanceof Pause) fehler.add('GitHub erlaubt gerade keine weiteren Abrufe. Es geht von selbst weiter.');
      else if (f instanceof Quellenfehler) {
        fehler.add(f.message);
        // it concerns all of them: none may look as if it had just been checked
        for (const p of Object.values(z.projekte())) if (p.github) await z.githubMeldung({ repo: p.github.repo }, konto, { fehler: f.message });
      } else throw f;
    }
    const satz = [...fehler].join(' ');
    await merke({ meldung: satz || null, ...(vollstaendig ? { abgerufen: jetzt() } : {}) });
    const text = satz ? 'GitHub: ' + satz : 'GitHub: ' + gut + ' Projekte sind aktuell.';
    if (text !== zuletztGemeldet) { zuletztGemeldet = text; melde(text); }
  }

  let schleife = null, laufend = Promise.resolve(), wecker = new AbortController(), geweckt = false;
  const wecken = () => { geweckt = true; wecker.abort(); };
  return {
    runde, zeige, wecken,
    start(bereit) {
      schleife = (async () => {
        await bereit;
        await geladen;
        while (!beendet) {
          geweckt = false;
          laufend = runde().catch((f) => { if (!beendet) melde('Der Abruf von GitHub ist gescheitert (' + (f.code ?? f.name) + ').'); });
          await laufend;
          if (geweckt || beendet) continue;
          wecker = new AbortController();
          await warte(pauseBis > jetzt() ? Math.max(1000, Math.min(pauseBis - jetzt(), 65 * MINUTE)) : takt, null, { signal: wecker.signal }).catch(() => {});
        }
      })().catch(() => {});
    },
    /** Everything that came only from GitHub goes; what the PC has stays. */
    async leeren() {
      abbruch.abort();
      await laufend;
      abbruch = new AbortController();
      marken.clear(); gemerkt.clear();
      stand = { ...LEER };
      await rm(STAND, { force: true });
      await z.githubNur(new Set());
    },
    async ende() { beendet = true; abbruch.abort(); wecker.abort(); await schleife; },
  };
}
