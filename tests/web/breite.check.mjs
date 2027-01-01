// The overview between 1000 and 1300 px: nothing in the library, on the stage and in the line of what waits lies over
// anything else, no word is broken apart, and that line keeps its height however much waits. Many entries that wait, long names and notes. All names are invented.
import { sampleAccount, sampleOrigin, sampleProjects } from './mock.mjs';

const NAMES = ['Bergblick-Verwaltungsportal', 'Nachbarschaftshilfe Terminplaner', 'Gemeindebuecherei-Ausleihsystem', 'Vereinskasse', 'Apfelkiste'];
const WIDTHS = [...Array.from({ length: 16 }, (x, i) => 1000 + i * 20), 1340, 1360, 1440];

/** n entries wait: lists, and every third one mockups. A server collects the projects and has an account. */
function setup(n, server) {
  const base = sampleProjects(), origins = Object.values(sampleOrigin());
  const open = {}, herkunft = {};
  const projects = Array.from({ length: Math.max(n, 8) }, (x, i) => {
    const name = NAMES[i % NAMES.length] + (i < NAMES.length ? '' : ' ' + i);
    const p = { ...base[i % base.length], ordner: name, pfad: encodeURIComponent(name.toLowerCase()) };
    const mockup = i < n && i % 3 === 1;
    if (p.mockups && p.mockups.zahlen) p.mockups = { zahlen: { ...p.mockups.zahlen, offen: 0 }, bild: null };
    if (mockup) p.mockups = { zahlen: { alle: 14, offen: 3, bau: 2, fertig: 9, namen: [] }, bild: null };
    if (i < n && !mockup) open[name.toLowerCase()] = { kanal: 'nightly', zeilen: 3 };
    if (server) herkunft[name.toLowerCase()] = origins[i % origins.length];
    return p;
  });
  return { projects, open, ...(server ? { konto: sampleAccount(), herkunft } : {}) };
}

/** Runs in the page: everything that is wrong at this width, as text. */
function faults() {
  const out = [];
  const seen = (e) => e.getClientRects().length && e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const head = document.querySelector('.waitline'), high = innerWidth > 1240 ? 74 : 126;
  if (head.offsetHeight > high) out.push('the line of what waits is ' + head.offsetHeight + ' px high');
  const parts = ['.waitline > h2, .todos > *, .morebox > .more, .waitline .when, .btn.now', '.stage .word, .stage .since, .stage .nlead, .stage .step, .stage .sacts > *, .facts > *',
    '.brand2, .homeRow, .find, .lib .seg, .book, .tools > *'].flatMap((s) => [...document.querySelectorAll(s)]).filter(seen).map((e) => [e, e.getBoundingClientRect()])
    // rows of the library that are scrolled out of its list are not on screen
    .filter(([e, r]) => !e.matches('.book') || r.bottom <= e.closest('.groups').getBoundingClientRect().bottom + 1);
  parts.forEach(([a, r], i) => parts.slice(i + 1).forEach(([b, s]) => {
    if (Math.min(r.right, s.right) - Math.max(r.left, s.left) > 1 && Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) > 1) out.push('overlap: ' + a.textContent + ' / ' + b.textContent);
  }));
  const slot = document.querySelector('.waitline .todos').getBoundingClientRect();
  for (const e of [...head.querySelectorAll('.todos .todo')].filter(seen)) {
    const r = e.getBoundingClientRect();
    if (r.left < slot.left - 1 || r.right > slot.right + 1 || e.scrollWidth > e.clientWidth + 1) out.push('does not fit its room: ' + e.textContent);
  }
  const range = document.createRange();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let text; (text = walker.nextNode());) {
    const e = text.parentElement;
    if (!seen(e) || e.getBoundingClientRect().width <= 1) continue;
    for (const word of text.data.matchAll(/[^\s\-/]+/g)) {
      range.setStart(text, word.index);
      range.setEnd(text, word.index + word[0].length);
      if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) out.push('broken word: ' + word[0] + ' in ' + e.className + ' ' + e.parentElement.className + ' of ' + (e.closest('[class*=v-],.lib,.stage,.waitline')?.className || ''));
    }
    const area = e.closest('.ovbody .zl');
    if (area && getComputedStyle(e).position !== 'absolute') {
      range.selectNodeContents(text);
      if (range.getBoundingClientRect().right > area.getBoundingClientRect().right + 1) out.push('runs out of its area: ' + text.data);
    }
  }
  if (document.documentElement.scrollWidth > document.documentElement.clientWidth) out.push('the page scrolls sideways');
  return out;
}

function register({ describe, test, assert, open, startMock, ready, shot }) {
  async function sweep(mock, view, display) {
    const v = await open(mock, { width: WIDTHS[0] });
    const { page } = v;
    await v.go('/?ansicht=' + view + '&anzeige=' + display);
    await ready(page);
    await page.evaluate(() => document.fonts.ready);
    const found = [];
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      // the head is measured anew once a width stays
      await page.waitForTimeout(220);
      found.push(...(await page.evaluate(faults)).map((f) => width + ' px: ' + f));
      if (width === 1100) await shot(page, 'breite-' + view + '-' + display);
    }
    assert.deepEqual(found, [], view + ', ' + display);
    assert.deepEqual(v.problems, []);
    await v.done();
  }

  describe('overview at 1000 to 1300 px', { concurrency: 4 }, () => {
    for (const [label, n, server, view, display] of [
      ['nothing waits, on a server', 0, true, 'zeilen', 'balken'],
      ['one entry with a long name, on a server', 1, true, 'zeilen', 'ziffern'],
      ['twelve entries, tiles with bars', 12, true, 'kacheln', 'balken'],
      ['twelve entries, tiles with rings', 12, true, 'kacheln', 'ring'],
      ['forty entries, what matters first', 40, true, 'wichtig', 'ziffern'],
      ['three entries on the PC, tiles with digits', 3, false, 'kacheln', 'ziffern'],
    ]) {
      test(label, async () => {
        const mock = await startMock(setup(n, server));
        await sweep(mock, view, display);
        await mock.close();
      });
    }

    test('the box behind the button lists every entry without breaking a word', async () => {
      const mock = await startMock(setup(12, true));
      const v = await open(mock, { width: 1100 });
      await v.go('/?ansicht=zeilen');
      await ready(v.page);
      await v.page.click('.waitline .more');
      assert.equal(await v.page.locator('.pop .todo:not([data-kind="sicherheit"])').count(), 12);
      const broken = await v.page.$$eval('.pop .what > b', (names) => names.filter((name) => {
        const range = document.createRange(), text = name.firstChild;
        return [...text.data.matchAll(/[^\s\-]+/g)].some((word) => {
          range.setStart(text, word.index);
          range.setEnd(text, word.index + word[0].length);
          return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1;
        });
      }).map((name) => name.textContent));
      assert.deepEqual(broken, []);
      assert.deepEqual(v.problems, []);
      await v.done();
      await mock.close();
    });
  });
}
export default { register };
