// A small stand-in for the web server: serves web/ with the content security policy of the real one and
// answers /_api/... with invented sample data that a test can change while the page is open.
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const web = join(root, 'web');

// the policy is taken from the server's own source, so a change there reaches these tests
const source = join(root, 'server', 'njs', 'haupt.js');
const found = existsSync(source) && /const SEITE_CSP = "([^"]+)"/.exec(readFileSync(source, 'utf8'));
export const CSP = found ? found[1]
  : "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

// mockup pages have their own, looser policy; it is read from the server's configuration as well, wherever its part lies
const mockupRule = [join(root, 'server', 'teile', 'grund.conf'), join(root, 'server', 'nginx.conf')].filter((f) => existsSync(f))
  .map((f) => /map \$uri \$regel_mockup \{[^}]*?\n\s*default "([^"]+)";/.exec(readFileSync(f, 'utf8'))).find(Boolean);
export const MOCKUP_CSP = mockupRule ? mockupRule[1]
  : "default-src 'none'; script-src 'self' 'unsafe-inline' data: blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; sandbox allow-scripts allow-same-origin allow-forms allow-modals";

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json; charset=utf-8',
};
const pathOf = (name) => encodeURIComponent(name.normalize('NFC').toLowerCase());

function project(ordner, extra) {
  return { ordner, pfad: pathOf(ordner), mockups: null, changelog: null, roadmap: null, liste: null, ...extra };
}
const plan = (alle, offen, arbeit, fertig) => ({ zahlen: { alle, offen, arbeit, fertig } });
/** The entries of GET /_api/mockups/<p>: waiting ones first, then those being built, then the finished ones. */
export const mockupPoints = (offen, bau, fertig = 0, named = []) => Array.from({ length: offen + bau + fertig }, (x, i) => ({
  nr: i % 4 === 3 ? null : i + 1, thema: 'thema-' + (i + 1), name: named[i] || 'Ansicht ' + (i + 1),
  stand: i < offen ? 'offen' : i < offen + bau ? 'bau' : 'fertig', datum: i % 2 ? '2026-12-20' : null,
  text: i % 3 ? null : 'Worum es geht und was die Ansicht enthält.',
}));
const figures = (alle, offen, bau, fertig, namen = []) => ({ zahlen: { alle, offen, bau, fertig, namen }, bild: null });
/** What the server answers for one project, made from its numbers; older data files know no state: not open is finished. */
export function sampleMockups(p) {
  const z = p.mockups && p.mockups.zahlen;
  const punkte = !z ? [] : z.bau === null || z.bau === undefined ? mockupPoints(z.offen, 0, z.alle - z.offen, z.namen) : mockupPoints(z.offen, z.bau, z.fertig, z.namen);
  return { ordner: p.ordner, pfad: p.pfad, zahlen: z || null, punkte };
}
function log(versionen, kanaele, newest = 'v2026.12.40.0.100') {
  return {
    neueste: versionen ? { v: newest, kanal: kanaele[kanaele.length - 1], datum: '2026-12-20', zeilen: ['✨ **Neu:** Eine erste Zeile mit `Code` und [Link](https://example.org).', '🔧 **Behoben:** Eine zweite Zeile.'] } : null,
    davor: versionen > 1 ? [{ v: 'v2026.12.39.0.90', kanal: 'nightly', datum: '' }, { v: 'v2026.11.2.0.7', kanal: 'release', datum: '2026-11-02' }] : [],
    versionen,
    kanaele,
  };
}

/**
 * Projects with every special case the pages must cope with. All names are invented.
 * zuletzt and naechstes cover a value, null, something unreadable and a server that does not send them at all.
 */
export function sampleProjects() {
  const step = (nummer, titel, stand) => ({ nummer, titel, stand });
  return [
    project('Apfelkiste', { zuletzt: ago(50), naechstes: step('2.1', 'Ein sehr langer Name, der in einer Karte über mehrere Zeilen läuft und trotzdem nichts abschneidet', 'arbeit'), roadmap: plan(582, 199, 12, 371), mockups: { zahlen: figures(72, 0, 3, 69).zahlen, bild: { hell: '/apfelkiste/mockups/hell.svg', dunkel: '/apfelkiste/mockups/dunkel.svg', titel: 'Bild' } }, changelog: log(40, ['release', 'beta', 'nightly']) }),
    project('Bergblick-Verwaltungsportal', { zuletzt: null, naechstes: null, roadmap: plan(0, 0, 0, 0), mockups: figures(2, 0, null, null) }),
    project('Müller', { roadmap: { zahlen: null }, mockups: { zahlen: null, bild: null }, changelog: log(13, ['release', 'nightly']) }),
    project('Nordlicht', { zuletzt: ago(0.01), naechstes: null, changelog: log(1, ['nightly']) }),
    project('Probe;P', { zuletzt: 'kaputt', roadmap: undefined, changelog: log(0, ['release', 'beta', 'nightly']) }),
    project('Sternwarte', { zuletzt: ago(26), naechstes: step('3.2', 'Die neue Startseite', 'offen'), roadmap: plan(17, 1, 0, 16), mockups: figures(14, 1, 6, 7, ['Die neue Startseite']), changelog: log(19, ['release', 'nightly'], 'v2026.11.19 (2.0007 β)') }),
    project('Zeitwerk', { zuletzt: ago(240), naechstes: step('8.10', 'Ausliefern', 'arbeit'), roadmap: plan(1250, 1111, 88, 51), mockups: figures(120, 11, 24, 85, ['Eins', 'Zwei']), changelog: log(5, ['nightly'], 'v2026.12.52.13.26880') }),
  ];
}

