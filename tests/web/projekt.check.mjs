// The page of a project: four equal tiles in two rows, their numbers, their lists and how they behave with nothing,
// one entry and very many. All names are invented. Runs as part of check.mjs, which hands over its helpers.
import { sampleProjects, sampleRoadmap, sampleSecurity, urgentSecurity, securityOf, mockupPoints, finding, checked } from './mock.mjs';

const KINDS = ['sicherheit', 'mockups', 'changelog', 'roadmap'];
const LONG = 'Ein sehr langer Titel, der in einer Kachel über mehrere Zeilen läuft und trotzdem weder abschneidet noch etwas verschiebt';
const WORD = 'Zusammengesetzteswortohnejedetrennstellediezubreitwäre'.repeat(2);

/** Zeitwerk with `n` entries in every list. */
function filled(n) {
  const open = Math.ceil(n / 2), build = n - open;
  const points = mockupPoints(open, build).map((x, i) => (i % 3 ? x : { ...x, name: i ? LONG : WORD }));
  const projects = sampleProjects().map((p) => (p.ordner !== 'Zeitwerk' ? p
    : { ...p, mockups: { zahlen: { alle: n + 5, offen: open, bau: build, fertig: 5, namen: [], punkte: points }, bild: null } }));
  const punkte = Array.from({ length: n }, (x, i) => ({ nummer: '3.' + (i + 1), stand: i % 2 ? 'arbeit' : 'offen', titel: i % 3 ? 'Schritt ' + (i + 1) : i ? LONG : WORD, phase: null, mehr: null, datum: null }));
  const road = { zahlen: { alle: n + 1, offen: Math.ceil(n / 2), arbeit: Math.floor(n / 2), fertig: 1 }, punkte: [...punkte, { nummer: '1.1', stand: 'fertig', titel: 'Erledigt', phase: null, mehr: null, datum: null }], gekuerzt: false };
  const security = sampleSecurity();
  security.projekte.Zeitwerk = checked(Array.from({ length: n }, (x, i) => finding(i % 2 ? 'luecke' : 'dringend', 'paket-' + String(i + 1).padStart(2, '0') + (i % 3 ? '' : '-mit-einem-sehr-langen-namen-der-umbricht'))));
  return { projects, road, security };
}

