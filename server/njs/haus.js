// Adds the house (the way back to the overview) to the start page of a Mockup-Zentrale while it is served. The file itself
// belongs to another project and is never changed.
// The line names the project's folder: the page may not ask for it itself, and its head names the project as every other
// page of the project does.
const sicher = (text) => String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const zeile = (projekt) => '<script src="/_seite/haus.js" data-projekt="' + sicher(projekt) + '" defer></script>\n';
// fetched early, so that haus.js finds the look of the site ready; on its own this line changes nothing
const VORAB = '<link rel="preload" as="style" href="/_seite/zentrale.css">\n';
const KENNZEICHEN = '_zentrale/app.js'; // only a generated Zentrale loads this
const FASSUNG = 'haus3'; // goes into the ETag: change it together with zeile() and VORAB

/** The page with one line before its </head> and one before its last </body>, or null when it is no Zentrale or has none. Works on bytes: nothing else changes. */
function einfuegen(inhalt, projekt) {
  if (inhalt.indexOf(KENNZEICHEN) < 0) return null;
  const stelle = Math.max(inhalt.lastIndexOf('</body>'), inhalt.lastIndexOf('</BODY>'));
  if (stelle < 0) return null;
  const kopf = inhalt.indexOf('</head>'), vorn = kopf > 0 && kopf < stelle ? kopf : -1;
  return Buffer.concat((vorn < 0 ? [inhalt.subarray(0, stelle)] : [inhalt.subarray(0, vorn), Buffer.from(VORAB), inhalt.subarray(vorn, stelle)])
    .concat([Buffer.from(zeile(projekt)), inhalt.subarray(stelle)]));
}

/** ETag of the changed page: other than the one nginx gives the plain file, so no browser keeps a copy without the line. */
const marke = (datei) => '"' + datei.stand.toString(16) + '-' + datei.inhalt.length.toString(16) + '-' + FASSUNG + '"';

const kennt = (kopf, eigene) => !!kopf && (kopf.trim() === '*' || kopf.split(',').some((m) => m.trim().replace(/^W\//, '') === eigene));

export default { einfuegen, marke, kennt };
