// The states and kinds on the pages below the overview: the tiles of a project's page, the roadmap and security page and
// the Mockup-Zentrale. Number fields that filter, their colours, finished mockups as tiles and the head of those pages.
// All names are invented. Runs as part of check.mjs, which hands over its helpers.
import { sampleProjects, sampleRoadmap, sampleSecurity, brands, checked, finding, securityOf } from './mock.mjs';

const point = (nummer, stand, datum, extra) => ({ nummer, stand, datum, titel: 'Schritt ' + nummer, phase: 'Phase ' + nummer.split('.')[0] + ': Ein Abschnitt', mehr: 'Was zu Schritt ' + nummer + ' gehört.', ...extra });
/** Finished steps out of order: two of one day, one without any date. */
const road = () => ({ gekuerzt: false, zahlen: { alle: 7, offen: 1, arbeit: 1, fertig: 5 }, punkte: [
  point('1.2', 'fertig', '2026-12-01'), point('2.9', 'fertig', '2026-12-05'), point('2.10', 'fertig', '2026-12-05'), point('1.1', 'fertig', null),
  point('3.1', 'fertig', '2026-12-09'), point('4.1', 'offen', null), point('4.2', 'arbeit', null)] });
const ORDERED = ['3.1', '2.10', '2.9', '1.2', '1.1'];
/** One project with every kind of finding, one of them without a repair. */
const everyKind = () => securityOf({ Sternwarte: checked([
  finding('dringend', 'foto-kit'), finding('luecke', 'zip-lesen'), finding('ende', 'Node.js', { art: 'image', version: '20.11', ziel: '24', ende: '2026-04-30' }),
  finding('update', 'React'), finding('update', 'Vite'), finding('luecke', 'ohne', { ziel: null, meldungen: [{ ...finding('luecke', 'x').meldungen[0], behoben: null }] })]) });
