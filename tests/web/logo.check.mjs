// Headless checks of the name and the logo: the served copies against their source in branding/, the wordmark on top
// of the library (narrow phones included), the wordmark on the sign-in page and the sign in the browser tab. Runs as part
// of check.mjs, which hands over its helpers.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sampleAccount, sampleOrigin } from './mock.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (file) => readFileSync(join(root, file), 'utf8');

/** The sign in the browser tab: the mark for light grounds, whose two arcs take the colours of the other mark in a dark
    browser. Built from the two sources, so that neither the shape nor a colour can drift away. */
function tabSign() {
  const light = read('branding/logo-mark-light-bg.svg'), dark = read('branding/logo-mark-dark-bg.svg');
  const [a, b] = [...dark.matchAll(/<path fill="(#[0-9A-F]{6})"/g)].map((m) => m[1]);
  let arc = 0;
  return light.replace(/<path fill=/g, () => `<path class="${'ab'[arc++]}" fill=`)
    .replace(/<svg[^>]*>/, (open) => `${open}<style>@media(prefers-color-scheme:dark){.a{fill:${a}}.b{fill:${b}}}</style>`);
}

const rect = (page, selector) => page.$eval(selector, (e) => {
  const r = e.getBoundingClientRect();
  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
});
const loaded = (page, selector) => page.$$eval(selector, (els) => Promise.all(els.map((i) => i.decode().then(() => i.naturalWidth > 0, () => false))));