const LONG = 'Ein langer Eintrag, der zeigt, dass eine Zeile in einer lesbaren Breite umbricht und die nächste Änderung erst darunter beginnt, nie daneben. '.repeat(2);

export function sampleVersions(count = 40) {
  const out = [];
  for (let i = count; i > 0; i--) {
    const kanal = i % 9 === 0 ? 'release' : 'nightly';
    out.push({
      v: `v2026.12.${i}.0.100`, kanal, datum: i % 3 ? '' : '2026-12-20', ziel: 'Docker',
      kurz: i % 4 === 0 ? `Kurz gesagt: Version ${i} macht die Übersicht schneller und räumt zwei Fehler aus.` : null,
      blocks: [
        { t: 'h', s: '✨ Bereich eins' },
        { t: 'li', s: `✨ **Neu:** Version ${i}. ${LONG}` },
        { t: 'li', s: '🔄 **Geändert:** Eine kurze Zeile.' },
        { t: 'li', s: 'Eine eingerückte Zeile ohne Art.', tief: 1 },
        { t: 'sub', s: 'Eine Untergruppe' },
        { t: 'li', s: '🔧 **Behoben:** <img src=x onerror="document.title=\'broken\'"> bleibt Text.' },
        { t: 'p', s: 'Ein Absatz unter der Liste.' },
        { t: 'zitat', s: 'Eine unbekannte Art steht als Text da.' },
      ],
    });
  }
  return out;
}