function register({ describe, test, assert, open, startMock, ready, refresh, boxes, inspect, shot }) {
  const finish = async (mock, v) => {
    assert.deepEqual(v.problems, []);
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
  /** Kind, place and size of the four tiles, in page order. */
  const tiles = (page) => page.$$eval('.quad > .area', (els) => els.map((e) => {
    const r = e.getBoundingClientRect();
    return { kind: e.getAttribute('data-k'), x: Math.round(r.x), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height) };
  }));
  const tall = (page) => page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  const tile = (page, kind) => page.locator('.quad > .area-' + kind);
  const numbers = async (page, kind) => (await tile(page, kind).locator('.nc').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
  const scroller = (page, kind) => tile(page, kind).locator('.tscroll').evaluate((e) => ({ scrolls: e.scrollHeight - e.clientHeight, at: e.scrollTop,
    tab: e.getAttribute('tabindex'), role: e.getAttribute('role'), label: e.getAttribute('aria-label'), more: e.parentElement.className }));

  describe('the page of a project: four tiles', { concurrency: 8 }, () => {
    for (const [width, height] of [[390, 844], [768, 1024], [1080, 800], [1440, 900], [1920, 1080]]) {
      for (const mode of ['light', 'dark']) {
        test(`${width} px ${mode}: order, grid, numbers and no bar`, async () => {
          const { mock, v, page } = await start({ security: urgentSecurity() }, '/zeitwerk/', { width, height, mode });
          const label = width + ' ' + mode;
          const at = await tiles(page);
          assert.deepEqual(at.map((t) => t.kind), KINDS, label);
          if (width >= 900) {
            assert.deepEqual([at[0].y, at[0].x, at[2].y], [at[1].y, at[2].x, at[3].y], label + ': not two by two');
            assert.ok(at[1].x > at[0].x && at[2].y > at[0].y && at[1].x === at[3].x, label);
            assert.equal(new Set(at.map((t) => t.w + 'x' + t.h)).size, 1, label + ': tiles differ in size ' + JSON.stringify(at));
          } else {
            assert.equal(new Set(at.map((t) => t.x + ' ' + t.w)).size, 1, label + ': not one column');
            assert.ok(at.every((t, i) => !i || t.y > at[i - 1].y), label + ': order in one column');
            // nothing scrolls inside a tile
            assert.deepEqual(await page.$$eval('.tscroll', (els) => els.map((e) => [e.scrollHeight - e.clientHeight, e.getAttribute('tabindex')])), await page.$$eval('.tscroll', (els) => els.map(() => [0, '-1'])), label);
          }
          // the four fit a desktop window
          if (width >= 1440) assert.ok(await tall(page) <= 0, label + ': the page scrolls by ' + (await tall(page)));
          assert.equal(await page.locator('main :is(.bars, .shares)').count(), 0, label + ': a bar is left');
          assert.equal(await page.locator('.quad .tnum').count(), 4, label);
          assert.equal(await page.locator('.quad img:not(.brand img)').count(), 0, label + ': a picture');
          assert.deepEqual(await numbers(page, 'mockups'), ['11 offen', '24 in Arbeit', '85 fertig']);
          assert.deepEqual(await numbers(page, 'changelog'), ['0 offen', '3 fertig']);
          // two cards fill the row as three do: no hole between them
          const pair = (await boxes(page, '.area-changelog .nc')).map((b) => b.split(',').map(Number)); // x, y, width, height
          assert.ok(pair[1][0] - (pair[0][0] + pair[0][2]) < 10, label + ': a gap between the changelog cards');
          assert.deepEqual(await numbers(page, 'roadmap'), ['1111 offen', '88 in Arbeit', '51 fertig']);
          assert.deepEqual(await numbers(page, 'sicherheit'), ['1 dringend', '0 Lücken', '0 Support', '1 Update']);
          assert.equal(await tile(page, 'changelog').locator('.peek li').count(), 2);
          await inspect(page, label + ' tiles'); await shot(page, `tiles-${width}-${mode}`);
          await finish(mock, v);
        });
      }
    }

    test('the display chosen for the overview does not reach this page', async () => {
      for (const display of ['ring', 'balken']) {
        const { mock, v, page } = await start({}, '/?zahlen=' + display);
        await v.go('/sternwarte/');
        await ready(page);
        assert.equal(await page.locator('main :is(.ringview, .bars, .shares)').count(), 0, display);
        assert.equal(await page.locator('.quad .tnum .ncs').count(), 4, display);
        await finish(mock, v);
      }
    });

    test('mockups and roadmap: titles with their state, the order and where they lead', async () => {
      const road = sampleRoadmap(2);
      road.punkte = [...road.punkte].reverse();
      const { mock, v, page } = await start({ road }, '/sternwarte/');
      const mock_ = tile(page, 'mockups');
      assert.deepEqual(await mock_.locator('.tlist .is').allTextContents(), ['offen', ...Array(6).fill('in Arbeit')]);
      assert.deepEqual(await mock_.locator('.tlist a').evaluateAll((els) => els.slice(0, 4).map((e) => e.getAttribute('href'))),
        ['/sternwarte/mockups/#thema-1', '/sternwarte/mockups/#thema-2', '/sternwarte/mockups/#thema-3', '/sternwarte/mockups/']);
      assert.deepEqual(await mock_.locator('.tlist small').allTextContents(), ['Mockup 1', 'Mockup 2', 'Mockup 3', 'Mockup 5', 'Mockup 6', 'Mockup 7']);
      // the steps in the works come first, whatever the order of the file
      const steps = tile(page, 'roadmap');
      assert.deepEqual(await steps.locator('.tlist .tx b').allTextContents(), ['2.1', '2.3', '2.2']);
      assert.deepEqual(await steps.locator('.tlist .is').allTextContents(), ['in Arbeit', 'offen', 'offen']);
      // a free spot inside a list leads to the page of its tile, the heading does too
      await steps.locator('.tlist .tx').first().click();
      await ready(page);
      assert.equal(new URL(page.url()).pathname, '/sternwarte/roadmap/');
      await page.goBack();
      await ready(page);
      await tile(page, 'mockups').locator('.tlist a').first().click();
      await page.waitForSelector('#stub');
      assert.equal(new URL(page.url()).pathname + new URL(page.url()).hash, '/sternwarte/mockups/#thema-1');
      await finish(mock, v);
    });

    for (const [n, mode] of [[0, 'light'], [1, 'dark'], [40, 'light'], [40, 'dark']]) {
      test(`${n} entries, ${mode}: equal tiles, lists scroll inside them`, async () => {
        for (const [width, height] of [[1440, 900], [1920, 1080], [1080, 800]]) {
          const { mock, v, page } = await start(filled(n), '/zeitwerk/', { width, height, mode });
          const label = `${n} entries ${width} ${mode}`;
          const at = await tiles(page);
          assert.equal(new Set(at.map((t) => t.w + 'x' + t.h)).size, 1, label + ': tiles differ in size');
          if (width >= 1440) assert.ok(await tall(page) <= 0, label + ': the page scrolls');
          await inspect(page, label); await shot(page, `tiles-${n}-${width}-${mode}`);
          for (const kind of ['sicherheit', 'mockups', 'roadmap']) {
            const rows = await tile(page, kind).locator('.tlist li').count();
            assert.equal(rows, n, label + ' ' + kind);
            if (!n) assert.equal(await tile(page, kind).locator('.tscroll').count(), 0, label);
          }
          if (n === 0) {
            assert.equal(await tile(page, 'mockups').locator('.tline').textContent(), 'Nichts ist offen oder in Arbeit.');
            assert.equal(await tile(page, 'roadmap').locator('.tline').textContent(), 'Nichts ist offen oder in Arbeit.');
          }
          if (n === 40) {
            const head = () => boxes(page, '.quad .thead, .quad .tnum, .quad .area');
            const still = await head();
            for (const kind of ['sicherheit', 'mockups', 'roadmap']) {
              const s = await scroller(page, kind);
              assert.ok(s.scrolls > 100, label + ' ' + kind + ': does not scroll');
              assert.deepEqual([s.tab, s.role, s.label !== '', s.more], ['0', 'region', true, 'tbox more-down'], label + ' ' + kind);
              await tile(page, kind).locator('.tscroll').focus();
              await page.keyboard.press('End');
              await page.waitForFunction((k) => document.querySelector('.area-' + k + ' .tbox').className === 'tbox more-up', kind);
            }
            assert.deepEqual(await head(), still, label + ': numbers or tiles moved while scrolling');
            // the own scrollbar lies over the list and takes no room
            assert.ok(await page.locator('.thumb:not(.none)').count() >= 3, label + ': no scrollbar');
            // a refresh keeps the place
            const before = (await scroller(page, 'mockups')).at;
            await refresh(page);
            await page.waitForTimeout(200);
            assert.equal((await scroller(page, 'mockups')).at, before, label);
          }
          await finish(mock, v);
        }
      });
    }

    test('at the end of a list the wheel goes on to the page', async () => {
      const { mock, v, page } = await start(filled(40), '/zeitwerk/', { width: 1440, height: 560 });
      const box = await tile(page, 'mockups').locator('.tscroll').boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + 20);
      await tile(page, 'mockups').locator('.tscroll').evaluate((e) => { e.scrollTop = e.scrollHeight; });
      await page.mouse.wheel(0, 400);
      await page.waitForFunction(() => scrollY > 0);
      await finish(mock, v);
    });

    test('on a phone a long list ends in a link to its page', async () => {
      const { mock, v, page } = await start(filled(40), '/zeitwerk/', { width: 390, height: 844 });
      for (const [kind, limit, to] of [['sicherheit', 5, 'sicherheit'], ['mockups', 5, 'mockups'], ['roadmap', 6, 'roadmap']]) {
        assert.equal(await tile(page, kind).locator('.tlist li:visible').count(), limit, kind);
        const all = tile(page, kind).locator('a.alle');
        assert.deepEqual([await all.textContent(), await all.getAttribute('href')], ['Alle 40 anzeigen', '/zeitwerk/' + to + '/']);
      }
      await inspect(page, 'phone 40'); await shot(page, 'tiles-40-390');
      await finish(mock, v);
      const one = await start(filled(1), '/zeitwerk/', { width: 390, height: 844 });
      assert.equal(await one.page.locator('a.alle').count(), 0);
      await finish(one.mock, one.v);
    });

    test('nothing jumps while the roadmap and the check are still on their way', async () => {
      const { mock, v, page } = await start({ roadDelay: 1500, secFail: 'hang' }, '/sternwarte/', { width: 1440 });
      assert.equal(await tile(page, 'roadmap').locator('.tline').textContent(), 'Die Punkte werden gelesen.');
      const frame = () => boxes(page, '.quad > .area, .quad .thead, .quad .tnum');
      const still = await frame();
      await page.waitForSelector('.area-roadmap .tlist');
      mock.state.secFail = null;
      await refresh(page);
      // the hanging request is given up after some seconds and asked again
      await page.waitForSelector('.area-sicherheit .nc.k-dringend', { timeout: 30000 });
      assert.deepEqual(await frame(), still);
      await v.done();
      await mock.close();
    });

    test('a project with nothing: the minus sign, calm words, no link to nowhere', async () => {
      const bare = sampleProjects().map((p) => (p.ordner !== 'Nordlicht' ? p : { ...p, mockups: null, changelog: null, roadmap: null }));
      const { mock, v, page } = await start({ projects: bare, security: securityOf({ Nordlicht: checked([], { stand: 'nichts', geprueft: null }) }) }, '/nordlicht/');
      assert.deepEqual(await page.locator('.quad .lead b').allTextContents(), ['–', '–', '–', '–']);
      assert.equal(await page.locator('.quad a').count(), 0);
      assert.equal(new Set((await tiles(page)).map((t) => t.w + 'x' + t.h)).size, 1);
      await inspect(page, 'empty project'); await shot(page, 'tiles-empty');
      await finish(mock, v);
    });

    test('a failed or old check never reads as fine, red is only for urgent', async () => {
      for (const [extra, says] of [[{ stand: 'fehler', fehler: 'Das Image fehlt.' }, /gescheitert/], [{ alt: true, geprueft: new Date(Date.now() - 6 * 86400000).toISOString() }, /veraltet/]]) {
        const { mock, v, page } = await start({ security: securityOf({ Sternwarte: checked([], extra) }) }, '/sternwarte/', { width: 1440 });
        const card = tile(page, 'sicherheit');
        assert.match(await card.locator('.tline').textContent(), says);
        assert.doesNotMatch(await card.textContent(), /Alles gut|Nichts zu tun/);
        assert.equal(await card.locator('.is.g-dringend').count(), 0);
        await inspect(page, 'doubtful check'); 
        await finish(mock, v);
      }
    });
  });
}

export default { register };
