// The library beside every page (search, filter, what each project has to do, the drawer on a phone), the shelves as the
// default view of the overview, and the colours of the stages and covers. All names are invented. Runs as part of
// check.mjs, which hands over its helpers.
import { brands, checked, finding, sampleAccount, sampleProjects, securityOf } from './mock.mjs';

const STORE = 'projektseite-uebersicht';
const day = (ago) => { const d = new Date(); d.setDate(d.getDate() - ago); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
/** The sample projects with the days they were worked on; who is not named was not. */
const worked = (ages, projects = sampleProjects()) => projects.map((p) => ({ ...p, arbeitstage: (ages[p.ordner] || []).map(day) }));
const many = (group, n) => Array.from({ length: n }, (x, i) => finding(group, group + '-' + i));
const quiet = (p) => ({ ...p, mockups: null, liste: null });

function register({ describe, test, assert, open, startMock, ready, refresh, boxes, inspect, shot }) {
  const start = async (state, path = '/', options) => {
    const mock = await startMock(state);
    const v = await open(mock, options);
    await v.go(path);
    await ready(v.page);
    return { mock, v, page: v.page };
  };
  const finish = async (mock, v) => {
    assert.deepEqual(v.problems, []);
    await v.done();
    await mock.close();
  };
  /** name: what stands in its second line: [state, number, word], what is hidden by a lack of room, the title. */
  const rowsOf = async (page) => Object.fromEntries(await page.$$eval('.lib .book', (els) => els.map((e) => [e.querySelector('.bt b').textContent, {
    facts: [...e.querySelectorAll('.bi')].map((x) => [x.getAttribute('data-st') || '', x.querySelector('.bn')?.textContent || '', x.querySelector('.bw').textContent]),
    day: e.querySelector('.bt small')?.textContent || '', title: e.title, height: Math.round(e.getBoundingClientRect().height),
    cut: e.querySelector('.bf2').scrollWidth > e.querySelector('.bf2').clientWidth,
  }])));
  const shown = (page) => page.$$eval('.lib .book .bt b', (els) => els.map((e) => e.textContent));

  describe('the library', { concurrency: 8 }, () => {
    test('two lines per project: holes and updates together, updates alone, nothing, never checked; all equally high', async () => {
      const projects = sampleProjects().map((p) => (['Zeitwerk', 'Sternwarte'].includes(p.ordner) ? p : quiet(p)));
      const security = securityOf({
        Apfelkiste: checked([...many('luecke', 2), ...many('update', 31)]),
        'Bergblick-Verwaltungsportal': checked(many('update', 1)),
        'Müller': checked([]),
        'Probe;P': checked([], { stand: 'fehler', geprueft: null, fehler: 'Nicht lesbar.' }),
        Sternwarte: checked([...many('dringend', 3), ...many('luecke', 12), ...many('update', 140), ...many('ende', 2)]),
        // only the vendor can close it: nothing to do here
        Zeitwerk: checked([finding('luecke', 'ohne', { ziel: null, meldungen: [{ ...finding('luecke', 'x').meldungen[0], behoben: null }] })]),
      });
      const { mock, v, page } = await start({ projects: worked({ Apfelkiste: [0], Sternwarte: [1, 2, 3], 'Müller': [6] }, projects), security });
      const got = await rowsOf(page);
      assert.deepEqual(got.Apfelkiste.facts, [['luecke', '2', 'Lücken'], ['update', '31', 'Updates']]);
      assert.deepEqual(got['Bergblick-Verwaltungsportal'].facts, [['update', '1', 'Update']]);
      assert.deepEqual(got['Müller'].facts, [['', '', 'alles aktuell']]);
      assert.deepEqual(got.Nordlicht.facts, [['never', '', 'noch nie geprüft']]);
      // most important first, and nothing is dropped for a lack of room: sign and number stay, the words are in the title
      assert.deepEqual(got.Sternwarte.facts.map((x) => x[0]), ['dringend', 'luecke', 'offen', 'update', 'ende']);
      assert.match(got.Sternwarte.title, /^Sternwarte: 3 dringend, 12 Lücken, wartet, 140 Updates, 2 laufen aus$/);
      assert.deepEqual(got.Zeitwerk.facts, [['offen', '11', 'wartet']]);
      assert.equal(got['Probe;P'].facts[0][0] === 'warn' || got['Probe;P'].facts[0][0] === 'never', true);
      assert.doesNotMatch(got['Probe;P'].title, /aktuell|nichts/);
      assert.deepEqual([got.Apfelkiste.day, got.Sternwarte.day, got['Müller'].day], ['heute', 'gestern', (() => { const [, m, d] = day(6).split('-'); return d + '.' + m + '.'; })()]);
      assert.equal(new Set(Object.values(got).map((x) => x.height)).size, 1, JSON.stringify(got));
      assert.deepEqual(Object.entries(got).filter(([, x]) => x.cut).map(([n]) => n), []);
      // each state has its sign, so that it is not told by colour alone
      assert.equal(await page.$$eval('.lib .bi[data-st]', (els) => els.filter((e) => !e.querySelector('svg')).length), 0);
      await inspect(page, 'library rows'); await shot(page, 'library-rows');
      await finish(mock, v);
    });

    test('„alles aktuell“ only after a check that ran and is fresh', async () => {
      const cases = [[checked([]), 'alles aktuell'], [checked([], { alt: true, geprueft: new Date(Date.now() - 6 * 86400000).toISOString() }), 'Prüfung veraltet'],
        [checked([], { stand: 'fehler', fehler: 'x' }), 'Prüfung gescheitert'], [checked([], { luecken_im_blick: ['Ein Teil.'] }), 'nichts gefunden, teils ungeprüft'], [checked([], { stand: 'nichts', geprueft: null }), 'nichts zu prüfen']];
      for (const [result, says] of cases) {
        const { mock, v, page } = await start({ projects: sampleProjects().map(quiet), security: securityOf({ Apfelkiste: result }) });
        assert.equal((await rowsOf(page)).Apfelkiste.facts[0][2], says);
        await finish(mock, v);
      }
    });

    test('eight projects fit a 1440x900 window without scrolling, and the tools stay in sight with forty', async () => {
      const eight = [...sampleProjects(), { ...sampleProjects()[3], ordner: 'Otter', pfad: 'otter' }];
      const { mock, v, page } = await start({ projects: eight });
      const room = () => page.$eval('.lib .groups', (e) => e.scrollHeight - e.clientHeight);
      assert.equal(await page.locator('.lib .book').count(), 8);
      assert.ok(await room() <= 0, 'the list scrolls by ' + await room());
      const tools = await boxes(page, '.lib .tools');
      mock.state.projects = Array.from({ length: 40 }, (x, i) => ({ ...sampleProjects()[i % 7], ordner: 'Projekt ' + i, pfad: 'projekt-' + i }));
      await page.reload();
      await ready(page);
      assert.ok(await room() > 500);
      assert.deepEqual(await boxes(page, '.lib .tools'), tools);
      // the place in the list is kept on the next page
      await page.$eval('.lib .groups', (e) => { e.scrollTop = 400; });
      await page.waitForTimeout(100);
      await page.locator('.lib .book').nth(11).click();
      await ready(page);
      assert.equal(await page.$eval('.lib .groups', (e) => e.scrollTop), 400);
      await finish(mock, v);
    });

    test('search: any part of the name, without accents, Enter opens the first, Escape shows all again', async () => {
      const { mock, v, page } = await start({});
      await page.fill('#suche', 'mull');
      assert.deepEqual(await shown(page), ['Müller']);
      // the page beside it stays as it is
      assert.equal(await page.locator('.covers a.cover').count(), 7);
      await page.fill('#suche', 'gibt es nicht');
      assert.equal(await page.textContent('.lib .groups .none'), 'Kein Projekt passt dazu.');
      await page.press('#suche', 'Escape');
      assert.equal((await shown(page)).length, 7);
      assert.equal(await page.inputValue('#suche'), '');
      // news in the background take neither the words nor the focus away
      await page.fill('#suche', 'WERK');
      await refresh(page);
      await page.waitForTimeout(200);
      assert.deepEqual([await page.inputValue('#suche'), await page.evaluate(() => document.activeElement.id), await shown(page)], ['WERK', 'suche', ['Zeitwerk']]);
      await page.press('#suche', 'Enter');
      await page.waitForURL((u) => u.pathname === '/zeitwerk/');
      await ready(page);
      assert.equal(await page.getAttribute('.lib .book[aria-current]', 'href'), '/zeitwerk/');
      await finish(mock, v);
    });

    test('filter: all, worked on, waiting; counted, kept on the next page, and both groups by the work', async () => {
      const projects = worked({ Zeitwerk: [0], Apfelkiste: [3, 4, 5], Nordlicht: [5] });
      const { mock, v, page } = await start({ projects });
      const filters = () => page.$$eval('.lib .sg', (els) => els.map((e) => e.textContent + (e.getAttribute('aria-pressed') === 'true' ? '!' : '')));
      assert.deepEqual(await filters(), ['Alle7!', 'Aktiv2', 'Wartet3']);
      assert.deepEqual(await page.$$eval('.lib .group', (els) => els.map((e) => [e.querySelector('h2').textContent, e.querySelectorAll('.book').length])), [['Gerade dran', 2], ['Ruht gerade', 5]]);
      await page.click('.lib .sg:has-text("Aktiv")');
      assert.deepEqual((await shown(page)).sort(), ['Apfelkiste', 'Zeitwerk']);
      await page.click('.lib .sg:has-text("Wartet")');
      assert.deepEqual((await shown(page)).sort(), ['Apfelkiste', 'Sternwarte', 'Zeitwerk']);
      await page.click('.lib .book[href="/sternwarte/"]');
      await ready(page);
      assert.deepEqual(await filters(), ['Alle7', 'Aktiv2', 'Wartet3!']);
      await page.focus('.lib .sg');
      await page.keyboard.press('Enter');
      assert.equal((await shown(page)).length, 7);
      await finish(mock, v);
    });

    test('a refresh changes the numbers but never the order; a new project joins at the end', async () => {
      const { mock, v, page } = await start({ projects: worked({ Zeitwerk: [0, 1], Apfelkiste: [0] }) });
      const before = await shown(page);
      mock.state.projects = [...worked({ Apfelkiste: [0, 1, 2, 3], Zeitwerk: [0, 1] }), { ...sampleProjects()[3], ordner: 'Amsel', pfad: 'amsel', arbeitstage: [] }];
      await refresh(page);
      await page.waitForFunction(() => document.querySelectorAll('.lib .book').length === 8);
      assert.deepEqual(await shown(page), [...before, 'Amsel']);
      await finish(mock, v);
    });

    test('on a phone it is a drawer: opened by button, closed by Escape, by a click beside it, and it holds the focus', async () => {
      const { mock, v, page } = await start({}, '/', { width: 390, height: 844 });
      const isOpen = () => page.locator('.lib .drawer').isVisible();
      assert.equal(await isOpen(), false);
      await page.click('.lib .menu');
      assert.equal(await isOpen(), true);
      assert.deepEqual(await page.evaluate(() => [document.querySelector('.menu').getAttribute('aria-expanded'), document.getElementById('main').inert, !!document.activeElement.closest('.lib')]), ['true', true, true]);
      await inspect(page, 'drawer'); await shot(page, 'library-drawer');
      for (let i = 0; i < 40; i++) { await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => !!document.activeElement.closest('.lib')), true, 'the focus left the drawer'); }
      await page.keyboard.press('Escape');
      assert.deepEqual([await isOpen(), await page.evaluate(() => document.activeElement.className)], [false, 'tool menu']);
      await page.click('.lib .menu');
      await page.click('.lib .book >> nth=0');
      await ready(page);
      assert.equal(await isOpen(), false);
      await finish(mock, v);
    });
  });

  describe('the shelves', { concurrency: 8 }, () => {
    const isRegal = (page) => page.locator('.shelves').count().then((n) => n === 1);

    test('the default without a choice; a chosen view is remembered, one from before shows the shelves once', async () => {
      const mock = await startMock();
      const first = await open(mock);
      await first.go('/');
      await ready(first.page);
      assert.equal(await isRegal(first.page), true);
      await first.page.click('.views a[data-k="kacheln"]');
      await first.go('/');
      await ready(first.page);
      assert.equal(await first.page.locator('.v-kacheln').count(), 1, 'the choice is remembered');
      await first.page.click('.views a[data-k="regal"]');
      await first.go('/');
      await ready(first.page);
      assert.equal(await isRegal(first.page), true, 'going back to the shelves is remembered too');
      await first.done();
      // a choice kept by an earlier version
      const old = await open(mock);
      await old.go('/_seite/ueber.html');
      await old.page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ ansicht: 'kacheln', anzeige: 'ring', zeige: 'alle', wahl: null })), STORE);
      await old.go('/');
      await ready(old.page);
      assert.equal(await isRegal(old.page), true);
      await old.page.click('.views a[data-k="kacheln"]');
      await old.page.waitForSelector('.v-kacheln');
      assert.equal(await old.page.locator('.anzeige a[aria-current]').getAttribute('data-k'), 'ring', 'the rest of the old choice holds');
      await old.go('/');
      await ready(old.page);
      assert.equal(await old.page.locator('.v-kacheln').count(), 1);
      // an address that names a view wins in any case
      await old.go('/?ansicht=zeilen');
      await ready(old.page);
      assert.equal(await old.page.locator('.v-zeilen').count(), 1);
      assert.deepEqual([...first.problems, ...old.problems], []);
      await old.done();
      await mock.close();
    });

    test('the stage shows the project worked on most and its next step; the covers say their four areas', async () => {
      const { mock, v, page } = await start({ projects: worked({ Sternwarte: [0, 1, 2, 3], Apfelkiste: [0] }) });
      assert.equal(await page.textContent('.stage .title'), 'Sternwarte');
      assert.match(await page.textContent('.stage .next'), /^Als NächstesDie neue Startseite/);
      assert.deepEqual(await page.$$eval('.stage .facts .fact', (els) => els.map((e) => [e.querySelector('.fk').textContent, e.getAttribute('href')])),
        [['Sicherheit', '/sternwarte/sicherheit/'], ['Mockups', '/sternwarte/mockups/'], ['Changelog', '/sternwarte/changelog/'], ['Roadmap', '/sternwarte/roadmap/']]);
      assert.deepEqual(await page.$$eval('.shelf', (els) => els.map((e) => [e.querySelector('h2').textContent, e.querySelectorAll('a.cover').length])), [['Zuletzt daran gearbeitet', 2], ['Ruht gerade', 5]]);
      const cover = await page.locator('a.cover[href="/sternwarte/"]').ariaSnapshot();
      for (const word of ['Sternwarte', 'Sicherheit', 'Mockups', 'Changelog', 'Roadmap']) assert.ok(cover.includes(word), word + ' in ' + cover);
      await inspect(page, 'shelves');
      await finish(mock, v);
    });

    test('covers are reached and opened by keyboard, with a visible focus', async () => {
      const { mock, v, page } = await start({});
      const wanted = await page.$$eval('a.cover', (els) => els.map((e) => e.getAttribute('href')));
      const seen = [];
      await page.focus('.views a[data-k="wichtig"]');
      for (let i = 0; i < 30 && seen.length < wanted.length; i++) {
        await page.keyboard.press('Tab');
        const at = await page.evaluate(() => { const e = document.activeElement, s = getComputedStyle(e); return e.matches('a.cover') ? [e.getAttribute('href'), s.outlineStyle, parseFloat(s.outlineWidth)] : null; });
        if (!at) continue;
        assert.ok(at[1] === 'solid' && at[2] >= 2, at.join(' '));
        seen.push(at[0]);
      }
      assert.deepEqual(seen, wanted);
      await page.keyboard.press('Enter');
      await page.waitForURL((u) => u.pathname === wanted[wanted.length - 1]);
      await finish(mock, v);
    });
  });

  describe('the colours of a stage', { concurrency: 6 }, () => {
    const colours = (page, selector) => page.$eval(selector, (e) => ['--c1', '--c2'].map((n) => e.style.getPropertyValue(n).trim()));
    const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [.2126, .7152, .0722][i], 0);
    const hue = (hex) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), max = Math.max(r, g, b), d = max - Math.min(r, g, b);
      return d ? (60 * (max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4) + 360) % 360 : -1;
    };

    for (const mode of ['light', 'dark']) {
      test(`from the logo, kept for the next page, petrol without one, white words readable, ${mode}`, async () => {
        const mock = await startMock({ ...brands(worked({ Sternwarte: [0, 1, 2] }), { sternwarte: { logo: 'logo' } }) });
        const v = await open(mock, { mode });
        const { page } = v;
        await v.go('/');
        await ready(page);
        // the drawing is violet: so are both colours of the stage
        await page.waitForFunction(() => document.querySelector('.stage').style.getPropertyValue('--c1') !== '#3a4454');
        const own = await colours(page, '.stage');
        assert.ok(own.every((c) => /^#[0-9a-f]{6}$/.test(c)), own.join());
        assert.ok(hue(own[0]) > 255 && hue(own[0]) < 300, own.join() + ' ' + hue(own[0]));
        const plain = await colours(page, 'a.cover[href="/zeitwerk/"]');
        assert.ok(hue(plain[0]) > 180 && hue(plain[0]) < 205, plain.join());
        assert.notDeepEqual(own, plain);
        // on the next page they are there with the first painting, before the picture has been read again
        await page.addInitScript(() => {
          window.firstColours = [];
          new MutationObserver(() => { const s = document.querySelector('.stage:not(.skel)'); if (s) window.firstColours.push(s.style.getPropertyValue('--c1')); }).observe(document, { childList: true, subtree: true, attributes: true });
        });
        await v.go('/sternwarte/');
        await ready(page);
        assert.deepEqual([...new Set(await page.evaluate(() => window.firstColours))], [own[0]]);
        await inspect(page, 'stage ' + mode);
        assert.deepEqual(v.problems.filter((p) => !/404/.test(p)), []);
        await v.done();
        await mock.close();
      });
    }

    test('whatever colour a logo has, white words keep 4.5 to 1 on the wall behind them', async () => {
      const { mock, v, page } = await start({});
      const found = await page.evaluate(async () => {
        const out = [];
        for (const colour of ['#ffffff', '#000000', '#ffe600', '#ff0000', '#00ff66', '#00e5ff', '#1a1aff', '#ff3ec8', '#8a8a8a', '#d8ffd0', '#0a1f44']) {
          const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), pen = canvas.getContext('2d');
          pen.fillStyle = colour; pen.beginPath(); pen.arc(32, 32, 26, 0, 7); pen.fill();
          const url = '/probe-' + colour.slice(1);
          canvas.naturalWidth = canvas.naturalHeight = 64;
          window.projuvoFarben.learn(url, canvas);
          out.push([colour, window.projuvoFarben.of(url)]);
        }
        return out;
      });
      const stage = page.locator('.stage');
      const weak = [];
      for (const [colour, { c1, c2 }] of found) {
        await stage.evaluate((e, [a, b]) => { e.style.setProperty('--c1', a); e.style.setProperty('--c2', b); }, [c1, c2]);
        // what is painted behind the words: the picture of the stage without its words
        const box = await page.locator('.stage .say').boundingBox();
        await page.$eval('.stage .say', (e) => { e.style.visibility = 'hidden'; });
        const picture = (await page.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: box.height } })).toString('base64');
        await page.$eval('.stage .say', (e) => { e.style.visibility = ''; });
        const reader = await v.context.browser().newContext();
        const other = await reader.newPage();
        const brightest = await other.evaluate(async (src) => {
          const image = new Image(); image.src = 'data:image/png;base64,' + src; await image.decode();
          const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }), pen = canvas.getContext('2d');
          pen.drawImage(image, 0, 0);
          const data = pen.getImageData(0, 0, image.width, image.height).data, all = [];
          const f = (x) => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; };
          for (let i = 0; i < data.length; i += 4) all.push(.2126 * f(data[i]) + .7152 * f(data[i + 1]) + .0722 * f(data[i + 2]));
          return all.sort((a, b) => b - a)[Math.floor(all.length / 200)];
        }, picture);
        await reader.close();
        const ratio = 1.05 / (brightest + .05);
        if (ratio < 4.5) weak.push(colour + ' ' + c1 + ' ' + c2 + ' ' + ratio.toFixed(2));
      }
      assert.deepEqual(weak, []);
      assert.ok(found.every(([, x]) => lum(x.c1) < .7), JSON.stringify(found));
      await finish(mock, v);
    });

    test('the next page shows the projects at once, and the browser keeps nothing about them', async () => {
      const projects = sampleProjects(), { mock, v, page } = await start({ ...brands(projects, { sternwarte: { logo: 'logo' } }) });
      const names = await page.locator('.lib .book').evaluateAll((els) => els.map((e) => e.querySelector('b').textContent));
      const around = () => page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), document.cookie, window.name]).toLowerCase());
      const clean = async (at) => { const all = await around(); for (const p of projects) assert.ok(!all.includes(p.ordner.toLowerCase()) && !all.includes(p.pfad), at + ': ' + p.ordner); };
      await clean('overview');
      for (const at of ['/sternwarte/', '/sternwarte/changelog/', '/sternwarte/roadmap/', '/sternwarte/sicherheit/', '/sicherheit/', '/einstellungen/', '/_seite/ueber.html']) {
        await v.go(at);
        await page.waitForSelector('.lib .book');
        await clean(at);
      }
      // the facts come with the page: without titles and texts, and before any answer
      await page.route('**/_api/projekte', () => {});
      await v.go('/');
      await page.waitForSelector('.lib .book');
      assert.deepEqual((await page.locator('.lib .book b').allTextContents()).sort(), [...names].sort());
      const given = await page.textContent('#projuvo-stand'), list = JSON.parse(given).projekte;
      for (const p of list) {
        assert.deepEqual(Object.keys(p).filter((k) => !['ordner', 'pfad', 'mockups', 'liste', 'zuletzt', 'arbeitstage', 'marke'].includes(k)), []);
        assert.equal(typeof p.liste, 'boolean');
      }
      const titles = projects.flatMap((p) => (p.mockups && p.mockups.zahlen && p.mockups.zahlen.namen) || []);
      assert.ok(titles.length > 0);
      assert.deepEqual(titles.filter((n) => given.includes(n)), []);
      await v.done();
      await mock.close();
    });

    test('what earlier versions kept is removed on the next visit, and nothing in the storage is taken for a project', async () => {
      const old = () => {
        if (window.origin === 'null' || sessionStorage.getItem('once')) return;
        sessionStorage.setItem('once', '1');
        sessionStorage.setItem('projuvo-projekte', JSON.stringify([{ ordner: 'Fremd', pfad: 'fremd' }]));
        sessionStorage.setItem('projuvo-mockups-fremd', '{}');
        sessionStorage.setItem('projuvo-bibliothek', JSON.stringify({ filter: 'aktiv', y: 120 }));
        localStorage.setItem('projuvo-farben', '{"/fremd/_marke/logo-hell":{"c1":"#112233","c2":"#112233","air":0}}');
      };
      for (const at of ['/', '/_seite/ueber.html', '/sternwarte/mockups/']) {
        for (const design of ['modern', 'kachel']) {
          const mock = await startMock({ zentrale: true }), v = await open(mock, { init: old });
          await v.context.addCookies([{ name: 'design', value: design, url: mock.address }]);
          await v.go(at);
          await v.page.waitForLoadState('load');
          await v.page.waitForFunction(() => document.documentElement.dataset.m);
          const left = await v.page.evaluate(() => [localStorage.getItem('projuvo-farben'), ...Object.keys(sessionStorage).filter((k) => /^projuvo-(projekte|mockups|platz)/.test(k))]);
          assert.deepEqual(left, [null], design + ' ' + at);
          if (design === 'modern') {
            await v.page.waitForFunction(() => !/"y"/.test(sessionStorage.getItem('projuvo-bibliothek')));
            assert.equal(await v.page.evaluate(() => JSON.parse(sessionStorage.getItem('projuvo-bibliothek')).filter), 'aktiv');
          }
          assert.doesNotMatch(await v.page.content(), /Fremd/);
          await v.done();
          await mock.close();
        }
      }
    });

    test('the place in the library goes from page to page and is not kept', async () => {
      const { mock, v, page } = await start({}, '/', { height: 420 });
      const y = await page.evaluate(() => { const g = document.querySelector('.lib .groups'); g.scrollTop = 90; return g.scrollTop; });
      assert.ok(y > 0);
      await page.click('.lib .homeRow[href="/sicherheit/"]');
      await ready(page);
      const at = () => page.evaluate(() => [document.querySelector('.lib .groups').scrollTop, sessionStorage.getItem('projuvo-platz')]);
      assert.deepEqual(await at(), [y, null]);
      await page.reload();
      await ready(page);
      assert.deepEqual(await at(), [y, null]);
      await finish(mock, v);
    });

    test('signing out forgets what is kept of the library', async () => {
      const { mock, v, page } = await start({ konto: sampleAccount(), ...brands(sampleProjects(), { sternwarte: { logo: 'logo' } }) }, '/', { init: () => { if (!sessionStorage.getItem('once')) { sessionStorage.setItem('once', '1'); localStorage.setItem('projektseite-konto', '1'); } } });
      await page.waitForSelector('.acctx');
      await page.click('[data-lib=aktiv]');
      await page.click('.acctx');
      await page.waitForURL((u) => u.pathname === '/anmelden/');
      assert.deepEqual(await page.evaluate(() => [localStorage.getItem('projuvo-farben'), sessionStorage.getItem('projuvo-platz'), sessionStorage.getItem('projuvo-bibliothek')]), [null, null, null]);
      await v.done();
      await mock.close();
    });
  });
}

export default { register };
