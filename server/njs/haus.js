// Adds the house (the way back to the overview) to the start page of a Mockup-Zentrale while it is served. The file itself
// belongs to another project and is never changed.
const ZEILE = '<script src="/_seite/haus.js" defer></script>\n';
const KENNZEICHEN = '_zentrale/app.js'; // only a generated Zentrale loads this
const FASSUNG = 'haus1'; // goes into the ETag: change it together with ZEILE

/** The page with the line before its last </body>, or null when it is no Zentrale or has none. Works on bytes: nothing else changes. */
function einfuegen(inhalt) {
  if (inhalt.indexOf(KENNZEICHEN) < 0) return null;
  const stelle = Math.max(inhalt.lastIndexOf('</body>'), inhalt.lastIndexOf('</BODY>'));
  return stelle < 0 ? null : Buffer.concat([inhalt.subarray(0, stelle), Buffer.from(ZEILE), inhalt.subarray(stelle)]);
}

/** ETag of the changed page: other than the one nginx gives the plain file, so no browser keeps a copy without the line. */
const marke = (datei) => '"' + datei.stand.toString(16) + '-' + datei.inhalt.length.toString(16) + '-' + FASSUNG + '"';

const kennt = (kopf, eigene) => !!kopf && (kopf.trim() === '*' || kopf.split(',').some((m) => m.trim().replace(/^W\//, '') === eigene));

export default { einfuegen, marke, kennt };
