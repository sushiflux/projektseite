// The page of a project: what to do in the wide column, the rest beside it, their numbers, their lists and how they behave with nothing,
// one entry and very many. All names are invented. Runs as part of check.mjs, which hands over its helpers.
import { sampleProjects, sampleRoadmap, sampleSecurity, urgentSecurity, securityOf, mockupPoints, finding, checked } from './mock.mjs';

const KINDS = ['roadmap', 'mockups', 'sicherheit', 'changelog'];
const LONG = 'Ein sehr langer Titel, der in einer Kachel über mehrere Zeilen läuft und trotzdem weder abschneidet noch etwas verschiebt';
const WORD = 'Zusammengesetzteswortohnejedetrennstellediezubreitwäre'.repeat(2);

/** Zeitwerk with `n` entries in every list. */
function filled(n) {
  const open = Math.ceil(n / 2), build = n - open;
  const points = mockupPoints(open, build).map((x, i) => (i % 3 ? x : { ...x, name: i ? LONG : WORD }));
  const zahlen = { alle: n + 5, offen: open, bau: build, fertig: 5, namen: [] };
  const projects = sampleProjects().map((p) => (p.ordner !== 'Zeitwerk' ? p : { ...p, mockups: { zahlen, bild: null } }));
  const mocks = { ordner: 'Zeitwerk', pfad: 'zeitwerk', zahlen, punkte: points };
  const punkte = Array.from({ length: n }, (x, i) => ({ nummer: '3.' + (i + 1), stand: i % 2 ? 'arbeit' : 'offen', titel: i % 3 ? 'Schritt ' + (i + 1) : i ? LONG : WORD, phase: null, mehr: null, datum: null }));
  const road = { zahlen: { alle: n + 1, offen: Math.ceil(n / 2), arbeit: Math.floor(n / 2), fertig: 1 }, punkte: [...punkte, { nummer: '1.1', stand: 'fertig', titel: 'Erledigt', phase: null, mehr: null, datum: null }], gekuerzt: false };
  const security = sampleSecurity();
  security.projekte.Zeitwerk = checked(Array.from({ length: n }, (x, i) => finding(i % 2 ? 'luecke' : 'dringend', 'paket-' + String(i + 1).padStart(2, '0') + (i % 3 ? '' : '-mit-einem-sehr-langen-namen-der-umbricht'), { wo: ['teil-' + i + '/package-lock.json'] })));
  return { projects, road, security, mocks };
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
  const tiles = (page) => page.$$eval('.game .tile4', (els) => els.map((e) => {
    const r = e.getBoundingClientRect();
    return { kind: e.getAttribute('data-k'), x: Math.round(r.x), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height) };
  }));
  const tall = (page) => page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  const tile = (page, kind) => page.locator('.game .area-' + kind);
  const numbers = async (page, kind) => (await tile(page, kind).locator('.nc').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
  const scroller = (page, kind) => tile(page, kind).locator('.tscroll').evaluate((e) => ({ scrolls: e.scrollHeight - e.clientHeight, at: e.scrollTop,
    tab: e.getAttribute('tabindex'), role: e.getAttribute('role'), label: e.getAttribute('aria-label'), more: e.parentElement.className }));

  describe('the page of a project: its four blocks', { concurrency: 8 }, () => {
    for (const [width, height] of [[390, 844], [768, 1024], [1080, 800], [1440, 900], [1920, 1080]]) {
      for (const mode of ['light', 'dark']) {
        test(`${width} px ${mode}: order, grid, numbers and no bar`, async () => {
          const { mock, v, page } = await start({ security: urgentSecurity() }, '/zeitwerk/', { width, height, mode });
          const label = width + ' ' + mode;
          const at = await tiles(page);
          assert.deepEqual(at.map((t) => t.kind), KINDS, label);
          if (width >= 1080) {
            // roadmap above mockups in the wide column, security above the changelog beside them
            const wide = width >= 1900; // there roadmap and mockups stand side by side
            assert.deepEqual([wide ? at[0].y : at[0].x, at[0].w, at[2].x, at[2].w, at[0].y], [wide ? at[1].y : at[1].x, at[1].w, at[3].x, at[3].w, at[2].y], label + ': not in columns');
            assert.ok(at[2].x >= at[wide ? 1 : 0].x + at[0].w && (wide || (at[0].w > at[2].w * 1.2 && at[1].y > at[0].y)) && at[3].y > at[2].y, label);
          } else if (width < 768) {
            assert.equal(new Set(at.map((t) => t.x + ' ' + t.w)).size, 1, label + ': not one column');
            assert.ok(at.every((t, i) => !i || t.y > at[i - 1].y), label + ': order in one column');
            // nothing scrolls inside a tile
            assert.deepEqual(await page.$$eval('.tscroll', (els) => els.map((e) => [e.scrollHeight - e.clientHeight, e.getAttribute('tabindex')])), await page.$$eval('.tscroll', (els) => els.map(() => [0, '-1'])), label);
          }
          assert.equal(await page.locator('main :is(.bars, .shares)').count(), 0, label + ': a bar is left');
          assert.equal(await page.locator('.game .tnum').count(), 4, label);
          assert.equal(await page.locator('.game img:not(.brand img)').count(), 0, label + ': a picture');
          assert.deepEqual(await numbers(page, 'mockups'), ['11 offen', '24 in Arbeit', '85 fertig']);
          assert.deepEqual(await numbers(page, 'changelog'), ['0 offen', '3 fertig']);
          // two cards fill the row as three do: no hole between them
          const pair = (await boxes(page, '.area-changelog .nc')).map((b) => b.split(',').map(Number)); // x, y, width, height
          assert.ok(pair[1][0] - (pair[0][0] + pair[0][2]) < 10, label + ': a gap between the changelog cards');
          assert.deepEqual(await numbers(page, 'roadmap'), ['1111 offen', '88 in Arbeit', '51 fertig']);
          assert.deepEqual(await numbers(page, 'sicherheit'), ['1 dringend', '0 Lücken', '1 Update', '0 beim Hersteller']);
          assert.equal(await tile(page, 'changelog').locator('.tlist li').count(), 40, label + ': not every version');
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
        assert.equal(await page.locator('.game .tnum .ncs').count(), 4, display);
        await finish(mock, v);
      }
    });

    test('mockups and roadmap: every title with its state, open first, and each line leads to its entry', async () => {
      const road = sampleRoadmap(2);
      road.punkte = [...road.punkte].reverse();
      const { mock, v, page } = await start({ road }, '/sternwarte/');
      const mock_ = tile(page, 'mockups');
      await mock_.locator('.tlist.small').waitFor();
      assert.deepEqual(await mock_.locator('.tlist .is').allTextContents(), ['offen', ...Array(6).fill('in Arbeit'), ...Array(7).fill('fertig')]);
      assert.deepEqual(await mock_.locator('.tlist a').evaluateAll((els) => els.slice(0, 3).map((e) => e.getAttribute('href'))),
        ['/sternwarte/mockups/#thema-1', '/sternwarte/mockups/#thema-2', '/sternwarte/mockups/#thema-3']);
      assert.deepEqual((await mock_.locator('.tlist .tx.num').allTextContents()).slice(0, 4), ['1Die neue Startseite', '2Ansicht 2', '3Ansicht 3', 'Ansicht 4']);
      // headings only: nothing of the longer text
      assert.doesNotMatch(await mock_.textContent(), /Worum es geht/);
      const steps = tile(page, 'roadmap');
      assert.deepEqual(await steps.locator('.tlist .tx b').allTextContents(), ['2.3', '2.2', '2.1', '1.2', '1.1']);
      assert.deepEqual(await steps.locator('.tlist .is').allTextContents(), ['offen', 'offen', 'in Arbeit', 'fertig', 'fertig']);
      // what is open or in progress is said large, the same in both tiles; finished entries are calmer
      const looks = await page.$$eval('.game .tlist.big .is', (els) => [...new Set(els.map((e) => getComputedStyle(e).fontWeight + ' ' + getComputedStyle(e).fontSize))]);
      assert.deepEqual(looks, ['600 15px']);
      const ink = (sel) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).color);
      assert.notEqual(await ink('.area-roadmap .tlist li.done .tx'), await ink('.area-roadmap .tlist li:not(.done) .tx'));
      await steps.locator('.tlist a').nth(2).click();
      await page.waitForSelector('#rg-arbeit .rl li.aimed');
      assert.equal(new URL(page.url()).pathname + new URL(page.url()).hash, '/sternwarte/roadmap/#punkt-2.1');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'punkt-2.1');
      await page.goBack();
      await ready(page);
      await tile(page, 'mockups').locator('.tlist a').first().click();
      await page.waitForSelector('#stub');
      assert.equal(new URL(page.url()).pathname + new URL(page.url()).hash, '/sternwarte/mockups/#thema-1');
      await finish(mock, v);
    });

    test('changelog: every version newest first, with the written short text or one made from its entries', async () => {
      const versions = [
        { v: 'vNEXT', kanal: 'nightly', datum: '', blocks: [{ t: 'li', s: '✨ **Neu:** Am 3. Mai kommt z. B. die Suche. Mehr dazu unten.' }, { t: 'li', s: '✨ **Neu:** Noch etwas' },
          { t: 'li', s: '🔧 **Fixed:** A third line' }] },
        { v: 'v2026.12.2.0.1', kanal: 'release', datum: '2026-12-02', kurz: 'Alles läuft jetzt <b>ruhiger</b>.', blocks: [{ t: 'li', s: 'egal' }] },
        { v: 'v2026.12.1.0.1', kanal: 'beta', datum: '2026-12-01', blocks: [{ t: 'li', s: '🗑️ **Entfernt:** Ein alter Schalter' }] },
      ];
      const { mock, v, page } = await start({ versions }, '/sternwarte/');
      const log = tile(page, 'changelog');
      await log.locator('.tlist').waitFor();
      assert.deepEqual(await log.locator('.veh b').allTextContents(), ['Nächste Version', 'v2026.12.2.0.1', 'v2026.12.1.0.1']);
      assert.deepEqual(await log.locator('.vek').allTextContents(), [
        '2 neu, 1 behoben. Am 3. Mai kommt z. B. die Suche. Und 2 weitere Änderungen.', 'Alles läuft jetzt <b>ruhiger</b>.', '1 entfernt. Ein alter Schalter.']);
      assert.match(await log.locator('.veh span').first().textContent(), /noch nicht veröffentlicht/);
      assert.equal(await log.locator('.vek b').count(), 0);
      await log.locator('a.ve').nth(2).click();
      await page.waitForSelector('.rtext');
      assert.equal(new URL(page.url()).search.includes('v=beta'), true);
      assert.equal(await page.textContent('.vh h2'), 'v2026.12.1.0.1');
      await finish(mock, v);
    });

    test('security: every finding, updates too, urgent first, with what it is and what to do', async () => {
      const { mock, v, page } = await start({ security: urgentSecurity() }, '/apfelkiste/', { width: 1440 });
      const card = tile(page, 'sicherheit');
      assert.deepEqual(await card.locator('.tlist .tx .nam').allTextContents(), ['farb-helfer', 'foto-kit', 'zip-lesen', 'Node.js', 'React', 'Tailwind CSS', 'TypeScript', 'Vite']);
      assert.deepEqual(await card.locator('.tlist .is').allTextContents(), ['dringend', 'dringend', 'Lücke', 'Support endet', ...Array(4).fill('Update')]);
      const react = card.locator('.tlist li', { hasText: 'React' });
      assert.match((await react.textContent()).replace(/\s+/g, ' '), /2\.4\.13\.0\.0.*npm-Paket\. Neuere Version, keine Lücke, die zählt\..*Auf 3\.0\.0 aktualisieren/);
      await react.locator('a').click();
      await page.waitForSelector('.up.aimed');
      assert.equal(await page.textContent('.up.aimed h3'), 'React');
      assert.equal(await page.evaluate(() => document.activeElement.querySelector('h3')?.textContent), 'React');
      await finish(mock, v);
    });

    for (const [width, height] of [[360, 740], [900, 700], [1440, 900], [2560, 1300]]) {
      test(`${width} px: the copy buttons stay under the scrolling list, and only they are clickable there`, async () => {
        const state = filled(40);
        state.security.projekte.Zeitwerk = checked([...state.security.projekte.Zeitwerk.funde, ...Array.from({ length: 9 }, (x, i) => finding('update', 'neu-' + i))]);
        const { mock, v, page } = await start(state, '/zeitwerk/', { width, height });
        const card = tile(page, 'sicherheit');
        const buttons = card.locator('.copyrow .btn');
        assert.deepEqual(await buttons.allInnerTexts().then((x) => x.map((s) => s.trim())), ['Alles kopieren', 'Lücken kopieren', 'Updates kopieren']);
        const [frame, list, first, second, third] = await Promise.all([card, card.locator('.tbox'), buttons.nth(0), buttons.nth(1), buttons.nth(2)].map((l) => l.boundingBox()));
        assert.ok(first.y >= list.y + list.height - 1 && second.y >= first.y + first.height && (width === 900 ? third.y >= second.y + second.height && third.x === second.x : second.y === third.y && second.x + second.width <= third.x), 'the buttons are not below the list, the one for both above the others');
        assert.ok(third.x + third.width <= frame.x + frame.width && first.x >= frame.x && third.y + third.height <= frame.y + frame.height, 'the buttons stick out');
        for (const i of [0, 1, 2]) {
          assert.ok(await buttons.nth(i).evaluate((e) => { e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), 'the link of the tile lies over a button');
          assert.ok(await buttons.nth(i).evaluate((e) => e.scrollWidth <= e.clientWidth && [...e.querySelectorAll('.l1, .l2')].every((s) => s.getBoundingClientRect().width <= e.clientWidth - 12)), 'a label is squeezed');
        }
        if (width >= 900) {
          const still = () => boxes(page, '.game .thead, .game .tnum, .game .area, .game .copyrow .btn');
          const calm = await still();
          await card.locator('.tscroll').evaluate((e) => { e.scrollTop = e.scrollHeight; });
          assert.deepEqual(await still(), calm, 'scrolling the list moved the buttons');
        }
        await inspect(page, 'copy buttons ' + width); await shot(page, `copy-${width}`);
        await finish(mock, v);
      });
    }

    test('a changelog entry of a megabyte of brackets does not stop the page', async () => {
      const long = '['.repeat(1024 * 1024);
      const versions = [
        { v: 'v2026.12.3.0.1', kanal: 'nightly', datum: '', blocks: [{ t: 'li', s: '✨ **Neu:** ' + long }] },
        { v: 'v2026.12.2.0.1', kanal: 'nightly', datum: '', blocks: [{ t: 'p', s: '[a]('.repeat(256 * 1024) }] },
        { v: 'v2026.12.1.0.1', kanal: 'nightly', datum: '', blocks: [{ t: 'li', s: '**Neu:**' + ' '.repeat(1024 * 1024) + '\n.' }, { t: 'li', s: 'a. '.repeat(300000) }] },
        { v: 'v2026.12.0.0.1', kanal: 'nightly', datum: '', blocks: [{ t: 'li', s: 'Ein [Link](https://example.org), `Code` und **fett** wie immer.' }] },
      ];
      const mock = await startMock({ versions });
      const v = await open(mock);
      let started = Date.now();
      await v.go('/sternwarte/');
      await v.page.locator('.area-changelog .tlist').waitFor({ timeout: 20000 });
      assert.ok(Date.now() - started < 5000, 'the tile took ' + (Date.now() - started) + ' ms');
      const short = await v.page.locator('.area-changelog .vek').allTextContents();
      assert.ok(short.every((text) => text.length < 2100), 'a summary is not shortened');
      assert.equal(short[3], 'Ein Link, Code und fett wie immer.');
      started = Date.now();
      await v.go('/sternwarte/changelog/?v=alle%3Av2026.12.3.0.1');
      await v.page.waitForSelector('.rtext h2');
      assert.ok(Date.now() - started < 5000, 'the full text took ' + (Date.now() - started) + ' ms');
      assert.ok((await v.page.textContent('.rtext')).includes(long), 'the entry is not shown in full');
      await finish(mock, v);
    });

    test('a list that cannot be loaded is said in its tile, the others stay', async () => {
      const mock = await startMock({ failMockups: true });
      const v = await open(mock);
      await v.go('/sternwarte/');
      await v.page.waitForFunction(() => /konnten nicht geladen/.test(document.querySelector('.area-mockups')?.textContent || ''));
      await v.page.locator('.area-changelog .tlist').waitFor();
      await v.page.locator('.area-roadmap .tlist >> nth=0').waitFor();
      mock.state.failMockups = false;
      await refresh(v.page);
      await v.page.locator('.area-mockups .tlist >> nth=0').waitFor();
      await v.done();
      await mock.close();
    });

    for (const [n, mode] of [[0, 'light'], [1, 'dark'], [40, 'light'], [40, 'dark']]) {
      test(`${n} entries, ${mode}: two columns, lists scroll inside them`, async () => {
        for (const [width, height] of [[1440, 900], [1920, 1080], [1080, 800]]) {
          const { mock, v, page } = await start(filled(n), '/zeitwerk/', { width, height, mode });
          const label = `${n} entries ${width} ${mode}`;
          const at = await tiles(page);
          // on a wide screen roadmap and mockups stand side by side
          assert.deepEqual(width < 1900 ? [at[0].x, at[0].w, at[2].x, at[2].w] : [at[0].y, at[0].w, at[2].x, at[2].w], width < 1900 ? [at[1].x, at[1].w, at[3].x, at[3].w] : [at[1].y, at[1].w, at[3].x, at[3].w], label + ': not in columns');
          assert.ok(at.every((t) => t.h < 900), label + ': a block grows with its list ' + JSON.stringify(at));
          await inspect(page, label); await shot(page, `tiles-${n}-${width}-${mode}`);
          for (const kind of ['sicherheit', 'mockups', 'roadmap']) {
            // the roadmap also lists its one finished step
            const rows = await tile(page, kind).locator('.tlist li').count();
            assert.equal(rows, kind === 'roadmap' ? n + 1 : n, label + ' ' + kind);
            if (!rows) assert.equal(await tile(page, kind).locator('.tscroll').count(), 0, label);
          }
          if (n === 0) {
            for (const kind of ['mockups', 'roadmap']) assert.equal(await tile(page, kind).locator('.alldone').textContent(), 'Alles fertigNichts ist offen oder in Arbeit.', kind);
          }
          if (n === 40) {
            const head = () => boxes(page, '.game .thead, .game .tnum, .game .area');
            const still = await head();
            for (const kind of ['sicherheit', 'mockups', 'roadmap']) {
              const s = await scroller(page, kind);
              assert.ok(s.scrolls > 100, label + ' ' + kind + ': does not scroll');
              assert.deepEqual([s.tab, s.role, s.label !== '', s.more], ['0', 'region', true, 'tbox more-down'], label + ' ' + kind);
              await tile(page, kind).locator('.tscroll').evaluate((e) => e.focus({ preventScroll: true }));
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
        assert.deepEqual([await all.textContent(), await all.getAttribute('href')], ['Alle ' + (kind === 'roadmap' ? 41 : 40) + ' anzeigen', '/zeitwerk/' + to + '/']);
      }
      await inspect(page, 'phone 40'); await shot(page, 'tiles-40-390');
      await finish(mock, v);
      const one = await start({ ...filled(1), versions: [] }, '/zeitwerk/', { width: 390, height: 844 });
      assert.equal(await one.page.locator('a.alle').count(), 0);
      await finish(one.mock, one.v);
    });

    test('roadmap: each step says what is done in it, a bare name carries its phase', async () => {
      const at = (nummer, stand, phase, titel, mehr) => ({ nummer, stand, phase, titel, mehr, datum: null });
      const punkte = [
        at('7.2', 'arbeit', 'Probe auf dem Server', 'Adresse, HTTPS, Mail', 'Ziel: erreichbar für Browser und Programm (außerhalb ist https Pflicht)\nFertig, wenn: Anmeldung läuft'),
        at('4.8', 'arbeit', 'Phase 4: Gemeinschaft', 'Abschluss', 'Stand: fast fertig\n• Ziel: Alles ist geprüft und\nbeschrieben. Mehr dazu unten.'),
        at('5.9', 'offen', 'Phase 5 – Punkte', 'Abschluss', 'Ziel: Messung. Fertig wenn: gemessen'),
        at('5.1', 'offen', null, 'Knopf: groß', 'In Arbeit. Seit gestern.\nVeröffentlicht als Nightly\nDer Knopf wird größer. Danach kommt mehr.'),
        at('5.2', 'offen', null, 'Nur ein Name', 'Fertig, wenn alles geht.\n○ Noch zu tun'),
        at('5.3', 'offen', null, 'Langes Ziel', 'Ziel: ' + 'sehr viele Worte '.repeat(30)),
        at('5.4', 'offen', null, 'Zeichen', 'Ziel: <img src=x onerror="document.title=1"> bleibt Text'),
        at('1.1', 'fertig', 'Phasen', 'Fundament', null),
        at('1.2', 'fertig', 'Phase 1: Anfang', 'Gerüst (vorgezogen 2026-12-26)', 'Ziel: Ein Anfang')];
      const road = { zahlen: { alle: 9, offen: 5, arbeit: 2, fertig: 2 }, punkte, gekuerzt: false };
      for (const width of [1440, 360]) {
        const { mock, v, page } = await start({ road }, '/sternwarte/', { width });
        const card = tile(page, 'roadmap');
        await card.locator('.tlist.big').waitFor();
        const rows = Object.fromEntries(await card.locator('.tx.num').evaluateAll((els) => els.map((e) => [e.querySelector('b').textContent, e.querySelector(':scope > span').textContent])));
        const { 5.3: long, ...rest } = rows;
        assert.deepEqual(rest, {
          7.2: 'Adresse, HTTPS, Mail: erreichbar für Browser und Programm', 4.8: 'Abschluss Phase 4 (Gemeinschaft): Alles ist geprüft und beschrieben',
          5.9: 'Abschluss Phase 5 (Punkte): Messung', 5.1: 'Knopf: groß – Der Knopf wird größer', 5.2: 'Nur ein Name',
          5.4: 'Zeichen: <img src=x onerror="document.title=1"> bleibt Text', 1.1: 'Fundament Phase 1', 1.2: 'Gerüst: Ein Anfang' });
        assert.match(long, /^Langes Ziel: sehr viele .* …$/);
        assert.ok(long.length < 150, 'not short: ' + long.length);
        await inspect(page, 'short texts ' + width); await shot(page, 'roadmap-short-' + width);
        // one level deeper: the finished line says the same, unfolded its whole text instead
        await v.go('/sternwarte/roadmap/');
        await ready(page);
        const line = page.locator('.fl[data-line="1.2"]');
        assert.equal(await line.locator('.ft').textContent(), 'Gerüst: Ein Anfang');
        await line.click();
        assert.equal(await line.locator('.ft').textContent(), 'Gerüst');
        assert.match(await page.locator('#punkt-1\\.2 .fm').textContent(), /Ziel: Ein Anfang/);
        await finish(mock, v);
      }
    });

    test('nothing jumps while the roadmap and the check are still on their way', async () => {
      const { mock, v, page } = await start({ roadDelay: 4000, secFail: 'hang' }, '/sternwarte/', { width: 1440 });
      assert.equal(await tile(page, 'roadmap').locator('.tline').textContent(), 'Die Punkte werden gelesen.');
      const frame = () => boxes(page, '.game .tile4, .game .thead, .game .tnum');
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
      assert.deepEqual(await page.locator('.game .lead b').allTextContents(), ['–', '–', '–', '–']);
      assert.equal(await page.locator('.game a').count(), 0);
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
