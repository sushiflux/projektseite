// Headless checks of the house on every page, of the tile as a whole and of web/kachel/haus.js inside a Mockup-Zentrale.
// Runs as part of check.mjs, which hands over its helpers.
// PROJEKTSEITE_ZENTRALE=<folder intern/mockups of a project> additionally checks against a generated Zentrale.
import { join } from 'node:path';
import { mockupRule } from './mock.mjs';

const GENERATED = process.env.PROJEKTSEITE_ZENTRALE;
const SHOTS = process.env.PROJEKTSEITE_SHOTS;

function register({ describe, test, assert, open, startMock, ready, inspect, shot, houseAt }) {
  const finish = async (mock, v, ignore) => {
    // the browser warns about the sandbox of mockup pages itself, on every one of them
    assert.deepEqual(v.problems.filter((p) => !/escape its sandboxing/.test(p) && !(ignore && ignore.test(p))), []);
    await v.done();
    await mock.close();
  };
  const path = (page) => new URL(page.url()).pathname;

  describe('the house', { concurrency: 8 }, () => {
    for (const width of [390, 1440]) {
      test(`on every page, always at the same place, ${width} px`, async () => {
        const mock = await startMock();
        const v = await open(mock, { width });
        const { page } = v;
        for (const at of ['/', '/sternwarte/', '/sternwarte/changelog/', '/sternwarte/sicherheit/', '/sicherheit/', '/gibt-es-nicht/', '/_seite/ueber.html']) {
          await v.go(at);
          if (at.includes('ueber')) await page.waitForSelector('.house');
          else await ready(page);
          await houseAt(page, at);
          assert.equal(await page.locator('.house:visible').count(), 1, at);
          assert.equal(await page.getAttribute('.house', 'aria-current'), at === '/' ? 'page' : null, at);
          // a page without a head of its own has the house in its place; only one of them shows
          const shown = page.locator('.house:visible');
          await shown.hover();
          assert.deepEqual(await shown.evaluate((e) => [getComputedStyle(e, '::after').content, getComputedStyle(e, '::after').visibility]), ['"Alle Projekte"', 'visible'], at);
          const tip = await shown.evaluate((e) => e.getBoundingClientRect().left + parseFloat(getComputedStyle(e, '::after').width));
          assert.ok(tip < width, at + ': tooltip leaves the window');
          await inspect(page, 'house ' + at);
        }
        // the path reads house, project, page
        await v.go('/sternwarte/changelog/');
        await ready(page);
        assert.deepEqual(await page.$$eval('.top a.house, .top a.whose', (els) => els.map((e) => e.getAttribute('href'))), ['/', '/sternwarte/']);
        await page.locator('.house:visible').click();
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
      await houseAt(v.page, 'nothing readable');
      await finish(mock, v, /./);
    });
  });

  describe('the tile', { concurrency: 8 }, () => {
    test('a click on free space opens the project; the rows with a page keep their own', async () => {
      const mock = await startMock();
      const v = await open(mock);
      const { page, context } = v;
      await v.go('/');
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
      await v.go('/');
      await ready(page);
      await page.focus('.house');
      for (let i = 0; i < 30 && !(await page.evaluate(() => document.activeElement.matches('a.name'))); i++) await page.keyboard.press('Tab');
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
      await v.go('/');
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

  // ---------- web/kachel/haus.js inside a Mockup-Zentrale ----------
  /** Everything visible in the top bar lies inside the window and the bar, and no two controls touch each other. */
  const barFits = async (page, label) => {
    const bad = await page.evaluate(() => {
      const out = [], bar = document.querySelector('#app > .top').getBoundingClientRect();
      const parts = [...document.querySelectorAll('#app > .top a, #app > .top button, #app > .top input')].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
      const name = (e) => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 20);
      const boxes = parts.map((e) => [name(e), e.getBoundingClientRect(), e]);
      for (const [n, r] of boxes) if (r.left < -0.5 || r.right > innerWidth + 0.5 || r.top < bar.top - 0.5 || r.bottom > bar.bottom + 0.5) out.push('outside: ' + n + ' ' + [r.left, r.right, r.top, r.bottom].map(Math.round));
      boxes.forEach(([n, a, e], i) => boxes.slice(i + 1).forEach(([m, b, f]) => {
        if (!e.contains(f) && !f.contains(e) && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push('overlap: ' + n + ' / ' + m);
      }));
      // text of a link must not be cut
      for (const e of parts) if (e.matches('.ps-haus a') && e.scrollWidth > e.clientWidth + 1) out.push('cut: ' + name(e));
      const main = [...document.querySelectorAll('#app > main')].find((e) => e.getClientRects().length);
      if (main && main.getBoundingClientRect().top < bar.bottom - 1.5) out.push('the bar covers the page: ' + Math.round(bar.bottom) + ' ' + Math.round(main.getBoundingClientRect().top));
      return out;
    });
    assert.deepEqual(bad, [], label);
  };
  const house = (page) => page.evaluate(() => {
    const bar = document.querySelector('#app > .top'), a = bar.querySelector('.ps-home');
    const r = a.getBoundingClientRect();
    return { first: bar.firstElementChild.className, count: document.querySelectorAll('.ps-haus').length, size: [r.width, r.height], x: Math.round(r.x),
      links: [...bar.querySelectorAll('.ps-haus a')].map((e) => [e.getAttribute('href'), e.getAttribute('aria-label') || e.textContent, e.getAttribute('data-tip')]) };
  });

  // a project without a logo answers 404 for it, the bar then does without
  const NO_LOGO = /404/;
  describe('the house in the Mockup-Zentrale', { concurrency: 8 }, () => {
    for (const [width, mode] of [[390, 'light'], [390, 'dark'], [768, 'light'], [1080, 'light'], [1440, 'dark'], [1920, 'light']]) {
      test(`first in the top bar, through every step, ${width} px ${mode}`, async () => {
        const mock = await startMock({ zentrale: true });
        const v = await open(mock, { width, mode });
        const { page } = v;
        await v.go('/sternwarte/mockups/');
        await page.waitForSelector('.ps-haus');
        // the house stands where it does on every page of the site
        const want = { first: 'ps-haus', count: 1, size: [48, 48], x: width < 760 ? 12 : 16,
          links: [['/', 'Alle Projekte', 'Alle Projekte'], ['/sternwarte/', 'Zurück zu Sternwarte', null]] };
        assert.deepEqual(await house(page), want);
        await barFits(page, 'overview of the Zentrale ' + width);
        // the Zentrale empties its bar on every step
        await page.click('#open');
        await page.waitForSelector('#app.p-mockup .path');
        await page.waitForSelector('.top .ps-haus:first-child');
        assert.deepEqual(await house(page), want);
        await barFits(page, 'one mockup ' + width);
        await page.keyboard.press('Escape');
        await page.waitForSelector('#app.p-dash .top .ps-haus:first-child');
        const colours = await page.$eval('.ps-home', (e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
        assert.deepEqual(colours, ['rgb(26, 82, 98)', 'rgb(243, 249, 251)']);
        // the slim petrol bar of the site, with its font
        const bar = await page.$eval('#app > .top', (e) => [getComputedStyle(e).backgroundImage.includes('rgb(14, 62, 75)'), getComputedStyle(document.body).fontFamily.includes('Sofia Sans')]);
        assert.deepEqual(bar, [true, true]);
        assert.deepEqual(await page.$$eval('.ps-tools a', (els) => els.map((e) => [e.getAttribute('href'), e.getAttribute('aria-label')])),
          [['/einstellungen/', 'Einstellungen'], ['/_seite/ueber.html', 'Über Projuvo']]);
        await inspect(page, `Zentrale ${width} ${mode}`);
        await page.click('.ps-home');
        await ready(page);
        assert.equal(path(page), '/');
        await page.goBack();
        await page.waitForSelector('.ps-haus');
        await page.click('.ps-project');
        await ready(page);
        assert.equal(path(page), '/sternwarte/');
        await finish(mock, v, NO_LOGO);
      });
    }

    test('one theme for the whole site, the words of the site and what a mockup is about', async () => {
      const mock = await startMock({ zentrale: true });
      const v = await open(mock, { mode: 'dark' });
      const { page } = v;
      // the site was dark; the Zentrale remembers light for itself and follows the site
      await v.go('/');
      await ready(page);
      await page.evaluate(() => localStorage.setItem('sternwarte-mockup-m', 'light'));
      await v.go('/sternwarte/mockups/');
      await page.waitForSelector('.ps-haus');
      const mode = () => page.evaluate(() => [document.documentElement.dataset.m, /clr-mode=(\w+)/.exec(document.cookie)[1]]);
      assert.deepEqual(await mode(), ['dark', 'dark']);
      // switching there is remembered for the site
      await page.click('#app > .top > .mode');
      await page.waitForFunction(() => /clr-mode=light/.test(document.cookie));
      assert.deepEqual(await mode(), ['light', 'light']);
      await v.go('/sternwarte/');
      await ready(page);
      assert.equal(await page.evaluate(() => document.documentElement.dataset.m), 'light');
      await v.go('/sternwarte/mockups/');
      await page.waitForSelector('.ps-about');
      assert.deepEqual(await page.locator('.ps-about').allTextContents(), ['Worum es geht und was die Ansicht enthält.', 'Eine Notiz steht dafür ein.']);
      assert.equal(await page.textContent('.seg .bau'), 'In Arbeit 1');
      assert.equal(await page.getAttribute('.seg .bau', 'aria-label'), 'In Arbeit, 1 Mockup');
      assert.equal(await page.textContent('.grp h2'), 'In Arbeit');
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
      assert.equal(await page.locator('.ps-haus').count(), 0);
      await v.go('/sternwarte/mockups/');
      await page.waitForSelector('.ps-haus');
      await page.addScriptTag({ url: mock.address + '/_seite/kachel/haus.js?again' });
      assert.equal(await page.locator('.ps-haus').count(), 1);
      await page.evaluate(() => new Promise((done) => {
        const frame = document.createElement('iframe');
        frame.onload = () => setTimeout(done, 100);
        frame.src = location.pathname;
        document.body.appendChild(frame);
      }));
      assert.equal(await page.frames()[1].locator('.ps-haus').count(), 0);
      await finish(mock, v, NO_LOGO);
    });

    test('the policy of mockup pages allows it', () => {
      const text = mockupRule('projekte', 'sternwarte', true);
      assert.match(text, /script-src projekte\/sternwarte\/mockups\/ projekte\/_seite\/marke\.js projekte\/_seite\/kachel\/haus\.js 'unsafe-inline'/);
      assert.match(text, /frame-src projekte\/sternwarte\/mockups\/ data: blob:;/);
      assert.match(text, /style-src [^;]*'unsafe-inline'/);
      assert.doesNotMatch(text, /allow-top-navigation/);
    });

    if (GENERATED) {
      for (const [width, height] of [[390, 844], [1080, 800], [1440, 900]]) {
        for (const mode of ['light', 'dark']) {
          test(`a generated Zentrale: nothing overlaps, ${width} px ${mode}`, async () => {
            const mock = await startMock({ zentraleFrom: GENERATED });
            const v = await open(mock, { width, height, mode });
            const { page } = v;
            await v.go('/sternwarte/mockups/');
            await page.waitForSelector('.ps-haus');
            const look = async (name) => {
              await page.waitForTimeout(250);
              await page.waitForSelector('#app > .top > .ps-haus:first-child');
              await barFits(page, name + ' ' + width + ' ' + mode);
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
            await finish(mock, v, /_seite\/(?!kachel\/haus)|404|sandbox|Content Security/i);
          });
        }
      }
    }
  });
}

export default { register };
