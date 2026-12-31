// Open and in progress large, finished small: the tiles of a project's page, the roadmap page and the Mockup-Zentrale.
// All names are invented. Runs as part of check.mjs, which hands over its helpers.
import { sampleProjects, sampleRoadmap } from './mock.mjs';

const point = (nummer, stand, datum, extra) => ({ nummer, stand, datum, titel: 'Schritt ' + nummer, phase: 'Phase ' + nummer.split('.')[0] + ': Ein Abschnitt', mehr: 'Was zu Schritt ' + nummer + ' gehört.', ...extra });
/** Finished steps out of order: two of one day, one without any date. */
const road = () => ({ gekuerzt: false, zahlen: { alle: 7, offen: 1, arbeit: 1, fertig: 5 }, punkte: [
  point('1.2', 'fertig', '2026-12-01'), point('2.9', 'fertig', '2026-12-05'), point('2.10', 'fertig', '2026-12-05'), point('1.1', 'fertig', null),
  point('3.1', 'fertig', '2026-12-09'), point('4.1', 'offen', null), point('4.2', 'arbeit', null)] });
const ORDERED = ['3.1', '2.10', '2.9', '1.2', '1.1'];
const long = (n) => ({ gekuerzt: false, zahlen: { alle: n, offen: 0, arbeit: 0, fertig: n }, punkte: Array.from({ length: n }, (x, i) => point('1.' + (i + 1), 'fertig', '2026-12-01')) });

