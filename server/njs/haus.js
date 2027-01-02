// Adds the frame of the site to the start page of a Mockup-Zentrale while it is served. The file itself belongs to another
// project and is never changed. Which frame depends on the chosen design: "Modern" is library, stage and colours, "Kachel"
// the bar with the house (web/kachel/haus.js).
// Every script of a mockup can read this page, and what it can read it can carry out. So nothing about another project may
// stand in it, be loaded into it or be kept by it. The library of "Modern" is a frame it cannot look into (bibliothek.js).
import crypto from 'crypto';
import bibliothek from './bibliothek.js';

const HEIM = '/_seite/heim.js';
const sicher = (text) => String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// as data, never as code; without "<" nothing in it can end the element
const daten = (id, stand) => (stand ? '<script type="application/json" id="' + id + '">' + JSON.stringify(stand).replace(/</g, '\\u003c') + '</script>\n' : '');
/** heim: { haupt, host, pfad, design } where the mockups have an address of their own (adressen.js); the page then knows the way to the site. */
const heimZeile = (heim) => (heim ? '<script src="' + HEIM + '" data-haupt="' + heim.haupt + '" data-design="' + heim.design + '" defer></script>\n' : '');
const zeile = (skript, projekt) => '<script src="' + skript + '" data-projekt="' + sicher(projekt) + '" defer></script>\n';
// Before the first painting: the page stays empty in the colour of the site until haus.js shows it, but never longer than a
// moment. Inside a frame, or as a view within a question, nothing of this applies.
const WARTEN = '<style>html.ps-wait{background:#e6e8ec}html.ps-wait.ps-dark{background:#141920}html.ps-wait body{visibility:hidden}</style>\n'
  + "<script>(function(e){if(top!==self||/[?&]zentrale=1(&|$)/.test(location.search))return;e.add('ps-wait');if(/(?:^|; )clr-mode=dark/.test(document.cookie))e.add('ps-dark');setTimeout(function(){e.remove('ps-wait','ps-dark')},2500)})(document.documentElement.classList)</script>\n";
// What earlier versions kept in the browser about the projects, and the place in the library, which is meant for the page
// after it only. Away before the first script of the Zentrale or of a mockup in it runs.
// The shared store is changed through an empty frame, as in theme.js: an open mockup of another project would hear the address.
const AUFRAEUMEN = "<script>(function(l,s,k,i,f){try{if(l.getItem('projuvo-farben')!==null){f=document.createElement('iframe');document.documentElement.append(f);f.contentWindow.localStorage.removeItem('projuvo-farben');f.remove()}for(i=s.length;i--;){k=s.key(i);if(/^projuvo-(projekte$|platz$|mockups-)/.test(k))s.removeItem(k)}"
  + "k='projuvo-bibliothek';if(s.getItem(k)){f=JSON.parse(s.getItem(k)).filter;s.setItem(k,JSON.stringify({filter:/^(aktiv|wartet)$/.test(f)?f:''}))}}catch(e){}})(localStorage,sessionStorage)</script>\n";
// Once per project and browser, before anything of the Zentrale runs: the answers kept under the former address come over (umzug.js).
// The rest of the page becomes plain text that nobody sees, otherwise the Zentrale would already write here. After that, light or
// dark as on the site, before the first painting; an address that asks for one wins. The mark in the store of the tab stands
// before the way begins: if it ends somewhere, the mockups open all the same, and the next tab tries again.
const umzug = (heim) => (heim ? "<script>(function(l,s,m,p){try{if(top!==self||/[?&]zentrale=1(&|$)/.test(location.search)||(l.getItem('projuvo-umzug')+' '+s.getItem('projuvo-umzug')).split(' ').indexOf(m)>=0){m=/(?:^|; )clr-mode=(light|dark)(?:;|$)/.exec(document.cookie);if(m&&!/[?&]m=/.test(location.search))document.documentElement.dataset.m=m[1];return}s.setItem('projuvo-umzug',(s.getItem('projuvo-umzug')||'')+' '+m);document.write('<plaintext hidden>');location.replace('http://'+m+'/_umzug/'+p+'/?z='+encodeURIComponent(location.pathname+location.search+location.hash))}catch(e){}})(localStorage,sessionStorage,"
  + JSON.stringify(heim.host) + ',' + JSON.stringify(heim.pfad) + ')</script>\n' : '');
