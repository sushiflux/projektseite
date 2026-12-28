// The files Git tracks, read from .git/index itself: no git program, so no hooks, filters or settings of the project can run.
/** [path]. Throws when the index is damaged or of a kind this does not read. */
export function gitIndex(b, hashLaenge = 20) {
  if (b.length < 12 + hashLaenge || b.toString('latin1', 0, 4) !== 'DIRC') throw new Error('kein Index');
  const fassung = b.readUInt32BE(4), anzahl = b.readUInt32BE(8), pfade = new Set();
  if (fassung < 2 || fassung > 4 || anzahl > b.length / 40) throw new Error('unbekannter Index');
  let i = 12, vorher = Buffer.alloc(0);
  for (let n = 0; n < anzahl; n++) {
    const start = i, modus = b.readUInt32BE(i + 24), flaggen = b.readUInt16BE(i + 40 + hashLaenge);
    i += 42 + hashLaenge;
    if (fassung >= 3 && flaggen & 0x4000) i += 2;
    let weg = 0;
    if (fassung === 4) {
      let c = b[i++];
      weg = c & 127;
      while (c & 128) { c = b[i++]; if (c === undefined || weg > 1e6) throw new Error('Index beschädigt'); weg = (weg + 1) * 128 + (c & 127); }
      if (!(weg <= vorher.length)) throw new Error('Index beschädigt');
    }
    const ende = b.indexOf(0, i);
    if (ende < 0 || ende - i > 4096) throw new Error('Index beschädigt');
    const roh = fassung === 4 ? Buffer.concat([vorher.subarray(0, vorher.length - weg), b.subarray(i, ende)]) : b.subarray(i, ende);
    if (roh.length > 4096) throw new Error('Index beschädigt');
    vorher = roh;
    // entries are filled up to 8 bytes with 1 to 8 zeros, except in version 4
    i = fassung === 4 ? ende + 1 : start + ((ende - start + 8) & ~7);
    if (modus >>> 12 === 0o10) pfade.add(roh.toString('utf8')); // ordinary files only, no links and no submodules
  }
  while (i + 8 <= b.length - hashLaenge) {
    if (b.toString('latin1', i, i + 4) === 'link') throw new Error('geteilter Index'); // the list continues in another file
    i += 8 + b.readUInt32BE(i + 4);
  }
  return [...pfade];
}
