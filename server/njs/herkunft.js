// Where the projects of the server image come from: /projekte/.herkunft.json, written by the Zentrale. Every field is
// checked; a damaged entry counts as none. On the PC there is no such file and nothing of this applies.
import fs from 'fs';
import betrieb from './betrieb.js';
import auslesen from './auslesen.js';

const DATEI = '/projekte/.herkunft.json';
const MAX_DATEI = 1024 * 1024;

const zeit = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(s) && !Number.isNaN(Date.parse(s));
const oder = (wert, gut) => wert === null || gut(wert);

/** { herkunft, liste } of one entry, or null when anything in it is not as agreed. */
function pruefe(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
  const liste = e.liste === undefined ? null : e.liste, fehler = e.fehler === undefined ? null : e.fehler;
  if (!['pc', 'github'].includes(e.quelle) || !oder(e.stand, zeit) || !oder(e.geprueft, zeit)) return null;
  if (!oder(fehler, (s) => typeof s === 'string' && s.length <= 400 && !/[\u0000-\u001f\u007f]/.test(s))) return null;
  if (!oder(liste, (l) => typeof l === 'object' && auslesen.KANAELE.includes(l.kanal) && Number.isInteger(l.zeilen) && l.zeilen >= 0 && l.zeilen < 100000)) return null;
  return { herkunft: { quelle: e.quelle, stand: e.stand, geprueft: e.geprueft, fehler }, liste: liste && { kanal: liste.kanal, zeilen: liste.zeilen } };
}

/** Function that gives { herkunft, liste } for the name of a folder; reads the file once. */
function lesen() {
  let alle = null;
  if (betrieb.server()) {
    try {
      const info = fs.lstatSync(DATEI);
      if (info.isFile() && info.size <= MAX_DATEI) alle = JSON.parse(fs.readFileSync(DATEI, 'utf8'));
    } catch (fehler) { /* not written yet, or damaged: no origin is shown */ }
  }
  return (ordner) => (alle && typeof alle === 'object' && Object.prototype.hasOwnProperty.call(alle, ordner) && pruefe(alle[ordner])) || { herkunft: null, liste: null };
}

export default { lesen, pruefe };
