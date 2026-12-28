// Zip files without a library: reads a large one entry by entry, writes a small one without packing.
import { open } from 'node:fs/promises';
import { crc32, inflateRawSync } from 'node:zlib';

const FENSTER = 8 * 1024 * 1024;
const zeichen = (s) => Buffer.from(s, 'latin1');

/** Yields { name, inhalt } for every entry in the order of the file. Throws when the file is damaged. */
export async function* zipLesen(pfad, { max = 32 * 1024 * 1024 } = {}) {
  const d = await open(pfad);
  try {
    const { size } = await d.stat();
    const hole = async (von, n) => { const b = Buffer.alloc(n), { bytesRead } = await d.read(b, 0, n, von); if (bytesRead !== n) throw new Error('abgeschnitten'); return b; };
    const n = Math.min(size, 65_700), ende = await hole(size - n, n), i = ende.lastIndexOf(zeichen('PK\x05\x06'));
    if (i < 0 || i + 22 > n) throw new Error('keine Zip-Datei');
    let laenge = ende.readUInt32LE(i + 12), beginn = ende.readUInt32LE(i + 16);
    if (ende.readUInt16LE(i + 10) === 0xffff || beginn === 0xffffffff) {
      const j = ende.lastIndexOf(zeichen('PK\x06\x06'));
      if (j < 0 || j + 56 > n) throw new Error('keine Zip-Datei');
      laenge = Number(ende.readBigUInt64LE(j + 40)); beginn = Number(ende.readBigUInt64LE(j + 48));
    }
    if (beginn + laenge > size || laenge > 256 * 1024 * 1024) throw new Error('abgeschnitten');
    const v = await hole(beginn, laenge), liste = [];
    for (let k = 0; k + 46 <= v.length;) {
      if (v.readUInt32LE(k) !== 0x02014b50) throw new Error('beschädigt');
      const nl = v.readUInt16LE(k + 28);
      liste.push({ name: v.toString('utf8', k + 46, k + 46 + nl), art: v.readUInt16LE(k + 10), gepackt: v.readUInt32LE(k + 20), ort: v.readUInt32LE(k + 42) });
      k += 46 + nl + v.readUInt16LE(k + 30) + v.readUInt16LE(k + 32);
    }
    liste.sort((a, b) => a.ort - b.ort);
    let fenster = Buffer.alloc(0), ab = 0;
    for (const e of liste) {
      if (e.gepackt > max || e.ort + 30 + e.gepackt > size) throw new Error('beschädigt');
      const bis = Math.min(size, e.ort + 30 + 131_072 + e.gepackt); // name and extra field together are never longer
      if (e.ort < ab || bis > ab + fenster.length) { ab = e.ort; fenster = await hole(ab, Math.min(size - ab, Math.max(FENSTER, bis - ab))); }
      const o = e.ort - ab, von = o + 30 + fenster.readUInt16LE(o + 26) + fenster.readUInt16LE(o + 28), roh = fenster.subarray(von, von + e.gepackt);
      if (roh.length !== e.gepackt || (e.art !== 0 && e.art !== 8)) throw new Error('beschädigt');
      yield { name: e.name, inhalt: e.art === 8 ? inflateRawSync(roh, { maxOutputLength: max }) : roh };
    }
  } finally { await d.close(); }
}

/** A zip file in memory from { name: text }. */
export function zipSchreiben(dateien) {
  const teile = [], verzeichnis = [], alle = Object.entries(dateien);
  let ort = 0;
  for (const [name, inhalt] of alle) {
    const n = Buffer.from(name), d = Buffer.from(inhalt), k = Buffer.alloc(30), v = Buffer.alloc(46), pruefsumme = crc32(d);
    k.writeUInt32LE(0x04034b50, 0); k.writeUInt16LE(20, 4); k.writeUInt32LE(pruefsumme, 14); k.writeUInt32LE(d.length, 18); k.writeUInt32LE(d.length, 22); k.writeUInt16LE(n.length, 26);
    v.writeUInt32LE(0x02014b50, 0); v.writeUInt16LE(20, 4); v.writeUInt16LE(20, 6); v.writeUInt32LE(pruefsumme, 16); v.writeUInt32LE(d.length, 20); v.writeUInt32LE(d.length, 24); v.writeUInt16LE(n.length, 28); v.writeUInt32LE(ort, 42);
    teile.push(k, n, d); verzeichnis.push(v, n);
    ort += 30 + n.length + d.length;
  }
  const v = Buffer.concat(verzeichnis), ende = Buffer.alloc(22);
  ende.writeUInt32LE(0x06054b50, 0); ende.writeUInt16LE(alle.length, 8); ende.writeUInt16LE(alle.length, 10); ende.writeUInt32LE(v.length, 12); ende.writeUInt32LE(ort, 16);
  return Buffer.concat([...teile, v, ende]);
}
