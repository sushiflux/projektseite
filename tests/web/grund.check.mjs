// Headless checks of the ground behind every page: one fixed colour gradient with a faint grain, none of the former
// shapes, and words that lie on it without a card stay readable. Runs as part of check.mjs, which hands over its helpers.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sampleAccount } from './mock.mjs';

const web = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web');

/** The pages by the ground they stand on: the site's own (light or dark) and the petrol one of sign-in and status. */
const SITE = ['/', '/?ansicht=kacheln', '/?ansicht=wichtig', '/sternwarte/', '/sternwarte/changelog/', '/sternwarte/sicherheit/', '/sternwarte/roadmap/',
  '/sicherheit/', '/einstellungen/', '/_seite/ueber.html', '/_seite/konto.html', '/sternwarte/mockups/'];
const PETROL = ['/anmelden/', '/gibt-es-nicht/'];

/** The fixed layer of a page, and whatever is left of former drawings. */
const look = () => {
  const s = getComputedStyle(document.body, '::before');
  return { position: s.position, level: s.zIndex, image: s.backgroundImage, moves: s.animationName,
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
      // single dots of the grain do not decide: the weakest twentieth is left out
      const worst = ratios.sort((x, y) => x - y)[Math.floor(ratios.length / 20)];
      return worst < need ? [words + ' ' + worst.toFixed(2)] : [];
    });
  }, { shot, found });
}

function register({ describe, test, assert, open, startMock }) {
  describe('the ground', { concurrency: 4 }, () => {
    test('no file of the pages knows the former shapes', () => {
      const files = readdirSync(web, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /\.(js|css|html)$/.test(f.name));
      const left = files.filter((f) => /gr-light|['" .]shapes\b[^.]*\{|class="shapes|--motif|--glow|ps-glow|class="gr[ "]/.test(readFileSync(join(f.parentPath, f.name), 'utf8')));
      assert.deepEqual(left.map((f) => f.name), []);
    });

    for (const [width, height] of [[390, 844], [1920, 1080], [5120, 1390]]) {
      for (const mode of ['light', 'dark']) {
        test(`one fixed gradient on every page, words on it readable, ${width} px ${mode}`, async () => {
          const mock = await startMock({ zentrale: true, konto: sampleAccount() });
          const v = await open(mock, { width, height, mode });
          const { page } = v;
          const reading = await v.context.browser().newContext();
          const reader = await reading.newPage();
          const seen = { site: new Set(), petrol: new Set() }, faint = [];
          for (const at of [...SITE, ...PETROL]) {
            if (at === '/anmelden/') mock.state.konto = sampleAccount({ angemeldet: false });
            if (at === '/gibt-es-nicht/') mock.state.konto = sampleAccount();
            await v.go(at);
            if (at.includes('mockups')) await page.waitForSelector('.ps-haus');
            else if (at.startsWith('/anmelden')) await page.waitForSelector('#card[aria-busy="false"]');
            else if (at.startsWith('/_seite')) await page.waitForSelector('.house');
            else await page.waitForSelector('main[aria-busy="false"]');
            await page.evaluate(() => document.fonts.ready);
            const ground = await page.evaluate(look);
            assert.deepEqual([ground.position, ground.level, ground.moves, ground.old], ['fixed', '-1', 'none', 0], at);
            assert.deepEqual(ground.size, [0, 0], at + ': the layer covers the window');
            assert.match(ground.image, /^url\("[^"]*korn\.png"\), radial-gradient/, at);
            seen[PETROL.includes(at) ? 'petrol' : 'site'].add(ground.image.replace(/url\("[^"]*"\)/, 'grain'));
            faint.push(...(await weak(page, reader)).map((w) => at + ': ' + w));
          }
          assert.deepEqual([seen.site.size, seen.petrol.size], [1, 1], 'every page of a kind has the same ground');
          assert.deepEqual(faint, []);
          assert.equal((await page.request.get(mock.address + '/anmelden/korn.png')).headers()['content-type'], 'image/png');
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
