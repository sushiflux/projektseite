// Headless checks of the choice between the designs "Modern" and "Kachel": the card on the settings page, switching both
// ways, and every page in both. Runs as part of check.mjs, which hands over its helpers.
import { sampleAccount, serverSettings, settingsOf } from './mock.mjs';

const ROUTES = ['/?ansicht=zeilen', '/sternwarte/', '/sternwarte/changelog/', '/sternwarte/roadmap/', '/sternwarte/sicherheit/', '/sicherheit/', '/sternwarte/mockups/', '/einstellungen/', '/_seite/ueber.html'];
const OWN = { modern: /^\/_seite\/(style|buehne|ansichten|seiten|schmal|zentrale)\.css$|^\/_seite\/(app|einstellungen|sicherheit|zahlen|uebersicht|haus|rahmen|buehne|teile|arbeit|farben)\.js$|^\/_seite\/anmelden\/(grundlage\.css|feld\.css|schrift\.woff2)$/, kachel: /^\/_seite\/kachel\// };

function register({ describe, test, assert, open, startMock, ready, inspect, shot }) {
  /** Which design the page in front of us is, by its frame. */
  const shown = (page) => page.evaluate(() => (document.querySelector('.ps-haus') ? 'kachel' : document.querySelector('header.lib') ? 'modern'
    : document.querySelector('header.top#top') ? 'kachel' : document.querySelector('#projuvo-projekt') ? 'modern' : '?'));
  const pressed = (page) => page.$$eval('.dwahl button', (els) => els.map((e) => [e.textContent, e.getAttribute('aria-pressed')]));
  const MARKED = { modern: [['Modern', 'true'], ['Kachel', 'false']], kachel: [['Modern', 'false'], ['Kachel', 'true']] };
  const settled = async (page, at) => {
    if (at.endsWith('/mockups/')) await page.waitForSelector('#stub');
    else if (at.startsWith('/_seite')) await page.waitForSelector('main h2');
    else await ready(page);
  };
  /** Chooses the other design by its button and waits for the page in it. */
  const choose = async (page, to) => {
    await Promise.all([page.waitForEvent('load'), page.click(`.dwahl button[data-design=${to}]`)]);
    await page.waitForSelector(`.dwahl button[data-design=${to}][aria-pressed=true]`);
    await ready(page);
  };

  describe('the two designs', { concurrency: 4 }, () => {
    for (const [ort, state] of [['pc', () => ({ settings: settingsOf(), zentrale: true })], ['server', () => ({ settings: serverSettings(), konto: sampleAccount(), zentrale: true })]]) {
      test(`${ort}: choosing switches at once, both ways, stays on the settings page and survives a reload`, async () => {
        const mock = await startMock(state());
        const v = await open(mock);
        const { page, context } = v;
        await v.go('/einstellungen/');
        await ready(page);
        for (const [to, from] of [['kachel', 'modern'], ['modern', 'kachel']]) {
          assert.deepEqual([await shown(page), await pressed(page)], [from, MARKED[from]]);
          await page.waitForSelector(ort === 'pc' ? '[data-card=ordner]' : '[data-card=sender]');
          assert.equal(await page.locator('.scard').first().getAttribute('data-card'), 'design', 'the first card');
          await choose(page, to);
          assert.equal(new URL(page.url()).pathname, '/einstellungen/');
          assert.deepEqual([await shown(page), await pressed(page)], [to, MARKED[to]]);
          await page.reload();
          await ready(page);
          assert.deepEqual([await shown(page), await pressed(page)], [to, MARKED[to]], 'after a reload');
          const cookie = (await context.cookies()).find((c) => c.name === 'design');
          assert.deepEqual([cookie.value, cookie.path, cookie.sameSite, cookie.httpOnly], [to, '/', 'Strict', false]);
          assert.ok(cookie.expires - Date.now() / 1000 > 360 * 86400);
        }
        assert.deepEqual(v.problems, []);
        await v.done();
        await mock.close();
      });
    }

    for (const design of ['modern', 'kachel']) {
      test(`${design}: every page comes in this design, with its own files only and without errors`, async () => {
        const mock = await startMock({ settings: settingsOf(), zentrale: true });
        const v = await open(mock);
        const { page, context } = v;
        await context.addCookies([{ name: 'design', value: design, url: mock.address }]);
        const asked = [];
        page.on('request', (r) => asked.push(new URL(r.url()).pathname));
        for (const at of ROUTES) {
          await v.go(at);
          await settled(page, at).catch((e) => { throw new Error(at + ": " + e.message + v.problems.join()); });
          if (at.endsWith('/mockups/')) await page.waitForFunction(() => document.querySelector('.ps-haus, #projuvo-projekt'));
          assert.equal(await shown(page), design, at);
          await page.waitForLoadState('load');
        }
        const other = design === 'modern' ? 'kachel' : 'modern';
        assert.deepEqual(asked.filter((p) => OWN[other].test(p)), [], 'files of the other design');
        assert.ok(asked.some((p) => OWN[design].test(p)));
        // the stand-in has no logo files, and the browser comments on the sandbox of every mockup page
        assert.deepEqual(v.problems.filter((p) => !/_marke\/|allow-scripts and allow-same-origin/.test(p)), []);
        await v.done();
        await mock.close();
      });
    }

    for (const design of ['modern', 'kachel']) {
      test(`${design} on a server: the account and the about page come in this design`, async () => {
        const mock = await startMock({ settings: serverSettings(), konto: sampleAccount() });
        const v = await open(mock);
        const { page, context } = v;
        await context.addCookies([{ name: 'design', value: design, url: mock.address }]);
        for (const at of ['/_seite/konto.html', '/_seite/ueber.html']) {
          await v.go(at);
          await page.waitForSelector('main h2');
          await page.waitForFunction(() => document.querySelector('header.lib *, header#top *'));
          assert.equal(await shown(page), design, at);
        }
        await page.waitForFunction(() => [...document.querySelectorAll('pre')].every((e) => e.textContent !== 'wird gelesen'));
        assert.match((await page.locator('pre').first().textContent()), /SIL OPEN FONT LICENSE/i);
        assert.deepEqual(v.problems, []);
        await v.done();
        await mock.close();
      });
    }

    test('without a cookie or with anything else in it the design is Modern', async () => {
      const mock = await startMock({ settings: settingsOf() });
      for (const value of [null, '', 'KACHEL', 'kacheln', 'xkachel', '../kachel']) {
        const v = await open(mock);
        if (value !== null) await v.context.addCookies([{ name: 'design', value, url: mock.address }]);
        await v.go('/einstellungen/');
        await ready(v.page);
        assert.deepEqual([await shown(v.page), await pressed(v.page)], ['modern', MARKED.modern], String(value));
        await v.done();
      }
      await mock.close();
    });

    test('the keyboard chooses, and stands on the chosen part after the reload', async () => {
      const mock = await startMock({ settings: settingsOf() });
      const v = await open(mock);
      const { page } = v;
      await v.go('/einstellungen/');
      await ready(page);
      assert.equal(await page.getAttribute('.dwahl', 'role'), 'group');
      for (const [key, to] of [['Enter', 'kachel'], ['Space', 'modern']]) {
        await page.focus(`.dwahl button[data-design=${to}]`);
        await Promise.all([page.waitForEvent('load'), page.keyboard.press(key)]);
        await page.waitForFunction((d) => document.activeElement?.getAttribute('data-design') === d && document.activeElement.getAttribute('aria-pressed') === 'true', to);
        assert.equal(await shown(page), to);
      }
      // the chosen one changes nothing
      await page.click('.dwahl button[aria-pressed=true]');
      assert.equal(await shown(page), 'modern');
      assert.deepEqual(v.problems, []);
      await v.done();
      await mock.close();
    });

    for (const design of ['modern', 'kachel']) {
      test(`${design}: the card stands and works while the other settings cannot be read`, async () => {
        const mock = await startMock({ settings: settingsOf(), away: 503 });
        const v = await open(mock);
        const { page, context } = v;
        await context.addCookies([{ name: 'design', value: design, url: mock.address }]);
        await v.go('/einstellungen/');
        await page.waitForSelector('.problem');
        assert.deepEqual(await pressed(page), MARKED[design]);
        const to = design === 'modern' ? 'kachel' : 'modern';
        await Promise.all([page.waitForEvent('load'), page.click(`.dwahl button[data-design=${to}]`)]);
        await page.waitForSelector('.problem');
        assert.deepEqual([await shown(page), await pressed(page)], [to, MARKED[to]]);
        assert.deepEqual(v.problems.filter((p) => !/Failed to load resource/.test(p)), []);
        await v.done();
        await mock.close();
      });

      for (const [width, height] of [[1440, 900], [360, 740]]) {
        for (const mode of ['light', 'dark']) {
          test(`${design}: the settings page fits and does not move, ${width} px ${mode}`, async () => {
            const mock = await startMock({ settings: settingsOf(), away: 503 });
            const v = await open(mock, { width, height, mode });
            const { page, context } = v;
            await context.addCookies([{ name: 'design', value: design, url: mock.address }]);
            await page.clock.install();
            await v.go('/einstellungen/');
            await page.waitForSelector('.problem');
            const parts = () => page.$$eval('[data-card=design], .dwahl button, .dwahl p', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); }));
            const before = await parts();
            mock.state.away = null;
            await page.clock.runFor(4000);
            await page.waitForSelector('[data-card=ordner] .huge');
            assert.deepEqual(await parts(), before, 'the design card moved when the state arrived');
            const [card, modern, kachel] = await page.$$eval('[data-card=design], .dwahl button', (els) => els.map((e) => e.getBoundingClientRect().toJSON()));
            assert.equal(Math.round(modern.y), Math.round(kachel.y), 'side by side');
            assert.ok(Math.abs(modern.width - kachel.width) <= 1 && modern.height >= 44 && kachel.right <= card.right, JSON.stringify([card, modern, kachel]));
            await inspect(page, `design ${design} ${width} ${mode}`);
            await shot(page, `design-${design}-settings-${width}-${mode}`);
            await v.go('/?ansicht=zeilen');
            await ready(page);
            await shot(page, `design-${design}-overview-${width}-${mode}`);
            assert.deepEqual(v.problems.filter((p) => !/Failed to load resource/.test(p)), []);
            await v.done();
            await mock.close();
          });
        }
      }
    }
  });
}

export default { register };
