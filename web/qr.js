// A small QR code writer for the second factor: bytes, error correction level M, sizes 1 to 10 (up to 213 bytes).
// The code is drawn here, so that the key never leaves the browser. Returns the rows of the symbol, true is dark.
window.ProjektQr = function (text) {
  'use strict';
  // per size: correction bytes per block, number of blocks, data bytes
  const SIZES = [null, [10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 64], [24, 2, 86], [16, 4, 108], [18, 4, 124], [22, 4, 154], [22, 5, 182], [26, 5, 216]];
  const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  const bytes = new TextEncoder().encode(text);
  const version = SIZES.findIndex((s, v) => v && 4 + (v < 10 ? 8 : 16) + 8 * bytes.length <= s[2] * 8);
  if (version < 0) throw new Error('Text too long for a QR code.');
  const [ecLen, blocks, total] = SIZES[version];

  // the data bytes: mode, length, text, end mark and padding
  const bits = [];
  const put = (value, n) => { for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  put(4, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, total * 8 - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < total * 8; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));

  // Reed-Solomon over GF(256)
  const times = (a, b) => {
    let z = 0;
    for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((b >>> i) & 1) * a; }
    return z;
  };
  const divisor = new Array(ecLen).fill(0);
  divisor[ecLen - 1] = 1;
  for (let i = 0, root = 1; i < ecLen; i++, root = times(root, 2)) {
    for (let j = 0; j < ecLen; j++) { divisor[j] = times(divisor[j], root); if (j + 1 < ecLen) divisor[j] ^= divisor[j + 1]; }
  }
  const parts = [], checks = [];
  for (let b = 0, at = 0; b < blocks; b++) {
    const length = Math.floor(total / blocks) + (b >= blocks - (total % blocks) ? 1 : 0);
    const part = data.slice(at, at += length);
    const rest = new Array(ecLen).fill(0);
    for (const value of part) {
      const factor = value ^ rest.shift();
      rest.push(0);
      divisor.forEach((d, i) => { rest[i] ^= times(d, factor); });
    }
    parts.push(part);
    checks.push(rest);
  }
  const stream = [];
  for (let i = 0; i <= Math.floor(total / blocks); i++) for (const part of parts) if (i < part.length) stream.push(part[i]);
  for (let i = 0; i < ecLen; i++) for (const check of checks) stream.push(check[i]);

  // the fixed patterns
  const size = 17 + 4 * version;
  const grid = Array.from({ length: size }, () => new Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => { grid[y][x] = !!dark; fixed[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy)), x = cx + dx, y = cy + dy;
        if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
      }
    }
  }
  const at = ALIGN[version];
  at.forEach((cx, i) => at.forEach((cy, j) => {
    const last = at.length - 1;
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  function format(mask) {
    let rest = mask;
    for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
    const word = ((mask << 10) | rest) ^ 0x5412, bit = (i) => (word >>> i) & 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, 1);
  }
  format(0);
  if (version >= 7) {
    let rest = version;
    for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
    const word = (version << 12) | rest;
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3), b = Math.floor(i / 3), bit = (word >>> i) & 1;
      set(a, b, bit); set(b, a, bit);
    }
  }

  // the data in columns of two, from the right, up and down in turns
  let n = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - step : step;
        if (fixed[y][x] || n >= stream.length * 8) continue;
        grid[y][x] = !!((stream[n >>> 3] >>> (7 - (n & 7))) & 1);
        n++;
      }
    }
  }

  // of the eight masks the one with the calmest picture
  const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
    (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];
  const flip = (mask) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[mask](x, y) === 0) grid[y][x] = !grid[y][x]; };
  function penalty() {
    let sum = 0, dark = 0;
    const lines = [...grid, ...grid.map((row, x) => grid.map((r) => r[x]))];
    for (const line of lines) {
      let run = 1;
      for (let i = 1; i <= size; i++) {
        if (i < size && line[i] === line[i - 1]) { run++; continue; }
        if (run >= 5) sum += run - 2;
        run = 1;
      }
      const text_ = line.map((v) => (v ? '1' : '0')).join('');
      for (let i = text_.indexOf('1011101'); i >= 0; i = text_.indexOf('1011101', i + 1)) {
        if (/^0000$/.test(('0000' + text_).slice(i, i + 4)) || /^0000$/.test((text_ + '0000').slice(i + 7, i + 11))) sum += 40;
      }
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (grid[y][x]) dark++;
        if (x && y && grid[y][x] === grid[y][x - 1] && grid[y][x] === grid[y - 1][x] && grid[y][x] === grid[y - 1][x - 1]) sum += 3;
      }
    }
    return sum + Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
  }
  let best = 0, least = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    flip(mask);
    format(mask);
    const p = penalty();
    if (p < least) { least = p; best = mask; }
    flip(mask);
  }
  flip(best);
  format(best);
  return grid;
};
