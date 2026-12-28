// Shared by the tests of the checker: a zip file without packing, and OSV records.
import { crc32 } from 'node:zlib';

export function zip(dateien) {
  const teile = [], verzeichnis = [];
  let ort = 0;
  const namen = Object.entries(dateien);
  for (const [name, inhalt] of namen) {
    const n = Buffer.from(name), d = Buffer.from(inhalt), k = Buffer.alloc(30), v = Buffer.alloc(46);
    k.writeUInt32LE(0x04034b50, 0); k.writeUInt16LE(20, 4); k.writeUInt32LE(crc32(d), 14); k.writeUInt32LE(d.length, 18); k.writeUInt32LE(d.length, 22); k.writeUInt16LE(n.length, 26);
    v.writeUInt32LE(0x02014b50, 0); v.writeUInt16LE(20, 4); v.writeUInt16LE(20, 6); v.writeUInt32LE(crc32(d), 16); v.writeUInt32LE(d.length, 20); v.writeUInt32LE(d.length, 24); v.writeUInt16LE(n.length, 28); v.writeUInt32LE(ort, 42);
    teile.push(k, n, d); verzeichnis.push(v, n);
    ort += 30 + n.length + d.length;
  }
  const v = Buffer.concat(verzeichnis), ende = Buffer.alloc(22);
  ende.writeUInt32LE(0x06054b50, 0); ende.writeUInt16LE(namen.length, 8); ende.writeUInt16LE(namen.length, 10); ende.writeUInt32LE(v.length, 12); ende.writeUInt32LE(ort, 16);
  return Buffer.concat([...teile, v, ende]);
}

export const eintrag = (id, ecosystem, name, { cve, stufe = 'HIGH', behoben = '2.0.0' } = {}) => [id + '.json', JSON.stringify({
  schema_version: '1.7.0', id, modified: '2026-01-01T00:00:00Z', summary: 'Lücke in ' + name, ...(cve ? { aliases: [cve] } : {}), ...(id.startsWith('MAL') ? {} : { database_specific: { severity: stufe } }),
  affected: [{ package: { ecosystem, name }, ranges: [{ type: ecosystem === 'npm' || ecosystem === 'Go' ? 'SEMVER' : 'ECOSYSTEM', events: [{ introduced: '0' }, ...(behoben ? [{ fixed: behoben }] : [])] }] }],
})];

/** A Git index (version 2, or 4 with shortened paths) naming these files; { pfad, modus } for something else than a plain file. */
export function gitIndexBauen(pfade, fassung = 2) {
  const kopf = Buffer.alloc(12), teile = [kopf];
  kopf.write('DIRC', 0, 'latin1'); kopf.writeUInt32BE(fassung, 4); kopf.writeUInt32BE(pfade.length, 8);
  let vorher = Buffer.alloc(0);
  for (const p of pfade) {
    const name = Buffer.from(p.pfad ?? p), e = Buffer.alloc(62);
    e.writeUInt32BE(p.modus ?? 0o100644, 24); e.writeUInt16BE(Math.min(name.length, 0xfff), 60);
    if (fassung === 4) {
      let gleich = 0;
      while (gleich < name.length && gleich < vorher.length && name[gleich] === vorher[gleich]) gleich++;
      let n = vorher.length - gleich;
      const laenge = [n & 127];
      while ((n >>= 7)) laenge.unshift(128 | (--n & 127));
      teile.push(e, Buffer.from(laenge), name.subarray(gleich), Buffer.alloc(1));
      vorher = name;
    } else teile.push(e, name, Buffer.alloc(8 - ((62 + name.length) % 8)));
  }
  return Buffer.concat([...teile, Buffer.alloc(20)]);
}
