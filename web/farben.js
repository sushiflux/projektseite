// The two colours of a project, taken from its own logo, and how its logo stands on the floor of a stage. The browser
// works them out once per picture and keeps them, so that a stage is lit in its colours from the first painting on.
// No dependencies.
(function () {
  'use strict';
  const STORE = 'projuvo-farben', KEPT = 300;
  // not known yet: graphite. A project without a logo: the petrol of its computed sign
  const NEUTRAL = ['#3a4454', '#252d39'], PLAIN = ['#2f7f8f', '#0e3e4b'];
  // the computed sign has a small margin of its own
  const SIGN_AIR = .1;
  const SIDE = 72, BINS = 36;

  const linear = (v) => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };
  const coded = (v) => Math.round(255 * Math.min(1, Math.max(0, v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055)));
  /** sRGB bytes to lightness, chroma and hue as the eye sees them (OKLCH). */
  function lch(r, g, b) {
    const R = linear(r), G = linear(g), B = linear(b);
    const l = Math.cbrt(.4122214708 * R + .5363325363 * G + .0514459929 * B), m = Math.cbrt(.2119034982 * R + .6806995451 * G + .1073969566 * B), s = Math.cbrt(.0883024619 * R + .2817188376 * G + .6299787005 * B);
    const x = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, y = .0259040371 * l + .7827717662 * m - .808675766 * s;
    return [.2104542553 * l + .793617785 * m - .0040720468 * s, Math.hypot(x, y), (Math.atan2(y, x) * 180 / Math.PI + 360) % 360];
  }
  function rgb(L, C, h) {
    const x = C * Math.cos(h * Math.PI / 180), y = C * Math.sin(h * Math.PI / 180);
    const l = (L + .3963377774 * x + .2158037573 * y) ** 3, m = (L - .1055613458 * x - .0638541728 * y) ** 3, s = (L - .0894841775 * x - 1.291485548 * y) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s];
  }
  /** A colour that a screen can show: too much chroma is taken back, the hue stays. */
  function hex(L, C, h) {
    let c = C, out = rgb(L, c, h);
    while (c > .005 && out.some((v) => v < -.002 || v > 1.002)) { c -= .005; out = rgb(L, c, h); }
    return '#' + out.map((v) => coded(v).toString(16).padStart(2, '0')).join('');
  }
  const apart = (a, b) => Math.abs((a - b + 540) % 360 - 180);
  const clamp = (v, low, high) => Math.min(high, Math.max(low, v));

  /** Sums up pixels; colours are added with a weight, the hue as a direction. */
  const heap = () => ({ n: 0, L: 0, C: 0, x: 0, y: 0 });
  function add(to, w, L, C, h) {
    to.n += w; to.L += L * w; to.C += C * w; to.x += Math.cos(h * Math.PI / 180) * w; to.y += Math.sin(h * Math.PI / 180) * w;
  }
  function mixed(heaps) {
    const sum = (key) => heaps.reduce((s, b) => s + b[key], 0), n = sum('n');
    return { n, L: sum('L') / n, C: sum('C') / n, h: (Math.atan2(sum('y'), sum('x')) * 180 / Math.PI + 360) % 360 };
  }

  /**
   * The colours of some pixels (RGBA bytes), or null where there is none: the strongest hue lights the stage, the next one
   * far enough away gives the wall. Both are held in a range of lightness in which white words on the stage stay readable.
   */
  function pick(data) {
    const bins = Array.from({ length: BINS }, heap), deep = heap();
    let seen = 0;
    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i + 3] / 255;
      if (alpha < .5) continue;
      seen += alpha;
      const [L, C, h] = lch(data[i], data[i + 1], data[i + 2]);
      // a deep ground with a tint of its own, such as navy, is no light but a good wall
      if (L < .4 && C > .025) add(deep, alpha, L, C, h);
      if (C >= .05 && L >= .25) add(bins[Math.floor(h / (360 / BINS)) % BINS], alpha * C ** 1.5, L, C, h);
    }
    const peaks = bins.map((b, i) => (b.n ? mixed([-1, 0, 1].map((d) => bins[(i + d + BINS) % BINS])) : null)).filter(Boolean).sort((a, b) => b.n - a.n);
    const wall = deep.n > seen * .12 ? mixed([deep]) : null;
    if (!peaks.length || peaks[0].n < seen * .0005) return wall ? [hex(.55, clamp(wall.C * 1.6, .06, .16), wall.h), hex(.3, wall.C, wall.h)] : null;
    const first = peaks[0], light = hex(clamp(first.L * 1.04, .56, first.h > 60 && first.h < 110 ? .78 : .68), clamp(first.C * 1.2, .1, .26), first.h);
    if (wall && deep.n > seen * .35) return [light, hex(clamp(wall.L, .24, .34), clamp(wall.C, .05, .1), wall.h)];
    // the farther apart the better; yellow makes a poor wall, in the dark it turns brown
    const worth = (x) => x.n * Math.min(90, apart(x.h, first.h)) * (x.h > 45 && x.h < 112 ? .25 : 1);
    const second = peaks.filter((x) => apart(x.h, first.h) >= 24 && x.n > first.n * .06).sort((a, b) => worth(b) - worth(a))[0];
    if (second) return [light, hex(clamp(second.L, .42, .66), clamp(second.C * 1.1, .09, .26), second.h)];
    if (wall) return [light, hex(clamp(wall.L, .24, .34), clamp(wall.C, .05, .1), wall.h)];
    // one hue alone: the same, deep
    return [light, hex(.36, clamp(first.C * .55, .05, .1), first.h)];
  }

  /** Reads a loaded picture: { c1, c2, air }. air: the clear share at its foot, so that it stands on the floor. */
  function read(img) {
    try {
      const nw = img.naturalWidth || SIDE, nh = img.naturalHeight || SIDE, k = SIDE / Math.max(nw, nh), w = nw * k, h = nh * k;
      const canvas = Object.assign(document.createElement('canvas'), { width: SIDE, height: SIDE });
      const pen = canvas.getContext('2d', { willReadFrequently: true });
      pen.drawImage(img, (SIDE - w) / 2, SIDE - h, w, h);
      const data = pen.getImageData(0, 0, SIDE, SIDE).data;
      let i = data.length - 1;
      while (i > 0 && data[i] < 60) i -= 4;
      const [c1, c2] = pick(data) || PLAIN;
      return { c1, c2, air: Number((1 - (Math.floor(i / 4 / SIDE) + 1) / SIDE).toFixed(3)) };
    } catch (e) { return { c1: PLAIN[0], c2: PLAIN[1], air: 0 }; }
  }

  let kept = {};
  try { kept = JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { /* nothing kept or storage refused */ }
  const sound = (x) => !!x && /^#[0-9a-f]{6}$/.test(x.c1) && /^#[0-9a-f]{6}$/.test(x.c2) && x.air >= 0 && x.air < 1;
  /** A picture has arrived: its colours are read anew, so a changed logo brings its own. */
  function learn(url, img) {
    const now = read(img), old = kept[url];
    if (sound(old) && old.c1 === now.c1 && old.c2 === now.c2 && old.air === now.air) return;
    delete kept[url];
    kept[url] = now;
    for (const key of Object.keys(kept).slice(0, -KEPT)) delete kept[key];
    try { localStorage.setItem(STORE, JSON.stringify(kept)); } catch (e) { /* storage refused */ }
  }
  /** The colours for a logo address: what is kept, graphite until it is known, petrol for a project without a logo. */
  function of(url) {
    if (!url) return { c1: PLAIN[0], c2: PLAIN[1], air: SIGN_AIR };
    return sound(kept[url]) ? kept[url] : { c1: NEUTRAL[0], c2: NEUTRAL[1], air: 0 };
  }
  function forget() {
    kept = {};
    try { localStorage.removeItem(STORE); } catch (e) { /* storage refused */ }
  }

  window.projuvoFarben = { of, learn, forget };
})();
