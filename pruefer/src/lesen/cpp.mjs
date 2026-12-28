// C++ libraries a project pins itself, in third_party/manifest.json:
//   { "components": [{ "id", "name", "version", "source", "shipped", "fetch": { "kind": "git", "url", "ref", "commit" } }] }
export const CPP_LISTE = 'third_party/manifest.json';

// the same library under an earlier address
const UMGEZOGEN = {
  'github.com/glennrp/libpng': 'github.com/pnggroup/libpng', 'github.com/openexr/openexr': 'github.com/academysoftwarefoundation/openexr',
  'github.com/openimageio/oiio': 'github.com/academysoftwarefoundation/openimageio', 'github.com/imageworks/opencolorio': 'github.com/academysoftwarefoundation/opencolorio',
  'github.com/libsdl-org/libtiff': 'gitlab.com/libtiff/libtiff', 'github.com/vadz/libtiff': 'gitlab.com/libtiff/libtiff', 'github.com/meta/zstd': 'github.com/facebook/zstd', 'github.com/nmoinvaz/minizip': 'github.com/zlib-ng/minizip-ng',
  'github.com/freecadweb/freecad': 'github.com/freecad/freecad', 'github.com/embree/embree': 'github.com/renderkit/embree', 'github.com/oneapi-src/onetbb': 'github.com/uxlfoundation/onetbb', 'github.com/intel/tbb': 'github.com/uxlfoundation/onetbb',
  'github.com/eigenteam/eigen-git-mirror': 'gitlab.com/libeigen/eigen',
};
/** One spelling for a repository address: "github.com/owner/name", or null. */
export function repoVon(adresse) {
  const m = /^(?:https?|git):\/\/(?:www\.)?(github\.com|gitlab\.com|bitbucket\.org)\/([\w.-]{1,100}\/[\w.-]{1,100})/i.exec(String(adresse).slice(0, 500));
  if (!m) return null;
  const r = (m[1] + '/' + m[2]).toLowerCase().replace(/\.git$/, '');
  return Object.hasOwn(UMGEZOGEN, r) ? UMGEZOGEN[r] : r;
}

/** Version inside a tag or a text: "V8_0_2" -> "8.0.2", "boost-1.92.0" -> "1.92.0", "1.2-rc1" -> "1.2-rc1". Null without a number. */
export function versionAus(text) {
  const m = /(?:^|[^\d.])(\d{1,8}(?:[._-]\d{1,8}){0,5})(?!\d)(?:[._-]?((?:alpha|beta|rc|pre|dev)[._-]?\d{0,4})(?![a-z]))?/i.exec(String(text).slice(0, 200));
  if (!m) return null;
  const zahl = m[1].split(/[._-]/).map((z) => String(Number(z)));
  while (zahl.length > 2 && zahl.at(-1) === '0') zahl.pop();
  return zahl.join('.') + (m[2] ? '-' + m[2].toLowerCase().replace(/[._-]/g, '') : '');
}

/** [{ name, version, klar, repos, dev }], or null when the file is not such a list. */
export function cppListe(inhalt) {
  const j = JSON.parse(inhalt);
  if (!Array.isArray(j?.components)) return null;
  const aus = [];
  for (const c of j.components.slice(0, 500)) {
    if (typeof c?.version !== 'string' || typeof (c.name ?? c.id) !== 'string') continue;
    const repos = [repoVon(c.fetch?.url), repoVon(c.source)].filter(Boolean);
    // every library of Boost has its own repository
    if (/^https?:\/\/(www\.)?boost\.org/i.test(String(c.source))) repos.push('github.com/boostorg/*');
    const name = String(c.name ?? c.id).slice(0, 200), knapp = name.replace(/\s*\(.*$/, ''); // "Boost (headers: ...)"
    aus.push({ name: knapp || name, version: c.version.slice(0, 80), klar: versionAus(c.version), repos: [...new Set(repos)], dev: c.shipped === false });
  }
  return aus;
}