const picture = (ground, ink) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><rect width="320" height="200" fill="${ground}"/><rect x="20" y="20" width="280" height="30" fill="${ink}"/><rect x="20" y="66" width="130" height="110" fill="${ink}" opacity=".5"/></svg>`;

// ---------- invented security results, shaped like GET /_api/sicherheit ----------
export const ago = (hours, now = Date.now()) => new Date(now - hours * 3600000).toISOString();
export const report = (extra) => ({ id: 'GHSA-aaaa-bbbb-cccc', cve: 'CVE-2026-10001', titel: 'Crafted input leads to remote code execution', stufe: 'hoch', ausgenutzt: false, epss: 0.1, behoben: '2.4.3', quelle: 'https://osv.dev/vulnerability/GHSA-aaaa-bbbb-cccc', ...extra });
export const finding = (gruppe, programm, extra) => ({ gruppe, programm, art: 'npm', version: '2.4.1', ziel: gruppe === 'update' ? '3.0.0' : '2.4.3', schad: false, dev: false, ende: null, wo: ['frontend/package-lock.json'],
  meldungen: gruppe === 'dringend' || gruppe === 'luecke' ? [report()] : [], ...extra });
/** One place in the code where the search found a key. There is no value: the service never hands one out. */
export const key = (datei, extra) => ({ art: 'GitHub-Token', datei, zeile: 12, sicher: true, ...extra });
export const secrets = (funde, stand = 'ok') => ({ stand, funde });
export const licence = (programm, extra) => ({ programm, art: 'npm', version: '1.2.0', lizenz: 'GPL-3.0-only', grund: 'copyleft', dev: false, ...extra });
export const licences = (funde, stand = 'ok', geprueft = 512) => ({ stand, geprueft, funde });
export const bsi = (extra) => ({ id: 'WID-SEC-2026-1234', titel: 'Beispielbibliothek: Schwachstelle ermöglicht Codeausführung', stufe: 'hoch', ...extra });

/** One project entry; the numbers follow from the findings unless given. */
export function checked(funde = [], extra = {}) {
  const top = new Map(), order = ['dringend', 'luecke', 'ende', 'update'];
  for (const f of funde) { const k = f.art + f.programm; if (!top.has(k) || order.indexOf(f.gruppe) < order.indexOf(top.get(k))) top.set(k, f.gruppe); }
  const zahlen = { dringend: 0, luecke: 0, update: 0, ende: 0 };
  for (const g of top.values()) zahlen[g]++;
  // a file with keys counts like one program
  const files = new Map();
  for (const k of extra.geheimnisse?.funde || []) files.set(k.datei, files.get(k.datei) || k.sicher);
  for (const sure of files.values()) zahlen[sure ? 'dringend' : 'luecke']++;
  return { stand: 'ok', geprueft: ago(0.1), alt: false, fehler: null, luecken_im_blick: [], umfang: { pakete: 64, images: 2 }, zahlen, funde, ...extra };
}
export const securityOf = (projekte, extra = {}) => ({ pruefer: 'bereit', letzte: ago(0.1), naechste: ago(-12), projekte, ...extra });

/** The answer of GET /_api/roadmap/<p>: open, in progress and done steps, in the order of the file. */
export function sampleRoadmap(done = 14) {
  const point = (nummer, stand, extra) => ({ nummer, stand, phase: 'Phase ' + nummer.split('.')[0] + ': Ein Abschnitt', titel: 'Schritt ' + nummer + ' mit einem kurzen Namen', mehr: null, datum: null, ...extra });
  const punkte = [
    ...Array.from({ length: done }, (x, i) => point('1.' + (i + 1), 'fertig', { datum: '2026-12-' + String((i % 27) + 1).padStart(2, '0'), mehr: i % 3 ? null : 'Was dabei entstanden ist.\nEine zweite Zeile.' })),
    point('2.1', 'arbeit', { mehr: '<img src=x onerror="document.title=\'broken\'"> bleibt Text.\n• Ein erster Teil der Arbeit\n✓ Ein Teil, der schon steht\n○ Ein Teil, der noch fehlt\nSpalte: ein Wert aus einer Tabelle', titel: 'Ein sehr langer Name, der in einem schmalen Fenster über mehrere Zeilen läuft und trotzdem nichts verschiebt oder abschneidet' }),
    point('2.2', 'offen', { phase: null }), point('2.3', 'offen'),
  ];
  return { zahlen: { alle: punkte.length, offen: 2, arbeit: 1, fertig: done }, punkte, gekuerzt: false };
}

/** Invented drawings for logos and wordmarks, in the proportions such files come in. Dark letters for light ground, light ones for dark. */
const INK = { hell: '#17323b', dunkel: '#e6f2f5' };
const letters = (from, y, h, n, step, fill) => Array.from({ length: n }, (x, i) => `<path fill="${fill}" d="M${from + i * step} ${y}h${step * .7}v${h}h${-step * .24}v${-h * .7}h${-step * .22}v${h * .7}h${-step * .24}z"/>`).join('');
const file = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`;
const DRAWINGS = {
  logo: (ink, t) => file(128, 128, `<rect width="128" height="128" rx="28" fill="${t === 'hell' ? '#7a3fb0' : '#c79bf0'}"/><circle cx="64" cy="64" r="34" fill="${ink}"/>`),
  // one line, with room around it
  word: (ink) => file(340, 100, letters(20, 24, 52, 7, 44, ink)),
  // a name above a small line
  two: (ink) => file(320, 100, letters(2, 4, 56, 8, 40, ink) + letters(2, 76, 20, 14, 22, ink)),
  long: (ink) => file(640, 100, letters(4, 18, 64, 16, 39, ink)),
  // strokes below the line, like the letters g, p and y
  tail: (ink) => file(420, 100, letters(4, 12, 52, 9, 46, ink) + `<path fill="${ink}" d="M54 64h9v30h-9zM192 64h9v30h-9z"/>`),
};
/** `kinds` per project folder, e.g. { apfelkiste: { logo: 'logo', wortmarke: 'word', nur: 'hell' } }: the field "marke" and the files. */
export function brands(projects, kinds) {
  const files = {};
  const list = projects.map((p) => {
    const own = kinds[decodeURIComponent(p.pfad)];
    if (!own) return p;
    const marke = { logo: null, wortmarke: null };
    for (const kind of ['logo', 'wortmarke']) {
      if (!own[kind]) continue;
      marke[kind] = {};
      for (const theme of ['hell', 'dunkel']) {
        const has = !(kind === 'wortmarke' && own.nur && own.nur !== theme);
        marke[kind][theme] = has ? `/${p.pfad}/_marke/${kind}-${theme}` : null;
        if (has && own[kind] !== 'missing') files[`${decodeURIComponent(p.pfad)}/${kind}-${theme}`] = DRAWINGS[own[kind]](INK[theme], theme);
      }
    }
    return { ...p, marke };
  });
  return { projects: list, files };
}

/** An account as the server of a container has it. */
export const sampleAccount = (extra) => ({ eingerichtet: true, angemeldet: true, zweiter: false, passwort: 'ein langes passwort', code: '123456', einrichtung: 'ABCD-EFGH-IJKL-MNOP', warten: 0, bodies: [], ...extra });
/** Where the states of the sample projects come from: fresh, quiet for long, failed, and unknown. */
export function sampleOrigin(now = Date.now()) {
  const from = (quelle, hours, extra) => ({ quelle, stand: ago(hours, now), geprueft: ago(0.02, now), fehler: null, ...extra });
  return {
    apfelkiste: from('pc', 0.04),
    'bergblick-verwaltungsportal': from('github', 80),
    'müller': from('github', 30, { geprueft: ago(30, now) }),
    nordlicht: from('pc', 3, { fehler: 'GitHub antwortet nicht (Fehler 502 beim Lesen von CHANGELOG.md).' }),
    sternwarte: from('github', 0.5),
    zeitwerk: from('pc', 26, { geprueft: ago(26, now) }),
  };
}