const STILE = ['zentrale.css', 'anmelden/grundlage.css', 'style.css', 'buehne.css', 'haus.css', 'schmal.css'];
const SKRIPTE = ['marke.js', 'farben.js', 'teile.js', 'buehne.js'], SCHRIFT = '/_seite/anmelden/schrift.woff2';
const KACHEL_STIL = '/_seite/kachel/zentrale.css';
// fetched early, so that haus.js finds all it needs ready
const VORAB = AUFRAEUMEN + WARTEN + STILE.map((d) => '<link rel="preload" as="style" href="/_seite/' + d + '">\n').concat(SKRIPTE.map((d) => '<link rel="preload" as="script" href="/_seite/' + d + '">\n')).join('')
  + '<link rel="preload" as="font" type="font/woff2" href="' + SCHRIFT + '" crossorigin>\n';
// "Kachel": fetched early, so that haus.js finds the look of the site ready; on its own this line changes nothing
const VORAB_KACHEL = AUFRAEUMEN + '<link rel="preload" as="style" href="' + KACHEL_STIL + '">\n';
// All files of the site the frame needs, for the content policy of the page (regel.js). Nothing else of the site loads there.
const seite = (d) => '/_seite/' + d;
const BRAUCHT = { skript: SKRIPTE.concat('haus.js').map(seite), stil: STILE.map(seite), schrift: [SCHRIFT], bild: ['wordmark-light-bg.svg', 'anmelden/wordmark-dark-bg.svg'].map(seite), rahmen: [bibliothek.WEG] };
const BRAUCHT_KACHEL = { skript: ['marke.js', 'kachel/haus.js'].map(seite), stil: [KACHEL_STIL], schrift: ['/_seite/kachel/fonts/sofia-sans-semi-condensed-latin-wght-normal.woff2'], bild: ['/_seite/kachel/korn.png'] };
/** With the files and addresses an own address needs besides. */
const mitHeim = (b) => Object.assign({}, b, { skript: b.skript.concat(HEIM), fragen: ['/_modus/'] });
const KENNZEICHEN = '_zentrale/app.js'; // only a generated Zentrale loads this

/** The page with some lines before its </head> and before its last </body>, or null when it is no Zentrale or has none. Works
    on bytes: nothing else changes. selbst: { ordner, pfad, marke } of this very project, never of another one.
    kachel: the lines of that design. heim: see heimZeile. */
function einfuegen(inhalt, projekt, selbst, kachel, heim) {
  if (inhalt.indexOf(KENNZEICHEN) < 0) return null;
  const stelle = Math.max(inhalt.lastIndexOf('</body>'), inhalt.lastIndexOf('</BODY>'));
  if (stelle < 0) return null;
  const kopf = inhalt.indexOf('</head>'), vorn = kopf > 0 && kopf < stelle ? kopf : -1;
  return Buffer.concat((vorn < 0 ? [inhalt.subarray(0, stelle)] : [inhalt.subarray(0, vorn), Buffer.from((kachel ? VORAB_KACHEL : VORAB) + umzug(heim)), inhalt.subarray(vorn, stelle)])
    .concat([Buffer.from((kachel ? '' : daten('projuvo-projekt', selbst)) + heimZeile(heim) + zeile(kachel ? '/_seite/kachel/haus.js' : '/_seite/haus.js', projekt)), inhalt.subarray(stelle)]));
}
/** The shell of a normal page with what was known last about the projects. No other page may frame it, so no mockup reads it. */
function mitStand(inhalt, stand) {
  const stelle = stand ? inhalt.lastIndexOf('</body>') : -1;
  return stelle < 0 ? inhalt : Buffer.concat([inhalt.subarray(0, stelle), Buffer.from(daten('projuvo-stand', stand)), inhalt.subarray(stelle)]);
}
/** Is it a page that gets the lines? */
const gilt = (inhalt) => inhalt.indexOf(KENNZEICHEN) >= 0;

/** ETag over the page as it is sent, so another logo counts as a new page. */
const marke = (seite) => '"' + crypto.createHash('sha256').update(seite).digest('hex').slice(0, 32) + '"';

const kennt = (kopf, eigene) => !!kopf && (kopf.trim() === '*' || kopf.split(',').some((m) => m.trim().replace(/^W\//, '') === eigene));

export default { einfuegen, mitStand, gilt, marke, kennt, VORAB, VORAB_KACHEL, BRAUCHT, BRAUCHT_KACHEL, mitHeim, umzug };