const rgb = (text) => text.match(/[\d.]+/g).slice(0, 3).map(Number);
/** The colour family of a computed colour, by its hue; grey has next to none. */
function family(text) {
  let [r, g, b] = rgb(text);
  if (/color\(srgb/.test(text)) [r, g, b] = [r, g, b].map((v) => v * 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 45) return 'grey';
  const h = ((max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d) * 60 + 360) % 360;
  return h < 15 || h >= 340 ? 'red' : h < 40 ? 'orange' : h < 70 ? 'yellow' : h < 170 ? 'green' : h < 205 ? 'petrol' : h < 245 ? 'blue' : h < 300 ? 'violet' : 'pink';
}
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
    test('open and in progress have the large lines, finished the small ones', async () => {
      const { mock, v, page } = await start({ road: road() }, '/sternwarte/', { width: 1440 });
      for (const kind of ['mockups', 'roadmap']) {
        const tile = page.locator('.area-' + kind);
        await tile.locator('.tlist.small').waitFor();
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

    for (const [w, mode] of [[360, 'light'], [1080, 'dark'], [1440, 'light'], [1920, 'dark']]) {
      test(`all fields of a row have the same size, ${w} px ${mode}`, async () => {
        const { mock, v, page } = await start({ road: road(), security: everyKind() }, '/sternwarte/', { width: w, mode });
        await page.locator('.area-roadmap .tlist').first().waitFor();
        for (const [kind, count] of [['sicherheit', 5], ['mockups', 3], ['roadmap', 3], ['changelog', 2]]) {
          const all = await page.locator('.area-' + kind + ' .fld').evaluateAll((els) => els.map((e) => {
            const r = e.getBoundingClientRect(), b = getComputedStyle(e.querySelector('b')), wd = getComputedStyle(e.querySelector('.wd'));
            return { x: r.x, y: r.y, w: r.width, h: r.height, number: b.fontSize, word: wd.fontSize + ' ' + wd.fontWeight, cut: e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight };
          }));
          const label = `${kind} ${w}`;
          assert.equal(all.length, count, label);
          for (const x of all) {
            assert.ok(Math.abs(x.w - all[0].w) <= 1 && Math.abs(x.h - all[0].h) <= 1, label + ': sizes differ ' + JSON.stringify(all));
            assert.ok(x.h >= 48 && !x.cut, label + ' ' + JSON.stringify(x));
            assert.deepEqual([x.number, x.word], [all[0].number, all[0].word], label);
          }
          // one row where there is room, else rows of two or three, never one by one
          const rows = new Set(all.map((x) => Math.round(x.y))).size;
          assert.ok(rows <= Math.ceil(count / 2), label + ': ' + rows + ' rows');
        }
        await inspect(page, `fields ${w} ${mode}`); await shot(page, `fields-${w}-${mode}`);
        await finish(mock, v);
      });
    }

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
      assert.equal(await size(tile.locator('.nc.s-r b')), 28);
      assert.equal(await tile.locator('.nc.s-o.null').count(), 1, 'nothing open recedes');
      assert.equal(await tile.locator('.alldone').count(), 1);
      await finish(mock, v);
    });
  });

  describe('number fields as filters', { concurrency: 8 }, () => {
    const listed = (page, kind) => page.locator('.area-' + kind + ' .tbox .ti .tx:visible').allTextContents();
    const pressed = (scope) => scope.locator('[aria-pressed="true"]').evaluateAll((els) => els.map((e) => e.dataset.value));
    const query = (page) => new URL(page.url()).search;

    test('a field shows its kind only, a second click all again; the address keeps it through reload and news', async () => {
      const { mock, v, page } = await start({ road: road() }, '/sternwarte/', { width: 1440 });
      const tile = page.locator('.area-roadmap');
      await tile.locator('.tlist.small').waitFor();
      const boxed = () => boxes(page, '.quad > .area, .quad .thead, .quad .tnum, .quad .fld');
      const before = await boxed(), all = await listed(page, 'roadmap');
      await tile.locator('.fld.s-o').click();
      assert.equal(query(page), '?roadmap=offen');
      assert.deepEqual(await pressed(tile), ['offen']);
      assert.equal((await listed(page, 'roadmap')).length, 1);
      assert.equal(await tile.locator('.tlist.small, .finh').count(), 0);
      assert.equal(await tile.locator('a.go').getAttribute('href'), '/sternwarte/roadmap/?zeige=offen');
      assert.deepEqual(await boxed(), before, 'nothing moves');
      await tile.locator('.fld.s-f').click();
      assert.equal(await tile.locator('.tlist.big').count(), 0, 'finished alone');
      assert.equal(await tile.locator('.tlist.small li').count(), 5);
      assert.equal(await size(tile.locator('.tlist.small .tx span').first()), 15);
      await inspect(page, 'filtered'); await shot(page, 'filtered-fertig');
      // a second tile keeps its own choice beside it
      await page.locator('.area-mockups .fld.s-b').click();
      assert.equal(query(page), '?roadmap=fertig&mockups=arbeit');
      assert.equal(await page.locator('.area-mockups a.go').getAttribute('href'), '/sternwarte/mockups/#/stand&s=bau');
      await page.reload();
      await page.locator('.area-roadmap .tlist.small').waitFor();
      assert.deepEqual(await pressed(page.locator('.area-roadmap')), ['fertig']);
      assert.deepEqual(await pressed(page.locator('.area-mockups')), ['arbeit']);
      mock.state.road = { ...road(), punkte: road().punkte.map((x) => (x.nummer === '1.1' ? { ...x, titel: 'Neu benannt' } : x)) };
      await refresh(page);
      await page.waitForFunction(() => /Neu benannt/.test(document.querySelector('.area-roadmap .tbox').textContent));
      assert.deepEqual(await pressed(page.locator('.area-roadmap')), ['fertig']);
      // by keyboard, and the focus stays on the field
      await page.focus('.area-roadmap .fld.s-f');
      await page.keyboard.press('Enter');
      assert.deepEqual(await pressed(page.locator('.area-roadmap')), []);
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-value')), 'fertig');
      assert.equal(query(page), '?mockups=arbeit');
      await page.keyboard.press('Space');
      assert.deepEqual(await pressed(page.locator('.area-roadmap')), ['fertig']);
      await page.keyboard.press('Space');
      await page.locator('.area-mockups .fld.s-b').click();
      assert.equal(query(page), '');
      assert.deepEqual(await listed(page, 'roadmap'), all.map((x) => x.replace('Schritt 1.1', 'Neu benannt')));
      await finish(mock, v);
    });

    test('a zero is no button, an unknown value is ignored and a kind that runs empty shows all again', async () => {
      const none = { ...road(), zahlen: { alle: 6, offen: 0, arbeit: 1, fertig: 5 }, punkte: road().punkte.filter((x) => x.stand !== 'offen') };
      const { mock, v, page } = await start({ road: road() }, '/sternwarte/?roadmap=quatsch&sicherheit=nichts', { width: 1440 });
      const tile = page.locator('.area-roadmap');
      await tile.locator('.tlist.small').waitFor();
      assert.deepEqual(await pressed(page), []);
      assert.equal((await listed(page, 'roadmap')).length, 7);
      await tile.locator('.fld.s-o').click();
      assert.deepEqual(await pressed(tile), ['offen']);
      mock.state.projects = sampleProjects().map((p) => (p.roadmap && p.ordner === 'Sternwarte' ? { ...p, roadmap: { ...p.roadmap, zahlen: none.zahlen } } : p));
      mock.state.road = none;
      await refresh(page);
      await page.waitForFunction(() => document.querySelector('.area-roadmap .fld.s-o').disabled);
      assert.deepEqual(await pressed(tile), []);
      assert.equal((await listed(page, 'roadmap')).length, 6);
      assert.equal(await tile.locator('.fld.s-o').getAttribute('aria-pressed'), 'false');
      assert.equal(await tile.locator('.fld.s-o').evaluate((e) => getComputedStyle(e).cursor), 'default');
      await finish(mock, v);
    });

    test('security: dringend, Lücken, Updates and those waiting; the copy buttons take the whole list whatever is shown', async () => {
      const catchCopies = () => { window.copied = []; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { window.copied.push(text); } } }); };
      const { mock, v, page } = await start({ security: everyKind() }, '/sternwarte/', { width: 1440, init: catchCopies });
      const tile = page.locator('.area-sicherheit');
      await tile.locator('.tlist').waitFor();
      assert.deepEqual(await tile.locator('.fld').evaluateAll((els) => els.map((e) => e.dataset.value)), ['dringend', 'luecke', 'ende', 'update', 'hersteller']);
      // the field says how many wait, so the head of the tile does not say it a second time
      assert.equal(await tile.locator('.thead .vn').count(), 0);
      const names = () => tile.locator('.tbox .tx .nam').allTextContents();
      const copied = async () => {
        await tile.locator('.copy-holes').click();
        await page.waitForFunction(() => window.copied.length);
        return page.evaluate(() => window.copied.pop());
      };
      const whole = await copied();
      for (const [kind, expected] of [['update', ['React', 'Vite']], ['dringend', ['foto-kit']], ['luecke', ['zip-lesen']], ['ende', ['Node.js']], ['hersteller', ['ohne']]]) {
        await tile.locator(`.fld[data-value="${kind}"]`).click();
        assert.deepEqual(await names(), expected, kind);
        assert.equal(query(page), '?sicherheit=' + kind);
        assert.equal(await tile.locator('a.go').getAttribute('href'), '/sternwarte/sicherheit/?zeige=' + kind);
      }
      assert.equal(await copied(), whole);
      await tile.locator('a.go').click();
      await ready(page);
      await page.waitForSelector('main .vendor');
      assert.deepEqual(await pressed(page.locator('.counts')), ['hersteller']);
      assert.equal(await page.locator('main .cards, main .ups:not(.vendor), main .lic').count(), 0);
      await page.locator('.counts .fld[data-value="update"]').click();
      assert.equal(query(page), '?zeige=update');
      assert.equal(await page.locator('main .ups:not(.vendor) .up').count(), 2);
      assert.equal(await page.locator('main .vendor, main .cards').count(), 0);
      await page.reload();
      await page.waitForSelector('main .ups');
      assert.deepEqual(await pressed(page.locator('.counts')), ['update']);
      await inspect(page, 'security filtered'); await shot(page, 'security-filtered');
      await page.locator('.counts .fld[data-value="update"]').click();
      assert.equal(query(page), '');
      assert.equal(await page.locator('main .cards .card').count(), 3);
      await finish(mock, v);
    });

    test('only waiting ones left: said calmly, and the field still shows them', async () => {
      const only = securityOf({ Sternwarte: checked([finding('luecke', 'ohne', { ziel: null, meldungen: [{ ...finding('luecke', 'x').meldungen[0], behoben: null }] })]) });
      const { mock, v, page } = await start({ security: only }, '/sternwarte/', { width: 1440 });
      const tile = page.locator('.area-sicherheit');
      await tile.locator('.tlist').waitFor();
      assert.match(await tile.locator('.tline').textContent(), /^Nichts für dich zu tun\./);
      assert.equal(await tile.locator('.fld[data-value="hersteller"] b').textContent(), '1');
      assert.equal(await tile.locator('.fld:not(:disabled)').count(), 1);
      await finish(mock, v);
    });

    test('the roadmap page: the fields filter instead of jumping', async () => {
      const { mock, v, page } = await start({ road: road() }, '/sternwarte/roadmap/', { width: 1440 });
      const row = page.locator('.rfields');
      assert.deepEqual(await row.locator('.fld').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width))).then((w) => new Set(w).size), 1);
      await row.locator('.fld[data-value="arbeit"]').click();
      assert.equal(query(page), '?zeige=arbeit');
      assert.deepEqual(await page.locator('.rg h2 span').allTextContents(), ['In Arbeit']);
      assert.equal(await page.locator('.fin').count(), 0);
      await row.locator('.fld[data-value="fertig"]').click();
      assert.equal(await page.locator('.rg').count(), 0);
      assert.equal(await page.locator('.fli').count(), 5);
      await page.locator('.fl').first().click();
      assert.match(query(page), /zeige=fertig/);
      await page.reload();
      await page.waitForSelector('.fm');
      assert.deepEqual(await pressed(row), ['fertig']);
      await inspect(page, 'roadmap filtered');
      await row.locator('.fld[data-value="fertig"]').click();
      assert.deepEqual(await page.locator('.rg h2 span').allTextContents(), ['Offen', 'In Arbeit']);
      assert.equal(await page.locator('.fin').count(), 1);
      await finish(mock, v);
    });
  });

  describe('colours of the states and kinds', { concurrency: 8 }, () => {
    for (const mode of ['light', 'dark']) {
      test(`open blue, urgent red, hole orange, update violet, waiting and zero grey, ${mode}`, async () => {
        const { mock, v, page } = await start({ road: road(), security: everyKind() }, '/sternwarte/', { width: 1440, mode });
        await page.locator('.area-roadmap .tlist').first().waitFor();
        const edge = (selector) => page.locator(selector).first().evaluate((e) => getComputedStyle(e, '::before').backgroundColor);
        const of = async (selector) => family(await edge(selector));
        assert.equal(await of('.area-roadmap .fld.s-o'), 'blue');
        assert.equal(await of('.area-mockups .fld.s-b'), 'yellow');
        assert.equal(await of('.area-roadmap .fld.s-f'), 'green');
        for (const [kind, colour] of [['dringend', 'red'], ['luecke', 'orange'], ['ende', 'petrol'], ['update', 'violet']]) {
          assert.equal(await of(`.area-sicherheit .fld.k-${kind}`), colour, kind);
          assert.equal(family(await page.locator(`.area-sicherheit .is.g-${kind} svg`).first().evaluate((e) => getComputedStyle(e).color)), colour, kind + ' label');
        }
        assert.equal(await of('.area-sicherheit .fld.k-wait'), 'grey');
        assert.equal(await of('.area-changelog .fld.s-o.null, .area-mockups .fld.null'), 'grey');
        await inspect(page, 'colours ' + mode);
        await finish(mock, v);
      });
    }
  });

  describe('the head of the pages below a project', { concurrency: 8 }, () => {
    const NO_LOGO = /404/;
    /** Every page below a project: where it is, and what names it. */
    const PAGES = [['roadmap/', 'Roadmap'], ['sicherheit/', 'Sicherheit'], ['changelog/', 'Changelog'], ['mockups/', 'Mockups']];
    const headOf = (page) => page.evaluate(() => {
      const box = (e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }; };
      const own = document.querySelector('.ps-way') || document.querySelector('.way.in');
      const [back, sep, title] = own.children;
      const bar = document.querySelector('header.top'), tools = bar.querySelector('.ps-tools, .tools');
      return { label: back.getAttribute('aria-label'), href: back.getAttribute('href'), links: own.querySelectorAll('a').length, title: title.textContent,
        pictures: back.querySelectorAll('img').length, titlePictures: title.querySelectorAll('img, .sign').length, weight: Number(getComputedStyle(title).fontWeight),
        size: parseFloat(getComputedStyle(title).fontSize), cut: title.scrollWidth > title.clientWidth + 1,
        back: box(back), sep: sep.getClientRects().length ? box(sep) : null, page: box(title), tools: box(tools), name: back.textContent };
    });

    for (const [marked, kinds] of [['logo and wordmark', { sternwarte: { logo: 'logo', wortmarke: 'word' } }], ['neither', {}]]) {
      test(`house, the project as one way back, then the page, with ${marked}`, async () => {
        const mock = await startMock({ ...brands(sampleProjects(), kinds), zentrale: 'stages' });
        for (const w of [360, 1000, 1280, 1440]) {
          const v = await open(mock, { width: w });
          for (const [at, name] of PAGES) {
            const label = `${at} ${w}`;
            await v.go('/sternwarte/' + at);
            await v.page.waitForSelector(at === 'mockups/' ? '.ps-haus' : '.way.in');
            if (kinds.sternwarte) await v.page.waitForFunction(() => document.querySelectorAll('.ps-project img, .whose img').length === 2).catch(async () => { throw new Error(label + ': ' + await v.page.evaluate(() => (document.querySelector('.ps-project, .whose') || document.body).outerHTML.slice(0, 600)) + ' ' + v.problems.join(' | ')); });
            const h = await headOf(v.page);
            assert.deepEqual([h.label, h.href, h.links, h.title, h.titlePictures], ['Zurück zu Sternwarte', '/sternwarte/', 1, name, 0], label);
            assert.equal(h.pictures, kinds.sternwarte ? 2 : 0, label);
            assert.ok(h.weight >= 500 && h.weight <= 600 && h.size <= 19 && !h.cut, label + ' ' + JSON.stringify(h));
            assert.ok(h.back.bottom <= 57 && h.page.bottom <= 57, label + ': outside the first line');
            assert.ok(h.page.right <= h.tools.left + 1 && h.back.right <= h.tools.left + 1, label + ': under the buttons');
            if (w >= 600) {
              assert.ok(h.back.right <= h.sep.left + 1 && h.sep.right <= h.page.left + 1, label + ': order');
              assert.ok(Math.abs((h.back.top + h.back.bottom) - (h.page.top + h.page.bottom)) <= 4, label + ': one line');
            }
          }
          await v.done();
        }
        await mock.close();
      });
    }

    test('a long name without a logo is shortened, never the page name, and nothing overlaps', async () => {
      const long = 'Bergblick-Verwaltungsportal';
      const { mock, v, page } = await start({}, `/bergblick-verwaltungsportal/roadmap/`, { width: 360 });
      await page.waitForSelector('.way.in');
      const h = await headOf(page);
      assert.equal(h.label, 'Zurück zu ' + long);
      assert.ok(!h.cut && h.title === 'Roadmap' && h.back.width > 90, JSON.stringify(h));
      assert.ok(h.back.right <= h.tools.left + 1 && h.page.right <= h.tools.left + 1, JSON.stringify(h));
      // the one place where a name may be cut; the whole of it stays on the link
      assert.equal(await page.getAttribute('.whose', 'title'), 'Zurück zu ' + long);
      assert.equal(await page.$eval('.whose .nm', (e) => getComputedStyle(e).textOverflow), 'ellipsis');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      await page.click('.whose');
      await ready(page);
      assert.equal(new URL(page.url()).pathname, '/bergblick-verwaltungsportal/');
      await finish(mock, v, NO_LOGO);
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

    for (const [w, mode, perRow] of [[360, 'light', 1], [1080, 'dark', 2], [1440, 'light', 3], [1920, 'dark', 4]]) {
      test(`tiles without a picture, finished ones too, ${w} px ${mode}`, async () => {
        const { mock, v, page } = await zentrale({ width: w, mode });
        await page.waitForSelector('.ps-card.s-fertig');
        assert.equal(await seenPictures(page), 0);
        assert.deepEqual(await page.locator('.ps-band b').allTextContents(), ['Offen', 'In Arbeit', 'Fertig', 'Fertig', 'Fertig', 'Fertig']);
        assert.deepEqual(await page.locator('.ps-card .tn b').allTextContents(), [6, 5, 4, 3, 2, 1].map((n) => 'Mockup ' + n));
        for (const card of await page.locator('.ps-card').all()) {
          assert.ok(await size(card.locator('.tn b')) > await size(card.locator('.th')), 'which mockup it is stands out');
          // as high as its content: the state, then at once the text, no empty place of a picture
          const at = await card.locator('.tc').boundingBox(), band = await card.locator('.ps-band').boundingBox();
          assert.ok(Math.abs(at.y - (band.y + band.height)) <= 1, 'something between the state and the text');
          assert.ok(await size(card.locator('.th')) >= 19);
        }
        const done = page.locator('.ps-card.s-fertig');
        assert.deepEqual(await page.locator('.tile[data-topic="drei"]').evaluate((e) => ['.ps-about', '.tx span', '.td'].map((s) => e.querySelector(s).getClientRects().length > 0 && e.querySelector(s).textContent)),
          ['Wie das Programm heißen soll.', 'Der zweite Vorschlag, so wie er ist.', '2026-12-27']);
        assert.equal(await page.textContent('.tile[data-topic="fuenf"] .ps-band span'), 'verworfen');
        const places = await done.evaluateAll((els) => els.map((e) => {
          const r = e.getBoundingClientRect(), foot = e.querySelector('.tf').getBoundingClientRect();
          return { x: Math.round(r.x), y: Math.round(r.y), bottom: Math.round(r.bottom), foot: Math.round(foot.bottom) };
        }));
        assert.equal(new Set(places.map((p) => p.x)).size, perRow, 'finished per row');
        // tiles of a row end together and their date stands at the bottom
        for (const p of places) for (const q of places) if (p.y === q.y) assert.deepEqual([p.bottom, p.foot], [q.bottom, q.foot]);
        assert.equal(await page.textContent('.tile.s-offen .ps-date'), '30. Dezember 2026');
        assert.equal(await page.textContent('.tile.s-bau .ps-go'), 'Öffnen');
        assert.equal(await page.locator('.ps-line, .ps-col, .ps-more').count(), 0);

        // the four entries of the filter look the same; only the line marks the chosen one
        const entries = () => page.$$eval('#app .top .seg .sg', (els) => els.map((e) => {
          const s = getComputedStyle(e), b = getComputedStyle(e.querySelector('b'));
          return { look: [s.fontSize, s.fontWeight, s.paddingLeft, s.paddingRight, s.backgroundColor, b.fontSize, b.fontWeight, String(e.getBoundingClientRect().height), e.querySelectorAll('i').length].join(), line: s.boxShadow + getComputedStyle(e, '::after').content + s.borderBottomColor + s.borderBottomWidth, on: e.classList.contains('on') };
        }));
        const all = await entries();
        assert.equal(all.length, 4);
        assert.deepEqual([...new Set(all.map((x) => x.look))], [all[0].look], 'filter entries');
        assert.equal(new Set(all.filter((x) => !x.on).map((x) => x.line)).size, 1);
        await inspect(page, `stages ${w} ${mode}`); await shot(page, `zentrale-stages-${w}-${mode}`);
        await finish(mock, v, NO_LOGO);
      });
    }

    test('a finished tile opens its mockup, by keyboard too, and back returns to the tiles', async () => {
      const { mock, v, page } = await zentrale({ width: 1440 });
      await page.waitForSelector('.ps-card.s-fertig');
      await page.click('.tile[data-topic="drei"] .ps-about');
      await page.waitForSelector('#app.p-mockup .mhead');
      assert.equal(new URL(page.url()).hash, '#drei');
      await page.goBack();
      await page.waitForSelector('#app.p-dash .ps-card.s-fertig');
      await page.focus('.tile[data-topic="vier"] > a');
      await page.keyboard.press('Enter');
      await page.waitForSelector('#app.p-mockup .mhead');
      assert.equal(new URL(page.url()).hash, '#vier');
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
      await done.page.waitForSelector('.ps-card');
      assert.equal(await done.page.textContent('.calm'), 'Alles fertigGerade ist nichts offen.');
      assert.equal(await done.page.locator('.ps-card:not(.s-fertig)').count(), 0);
      await inspect(done.page, 'all done');
      await finish(done.mock, done.v, NO_LOGO);
      const busy = await zentrale({ width: 1440 });
      await busy.page.waitForSelector('.ps-card');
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
      assert.equal(await v.page.locator('.ps-card, .ps-band').count(), 0);
      assert.equal(await v.page.locator('ol.list > li:visible h2').textContent(), 'Die neue Startseite');
      await finish(mock, v, NO_LOGO);
    });
  });
}

export default { register };