/** Without anything urgent, so the head of the overview holds only lists and mockups. */
export function sampleSecurity() {
  return securityOf({
    Apfelkiste: checked([finding('luecke', 'zip-lesen'), finding('ende', 'Node.js', { art: 'image', version: '20.11', ziel: '24', ende: '2026-04-30' }),
      ...['Vite', 'React', 'TypeScript', 'Tailwind CSS'].map((n) => finding('update', n))]),
    'Bergblick-Verwaltungsportal': checked(),
    'Müller': checked([finding('update', 'React')], { stand: 'fehler', geprueft: ago(72), fehler: 'Die Container-Images konnten nicht gelesen werden.' }),
    'Probe;P': checked([], { stand: 'nichts', geprueft: null }),
    Sternwarte: checked([finding('luecke', 'zip-lesen', { version: '3.0.2' })], { geprueft: ago(125), alt: true }),
    Zeitwerk: checked([finding('update', '.NET', { art: 'laufzeit', version: '10.0.0', ziel: '10.0.1' })], { luecken_im_blick: ['Indirekt benutzte .NET-Pakete sind nicht geprüft.'] }),
  });
}
/** Something urgent in two projects, one of them with a malicious package and several reports. */
export function urgentSecurity() {
  const data = sampleSecurity();
  data.projekte.Apfelkiste = checked([
    finding('dringend', 'foto-kit', { wo: ['server/package-lock.json', 'Image beispiel-server'], meldungen: [report({ ausgenutzt: true, stufe: 'kritisch' }), report({ id: 'GHSA-dddd', cve: null, stufe: 'mittel', titel: 'Second report about the same package', quelle: 'https://github.com/advisories/GHSA-dddd' })] }),
    finding('dringend', 'farb-helfer', { version: '1.0.7', ziel: null, schad: true, meldungen: [report({ id: 'MAL-2026-1', cve: null, titel: 'Malicious code in farb-helfer', behoben: null, stufe: 'kritisch' })] }),
    ...data.projekte.Apfelkiste.funde,
  ], { luecken_im_blick: ['Indirekt benutzte .NET-Pakete sind nicht geprüft.'] });
  data.projekte.Zeitwerk = checked([finding('dringend', 'foto-kit', { version: '2.3.0' }), ...data.projekte.Zeitwerk.funde]);
  return data;
}

// ---------- the settings page, shaped like GET /_api/einstellungen; every name, path and address is invented ----------
export const NEW_APP = 'https://github.com/settings/apps/new?name=Projektseite+abc123&contents=read';
export const githubOf = (extra) => ({ stand: 'vorbereiten', kennung: null, vorbereiten: NEW_APP, anmeldung: null, fehler: null, konto: null, abgerufen: null, meldung: null, auswaehlen: null, repos: [], ...extra });
export const githubOn = (extra) => githubOf({ stand: 'an', kennung: 'Iv23liBeispiel0001', konto: 'beispiel-konto', abgerufen: ago(0.07), auswaehlen: 'https://github.com/apps/projektseite-abc123/installations/new',
  repos: [{ repo: 'buecherregal', projekt: 'Bücherregal', art: 'github' }, { repo: 'apfelkiste', projekt: 'Apfelkiste', art: 'ordner' }, { repo: 'intern', projekt: null, art: 'privat' }], ...extra });
export const unraidOf = (extra) => ({ stand: 'aus', adresse: null, bekannt: false, gesendet: null, fehler: null, ...extra });
export const settingsOf = (extra) => ({ ort: 'pc', helfer: { laeuft: true, text: null }, ordner: { pfad: 'D:\\Projekte', da: true, projekte: 12 }, auftrag: null,
  unraid: unraidOf(), pc: null, github: githubOf(), ...extra });
export const serverSettings = (extra) => settingsOf({ ort: 'unraid', helfer: null, ordner: null, unraid: null, pc: { stand: 'aus', code: 'K7QM-2XHD-RF4P-N6TA', projekte: 0, kontakt: null }, ...extra });
export const orderId = (n = 1) => String(n).padStart(32, 'a');
export const order = (was, extra) => ({ id: orderId(), was, stand: 'laeuft', seit: ago(0), vorschau: null, pfad: null, abgebrochen: false, fehler: null, ...extra });
export const chosen = (extra) => order('waehlen', { stand: 'fertig', vorschau: { pfad: 'E:\\Arbeit\\Projekte', gleich: false, projekte: 3, namen: ['Apfelkiste', 'Sternwarte', 'Zeitwerk'] }, ...extra });

