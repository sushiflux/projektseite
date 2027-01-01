// Headless checks of the ground behind every page: one calm colour for all pages in the frame, the Mockup-Zentrale
// too, the fixed stage of the sign-in, none of the former shapes, and words without a card, those on a stage too, stay readable. Runs as part of check.mjs, which hands over its helpers.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sampleAccount } from './mock.mjs';

const web = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web');

/** The pages by the ground they stand on: the plain one of the frame, and the stage of the sign-in. */
const SITE = ['/', '/?ansicht=kacheln', '/?ansicht=wichtig', '/sternwarte/', '/sternwarte/changelog/', '/sternwarte/sicherheit/', '/sternwarte/roadmap/',
  '/sicherheit/', '/sternwarte/mockups/', '/einstellungen/', '/_seite/ueber.html', '/_seite/konto.html', '/gibt-es-nicht/'];
const GRADIENT = ['/anmelden/'];

/** The fixed layer of a page, and whatever is left of former drawings. */
const look = () => {
  const s = getComputedStyle(document.body, '::before');
  return { colour: getComputedStyle(document.body).backgroundColor, own: getComputedStyle(document.body).backgroundImage, position: s.position, level: s.zIndex, image: s.backgroundImage, moves: s.animationName,
    size: [parseFloat(s.width) - document.documentElement.clientWidth, parseFloat(s.height) - innerHeight],
    old: document.querySelectorAll('svg.gr, .gr-light, svg.shapes').length };
};

/** Words without a card of their own, with their colour and where they stand. */
const loose = () => {
  const found = [];
  for (const el of document.querySelectorAll('body *')) {
    const words = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(' ');
    if (!words || !el.getClientRects().length || getComputedStyle(el).visibility !== 'visible') continue;
    let carried = false;
    for (let e = el; e && e !== document.body && !carried; e = e.parentElement) {
      const s = getComputedStyle(e);
      carried = s.backgroundImage !== 'none' || !/rgba\(.*, 0\)$|^transparent$/.test(s.backgroundColor);
    }
    const r = el.getBoundingClientRect(), style = getComputedStyle(el);
    if (carried || r.width < 2 || r.right <= 0 || r.bottom <= 0 || r.top >= innerHeight || r.left >= innerWidth) continue;
    const large = parseFloat(style.fontSize) >= 24 || (parseFloat(style.fontSize) >= 18.66 && Number(style.fontWeight) >= 700);
    found.push({ words: words.slice(0, 30), colour: style.color.match(/[\d.]+/g).slice(0, 3).map(Number), // the heart of the credit line is a symbol, not words
      need: large || el.matches('.heart') ? 3 : 4.5,
      box: [Math.max(0, r.left), Math.max(0, r.top), Math.min(r.right, innerWidth), Math.min(r.bottom, innerHeight)] });
  }
  return found;
};

/** The weakest contrast of each piece of loose text against the painted pixels behind it. */
async function weak(browserPage, reader) {
  const found = await browserPage.evaluate(loose);
  if (!found.length) return [];
  const hide = await browserPage.evaluateHandle(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('*,*::before,*::after{color:transparent!important;caret-color:transparent!important;text-shadow:none!important}svg,i:empty{visibility:hidden!important}*:not(body)::before,*:not(body)::after{visibility:hidden!important}');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return sheet;
  });
  const shot = (await browserPage.screenshot()).toString('base64');
  await browserPage.evaluate((sheet) => { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet); }, hide);
  return reader.evaluate(async ({ shot, found }) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + shot;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
    const pen = canvas.getContext('2d', { willReadFrequently: true });
    pen.drawImage(image, 0, 0);
    const lum = ([r, g, b]) => {
      const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    return found.flatMap(({ words, colour, need, box: [l, t, r, b] }) => {
      const pixels = pen.getImageData(Math.floor(l), Math.floor(t), Math.max(1, Math.floor(r - l)), Math.max(1, Math.floor(b - t))).data;
      const ink = lum(colour);
      const ratios = [];
      for (let i = 0; i < pixels.length; i += 4) {
        const under = lum([pixels[i], pixels[i + 1], pixels[i + 2]]);
        ratios.push((Math.max(ink, under) + 0.05) / (Math.min(ink, under) + 0.05));
      }
      // single dots do not decide: the weakest twentieth is left out
      const worst = ratios.sort((x, y) => x - y)[Math.floor(ratios.length / 20)];
      return worst < need ? [words + ' ' + worst.toFixed(2)] : [];
    });
  }, { shot, found });
}

function register({ describe, test, assert, open, startMock }) {
  describe('the ground', { concurrency: 4 }, () => {
    test('no file of the pages knows the former shapes', () => {
      const files = readdirSync(web, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /\.(js|css|html)$/.test(f.name));
      const left = files.filter((f) => /gr-light|["' ]\.shapes\b|class="shapes|--motif|--glow|ps-glow|class="gr[ "]/.test(readFileSync(join(f.parentPath, f.name), 'utf8')));
      assert.deepEqual(left.map((f) => f.name), []);
    });

    for (const [width, height] of [[390, 844], [1920, 1080], [5120, 1390]]) {
      for (const mode of ['light', 'dark']) {
        test(`one ground for every page, words on it and on the stage readable, ${width} px ${mode}`, async () => {
          const mock = await startMock({ zentrale: true, konto: sampleAccount() });
          const v = await open(mock, { width, height, mode });
          const { page } = v;
          const reading = await v.context.browser().newContext();
          const reader = await reading.newPage();
          const seen = new Set(), faint = [];
          for (const at of [...SITE, ...GRADIENT]) {
            if (at === '/anmelden/') mock.state.konto = sampleAccount({ angemeldet: false });
            await v.go(at);
            if (at.includes('mockups')) await page.waitForFunction(() => !document.documentElement.classList.contains('ps-wait') && document.getElementById('ps-lib') && getComputedStyle(document.documentElement).getPropertyValue('--card'));
            else if (at.startsWith('/anmelden')) await page.waitForSelector('#card[aria-busy="false"]');
            else if (at.startsWith('/_seite')) await page.waitForSelector('.lib .book', { state: 'attached' });
            else await page.waitForSelector('main[aria-busy="false"]');
            await page.evaluate(() => document.fonts.ready);
            const ground = await page.evaluate(look);
            assert.equal(ground.old, 0, at);
            if (GRADIENT.includes(at)) {
              assert.deepEqual([ground.position, ground.level, ground.moves], ['fixed', '-1', 'none'], at);
              assert.deepEqual(ground.size, [0, 0], at + ': the layer covers the window');
              assert.match(ground.image, /^linear-gradient\(.*radial-gradient/, at);
            } else {
              assert.deepEqual([ground.own, ground.image], ['none', 'none'], at + ': no picture behind the page');
              seen.add(ground.colour);
            }
            faint.push(...(await weak(page, reader)).map((w) => at + ': ' + w));
          }
          assert.equal(seen.size, 1, 'every page has the same ground: ' + [...seen].join(' '));
          assert.deepEqual(faint, []);
          assert.deepEqual(v.problems.filter((p) => !/404|401|escape its sandboxing/.test(p)), []);
          await reading.close();
          await v.done();
          await mock.close();
        });
      }
    }
  });
}
export default { register };
