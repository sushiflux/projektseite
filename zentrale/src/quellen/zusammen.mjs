// Puts what the PC and GitHub deliver into one project tree, laid out like the folder on the PC. The PC comes first.
//
// A part of a project (small files, or the mockups) becomes visible only when all of its files are here and checked: they lie
// ready in ".eingang" beside the projects, which web server and checker do not look into, and are then only renamed. A note
// written before that lets a start after a crash finish the renaming.
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, copyFile, lstat, mkdir, open, readFile, readdir, rename, rm, rmdir, stat, statfs, unlink, utimes, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { GRENZEN, ordnerErlaubt, slug, TEILE } from './erlaubt.mjs';
import { Quellenfehler } from './fehler.mjs';
import { kennung } from './nachricht.mjs';

const MINUTE = 60_000;
export const STILLE = 15 * MINUTE; // so long the PC may be silent before a newer commit counts
const RESERVE = 100 * 1024 * 1024; // free space that is never used up
const VERFALL = 7 * 24 * 60 * MINUTE; // received pieces nobody asked for any more

const voll = () => new Quellenfehler('voll', 'Auf dem Server ist zu wenig Speicher frei. Der letzte Stand bleibt sichtbar.');

const gitSumme = (groesse) => createHash('sha1').update('blob ' + groesse + '\0');
/** Pages come after what they show, the start page comes last: whoever loads in between finds no missing picture. */
const rang = (pfad) => (pfad === 'intern/mockups/index.html' ? 5 : pfad.startsWith('intern/mockups/_zentrale/') ? 4 : /\.html?$/i.test(pfad) ? 3 : pfad.startsWith('CHANGELOG') || pfad === 'intern/CHANGELOG.kurz.md' ? 2 : pfad === 'intern/ROADMAP.md' ? 1 : 0);