/** A small stand-in for the Mockup-Zentrale: the same bar with the same classes, emptied and filled on every step. */
const ZENTRALE = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><title>Mockup-Zentrale</title><style>
:root{--surf:#fff;--line:#dde2e7;--tx:#15191e;--mu:#4c5661;--acc:#1f5f8f;--accbg:#eaf2f8;--onacc:#fff;--top:64px}:root[data-m=dark]{--surf:#12181d;--line:#28323b;--tx:#e7edf2;--mu:#a6b2bd;--acc:#78bde8;--accbg:#152c3a;--onacc:#0b0f12}
*{box-sizing:border-box}body{margin:0;overflow:hidden;font:15px/1.5 sans-serif;background:var(--surf);color:var(--tx)}a{color:var(--acc)}svg{width:20px;height:20px;display:block}
.top{position:fixed;left:0;right:0;top:0;height:var(--top);display:flex;align-items:center;gap:24px;padding:0 48px;background:var(--surf);border-bottom:1px solid var(--line)}
.brand{display:flex;align-items:center;min-height:48px;white-space:nowrap}.seg{display:flex;flex:none}.seg a{padding:0 14px;line-height:46px;white-space:nowrap}.path{flex:1;min-width:0;white-space:nowrap;overflow:hidden}
.sbox{flex:0 1 340px;margin-left:auto}.sbox input{width:100%;height:46px}.mode{width:48px;height:48px;flex:none}.full{position:fixed;left:0;right:0;top:var(--top);bottom:0;padding:20px 48px}
@media(max-width:700px){:root{--top:112px}.top{flex-wrap:wrap;align-content:center;gap:0 12px;padding:0 20px}.path{flex:1 1 60%}.p-dash .brand{display:none}.seg{flex:1}.seg a{flex:1;padding:0 2px}.sbox{order:9;flex:1 1 100%}.p-dash,.p-mockup{--top:124px}.p-frage{--top:64px}}
</style></head><body><div id="app"></div><script>
window.ZENTRALE_DATA={config:{name:'Sternwarte'},topics:[{topic:'eins',about:'Worum es geht und was die Ansicht enthält.'},{topic:'zwei',about:'',note:'Eine Notiz steht dafür ein.'}]};
document.documentElement.dataset.m=new URLSearchParams(location.search).get('m')||localStorage.getItem('sternwarte-mockup-m')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
const app=document.getElementById('app'),top_=document.createElement('header'),main=document.createElement('main');top_.className='top';main.className='full';app.append(top_,main);
function draw(){const sub=location.hash.length>1;app.className=sub?'p-mockup':'p-dash';top_.textContent='';
top_.insertAdjacentHTML('beforeend','<a class="brand" href="#"><span>Sternwarte</span></a>'+(sub?'<nav class="path" aria-label="Pfad"><a href="#">Übersicht</a> / Eins</nav>':'<nav class="seg" aria-label="Filter"><a href="#">Alle 3</a><a href="#">Offen 1</a><a class="bau" href="#" aria-label="Im Bau, 1 Mockup">Im Bau <b>1</b></a><a href="#">Fertig 1</a></nav>')+'<label class="sbox"><input aria-label="Suche"></label><button class="mode" type="button" aria-label="Dunkle Ansicht"></button>');
top_.querySelector('.mode').onclick=()=>{const m=document.documentElement.dataset.m==='dark'?'light':'dark';document.documentElement.dataset.m=m;localStorage.setItem('sternwarte-mockup-m',m);draw();document.querySelector('.mode').focus()};
main.innerHTML=sub?'<h1 id="stub">Ein Mockup</h1>':'<h1 id="stub">Mockups</h1><a id="open" href="#eins">Eins öffnen</a><section class="grp" aria-label="Im Bau"><h2>Im Bau</h2><ol class="tiles">'+['eins','zwei'].map(k=>'<li class="tile" data-topic="'+k+'"><a href="#'+k+'"><span class="tc"><span class="th">Ansicht '+k+'</span><span class="tx"><span>Gewählt</span></span><span class="tf"><span class="st b-bau"><svg></svg><span>Im Bau</span></span></span></span></a></li>').join('')+'</ol></section>';}
addEventListener('hashchange',draw);document.addEventListener('keydown',e=>{if(e.key==='Escape'&&location.hash)location.hash=''});draw();
</script><script src="/_seite/haus.js" defer></script></body></html>`;

/**
 * Starts the mock. state (all optional, may be changed at any time):
 * projects, versions, open { slug: {kanal, zeilen} }, fail 'folder' | 'http' | null, failChangelog, down, version,
 * security (answer of /_api/sicherheit), secFail (a status, 'text' or 'hang'), checkStatus (of the start of a check),
 * posts (every start request seen), zentrale (serve a stand-in of the Mockup-Zentrale), zentraleFrom (a generated one),
 * konto (null: as on the PC, without any account; else see sampleAccount), herkunft { slug: {quelle, stand, …} },
 * asked (every request below /_api/konto/).
 */
export async function startMock(initial = {}) {
  const state = { projects: sampleProjects(), versions: sampleVersions(), open: {}, fail: null, failChangelog: false, down: false, version: 'v2026.12.1.0.1',
    security: sampleSecurity(), secFail: null, checkStatus: 202, posts: [], zentrale: false, zentraleFrom: null, road: sampleRoadmap(), failRoad: false, roadDelay: 0, files: {}, pictures: [], mocks: null, failMockups: false,
    konto: null, herkunft: null, asked: [],
    // the settings page: its state, every change seen, a refusal by path [status, body], and how the server is away
    settings: settingsOf(), settingsPosts: [], refuse: {}, away: null, ...initial };
  const send = (res, status, type, body, headers = {}) => {
    res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Cache-Control': 'no-store', ...headers });
    res.end(body);
  };
  const json = (res, status, value) => send(res, status, TYPES['.json'], JSON.stringify(value));
  const projects = () => state.projects.map((p) => ({ ...p, liste: state.open[decodeURIComponent(p.pfad)] || null,
    ...(state.herkunft ? { herkunft: state.herkunft[decodeURIComponent(p.pfad)] || null } : {}) }));
  const anmelden = join(web, 'anmelden');

  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://mock');
    let path;
    try { path = decodeURIComponent(url.pathname); } catch { send(res, 404, 'text/plain', 'Nicht gefunden.'); return; }

    if (path.startsWith('/_api/konto/')) {
      const name = path.slice('/_api/konto/'.length);
      state.asked.push(name);
      if (!state.konto) return send(res, 404, 'text/plain', 'Nicht gefunden.');
      return account(state.konto, name, req, res);
    }
    if (path === '/anmelden/version.json') {
      return state.version ? json(res, 200, { version: state.version }) : send(res, 404, 'text/plain', 'Nicht gefunden.');
    }
    if (path === '/anmelden/' || path.startsWith('/anmelden/')) {
      const file = normalize(join(anmelden, path.slice('/anmelden/'.length) || 'index.html'));
      if (!file.startsWith(anmelden) || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, 'text/plain', 'Nicht gefunden.');
      const type = TYPES[extname(file)] || 'application/octet-stream';
      return send(res, 200, type, readFileSync(file), type.startsWith('text/html') ? { 'Content-Security-Policy': CSP } : {});
    }

    if (path.startsWith('/_api/')) {
      if (path === '/_api/einstellungen' || path.startsWith('/_api/einstellungen/')) {
        // while the folder is switched the web server is gone, or only the service behind it
        if (state.away === 'socket') { req.socket.destroy(); return; }
        if (state.away === 502) return send(res, 502, 'text/plain', 'Bad Gateway');
        if (state.away === 503) return json(res, 503, { fehler: 'dienst', kopf: 'Die Einstellungen sind gerade nicht erreichbar', text: 'Der Dienst dafür läuft nicht. Dieser Befehl im Ordner der Projektseite startet ihn: .\\projektseite.ps1 start' });
        if (state.away === 401) return json(res, 401, { fehler: 'sitzung' });
        return settingsRoute(path.slice('/_api/einstellungen'.length).replace(/^\//, ''), req, res);
      }
      if (state.down) { req.socket.destroy(); return; }
      if (state.fail === 'gone') return json(res, 503, { fehler: 'ordner_fehlt', text: 'Deinen Projekte-Ordner gibt es gerade nicht. In den Einstellungen kannst du einen neuen wählen.' });
      if (state.fail === 'folder') return json(res, 500, { fehler: 'ordner', text: 'Der Projektordner konnte nicht gelesen werden: EACCES, scandir /projekte' });
      if (state.fail === 'http') return send(res, 502, 'text/plain', 'Bad Gateway');
      if (path === '/_api/sicherheit/pruefen' && req.method === 'POST') {
        state.posts.push({ origin: req.headers.origin || '', host: req.headers.host });
        if (req.headers.origin !== 'http://' + req.headers.host) return send(res, 403, 'text/plain', 'Fremde Herkunft.');
        if (state.checkStatus === 202) state.security = { ...state.security, pruefer: 'laeuft' };
        return send(res, state.checkStatus, 'text/plain', state.checkStatus === 202 ? 'Gestartet.' : 'Der Prüfer antwortet nicht.');
      }
      if (path === '/_api/sicherheit') {
        if (state.secFail === 'hang') return undefined;
        if (state.secFail === 'text') return send(res, 200, 'text/plain', 'kein JSON');
        if (state.secFail) return send(res, state.secFail, 'text/plain', 'kaputt');
        return json(res, 200, state.security);
      }
      if (path === '/_api/projekte') return json(res, 200, { projekte: projects() });
      const r = /^\/_api\/roadmap\/([^/]+)$/.exec(path);
      if (r) {
        if (state.roadDelay) { const wait = state.roadDelay; state.roadDelay = 0; setTimeout(() => json(res, 200, state.road), wait); return undefined; }
        if (state.failRoad) return send(res, 500, 'text/plain', 'kaputt');
        if (projects().some((x) => decodeURIComponent(x.pfad) === r[1] && x.roadmap)) return json(res, 200, state.road);
        return json(res, 404, { fehler: 'projekt', text: 'Dieses Projekt hat keine lesbare Roadmap.' });
      }
      const k = /^\/_api\/mockups\/([^/]+)$/.exec(path);
      if (k) {
        if (state.failMockups) return send(res, 500, 'text/plain', 'kaputt');
        const own = projects().find((x) => decodeURIComponent(x.pfad) === k[1] && x.mockups && x.mockups.zahlen);
        if (own) return json(res, 200, state.mocks || sampleMockups(own));
        return json(res, 404, { fehler: 'projekt', text: 'Dieses Projekt hat keine lesbaren Mockups.' });
      }
      const m = /^\/_api\/changelog\/([^/]+)$/.exec(path);
      const p = m && projects().find((x) => decodeURIComponent(x.pfad) === m[1]);
      if (state.failChangelog) return send(res, 500, 'text/plain', 'kaputt');
      if (p && p.changelog) return json(res, 200, { ordner: p.ordner, pfad: p.pfad, versionen: p.changelog.versionen ? state.versions : [] });
      return json(res, 404, { fehler: 'projekt', text: 'Dieses Projekt hat keinen Changelog.' });
    }

    if (path === '/_seite/version.json') {
      return state.version ? json(res, 200, { version: state.version }) : send(res, 404, 'text/plain', 'Nicht gefunden.');
    }
    if (path.startsWith('/_seite/')) {
      const file = normalize(join(web, path.slice('/_seite/'.length)));
      if (!file.startsWith(web) || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, 'text/plain', 'Nicht gefunden.');
      const type = TYPES[extname(file)] || 'application/octet-stream';
      return send(res, 200, type, readFileSync(file), type.startsWith('text/html') ? { 'Content-Security-Policy': CSP } : {});
    }

    const shell = (status) => send(res, status, TYPES['.html'], readFileSync(join(web, 'index.html')), { 'Content-Security-Policy': CSP });
    if (path === '/einstellungen') { res.writeHead(301, { Location: '/einstellungen/' }); return res.end(); }
    if (path === '/' || path === '/sicherheit/' || path === '/einstellungen/') return shell(200);
    const m = /^\/([^/._][^/]*)(\/.*)?$/.exec(path);
    if (!m) return send(res, 404, 'text/plain', 'Nicht gefunden.');
    const p = projects().find((x) => decodeURIComponent(x.pfad) === m[1]);
    const rest = m[2] || '';
    if (rest.startsWith('/_marke/')) {
      const file = state.files[m[1] + '/' + rest.slice('/_marke/'.length)];
      state.pictures.push(path);
      return file ? send(res, 200, TYPES['.svg'], file, { 'Cache-Control': 'no-cache' }) : send(res, 404, 'text/plain', 'Nicht gefunden.');
    }
    if (rest === '/mockups/hell.svg' && p) return send(res, 200, TYPES['.svg'], picture('#eaeff6', '#1c4c97'));
    if (rest === '/mockups/dunkel.svg' && p) return send(res, 200, TYPES['.svg'], picture('#12151b', '#aac8ff'));
    // the generated Zentrale of a project, with the script the web server adds
    if (state.zentraleFrom && rest.startsWith('/mockups/')) {
      const base = normalize(state.zentraleFrom);
      const file = normalize(join(base, rest.slice('/mockups/'.length) || 'index.html'));
      if (!file.startsWith(base) || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, 'text/plain', 'Nicht gefunden.');
      const type = TYPES[extname(file)] || (/\.(png|jpe?g|webp)$/.test(file) ? 'image/' + extname(file).slice(1) : 'application/octet-stream');
      const body = file === join(base, 'index.html') ? readFileSync(file, 'utf8').replace('</body>', '<script src="/_seite/haus.js" defer></script></body>') : readFileSync(file);
      return send(res, 200, type, body, { 'Content-Security-Policy': MOCKUP_CSP });
    }
    if (state.zentrale && rest === '/mockups/') return send(res, 200, TYPES['.html'], ZENTRALE, { 'Content-Security-Policy': MOCKUP_CSP });
    if (rest === '/mockups/' && p && p.mockups) return send(res, 200, TYPES['.html'], '<!doctype html><link rel="icon" href="data:,"><title>Mockup-Zentrale</title><h1 id="stub">Mockups</h1>');
    // a server collects the projects: it has no list to open, only the versions
    if (rest === '/changelog/' && p && p.liste && !p.herkunft) return send(res, 200, TYPES['.html'], '<!doctype html><link rel="icon" href="data:,"><title>Changelog prüfen</title><h1 id="stub">Changelog prüfen</h1>');
    if (rest === '/roadmap/') return shell(p && p.roadmap ? 200 : 404);
    if (rest !== '/' && rest !== '/changelog/' && rest !== '/sicherheit/') return send(res, 404, 'text/plain', 'Nicht gefunden.');
    const onlyChecked = rest === '/sicherheit/' && Object.keys(state.security.projekte || {}).some((n) => n.toLowerCase() === m[1]);
    return shell(p || onlyChecked ? 200 : 404);
  });

  /** The settings service: it refuses what the real one refuses and only moves its state forward; a test does the rest. */
  function settingsRoute(name, req, res) {
    const s = state.settings;
    if (!name) {
      if (req.method !== 'GET') return send(res, 405, 'text/plain', 'Nur GET.');
      return json(res, 200, s);
    }
    const no = (status, fehler, kopf, text) => json(res, status, { fehler, kopf, text });
    if (req.method !== 'POST') return send(res, 405, 'text/plain', 'Nur POST.');
    if (req.headers.origin !== 'http://' + req.headers.host || req.headers['x-projektseite'] !== 'einstellungen') return no(403, 'herkunft', 'Das ging nicht', 'Fremde Herkunft.');
    if (!/^application\/json/.test(req.headers['content-type'] || '')) return no(415, 'anfrage', 'Das ging nicht', 'Nur JSON.');
    let text = '';
    req.setEncoding('utf8');
    req.on('data', (part) => { text += part; });
    req.on('end', () => {
      const body = JSON.parse(text);
      state.settingsPosts.push({ name, body });
      if (state.refuse[name]) return json(res, state.refuse[name][0], state.refuse[name][1]);
      const done = (status = 204) => { res.writeHead(status, { 'Cache-Control': 'no-store' }); res.end(); };
      const begin = (was, extra) => {
        const id = orderId(state.settingsPosts.length);
        state.settings = { ...state.settings, auftrag: order(was, { id, ...extra }) };
        return json(res, 202, { id });
      };
      const hub = (extra) => { state.settings = { ...state.settings, github: { ...state.settings.github, ...extra } }; };
      if (name === 'ordner/waehlen') return begin('waehlen');
      if (name === 'ordner/uebernehmen') return s.auftrag && s.auftrag.id === body.id ? begin('wechseln', { pfad: s.auftrag.vorschau.pfad }) : no(409, 'vorschau', 'Die Auswahl gilt nicht mehr', 'Wähle den Ordner noch einmal.');
      if (name === 'unraid/verbinden') return begin('verbinden');
      if (name === 'unraid/trennen') { state.settings = { ...s, unraid: unraidOf({ bekannt: true, adresse: s.unraid.adresse }), auftrag: null }; return json(res, 202, { id: orderId(9) }); }
      if (name === 'auftrag/schliessen') { state.settings = { ...s, auftrag: null }; return done(); }
      if (name === 'github/kennung') { hub({ stand: 'aus', kennung: body.kennung }); return done(); }
      if (name === 'github/verbinden') {
        const anmeldung = { code: 'WDJB-MJHT', adresse: 'https://github.com/login/device', bis: ago(-0.25), stand: 'wartet' };
        hub({ anmeldung, fehler: null });
        return json(res, 200, { code: anmeldung.code, adresse: anmeldung.adresse, bis: anmeldung.bis });
      }
      if (name === 'github/abbrechen') { hub({ anmeldung: null, fehler: null }); return done(); }
      if (name === 'github/trennen') { hub(githubOf({ stand: 'aus', kennung: s.github.kennung })); return done(); }
      if (name === 'github/abrufen') return done(202);
      return no(404, 'adresse_unbekannt', 'Das ging nicht', 'Diese Adresse gibt es nicht.');
    });
    return undefined;
  }

  /** The answers of the account service, in the shapes of the real one. */
  function account(k, name, req, res) {
    const no = (status, fehler, text, more) => json(res, status, { fehler, text, ...more });
    const done = () => { res.writeHead(204, { 'Cache-Control': 'no-store' }); res.end(); };
    if (name === 'stand') {
      return json(res, 200, { eingerichtet: k.eingerichtet, angemeldet: k.angemeldet, zweiter: k.angemeldet && k.zweiter, regeln: { laenge: 12 } });
    }
    if (req.method !== 'POST') return no(405, 'anfrage', 'Diese Adresse nimmt nur POST an.');
    if (!/^application\/json/.test(req.headers['content-type'] || '')) return no(415, 'anfrage', 'Diese Adresse nimmt nur JSON an.');
    if (req.headers.origin !== 'http://' + req.headers.host) return no(403, 'herkunft', 'Fremde Herkunft.');
    let text = '';
    req.setEncoding('utf8');
    req.on('data', (part) => { text += part; });
    req.on('end', () => {
      const body = JSON.parse(text);
      k.bodies.push({ name, body });
      if (k.warten) return no(429, 'warten', 'Zu viele Versuche. Bitte warte kurz.', { warten: k.warten });
      const wrong = () => no(401, 'anmeldung', 'Die Anmeldung hat nicht geklappt. Bitte prüfe deine Eingabe.');
      const code = (value) => (value === k.code ? '' : value ? 'Der Code stimmt nicht oder wurde schon benutzt.' : 'Bitte gib den Code aus deiner Authenticator-App ein.');
      if (name === 'einrichten') {
        if (body.code !== k.einrichtung) return no(400, 'code', 'Der Einrichtungscode stimmt nicht. Er steht im Log des Containers.');
        Object.assign(k, { eingerichtet: true, angemeldet: true, passwort: body.passwort });
        return done();
      }
      if (name === 'anmelden') {
        if (body.passwort !== k.passwort) return wrong();
        if (k.zweiter && code(body.zweiter)) return no(401, 'zweiter', code(body.zweiter));
        k.angemeldet = true;
        return done();
      }
      if (name === 'abmelden') { k.angemeldet = false; return done(); }
      if (!k.angemeldet) return no(401, 'sitzung', 'Bitte melde dich an.');
      const given = name === 'passwort' ? body.alt : body.passwort;
      if (given !== k.passwort) return wrong();
      if (name === 'zweiter/beginnen') return json(res, 200, { geheimnis: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', adresse: 'otpauth://totp/Projektseite%3Aexample.test?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Projektseite&algorithm=SHA1&digits=6&period=30' });
      if (name === 'zweiter/bestaetigen') {
        if (body.zweiter !== k.code) return no(400, 'zweiter', 'Der Code stimmt nicht. Bitte prüfe auch die Uhrzeit des Handys.');
        k.zweiter = true;
        return json(res, 200, { ersatz: Array.from({ length: 10 }, (x, i) => 'ABCD-EFGH-IJKL-MNO' + 'PQRSTUVWXY'[i]) });
      }
      if (k.zweiter && code(body.zweiter)) return no(401, 'zweiter', code(body.zweiter));
      if (name === 'zweiter/aus') { k.zweiter = false; return done(); }
      if (name === 'passwort') { k.passwort = body.neu; return done(); }
      return no(404, 'adresse', 'Nicht gefunden.');
    });
    return undefined;
  }

  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const address = `http://127.0.0.1:${server.address().port}`;
  return { address, state, close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }) };
}