function register({ describe, test, assert, open, startMock, ready, inspect, shot }) {
  describe('the name and the logo', { concurrency: 6 }, () => {
    test('the served copies are exactly what branding/ says', () => {
      assert.equal(read('web/wordmark-light-bg.svg'), read('branding/wordmark-light-bg.svg'));
      assert.equal(read('web/anmelden/wordmark-dark-bg.svg'), read('branding/wordmark-dark-bg.svg'));
      assert.equal(read('web/favicon.svg'), tabSign());
      assert.equal(read('web/anmelden/zeichen.svg'), tabSign());
    });

    for (const [width, height] of [[1440, 900], [2560, 1300], [390, 844]]) {
      for (const mode of ['light', 'dark']) {
        test(`the wordmark stands on top of the library on every page, each page with its own heading, ${width} px ${mode}`, async () => {
          const mock = await startMock({ zentrale: true });
          const v = await open(mock, { width, height, mode });
          const { page } = v;
          const src = mode === 'dark' ? '/_seite/anmelden/wordmark-dark-bg.svg' : '/_seite/wordmark-light-bg.svg';
          for (const [at, title, heading] of [['/', 'Projuvo', 'Übersicht'], ['/sternwarte/', null, 'Sternwarte'], ['/sicherheit/', null, 'Sicherheit'], ['/einstellungen/', null, 'Einstellungen'], ['/_seite/ueber.html', 'Über Projuvo', 'Über Projuvo']]) {
            await v.go(at);
            await page.waitForSelector('main h1');
            await page.waitForFunction((n) => document.querySelector('main h1').textContent.includes(n) || document.querySelector('main h1 img')?.alt === n, heading);
            if (title) assert.equal(await page.title(), title);
            assert.ok((await page.title()).endsWith('Projuvo'), at + ': ' + await page.title());
            assert.equal(await page.locator('h1').count(), 1, at);
            const brand = page.locator('.lib .brand2');
            assert.deepEqual([await brand.count(), await brand.getAttribute('aria-label'), await brand.getAttribute('href')], [1, 'Projuvo, zur Übersicht', '/'], at);
            assert.deepEqual(await page.$$eval('.lib .brand2 img', (els) => els.filter((i) => i.getClientRects().length).map((i) => i.getAttribute('src'))), [src], at);
            assert.ok((await loaded(page, '.lib .brand2 img')).every(Boolean), at);
            const word = await rect(page, `.lib .brand2 img[src="${src}"]`);
            assert.ok(Math.abs(word.width / word.height - 1656 / 472) < 0.1 && word.height >= 24 && word.top >= 0 && word.bottom <= 64, at + ' ' + JSON.stringify(word));
          }
          await inspect(page, `logo ${width} ${mode}`);
          await shot(page, `${width}-${mode}-uebersicht-logo`);
          await v.done();
          await mock.close();
        });
      }
    }

    test('the wordmark leads back to the overview from the about page', async () => {
      const mock = await startMock();
      const v = await open(mock);
      await v.go('/_seite/ueber.html');
      await v.page.waitForSelector('.lib .brand2');
      assert.equal(await v.page.title(), 'Über Projuvo');
      await v.page.click('.lib .brand2');
      await ready(v.page);
      assert.equal(new URL(v.page.url()).pathname, '/');
      assert.equal(await v.page.locator('.shelves').count(), 1);
      assert.deepEqual(v.problems, []);
      await v.done();
      await mock.close();
    });

    // the narrowest phones, with and without the account group
    for (const account of [false, true]) {
      test(`narrow phones ${account ? 'with' : 'without'} the account: one slim bar, nothing squeezed or over the edge`, async () => {
        const mock = await startMock(account ? { konto: sampleAccount(), herkunft: sampleOrigin() } : {});
        const found = [];
        for (const width of [320, 339, 340, 359, 360, 379, 380, 389, 390, 419, 420, 479]) {
          const v = await open(mock, { width, height: 800, init: account ? () => localStorage.setItem('projektseite-konto', '1') : undefined });
          const { page } = v;
          await v.go('/');
          await ready(page);
          if (account) await page.waitForSelector('.acct', { state: 'attached' });
          await loaded(page, '.lib .brand2 img');
          const menu = await rect(page, '.lib .menu'), word = await rect(page, '.lib .brand2 img');
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          const at = `${width} px: `;
          if (overflow > 0) found.push(at + 'the page is ' + overflow + ' px too wide');
          if (!(menu.top < word.bottom && word.top < menu.bottom)) found.push(at + 'button and name do not share one line');
          if (menu.right > width || menu.left < 0 || word.right > width || word.left < 0) found.push(at + 'something sticks out');
          if (word.left < menu.right && menu.left < word.right) found.push(at + 'the name lies on the button');
          if (menu.width < 44 || menu.height < 44) found.push(at + 'the button is too small');
          if (Math.abs(word.width / word.height - 1656 / 472) > 0.1) found.push(at + 'the wordmark is squeezed, ' + word.width + 'x' + word.height);
          await shot(page, `${width}-kopf-${account ? 'konto' : 'pc'}`);
          await v.done();
        }
        assert.deepEqual(found, []);
        await mock.close();
      });
    }

    for (const [width, height, box] of [[390, 844, [175, 50]], [1440, 900, [196, 56]], [2560, 1300, [267, 76]]]) {
      test(`the wordmark stands alone and centred above the sign-in form, ${width} px`, async () => {
        const mock = await startMock({ konto: sampleAccount({ eingerichtet: false, angemeldet: false }) });
        const v = await open(mock, { width, height });
        const { page } = v;
        const check = async (step) => {
          await page.waitForSelector('#card[aria-busy="false"]');
          assert.equal(await page.textContent('#step'), step);
          assert.equal(await page.title(), 'Anmelden · Projuvo');
          assert.equal(await page.getByRole('heading', { level: 1, name: 'Projuvo', exact: true }).count(), 1, step);
          assert.deepEqual(await page.$$eval('img', (els) => els.map((i) => i.getAttribute('src'))), ['/anmelden/wordmark-dark-bg.svg'], 'the wordmark and nothing else');
          assert.deepEqual(await loaded(page, '.wordmark img'), [true]);
          const word = await rect(page, '.wordmark img'), card = await rect(page, '#card');
          assert.deepEqual([word.width, word.height], box, step);
          assert.ok(Math.abs((word.left + word.right) / 2 - (card.left + card.right) / 2) <= 0.5 && word.bottom < card.top, step + ': centred above the card');
          await shot(page, `${width}-anmelden-${step.replace(/ /g, '-')}`);
        };
        await v.go('/anmelden/');
        await check('Einrichten');
        Object.assign(mock.state.konto, { eingerichtet: true, zweiter: true });
        await page.reload();
        await check('Anmelden');
        await page.fill('#passwort', 'ein langes passwort');
        await page.click('#go');
        await page.waitForSelector('#f-zweiter:not([hidden])');
        await check('Zweiter Faktor');
        assert.equal(await page.inputValue('input[autocomplete=username]'), 'Projuvo');
        await v.done();
        await mock.close();
      });
    }

    test('the tab shows the mark, with lighter arcs in a dark browser', async () => {
      const mock = await startMock({ konto: sampleAccount({ angemeldet: false }) });
      for (const [mode, arc] of [['light', [15, 62, 127]], ['dark', [94, 155, 232]]]) {
        const v = await open(mock, { mode });
        const { page } = v;
        for (const [at, sign] of [['/', '/_seite/favicon.svg'], ['/anmelden/', '/anmelden/zeichen.svg']]) {
          await v.go(at);
          assert.equal(await page.getAttribute('link[rel=icon]', 'href'), sign);
          // drawn as the tab draws it: a picture of its own; the pixel lies in the left leg of the arc
          const pixel = await page.evaluate(async (src) => {
            const image = new Image();
            image.src = src;
            await image.decode();
            const canvas = Object.assign(document.createElement('canvas'), { width: 165, height: 165 });
            const pen = canvas.getContext('2d');
            pen.drawImage(image, 0, 0, 165, 165);
            return [...pen.getImageData(14, 130, 1, 1).data].slice(0, 3);
          }, sign);
          assert.deepEqual(pixel, arc, `${sign} ${mode}`);
        }
        await v.done();
      }
      await mock.close();
    });
  });
}
export default { register };
