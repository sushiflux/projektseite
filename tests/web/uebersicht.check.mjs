// The overview: its three views, the line above them (view, filter, sorting), the choice in the address and in the
// browser, and the steadiness of what is on screen. All names are invented.
import { sampleProjects, urgentSecurity } from './mock.mjs';

const ALL = ['Apfelkiste', 'Bergblick-Verwaltungsportal', 'Müller', 'Nordlicht', 'Probe;P', 'Sternwarte', 'Zeitwerk'];
const [APFEL, BERG, MUELLER, NORD, PROBE, STERN, ZEIT] = ALL;
const VIEWS = ['zeilen', 'kacheln', 'wichtig'];

function register({ describe, test, assert, open, startMock, ready, refresh, boxes, inspect, shot }) {
  /** The names as they stand on the page, row by row or card by card. */
  const names = (page, list = '.ovbody') => page.$$eval(list + ' .tiles .nm, ' + list + '.tiles .nm', (els) => els.map((e) => e.textContent));
  const query = (page) => page.evaluate(() => location.search);
  const current = (page, nav) => page.locator(nav + ' a[aria-current]').getAttribute('data-k');
  const amounts = (page) => page.$$eval('.filters .num', (els) => els.map((e) => Number(e.textContent)));
  const view = (page) => page.evaluate(() => {
    const has = (c) => !!document.querySelector('.ovbody .' + c);
    return has('v-zeilen') ? 'zeilen' : has('v-kacheln') ? 'kacheln' : has('v-big') || has('v-small') ? 'wichtig' : null;
  });
  async function sortBy(page, value) {
    await page.click('.sortbtn');
    await page.click('.sortmenu a[data-ov="sortiert=' + value + '"]');
  }
  async function start(mock, path = '/', options) {
    const v = await open(mock, options);
    await v.go(path);
    await ready(v.page);
    return v;
  }
  const finish = async (mock, v) => {
    assert.deepEqual(v.problems, []);
    await v.done();
    await mock.close();
  };
  /** Changed numbers reach the page through the quiet refresh. */
  async function change(page, mock, edit, seen) {
    mock.state.projects = mock.state.projects.map(edit);
    await refresh(page);
    await page.waitForFunction(seen.fn, seen.arg);
  }

  describe('overview: views, filter and sorting', { concurrency: true }, () => {
    test('rows are the default; the line above has views, filters with counts and the sorting', async () => {
      const mock = await startMock();
      const v = await start(mock);
      const { page } = v;
      assert.equal(await view(page), 'zeilen');
      assert.equal(await query(page), '', 'defaults are not part of the address');
      assert.deepEqual(await page.locator('.views a').allTextContents(), ['Zeilen', 'Kacheln', 'Wichtiges zuerst']);
      assert.deepEqual(await page.$$eval('.filters a', (els) => els.map((e) => e.getAttribute('aria-label'))), ['Alle: 7', 'Wartet auf dich: 2', 'Mit Lücken: 2', 'Offenes: 3']);
      assert.deepEqual([await current(page, '.views'), await current(page, '.filters')], ['zeilen', 'alle']);
      assert.equal(await page.getAttribute('.sortbtn', 'aria-label'), 'Sortiert nach: Name');
      assert.equal(await page.locator('.sortmenu').isVisible(), false);
      assert.deepEqual(await names(page), ALL);
      // the columns, with the sorted one marked
      assert.deepEqual(await page.$$eval('[role=columnheader]', (els) => els.map((e) => [e.querySelector('b').textContent, e.getAttribute('aria-sort')])),
        [['Projekt', 'ascending'], ['Mockups', null], ['Changelog', null], ['Roadmap', null], ['Sicherheit', null]]);
      await finish(mock, v);
    });

    test('every view: address, back button, remembered, and the house leads back to it', async () => {
      const mock = await startMock();
      const v = await start(mock);
      const { page } = v;
      await page.click('.views a[data-k="kacheln"]');
      assert.deepEqual([await view(page), await query(page)], ['kacheln', '?ansicht=kacheln']);
      await page.click('.views a[data-k="wichtig"]');
      assert.deepEqual([await view(page), await query(page)], ['wichtig', '?ansicht=wichtig']);
      await page.goBack();
      await page.waitForSelector('.v-kacheln');
      assert.equal(await current(page, '.views'), 'kacheln');
      await page.goBack();
      await page.waitForSelector('.v-zeilen');
      assert.equal(await query(page), '');
      await page.goForward();
      await page.waitForSelector('.v-kacheln');
      // from a project back through the house: the address is bare, the view is the remembered one
      await v.go('/sternwarte/');
      await ready(page);
      await page.click('.top .house');
      await page.waitForSelector('.v-kacheln');
      await ready(page);
      assert.equal(await query(page), '?ansicht=kacheln');
      await v.go('/');
      await ready(page);
      assert.equal(await view(page), 'kacheln');
      await finish(mock, v);
    });

    test('the address wins over what is remembered, and unknown values count as the default', async () => {
      const mock = await startMock();
      const v = await start(mock, '/?ansicht=wichtig&sortiert=roadmap&zeige=offen');
      const { page } = v;
      assert.deepEqual([await view(page), await current(page, '.filters')], ['wichtig', 'offen']);
      assert.equal(await page.getAttribute('.sortbtn', 'aria-label'), 'Sortiert nach: Offene Roadmap');
      await v.go('/?ansicht=kacheln');
      await ready(page);
      // what the address does not say comes from the browser
      assert.deepEqual([await view(page), await current(page, '.filters')], ['kacheln', 'offen']);
      await v.go('/?ansicht=karussell&sortiert=%3Cb%3E&zeige=__proto__');
      await ready(page);
      assert.deepEqual([await view(page), await current(page, '.filters'), await query(page)], ['zeilen', 'alle', '']);
      assert.equal(await page.getAttribute('.sortbtn', 'aria-label'), 'Sortiert nach: Name');
      assert.deepEqual(await names(page), ALL);
      await finish(mock, v);
    });

    test('works when the browser refuses to store, and with nonsense in the store', async () => {
      const mock = await startMock();
      const v = await start(mock, '/', { init: () => { Storage.prototype.getItem = () => { throw new Error('refused'); }; Storage.prototype.setItem = () => { throw new Error('full'); }; } });
      await v.page.click('.views a[data-k="kacheln"]');
      await v.page.waitForSelector('.v-kacheln');
      await v.done();
      const w = await start(mock, '/', { init: () => localStorage.setItem('projektseite-uebersicht', 'not json') });
      assert.equal(await view(w.page), 'zeilen');
      assert.deepEqual(w.problems, []);
      await w.done();
      await mock.close();
    });

    test('every sorting: its order, ties by name, projects without a value at the end', async () => {
      const mock = await startMock();
      const v = await start(mock);
      const { page } = v;
      const orders = {
        zuletzt: [NORD, STERN, APFEL, ZEIT, BERG, MUELLER, PROBE],
        mockups: [ZEIT, STERN, APFEL, BERG, MUELLER, NORD, PROBE],
        roadmap: [ZEIT, APFEL, STERN, BERG, MUELLER, NORD, PROBE],
        sicherheit: [APFEL, STERN, BERG, MUELLER, ZEIT, NORD, PROBE],
        updates: [APFEL, MUELLER, ZEIT, BERG, STERN, NORD, PROBE],
        name: ALL,
      };
      for (const [value, expected] of Object.entries(orders)) {
        await sortBy(page, value);
        assert.deepEqual(await names(page), expected, value);
        assert.equal(await query(page), value === 'name' ? '' : '?sortiert=' + value);
      }
      // the day of the last work stands under the name while sorted by it
      await sortBy(page, 'zuletzt');
      const notes = await page.locator('.ago').allTextContents();
      assert.equal(notes.length, 7);
      assert.equal(notes[0], 'bearbeitet heute');
      assert.deepEqual(notes.slice(4), ['ohne Datum', 'ohne Datum', 'ohne Datum']);
      await finish(mock, v);
    });

    test('urgent comes first when sorted by gaps', async () => {
      const mock = await startMock({ security: urgentSecurity() });
      const v = await start(mock, '/?sortiert=sicherheit');
      assert.deepEqual((await names(v.page)).slice(0, 3), [APFEL, ZEIT, STERN]);
      await finish(mock, v);
    });

    test('the column headings sort and the sorted area is marked', async () => {
      const mock = await startMock();
      const v = await start(mock);
      const { page } = v;
      const tint = (row) => page.$eval('.v-zeilen [data-row=' + row + ']', (e) => getComputedStyle(e).backgroundColor);
      const plain = await tint('roadmap');
      await page.click('[role=columnheader] a[data-ov="sortiert=roadmap"]');
      assert.equal((await names(page))[0], ZEIT);
      assert.deepEqual(await page.$$eval('[role=columnheader][aria-sort]', (els) => els.map((e) => e.querySelector('b').textContent + ' ' + e.getAttribute('aria-sort'))), ['Roadmap descending']);
      assert.equal(await page.getAttribute('.sortbtn', 'aria-label'), 'Sortiert nach: Offene Roadmap');
      assert.notEqual(await tint('roadmap'), plain);
      assert.equal(await tint('mockups'), plain);
      // updates are part of the security column
      await sortBy(page, 'updates');
      assert.equal(await page.locator('[role=columnheader][aria-sort] b').textContent(), 'Sicherheit');
      await page.click('[role=columnheader] a[data-ov="sortiert=name"]');
      assert.deepEqual(await names(page), ALL);
      await finish(mock, v);
    });

    test('filters act in every view; an empty result says so and offers all again', async () => {
      const mock = await startMock();
      const v = await start(mock);
      const { page } = v;
      const shown = { wartet: [STERN, ZEIT], luecken: [APFEL, STERN], offen: [APFEL, STERN, ZEIT] };
      for (const ansicht of VIEWS) {
        await page.click('.views a[data-k="' + ansicht + '"]');
        for (const [zeige, expected] of Object.entries(shown)) {
          await page.click('.filters a[data-k="' + zeige + '"]');
          assert.deepEqual((await names(page)).sort(), expected, ansicht + ' ' + zeige);
        }
        await page.click('.filters a[data-k="alle"]');
        assert.equal((await names(page)).length, 7, ansicht);
      }
      await page.click('.views a[data-k="zeilen"]');
      await page.click('.filters a[data-k="wartet"]');
      const top = await boxes(page, '.controls, .controls .seg, .sortbtn');
      await change(page, mock, (p) => (p.mockups && p.mockups.zahlen ? { ...p, mockups: { ...p.mockups, zahlen: { ...p.mockups.zahlen, offen: 0 } } } : p),
        { fn: () => document.querySelector('.filters [data-k="wartet"] .num').textContent === '0', arg: null });
      await page.reload();
      await ready(page);
      assert.equal(await page.locator('.nomatch p').textContent(), 'Gerade wartet nichts auf dich.');
      assert.equal(await page.locator('.tiles').count(), 0);
      assert.deepEqual(await boxes(page, '.controls, .controls .seg, .sortbtn'), top, 'the line above stays where it is');
      await inspect(page, 'empty filter');
      await shot(page, '1440-light-nomatch');
      await page.click('.nomatch a');
      assert.deepEqual([(await names(page)).length, await current(page, '.filters'), await query(page)], [7, 'alle', '']);
      assert.equal(await page.evaluate(() => document.activeElement.textContent.startsWith('Alle')), true);
      await finish(mock, v);
    });

    test('a refresh changes numbers but never the order; new projects join at the end; a reload sorts anew', async () => {
      const mock = await startMock();
      const v = await start(mock, '/?sortiert=roadmap');
      const { page } = v;
      const before = await names(page);
      const places = await boxes(page, '.tiles .tile, .tiles .name');
      const more = (p) => (p.ordner === STERN ? { ...p, roadmap: { zahlen: { alle: 5000, offen: 4000, arbeit: 0, fertig: 1000 } } } : p);
      mock.state.projects = [...mock.state.projects, { ...sampleProjects()[0], ordner: 'Amsel', pfad: 'amsel' }];
      await change(page, mock, more, { fn: () => document.querySelector('.tiles').textContent.includes('4000'), arg: null });
      assert.deepEqual(await names(page), [...before, 'Amsel']);
      assert.deepEqual((await boxes(page, '.tiles .tile, .tiles .name')).length, places.length + 2);
      // back and forward within the page keep nothing frozen either: another choice sorts anew
      await sortBy(page, 'name');
      await sortBy(page, 'roadmap');
      assert.deepEqual((await names(page)).slice(0, 3), [STERN, ZEIT, 'Amsel']);
      await page.reload();
      await ready(page);
      assert.equal((await names(page))[0], STERN);
      await finish(mock, v);
    });

    test('what matters first: waiting and latest work large, the others sorted and small', async () => {
      const mock = await startMock();
      const v = await start(mock, '/?ansicht=wichtig');
      const { page } = v;
      // two wait, so one more: the latest work
      assert.deepEqual(await names(page, '.v-big'), [STERN, ZEIT, NORD]);
      assert.deepEqual(await names(page, '.v-small'), [APFEL, BERG, MUELLER, PROBE]);
      assert.deepEqual(await page.locator('.grp').allTextContents(), ['Jetzt dran', 'Alle anderen']);
      assert.deepEqual(await page.locator('.c-lead').allTextContents(), ['Ein Mockup wartet auf deine Wahl.', '11 Mockups warten auf deine Wahl.', 'Hier hast du zuletzt gearbeitet.']);
      assert.deepEqual(await page.locator('.c-next').allTextContents(), ['Als Nächstes laut RoadmapDie neue Startseite', 'In Arbeit laut RoadmapAusliefern', 'Als NächstesKeine Roadmap.']);
      assert.deepEqual(await page.$$eval('.c-go', (els) => els.map((e) => [e.textContent, e.getAttribute('href'), e.classList.contains('pri')])),
        [['Mockup ansehen', '/sternwarte/mockups/', true], ['Mockup ansehen', '/zeitwerk/mockups/', true], ['Projekt öffnen', '/nordlicht/', false]]);
      // sorting acts on the lower part only
      await sortBy(page, 'roadmap');
      assert.deepEqual(await names(page, '.v-big'), [STERN, ZEIT, NORD]);
      assert.deepEqual(await names(page, '.v-small'), [APFEL, BERG, MUELLER, PROBE]);
      await sortBy(page, 'updates');
      assert.deepEqual(await names(page, '.v-small'), [APFEL, MUELLER, BERG, PROBE]);
      // the small cards say their numbers to screen readers and show them on pointer and focus, without moving anything
      const cell = page.locator('.v-small a.zl[data-row=roadmap]').first();
      assert.match(await cell.getAttribute('aria-label'), /^Roadmap von Apfelkiste: 199 offen, 12 in Arbeit, 371 fertig, 582 gesamt$/);
      const shown = () => cell.evaluate((e) => getComputedStyle(e, '::after').display !== 'none' && getComputedStyle(e, '::after').content);
      assert.equal(await shown(), false);
      const still = await boxes(page, '.v-small .tile, .v-small .zl');
      await cell.hover();
      assert.match(await shown(), /199 offen/);
      assert.deepEqual(await boxes(page, '.v-small .tile, .v-small .zl'), still);
      await inspect(page, 'small cards with tip');
      await page.mouse.move(0, 0);
      // reached with the keyboard
      await cell.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      assert.match(await shown(), /199 offen/);
      await finish(mock, v);
    });

    test('what matters first: urgent leads, and with four waiting nothing is added', async () => {
      const mock = await startMock({ security: urgentSecurity() });
      const v = await start(mock, '/?ansicht=wichtig');
      const { page } = v;
      assert.deepEqual(await names(page, '.v-big'), [APFEL, ZEIT, STERN, NORD]);
      assert.equal(await page.locator('.v-big > li').first().locator('.flag').textContent(), 'dringend');
      assert.equal(await page.locator('.c-go').first().getAttribute('href'), '/apfelkiste/sicherheit/');
      await inspect(page, 'four cards');
      mock.state.open = { 'müller': { kanal: 'nightly', zeilen: 2 } };
      await page.reload();
      await ready(page);
      assert.deepEqual(await names(page, '.v-big'), [APFEL, ZEIT, MUELLER, STERN]);
      await inspect(page, 'four waiting');
      await finish(mock, v);
    });

    test('keyboard: views, filters, headings and the sorting menu', async () => {
      const mock = await startMock();
      const v = await start(mock);
      const { page } = v;
      const focused = () => page.evaluate(() => { const e = document.activeElement; return e.getAttribute('data-ov') || e.className; });
      await page.focus('.views a[data-k="zeilen"]');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      assert.equal(await view(page), 'kacheln');
      assert.equal(await focused(), 'ansicht=kacheln', 'the focus stays on what was chosen');
      await page.focus('.sortbtn');
      await page.keyboard.press('Enter');
      assert.equal(await page.locator('.sortmenu').isVisible(), true);
      assert.equal(await focused(), 'sortiert=name');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      assert.equal(await focused(), 'sortiert=mockups');
      await page.keyboard.press('End');
      assert.equal(await focused(), 'sortiert=updates');
      await page.keyboard.press('ArrowDown');
      assert.equal(await focused(), 'sortiert=name');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.sortmenu').isVisible(), false);
      assert.equal(await focused(), 'sortbtn');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press(' ');
      assert.equal(await page.getAttribute('.sortbtn', 'aria-label'), 'Sortiert nach: Zuletzt bearbeitet');
      assert.equal(await focused(), 'sortbtn');
      // a refresh leaves the open menu open
      await page.keyboard.press('Enter');
      await change(page, mock, (p) => (p.ordner === APFEL ? { ...p, roadmap: { zahlen: { alle: 9, offen: 9, arbeit: 0, fertig: 0 } } } : p),
        { fn: () => document.querySelector('.tiles').textContent.includes('9 gesamt'), arg: null });
      assert.equal(await page.locator('.sortmenu').isVisible(), true);
      // leaving it closes it, and so does a click beside it
      for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
      assert.equal(await page.locator('.sortmenu').isVisible(), false);
      await page.click('.sortbtn');
      await page.mouse.click(5, 500);
      assert.equal(await page.locator('.sortmenu').isVisible(), false);
      await finish(mock, v);
    });

    test('a short movement on a new order, none with reduced motion', async () => {
      const mock = await startMock();
      for (const [reducedMotion, moves] of [['no-preference', true], ['reduce', false]]) {
        const count = () => {
          const animate = Element.prototype.animate;
          window.moves = 0;
          Element.prototype.animate = function (...args) { window.moves++; return animate.apply(this, args); };
        };
        const v = await start(mock, '/?sortiert=name', { context: { reducedMotion }, init: count });
        await sortBy(v.page, 'mockups');
        assert.equal(await v.page.evaluate(() => window.moves) > 0, moves, reducedMotion);
        await v.done();
      }
      await mock.close();
    });

    test('while loading, the shapes of the remembered view stand where the content will be', async () => {
      const mock = await startMock();
      for (const ansicht of VIEWS) {
        const v = await open(mock);
        const { page } = v;
        let release;
        const gate = new Promise((done) => { release = done; });
        await page.route('**/_api/projekte', async (route) => { await gate; await route.continue(); });
        await v.go('/?ansicht=' + ansicht);
        await page.waitForSelector('.tiles.skel');
        assert.equal(await view(page), ansicht);
        const top = () => boxes(page, '.top, .controls, .controls .seg, .sortbtn, .rowhead');
        const kept = await top();
        release();
        await ready(page);
        assert.deepEqual(await top(), kept, ansicht);
        assert.equal(await page.locator('.skel').count(), 0);
        await v.done();
      }
      await mock.close();
    });

    test('eight projects fit on one screen in rows and in tiles', async () => {
      const mock = await startMock();
      mock.state.projects = [...mock.state.projects, { ...sampleProjects()[3], ordner: 'Otter', pfad: 'otter' }];
      const v = await start(mock);
      const { page } = v;
      const height = () => page.evaluate(() => document.documentElement.scrollHeight);
      assert.equal(await height(), 900, 'rows at 1440 x 900');
      for (const ansicht of ['zeilen', 'kacheln']) {
        await page.setViewportSize({ width: 5120, height: 1300 });
        await page.click('.views a[data-k="' + ansicht + '"]');
        assert.equal(await height(), 1300, ansicht + ' at 5120 x 1300');
      }
      await finish(mock, v);
    });

    for (const [width, height, mode] of [[390, 844, 'dark'], [1080, 800, 'light'], [1440, 900, 'dark'], [2560, 1300, 'light'], [5120, 1300, 'dark']]) {
      test(`fourteen projects in every view, ${width} px ${mode}`, async () => {
        const mock = await startMock({ security: urgentSecurity() });
        const extra = ['Amsel', 'Dachs', 'Elster', 'Fuchs', 'Igel', 'Luchs', 'Otter'];
        mock.state.projects = [...mock.state.projects, ...extra.map((ordner, i) => ({ ...sampleProjects()[i], ordner, pfad: ordner.toLowerCase() }))];
        const v = await start(mock, '/', { width, height, mode });
        const { page } = v;
        for (const ansicht of VIEWS) {
          await page.click('.views a[data-k="' + ansicht + '"]');
          assert.equal((await names(page)).length, 14, ansicht);
          await inspect(page, `14 ${ansicht} ${width} ${mode}`);
          await shot(page, `${width}-${mode}-14-${ansicht}`);
          // rows and tiles of the same kind are equally high
          for (const list of ['.v-zeilen', '.v-kacheln']) {
            if (width < 1100) break;
            const heights = await page.$$eval(list + ' .tile', (els) => [...new Set(els.map((e) => Math.round(e.getBoundingClientRect().height)))]);
            assert.ok(heights.length <= 1, `${ansicht} ${width}: different heights ${heights}`);
          }
        }
        await page.click('.sortbtn');
        await inspect(page, `menu ${width} ${mode}`);
        await shot(page, `${width}-${mode}-menu`);
        const box = await page.locator('.sortmenu').boundingBox();
        assert.ok(box.x >= 0 && box.x + box.width <= width, 'the menu lies inside the window');
        await finish(mock, v);
      });
    }

    test('nowhere the old words', async () => {
      const mock = await startMock({ security: urgentSecurity() });
      const v = await start(mock);
      const { page } = v;
      for (const path of ['/?ansicht=zeilen', '/?ansicht=kacheln', '/?ansicht=wichtig', '/sternwarte/', '/sternwarte/roadmap/', '/apfelkiste/sicherheit/', '/sicherheit/']) {
        await v.go(path);
        await ready(page);
        const words = await page.evaluate(() => document.body.textContent + [...document.querySelectorAll('[aria-label], [data-tip]')].map((e) => e.getAttribute('aria-label') + ' ' + e.getAttribute('data-tip')).join(' '));
        // the titles of roadmap steps and findings are not the page's own words
        assert.doesNotMatch(words, /in Bearbeitung|abgeschlossen(?! sind)/i, path);
      }
      await finish(mock, v);
    });
  });
}

export default { register };
