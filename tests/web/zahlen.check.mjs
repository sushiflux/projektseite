// The numbers of the overview as bar (default), as small cards or as a ring: the switch, the choice in the address and
// in the browser, the same numbers in every display, nothing moving, and a failed or old check never looking good.
import { ago, checked, finding, sampleAccount, sampleProjects, sampleSecurity, urgentSecurity } from './mock.mjs';

const VIEWS = ['zeilen', 'kacheln', 'wichtig'];
const DISPLAYS = ['balken', 'ziffern', 'ring'];
// what must stay where it is when the display changes: the line above, the headings, every tile, name and row
const STILL = '.lib, .stage, .waitline, .controls, .controls .seg, .sortbtn, .rowhead, .grp, .tiles .tile, .tiles .name, .tiles .zl';

/**
 * The states that need the most room or a mark of their own: a failed check with urgent findings, one that never
 * succeeded, lists to confirm at the PC, a partly unchecked result, and optionally a check that is running.
 */
function hardStates(running) {
  const security = urgentSecurity();
  const gaps = { luecken_im_blick: ['Ein Teil ist nicht geprüft.'] };
  security.projekte['Müller'] = { ...security.projekte.Apfelkiste, stand: 'fehler', fehler: 'Die Prüfung ist gescheitert.' };
  security.projekte.Nordlicht = { ...checked([]), stand: 'fehler', geprueft: null, fehler: 'Die Prüfung ist gescheitert.' };
  security.projekte['Bergblick-Verwaltungsportal'] = checked([finding('update', 'React')], gaps);
  security.projekte.Sternwarte = checked([], gaps);
  if (running) security.pruefer = 'laeuft';
  const herkunft = {}, open = {};
  for (const slug of ['apfelkiste', 'müller', 'nordlicht', 'zeitwerk']) {
    herkunft[slug] = { quelle: 'pc', stand: ago(0.1), geprueft: ago(0.02), fehler: null };
    open[slug] = { kanal: 'nightly', zeilen: ['a'] };
  }
  // lists to confirm at the PC exist only where a server collects the projects, and that one has a sign-in
  return { security, herkunft, open, konto: sampleAccount() };
}

/** Everything that is cut, leaves its area or lies on something else. Runs in the page. */
function collisions() {
  const out = [];
  const seen = (e) => {
    if (!e.getClientRects().length) return false;
    for (let x = e; x && x !== document.body; x = x.parentElement) {
      const s = getComputedStyle(x);
      if (s.visibility === 'hidden' || s.opacity === '0' || s.clipPath !== 'none') return false;
    }
    return true;
  };
  const texts = (e) => {
    const list = [];
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.textContent.trim() || !seen(n.parentElement)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.width > 1) list.push({ r, t: n.textContent.trim(), e: n.parentElement });
    }
    return list;
  };
  const meet = (a, b, x, y) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > x && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > y;
  for (const row of document.querySelectorAll('.ovbody .zl')) {
    const where = row.closest('.tiles').className.replace('tiles ', '') + ' ' + row.closest('.tile').querySelector('.nm').textContent + ' ' + row.dataset.row;
    const area = row.getBoundingClientRect();
    const drawn = [...row.querySelectorAll('.nc, .phr, .ring')].filter(seen);
    // a box that hides what does not fit must hold all of it
    for (const box of row.querySelectorAll('.nc, .says')) {
      if (!seen(box)) continue;
      const own = box.getBoundingClientRect(), hides = getComputedStyle(box).overflowX !== 'visible';
      for (const { r, t } of hides || box.matches('.nc') ? texts(box) : []) {
        // the box of the letters is higher than the line they stand on: a quarter of it may reach beyond
        const air = Math.max(4, r.height / 4);
        if (r.left < own.left - 1 || r.right > own.right + 1 || r.top < own.top - air || r.bottom > own.bottom + air) out.push('cut: ' + where + ' "' + t + '"');
      }
    }
    for (const d of drawn) {
      const r = d.getBoundingClientRect();
      if (r.left < area.left - 1 || r.right > area.right + 1 || r.top < area.top - 5 || r.bottom > area.bottom + 5) out.push('leaves its area: ' + where + ' "' + d.textContent + '"');
      for (const text of texts(d)) if (text.r.left < area.left - 1 || text.r.right > area.right + 1) out.push('words leave the area: ' + where + ' "' + text.t + '"');
    }
    // names, notes and words without numbers stay clear of what is drawn, and of each other
    const words = [...row.querySelectorAll('.zt b, .zt small, .nothing, .minus')].flatMap(texts);
    for (const word of words) {
      for (const d of drawn) if (meet(word.r, d.getBoundingClientRect(), 2, 4)) out.push('covered: ' + where + ' "' + word.t + '" by "' + d.textContent + '"');
    }
    words.forEach((a, i) => words.slice(i + 1).forEach((b) => { if (a.e !== b.e && meet(a.r, b.r, 2, 5)) out.push('words on words: ' + where + ' "' + a.t + '" / "' + b.t + '"'); }));
    // a number and the word below it stand close; more than that is one on the other
    const said = drawn.filter((d) => d.matches('.phr, .nc')).flatMap(texts);
    said.forEach((a, i) => said.slice(i + 1).forEach((b) => {
      if (a.e !== b.e && meet(a.r, b.r, 2, Math.min(a.r.height, b.r.height) * 0.45)) out.push('words on words: ' + where + ' "' + a.t + '" / "' + b.t + '"');
    }));
  }
  return [...new Set(out)];
}

