// What a licence means for a program that is passed on. An assessment by its name only, no legal advice.
const menge = (s) => new Set(s.toLowerCase().trim().split(/\s+/));
// permissive, or weak copyleft that concerns only the package itself
const FREI = menge(`MIT MIT-0 MITNFA X11 ISC 0BSD BSD-1-Clause BSD-2-Clause BSD-2-Clause-Patent BSD-2-Clause-Views BSD-3-Clause BSD-3-Clause-Clear BSD-3-Clause-LBNL BSD-4-Clause BSD-Source-Code
  Apache-1.1 Apache-2.0 Unlicense CC0-1.0 CC-BY-3.0 CC-BY-4.0 CC-PDDC Zlib zlib-acknowledgement Libpng libpng-2.0 IJG libtiff BSL-1.0 BlueOak-1.0.0 WTFPL Python-2.0 PSF-2.0 PostgreSQL OFL-1.0 OFL-1.1
  Artistic-2.0 W3C W3C-20150513 NCSA curl FTL ICU Unicode-3.0 Unicode-DFS-2015 Unicode-DFS-2016 MS-PL MS-RL AFL-2.1 AFL-3.0 UPL-1.0 HPND NTP OpenSSL Ruby PHP-3.01 Vim TCL ODC-By-1.0 ECL-2.0 EFL-2.0
  bzip2-1.0.6 SMLNJ JSON MulanPSL-2.0 LGPL-2.0 LGPL-2.0-only LGPL-2.0-or-later LGPL-2.1 LGPL-2.1-only LGPL-2.1-or-later LGPL-3.0 LGPL-3.0-only LGPL-3.0-or-later
  MPL-1.1 MPL-2.0 MPL-2.0-no-copyleft-exception EPL-1.0 EPL-2.0 CDDL-1.0 CDDL-1.1 EUPL-1.1 EUPL-1.2`);
const COPYLEFT = /^(a?gpl(-|$)|osl-|sleepycat$|rpl-|cc-by-sa-|cecill-2)/i;
// own or restricting terms: use, resale or operation is not free for everybody
const EIGENE = /^(licenseref-|busl-|elastic-|sspl-|polyform-|cc-by-nc|cc-by-nd|commons-clause|unlicensed$|proprietary$|commercial$)/i;
// linking to these is allowed in spite of the GPL
const AUSNAHME = /^(classpath-exception|gcc-exception|openjdk-assembly-exception|font-exception|bison-exception|autoconf-exception|libtool-exception|linux-syscall-note|llvm-exception|universal-foss-exception|qt-gpl-exception)/i;
const RANG = { ok: 0, unbekannt: 1, eigene: 2, copyleft: 3 };

/** 'ok', 'copyleft', 'eigene' or 'unbekannt' for an SPDX expression; of "OR" one may be chosen, "AND" applies together. */
export function einstufung(ausdruck) {
  const text = typeof ausdruck === 'string' ? ausdruck.trim() : '';
  if (!text || text.length > 500) return 'unbekannt';
  if (/^see licen[sc]e/i.test(text)) return 'eigene';
  const teile = text.match(/[()]|[^\s()]+/g) ?? [];
  let i = 0, tiefe = 0;
  const wort = (w) => (teile[i] ?? '').toLowerCase() === w && ++i > 0;
  const eins = () => {
    if (wort('(')) {
      if (++tiefe > 20) throw new Error('zu tief');
      const w = oder();
      if (!wort(')')) throw new Error('Klammer fehlt');
      tiefe--;
      return w;
    }
    const id = teile[i++];
    if (!id || /^(\)|and|or|with)$/i.test(id)) throw new Error('kein Name');
    const mit = wort('with') ? teile[i++] ?? '' : '', name = id.replace(/\+$/, '');
    if (FREI.has(name.toLowerCase())) return 'ok';
    if (COPYLEFT.test(name)) return AUSNAHME.test(mit) ? 'ok' : 'copyleft';
    return EIGENE.test(name) ? 'eigene' : 'unbekannt';
  };
  const und = () => { let w = eins(); while (wort('and')) { const x = eins(); if (RANG[x] > RANG[w]) w = x; } return w; };
  const oder = () => { let w = und(); while (wort('or')) { const x = und(); if (RANG[x] < RANG[w]) w = x; } return w; };
  try { const w = oder(); return i === teile.length ? w : 'unbekannt'; } catch { return 'unbekannt'; }
}

/** Licence out of an address, as older NuGet packages name it; null when the address does not tell. */
export function lizenzAusAdresse(adresse) {
  const a = String(adresse ?? '').slice(0, 500), spdx = /^https:\/\/licenses\.nuget\.org\/([^?#]{1,200})$/i.exec(a);
  if (spdx) try { return decodeURIComponent(spdx[1]); } catch { return null; }
  if (/^https?:\/\/(www\.)?apache\.org\/licenses\/license-2\.0/i.test(a)) return 'Apache-2.0';
  const osi = /^https?:\/\/(?:www\.)?opensource\.org\/licen[sc]es?\/([\w.-]+?)(?:\.php|\.html|\/)?$/i.exec(a)?.[1].toLowerCase();
  if (osi) return { mit: 'MIT', 'apache-2.0': 'Apache-2.0', 'bsd-3-clause': 'BSD-3-Clause', 'bsd-2-clause': 'BSD-2-Clause', 'ms-pl': 'MS-PL' }[osi] ?? null;
  // the .NET platform itself, before NuGet knew licence names
  return /^https:\/\/github\.com\/(dotnet|aspnet)\/[\w.-]+\/blob\/[\w./-]+\/licen[sc]e(\.txt|\.md)?$/i.test(a) ? 'MIT' : null;
}
