// Headless checks of the way home on every page, of the tile as a whole and of web/haus.js inside a Mockup-Zentrale.
// Runs as part of check.mjs, which hands over its helpers.
// PROJEKTSEITE_ZENTRALE=<folder intern/mockups of a project> additionally checks against a generated Zentrale.
import { join } from 'node:path';
import haus from '../../server/njs/haus.js';
import regel from '../../server/njs/regel.js';
import { libraryOf, sampleAccount } from './mock.mjs';

const GENERATED = process.env.PROJEKTSEITE_ZENTRALE;
const SHOTS = process.env.PROJEKTSEITE_SHOTS;

/** The rows of the overview; its default view, the shelves, has checks of its own. */
const ROWS = '/?ansicht=zeilen';

function register({ describe, test, assert, open, startMock, ready, inspect, shot, homeAt }) {
  const finish = async (mock, v, ignore) => {
    // the browser warns about the sandbox of mockup pages itself, on every one of them
    assert.deepEqual(v.problems.filter((p) => !/escape its sandboxing/.test(p) && !(ignore && ignore.test(p))), []);
    await v.done();
    await mock.close();
  };
  const path = (page) => new URL(page.url()).pathname;

  describe('the way home', { concurrency: 8 }, () => {
    for (const width of [390, 1440]) {
      test(`on every page, always at the same place, ${width} px`, async () => {
        const mock = await startMock();
        const v = await open(mock, { width });
        const { page } = v;
        for (const at of ['/', '/sternwarte/', '/sternwarte/changelog/', '/sternwarte/sicherheit/', '/sicherheit/', '/gibt-es-nicht/', '/_seite/ueber.html']) {
          await v.go(at);
          if (at.includes('ueber')) await page.waitForSelector('.lib .book', { state: 'attached' });
          else await ready(page);
          await homeAt(page, at);
          // on a phone the name in the slim bar leads home, else name and first row of the library
          const shown = page.locator('.lib a[href="/"]:visible');
          assert.equal(await shown.count(), width < 900 ? 1 : 2, at);
          assert.equal(await page.getAttribute('.lib .homeRow[href="/"]', 'aria-current'), at === '/' ? 'page' : null, at);
          await inspect(page, 'way home ' + at);
        }
        // the path reads home, project, page
        await v.go('/sternwarte/changelog/');
        await ready(page);
        assert.equal(await page.getAttribute('.stage .title a', 'href'), '/sternwarte/');
        await page.locator('.lib a[href="/"]:visible').last().click();
        await ready(page);
        assert.equal(path(page), '/');
        assert.deepEqual(v.problems.filter((p) => !/404/.test(p)), []);
        await v.done();
        await mock.close();
      });
    }

    test('also where the page crashed or nothing could be read', async () => {
      const mock = await startMock({ down: true });
      const v = await open(mock);
      await v.go('/');
      await v.page.waitForSelector('.problem, .state');
      await homeAt(v.page, 'nothing readable');
      await finish(mock, v, /./);
    });
  });

  describe('the tile', { concurrency: 8 }, () => {
    test('a click on free space opens the project; the rows with a page keep their own', async () => {
      const mock = await startMock();
      const v = await open(mock);
      const { page, context } = v;
      await v.go(ROWS);
      await ready(page);
      const tile = page.locator('.tiles .tile', { has: page.locator('.nm', { hasText: 'Sternwarte' }) });
      // what lies under the middle and the corners of every part
      const under = (selector) => tile.evaluate((t, sel) => {
        t.scrollIntoView({ block: 'center' });
        const r = (sel ? t.querySelector(sel) : t).getBoundingClientRect();
        return [[0.5, 0.5], [0.05, 0.1], [0.95, 0.9]].map(([x, y]) => document.elementFromPoint(r.x + r.width * x, r.y + r.height * y).closest('a')?.getAttribute('href'));
      }, selector);
      assert.deepEqual(await under('[data-row="roadmap"]'), Array(3).fill('/sternwarte/roadmap/'));
      // the free space around name and rows belongs to the project
      assert.deepEqual(await under('a.name .sign'), Array(3).fill('/sternwarte/'));
      assert.deepEqual(await under('[data-row="mockups"]'), Array(3).fill('/sternwarte/mockups/'));
      assert.deepEqual(await under('[data-row="changelog"]'), Array(3).fill('/sternwarte/changelog/'));
      assert.deepEqual(await under('[data-row="sicherheit"]'), Array(3).fill('/sternwarte/sicherheit/'));
      assert.equal(await tile.locator('a a').count(), 0);
      assert.equal(await tile.locator('a.name').count(), 1);

      // hover marks the whole tile
      const calm = await tile.evaluate((t) => getComputedStyle(t).boxShadow);
      // free space of the tile: the sign beside the name, not one of the rows
      const box = await tile.locator('a.name .sign').boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForFunction((was) => [...document.querySelectorAll('.tiles .tile:hover')].some((t) => getComputedStyle(t).boxShadow !== was), calm);

      // ctrl and middle click open a new tab, the overview stays
      for (const button of ['left', 'middle']) {
        const opened = context.waitForEvent('page');
        if (button === 'left') await page.keyboard.down('Control');
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button });
        if (button === 'left') await page.keyboard.up('Control');
        const other = await opened;
        await other.waitForLoadState();
        assert.equal(new URL(other.url()).pathname, '/sternwarte/', button);
        assert.equal(path(page), '/', button);
        await other.close();
      }
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await ready(page);
      assert.equal(path(page), '/sternwarte/');
      await finish(mock, v);
    });

    test('keyboard: the name shows its focus around the whole tile and opens the project', async () => {
      const mock = await startMock();
      const v = await open(mock);
      const { page } = v;
      await v.go(ROWS);
      await ready(page);
      await page.focus('.lib .homeRow');
      for (let i = 0; i < 60 && !(await page.evaluate(() => document.activeElement.matches('a.name'))); i++) await page.keyboard.press('Tab');
      const ring = await page.evaluate(() => {
        const e = document.activeElement, s = getComputedStyle(e, '::after'), t = e.closest('.tile').getBoundingClientRect();
        return { style: s.outlineStyle, width: parseFloat(s.width), height: parseFloat(s.height), tile: [t.width, t.height] };
      });
      assert.equal(ring.style, 'solid');
      assert.ok(Math.abs(ring.width - ring.tile[0]) <= 2 && Math.abs(ring.height - ring.tile[1]) <= 2, JSON.stringify(ring));
      await page.keyboard.press('Enter');
      await ready(page);
      assert.equal(path(page), '/apfelkiste/');
      await finish(mock, v);
    });

    test('back returns to the same scroll position, also right after scrolling', async () => {
      const mock = await startMock();
      const v = await open(mock, { width: 390, height: 640 });
      const { page } = v;
      await v.go(ROWS);
      await ready(page);
      for (const where of ['.name', '[data-row="mockups"]']) {
        await page.evaluate(() => scrollTo(0, 0));
        // scroll and leave at once
        const y = await page.evaluate((sel) => {
          const a = document.querySelectorAll('.tiles .tile')[5].querySelector(sel);
          scrollTo(0, a.getBoundingClientRect().top + scrollY - 200);
          const at = scrollY;
          a.click();
          return at;
        }, where);
        await page.waitForFunction(() => location.pathname !== '/');
        await page.waitForLoadState();
        await page.goBack();
        await ready(page);
        await page.waitForFunction((want) => Math.abs(scrollY - want) <= 1, y);
        assert.ok(y > 200);
      }
      await finish(mock, v);
    });
  });

  // ---------- web/haus.js around a Mockup-Zentrale ----------
  // the slim bar and the stage stand in shadow trees, which the selectors of Playwright look into; the library is a frame
  const framed = (page) => page.waitForFunction(() => !document.documentElement.classList.contains('ps-wait') && document.getElementById('ps-lib') && getComputedStyle(document.documentElement).getPropertyValue('--card'));
  const shownAt = (page, selector) => page.locator(selector).first().boundingBox();
  /** Everything to click in the head of the page lies inside the window, and no two controls touch each other. */
  const headFits = async (page, label) => {
    const bad = await page.evaluate(() => {
      const out = [], lib = document.getElementById('ps-lib').shadowRoot, stage = document.getElementById('ps-stage').shadowRoot;
      const wanted = 'a, button, input', drawer = lib.querySelector('.drawer');
      const parts = [...lib.querySelectorAll('.lhead a, .lhead button'), ...stage.querySelectorAll('.title a'), ...document.querySelectorAll('#app > .top :is(' + wanted + ')')]
        .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
      const name = (e) => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 20);
      const boxes = parts.map((e) => [name(e), e.getBoundingClientRect(), e]);
      for (const [n, r] of boxes) if (r.left < -0.5 || r.right > innerWidth + 0.5 || r.top < -0.5) out.push('outside: ' + n + ' ' + [r.left, r.right, r.top].map(Math.round));
      boxes.forEach(([n, a, e], i) => boxes.slice(i + 1).forEach(([m, b, f]) => {
        if (!e.contains(f) && !f.contains(e) && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push('overlap: ' + n + ' / ' + m);
      }));
      const main = [...document.querySelectorAll('#app > main')].find((e) => e.getClientRects().length), top = document.querySelector('#app > .top').getBoundingClientRect();
      if (main && main.getBoundingClientRect().top < top.bottom - 1.5) out.push('the head covers the page');
      if (drawer && getComputedStyle(drawer).visibility !== 'hidden' && main && main.getBoundingClientRect().left < drawer.getBoundingClientRect().right - 1) out.push('the library covers the page');
      if (document.documentElement.scrollWidth > innerWidth + 1) out.push('wider than the window');
      return out;
    });
    assert.deepEqual(bad, [], label);
  };
  const TABS = [['Übersicht', '/sternwarte/'], ['Sicherheit', '/sternwarte/sicherheit/'], ['Mockups', '/sternwarte/mockups/'], ['Changelog', '/sternwarte/changelog/'], ['Roadmap', '/sternwarte/roadmap/']];

  // a project without a logo answers 404 for it, the library then shows its computed sign
  const NO_LOGO = /404/;
  describe('the frame around the Mockup-Zentrale', { concurrency: 8 }, () => {
    for (const [width, mode] of [[360, 'light'], [390, 'dark'], [768, 'light'], [1080, 'light'], [1440, 'dark'], [1920, 'light']]) {
      test(`library and stage as on every page, through every step, ${width} px ${mode}`, async () => {
        const mock = await startMock({ zentrale: true });
        const v = await open(mock, { width, mode });
        const { page } = v;
        await v.go('/sternwarte/');
        await ready(page);
        const site = { books: await page.locator('.lib .book').allTextContents(), word: await shownAt(page, '.lib .brand2'), stage: await shownAt(page, '.stage') };
        await v.go('/sternwarte/mockups/');
        await framed(page);
        // the same library with the same rows at the same place, this project marked in it
        const beside = libraryOf(page), brand = width < 900 ? page : beside;
        assert.deepEqual(await beside.locator('.lib .book').allTextContents(), site.books);
        assert.deepEqual(await shownAt(brand, '.lib .brand2'), site.word);
        assert.equal(await beside.locator('.lib .book[aria-current]').count(), 1);
        assert.match(await beside.locator('.lib .book[aria-current]').textContent(), /Sternwarte/);
        // one way home in sight, as on every page beside the first row of the library
        assert.equal(await page.locator('.lib a[href="/"]:visible').count() + (width < 900 ? 0 : await beside.locator('.lib a[href="/"]:visible').count()), width < 900 ? 1 : 2);
        const stage = async () => {
          const at = await shownAt(page, '.stage');
          assert.deepEqual([at.x, at.width], [site.stage.x, site.stage.width]);
          assert.deepEqual(await page.$$eval('.tabs a', (els) => els.map((e) => [e.textContent, e.getAttribute('href')])), TABS);
          assert.equal(await page.textContent('.tab[aria-current="page"]'), 'Mockups');
          assert.equal(await page.getAttribute('.stage .title a', 'href'), '/sternwarte/');
        };
        await stage();
        assert.equal(await page.textContent('.ps-title'), 'Mockups');
        await headFits(page, 'start ' + width);
        // the Zentrale empties its head on every step
        await page.click('#open');
        await page.waitForSelector('#app.p-mockup .path');
        await stage();
        assert.equal(await page.locator('.ps-title').isVisible(), false);
        await headFits(page, 'one mockup ' + width);
        // the tab of this page leads back to the start, without loading the page again
        await page.evaluate(() => { window.same = true; });
        await page.click('.tab[aria-current="page"]');
        await page.waitForSelector('#app.p-dash');
        assert.equal(await page.evaluate(() => window.same), true);
        assert.equal(await page.evaluate(() => getComputedStyle(document.body).fontFamily.includes('Red Hat Display') && document.fonts.check("16px 'Red Hat Display'")), true);
        await inspect(page, `Zentrale ${width} ${mode}`);
        await shot(page, `zentrale-${width}-${mode}`);
        await brand.locator('.lib .brand2').click();
        await ready(page);
        assert.equal(path(page), '/');
        await page.goBack();
        await framed(page);
        await page.click('.stage .title a');
        await ready(page);
        assert.equal(path(page), '/sternwarte/');
        await finish(mock, v, NO_LOGO);
      });
    }

    for (const [width, height, bar] of [[360, 740, 112], [1080, 800, 112], [1280, 720, 56], [1440, 900, 56], [2560, 1400, 56]]) {
      test(`the variants of a question have the whole window below a slim bar, ${width} px`, async () => {
        const mock = await startMock({ zentrale: 'stages' });
        const v = await open(mock, { width, height });
        const { page } = v;
        await v.go('/sternwarte/mockups/#zwei&frage=r');
        await framed(page);
        await page.waitForSelector('#app.p-frage .cell');
        assert.equal(await page.locator('.stage').isVisible(), false);
        assert.equal(await page.locator('.lib .drawer').isVisible(), false);
        const room = await shownAt(page, '#app > main');
        assert.deepEqual([room.x, room.y, room.width, room.height], [0, bar, width, height - bar]);
        await headFits(page, 'question ' + width);
        // the project in the bar, the library as a drawer over the page; Escape closes it and nothing else
        assert.equal(await page.getAttribute('.lib .lplace', 'href'), '/sternwarte/');
        const before = await shownAt(page, '.cell');
        await page.click('.lib .menu');
        await libraryOf(page).locator('.homeRow:focus').first().waitFor();
        assert.equal(await page.locator('.lib .drawer').isVisible(), true);
        // the keyboard goes round through bar and library and nowhere else
        const at = () => page.evaluate(() => { const a = document.activeElement, e = a.shadowRoot && a.shadowRoot.activeElement; return e ? e.className : a.id || a.tagName; });
        await page.keyboard.press('Shift+Tab');
        assert.equal(await at(), 'lplace');
        await page.focus('.lib .menu');
        await page.keyboard.press('Shift+Tab');
        await libraryOf(page).locator('.tools :focus').waitFor();
        await page.keyboard.press('Tab');
        await page.waitForFunction(() => document.getElementById('ps-lib').shadowRoot.activeElement.matches('.menu'));
        await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
        await libraryOf(page).locator('.homeRow:focus').first().waitFor();
        await page.keyboard.press('Escape');
        await page.locator('.lib .drawer').waitFor({ state: 'hidden' });
        assert.equal(await at(), 'tool menu');
        assert.equal(await page.evaluate(() => document.getElementById('app').className), 'p-frage');
        // a click beside it closes it as well
        await page.click('.lib .menu');
        await page.mouse.click(width - 10, height - 10);
        assert.equal(await page.locator('.lib .drawer').isVisible(), false);
        assert.deepEqual(await shownAt(page, '.cell'), before);
        await inspect(page, 'question ' + width);
        // and back to library and stage
        await page.evaluate(() => { location.hash = '#zwei'; });
        await page.waitForSelector('#app.p-mockup');
        assert.equal(await page.locator('.stage').isVisible(), true);
        assert.equal(await page.locator('.lib .drawer').isVisible(), width >= 900);
        await finish(mock, v, NO_LOGO);
      });
    }

    test('one mockup opens at its top, the way back to the place in the list, also after loading again', async () => {
      const mock = await startMock({ zentrale: 'stages' });
      const v = await open(mock, { width: 1000, height: 500 });
      const { page } = v;
      await v.go('/sternwarte/mockups/');
      await framed(page);
      await page.evaluate(() => scrollTo(0, 400));
      await page.waitForFunction(() => scrollY === 400);
      await page.evaluate(() => { location.hash = '#drei'; });
      await page.waitForSelector('#app.p-mockup');
      await page.waitForFunction(() => scrollY === 0);
      await page.goBack();
      await page.waitForSelector('#app.p-dash');
      await page.waitForFunction(() => scrollY === 400);
      await page.reload();
      await framed(page);
      await page.waitForFunction(() => scrollY === 400);
      await finish(mock, v, NO_LOGO);
    });

    test('nothing of the former look shows before the frame is there, and the page never stays empty', async () => {
      const mock = await startMock({ zentrale: true });
      for (const broken of [false, true]) {
        const v = await open(mock, { mode: 'dark' });
        const { page } = v;
        await page.addInitScript(() => {
          window.early = [];
          const look = () => {
            const b = document.body;
            if (b && getComputedStyle(b).visibility === 'visible' && !document.getElementById('ps-lib')) window.early.push(performance.now());
            if (performance.now() < 1500) requestAnimationFrame(look);
          };
          requestAnimationFrame(look);
        });
        if (broken) await page.route('**/_seite/buehne.js', (r) => r.abort());
        await v.go('/sternwarte/mockups/');
        if (broken) {
          // the mockups are what matters: without the frame they are still there
          await page.waitForFunction(() => getComputedStyle(document.body).visibility === 'visible');
          assert.equal(await page.locator('#stub').isVisible(), true);
        } else {
          await framed(page);
          await page.waitForTimeout(300);
          assert.deepEqual(await page.evaluate(() => window.early), []);
        }
        await v.done();
      }
      await mock.close();
    });

    test('without the facts from the server: an empty library that says so, this project on the stage', async () => {
      const mock = await startMock({ zentrale: true, noFacts: true });
      const v = await open(mock);
      const { page } = v;
      await v.go('/sternwarte/mockups/');
      await framed(page);
      assert.equal(await page.locator('.stage').isVisible(), true);
      assert.equal(await libraryOf(page).locator('.lib .book').count(), 0);
      assert.match(await libraryOf(page).locator('.lib .none').textContent(), /konnten nicht gelesen werden/);
      await finish(mock, v, NO_LOGO);
    });

    test('search and filter work in the library, the filter and the place go along to the next page', async () => {
      const mock = await startMock({ zentrale: true });
      const v = await open(mock, { height: 420 });
      const { page } = v, beside = libraryOf(page);
      await v.go('/sternwarte/mockups/');
      await framed(page);
      const long = await page.evaluate(() => history.length);
      const names = await beside.locator('.book .nm, .book b').allTextContents();
      await beside.locator('#suche').fill('stern');
      assert.equal(await beside.locator('.book').count(), 1);
      await beside.locator('#suche').press('Escape');
      assert.deepEqual(await beside.locator('.book .nm, .book b').allTextContents(), names);
      await beside.locator('[data-lib=wartet]').click();
      const waiting = await beside.locator('.book b').allTextContents();
      assert.ok(waiting.length > 0 && waiting.length < names.length);
      await page.reload();
      await framed(page);
      assert.deepEqual(await beside.locator('.book b').allTextContents(), waiting, 'after loading again');
      await beside.locator('[data-lib=""]').click();
      const y = await beside.locator('.groups').evaluate((e) => { e.scrollTop = 120; return e.scrollTop; });
      assert.ok(y > 0);
      await beside.locator('.homeRow[href="/sicherheit/"]').click();
      await ready(page);
      assert.deepEqual(await page.evaluate(() => [location.pathname, location.hash, document.querySelector('.lib .groups').scrollTop]), ['/sicherheit/', '', y]);
      assert.equal(await page.evaluate(() => history.length), long + 1, 'the frame adds nothing to the history');
      await page.goBack();
      await framed(page);
      assert.equal(path(page), '/sternwarte/mockups/');
      await finish(mock, v, NO_LOGO);
    });

    test('behind a sign-in every link of the library leads over the page that needs no session', async () => {
      const mock = await startMock({ zentrale: true, konto: sampleAccount() });
      const v = await open(mock);
      const { page } = v, beside = libraryOf(page);
      await v.go('/');
      await page.evaluate(() => localStorage.setItem('projektseite-konto', '1')); // as the sign-in does it
      await v.go('/sternwarte/mockups/');
      await framed(page);
      const ways = await beside.locator('.lib a').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
      assert.deepEqual(ways.filter((w) => !/^\/anmelden\/weiter\.html#\//.test(w)), []);
      assert.ok(ways.includes('/anmelden/weiter.html#/_seite/konto.html'));
      await beside.locator('.homeRow').last().click();
      await ready(page);
      assert.equal(path(page), '/sicherheit/');
      await page.goBack();
      await framed(page);
      assert.equal(path(page), '/sternwarte/mockups/', 'the step between stays out of the history');
      // only a path of this site is a way on
      for (const bad of ['//example.invalid/', '/\\example.invalid/', 'https://example.invalid/', 'javascript:alert(1)', '/.//example.invalid/', '']) {
        await v.go('/');
        await ready(page);
        await page.goto(mock.address + '/anmelden/weiter.html#' + bad);
        await page.waitForURL((u) => u.pathname !== '/anmelden/weiter.html');
        assert.equal(new URL(page.url()).origin, mock.address, bad);
      }
      await finish(mock, v, NO_LOGO);
    });

    test('one theme for the whole site, the words of the site and what a mockup is about', async () => {
      const mock = await startMock({ zentrale: true });
      const v = await open(mock, { mode: 'dark' });
      const { page } = v;
      // the site was dark; the Zentrale remembers light for itself and follows the site
      await v.go('/');
      await ready(page);
      await page.evaluate(() => localStorage.setItem('sternwarte-mockup-m', 'light'));
      await v.go('/sternwarte/mockups/');
      await framed(page);
      const mode = () => page.evaluate(() => [document.documentElement.dataset.m, /clr-mode=(\w+)/.exec(document.cookie)[1]]);
      assert.deepEqual(await mode(), ['dark', 'dark']);
      // switching there is remembered for the site
      await libraryOf(page).locator('[data-act="theme"]').click();
      await page.waitForFunction(() => /clr-mode=light/.test(document.cookie));
      assert.deepEqual(await mode(), ['light', 'light']);
      await libraryOf(page).locator('html[data-m=light]').waitFor();
      await v.go('/sternwarte/');
      await ready(page);
      assert.equal(await page.evaluate(() => document.documentElement.dataset.m), 'light');
      await v.go('/sternwarte/mockups/');
      await page.waitForSelector('.ps-about');
      assert.deepEqual(await page.locator('.ps-about').allTextContents(), ['Worum es geht und was die Ansicht enthält.', 'Eine Notiz steht dafür ein.']);
      assert.equal(await page.textContent('#app .seg .f-bau'), 'in Arbeit 1');
      assert.equal(await page.getAttribute('#app .seg .f-bau', 'aria-label'), 'In Arbeit, 1 Mockup');
      assert.equal(await page.textContent('.grp h2'), 'in Arbeit');
      assert.deepEqual(await page.locator('.st > span').allTextContents(), ['in Arbeit', 'in Arbeit']);
      // every step draws anew, the words and texts come back once
      await page.click('#open');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.ps-about');
      assert.equal(await page.locator('.ps-about').count(), 2);
      await finish(mock, v, NO_LOGO);
    });

    test('nothing inside a frame or with zentrale=1, and never twice', async () => {
      const mock = await startMock({ zentrale: true });
      const v = await open(mock);
      const { page } = v;
      await v.go('/sternwarte/mockups/?zentrale=1');
      await page.waitForSelector('#stub');
      assert.equal(await page.locator('#ps-lib').count(), 0);
      await v.go('/sternwarte/mockups/');
      await framed(page);
      await page.addScriptTag({ url: mock.address + '/_seite/haus.js?again' });
      assert.equal(await page.locator('#ps-lib').count(), 1);
      await page.evaluate(() => new Promise((done) => {
        const frame = document.createElement('iframe');
        frame.onload = () => setTimeout(done, 100);
        frame.src = location.pathname;
        document.body.appendChild(frame);
      }));
      assert.equal(await page.frames().find((f) => f.parentFrame() && f.url() === page.url()).locator('#ps-lib').count(), 0);
      await finish(mock, v, NO_LOGO);
    });

    test('the policy of the start page names the own folder and exactly the files the frame asks for', async () => {
      const mock = await startMock({ zentrale: true });
      const v = await open(mock);
      const asked = new Set();
      v.page.on('request', (r) => { const u = new URL(r.url()); if (/^\/(_|sternwarte\/_)/.test(u.pathname)) asked.add(u.pathname); });
      await v.go('/sternwarte/mockups/');
      await framed(v.page);
      const text = regel.mockup(new URL(mock.address).host, 'sternwarte', haus.BRAUCHT), host = new URL(mock.address).host;
      const named = Object.values(haus.BRAUCHT).flat();
      assert.deepEqual([...asked].filter((p) => !named.includes(p) && !p.startsWith('/sternwarte/_marke/')), []);
      assert.deepEqual(named.filter((p) => !text.includes(' ' + host + p)), []);
      assert.doesNotMatch(text.replace("frame-ancestors 'self'", ''), /'self'/);
      await finish(mock, v, NO_LOGO);
    });

    if (GENERATED) {
      for (const [width, height] of [[390, 844], [1080, 800], [1440, 900]]) {
        for (const mode of ['light', 'dark']) {
          test(`a generated Zentrale: nothing overlaps, ${width} px ${mode}`, async () => {
            const mock = await startMock({ zentraleFrom: GENERATED });
            const v = await open(mock, { width, height, mode });
            const { page } = v;
            await v.go('/sternwarte/mockups/');
            await framed(page);
            const look = async (name) => {
              await page.waitForTimeout(250);
              await framed(page);
              await headFits(page, name + ' ' + width + ' ' + mode);
              if (SHOTS) await page.screenshot({ path: join(SHOTS, `${width}-${mode}-zentrale-${name}.png`) });
            };
            await look('overview');
            // into the first mockup and back with Esc, as the Zentrale does it
            const first = page.locator('#app > main a[href^="#"]:visible').first();
            if (await first.count()) {
              await first.click();
              await look('mockup');
              await page.keyboard.press('Escape');
              await look('back');
            }
            // requests the Zentrale may make for itself are not the business of this file
            await finish(mock, v, /_seite\/(?!haus)|404|sandbox|Content Security/i);
          });
        }
      }
    }
  });
}

export default { register };
