// Open lists: a registration file only counts while its program answers with the same project.
import fs from 'fs';
import crypto from 'crypto';
import auslesen from './auslesen.js';
import betrieb from './betrieb.js';

const ORDNER = '/listen';
const MAX_DATEI = 4096;
const FRIST = 3000; // ms for the whole question: a program that hangs must not hold up the page for long, a busy PC must not make a list vanish

const dateiname = (slug) => crypto.createHash('sha256').update(slug).digest('hex').slice(0, 32) + '.json';

/** Names of the registration files, so that projects without one cost nothing. */
function vorhandene() {
  if (betrieb.server()) return []; // the lists run on the PC, nothing here may ask for them
  try { return fs.readdirSync(ORDNER); } catch (fehler) { return []; }
}

function gemeldet(slug, dateien) {
  const datei = dateiname(slug);
  if (!dateien.includes(datei)) return null;
  try {
    const info = fs.lstatSync(ORDNER + '/' + datei);
    if (!info.isFile() || info.size > MAX_DATEI) return null;
    return auslesen.anmeldung(fs.readFileSync(ORDNER + '/' + datei, 'utf8'), slug);
  } catch (fehler) { return null; }
}

async function antwortet(liste, slug) {
  try {
    const antwort = await ngx.fetch('http://host.docker.internal:' + liste.port + '/' + liste.token + '/status', { headers: { Host: '127.0.0.1:' + liste.port } });
    if (antwort.status !== 200) return false;
    const inhalt = await antwort.json();
    return !!inhalt && inhalt.ok === true && inhalt.slug === slug;
  } catch (fehler) { return false; }
}

/** The open list of a project, or null. */
async function offene(slug, dateien) {
  const liste = gemeldet(slug, dateien || vorhandene());
  if (!liste) return null;
  let uhr; // must not outlive the question: it would hold up the next request on the same connection
  const frist = new Promise((fertig) => { uhr = setTimeout(() => { uhr = null; fertig(false); }, FRIST); });
  try { return (await Promise.race([antwortet(liste, slug), frist])) ? liste : null; } finally { if (uhr !== null) clearTimeout(uhr); } // clearing one that has fired kills the worker
}

export default { vorhandene, offene };
