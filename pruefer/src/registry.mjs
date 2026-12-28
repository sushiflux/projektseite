// Public image registries: does the image exist, which build is current, which tags are there. Only registries on the list are
// asked, so a compose file cannot make the checker call an address of its choice.
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { liesJson, schreibe } from './ablage.mjs';
import { hoechste, vergleich } from './versionen.mjs';
import { Netzfehler } from './netz.mjs';

const ARTEN = ['application/vnd.oci.image.index.v1+json', 'application/vnd.docker.distribution.manifest.list.v2+json', 'application/vnd.oci.image.manifest.v1+json', 'application/vnd.docker.distribution.manifest.v2+json'].join(', ');

export function registry({ e, netz }) {
  const marken = new Map(); // access tokens for anonymous reading, in memory only

  async function kopf(host, pfad) {
    const anmeldung = e.adressen.anmeldung[host];
    if (!anmeldung) return {};
    const k = host + '/' + pfad, da = marken.get(k);
    if (da && da.bis > Date.now()) return da.kopf;
    const kopf = await netz.frage(anmeldung + '&scope=' + encodeURIComponent('repository:' + pfad + ':pull'), async (a) => {
      const j = JSON.parse((await netz.inhalt(a, 1024 * 1024)).toString('utf8')), m = j.token ?? j.access_token;
      return typeof m === 'string' ? { Authorization: 'Bearer ' + m } : {};
    });
    marken.set(k, { kopf, bis: Date.now() + 200_000 });
    return kopf;
  }

  const kennt = (host) => Object.hasOwn(e.adressen.registry, host);

  /** Digest a tag points to right now; null when there is no such public image. A HEAD request does not count as a download. */
  async function digest(img, tag = img.tag) {
    return netz.frage(`${e.adressen.registry[img.host]}/v2/${img.pfad}/manifests/${img.digest && !tag ? img.digest : tag}`, async (a) => {
      await a.body?.cancel();
      if (a.ok) return a.headers.get('docker-content-digest') ?? img.digest ?? Promise.reject(new Netzfehler('Antwort ohne Prüfsumme'));
      if ([401, 403, 404].includes(a.status)) return null;
      throw new Netzfehler('Status ' + a.status, a.status);
    }, { methode: 'HEAD', kopf: { Accept: ARTEN, ...(await kopf(img.host, img.pfad)) } });
  }

  async function tags(img) {
    const datei = join(e.datenbank, 'tags', createHash('sha256').update(img.host + '/' + img.pfad).digest('hex') + '.json'), alt = await liesJson(datei);
    if (alt && Date.now() - alt.geholt < e.zeiten.frischNeueste) return alt.tags;
    try {
      const alle = [];
      let naechste = `${e.adressen.registry[img.host]}/v2/${img.pfad}/tags/list?n=1000`;
      for (let i = 0; naechste && i < 40; i++) naechste = await netz.frage(naechste, async (a) => {
        if (!a.ok) { await a.body?.cancel(); throw new Netzfehler('Status ' + a.status, a.status); }
        alle.push(...(JSON.parse((await netz.inhalt(a)).toString('utf8')).tags ?? []).filter((t) => typeof t === 'string'));
        const weiter = /<([^>]+)>;\s*rel="?next"?/.exec(a.headers.get('link') ?? '')?.[1];
        return weiter ? new URL(weiter, naechste).href : null;
      }, { kopf: await kopf(img.host, img.pfad) });
      // the versions are all that is needed; the list also holds thousands of build names
      const brauchbar = alle.filter((t) => FORM.test(t));
      await schreibe(datei, JSON.stringify({ geholt: Date.now(), tags: brauchbar }));
      return brauchbar;
    } catch (fehler) {
      if (alt && Date.now() - alt.geholt < e.zeiten.notvorrat) return alt.tags;
      throw fehler;
    }
  }

  return { kennt, digest, tags };
}

const FORM = /^(v?)(\d+(?:\.\d+)*)((?:-[a-z][a-z0-9.]*)*)$/;
const VORAB = /-(alpha|beta|rc|preview|pre|dev|nightly|snapshot|canary|edge|test)\d*/;

/** Newest tag built like the given one ("18-alpine" -> "19-alpine"), or null when there is none newer or the tag is no version. */
export function neuererTag(tag, tags) {
  const m = FORM.exec(tag ?? '');
  if (!m) return null;
  const stellen = m[2].split('.').length;
  const passend = tags.map((t) => FORM.exec(t)).filter((t) => t && t[1] === m[1] && t[3] === m[3] && t[2].split('.').length === stellen && !VORAB.test(t[3])
    // a date in place of a version ("20260101") is not "newer"
    && (Number(t[2].split('.')[0]) < 1000 || Number(m[2].split('.')[0]) >= 1000));
  const neu = hoechste(passend.map((t) => t[2]));
  return neu !== null && vergleich(neu, m[2]) > 0 ? m[1] + neu + m[3] : null;
}