export function zusammen({ projekte, daten, melde = () => {}, jetzt = Date.now }) {
  const EINGANG = join(projekte, '.eingang'), HERKUNFT = join(projekte, '.herkunft.json'), ABLAGE = join(daten, 'quellen'), VORGANG = join(ABLAGE, 'vorgang.json');
  let stand = { fassung: 1, projekte: {} };
  const dateien = new Map(); // folder -> { klein: [[path, size, time, sha256, git]], mockups: [...] }, what lies in the tree
  const vorrat = new Map(), nachGit = new Map(); // sha256 -> { pfad, git }, and git's own checksum -> sha256
  const doppelt = new Set(); // folders whose address another folder has as well
  let gemerkt = 0, herkunftAlt = '', herkunftZeit = 0;

  // everything that changes the tree runs one after the other
  let kette = Promise.resolve(), haengt = null; // a change that could not be finished, for example because the disk was full
  const allein = (tun) => { const p = kette.then(async () => { if (haengt) await vollziehen(haengt).catch(() => {}); return tun(); }); kette = p.catch(() => {}); return p; };

  const platte = async (tun) => { try { return await tun(); } catch (fehler) { throw ['ENOSPC', 'EDQUOT'].includes(fehler.code) ? voll() : fehler; } };
  async function schreibeJson(ziel, wert, modus) {
    const neu = ziel + '.neu';
    await platte(async () => { await writeFile(neu, typeof wert === 'string' ? wert : JSON.stringify(wert), { mode: modus }); await chmod(neu, modus); await rename(neu, ziel); });
  }
  const liesJson = async (pfad) => { try { return JSON.parse(await readFile(pfad, 'utf8')); } catch { return null; } };
  const listenDatei = (ordner) => join(ABLAGE, 'liste-' + createHash('sha256').update(ordner).digest('hex').slice(0, 32) + '.json');
  const merken = async (sofort) => { if (!sofort && jetzt() - gemerkt < MINUTE) return; gemerkt = jetzt(); await schreibeJson(join(ABLAGE, 'stand.json'), stand, 0o600); };

  // ---------- pieces waiting to be used ----------
  const vorratDazu = (sha, git, pfad) => { vorrat.set(sha, { pfad, git }); nachGit.set(git, sha); };
  async function summen(pfad, groesse) {
    const a = createHash('sha256'), b = gitSumme(groesse);
    for await (const s of createReadStream(pfad, { highWaterMark: 1 << 20 })) { a.update(s); b.update(s); }
    return { sha: a.digest('hex'), git: b.digest('hex') };
  }
  async function aufnehmen(roh, sha, git) {
    const ziel = join(EINGANG, sha + '-' + git);
    await rename(roh, ziel);
    vorratDazu(sha, git, ziel);
  }

  /** Bytes of a file from the PC, in order. True as soon as the file is complete and its checksum right; 'neu' when it has to come again. */
  async function stueck(sha, groesse, ab, bytes) {
    if (vorrat.has(sha)) return true;
    const teil = join(EINGANG, sha + '.teil'), da = await stat(teil).then((i) => i.size, () => 0);
    if (ab !== da || ab + bytes.length > groesse) { if (ab !== da) return 'neu'; throw new Quellenfehler('nachricht'); }
    await platte(async () => {
      const f = await open(teil, ab ? 'a' : 'w', 0o600);
      try { await f.writeFile(bytes); } catch (fehler) { await f.truncate(ab).catch(() => {}); throw fehler; } finally { await f.close(); }
    });
    if (ab + bytes.length < groesse) return false;
    const s = await summen(teil, groesse);
    if (s.sha !== sha) { await unlink(teil); return 'neu'; } // the file changed while it was being sent
    await aufnehmen(teil, sha, s.git);
    return true;
  }

  /** A file from GitHub as a stream, checked against git's checksum. `aendern` may change a small file before it is kept. */
  async function strom(quelle, groesse, git, aendern) {
    const roh = join(EINGANG, 'd-' + randomBytes(12).toString('hex')), a = createHash('sha256'), b = gitSumme(groesse);
    let da = 0;
    try {
      await platte(async () => {
        const f = await open(roh, 'wx', 0o600);
        try { for await (const s of quelle) { da += s.length; if (da > groesse) throw new Quellenfehler('inhalt'); a.update(s); b.update(s); await f.writeFile(s); } } finally { await f.close(); }
      });
      if (da !== groesse || b.digest('hex') !== git) throw new Quellenfehler('inhalt');
      let sha = a.digest('hex'), neueGroesse = groesse;
      if (aendern) { const n = aendern(await readFile(roh)); await platte(() => writeFile(roh, n)); sha = createHash('sha256').update(n).digest('hex'); neueGroesse = n.length; }
      await aufnehmen(roh, sha, git);
      return { sha, groesse: neueGroesse };
    } catch (fehler) { await rm(roh, { force: true }); throw fehler; }
  }

  /** Enough room for so many bytes? If not, waiting files that this change does not need make way first. */
  async function platz(bedarf, behalten) {
    const frei = async () => { const f = await statfs(projekte).catch(() => null); return !f || f.bavail * f.bsize >= bedarf + RESERVE; };
    if (await frei()) return;
    await raeumen(behalten);
    if (!await frei()) throw voll();
  }
  /** Throws away what is waiting, except these checksums. The lists that wanted it are asked for again by the next message. */
  async function raeumen(behalten) {
    for (const [k, e] of erwartet) if (!e.soll.every((x) => behalten.has(x[3]))) erwartet.delete(k);
    for (const [sha, s] of vorrat) if (!behalten.has(sha) && !behalten.has(s.git)) { await rm(s.pfad, { force: true }); vorrat.delete(sha); nachGit.delete(s.git); }
    for (const n of await readdir(EINGANG)) if (n.endsWith('.teil') && !behalten.has(n.slice(0, 64))) await rm(join(EINGANG, n), { force: true });
  }
  const summenVon = (e) => new Set(e.soll.map((x) => x[3]));

  // ---------- the tree ----------
  const ort = (ordner, pfad) => join(projekte, ordner, ...pfad.split('/'));
  const listen = (ordner) => dateien.get(ordner) ?? { klein: [], mockups: [] };

  /** Makes the way free and moves one file to its place. The tree is written by nobody else and holds no links. */
  async function setzen(von, ordner, pfad) {
    const t = pfad.split('/');
    let weg = join(projekte, ordner);
    for (const teil of ['', ...t.slice(0, -1)]) {
      weg = teil ? join(weg, teil) : weg;
      const i = await lstat(weg).catch(() => null);
      if (i && !i.isDirectory()) await unlink(weg);
      if (!i || !i.isDirectory()) { await mkdir(weg); await chmod(weg, 0o755); }
    }
    const ziel = join(weg, t.at(-1)), i = await lstat(ziel).catch(() => null);
    if (i?.isDirectory()) await rm(ziel, { recursive: true, force: true });
    await rename(von, ziel);
  }
  async function loeschen(ordner, pfade) {
    const oben = new Set();
    for (const p of pfade) {
      await unlink(ort(ordner, p)).catch(() => {}); // gone already, or a folder of this name has taken its place
      for (let i = p.lastIndexOf('/'); i > 0; i = p.lastIndexOf('/', i - 1)) oben.add(p.slice(0, i));
    }
    for (const o of [...oben].sort((a, b) => b.length - a.length)) await rmdir(ort(ordner, o)).catch(() => {}); // only empty ones go
  }

  /** The part that must not stop halfway; a start repeats it from the note. */
  async function vollziehen(v) {
    for (const [von, pfad] of v.schritte) {
      const quelle = join(EINGANG, von);
      if (await lstat(quelle).catch(() => null)) await setzen(quelle, v.ordner, pfad);
    }
    await loeschen(v.ordner, v.weg);
    const l = { ...listen(v.ordner), [v.teil]: v.soll };
    dateien.set(v.ordner, l);
    await schreibeJson(listenDatei(v.ordner), { ordner: v.ordner, ...l }, 0o600);
    if (v.eintrag) stand.projekte[v.ordner] = v.eintrag;
    await merken(true);
    await rm(VORGANG, { force: true });
    haengt = null;
  }

  /** Files of a list that are neither lying ready nor already in this project: [entry]. The entries are [path, size, time, sha256 or null, git or null]. */
  function fehlende(ordner, soll) {
    const l = listen(ordner), da = new Set(), daGit = new Set();
    for (const t of TEILE) for (const x of l[t]) { da.add(x[3]); daGit.add(x[4]); }
    return soll.filter((x) => (x[3] ? !vorrat.has(x[3]) && !da.has(x[3]) : !nachGit.has(x[4]) && !daGit.has(x[4])));
  }

  /** Makes a complete part visible. */
  async function zeigen(ordner, teil, soll, eintrag) {
    if (haengt) throw voll();
    const l = listen(ordner), alt = new Map(l[teil].map((x) => [x[0], x])), nachSha = new Map(), nachG = new Map();
    for (const t of TEILE) for (const x of l[t]) { nachSha.set(x[3], x); nachG.set(x[4], x); }
    const neu = [], schritte = [], offen = new Map();
    for (const x of soll) {
      const sha = x[3] ?? nachGit.get(x[4]) ?? nachG.get(x[4])?.[3], hier = nachSha.get(sha), stk = vorrat.get(sha), a = alt.get(x[0]);
      if (!sha || (!hier && !stk)) throw new Quellenfehler('unvollständig');
      const y = [x[0], x[1], x[2], sha, x[4] ?? hier?.[4] ?? stk.git];
      if (hier) y[1] = hier[1];
      neu.push(y);
      if (a && a[3] === sha) { if (a[2] !== x[2]) await utimes(ort(ordner, x[0]), x[2] / 1000, x[2] / 1000).catch(() => {}); continue; }
      offen.set(sha, (offen.get(sha) ?? 0) + 1);
      schritte.push({ x: y, sha });
    }
    await platte(async () => {
      for (const s of schritte) {
        const uebrig = offen.get(s.sha) - 1, stk = vorrat.get(s.sha);
        offen.set(s.sha, uebrig);
        s.von = 'k-' + randomBytes(12).toString('hex');
        const hin = join(EINGANG, s.von);
        if (stk && !uebrig) { await rename(stk.pfad, hin); vorrat.delete(s.sha); if (nachGit.get(stk.git) === s.sha) nachGit.delete(stk.git); } else await copyFile(stk ? stk.pfad : ort(ordner, nachSha.get(s.sha)[0]), hin);
        s.x[1] = (await stat(hin)).size; // a cleaned file is not as long as the one in the repository
        await chmod(hin, 0o644);
        await utimes(hin, s.x[2] / 1000, s.x[2] / 1000);
      }
    }).catch(async (fehler) => { for (const s of schritte) if (s.von) await rm(join(EINGANG, s.von), { force: true }); throw fehler; });
    schritte.sort((a, b) => rang(a.x[0]) - rang(b.x[0]));
    const bleibt = new Set(neu.map((x) => x[0]));
    const v = { ordner, teil, soll: neu, eintrag, schritte: schritte.map((s) => [s.von, s.x[0]]), weg: [...alt.keys()].filter((p) => !bleibt.has(p)) };
    await schreibeJson(VORGANG, v, 0o600);
    haengt = v;
    await platte(() => vollziehen(v));
  }

  /**
   * What the web server and the checker read from ".git": the days with work, the time of the last entry and the account.
   * Written anew here with nothing else in it; name, mail address and message of a commit never leave the PC.
   * One entry for each day ("commit: " at its first second), then the last one, which the web server takes for "zuletzt" and
   * which is no work. Its message says that the days are known, also when there are none; without any message the web
   * server knows that this source does not tell them.
   */
  async function git(ordner, da) {
    const wurzel = join(projekte, ordner, '.git'), log = join(wurzel, 'logs', 'HEAD'), konf = join(wurzel, 'config'), null40 = '0'.repeat(40);
    const setze = async (pfad, inhalt) => {
      if (inhalt === null) { await rm(pfad, { force: true }); return; }
      if ((await readFile(pfad, 'utf8').catch(() => null)) === inhalt) return;
      const neu = join(EINGANG, 'k-' + randomBytes(12).toString('hex'));
      await platte(() => writeFile(neu, inhalt));
      await chmod(neu, 0o644);
      await setzen(neu, ordner, pfad === log ? '.git/logs/HEAD' : '.git/config');
    };
    const zeile = (sekunden, zone, was) => `${null40} ${null40} - <> ${sekunden} ${zone}\t${was}\n`, bekannt = Array.isArray(da.arbeitstage);
    let text = '';
    for (const eintrag of bekannt ? [...da.arbeitstage].sort() : []) {
      const [tag, zone] = eintrag.split(' '), minuten = (zone[0] === '-' ? -1 : 1) * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(3)));
      text += zeile(Date.parse(tag) / 1000 - minuten * 60, zone, 'commit: ');
    }
    if (da.zuletzt) text += zeile(Math.floor(da.zuletzt / 1000), '+0000', bekannt ? 'abgleich' : '');
    await setze(log, text || null);
    await setze(konf, da.konto ? `[remote "origin"]\n\turl = https://github.com/${da.konto}/-\n` : null);
  }

  async function entfernen(ordner) {
    const weg = join(EINGANG, 'k-' + randomBytes(12).toString('hex'));
    await rename(join(projekte, ordner), weg).catch(() => {});
    delete stand.projekte[ordner];
    dateien.delete(ordner);
    await rm(listenDatei(ordner), { force: true });
    await merken(true);
    await rm(weg, { recursive: true, force: true });
  }
  async function umbenennen(alt, neu) {
    // moved in two steps, because a change of upper and lower case alone is no change for some file systems
    const zwischen = join(projekte, '.eingang', 'k-' + randomBytes(12).toString('hex'));
    if (await rename(join(projekte, alt), zwischen).then(() => true, () => false)) await rename(zwischen, join(projekte, neu));
    stand.projekte[neu] = stand.projekte[alt];
    delete stand.projekte[alt];
    const l = listen(alt);
    dateien.delete(alt);
    dateien.set(neu, l);
    await rm(listenDatei(alt), { force: true });
    await schreibeJson(listenDatei(neu), { ordner: neu, ...l }, 0o600);
    await merken(true);
  }

  // ---------- who counts ----------
  /** The PC, unless it has been silent for a while and GitHub has a commit from after its last word. */
  function wer(p) {
    if (!p.pc?.bereit) return p.github ? 'github' : null;
    return p.github?.commit && p.github.commit > p.pc.geprueft && jetzt() - p.pc.geprueft > STILLE ? 'github' : 'pc';
  }
  /** True when no other project already has the address of this folder. */
  function frei(ordner) {
    const s = slug(ordner), anderer = Object.keys(stand.projekte).find((o) => o !== ordner && slug(o) === s);
    if (anderer) doppelt.add(anderer);
    return !anderer;
  }

  const iso = (ms) => (ms ? new Date(Math.min(ms, jetzt())).toISOString() : null);
  async function herkunft() {
    const aus = {};
    for (const [ordner, p] of Object.entries(stand.projekte)) {
      if (!p.da) continue;
      const pc = p.da.quelle === 'pc', fehlt = p.da.teile.mockups === null;
      const fehler = pc ? (p.pc?.weg ? 'Den Ordner gibt es auf dem PC nicht mehr. Gezeigt wird der letzte Stand.' : null) : (p.github?.fehler ?? null);
      aus[ordner] = { quelle: p.da.quelle, stand: iso(p.da.stand), geprueft: iso(pc ? p.pc?.geprueft : p.github?.geprueft), liste: pc && !p.pc?.weg && jetzt() - p.pc.geprueft < 2 * MINUTE ? p.pc.liste ?? null : null,
        fehler: fehler ?? (doppelt.has(ordner) ? 'Ein zweites Projekt mit derselben Adresse wird nicht gezeigt.' : fehlt ? 'Die Mockups werden noch übertragen.' : null) };
    }
    const ohneZeit = JSON.stringify(aus, (k, w) => (k === 'geprueft' ? undefined : w));
    if (ohneZeit === herkunftAlt && jetzt() - herkunftZeit < MINUTE) return;
    await schreibeJson(HERKUNFT, aus, 0o644);
    herkunftAlt = ohneZeit; herkunftZeit = jetzt();
  }

  // ---------- from the PC ----------
  const erwartet = new Map(); // folder + part -> { ordner, teil, kennung, soll, groessen }
  const schluesselVon = (ordner, teil) => teil + '/' + ordner;
  const pcEintrag = (p, teil, marke) => {
    const da = p.da?.quelle === 'pc' ? p.da : { quelle: 'pc', teile: { klein: null, mockups: p.da ? 'alt' : null } };
    return { ...p, pc: { ...p.pc, bereit: true }, da: { ...da, stand: jetzt(), zuletzt: p.pc.zuletzt, arbeitstage: p.pc.arbeitstage, konto: p.pc.konto, teile: { ...da.teile, [teil]: marke } } };
  };

  /** What the PC has: [{ ordner, repo, konto, zuletzt, arbeitstage, liste, klein, mockups }] with the marks of its lists. Answers which lists are needed. */
  const pcMeldung = (gemeldet) => allein(async () => {
    const namen = new Set(gemeldet.map((m) => m.ordner)), braucht = [], doppelte = [];
    doppelt.clear();
    for (const m of [...gemeldet].sort((a, b) => (a.ordner < b.ordner ? -1 : 1))) {
      if (m.klein === null) continue; // there, but not readable just now: what is shown stays
      if (!stand.projekte[m.ordner]?.pc) {
        // the same project under a new name: same repository, or exactly the same files
        const alt = Object.keys(stand.projekte).find((o) => o !== m.ordner && !namen.has(o) && stand.projekte[o].pc && !stand.projekte[m.ordner]
          && (m.repo ? stand.projekte[o].pc.repo === m.repo && stand.projekte[o].pc.konto === m.konto : m.klein !== kennung([]) && stand.projekte[o].da?.teile.klein === m.klein));
        // GitHub was here first, under the name of the repository or the same address in other letters
        const vonGithub = Object.keys(stand.projekte).find((o) => { const q = stand.projekte[o]; return o !== m.ordner && !namen.has(o) && !q.pc && q.github && (slug(o) === slug(m.ordner) || (m.repo && q.github.repo.toLowerCase() === m.repo.toLowerCase() && q.github.konto === m.konto)); });
        if (alt) await umbenennen(alt, m.ordner);
        else if (vonGithub && !stand.projekte[m.ordner]) await umbenennen(vonGithub, m.ordner);
      }
      if (!frei(m.ordner)) { doppelte.push(m.ordner); continue; }
      const p = (stand.projekte[m.ordner] ??= {}), was = (x) => JSON.stringify([x.zuletzt, x.konto, x.arbeitstage ?? null]), vorher = p.da && was(p.da);
      p.pc = { bereit: p.pc?.bereit ?? false, geprueft: jetzt(), zuletzt: m.zuletzt, arbeitstage: m.arbeitstage, repo: m.repo, konto: m.konto, liste: m.liste };
      for (const teil of TEILE) if (m[teil] !== null && !(p.da?.quelle === 'pc' && p.da.teile[teil] === m[teil])) braucht.push([m.ordner, teil]);
      if (p.da?.quelle === 'pc') { Object.assign(p.da, { zuletzt: m.zuletzt, konto: m.konto, arbeitstage: m.arbeitstage }); if (vorher !== was(p.da)) await git(m.ordner, p.da); }
    }
    for (const [ordner, p] of Object.entries(stand.projekte)) if (p.pc && !namen.has(ordner)) {
      if (p.pc.bereit) p.pc.weg = true; else if (p.github) delete p.pc; else delete stand.projekte[ordner];
    }
    await merken();
    await herkunft();
    return { braucht, doppelte };
  });

  async function pcFertig(e) {
    const p = stand.projekte[e.ordner];
    erwartet.delete(schluesselVon(e.ordner, e.teil));
    if (!p?.pc) return;
    const eintrag = pcEintrag(p, e.teil, e.kennung);
    await zeigen(e.ordner, e.teil, e.soll, eintrag);
    await git(e.ordner, eintrag.da);
    await herkunft();
  }

  /** A checked list from the PC. Answers what is missing: [[sha256, bytes already here]]; nothing missing: it is visible now. */
  const pcListe = (ordner, teil, liste) => allein(async () => {
    const p = stand.projekte[ordner];
    if (!p?.pc) throw new Quellenfehler('unbekannt');
    if (teil === 'mockups' && !p.pc.bereit) throw new Quellenfehler('reihenfolge');
    const e = { ordner, teil, kennung: kennung(liste), soll: liste.map((x) => [...x, null]) }, gesehen = new Map();
    for (const x of fehlende(ordner, e.soll)) gesehen.set(x[3], x[1]);
    e.fehlt = gesehen;
    if (!gesehen.size) { await pcFertig(e); return []; }
    await platz([...gesehen.values()].reduce((a, b) => a + b, 0), summenVon(e));
    erwartet.set(schluesselVon(ordner, teil), e);
    const aus = [];
    for (const sha of gesehen.keys()) aus.push([sha, await stat(join(EINGANG, sha + '.teil')).then((i) => i.size, () => 0)]);
    return aus;
  });

  /** Pieces of files; only what a list has asked for is taken. Answers what became visible and what has to come again. */
  const pcStuecke = (stuecke) => allein(async () => {
    const neu = [], fertig = [];
    for (const s of stuecke) {
      const wartend = [...erwartet.values()].filter((e) => e.fehlt.has(s.sha));
      if (!wartend.length) continue;
      if (wartend[0].fehlt.get(s.sha) !== s.groesse) throw new Quellenfehler('nachricht');
      const r = await stueck(s.sha, s.groesse, s.ab, s.bytes).catch(async (fehler) => { if (fehler.art === 'voll') await raeumen(summenVon(wartend[0])); throw fehler; });
      if (r === 'neu') neu.push(s.sha);
      if (r === true) for (const e of wartend) e.fehlt.delete(s.sha);
    }
    for (const e of [...erwartet.values()]) if (!e.fehlt.size) {
      try { await pcFertig(e); fertig.push([e.ordner, e.teil]); } catch (fehler) {
        // another project has used up the same file meanwhile: the PC is asked for this list again
        if (fehler.art === 'voll') await raeumen(summenVon(e));
        if (fehler.art !== 'unvollständig') throw fehler;
      }
    }
    return { neu, fertig };
  });

  // ---------- from GitHub ----------
  /** The days GitHub and the PC know, one entry for each, newest first; null when neither of them tells any. */
  function vereint(a, b) {
    if (!a && !b) return null;
    const tage = new Map([...(b ?? []), ...(a ?? [])].map((t) => [t.slice(0, 10), t]));
    return [...tage.keys()].sort().reverse().slice(0, 14).map((t) => tage.get(t));
  }
  /** Folder of a repository: the one the PC uses for the same repository, else its own name. */
  function ordnerFuer({ repo }, konto) {
    const alle = Object.keys(stand.projekte);
    const amPc = alle.find((o) => { const p = stand.projekte[o].pc; return p && !p.weg && p.repo?.toLowerCase() === repo.toLowerCase() && p.konto === konto.toLowerCase(); });
    const wunsch = amPc ?? repo;
    // the same address in other letters is the same project
    return alle.find((o) => slug(o) === slug(wunsch) && (!stand.projekte[o].github || stand.projekte[o].github.repo === repo)) ?? wunsch;
  }

  /** News about one repository; { ordner, laden }: does this project show GitHub, and is its content therefore needed? */
  const githubMeldung = (wahl, konto, neues) => allein(async () => {
    const ordner = ordnerFuer(wahl, konto);
    for (const o of Object.keys(stand.projekte)) if (o !== ordner && stand.projekte[o].github?.repo === wahl.repo) {
      if (stand.projekte[o].pc) delete stand.projekte[o].github; else if (stand.projekte[ordner]) await entfernen(o); else await umbenennen(o, ordner);
    }
    if (!frei(ordner)) return { ordner, laden: false, doppelt: true };
    const p = (stand.projekte[ordner] ??= {});
    p.github = { ...p.github, fehler: null, ...neues, repo: wahl.repo, konto: konto.toLowerCase() };
    // the days may be new while no file is: also then the server learns them
    if (neues.arbeitstage && p.da?.quelle === 'github') {
      const tage = vereint(neues.arbeitstage, p.pc?.arbeitstage);
      if (JSON.stringify(tage) !== JSON.stringify(p.da.arbeitstage ?? null)) { p.da.arbeitstage = tage; await git(ordner, p.da); }
    }
    await merken();
    await herkunft();
    return { ordner, laden: !neues.fehler && wer(p) === 'github' };
  });
  const githubHat = (ordner, teil, marke) => stand.projekte[ordner]?.da?.quelle === 'github' && stand.projekte[ordner].da.teile[teil] === marke;

  /** A complete part from GitHub: [[path, size, time, null, git]]. Nothing happens when the PC has come back meanwhile. */
  const githubFertig = (ordner, teil, soll, marke, { commit, zuletzt, arbeitstage, konto }) => allein(async () => {
    const p = stand.projekte[ordner];
    if (!p || wer(p) !== 'github' || fehlende(ordner, soll).length) return false;
    const da = p.da?.quelle === 'github' ? p.da : { quelle: 'github', teile: { klein: null, mockups: p.da ? 'alt' : null } };
    const eintrag = { ...p, da: { ...da, stand: commit, zuletzt, arbeitstage: vereint(arbeitstage, p.pc?.arbeitstage), konto: konto.toLowerCase(), teile: { ...da.teile, [teil]: marke } } };
    await zeigen(ordner, teil, soll, eintrag);
    await git(ordner, eintrag.da);
    await herkunft();
    return true;
  });

  /** Repositories no longer chosen: their projects go, unless the PC has them too. */
  const githubNur = (repos) => allein(async () => {
    for (const [ordner, p] of Object.entries(stand.projekte)) if (p.github && !repos.has(p.github.repo)) {
      delete p.github;
      if (!p.pc) await entfernen(ordner);
    }
    await herkunft();
  });

  // ---------- start ----------
  async function start() {
    await mkdir(ABLAGE, { recursive: true, mode: 0o700 });
    await mkdir(EINGANG, { recursive: true });
    await chmod(EINGANG, 0o700);
    const s = await liesJson(join(ABLAGE, 'stand.json'));
    if (s?.fassung === 1 && s.projekte && typeof s.projekte === 'object') stand = s;
    for (const n of await readdir(ABLAGE)) if (/^liste-[0-9a-f]{32}\.json$/.test(n)) { const l = await liesJson(join(ABLAGE, n)); if (l?.ordner && Array.isArray(l.klein) && Array.isArray(l.mockups)) dateien.set(l.ordner, { klein: l.klein, mockups: l.mockups }); }
    const v = await liesJson(VORGANG);
    if (v?.schritte && ordnerErlaubt(v.ordner)) await vollziehen(v);
    await rm(VORGANG, { force: true });
    for (const n of await readdir(EINGANG)) {
      const m = /^([0-9a-f]{64})-([0-9a-f]{40})$/.exec(n), pfad = join(EINGANG, n), i = await lstat(pfad).catch(() => null);
      if (i && (m || /^[0-9a-f]{64}\.teil$/.test(n)) && jetzt() - i.mtimeMs < VERFALL) { if (m) vorratDazu(m[1], m[2], pfad); } else await rm(pfad, { recursive: true, force: true });
    }
    // what somebody deleted or a power cut has damaged is asked for again
    let kaputt = 0;
    for (const [ordner, l] of dateien) {
      const p = stand.projekte[ordner];
      for (const teil of TEILE) {
        const gut = [];
        for (const x of l[teil]) { const i = await lstat(ort(ordner, x[0])).catch(() => null); if (i?.isFile() && i.size === x[1] && Math.abs(i.mtimeMs - x[2]) < 2500) gut.push(x); }
        if (gut.length === l[teil].length) continue;
        kaputt += l[teil].length - gut.length;
        l[teil] = gut;
        if (p?.da) p.da.teile[teil] = 'alt';
      }
      if (!p) { dateien.delete(ordner); await rm(listenDatei(ordner), { force: true }); }
    }
    if (kaputt) melde(kaputt + ' Dateien fehlen oder sind beschädigt, sie werden neu geholt.');
    await merken(true);
    await herkunft();
  }
  /** Pieces that were received but never used, for example after a project was renamed while it was being sent. */
  const aufraeumen = () => allein(async () => {
    for (const [sha, s] of vorrat) { const i = await stat(s.pfad).catch(() => null); if (!i || jetzt() - i.mtimeMs > VERFALL) { await rm(s.pfad, { force: true }); vorrat.delete(sha); nachGit.delete(s.git); } }
  });

  return { start: () => allein(start), pcMeldung, pcListe, pcStuecke, githubMeldung, githubHat, githubFertig, githubNur, strom, platz: (bedarf, behalten) => allein(() => platz(bedarf, behalten)), aufraeumen, herkunft: () => allein(herkunft), ende: () => allein(() => merken(true)),
    fehlende, projekte: () => stand.projekte, GRENZEN };
}
