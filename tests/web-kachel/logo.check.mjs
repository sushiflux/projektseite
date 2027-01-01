// Headless checks of the name and the logo: the served copies against their source in branding/, the logo in the head of
// the overview (narrow phones included), the wordmark on the sign-in page and the sign in the browser tab. Runs as part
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
      assert.equal(read('web/kachel/logo-mark-dark-bg.svg'), read('branding/logo-mark-dark-bg.svg'));
      assert.equal(read('web/anmelden/wordmark-dark-bg.svg'), read('branding/wordmark-dark-bg.svg'));
      assert.equal(read('web/favicon.svg'), tabSign());
      assert.equal(read('web/anmelden/zeichen.svg'), tabSign());
    });

    for (const [width, height] of [[1440, 900], [2560, 1300], [390, 844]]) {
      for (const mode of ['light', 'dark']) {
        test(`mark and wordmark head the overview and no other page, ${width} px ${mode}`, async () => {
          const mock = await startMock({ zentrale: true });
          const v = await open(mock, { width, height, mode });
          const { page } = v;
          await v.go('/');
          await ready(page);
          assert.equal(await page.title(), 'Projuvo');
          // one real heading, named by the product
          assert.equal(await page.locator('h1').count(), 1);
          assert.equal(await page.getByRole('heading', { level: 1, name: 'Projuvo', exact: true }).count(), 1);
          assert.deepEqual(await page.$$eval('.top h1 img', (els) => els.map((i) => i.getAttribute('src'))),
            ['/_seite/kachel/logo-mark-dark-bg.svg', '/_seite/anmelden/wordmark-dark-bg.svg']);
          assert.deepEqual(await loaded(page, '.top h1 img'), [true, true]);
          const mark = await rect(page, '.top .pj-mark'), word = await rect(page, '.top .pj-word');
          assert.deepEqual([mark.width, mark.height, word.width, word.height], width < 480 ? [26, 26, 84, 24] : [30, 30, 98, 28]);
          const house = await rect(page, '.top .house');
          assert.ok(mark.left >= house.right && mark.top >= house.top && word.bottom <= house.bottom, 'beside the house');
          if (width >= 1440) assert.ok((await rect(page, '.top')).height <= 60, 'the head stays one slim line');
          await inspect(page, `logo ${width} ${mode}`);
          await shot(page, `${width}-${mode}-uebersicht-logo`);
          for (const [at, name] of [['/sternwarte/', 'Sternwarte'], ['/sicherheit/', 'Sicherheit aller Projekte'], ['/einstellungen/', 'Einstellungen'], ['/_seite/ueber.html', 'Über Projuvo']]) {
            await v.go(at);
            await page.waitForSelector('.top h1');
            await page.waitForFunction((n) => document.querySelector('.top h1').textContent.includes(n) || document.querySelector('.top h1').getAttribute('title') === n, name);
            assert.equal(await page.locator('.top .pj-mark, .top .pj-word').count(), 0, at);
            assert.equal(await page.locator('.top .house').count(), 1, at);
            assert.ok((await page.title()).endsWith('Projuvo'), at + ': ' + await page.title());
          }
          await v.done();
          await mock.close();
        });
      }
    }

    test('the logo comes back when one steps back to the overview from the about page', async () => {
      const mock = await startMock();
      const v = await open(mock);
      await v.go('/_seite/ueber.html');
      await v.page.waitForSelector('.house');
      assert.equal(await v.page.title(), 'Über Projuvo');
      await v.page.click('.house');
      await ready(v.page);
      assert.equal(await v.page.locator('.top h1 img').count(), 2);
      assert.deepEqual(v.problems, []);
      await v.done();
      await mock.close();
    });

    // the narrowest phones, both sides of every step of the stylesheet, with and without the account group
    for (const account of [false, true]) {
      test(`narrow phones ${account ? 'with' : 'without'} the account: one line, nothing squeezed or over the edge`, async () => {
        const mock = await startMock(account ? { konto: sampleAccount(), herkunft: sampleOrigin() } : {});
        const found = [];
        for (const width of [320, 339, 340, 359, 360, 379, 380, 389, 390, 419, 420, 479]) {
          const v = await open(mock, { width, height: 800, init: account ? () => localStorage.setItem('projektseite-konto', '1') : undefined });
          const { page } = v;
          await v.go('/');
          await ready(page);
          if (account) await page.waitForSelector('.acct');
          await loaded(page, '.top h1 img');
          const house = await rect(page, '.top .house'), tools = await rect(page, '.top .tools');
          const word = await rect(page, '.top .pj-word');
          const mark = await page.locator('.top .pj-mark').isVisible() ? await rect(page, '.top .pj-mark') : null;
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          const at = `${width} px: `;
          if (overflow > 0) found.push(at + 'the page is ' + overflow + ' px too wide');
          if (!(tools.top < house.bottom && house.top < tools.bottom)) found.push(at + 'the buttons went to a second line');
          if (!(word.top < house.bottom && house.top < word.bottom)) found.push(at + 'the logo went to a second line');
          if (tools.right > width) found.push(at + 'the buttons stick out by ' + (tools.right - width));
          const first = mark || word;
          if (first.left < house.right) found.push(at + 'the logo lies on the house');
          if (word.right + 4 > tools.left) found.push(at + 'the logo reaches the buttons: ' + (tools.left - word.right).toFixed(1) + ' px between them');
          if (Math.abs(word.width / word.height - 1656 / 472) > 0.1) found.push(at + 'the wordmark is squeezed, ' + word.width + 'x' + word.height);
          // the wordmark alone only where the account group leaves no room for both
          if (!!mark !== !(account && width < 390)) found.push(at + (mark ? 'the mark should be gone' : 'the mark is missing'));
          assert.equal(await page.getByRole('heading', { level: 1, name: 'Projuvo', exact: true }).count(), 1, at);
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
