// Invented projects, a GitHub that only exists in this process, and a server around the receiver.
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { quellen } from '../../zentrale/src/quellen/start.mjs';
import { pcVerbindung } from '../../zentrale/src/quellen/verbindung.mjs';

export const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
export async function bis(pruef, ms = 15_000, was = 'Zustand') { const ende = Date.now() + ms; for (;;) { const r = await pruef(); if (r) return r; if (Date.now() > ende) throw new Error('nicht eingetreten: ' + was); await warte(50); } }

const listen = new WeakMap();
/** Tidying up in reverse order: the folder goes last, when nobody writes in it any more. */
export function danach(t, tun) { let l = listen.get(t); if (!l) { l = []; listen.set(t, l); t.after(async () => { while (l.length) await l.pop()(); }); } l.push(tun); }

export function arbeitsordner(t) {
  const basis = mkdtempSync(join(tmpdir(), 'pspt-quel-'));
  danach(t, () => rmSync(basis, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return (...teile) => { const p = join(basis, ...teile); mkdirSync(p, { recursive: true }); return p; };
}
/** Writes files with a date in the past, so that they count as finished. */
export function schreib(wurzel, dateien, sekunden = 1790000000) {
  for (const [pfad, inhalt] of Object.entries(dateien)) { const z = join(wurzel, pfad); mkdirSync(dirname(z), { recursive: true }); writeFileSync(z, inhalt); utimesSync(z, sekunden, sekunden); }
}
/** Every file below a folder: { path: text }. */
export function alles(wurzel, unten = '') {
  const aus = {};
  for (const e of readdirSync(join(wurzel, unten), { withFileTypes: true })) { const p = unten ? unten + '/' + e.name : e.name; if (e.isDirectory()) Object.assign(aus, alles(wurzel, p)); else aus[p] = readFileSync(join(wurzel, p), 'latin1'); }
  return aus;
}
export const sichtbar = (wurzel) => Object.fromEntries(Object.entries(alles(wurzel)).filter(([p]) => !p.startsWith('.')));
export const herkunft = (wurzel) => { try { return JSON.parse(readFileSync(join(wurzel, '.herkunft.json'), 'utf8')); } catch { return {}; } };
export const zeitVon = (wurzel, pfad) => Math.round(statSync(join(wurzel, pfad)).mtimeMs / 1000);

export const logzeile = (sekunden) => `${'0'.repeat(40)} ${'c0ffee'.repeat(6)}abcd Geheimer Name <geheim@example.org> ${sekunden} +0100\tcommit: geheime Nachricht\n`;
export const zentraleDaten = (stand = 'offen', bild = 'eins/hell.png') => 'window.ZENTRALE_DATA = ' + JSON.stringify({ topics: [{ n: 1, topic: 'eins', name: 'Eins', date: '2026-01-01', group: stand === 'offen' ? 'offen' : 'entschieden', stand, choice: {}, hero: { image: bild } }] }) + ';\n';
export const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>';
export const COMMIT = 1790001000;
/** One project with everything the page shows, and with much that must not travel. */
export const PROBE = {
  'CHANGELOG.md': '# Changelog\n# Deutsch\n## v2026.1.2 · 2026-01-02\n- Fertig\n', 'CHANGELOG.nightly.md': '# Deutsch\n## v2026.1.3 (α) · 2026-01-03\n- Neu\n',
  'package-lock.json': '{"lockfileVersion":3,"packages":{}}', 'src/App/App.csproj': '<Project/>', 'third_party/manifest.json': '{"components":[]}',
  'nuget.config': '<configuration><packageSources><add key="privat" value="https://nuget.example.org"/></packageSources><packageSourceCredentials><privat><add key="ClearTextPassword" value="STRENG-GEHEIM"/></privat></packageSourceCredentials></configuration>',
  'branding/logo.svg': SVG, 'branding/wordmark.svg': SVG, 'branding/wordmark-dark.svg': SVG + ' ',
  'intern/ROADMAP.md': '# Fahrplan\n## Phase 1\n- [x] 1.1 Anfang\n- [~] 1.2 **Mitte** läuft\n- [ ] 1.3 Ende\n',
  'intern/CHANGELOG.kurz.md': '## v2026.1.3\nWas neu ist.\n',
  'intern/mockups/index.html': '<!doctype html><title>Zentrale</title>', 'intern/mockups/_zentrale/daten.js': zentraleDaten(), 'intern/mockups/eins/hell.png': 'png-hell', 'intern/mockups/eins/index.html': 'Seite', 'intern/mockups/eins/ü b+c.css': 'a{}', 'intern/mockups/LICENSE': 'Text',
};
export const VERBOTEN = {
  '.env': 'STRENG-GEHEIM', 'src/App/Program.cs': 'STRENG-GEHEIM', 'README.md': 'STRENG-GEHEIM', 'intern/Konzept.md': 'STRENG-GEHEIM', 'intern/CHANGELOG.dev.md': 'STRENG-GEHEIM', 'intern/mockups/.env': 'STRENG-GEHEIM', 'intern/mockups/bauen.sh': 'STRENG-GEHEIM', 'intern/mockups/secrets.json': 'STRENG-GEHEIM',
  'node_modules/x/package.json': 'STRENG-GEHEIM', 'branding/logo.ai': 'STRENG-GEHEIM', 'branding/brand.md': 'STRENG-GEHEIM', 'src/App/obj/project.assets.json': 'STRENG-GEHEIM',
};

const sha1 = (...t) => { const h = createHash('sha1'); for (const x of t) h.update(x); return h.digest('hex'); };
export const blob = (b) => sha1('blob ' + Buffer.byteLength(b) + '\0', b);
export const KONTO = 'Beispiel', TOKEN = 'github_pat_' + randomBytes(20).toString('hex');

/** The part of the GitHub API that is used, with everything it can do wrong. repos: { name: { dateien, zeit, mehr: [extra tree entries], zeiten: { path: seconds } } } */
export async function falschesGithub(t, repos) {
  const st = { repos, anfragen: [], stoerung: null, koerper: new Map(), grenzeBaum: Infinity, auswahl: null, verbunden: true, angehalten: false };
  const baumVon = (repo) => {
    const wurzel = { typ: 'tree', kinder: new Map() };
    for (const [pfad, inhalt] of Object.entries(repo.dateien)) { let k = wurzel; const t2 = pfad.split('/'); for (const o of t2.slice(0, -1)) { if (!k.kinder.has(o)) k.kinder.set(o, { typ: 'tree', kinder: new Map() }); k = k.kinder.get(o); } const sha = blob(inhalt); st.koerper.set(sha, Buffer.from(inhalt)); k.kinder.set(t2.at(-1), { typ: 'blob', sha, size: Buffer.byteLength(inhalt) }); }
    const nach = new Map(), summe = (k) => { if (k.sha) return k.sha; k.sha = sha1('tree', JSON.stringify([...k.kinder].map(([n, x]) => [n, summe(x)]))); nach.set(k.sha, k); return k.sha; };
    summe(wurzel);
    return { wurzel, nach };
  };
  const eintraege = (k, tief, vor = '') => [...k.kinder].flatMap(([n, x]) => [{ path: vor + n, mode: x.typ === 'tree' ? '040000' : '100644', type: x.typ, sha: x.sha, ...(x.typ === 'blob' ? { size: x.size } : {}) }, ...(tief && x.typ === 'tree' ? eintraege(x, true, vor + n + '/') : [])]);
  const server = http.createServer((q, a) => {
    const u = new URL(q.url, 'http://x'), sende = (status, wert, kopf = {}) => { const b = Buffer.isBuffer(wert) ? wert : Buffer.from(JSON.stringify(wert)), etag = '"' + sha1(b) + '"'; if (status === 200 && q.headers['if-none-match'] === etag) { a.writeHead(304, { etag }); a.end(); return; } a.writeHead(status, { etag, 'x-ratelimit-remaining': '4000', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 3600), ...kopf }); a.end(b); };
    st.anfragen.push({ weg: q.url, auth: q.headers.authorization, methode: q.method, bedingt: !!q.headers['if-none-match'] });
    const s = st.stoerung?.(q, u);
    if (s) { sende(s[0], s[1] ?? { message: 'STRENG-GEHEIM' }, s[2]); return; }
    if (q.headers.authorization !== 'Bearer ' + TOKEN) { sende(401, { message: 'Bad credentials' }); return; }
    if (u.pathname === '/user/installations') { sende(200, { total_count: 2, installations: [{ id: 1, account: { login: KONTO }, html_url: 'https://github.com/settings/installations/1', suspended_at: st.angehalten ? '2026-01-01T00:00:00Z' : null }, { id: 2, account: { login: 'fremd' }, html_url: 'https://github.com/settings/installations/2', suspended_at: null }] }); return; }
    if (/^\/user\/installations\/\d+\/repositories$/.test(u.pathname)) {
      const alle = [...(st.auswahl ?? Object.keys(st.repos)).map((name) => ({ name, owner: { login: KONTO } })), { name: 'fremd', owner: { login: 'fremd' } }], n = Number(u.searchParams.get('per_page')), s0 = (Number(u.searchParams.get('page')) - 1) * n;
      sende(200, { total_count: alle.length, repositories: alle.slice(s0, s0 + n) });
      return;
    }
    const m = new RegExp(`^/repos/${KONTO}/([^/]+)(/.*)?$`, 'i').exec(u.pathname), repo = m && st.repos[decodeURIComponent(m[1])], rest = m?.[2] ?? '';
    if (!repo) { sende(404, { message: 'Not Found' }); return; }
    if (rest === '') { sende(200, { default_branch: 'main' }); return; }
    const { wurzel, nach } = baumVon(repo);
    if (rest === '/commits') {
      const pfad = u.searchParams.get('path');
      const da = !pfad || Object.keys(repo.dateien).some((p) => p === pfad || p.startsWith(pfad + '/'));
      const zeit = (pfad && repo.zeiten?.[pfad]) ?? repo.zeit;
      // older commits of a repository: repo.frueher, times in seconds; only who asks for more than one gets them
      const zeiten = [zeit, ...(pfad ? [] : repo.frueher ?? [])].slice(0, Number(u.searchParams.get('per_page')) || 30);
      sende(200, da ? zeiten.map((x) => ({ sha: sha1(String(x)), commit: { committer: { name: 'STRENG-GEHEIM', date: new Date(x * 1000).toISOString() }, message: 'STRENG-GEHEIM' + 'x'.repeat(repo.lang ?? 0), tree: { sha: wurzel.sha } } })) : []);
      return;
    }
    const b = /^\/git\/(trees|blobs)\/([0-9a-f]{40})$/.exec(rest);
    if (b?.[1] === 'blobs') { sende(st.koerper.has(b[2]) ? 200 : 404, st.koerper.get(b[2]) ?? {}); return; }
    const k = b && nach.get(b[2]);
    if (!k) { sende(404, {}); return; }
    const alle = eintraege(k, u.searchParams.has('recursive')).concat(k === wurzel ? repo.mehr ?? [] : []);
    sende(200, { sha: b[2], tree: alle.slice(0, st.grenzeBaum), truncated: alle.length > st.grenzeBaum });
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  danach(t, () => { server.closeAllConnections(); server.close(); });
  st.adresse = 'http://127.0.0.1:' + server.address().port;
  return st;
}
/** A project as it lies on GitHub: public files in its own repository, the private folder in the common one. */
export function alsRepos(dateien, name, zeit = COMMIT, privat = {}) {
  const aussen = {}, innen = {};
  for (const [p, i] of Object.entries(dateien)) if (p.startsWith('intern/')) innen[name + p.slice(6)] = i; else aussen[p] = i;
  return { [name]: { dateien: aussen, zeit }, intern: { dateien: { ...innen, ...privat }, zeit, zeiten: { [name + '/ROADMAP.md']: 1790000000 } } };
}

/** Somebody who is connected to the invented GitHub; how that comes about is tested in zugang.test.js. */
const zugangZu = (g) => ({ verbunden: () => !!g?.verbunden, konto: () => (g?.verbunden ? KONTO : null), token: async () => TOKEN, verworfen: async () => false });

/** The receiver behind a small HTTP server, as the image runs it. `pc: { schluessel }` starts it with a PC already connected. */
export async function zentrale(t, { projekte, daten, github = null, pc = null, jetzt, githubTakt }) {
  const z = { projekte, daten, log: [], q: null, stoerung: null };
  if (pc) writeFileSync(join(daten, 'pc-schluessel'), pc.schluessel.toString('hex') + '\n');
  z.start = async () => {
    const melde = (x) => z.log.push(x);
    z.verbindung = await pcVerbindung({ ordner: daten, melde, jetzt });
    z.q = quellen({ e: { projekte, daten }, verbindung: z.verbindung, zugang: zugangZu(github), melde, jetzt, githubTakt, githubAdresse: github?.adresse });
    await z.q.bereit;
  };
  await z.start();
  const server = http.createServer((q, a) => { if (z.stoerung) { q.resume(); a.writeHead(z.stoerung, { 'Content-Type': 'text/html' }); a.end('<h1>nein</h1>'); return; } z.mitschnitt?.(q); void z.q.empfang(q, a); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  z.port = server.address().port;
  z.adresse = 'http://127.0.0.1:' + z.port;
  danach(t, async () => { server.closeAllConnections(); server.close(); await z.q.ende(); });
  return z;
}