function register({ describe, test, assert, open, startMock, ready, boxes, inspect, shot }) {
  async function start(mock, path = '/?ansicht=zeilen', options) {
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
  const query = (page) => page.evaluate(() => location.search);
  const current = (page) => page.locator('.anzeige a[aria-current]').getAttribute('data-k');
  const choose = (page, nav, value) => page.click('.' + nav + ' a[data-k="' + value + '"]');
  /** What is drawn over the bar, and whether the bar and its words are seen. */
  const drawn = (page) => page.evaluate(() => {
    const seen = (selector, test) => [...new Set([...document.querySelectorAll('.ovbody ' + selector)].map((e) => test(getComputedStyle(e))))];
    return { cards: document.querySelectorAll('.ncs').length > 0, rings: document.querySelectorAll('.ringview').length > 0,
      bars: seen('.bars>.shares', (s) => s.visibility).join(), words: seen('.bars>.words', (s) => s.opacity).join() };
  });
  const LOOK = {
    balken: { cards: false, rings: false, bars: 'visible', words: '1' },
    ziffern: { cards: true, rings: false, bars: 'hidden', words: '0' },
    ring: { cards: false, rings: true, bars: 'hidden', words: '0' },
  };
  /** One area of one project, by the name on the tile. */
  const area = (page, name, row) => page.locator('.tiles .tile').filter({ has: page.locator('.nm', { hasText: name }) }).locator('[data-row=' + row + ']');
  const cardsOf = (locator) => locator.locator('.nc').evaluateAll((els) => els.map((e) => {
    const seen = (x) => (getComputedStyle(x).display === 'none' ? '' : x.children.length ? [...x.children].map(seen).join('') : x.textContent);
    return { cls: e.className, text: [...e.querySelectorAll('b, .wd, .more')].map(seen).join('|') };
  }));
  const ringOf = (locator) => locator.evaluate((row) => ({
    center: row.querySelector('.rc').textContent, sign: row.querySelector('.rc svg')?.getAttribute('class') || '',
    // tone, number and word of every phrase, the long wording where there are two
    says: [...row.querySelectorAll('.phr')].map((e) => {
      const number = e.querySelector('b')?.textContent || '';
      return e.className.replace('phr', '').trim() + ':' + number + ':' + (e.querySelector('.long')?.textContent ?? e.textContent.slice(number.length).trim());
    }),
    arcs: [...row.querySelectorAll('.arc')].map((e) => e.getAttribute('class').replace('arc ', '')),
    track: row.querySelector('.track')?.getAttribute('class').replace('track ', '') || '',
  }));

  describe('overview: the numbers as bar, cards or ring', { concurrency: 8 }, () => {
    test('bar is the default: nothing is drawn over it and the address stays bare', async () => {
      const mock = await startMock();
      const v = await start(mock);
      const { page } = v;
      assert.deepEqual(await page.locator('.anzeige a').allTextContents(), ['Balken', 'Ziffern', 'Ring']);
      assert.equal(await page.getAttribute('.anzeige', 'aria-label'), 'Zahlen als');
      for (const ansicht of VIEWS) {
        await choose(page, 'views', ansicht);
        assert.equal(await current(page), 'balken');
        assert.deepEqual(await drawn(page), LOOK.balken, ansicht);
        assert.equal(await page.locator('.cardkey, .key, .numtip').count(), 0, ansicht);
      }
      await choose(page, 'views', 'zeilen');
      assert.equal(await query(page), '?ansicht=zeilen');
      await finish(mock, v);
    });

    test('switching: address, back button, remembered, and the focus stays on the choice', async () => {
      const mock = await startMock();
      const v = await start(mock);
      const { page } = v;
      await choose(page, 'anzeige', 'ziffern');
      assert.deepEqual([await current(page), await query(page)], ['ziffern', '?ansicht=zeilen&anzeige=ziffern']);
      assert.deepEqual(await drawn(page), LOOK.ziffern);
      await page.focus('.anzeige a[data-k="ring"]');
      await page.keyboard.press('Enter');
      assert.deepEqual([await current(page), await query(page)], ['ring', '?ansicht=zeilen&anzeige=ring']);
      assert.deepEqual(await drawn(page), LOOK.ring);
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-ov')), 'anzeige=ring');
      await page.goBack();
      await page.waitForSelector('.ovbody.anz-ziffern');
      assert.deepEqual(await drawn(page), LOOK.ziffern);
      // the display holds in every view
      for (const ansicht of VIEWS) {
        await choose(page, 'views', ansicht);
        assert.deepEqual(await drawn(page), LOOK.ziffern, ansicht);
      }
      assert.equal(await query(page), '?ansicht=wichtig&anzeige=ziffern');
      await v.go('/');
      await ready(page);
      assert.deepEqual([await current(page), await drawn(page)], ['ziffern', LOOK.ziffern], 'remembered');
      // the address wins over what is remembered
      await v.go('/?anzeige=ring');
      await ready(page);
      assert.equal(await current(page), 'ring');
      await choose(page, 'anzeige', 'balken');
      assert.deepEqual(await drawn(page), LOOK.balken);
      await v.go('/');
      await ready(page);
      assert.equal(await current(page), 'balken', 'going back to the bar is remembered too');
      await finish(mock, v);
    });

    test('an unknown or old value falls back to the bar', async () => {
      const mock = await startMock();
      for (const value of ['offen', 'torte', '%3Cb%3E', '__proto__', '']) {
        const v = await start(mock, '/?anzeige=' + value);
        assert.deepEqual([await current(v.page), await query(v.page), await drawn(v.page)], ['balken', '?ansicht=zeilen', LOOK.balken], value);
        assert.deepEqual(v.problems, []);
        await v.done();
      }
      const w = await start(mock, '/', { init: () => localStorage.setItem('projektseite-uebersicht', JSON.stringify({ stand: 2, anzeige: 'offen', ansicht: 'kacheln' })) });
      assert.deepEqual([await current(w.page), await drawn(w.page), await w.page.locator('.v-kacheln').count()], ['balken', LOOK.balken, 1]);
      await finish(mock, w);
    });

    test('cards and rings say the numbers of the bar', async () => {
      const mock = await startMock({ security: urgentSecurity() });
      const v = await start(mock, '/?anzeige=ziffern');
      const { page } = v;
      // every number that is not zero stands in a card, and no card invents one
      const differing = await page.$$eval('.ovbody .zl', (rows) => rows.flatMap((row) => {
        if (!row.querySelector('.ncs') || row.querySelector('.nc.say')) return [];
        const of = (selector) => [...row.querySelectorAll(selector)].map((e) => e.textContent).filter((t) => t !== '0').sort().join();
        const words = of('.words > .w:not(.null) b'), cards = of('.nc:not(.null) b');
        return words === cards ? [] : [row.closest('.tile').textContent.slice(0, 20) + ' ' + row.dataset.row + ' ' + words + ' / ' + cards];
      }));
      assert.deepEqual(differing, []);
      assert.deepEqual((await cardsOf(area(page, 'Apfelkiste', 'roadmap'))).map((c) => c.text), ['199|offen', '12|Arbeit', '371|fertig']);
      assert.deepEqual((await cardsOf(area(page, 'Apfelkiste', 'mockups'))).map((c) => [c.text, c.cls.includes('null')]),
        [['0|offen', true], ['3|Arbeit', false], ['69|fertig', false]]);
      // where only a total is known, it is called a total
      assert.deepEqual((await cardsOf(area(page, 'Bergblick', 'mockups'))).map((c) => c.text), ['0|offen', '2|gesamt']);
      // nothing at all stays a minus
      assert.equal(await area(page, 'Probe;P', 'sicherheit').locator('.minus').textContent(), '–');
      assert.equal(await area(page, 'Probe;P', 'sicherheit').locator('.ncs').count(), 0);

      await choose(page, 'anzeige', 'ring');
      assert.deepEqual(await ringOf(area(page, 'Apfelkiste', 'roadmap')), { center: '63%', sign: '', says: [':199:offen'], arcs: ['s-f', 's-b', 's-o'], track: '' });
      assert.deepEqual(await ringOf(area(page, 'Bergblick', 'mockups')), { center: '2', sign: '', says: ['dim::nichts offen'], arcs: [], track: 'plain' });
      assert.deepEqual(await ringOf(area(page, 'Bergblick', 'roadmap')), { center: '–', sign: '', says: ['dim::noch nichts'], arcs: [], track: 'dashed' });
      const urgent = await ringOf(area(page, 'Apfelkiste', 'sicherheit'));
      assert.equal(urgent.says[0], 'alarm:2:dringend');
      assert.ok(urgent.arcs.includes('k-dringend') && !urgent.arcs.includes('s-f'), String(urgent.arcs));
      await finish(mock, v);
    });

    test('a share is 100 percent only when all is done, and never 0 once something is', async () => {
      const mock = await startMock();
      const [first, second] = sampleProjects();
      const plan = (alle, offen, arbeit, fertig) => ({ zahlen: { alle, offen, arbeit, fertig } });
      mock.state.projects = [{ ...first, roadmap: plan(1000, 1, 0, 999) }, { ...second, roadmap: plan(1000, 999, 0, 1) },
        { ...sampleProjects()[5], roadmap: plan(8, 0, 0, 8) }];
      const v = await start(mock, '/?anzeige=ring');
      const centers = await v.page.$$eval('.zl[data-row=roadmap]', (rows) => rows.map((r) => [r.querySelector('.rc').textContent, !!r.querySelector('.rc svg.done')]));
      assert.deepEqual(centers, [['99%', false], ['1%', false], ['', true]]);
      await finish(mock, v);
    });

    for (const [was, edit, expected] of [
      ['failed and old checks', {}, { 'Müller': 'failed', Sternwarte: 'old' }],
      ['the checking service is gone', { security: { ...sampleSecurity(), pruefer: 'weg' } }, { Apfelkiste: 'gone', 'Müller': 'gone', Sternwarte: 'gone' }],
      ['the result cannot be read', { secFail: 500 }, { Apfelkiste: 'unread', 'Müller': 'unread', Zeitwerk: 'unread' }],
    ]) {
      test(`${was}: never looks good, in no display`, async () => {
        const mock = await startMock(edit);
        const v = await start(mock, '/?anzeige=ziffern');
        const { page } = v;
        for (const ansicht of VIEWS) {
          await choose(page, 'views', ansicht);
          await choose(page, 'anzeige', 'ziffern');
          for (const name of Object.keys(expected)) {
            const row = area(page, name, 'sicherheit');
            const marks = await row.evaluate((r) => ({
              good: !!r.querySelector('.nc.s-f, .ncs .s-f'),
              framed: [...r.querySelectorAll('.nc')].map((c) => getComputedStyle(c).outlineStyle),
            }));
            assert.equal(marks.good, false, `${ansicht} ${name}`);
            assert.ok(marks.framed.length && marks.framed.every((s) => s === 'dashed'), `${ansicht} ${name}: ${marks.framed}`);
          }
          await choose(page, 'anzeige', 'ring');
          for (const [name, kind] of Object.entries(expected)) {
            const r = await ringOf(area(page, name, 'sicherheit'));
            assert.equal(r.track, 'broken', `${ansicht} ${name}`);
            assert.deepEqual(r.arcs, [], `${ansicht} ${name}`);
            assert.ok(r.sign.includes('doubt'), `${ansicht} ${name}: ${r.sign}`);
            // a sentence warns by itself; beside a number of an old result the broken ring and the date warn
            assert.ok(r.says[0].startsWith('warn:') || /:\d+:/.test(r.says[0]), `${ansicht} ${name} ${kind}: ${r.says}`);
          }
        }
        // only the result that is really good is shown as good
        const fine = await page.$$eval('[data-row=sicherheit] .rc svg.fine', (els) => els.map((e) => e.closest('.tile').querySelector('.nm').textContent));
        assert.deepEqual(fine, was === 'failed and old checks' ? ['Bergblick-Verwaltungsportal'] : []);
        v.problems.length = 0;
        await finish(mock, v);
      });
    }

    test('a failed check still shows what is urgent, and a partly checked one is not called good', async () => {
      const data = urgentSecurity();
      data.projekte['Müller'] = { ...data.projekte.Apfelkiste, stand: 'fehler', fehler: 'Die Prüfung ist gescheitert.' };
      data.projekte.Nordlicht = { ...data.projekte['Bergblick-Verwaltungsportal'], luecken_im_blick: ['Ein Teil ist nicht geprüft.'] };
      const mock = await startMock({ security: data });
      const v = await start(mock, '/?anzeige=ziffern');
      const { page } = v;
      const failed = await cardsOf(area(page, 'Müller', 'sicherheit'));
      assert.equal(failed[0].text, '2|dringend');
      assert.ok(failed[1].cls.includes('doubt'), failed[1].cls);
      const part = await cardsOf(area(page, 'Nordlicht', 'sicherheit'));
      assert.ok(part.length === 1 && !part[0].cls.includes('s-f'), JSON.stringify(part));
      await choose(page, 'anzeige', 'ring');
      const ring = await ringOf(area(page, 'Müller', 'sicherheit'));
      assert.deepEqual([ring.track, ring.says[1]], ['broken', 'alarm:2:dringend']);
      const partRing = await ringOf(area(page, 'Nordlicht', 'sicherheit'));
      assert.deepEqual([partRing.arcs, partRing.sign.includes('fine')], [[], false]);
      await finish(mock, v);
    });

    test('nothing moves when the display changes; only the cards may make a tile a little higher', async () => {
      const mock = await startMock({ security: urgentSecurity() });
      const v = await start(mock);
      const { page } = v;
      for (const [width, height] of [[390, 844], [820, 1100], [1100, 800], [1200, 800], [1280, 800], [1440, 900], [1920, 1080], [2560, 1300]]) {
        await page.setViewportSize({ width, height });
        // the head is measured anew only once the new width has stayed for a moment
        await page.waitForTimeout(300);
        for (const ansicht of VIEWS) {
          await choose(page, 'views', ansicht);
          await choose(page, 'anzeige', 'balken');
          const kept = await boxes(page, STILL);
          for (const anzeige of ['ring', 'balken']) {
            await choose(page, 'anzeige', anzeige);
            assert.deepEqual(await boxes(page, STILL), kept, `${width} ${ansicht} ${anzeige}`);
          }
          // the cards need room around their numbers: where the areas are columns they fit, elsewhere lines grow
          const roomy = ansicht === 'zeilen' && width >= 1348;
          const places = () => (roomy ? boxes(page, STILL) : boxes(page, '.lib, .stage, .waitline, .controls, .controls .seg, .sortbtn'));
          await choose(page, 'anzeige', 'balken');
          const before = await places();
          await choose(page, 'anzeige', 'ziffern');
          assert.deepEqual(await places(), before, `${width} ${ansicht} ziffern`);
          const grown = await boxes(page, '.tiles .tile');
          await choose(page, 'anzeige', 'balken');
          const plain = await boxes(page, '.tiles .tile');
          const size = (b) => b.split(',').map(Number); // x, y, width, height
          grown.forEach((b, i) => {
            const [x, , w, h] = size(b), [px, , pw, ph] = size(plain[i]);
            assert.deepEqual([x, w], [px, pw], `${width} ${ansicht}: a tile moved sideways`);
            assert.ok(h - ph >= 0 && h - ph <= 100, `${width} ${ansicht}: tile ${i} grows by ${h - ph}`);
          });
        }
      }
      await finish(mock, v);
    });

    test('every card gives number and word room: above, below, beside the coloured line, nothing cut', async () => {
      const mock = await startMock({ security: urgentSecurity() });
      const v = await start(mock, '/?anzeige=ziffern');
      const { page } = v;
      for (const [width, height] of [[390, 844], [1100, 800], [1440, 900], [1920, 1080], [2560, 1300], [3840, 1700]]) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(300);
        for (const ansicht of VIEWS) {
          await choose(page, 'views', ansicht);
          for (const mode of ['light', 'dark']) {
            await page.evaluate((m) => { document.documentElement.dataset.m = m; }, mode);
            const tight = await page.$$eval('.tiles .ncs .nc:not(.say)', (cards) => cards.flatMap((nc) => {
              const box = nc.getBoundingClientRect();
              if (!box.width) return [];
              const out = [];
              for (const part of nc.querySelectorAll('b, .wd')) {
                const r = part.getBoundingClientRect();
                if (r.width <= 2) continue;
                const range = document.createRange();
                range.selectNodeContents(part);
                const ink = range.getBoundingClientRect();
                // the line of text: as high as its letters, around the middle of its box
                const size = parseFloat(getComputedStyle(part).fontSize), mid = (r.top + r.bottom) / 2;
                const room = [mid - size / 2 - box.top, box.bottom - mid - size / 2, ink.left - box.left, box.right - ink.right];
                if (room[0] < 5.5 || room[1] < 5.5 || room[2] < 7 || room[3] < -0.5) out.push(nc.textContent + ' ' + room.map((x) => x.toFixed(1)).join(' '));
              }
              return out;
            }));
            assert.deepEqual([...new Set(tight)].slice(0, 8), [], `${width} ${ansicht} ${mode}`);
          }
        }
      }
      await finish(mock, v);
    });

    test('where cards stand without words, a legend above the group names their columns', async () => {
      const mock = await startMock({ security: urgentSecurity() });
      const v = await start(mock, '/?ansicht=wichtig&anzeige=ziffern');
      const { page } = v;
      const keys = () => page.$$eval('.grp', (els) => els.map((e) => [e.firstElementChild.textContent, e.querySelectorAll('.key').length]));
      assert.deepEqual(await keys(), [['Daran arbeitest du', 1], ['Alle anderen', 1]]);
      assert.match(await page.locator('.key').first().textContent(), /offen.*in Arbeit.*fertig.*dringend.*Lücken.*Updates/);
      // with only the upper group on screen the legend is still there
      await choose(page, 'filters', 'wartet');
      assert.deepEqual(await keys(), [['Daran arbeitest du', 1]]);
      await choose(page, 'anzeige', 'balken');
      assert.deepEqual(await keys(), [['Daran arbeitest du', 0]]);
      await choose(page, 'filters', 'alle');
      // on a phone the legend stays between what is above and below the heading
      await page.setViewportSize({ width: 360, height: 740 });
      await choose(page, 'anzeige', 'ziffern');
      const outside = await page.$$eval('.grp', (els) => els.flatMap((g) => {
        const above = (g.previousElementSibling || document.querySelector('.controls')).getBoundingClientRect().bottom;
        const below = g.nextElementSibling.getBoundingClientRect().top;
        const label = g.firstElementChild.getBoundingClientRect().right;
        return [...g.querySelectorAll('.keyline>span')].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect())
          .filter((r) => r.top < above || r.bottom > below || r.left < label).map((r) => g.firstElementChild.textContent + ' ' + Math.round(r.top - above) + '/' + Math.round(below - r.bottom));
      }));
      assert.deepEqual(outside, []);
      await finish(mock, v);
    });

    test('cards stand in fixed columns, and a zero sits where every other number does', async () => {
      const mock = await startMock({ security: urgentSecurity() });
      const v = await start(mock, '/?anzeige=ziffern');
      const { page } = v;
      for (const [width, height] of [[390, 844], [1080, 800], [1440, 900], [1920, 1080]]) {
        await page.setViewportSize({ width, height });
        for (const ansicht of VIEWS) {
          await choose(page, 'views', ansicht);
          const bad = await page.evaluate(() => {
            const groups = new Map();
            for (const card of document.querySelectorAll('.ovbody .nc:not(.say, .wide)')) {
              if (!card.getClientRects().length) continue;
              const row = card.closest('.zl'), tile = card.closest('.tile'), list = tile.closest('.tiles');
              const c = card.getBoundingClientRect(), b = card.querySelector('b').getBoundingClientRect();
              // a total spans the columns beside "offen"
              const column = card.classList.contains('s-r') ? 'total' : [...card.classList].find((x) => /^c\d$/.test(x));
              const key = [list.className, Math.round(tile.getBoundingClientRect().x), row.dataset.row, column].join(' ');
              if (!groups.has(key)) groups.set(key, []);
              groups.get(key).push({ x: c.x, w: c.width, h: c.height, top: b.top - c.top, left: b.left - c.left, right: b.right - c.left, zero: card.classList.contains('null') });
            }
            const spread = (items, name) => Math.max(...items.map((i) => i[name])) - Math.min(...items.map((i) => i[name]));
            return [...groups].flatMap(([key, items]) => [
              ...['x', 'w', 'h', 'top'].filter((n) => spread(items, n) > 1).map((n) => key + ': ' + n + ' differs by ' + spread(items, n).toFixed(1)),
              // numbers share either their right edge (one line) or their left edge (word below)
              ...(Math.min(spread(items, 'left'), spread(items, 'right')) > 1.5 ? [key + ': number not in line'] : []),
            ]);
          });
          assert.deepEqual(bad, [], `${width} ${ansicht}`);
        }
      }
      await finish(mock, v);
    });

    test('the cards are part of the one link of their area and have no hover of their own', async () => {
      const mock = await startMock();
      const v = await start(mock, '/?anzeige=ziffern');
      const { page } = v;
      const card = area(page, 'Sternwarte', 'roadmap').locator('.nc').first();
      const look = () => card.evaluate((e) => { const s = getComputedStyle(e); return [s.backgroundColor, s.outlineStyle, s.boxShadow, s.transform, s.borderTopWidth].join(); });
      const rest = await look();
      assert.equal(await card.evaluate((e) => !!e.closest('a.zl') && !e.querySelector('a, button, [tabindex]') && !e.matches('a, button, [tabindex]')), true);
      await card.hover();
      assert.equal(await look(), rest);
      await card.click();
      await page.waitForFunction(() => location.pathname === '/sternwarte/roadmap/');
      await finish(mock, v);
    });

    test('ring: all numbers on pointer and keyboard focus, gone with Escape, nothing moves', async () => {
      const mock = await startMock();
      const v = await start(mock, '/?anzeige=ring');
      const { page } = v;
      const row = area(page, 'Apfelkiste', 'roadmap');
      const tip = () => page.evaluate(() => { const t = document.querySelector('.numtip'); return t && !t.hidden ? t.textContent : ''; });
      const kept = await boxes(page, STILL);
      await row.hover();
      assert.match(await tip(), /^Roadmap, Apfelkiste199 offen · 12 in Arbeit · 371 fertig582 gesamt$/);
      assert.deepEqual(await boxes(page, STILL), kept);
      const inside = await page.locator('.numtip').boundingBox();
      assert.ok(inside.x >= 0 && inside.y >= 0 && inside.x + inside.width <= 1440, JSON.stringify(inside));
      await inspect(page, 'ring with tip');
      await page.mouse.move(0, 0);
      assert.equal(await tip(), '');
      await row.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      assert.match(await tip(), /199 offen/);
      await page.keyboard.press('Escape');
      assert.equal(await tip(), '');
      // the other displays show their numbers themselves
      await choose(page, 'anzeige', 'ziffern');
      await area(page, 'Apfelkiste', 'roadmap').hover();
      assert.equal(await tip(), '');
      await finish(mock, v);
    });

    test('screen readers get the same words in every display, the drawings are hidden from them', async () => {
      const mock = await startMock({ security: urgentSecurity() });
      const v = await start(mock);
      const { page } = v;
      const read = () => page.locator('.ovbody .tiles').first().ariaSnapshot();
      const bar = await read();
      for (const anzeige of ['ziffern', 'ring']) {
        await choose(page, 'anzeige', anzeige);
        assert.equal(await read(), bar, anzeige);
        assert.equal(await page.$$eval('.ncs, .ringview', (els) => els.filter((e) => e.getAttribute('aria-hidden') !== 'true').length), 0);
      }
      await finish(mock, v);
    });

    test('while loading, the shapes of the remembered display stand where the numbers will be', async () => {
      const mock = await startMock();
      for (const [anzeige, shape] of [['ziffern', '.phcards'], ['ring', '.phring']]) {
        for (const ansicht of VIEWS) {
          const v = await open(mock, { init: `localStorage.setItem('projektseite-uebersicht', '${JSON.stringify({ stand: 2, anzeige, ansicht })}')` });
          const { page } = v;
          let release;
          const gate = new Promise((done) => { release = done; });
          await page.route('**/_api/projekte', async (route) => { await gate; await route.continue(); });
          await v.go('/');
          await page.waitForSelector('.tiles.skel');
          assert.ok(await page.locator('.skel ' + shape).count() > 0, `${ansicht} ${anzeige}`);
          const top = () => boxes(page, '.lib, .stage, .waitline, .controls, .controls .seg, .sortbtn, .rowhead');
          const kept = await top();
          release();
          await ready(page);
          assert.deepEqual(await top(), kept, `${ansicht} ${anzeige}`);
          assert.deepEqual(v.problems, []);
          await v.done();
        }
      }
      await mock.close();
    });

    test('a short fade on another display, none with reduced motion', async () => {
      const mock = await startMock();
      for (const [reducedMotion, moves] of [['no-preference', true], ['reduce', false]]) {
        const count = () => {
          const animate = Element.prototype.animate;
          window.moves = 0;
          Element.prototype.animate = function (...args) { window.moves++; return animate.apply(this, args); };
        };
        const v = await start(mock, '/?anzeige=balken', { context: { reducedMotion }, init: count });
        await choose(v.page, 'anzeige', 'ring');
        assert.equal(await v.page.evaluate(() => window.moves) > 0, moves, reducedMotion);
        await v.done();
      }
      await mock.close();
    });

    test('a quiet refresh changes the numbers in cards and rings', async () => {
      const mock = await startMock();
      const v = await start(mock, '/?anzeige=ziffern');
      const { page } = v;
      const change = async (offen) => {
        mock.state.projects = mock.state.projects.map((p) => (p.ordner === 'Sternwarte' ? { ...p, roadmap: { zahlen: { alle: offen + 16, offen, arbeit: 0, fertig: 16 } } } : p));
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await page.waitForFunction((n) => document.querySelector('.tiles').textContent.includes(n + ' offen'), offen);
      };
      await change(7);
      assert.equal((await cardsOf(area(page, 'Sternwarte', 'roadmap')))[0].text, '7|offen');
      await choose(page, 'anzeige', 'ring');
      await change(44);
      assert.deepEqual((await ringOf(area(page, 'Sternwarte', 'roadmap'))).says, [':44:offen']);
      await finish(mock, v);
    });

    for (const width of [360, 390, 768, 1080, 1100, 1150, 1200, 1280, 1366, 1440, 1700, 1920, 2200, 2560]) {
      test(`failed, never, at the PC, partly unchecked, running: nothing cut or on top of something, ${width} px`, async () => {
        for (const running of [false, true]) {
          const mock = await startMock(hardStates(running));
          const v = await start(mock, undefined, { width, height: 900 });
          const { page } = v;
          for (const ansicht of VIEWS) {
            await choose(page, 'views', ansicht);
            for (const anzeige of DISPLAYS) {
              await choose(page, 'anzeige', anzeige);
              assert.deepEqual(await page.evaluate(collisions), [], `${width} ${ansicht} ${anzeige}${running ? ' running' : ''}`);
              await shot(page, `${width}-states${running ? '-running' : ''}-${ansicht}-${anzeige}`);
            }
          }
          await finish(mock, v);
        }
      });
    }

    test('failed with urgent findings in the narrowest large cards: both are said in full', async () => {
      // four large cards in a row, the narrowest they get
      const security = urgentSecurity();
      security.projekte['Müller'] = { ...security.projekte.Apfelkiste, stand: 'fehler', fehler: 'Die Prüfung ist gescheitert.' };
      const projects = sampleProjects().map((p) => (p.ordner === 'Probe;P' ? { ...p, zuletzt: ago(1) } : p));
      const mock = await startMock({ projects, security });
      const v = await start(mock, '/?ansicht=wichtig&anzeige=ring');
      const { page } = v;
      for (const width of [1100, 1200, 1280, 2200]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(250);
        assert.equal(await page.locator('.v-big.n4').count(), 1, `${width}: four large cards`);
        const said = await area(page, 'Müller', 'sicherheit').locator('.phr').evaluateAll((els) => els.map((e) => {
          const range = document.createRange();
          range.selectNodeContents(e);
          const text = range.getBoundingClientRect(), room = e.closest('.zl').getBoundingClientRect();
          return { said: e.innerText, out: Math.round(text.right - room.right) };
        }));
        // little room takes the short word under "Sicherheit"
        assert.match(said.map((x) => x.said).join(' | '), /^(Prüfung )?gescheitert \| 2 dringend$/, String(width));
        assert.ok(said.every((x) => x.out <= 0), `${width}: ${said.map((x) => x.said + ' ' + x.out)}`);
        assert.deepEqual(await page.evaluate(collisions), [], String(width));
      }
      await finish(mock, v);
    });

    test('ring tooltip: stays and follows when the keyboard scrolls the page', async () => {
      const mock = await startMock();
      const v = await start(mock, '/?anzeige=ring', { width: 1440, height: 320 });
      const { page } = v;
      // a mouse that rests on the page: scrolling moves content under it, which must not take the tooltip away
      await page.mouse.move(700, 150);
      let scrolled = 0, seen = 0;
      for (let i = 0; i < 60; i++) {
        const before = await page.evaluate(() => scrollY);
        await page.keyboard.press('Tab');
        await page.waitForTimeout(80);
        const at = await page.evaluate(() => {
          const row = document.activeElement, tip = document.querySelector('.numtip');
          if (!row.matches('a.zl')) return null;
          const r = row.getBoundingClientRect(), t = tip && !tip.hidden ? tip.getBoundingClientRect() : null;
          // beside the focused area: just above or just below it
          return { row: row.dataset.row, scrollY, gap: t ? Math.min(Math.abs(r.top - t.bottom), Math.abs(t.top - r.bottom)) : null };
        });
        if (!at) continue;
        seen++;
        if (at.scrollY !== before) scrolled++;
        assert.ok(at.gap !== null && at.gap <= 8, `${at.row}, step ${i}, scrolled ${at.scrollY - before}: tooltip ${at.gap === null ? 'gone' : 'at a gap of ' + at.gap}`);
      }
      assert.ok(seen > 8 && scrolled >= 2, `${seen} areas, ${scrolled} with scrolling`);
      await finish(mock, v);
    });

    test('ring tooltip: after Escape it stays away until pointer or focus leaves the area', async () => {
      const mock = await startMock();
      const v = await start(mock, '/?anzeige=ring');
      const { page } = v;
      const tip = () => page.evaluate(() => { const t = document.querySelector('.numtip'); return t && !t.hidden ? t.textContent : ''; });
      const row = area(page, 'Apfelkiste', 'roadmap');
      const box = await row.boundingBox();
      await page.mouse.move(box.x + 8, box.y + 8);
      assert.match(await tip(), /199 offen/);
      await page.keyboard.press('Escape');
      assert.equal(await tip(), '');
      // over every part of the same area
      for (const [x, y] of [[0.3, 0.3], [0.5, 0.8], [0.1, 0.5], [0.9, 0.9]]) {
        await page.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps: 6 });
        assert.equal(await tip(), '', `${x} ${y}`);
      }
      await page.mouse.move(0, 0);
      await page.mouse.move(box.x + 8, box.y + 8);
      assert.match(await tip(), /199 offen/, 'back after leaving');
      // the same for the keyboard
      await page.mouse.move(0, 0);
      await row.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      assert.match(await tip(), /199 offen/);
      await page.keyboard.press('Escape');
      await page.mouse.move(box.x + 8, box.y + 8);
      assert.equal(await tip(), '', 'focus is still there');
      await page.mouse.move(0, 0);
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      assert.match(await tip(), /199 offen/, 'back after the focus left');
      await finish(mock, v);
    });

    test('partly unchecked carries a mark wherever its zeros stand, also in the small cards', async () => {
      const security = sampleSecurity();
      security.projekte['Bergblick-Verwaltungsportal'] = checked([finding('update', 'React')], { luecken_im_blick: ['Ein Teil ist nicht geprüft.'] });
      security.projekte['Müller'] = checked([], { luecken_im_blick: ['Ein Teil ist nicht geprüft.'] });
      const mock = await startMock({ security });
      const v = await start(mock, '/?ansicht=wichtig&anzeige=ziffern');
      const { page } = v;
      const zeros = (name) => area(page, name, 'sicherheit').locator('.nc:is(.null, .say)').evaluateAll((els) => els.map((e) => getComputedStyle(e).outlineStyle));
      const mark = (name) => area(page, name, 'sicherheit').locator('.ring').evaluate((e) => {
        const s = getComputedStyle(e, '::after');
        return s.content === 'none' ? '' : s.borderTopStyle;
      });
      assert.equal(await page.locator('.v-small .tile').filter({ hasText: 'Bergblick' }).count(), 1, 'a small card');
      for (const ansicht of VIEWS) {
        await choose(page, 'views', ansicht);
        await choose(page, 'anzeige', 'ziffern');
        for (const name of ['Bergblick', 'Müller']) {
          const styles = await zeros(name);
          assert.ok(styles.length && styles.every((x) => x === 'dashed'), `${ansicht} ${name}: ${styles}`);
        }
        // a complete result has no mark
        assert.deepEqual([...new Set(await zeros('Apfelkiste'))], ['none'], ansicht);
        await choose(page, 'anzeige', 'ring');
        assert.deepEqual([await mark('Bergblick'), await mark('Müller'), await mark('Apfelkiste')], ['dashed', 'dashed', ''], ansicht);
      }
      await finish(mock, v);
    });

    test('while a check runs, cards and rings show it as the bar does, without movement', async () => {
      const mock = await startMock({ security: { ...urgentSecurity(), pruefer: 'laeuft' } });
      const v = await start(mock, undefined, { context: { reducedMotion: 'no-preference' } });
      const { page } = v;
      const row = () => area(page, 'Apfelkiste', 'sicherheit');
      const run = await row().locator('.shares i.k-run').evaluate((e) => { const s = getComputedStyle(e); return [s.backgroundColor, s.borderTopColor]; });
      const lines = () => page.$$eval('[data-row=sicherheit] .nc', (els) => [...new Set(els.map((e) => {
        const s = getComputedStyle(e, '::before');
        return s.content === 'none' ? 'no line' : s.backgroundColor + ' ' + s.borderRightColor;
      }))]);
      await choose(page, 'anzeige', 'ziffern');
      assert.deepEqual(await lines(), [run.join(' ')]);
      await choose(page, 'anzeige', 'ring');
      const arcs = () => row().locator('.arc').evaluateAll((els) => els.map((e) => e.getAttribute('class')));
      assert.deepEqual(await arcs(), ['arc k-run']);
      await page.waitForTimeout(400);
      assert.equal(await page.$$eval('.ovbody .bars', (els) => els.flatMap((e) => e.getAnimations({ subtree: true })).filter((a) => a.playState === 'running').length), 0, 'nothing moves');
      // and it goes away with the check
      mock.state.security = urgentSecurity();
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await page.waitForFunction(() => !document.querySelector('.ovbody .arc.k-run'), null, { timeout: 20000 });
      assert.ok((await arcs()).includes('arc k-dringend'));
      await choose(page, 'anzeige', 'ziffern');
      assert.ok((await lines()).length > 1);
      await finish(mock, v);
    });

    test('rows: the numbers of all four areas have the same size and place in their card', async () => {
      const mock = await startMock({ security: urgentSecurity() });
      const v = await start(mock, '/?anzeige=ziffern');
      const { page } = v;
      for (const width of [1100, 1200, 1280, 1366, 1440, 1700, 1920, 2199, 2200, 2560]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(250);
        const cards = await page.$$eval('.v-zeilen .nc:not(.say, .wide)', (els) => els.map((e) => {
          const b = e.querySelector('b'), range = document.createRange();
          range.selectNodeContents(b);
          const card = e.getBoundingClientRect(), digits = range.getBoundingClientRect();
          return { row: e.closest('.zl').dataset.row, size: getComputedStyle(b).fontSize, end: Math.round(digits.right - card.left), start: digits.left - card.left };
        }));
        assert.deepEqual([...new Set(cards.map((c) => c.size))].length, 1, `${width}: sizes ${[...new Set(cards.map((c) => c.row + ' ' + c.size))]}`);
        // clear of the line on the left edge
        assert.ok(cards.every((c) => c.start >= 7), `${width}: a number touches the line, ${Math.min(...cards.map((c) => c.start)).toFixed(1)}`);
        // from 1280 px on every number has the same place in its card: they all end there, or, with the word below,
        // all start there
        if (width >= 1280) {
          const spread = (values) => Math.max(...values) - Math.min(...values);
          assert.ok(Math.min(spread(cards.map((c) => c.end)), spread(cards.map((c) => c.start))) <= 2,
            `${width}: ends ${[...new Set(cards.map((c) => c.row + ' ' + c.end))]}, starts ${[...new Set(cards.map((c) => c.row + ' ' + Math.round(c.start)))]}`);
        }
      }
      await finish(mock, v);
    });

    for (const [width, height] of [[360, 740], [390, 844], [768, 1024], [1080, 800], [1280, 800], [1440, 900], [1920, 1080], [2560, 1300]]) {
      for (const mode of ['light', 'dark']) {
        test(`cards and rings in every view, ${width} px ${mode}: nothing cut, enough contrast`, async () => {
          const mock = await startMock({ security: urgentSecurity() });
          const v = await start(mock, undefined, { width, height, mode });
          const { page } = v;
          for (const ansicht of VIEWS) {
            await choose(page, 'views', ansicht);
            for (const anzeige of ['ziffern', 'ring']) {
              await choose(page, 'anzeige', anzeige);
              const label = `${width} ${mode} ${ansicht} ${anzeige}`;
              await inspect(page, label);
              await shot(page, `${width}-${mode}-${ansicht}-${anzeige}`);
              const bad = await page.evaluate(() => {
                const out = [];
                const shown = (e) => e.getClientRects().length && getComputedStyle(e).display !== 'none';
                // every number and word lies inside its card, or inside the room of its area
                for (const e of document.querySelectorAll('.ovbody .nc b, .ovbody .nc .wd, .ovbody .nc .more, .ovbody .phr, .ovbody .ring')) {
                  if (!shown(e) || getComputedStyle(e).position === 'absolute' && !e.classList.contains('ring')) continue;
                  const holder = e.closest('.nc') || e.closest('.zl');
                  // the box of a word may be as wide as its card, the letters run on behind the edge: measure the letters
                  const letters = document.createRange();
                  letters.selectNodeContents(e);
                  const a = letters.getBoundingClientRect(), b = holder.getBoundingClientRect();
                  const where = holder.closest('.tile').querySelector('.nm').textContent + ' ' + holder.closest('.zl').dataset.row + ' ' + e.textContent;
                  if (a.left < b.left - 1 || a.right > b.right + 1) out.push('sideways: ' + where);
                  if (a.top < b.top - 5 || a.bottom > b.bottom + 5) out.push('height: ' + where);
                }
                // the cards fill the width of their area and stay inside the tile
                for (const e of document.querySelectorAll('.ovbody .ncs')) {
                  if (!shown(e)) continue;
                  const a = e.getBoundingClientRect(), tile = e.closest('.tile').getBoundingClientRect();
                  const cards = [...e.querySelectorAll('.nc')].filter(shown).map((c) => c.getBoundingClientRect());
                  const where = e.closest('.tile').querySelector('.nm').textContent + ' ' + e.closest('.zl').dataset.row;
                  if (a.bottom > tile.bottom + 1 || a.right > tile.right + 1) out.push('out of the tile: ' + where);
                  if (Math.max(...cards.map((c) => c.right)) < a.right - 2) out.push('room left over: ' + where);
                }
                // the names of neighbouring columns stay apart
                for (const key of document.querySelectorAll('.cardkey')) {
                  if (!shown(key)) continue;
                  const names = [...key.children].map((e) => { const letters = document.createRange(); letters.selectNodeContents(e); return [e.textContent, letters.getBoundingClientRect()]; });
                  const edge = key.getBoundingClientRect().right + 1;
                  for (const [name, a] of names) {
                    if (a.right > edge) out.push('column name over the edge: ' + name);
                    for (const [other, b] of names) if (other !== name && a.top < b.bottom - 4 && b.top < a.bottom - 4 && a.left <= b.left && a.right + 2 > b.left) out.push('column names touch: ' + name + ' ' + other);
                  }
                }
                // where there are no numbers, the word keeps clear of the name of its area
                for (const e of document.querySelectorAll('.ovbody .nothing, .ovbody .minus')) {
                  const label = e.closest('.zl')?.querySelector('.zt b');
                  if (!shown(e) || !label || !shown(label)) continue;
                  const range = document.createRange();
                  range.selectNodeContents(e);
                  const b = label.getBoundingClientRect();
                  if ([...range.getClientRects()].some((a) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 5)) {
                    out.push('on the label: ' + e.closest('.tile').querySelector('.nm').textContent + ' ' + e.closest('.zl').dataset.row);
                  }
                }
                // graphics: the line of a card and the parts of a ring, at least 3 : 1 against what they lie on
                const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
                const paint = (colours) => { pen.clearRect(0, 0, 1, 1); for (const c of colours) { pen.fillStyle = c; pen.fillRect(0, 0, 1, 1); } return pen.getImageData(0, 0, 1, 1).data; };
                const lum = ([r, g, b]) => { const f = (n) => { n /= 255; return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
                const grounds = (e) => { const list = []; for (; e; e = e.parentElement) list.unshift(getComputedStyle(e).backgroundColor); return list; };
                const ratio = (ink, under) => { const x = lum(paint([...under, ink])), y = lum(paint(under)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
                for (const card of document.querySelectorAll('.ovbody .nc:not(.null, .say)')) {
                  const line = getComputedStyle(card, '::before'), under = grounds(card.parentElement);
                  const best = Math.max(ratio(line.backgroundColor, under), ratio(line.borderRightColor, under));
                  if (best < 3) out.push('card line ' + card.className + ' ' + best.toFixed(2));
                }
                for (const circle of document.querySelectorAll('.ovbody .ring circle.edge, .ovbody .ring .track.broken')) {
                  const r = ratio(getComputedStyle(circle).stroke, grounds(circle.closest('.ringview')));
                  if (r < 3) out.push('ring ' + circle.getAttribute('class') + ' ' + r.toFixed(2));
                }
                return [...new Set(out)];
              });
              assert.deepEqual(bad, [], label);
            }
          }
          await finish(mock, v);
        });
      }
    }
  });
}

export default { register };
