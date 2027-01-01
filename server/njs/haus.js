// Adds the frame of the site to the start page of a Mockup-Zentrale while it is served. The file itself belongs to another
// project and is never changed. Which frame depends on the chosen design: "Modern" is library, stage and colours, "Kachel"
// the bar with the house (web/kachel/haus.js), which shows nothing of other projects.
// The page may not ask for anything itself (connect-src 'none'), so what the library of "Modern" shows of the projects comes
// with it, and only in the page a person opens: names, numbers and days, no titles and no paths.
import crypto from 'crypto';

const sicher = (text) => String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// as data, never as code; without "<" nothing in it can end the element
const daten = (stand) => (stand ? '<script type="application/json" id="projuvo-stand">' + JSON.stringify(stand).replace(/</g, '\\u003c') + '</script>\n' : '');
const zeile = (skript, projekt) => '<script src="' + skript + '" data-projekt="' + sicher(projekt) + '" defer></script>\n';
// Before the first painting: the page stays empty in the colour of the site until haus.js shows it, but never longer than a
// moment. Inside a frame, or as a view within a question, nothing of this applies.
const WARTEN = '<style>html.ps-wait{background:#e6e8ec}html.ps-wait.ps-dark{background:#141920}html.ps-wait body{visibility:hidden}</style>\n'
  + "<script>(function(e){if(top!==self||/[?&]zentrale=1(&|$)/.test(location.search))return;e.add('ps-wait');if(/(?:^|; )clr-mode=dark/.test(document.cookie))e.add('ps-dark');setTimeout(function(){e.remove('ps-wait','ps-dark')},2500)})(document.documentElement.classList)</script>\n";
const STILE = ['zentrale.css', 'anmelden/grundlage.css', 'style.css', 'buehne.css', 'schmal.css'];
const SKRIPTE = ['marke.js', 'farben.js', 'arbeit.js', 'teile.js', 'rahmen.js', 'buehne.js'];
// fetched early, so that haus.js finds all it needs ready
const VORAB = WARTEN + STILE.map((d) => '<link rel="preload" as="style" href="/_seite/' + d + '">\n').concat(SKRIPTE.map((d) => '<link rel="preload" as="script" href="/_seite/' + d + '">\n')).join('')
  + '<link rel="preload" as="font" type="font/woff2" href="/_seite/anmelden/schrift.woff2" crossorigin>\n';
// "Kachel": fetched early, so that haus.js finds the look of the site ready; on its own this line changes nothing
const VORAB_KACHEL = '<link rel="preload" as="style" href="/_seite/kachel/zentrale.css">\n';
const KENNZEICHEN = '_zentrale/app.js'; // only a generated Zentrale loads this

/** The page with some lines before its </head> and before its last </body>, or null when it is no Zentrale or has none. Works
    on bytes: nothing else changes. kachel: the lines of that design, which never carry what is known about the projects. */
function einfuegen(inhalt, projekt, stand, kachel) {
  if (inhalt.indexOf(KENNZEICHEN) < 0) return null;
  const stelle = Math.max(inhalt.lastIndexOf('</body>'), inhalt.lastIndexOf('</BODY>'));
  if (stelle < 0) return null;
  const kopf = inhalt.indexOf('</head>'), vorn = kopf > 0 && kopf < stelle ? kopf : -1;
  return Buffer.concat((vorn < 0 ? [inhalt.subarray(0, stelle)] : [inhalt.subarray(0, vorn), Buffer.from(kachel ? VORAB_KACHEL : VORAB), inhalt.subarray(vorn, stelle)])
    .concat([Buffer.from(kachel ? zeile('/_seite/kachel/haus.js', projekt) : daten(stand) + zeile('/_seite/haus.js', projekt)), inhalt.subarray(stelle)]));
}
/** Is it a page that gets the lines? Asked before the facts about the projects are gathered. */
const gilt = (inhalt) => inhalt.indexOf(KENNZEICHEN) >= 0;

/** ETag over the page as it is sent, so a new number in the library counts as a new page. */
const marke = (seite) => '"' + crypto.createHash('sha256').update(seite).digest('hex').slice(0, 32) + '"';

const kennt = (kopf, eigene) => !!kopf && (kopf.trim() === '*' || kopf.split(',').some((m) => m.trim().replace(/^W\//, '') === eigene));

export default { einfuegen, gilt, marke, kennt, VORAB, VORAB_KACHEL };
