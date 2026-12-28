// Newest stable version of a public package, and the end of support of runtimes. Only names of public packages and products go out.
import { istVorab } from './versionen.mjs';

const NAMEN = { npm: /^(@[a-z0-9~-][\w.~-]*\/)?[a-z0-9~_-][\w.~-]{0,200}$/i, nuget: /^[\w.-]{1,100}$/, python: /^[\w.-]{1,100}$/, go: /^[\w.~-]+(\/[\w.~-]+)+$/ };

export function neueste({ e, netz }) {
  const wege = {
    npm: async (n) => (await netz.json(`${e.adressen.npm}/${n.replace('/', '%2f')}/latest`, { kuerze: (j) => ({ version: j.version }) }))?.version,
    // the search service names only listed versions; the plain version list also holds withdrawn ones
    nuget: async (n) => (await netz.json(`${e.adressen.nuget}?q=packageid:${n}&prerelease=false&semVerLevel=2.0.0`, { kuerze: (j) => ({ data: (j.data ?? []).map((d) => ({ id: d.id, version: d.version })) }) }))?.data.find((d) => String(d.id).toLowerCase() === n.toLowerCase())?.version,
    python: async (n) => (await netz.json(`${e.adressen.pypi}/${n}/json`, { kuerze: (j) => ({ version: j.info?.version }) }))?.version,
    go: async (n) => (await netz.json(`${e.adressen.go}/${n.replace(/[A-Z]/g, (b) => '!' + b.toLowerCase())}/@latest`, { kuerze: (j) => ({ version: j.Version }) }))?.version,
  };
  /** Version, or null when the source knows none. Throws when the source does not answer. */
  return async (art, name) => {
    if (!Object.hasOwn(NAMEN, art) || !NAMEN[art].test(name) || /(^|\/)\.+(\/|$)/.test(name)) return null; // ".." would lead to another address
    const v = await wege[art](name);
    return typeof v === 'string' && v.length < 80 && !istVorab(v) ? v.replace(/\+.*$/, '') : null;
  };
}

// image name -> product at endoflife.date
const PRODUKTE = {
  node: ['nodejs', 'Node.js'], 'dotnet/aspnet': ['dotnet', '.NET'], 'dotnet/sdk': ['dotnet', '.NET'], 'dotnet/runtime': ['dotnet', '.NET'], 'dotnet/runtime-deps': ['dotnet', '.NET'],
  postgres: ['postgresql', 'PostgreSQL'], golang: ['go', 'Go'], python: ['python', 'Python'], nginx: ['nginx', 'nginx'], alpine: ['alpine-linux', 'Alpine Linux'], debian: ['debian', 'Debian'], ubuntu: ['ubuntu', 'Ubuntu'],
  redis: ['redis', 'Redis'], valkey: ['valkey', 'Valkey'], 'valkey/valkey': ['valkey', 'Valkey'], mariadb: ['mariadb', 'MariaDB'], mysql: ['mysql', 'MySQL'], mongo: ['mongodb', 'MongoDB'], caddy: ['caddy', 'Caddy'],
  php: ['php', 'PHP'], ruby: ['ruby', 'Ruby'], httpd: ['apache-http-server', 'Apache HTTP Server'], traefik: ['traefik', 'Traefik'], rabbitmq: ['rabbitmq', 'RabbitMQ'], elasticsearch: ['elasticsearch', 'Elasticsearch'],
};

/** Runtime behind an image, with the version its tag names; null when unknown or without a number. */
export function laufzeitVonImage(img) {
  const p = Object.hasOwn(PRODUKTE, img.name) ? PRODUKTE[img.name] : null, version = /^v?(\d+(?:\.\d+)*)/.exec(img.tag ?? '')?.[1];
  return p && version ? { produkt: p[0], name: p[1], version } : null;
}
export function laufzeitVonDotnet(ziel) {
  const m = /^net(\d+)\.\d+(-|$)/.exec(ziel);
  return m && Number(m[1]) >= 5 ? { produkt: 'dotnet', name: '.NET', version: m[1] } : null;
}

export function unterstuetzung({ e, netz }) {
  /** { version, ende, ziel, gruppe } or null when the source does not know the version. `ende` is a date, or null when none is set. */
  return async ({ produkt, version }) => {
    const liste = await netz.json(`${e.adressen.ende}/${produkt}.json`);
    if (!Array.isArray(liste)) return null;
    const teile = version.split('.'), heute = new Date().toISOString().slice(0, 10);
    let z = null;
    for (let n = teile.length; n && !z; n--) z = liste.find((x) => String(x?.cycle) === teile.slice(0, n).join('.')) ?? (n === 1 ? liste.find((x) => String(x?.cycle) === teile[0] + '.0') : null);
    if (!z) return null;
    const lebt = (x) => x.eol === false || (typeof x.eol === 'string' && x.eol > heute);
    const lts = (x) => x.lts === true || (typeof x.lts === 'string' && x.lts <= heute);
    const ziel = liste.find((x) => lebt(x) && lts(x)) ?? liste.find(lebt);
    const ende = typeof z.eol === 'string' && /^\d{4}-\d\d-\d\d$/.test(z.eol) ? z.eol : null;
    const grenze = new Date(Date.now() + e.zeiten.bald).toISOString().slice(0, 10);
    return { version: String(z.cycle), ende, ziel: ziel && String(ziel.cycle) !== String(z.cycle) ? String(ziel.cycle) : null, faellig: z.eol === true || (ende !== null && ende <= grenze) };
  };
}