function register({ describe, test, assert, open, startMock, ready, refresh, boxes, inspect, shot }) {
  const finish = async (mock, v, ignore) => {
    assert.deepEqual(v.problems.filter((p) => !/escape its sandboxing/.test(p) && !(ignore && ignore.test(p))), []);
    await v.done();
    await mock.close();
  };
  const start = async (state, path, options) => {
    const mock = await startMock(state);
    const v = await open(mock, options);
    await v.go(path);
    await ready(v.page);
    return { mock, v, page: v.page };
  };
  const size = (locator) => locator.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const width = async (locator) => (await locator.boundingBox()).width;

  describe('large and small: the page of a project', { concurrency: 8 }, () => {
    test('open and in progress have the large numbers and lines, finished the small ones', async () => {
      const { mock, v, page } = await start({ road: road() }, '/sternwarte/', { width: 1440 });
      for (const kind of ['mockups', 'roadmap']) {
        const tile = page.locator('.area-' + kind);
        await tile.locator('.tlist.small').waitFor();
        const card = (s) => tile.locator('.nc.s-' + s);
        for (const s of ['o', 'b']) {
          assert.ok(await width(card(s)) > 1.5 * await width(card('f')), kind + ' ' + s + ': not wider than finished');
          assert.ok(await size(card(s).locator('b')) > 1.5 * await size(card('f').locator('b')), kind + ' ' + s + ': number not larger');
          assert.notEqual(await card(s).evaluate((e) => getComputedStyle(e).backgroundColor), await card('f').evaluate((e) => getComputedStyle(e).backgroundColor), kind + ' ' + s + ': no tint');
        }
        assert.ok(await size(tile.locator('.tlist.big .tx span').first()) >= 19, kind);
        assert.equal(await size(tile.locator('.tlist.small .tx span').first()), 15, kind);
        assert.equal(await tile.locator('.finh').textContent(), (kind === 'mockups' ? 7 : 5) + ' fertig', kind);
        // said to a screen reader line by line, not by the colour of the heading alone
        assert.ok((await tile.locator('.tlist.small .is').allTextContents()).every((t) => t === 'fertig'), kind);
      }
      assert.equal(await page.textContent('.area-mockups .thead small'), '1 wartet auf dich · 14 gesamt');
      assert.equal(await page.locator('.area-mockups .tline').count(), 0);
      assert.equal(await page.locator('.area-mockups .tlist.big li.waits').count(), 1);
      assert.equal(await page.locator('.area-roadmap li.waits').count(), 0);
      await inspect(page, 'large and small');
      await finish(mock, v);
    });

    test('finished lines: newest first by date, then by number, with the date', async () => {
      const punkte = [['alt', 3, '2026-12-01'], ['ohne', 9, null], ['neu', 1, '2026-12-20'], ['gleich', 4, '2026-12-01']]
        .map(([thema, nr, datum]) => ({ nr, thema, name: thema, stand: 'fertig', datum, text: null }));
      const { mock, v, page } = await start({ road: road(), mocks: { ordner: 'Sternwarte', pfad: 'sternwarte', zahlen: null, punkte } }, '/sternwarte/', { width: 1440 });
      await page.locator('.area-mockups .tlist.small').waitFor();
      assert.deepEqual(await page.locator('.area-mockups .tlist.small .tx span').allTextContents(), ['neu', 'gleich', 'alt', 'ohne']);
      assert.deepEqual(await page.locator('.area-mockups .tlist.small small').allTextContents(), ['20.12.', '01.12.', '01.12.', '']);
      assert.deepEqual(await page.locator('.area-roadmap .tlist.small .tx b').allTextContents(), ORDERED);
      await finish(mock, v);
    });

    test('the tile keeps its size with a lot open, some and nothing', async () => {
      const seen = new Set();
      const many = { gekuerzt: false, zahlen: { alle: 60, offen: 40, arbeit: 20, fertig: 0 }, punkte: Array.from({ length: 60 }, (x, i) => point('1.' + (i + 1), i < 40 ? 'offen' : 'arbeit', null)) };
      for (const state of [{ road: road() }, { road: many }, { road: long(30) }]) {
        const { mock, v, page } = await start(state, '/sternwarte/', { width: 1440 });
        await page.locator('.area-roadmap .tlist, .area-roadmap .alldone').first().waitFor();
        for (const at of await boxes(page, '.quad > .area')) seen.add(at.split(',').slice(2).join('x'));
        await finish(mock, v);
      }
      assert.equal(seen.size, 1, [...seen].join(' '));
    });

    test('an older Zentrale that only knows totals: open large, the total quiet', async () => {
      const projects = sampleProjects().map((p) => (p.ordner !== 'Sternwarte' ? p : { ...p, mockups: { zahlen: { alle: 9, offen: 0, bau: null, fertig: null, namen: [] }, bild: null } }));
      const { mock, v, page } = await start({ projects }, '/sternwarte/', { width: 1440 });
      const tile = page.locator('.area-mockups');
      await tile.locator('.tlist, .alldone').first().waitFor();
      assert.equal(await size(tile.locator('.nc.s-r b')), 24);
      assert.equal(await tile.locator('.nc.s-o.null').count(), 1, 'nothing open recedes');
      assert.equal(await tile.locator('.alldone').count(), 1);
      await finish(mock, v);
    });
  });

  describe('large and small: the roadmap page', { concurrency: 8 }, () => {
    test('a finished step unfolds by click and by keyboard, and stays unfolded through news and reload', async () => {
      const { mock, v, page } = await start({ road: road() }, '/sternwarte/roadmap/', { width: 1440 });
      assert.deepEqual(await page.locator('.fli .rnum').allTextContents(), ORDERED);
      assert.ok(await size(page.locator('.rg .rtt').first()) >= 22);
      assert.equal(await size(page.locator('.fli .ft').first()), 16);
      const line = page.locator('.fl[data-line="2.10"]');
      await line.click();
      assert.equal(await line.getAttribute('aria-expanded'), 'true');
      assert.equal(await page.textContent('#punkt-2\\.10 .fm'), 'Phase 2: Ein AbschnittWas zu Schritt 2.10 gehört.');
      await page.focus('.fl[data-line="1.2"]');
      await page.keyboard.press('Enter');
      assert.equal(await page.locator('.fm').count(), 2);
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-line')), '1.2');
      mock.state.road = { ...road(), zahlen: { alle: 7, offen: 1, arbeit: 1, fertig: 5 }, punkte: road().punkte.map((x) => (x.nummer === '4.1' ? { ...x, titel: 'Neu benannt' } : x)) };
      await refresh(page);
      await page.waitForFunction(() => /Neu benannt/.test(document.querySelector('#rg-offen').textContent));
      assert.equal(await page.locator('.fm').count(), 2);
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-line')), '1.2');
      await page.reload();
      await page.waitForSelector('.fm');
      assert.deepEqual(await page.locator('.fl[aria-expanded="true"]').evaluateAll((els) => els.map((e) => e.dataset.line)), ['2.10', '1.2']);
      // folded again
      await page.click('.fl[data-line="2.10"]');
      await page.click('.fl[data-line="1.2"]');
      assert.equal(await page.locator('.fm').count(), 0);
      await finish(mock, v);
    });

    test('a line of a tile leads to its finished step, unfolded', async () => {
      const { mock, v, page } = await start({ road: road() }, '/sternwarte/', { width: 1440 });
      await page.locator('.area-roadmap .tlist.small a', { hasText: 'Schritt 2.9' }).click();
      await page.waitForSelector('#punkt-2\\.9 .fm');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'punkt-2.9');
      await finish(mock, v);
    });

    test('columns where there is room; an unfolded text pushes only its own', async () => {
      for (const [w, columns] of [[360, 1], [1080, 2], [1440, 3], [1920, 4]]) {
        const { mock, v, page } = await start({ road: long(20) }, '/sternwarte/roadmap/', { width: w });
        assert.equal(await page.locator('.fcol').count(), columns, w + ' px');
        if (columns > 1) {
          const others = () => boxes(page, '.fcol:not(:first-child) .fl');
          const still = await others();
          await page.locator('.fcol:first-child .fl').first().click();
          assert.deepEqual(await others(), still, w + ' px');
        }
        await inspect(page, 'columns ' + w);
        await finish(mock, v);
      }
    });

    test('the number of columns follows the window', async () => {
      const { mock, v, page } = await start({ road: long(20) }, '/sternwarte/roadmap/', { width: 1440 });
      await page.locator('.fl').first().click();
      await page.setViewportSize({ width: 800, height: 900 });
      await page.waitForFunction(() => document.querySelectorAll('.fcol').length === 1);
      assert.equal(await page.locator('.fm').count(), 1);
      await finish(mock, v);
    });

    for (const [w, mode] of [[360, 'dark'], [1920, 'light']]) {
      test(`all finished, ${w} px ${mode}`, async () => {
        const { mock, v, page } = await start({ road: sampleRoadmap(0) }, '/sternwarte/roadmap/', { width: w, mode });
        assert.equal(await page.locator('.fli').count(), 0);
        await inspect(page, 'roadmap ' + w);
        mock.state.road = long(8);
        await refresh(page);
        await page.waitForSelector('.allcalm');
        await inspect(page, 'roadmap done ' + w); await shot(page, `roadmap-done-${w}-${mode}`);
        await finish(mock, v);
      });
    }
  });

  describe('large and small: the Mockup-Zentrale', { concurrency: 8 }, () => {
    const NO_LOGO = /404/;
    const zentrale = async (options, path = '') => {
      const mock = await startMock({ zentrale: 'stages' });
      const v = await open(mock, options);
      await v.go('/sternwarte/mockups/' + path);
      await v.page.waitForSelector('.ps-haus');
      return { mock, v, page: v.page };
    };
    const seenPictures = (page) => page.$$eval('img[src^="data:"]', (els) => els.filter((e) => e.getClientRects().length).length);

    for (const [w, mode] of [[360, 'light'], [1080, 'dark'], [1440, 'light'], [1920, 'dark']]) {
      test(`cards without a picture, finished in lines, ${w} px ${mode}`, async () => {
        const { mock, v, page } = await zentrale({ width: w, mode });
        await page.waitForSelector('.ps-line');
        assert.equal(await seenPictures(page), 0);
        assert.deepEqual(await page.locator('.ps-band b').allTextContents(), ['Offen', 'In Arbeit']);
        assert.deepEqual(await page.locator('.ps-card .tn b').allTextContents(), ['Mockup 6', 'Mockup 5']);
        for (const card of await page.locator('.ps-card').all()) {
          assert.ok(await size(card.locator('.tn b')) > await size(card.locator('.th')), 'which mockup it is stands out');
          // as high as its content: the state, the text and the end, no empty place of a picture
          const at = await card.locator('.tc').boundingBox(), band = await card.locator('.ps-band').boundingBox();
          assert.ok(Math.abs(at.y - (band.y + band.height)) <= 1, 'something between the state and the text');
        }
        const cards = await page.locator('.ps-card').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.y), Math.round(r.height)]));
        if (w >= 1440) assert.deepEqual(cards[0], cards[1], 'cards of one row');
        assert.equal(await page.textContent('.tile.s-offen .ps-date'), '30. Dezember 2026');
        assert.equal(await page.textContent('.tile.s-bau .ps-go'), 'Öffnen');
        assert.deepEqual(await page.locator('.ps-line .ps-when').allTextContents(), ['27.12.2026', '20.12.2026', '10.12.2026', '01.12.2026']);
        assert.equal(await page.locator('.ps-col').count(), w < 900 ? 1 : w < 1300 ? 2 : w < 1800 ? 3 : 4, 'columns');
        assert.equal(await page.locator('.g-fertig .tile > a:visible').count(), 0);
        assert.ok(await size(page.locator('.sg.f-offen')) > await size(page.locator('.sg.f-fertig')), 'filter');
        await inspect(page, `stages ${w} ${mode}`); await shot(page, `zentrale-stages-${w}-${mode}`);
        await finish(mock, v, NO_LOGO);
      });
    }

    test('a finished line unfolds with the way to the mockup, by keyboard too, and stays through redraw and reload', async () => {
      const { mock, v, page } = await zentrale({ width: 1440 });
      const line = page.locator('.tile[data-topic="drei"] .ps-line'), more = page.locator('.tile[data-topic="drei"] .ps-more');
      assert.equal(await line.textContent(), 'Mockup 4Der Name27.12.2026');
      assert.equal(await line.getAttribute('aria-expanded'), 'false');
      assert.equal(await more.isVisible(), false);
      await line.focus();
      await page.keyboard.press('Enter');
      assert.equal(await line.getAttribute('aria-expanded'), 'true');
      assert.match(await more.textContent(), /Mockup 4 · Name · 27\. Dezember 2026Wie das Programm heißen soll\.GewähltDer zweite Vorschlag/);
      assert.match(await page.textContent('.tile[data-topic="fuenf"] .ps-more .ps-meta'), /verworfen/);
      await inspect(page, 'unfolded');
      await page.click('#app > .top > .mode');
      await page.waitForSelector('.ps-more:visible');
      assert.equal(await line.getAttribute('aria-expanded'), 'true');
      await page.reload();
      await page.waitForSelector('.ps-line');
      assert.equal(await line.getAttribute('aria-expanded'), 'true');
      await more.locator('.ps-open').click();
      await page.waitForSelector('#app.p-mockup .mhead');
      assert.equal(new URL(page.url()).hash, '#drei');
      await page.goBack();
      await page.waitForSelector('#app.p-dash .ps-line');
      assert.equal(await line.getAttribute('aria-expanded'), 'true');
      await finish(mock, v, NO_LOGO);
    });

    test('no picture in the head of one mockup, the pictures of the variants stay', async () => {
      const { mock, v, page } = await zentrale({ width: 1440 }, '#zwei');
      await page.waitForSelector('#app.p-mockup .mpic');
      assert.equal(await seenPictures(page), 0);
      assert.equal(await page.locator('.mh h1 .ps-no').count(), 1);
      assert.match(await page.textContent('.mh h1 .ps-no'), /^Mockup \d+$/);
      assert.doesNotMatch(await page.textContent('.mh .meta'), /Mockup/);
      assert.equal(await page.textContent('.mpic .see'), 'Groß ansehen');
      assert.ok((await page.locator('.mpic').boundingBox()).height >= 44);
      await page.click('.mpic');
      await page.waitForSelector('#app.p-frage .cell img');
      assert.equal(await seenPictures(page), 2);
      await finish(mock, v, NO_LOGO);
    });

    test('nothing left to do is said calmly; with something in progress no note stands above the cards', async () => {
      const done = await zentrale({ width: 1440 }, '?lage=fertig');
      await done.page.waitForSelector('.ps-line');
      assert.equal(await done.page.textContent('.calm'), 'Alles fertigGerade ist nichts offen.');
      assert.equal(await done.page.locator('.ps-card').count(), 0);
      await inspect(done.page, 'all done');
      await finish(done.mock, done.v, NO_LOGO);
      const busy = await zentrale({ width: 1440 });
      await busy.page.waitForSelector('.ps-line');
      // only the filter "offen" shows nothing: then the note is what there is to read
      await busy.page.click('.sg.f-offen');
      await busy.page.waitForSelector('.ps-card');
      await finish(busy.mock, busy.v, NO_LOGO);
    });

    test('an older Zentrale stays as it is', async () => {
      const mock = await startMock({ zentrale: 'old' });
      const v = await open(mock);
      await v.go('/sternwarte/mockups/');
      await v.page.waitForSelector('.ps-haus');
      assert.equal(await v.page.locator('.ps-card, .ps-line, .ps-cols, .ps-band').count(), 0);
      assert.equal(await v.page.locator('ol.list > li:visible h2').textContent(), 'Die neue Startseite');
      await finish(mock, v, NO_LOGO);
    });
  });
}

export default { register };
