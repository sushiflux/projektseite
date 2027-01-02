// Every project has an address of its own for its mockups, and with it a store of its own in the browser: what a mockup keeps,
// no mockup of another project can read or change. Only where the configuration names a parent host ($mockup_eltern, the PC). In
// the server image it is empty, and the mockups stay under the address of the site.
// "Site" is the address of the pages, "project host" that of the mockups of one project.
import projekte from './projekte.js';

// A cookie with this beginning only the very host can set that reads it. A mockup can set others for the parent host.
const FEST = '__Host-', WAHL = FEST + 'projuvo';
const JAHR = 31536000;
// where a project host takes over look and filter, and where the answers kept under the former address arrive
const ANKUNFT = '/_an/', UMZUG = '/_umzug/', MODUS = '/_modus/';
// under which name and how long what goes along waits in the shared memory
const ZETTEL = 'Ankunft ', ZETTEL_MS = 30000;
const MODI = ['light', 'dark'], DESIGNS = ['modern', 'kachel'], FILTER = ['alle', 'aktiv', 'wartet'];

const eltern = (r) => r.variables.mockup_eltern || '';
const port = (r) => { const m = /:\d{1,5}$/.exec(r.headersIn.Host || ''); return m ? m[0] : ''; };
const host = (r) => String(r.headersIn.Host).slice(0, -port(r).length || undefined).toLowerCase();
const keks = (r, name) => { const m = new RegExp('(?:^|; )' + name + '=([^;]*)').exec(r.headersIn.Cookie || ''); return m ? m[1] : ''; };
const aus = (liste, wert) => (liste.includes(wert) ? wert : '');

/** Host and port of the project's own address, or null when two projects would share one. */
function projektHost(r, o) {
  const s = projekte.schild(o);
  return s && s + '.' + eltern(r) + port(r);
}

/** What a project host has been told last: { design, haupt }. Without it, or with anything else in it, the usual. */
function wahl(r) {
  const [design, haupt] = keks(r, WAHL).split('.');
  return { design: aus(DESIGNS, design) || DESIGNS[0], haupt: (haupt === 'projekte' ? haupt : eltern(r)) + port(r) };
}

// Lax where a link leads over from http://projekte: for a browser that is another website, and Strict would hold the cookie back.
// None of them allows anything, they only say how a page looks.
const einKeks = (name, wert, jahre) => name + '=' + wert + '; Path=/; Max-Age=' + (jahre ? JAHR : 10) + '; SameSite=' + (name === WAHL ? 'Lax' : 'Strict') + (name.startsWith(FEST) ? '; Secure' : '');

/**
 * On the site: where an address of a mockup is found now. The start page of the mockups goes by way of ANKUNFT, which takes
 * the look along, because a cookie of the site does not reach the project host. The part behind "#" is kept by the browser.
 * What is taken along stays here and the address carries a random number only: otherwise any website could write such an
 * address and tell a project, for example, that the site stands somewhere else.
 */
function ziel(r, o, rest) {
  const h = projektHost(r, o);
  if (!h) return null;
  const pfad = '/' + o.pfad + '/mockups/' + rest.split('/').map(encodeURIComponent).join('/') + (r.variables.args ? '?' + r.variables.args : '');
  if (rest !== '' && rest !== 'index.html') return 'http://' + h + pfad;
  const nummer = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('hex');
  const mit = { o: o.slug, pfad, design: r.variables.design, modus: aus(MODI, keks(r, 'clr-mode')), haupt: host(r) === 'projekte' ? 'projekte' : '', filter: aus(FILTER, keks(r, 'projuvo-filter')) };
  try { ngx.shared.gelesen.set(ZETTEL + nummer, JSON.stringify(mit), ZETTEL_MS); } catch (fehler) { return 'http://' + h + pfad; }
  return 'http://' + h + ANKUNFT + '?' + nummer;
}

/** On a project host: { ziel, kekse } as ziel() has left them. An old or foreign number leads to the mockups, without cookies. */
function ankunft(r, o) {
  const alt = /^[0-9a-f]{32}$/.test(r.variables.args || '') && ngx.shared.gelesen.get(ZETTEL + r.variables.args), d = alt ? JSON.parse(alt) : null;
  if (!d || d.o !== o.slug) return { ziel: '/' + o.pfad + '/mockups/', kekse: [] };
  const kekse = [einKeks(WAHL, d.design + '.' + d.haupt, true)];
  if (d.modus) kekse.push(einKeks('clr-mode', d.modus, true));
  if (d.filter) kekse.push(einKeks('projuvo-filter', d.filter, false));
  return { ziel: d.pfad, kekse };
}

/**
 * The site keeps the design in a cookie that no project host can set for it. One from before, or none, becomes such a cookie
 * with the first page. Browsers take it from an address below "localhost" only, and only there a project host could interfere.
 */
function festhalten(r) {
  if (eltern(r) && host(r) === eltern(r) && !keks(r, FEST + 'design')) r.headersOut['Set-Cookie'] = [einKeks(FEST + 'design', r.variables.design, true)];
}

/** The project a request comes from by its header Origin, which the browser writes itself: { o, herkunft }, or null. */
function absender(r) {
  const m = /^http:\/\/([a-z0-9-]{1,63})\.([a-z.]+)(:\d{1,5})?$/.exec(r.headersIn.Origin || '');
  const o = m && eltern(r) && m[2] === eltern(r) && (m[3] || '') === port(r) ? projekte.nachSchild(m[1]) : null;
  return o && { o, herkunft: r.headersIn.Origin };
}
/** True when a request to a project host comes from the site. */
const vomHaupthost = (r) => ['projekte', eltern(r)].some((h) => r.headersIn.Origin === 'http://' + h + port(r));

export default { ANKUNFT, UMZUG, MODUS, MODI, eltern, host, keks, projektHost, wahl, ziel, ankunft, festhalten, einKeks, absender, vomHaupthost };
