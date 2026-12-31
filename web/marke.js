// The sign of a project and the measures of its logo and wordmark. Shared by the pages of Projuvo (app.js) and by
// the bar it adds to a Mockup-Zentrale (haus.js), so that a project looks the same in both heads. No dependencies.
(function () {
  'use strict';
  if (window.projuvoMarke) return;

  // the sign follows from the name alone, so it is the same on every page and stays when other projects come or go
  const SIGN_SEED = 682;
  // drawings on 48 x 48, fixed strings only; "h" is the lighter second shade
  const SIGNS = [
    '<path d="M4 34a20 20 0 0 1 40 0z"/>',
    '<path class="h" d="M14 38a15 15 0 0 1 30 0z"/><path d="M2 38a13 13 0 0 1 26 0z"/>',
    '<path d="M8 42V24a16 16 0 0 1 32 0V42H30V24a6 6 0 0 0-12 0V42z"/>',
    '<path d="M8 40C8 18 20 8 40 8C40 30 28 40 8 40z"/>',
    '<circle class="h" cx="31" cy="24" r="13"/><circle cx="18" cy="24" r="13"/>',
    '<path fill-rule="evenodd" d="M24 5a19 19 0 1 1 0 38a19 19 0 0 1 0-38zm0 11a8 8 0 1 0 0 16a8 8 0 0 0 0-16z"/>',
    '<path d="M24 4C33 15 38 22 38 30a14 14 0 0 1-28 0C10 22 15 15 24 4z"/>',
    '<path class="h" d="M3 17q10.500-10 21 0t21 0v9q-10.500 10-21 0t-21 0z"/><path d="M3 30q10.500-10 21 0t21 0v9q-10.500 10-21 0t-21 0z"/>',
    '<ellipse cx="24" cy="36" rx="18" ry="7"/><ellipse class="h" cx="24" cy="23" rx="13" ry="6"/><ellipse cx="24" cy="12" rx="8" ry="5"/>',
    '<path d="M6 8H42A36 34 0 0 1 6 42z"/>',
    '<circle class="h" cx="24" cy="13" r="8"/><path d="M5 25H43A19 18 0 0 1 5 25z"/>',
    '<path d="M24 24V5A19 19 0 0 0 24 43z"/><path class="h" d="M27 5a19 19 0 0 1 0 38z"/>',
  ].map((d) => '<svg xmlns="http://www.w3.org/2000/svg" class="sign" viewBox="0 0 48 48" aria-hidden="true" focusable="false">' + d + '</svg>');
  /** The same number for the same text, today and on every device. */
  function hash(text, seed) {
    let h = seed >>> 0;
    for (const c of text.normalize('NFC')) { h = Math.imul(h ^ c.codePointAt(0), 16777619); h ^= h >>> 13; }
    return h >>> 0;
  }
  /** The sign of the project of this name, as markup from the fixed drawings above. */
  const sign = (name) => SIGNS[hash(String(name), SIGN_SEED) % SIGNS.length];

  /** The painted part of a picture, without its empty margins, and the height of its tallest line of lettering. */
  function inkOf(img) {
    const nw = img.naturalWidth || 300, nh = img.naturalHeight || 150, k = 480 / Math.max(nw, nh);
    const W = Math.max(1, Math.round(nw * k)), H = Math.max(1, Math.round(nh * k));
    const whole = { W, H, left: 0, top: 0, w: W, h: H, line: H };
    let alpha;
    try {
      const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
      const draw = canvas.getContext('2d', { willReadFrequently: true });
      draw.drawImage(img, 0, 0, W, H);
      alpha = draw.getImageData(0, 0, W, H).data;
    } catch (e) { return whole; }
    let left = W, right = -1, top = -1, bottom = -1, line = 0, from = 0, last = -9;
    for (let y = 0; y < H; y++) {
      let painted = false;
      for (let x = 0; x < W; x++) {
        if (alpha[(y * W + x) * 4 + 3] < 25) continue;
        painted = true;
        if (x < left) left = x;
        if (x > right) right = x;
      }
      if (!painted) continue;
      if (top < 0) top = y;
      // the dot of an i still belongs to its line
      if (y - last > 1 + H * .03) from = y;
      last = bottom = y;
      line = Math.max(line, y - from + 1);
    }
    return top < 0 ? null : { W, H, left, top, w: right - left + 1, h: bottom - top + 1, line };
  }
  /** Where the painted part of a picture stands in its slot, in units of the sign height --s: logos fill a square,
      wordmarks share one line height. The result is the set of custom properties of the slot. */
  function place(b, kind) {
    let k, width, x;
    if (kind === 'logo') {
      k = 1 / Math.max(b.w, b.h);
      width = 1;
      x = (1 - b.w * k) / 2 - b.left * k;
    } else {
      // very wide lettering a little smaller, compact lettering a little larger; two lines and very long names are held back
      const line = .56 * Math.min(1.15, Math.max(.85, Math.pow(4.5 * b.h / b.w, .2)));
      k = Math.min(line / b.line, .95 / b.h, 5.2 / b.w);
      width = b.w * k;
      x = -b.left * k;
    }
    return { '--w': width, '--iw': b.W * k, '--ih': b.H * k, '--x': x, '--y': (1 - b.h * k) / 2 - b.top * k };
  }

  window.projuvoMarke = { sign, ink: inkOf, place };
})();
