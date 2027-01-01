// The overview: the shelves, its three other views, the line above them (view, filter, sorting), the choice in the address and in the
// browser, and the steadiness of what is on screen. All names are invented.
import { sampleProjects, securityOf, urgentSecurity } from './mock.mjs';

const ALL = ['Apfelkiste', 'Bergblick-Verwaltungsportal', 'Müller', 'Nordlicht', 'Probe;P', 'Sternwarte', 'Zeitwerk'];
const [APFEL, BERG, MUELLER, NORD, PROBE, STERN, ZEIT] = ALL;
/** The views that filter and sort; the shelves always show everything. */
const VIEWS = ['zeilen', 'kacheln', 'wichtig'];

/** A day as the server names it, so many days before today on this computer's calendar. */
const day = (ago) => { const d = new Date(); d.setDate(d.getDate() - ago); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
/** The sample projects with the days they were worked on; who is not named was not. */
const worked = (ages) => sampleProjects().map((p) => ({ ...p, arbeitstage: (ages[p.ordner] || []).map(day) }));

function register({ describe, test, assert, open, startMock, ready, refresh, boxes, inspect, shot }) {
  /** The names as they stand on the page, row by row or card by card. */
  const names = (page, list = '.ovbody') => page.$$eval(list + ' .tiles .nm, ' + list + '.tiles .nm', (els) => els.map((e) => e.textContent));
  const query = (page) => page.evaluate(() => location.search);
  const current = (page, nav) => page.locator(nav + ' a[aria-current]').getAttribute('data-k');
  const amounts = (page) => page.$$eval('.filters .num', (els) => els.map((e) => Number(e.textContent)));
  const view = (page) => page.evaluate(() => {
    const has = (c) => !!document.querySelector('.ovbody .' + c);
    return has('shelves') ? 'regal' : has('v-zeilen') ? 'zeilen' : has('v-kacheln') ? 'kacheln' : has('v-big') || has('v-small') ? 'wichtig' : null;
  });
  async function sortBy(page, value) {
    await page.click('.sortbtn');
    await page.click('.sortmenu a[data-ov="sortiert=' + value + '"]');
  }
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
  /** Changed numbers reach the page through the quiet refresh. */
  async function change(page, mock, edit, seen) {
    mock.state.projects = mock.state.projects.map(edit);
    await refresh(page);
    await page.waitForFunction(seen.fn, seen.arg);
  }

  describe('overview: views, filter and sorting', { concurrency: 8 }, () => {
    test('the shelves are the default with all projects; the rows have views, filters with counts and the sorting above them', async () => {
      const mock = await startMock();
      const v = await start(mock, '/');
      const { page } = v;
      assert.equal(await view(page), 'regal');
      assert.equal(await query(page), '', 'defaults are not part of the address');
      assert.deepEqual((await page.$$eval('.covers a.cover', (els) => els.map((e) => decodeURIComponent(e.getAttribute('href'))))).sort(), sampleProjects().map((p) => '/' + decodeURIComponent(p.pfad) + '/').sort());
      assert.equal(await page.locator('.filters, .sortbtn, .displays').count(), 0, 'nothing to choose that would do nothing');
      await page.click('.views a[data-k="zeilen"]');
      assert.deepEqual([await view(page), await query(page)], ['zeilen', '?ansicht=zeilen']);
      assert.deepEqual(await page.locator('.views a').allTextContents(), ['Regal', 'Zeilen', 'Kacheln', 'Wichtiges zuerst']);
      assert.deepEqual(await page.$$eval('.filters a', (els) => els.map((e) => e.getAttribute('aria-label'))), ['Alle: 7', 'Wartet auf dich: 3', 'Mit Lücken: 2', 'Offenes: 3']);
      assert.deepEqual([await current(page, '.views'), await current(page, '.filters')], ['zeilen', 'alle']);
      assert.equal(await page.getAttribute('.sortbtn', 'aria-label'), 'Sortiert nach: Name');
      assert.equal(await page.locator('.sortmenu').isVisible(), false);
      assert.deepEqual(await names(page), ALL);
      // the columns, with the sorted one marked
      assert.deepEqual(await page.$$eval('[role=columnheader]', (els) => els.map((e) => [e.querySelector('b').textContent, e.getAttribute('aria-sort')])),
        [['Projekt', 'ascending'], ['Mockups', null], ['Changelog', null], ['Roadmap', null], ['Sicherheit', null]]);
      await finish(mock, v);
    });

    test('every view: address, back button, remembered, and the way home leads back to it', async () => {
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
      assert.equal(await query(page), '?ansicht=zeilen');
      await page.goForward();
      await page.waitForSelector('.v-kacheln');
      // from a project back through the way home: the address is bare, the view is the remembered one
      await v.go('/sternwarte/');
      await ready(page);
      await page.click('.lib .homeRow');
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
      assert.deepEqual([await view(page), await query(page)], ['regal', '']);
      await page.click('.views a[data-k="zeilen"]');
      assert.deepEqual([await current(page, '.filters'), await query(page)], ['alle', '?ansicht=zeilen']);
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
      assert.equal(await view(w.page), 'regal');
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
        // the sample data does not tell the days: each project counts with the one day of "zuletzt"
        arbeit: [NORD, STERN, APFEL, ZEIT, BERG, MUELLER, PROBE],
        mockups: [ZEIT, STERN, APFEL, BERG, MUELLER, NORD, PROBE],
        roadmap: [ZEIT, APFEL, STERN, BERG, MUELLER, NORD, PROBE],
        sicherheit: [APFEL, STERN, BERG, MUELLER, ZEIT, NORD, PROBE],
        updates: [APFEL, MUELLER, ZEIT, BERG, STERN, NORD, PROBE],
        name: ALL,
      };
      for (const [value, expected] of Object.entries(orders)) {
        await sortBy(page, value);
        assert.deepEqual(await names(page), expected, value);
        assert.equal(await query(page), '?ansicht=zeilen' + (value === 'name' ? '' : '&sortiert=' + value));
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
      const shown = { wartet: [APFEL, STERN, ZEIT], luecken: [APFEL, STERN], offen: [APFEL, STERN, ZEIT] };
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
      mock.state.security = securityOf({});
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
      assert.deepEqual([(await names(page)).length, await current(page, '.filters'), await query(page)], [7, 'alle', '?ansicht=zeilen']);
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

    test('what matters first: the projects worked on most stand large, what waits lifts nobody', async () => {
      const mock = await startMock();
      // five were worked on; Sternwarte and Zeitwerk rest, although their mockups wait and their "zuletzt" is recent
      mock.state.projects = worked({ [APFEL]: [1, 2, 3, 4, 5], [MUELLER]: [2, 4, 6, 8], [NORD]: [0], [BERG]: [0], [PROBE]: [13] });
      const v = await start(mock, '/?ansicht=wichtig');
      const { page } = v;
      // four at most; often beats once today; a tie goes to the later "zuletzt"
      assert.deepEqual(await names(page, '.v-big'), [APFEL, MUELLER, NORD, BERG]);
      assert.deepEqual(await names(page, '.v-small'), [PROBE, STERN, ZEIT]);
      assert.deepEqual(await page.locator('.grp > [data-k=text]').allTextContents(), ['Daran arbeitest du', 'Alle anderen']);
      assert.deepEqual(await page.locator('.c-why').allTextContents(), ['Gestern, an 5 Tagen in den letzten 2 Wochen', 'Vor 2 Tagen, an 4 Tagen in den letzten 2 Wochen',
        'Heute, an 1 Tag in den letzten 2 Wochen', 'Heute, an 1 Tag in den letzten 2 Wochen']);
      assert.deepEqual(await page.locator('.c-lead').allTextContents(), ['Eine Lücke kannst du schließen.', ...Array(3).fill('Hier wartet gerade nichts.')]);
      // among the others, what waits says so, and the head still names it
      const marked = await page.$$eval('.v-small > li', (els) => els.map((e) => [e.querySelector('.nm').textContent, e.querySelector('.tile').classList.contains('waits'), e.querySelector('.c-meta .flag')?.textContent || '']));
      assert.deepEqual(marked, [[PROBE, false, ''], [STERN, true, 'wartet auf dich'], [ZEIT, true, 'wartet auf dich']]);
      assert.deepEqual(await page.locator('.todos > a.todo b').allTextContents(), [STERN, ZEIT, APFEL]);
      // by default the others follow the work too, and the button says so
      assert.equal(await page.getAttribute('.sortbtn', 'aria-label'), 'Sortiert nach: Oft bearbeitet');
      assert.deepEqual(await page.locator('.v-small .ago').allTextContents(), ['an 1 Tag, zuletzt vor 13 Tagen', '2 Wochen ohne Arbeit', '2 Wochen ohne Arbeit']);
      await inspect(page, 'worked on');
      // sorting acts on the lower part only
      await sortBy(page, 'name');
      assert.deepEqual(await names(page, '.v-big'), [APFEL, MUELLER, NORD, BERG]);
      assert.deepEqual(await names(page, '.v-small'), [PROBE, STERN, ZEIT]);
      await sortBy(page, 'roadmap');
      assert.deepEqual(await names(page, '.v-small'), [ZEIT, STERN, PROBE]);
      // the small cards say their numbers to screen readers and show them on pointer and focus, without moving anything
      const cell = page.locator('.v-small a.zl[data-row=roadmap]').first();
      assert.match(await cell.getAttribute('aria-label'), /^Roadmap von Zeitwerk: 1111 offen, 88 in Arbeit, 51 fertig, 1250 gesamt$/);
      const shown = () => cell.evaluate((e) => getComputedStyle(e, '::after').display !== 'none' && getComputedStyle(e, '::after').content);
      assert.equal(await shown(), false);
      // the pointer must not have to scroll there between the two measurements
      await cell.scrollIntoViewIfNeeded();
      const still = await boxes(page, '.v-small .tile, .v-small .zl');
      await cell.hover();
      assert.match(await shown(), /1111 offen/);
      assert.deepEqual(await boxes(page, '.v-small .tile, .v-small .zl'), still);
      await inspect(page, 'small cards with tip');
      await page.mouse.move(0, 0);
      // reached with the keyboard
      await cell.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      assert.match(await shown(), /1111 offen/);
      await finish(mock, v);
    });

    test('what matters first: what waits is marked on a large card, and news neither move nor grow anything', async () => {
      const mock = await startMock({ security: urgentSecurity() });
      mock.state.projects = worked({ [STERN]: [0, 1], [APFEL]: [3], [NORD]: [5] });
      const v = await start(mock, '/?ansicht=wichtig');
      const { page } = v;
      assert.deepEqual(await names(page, '.v-big'), [STERN, APFEL, NORD]);
      assert.deepEqual(await page.$$eval('.v-big .tile', (els) => els.map((e) => [e.classList.contains('waits'), e.classList.contains('urgent'), !!e.querySelector('.c-lead.urgent svg')])),
        [[true, false, false], [false, true, true], [false, false, false]]);
      assert.deepEqual(await page.locator('.c-lead').allTextContents(), ['Ein Mockup wartet auf deine Wahl.', '2 dringende Befunde sollten behoben werden.', 'Hier wartet gerade nichts.']);
      assert.deepEqual(await page.$$eval('.c-go', (els) => els.map((e) => [e.textContent, e.getAttribute('href'), e.classList.contains('pri')])),
        [['Mockup ansehen', '/sternwarte/mockups/', true], ['Befund ansehen', '/apfelkiste/sicherheit/', true], ['Projekt öffnen', '/nordlicht/', false]]);
      assert.deepEqual(await page.locator('.c-next').allTextContents(), ['Als Nächstes laut RoadmapDie neue Startseite',
        'In Arbeit laut RoadmapEin sehr langer Name, der in einer Karte über mehrere Zeilen läuft und trotzdem nichts abschneidet', 'Als NächstesKeine Roadmap.']);
      const places = () => boxes(page, '.v-big .tile, .v-small .tile, .v-small .zl');
      const before = [await names(page), await places()];
      // a list starts to wait for a resting project, and another one is worked on suddenly
      mock.state.open = { 'müller': { kanal: 'nightly', zeilen: 2 } };
      await change(page, mock, (p) => (p.ordner === BERG ? { ...p, arbeitstage: [0, 1, 2, 3, 4, 5].map(day) } : p),
        { fn: () => document.querySelector('.v-small .flag') && document.querySelectorAll('.v-small .flag').length === 2, arg: null });
      assert.deepEqual([await names(page), await places()], before);
      await page.reload();
      await ready(page);
      assert.deepEqual(await names(page, '.v-big'), [BERG, STERN, APFEL, NORD]);
      await inspect(page, 'four cards');
      await finish(mock, v);
    });

    test('what matters first: the 14 days, and without any work one list by "zuletzt"', async () => {
      const mock = await startMock();
      mock.state.projects = worked({ [APFEL]: [14, 20], [BERG]: [13] });
      const v = await start(mock, '/?ansicht=wichtig');
      const { page } = v;
      assert.deepEqual(await names(page, '.v-big'), [BERG]);
      assert.deepEqual(await page.locator('.c-why').allTextContents(), ['Vor 13 Tagen, an 1 Tag in den letzten 2 Wochen']);
      mock.state.projects = worked({ [APFEL]: [14, 20] });
      await page.reload();
      await ready(page);
      assert.equal(await page.locator('.v-big').count(), 0);
      assert.deepEqual(await page.locator('.grp > [data-k=text]').allTextContents(), ['Alle Projekte']);
      assert.deepEqual(await names(page, '.v-small'), [NORD, STERN, APFEL, ZEIT, BERG, MUELLER, PROBE]);
      // a source that does not tell the days counts with the day of "zuletzt"
      mock.state.projects = sampleProjects();
      await page.reload();
      await ready(page);
      assert.deepEqual(await names(page, '.v-big'), [NORD, STERN, APFEL, ZEIT]);
      assert.match((await page.locator('.c-why').allTextContents())[0], /^Zuletzt heute bearbeitet$/);
      await finish(mock, v);
    });

    test('the sorting by work: default only in "Wichtiges zuerst", kept in address and browser only when chosen', async () => {
      const mock = await startMock();
      mock.state.projects = worked({ [ZEIT]: [0, 1, 2], [APFEL]: [0] });
      const v = await start(mock);
      const { page } = v;
      const sorting = () => page.getAttribute('.sortbtn', 'aria-label');
      const BY_WORK = 'Sortiert nach: Oft bearbeitet', BY_NAME = 'Sortiert nach: Name';
      assert.equal(await sorting(), BY_NAME);
      await page.click('.views a[data-k="wichtig"]');
      assert.deepEqual([await sorting(), await query(page)], [BY_WORK, '?ansicht=wichtig']);
      // the name chosen here is not the default, so it stands in the address and stays
      await sortBy(page, 'name');
      assert.deepEqual([await sorting(), await query(page)], [BY_NAME, '?ansicht=wichtig&sortiert=name']);
      await page.reload();
      await ready(page);
      assert.equal(await sorting(), BY_NAME);
      await page.click('.views a[data-k="zeilen"]');
      assert.deepEqual([await sorting(), await query(page)], [BY_NAME, '?ansicht=zeilen']);
      await page.goBack();
      await page.waitForSelector('.v-small');
      assert.deepEqual([await sorting(), await query(page)], [BY_NAME, '?ansicht=wichtig&sortiert=name']);
      // back to the default: nothing is chosen any more
      await sortBy(page, 'arbeit');
      assert.deepEqual([await sorting(), await query(page)], [BY_WORK, '?ansicht=wichtig']);
      await page.click('.views a[data-k="zeilen"]');
      assert.deepEqual([await sorting(), await query(page)], [BY_NAME, '?ansicht=zeilen']);
      // in the other views it is a choice like any other, with the note under the name
      await sortBy(page, 'arbeit');
      assert.deepEqual([await sorting(), await query(page)], [BY_WORK, '?ansicht=zeilen&sortiert=arbeit']);
      assert.deepEqual((await names(page)).slice(0, 2), [ZEIT, APFEL]);
      assert.deepEqual((await page.locator('.ago').allTextContents()).slice(0, 2), ['an 3 Tagen, zuletzt heute', 'an 1 Tag, zuletzt heute']);
      await page.click('.views a[data-k="wichtig"]');
      assert.deepEqual([await sorting(), await query(page)], [BY_WORK, '?ansicht=wichtig']);
      await page.reload();
      await ready(page);
      await page.click('.views a[data-k="kacheln"]');
      assert.deepEqual([await sorting(), await query(page)], [BY_WORK, '?ansicht=kacheln&sortiert=arbeit']);
      await v.done();
      // the store of before held "name" also when nobody had chosen it
      for (const [kept, expected] of [[{ ansicht: 'wichtig', sortiert: 'name' }, BY_WORK], [{ ansicht: 'wichtig', sortiert: 'roadmap' }, 'Sortiert nach: Offene Roadmap']]) {
        const w = await start(mock, '/?ansicht=wichtig', { init: `localStorage.setItem('projektseite-uebersicht', '${JSON.stringify(kept)}')` });
        assert.equal(await w.page.getAttribute('.sortbtn', 'aria-label'), expected);
        assert.deepEqual(w.problems, []);
        await w.done();
      }
      await mock.close();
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
      assert.equal(await focused(), 'sortiert=arbeit');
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
        const top = () => boxes(page, '.lib, .stage, .waitline, .controls, .controls .seg, .sortbtn, .rowhead');
        const kept = await top();
        release();
        await ready(page);
        assert.deepEqual(await top(), kept, ansicht);
        assert.equal(await page.locator('.skel').count(), 0);
        await v.done();
      }
      await mock.close();
    });

    test('eight projects fit on one screen: the shelves with their stage, and each list by itself', async () => {
      const mock = await startMock();
      mock.state.projects = [...mock.state.projects, { ...sampleProjects()[3], ordner: 'Otter', pfad: 'otter' }];
      const v = await start(mock, '/');
      const { page } = v;
      const first = await page.locator('.shelf.first').boundingBox();
      assert.ok(first.y + first.height <= 900, 'the first shelf stands whole in the window at 1440 x 900, ends at ' + (first.y + first.height));
      await page.click('.views a[data-k="zeilen"]');
      assert.ok((await page.locator('.ovbody').boundingBox()).height <= 900, 'rows at 1440 x 900');
      await page.setViewportSize({ width: 5120, height: 1300 });
      for (const ansicht of ['zeilen', 'kacheln']) {
        await page.click('.views a[data-k="' + ansicht + '"]');
        assert.ok((await page.locator('.ovbody').boundingBox()).height <= 1300, ansicht + ' at 5120 x 1300');
      }
      await finish(mock, v);
    });

    for (const [width, height, mode] of [[390, 844, 'dark'], [1080, 800, 'light'], [1440, 900, 'dark'], [2560, 1300, 'light'], [5120, 1300, 'dark']]) {
      test(`fourteen projects in every view, ${width} px ${mode}`, async () => {
        const mock = await startMock({ security: urgentSecurity() });
        const extra = ['Amsel', 'Dachs', 'Elster', 'Fuchs', 'Igel', 'Luchs', 'Otter'];
        mock.state.projects = [...mock.state.projects, ...extra.map((ordner, i) => ({ ...sampleProjects()[i], ordner, pfad: ordner.toLowerCase() }))];
        const v = await start(mock, undefined, { width, height, mode });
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
