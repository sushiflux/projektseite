// Headless checks of the pages against the mock server.
//   npm install && npm test          (in this folder)
//   PLAYWRIGHT_FROM=<folder that already has playwright-core> node check.mjs
// PLAYWRIGHT_CHANNEL picks an installed browser; without Playwright's own one Edge is taken.
// PROJEKTSEITE_SHOTS=<folder> additionally writes screenshots.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMock as createMock, sampleProjects, sampleRoadmap, urgentSecurity, securityOf, checked, brands } from './mock.mjs';
import security from './sicherheit.check.mjs';
import house from './haus.check.mjs';
import overview from './uebersicht.check.mjs';
import account from './konto.check.mjs';
import numbers from './zahlen.check.mjs';
import projectPage from './projekt.check.mjs';
import settingsPage from './einstellungen.check.mjs';
import backdrop from './grund.check.mjs';
import logo from './logo.check.mjs';
import widths from './breite.check.mjs';
import stages from './staende.check.mjs';
import libraryPage from './bibliothek.check.mjs';
import designs from './design.check.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(resolve(process.env.PLAYWRIGHT_FROM || here), 'package.json'));
const { chromium } = require('playwright-core');
const SHOTS = process.env.PROJEKTSEITE_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

/** The rows of the overview. The default view, the shelves, has checks of its own (bibliothek.check.mjs). */
const ROWS = '/?ansicht=zeilen';

let browser;
// a failed test must not leave its server open, or the run would never end
const servers = [];
const startMock = async (state) => { const mock = await createMock(state); servers.push(mock); return mock; };
before(async () => {
  const channel = process.env.PLAYWRIGHT_CHANNEL;
  // without Playwright's own browser an installed Edge does the job
  browser = channel ? await chromium.launch({ headless: true, channel })
    : await chromium.launch({ headless: true }).catch(() => chromium.launch({ headless: true, channel: 'msedge' }));
});
after(async () => {
  await browser.close();
  await Promise.all(servers.map((mock) => mock.close().catch(() => {})));
});

/** A page with its own context. Every console error, page error, policy violation and outside request is collected. */
async function open(mock, { width = 1440, height = 900, mode = 'light', context: extra = {}, init } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: mode, reducedMotion: 'reduce', ...extra });
  const problems = [];
  await context.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => console.error('policy: ' + e.violatedDirective + ' ' + e.blockedURI)));
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', (e) => problems.push('page error: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push('console: ' + m.text() + ' ' + (m.location().url || '')); });
  page.on('request', (r) => { if (!r.url().startsWith(mock.address) && !r.url().startsWith('data:')) problems.push('outside request: ' + r.url()); });
  return { page, context, problems, go: (path) => page.goto(mock.address + path), done: () => context.close() };
}
const ready = (page) => page.waitForSelector('main[aria-busy="false"]');
/** The quiet refresh that runs when the tab becomes visible. */
const refresh = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const boxes = (page, selector) => page.$$eval(selector, (els) => els.filter((e) => e.getClientRects().length).map((e) => {
  const r = e.getBoundingClientRect();
  return [r.x, r.y, r.width, r.height].map(Math.round).join(',');
}));
/** The library offers exactly light or dark, the settings and the about page, and nothing opens by itself. */
async function library(page, mode, label) {
  const tools = await page.$$eval('.lib .tools > *', (els) => els.map((e) => e.getAttribute('aria-label')));
  assert.deepEqual(tools, [mode === 'dark' ? 'Helle Ansicht' : 'Dunkle Ansicht', 'Einstellungen', 'Über Projuvo'], label);
  assert.equal(await page.locator('[role="dialog"]').count(), 0, label);
  await homeAt(page, label);
}
/** The way home: wordmark and "Übersicht" first in the library, always at the same place; on a narrow screen the
    wordmark in the slim bar. */
async function homeAt(page, label) {
  const at = await page.evaluate(() => {
    const seen = (e) => e && e.getClientRects().length && getComputedStyle(e).visibility === 'visible';
    const box = (e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.height].map(Math.round); };
    const word = document.querySelector('.lib .brand2'), row = document.querySelector('.lib .homeRow[href="/"]'), slim = innerWidth < 900;
    const first = [...document.querySelectorAll('a[href], button, summary')].filter(seen);
    return { slim, word: seen(word) && box(word), href: word.getAttribute('href'), name: word.getAttribute('aria-label'), first: first[slim ? 1 : 0] === word, row: seen(row) ? box(row) : null, text: row.textContent };
  });
  assert.deepEqual([at.href, at.name, at.first, at.text], ['/', 'Projuvo, zur Übersicht', true, 'Übersicht'], label + ': way home');
  if (at.slim) assert.ok(at.word[1] >= 0 && at.word[1] < 12 && at.word[2] >= 44 && !at.row, label + ': way home ' + JSON.stringify(at));
  else assert.deepEqual([at.word, at.row], [[24, 12, 48], [12, 72, 44]], label + ': way home');
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, name + '.png'), fullPage: true }); };

/** Overflow, cut or protruding text, target sizes and contrast of everything that is visible. */
async function inspect(page, label) {
  const r = await page.evaluate(() => {
    const out = { overflow: document.documentElement.scrollWidth - innerWidth, cut: [], small: [], tiny: [], contrast: [] };
    // the browser itself turns every notation (oklch, color-mix, rgb) into red, green, blue and opacity
    const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    const parse = (c) => { pen.clearRect(0, 0, 1, 1); pen.fillStyle = c; pen.fillRect(0, 0, 1, 1); const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };
    const lum = ([r, g, b]) => {
      const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ground = (el) => {
      for (; el; el = el.parentElement) {
        const c = parse(getComputedStyle(el).backgroundColor);
        if (c[3] > 0.5) return c;
      }
      return parse(getComputedStyle(document.documentElement).backgroundColor);
    };
    for (const el of document.querySelectorAll('header *, main *, .due *, .notice *, .veil *')) {
      if (!el.getClientRects().length || getComputedStyle(el).visibility !== 'visible' || el.closest('.skel')) continue;
      const style = getComputedStyle(el);
      const words = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(' ');
      if (words && !el.closest('pre')) {
        const a = lum(parse(style.color)), b = lum(ground(el));
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        const large = parseFloat(style.fontSize) >= 24 || (parseFloat(style.fontSize) >= 18.66 && Number(style.fontWeight) >= 700);
        if (ratio < (large ? 3 : 4.5)) out.contrast.push(words.slice(0, 30) + ' ' + ratio.toFixed(2));
        if (parseFloat(style.fontSize) < 15) out.tiny.push(words.slice(0, 30) + ' ' + style.fontSize);
        // a name that ends in three dots is whole in the title of its link
        const told = style.textOverflow === 'ellipsis' && (el.closest('[title]')?.title || '').includes(words);
        if (style.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1 && !told) out.cut.push(words.slice(0, 30));
        const holders = '.zt, .viz, .words, .tile, .area, .rtext, .book, .stage, .waitline, .cover, .pop, .vlist, .surface, .due, .card, .xr, .sum, .allsum, .scard, .dlg';
        let holder = el.closest(holders);
        // a holder without a box of its own lends its parts to the one around it
        while (holder && getComputedStyle(holder).display === 'contents') holder = holder.parentElement.closest(holders);
        // the tabs of a project scroll sideways on a phone
        if (holder && !(innerWidth < 600 && el.closest('.tabs'))) {
          const inner = el.getBoundingClientRect(), outer = holder.getBoundingClientRect();
          if (inner.right > outer.right + 1 || inner.left < outer.left - 1) out.cut.push('sticks out: ' + words.slice(0, 30));
        }
      }
      // meaningful shapes: the parts of a bar, the squares beside the words and the sign of a project. A shape is seen by
      // its fill or by its edge.
      if (el.matches('.shares i, .chip, .sign')) {
        const sign = el.matches('.sign');
        const under = lum(ground(sign ? el : el.parentElement));
        const paints = (sign ? [style.fill] : [style.backgroundColor, style.borderTopColor]).map(parse).filter((c) => c[3] > 0.5).map(lum);
        const ratio = Math.max(0, ...paints.map((ink) => (Math.max(ink, under) + 0.05) / (Math.min(ink, under) + 0.05)));
        if (ratio < 3) out.contrast.push((el.className.baseVal || el.className) + ' shape ' + ratio.toFixed(2));
      }
      if (el.matches('button, a.btn, a.todo, a.back, a.go, a.ti, a.alle, a.zl, a.name, a.sg, a.ico, a.homeRow, a.book, a.brand2, a.tab, a.cover, a.fact, a.allf, a.pchip, a.src, a.acctl, summary, .vlist a') && !el.closest('details:not([open]) > :not(summary)')) {
        const box = el.getBoundingClientRect();
        if (box.height < 44 || box.width < 44) out.small.push((words || el.getAttribute('aria-label') || el.className) + ' ' + Math.round(box.width) + 'x' + Math.round(box.height));
      }
    }
    return out;
  });
  assert.ok(r.overflow <= 0, `${label}: sideways overflow of ${r.overflow} px`);
  assert.deepEqual(r.cut, [], `${label}: cut or protruding text`);
  assert.deepEqual(r.small, [], `${label}: targets below 44 px`);
  assert.deepEqual(r.tiny, [], `${label}: text below 15 px`);
  assert.deepEqual(r.contrast, [], `${label}: contrast`);
}

// on the overview: the library, the stage, the line of what waits, every tile, every row, its bar and the labels
const STILL = '.lib, .lib .places, .lib .tools, .stage, .waitline, .waitline .now, .tiles .tile, .tiles .name, .tiles .zl, .tiles .viz, .tiles .shares, .tiles .words, .tiles .zt b';
/** Every roadmap row: its words lie inside it, one after the other, and touch neither each other, the label nor the bar. */
async function roadmapFits(page, label) {
  const bad = await page.$$eval('.tiles .zl.road', (rows) => rows.flatMap((row) => {
    const name = row.closest('.tile').querySelector('.nm').textContent, outer = row.getBoundingClientRect();
    const parts = [...row.querySelectorAll('.zt b, .zt small, .shares, .nothing, .minus, .w')].map((e) => {
      // a name or word that only screen readers get lies outside the flow: then the box of its holder counts
      if (e.matches('.shares, .zt b, .w')) return [e.className || e.textContent, e.getBoundingClientRect()];
      const range = document.createRange();
      range.selectNodeContents(e);
      return [e.textContent, range.getBoundingClientRect()];
    });
    const out = parts.filter(([, r]) => r.left < outer.left || r.right > outer.right + 0.5 || r.top < outer.top - 0.5 || r.bottom > outer.bottom + 0.5).map(([w]) => name + ' outside: ' + w);
    parts.forEach(([w, a], i) => parts.slice(i + 1).forEach(([x, b]) => {
      if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 2 && b.top < a.bottom - 2) out.push(name + ' overlap: ' + w + ' / ' + x);
    }));
    return out;
  }));
  assert.deepEqual(bad, [], label + ': roadmap row');
}
// on the page of a project
const AREAS = '.stage, .tabs, .game .area, .game h2, .game .tnum, .game .nc, .game .lead, .game .tline, .game .tbox, .game .act, .game .hint';
const SIZES = [[360, 740], [390, 844], [768, 1024], [820, 1100], [1080, 800], [1440, 900], [1920, 1080], [2560, 1300]];

describe('every width, light and dark', { concurrency: 8 }, () => {
  for (const [width, height] of SIZES) {
    for (const mode of ['light', 'dark']) {
      test(`${width} px ${mode}`, async () => {
        const mock = await startMock();
        const v = await open(mock, { width, height, mode });
        const { page } = v;
        const label = `${width} ${mode}`;

        // overview: a list that opens or closes moves no tile and no row
        await v.go(ROWS);
        await ready(page);
        assert.equal(await page.getAttribute('html', 'data-m'), mode);
        await library(page, mode, label + ' overview');
        const calm = await boxes(page, STILL);
        await inspect(page, label + ' overview');
        await shot(page, `${width}-${mode}-overview`);
        await roadmapFits(page, label);
        // the words below a bar stand on one line where there is room: two-digit numbers from 1440 px, all from 1920 px
        const wrapped = await page.$$eval('.tiles .words', (els) => els.map((e) => ({
          lines: new Set([...e.children].map((c) => Math.round(c.getBoundingClientRect().top))).size,
          long: [...e.querySelectorAll('b')].some((b) => b.textContent.length > 2), text: e.textContent })));
        assert.deepEqual(wrapped.filter((w) => w.lines > 2), [], label + ': more than two lines below a bar');
        if (width >= 1440) assert.deepEqual(wrapped.filter((w) => w.lines > 1 && (width >= 1920 || !w.long)), [], label + ': words wrap although there is room');
        // other numbers, no roadmap, no numbers: the rows stay where they are
        const rows = () => boxes(page, '.tiles .tile, .tiles .zl');
        const kept = await rows(), first = mock.state.projects;
        for (const roadmap of [{ zahlen: { alle: 99999, offen: 33333, arbeit: 33333, fertig: 33333 } }, { zahlen: { alle: 1, offen: 0, arbeit: 1, fertig: 0 } }, { zahlen: null }, null]) {
          mock.state.projects = first.map((p) => ({ ...p, roadmap }));
          await refresh(page);
          const word = !roadmap ? '–' : !roadmap.zahlen ? 'keine Zahlen' : roadmap.zahlen.alle + ' gesamt';
          await page.waitForFunction((w) => [...document.querySelectorAll('.zl.road')].every((e) => e.textContent.includes(w)), word);
          assert.deepEqual(await rows(), kept, label + ': rows moved for roadmap ' + word);
          await roadmapFits(page, label + ' ' + word);
        }
        mock.state.projects = first;
        await refresh(page);
        await page.waitForFunction(() => document.querySelector('.zl.road').textContent.includes('582 gesamt'));
        mock.state.open = { sternwarte: { kanal: 'nightly', zeilen: 12 }, zeitwerk: { kanal: 'beta', zeilen: 1 } };
        await refresh(page);
        await page.waitForFunction(() => document.querySelectorAll('.waitline .pop a').length === 6);
        assert.deepEqual(await boxes(page, STILL), calm, label + ': tiles moved when lists opened');
        await inspect(page, label + ' overview with lists');
        await shot(page, `${width}-${mode}-overview-open`);
        const heights = await page.$$eval('.tiles .tile', (els) => [...new Set(els.map((e) => Math.round(e.getBoundingClientRect().height)))]);
        assert.equal(heights.length, 1, label + ': tiles of different height ' + heights);
        assert.equal(await page.$$eval('.tiles .tile', (els) => [...new Set(els.map((e) => [...e.querySelectorAll('.zl')].map((z) => Math.round(z.getBoundingClientRect().height)).join('/')))].length), 1, label + ': row height');
        // the version or the note never touches the label, and the block of label and note never touches the bar
        const near = await page.$$eval('.tiles a.zl', (els) => els.map((e) => {
          const box = (node) => { const range = document.createRange(); range.selectNodeContents(node); return range.getBoundingClientRect(); };
          const small = e.querySelector('.zt small');
          if (!small) return '';
          const note = box(small), name = e.querySelector('.zt b').getBoundingClientRect(), viz = e.querySelector('.viz').getBoundingClientRect();
          // in the rows the note stands before the arrow, elsewhere after the name
          const apart = note.top >= name.bottom - 1 || note.left >= name.right + 4 || note.right + 4 <= name.left;
          const clear = note.bottom <= viz.top + 1 || note.right + 4 <= viz.left;
          return apart && clear ? '' : small.textContent;
        }).filter(Boolean));
        assert.deepEqual(near, [], label + ': a note touches its neighbours');
        const split = await page.$$eval('.zt small', (els) => els.filter((e) => /^v[\d.]+$/.test(e.textContent) && e.getBoundingClientRect().height > 1.5 * parseFloat(getComputedStyle(e).lineHeight)).map((e) => e.textContent));
        assert.deepEqual(split, [], label + ': a version number is broken apart');
        mock.state.open = {};
        await refresh(page);
        await page.waitForFunction(() => document.querySelectorAll('.waitline .pop a').length === 4);
        assert.deepEqual(await boxes(page, STILL), calm, label + ': tiles moved when lists closed');

        // project page
        await v.go('/sternwarte/');
        await ready(page);
        const before = await boxes(page, AREAS);
        await inspect(page, label + ' project');
        await library(page, mode, label + ' project');
        await shot(page, `${width}-${mode}-project`);
        mock.state.open = { sternwarte: { kanal: 'nightly', zeilen: 12 } };
        await refresh(page);
        await page.waitForSelector('.area-changelog .act.pri');
        assert.deepEqual(await boxes(page, AREAS), before, label + ': project page moved when a list opened');
        mock.state.open = {};

        // changelogs: one column, and a list that opens is laid over the page
        await v.go('/apfelkiste/changelog/');
        await ready(page);
        await inspect(page, label + ' changelog');
        await library(page, mode, label + ' changelog');
        await shot(page, `${width}-${mode}-changelog`);
        if (width <= 900) {
          await page.click('.vlist a >> nth=0');
          await page.waitForSelector('.rsplit.reading');
          await inspect(page, label + ' changelog text');
          await shot(page, `${width}-${mode}-changelog-text`);
        }
        const lines = await page.$$eval('.rtext li', (els) => els.map((e) => {
          const r = e.getBoundingClientRect(), text = e.querySelector('p').getBoundingClientRect();
          return { deep: e.classList.contains('deep'), left: Math.round(text.left), top: r.top, bottom: r.bottom };
        }));
        assert.equal(lines.length, 4);
        assert.equal(new Set(lines.filter((l) => !l.deep).map((l) => l.left)).size, 1, label + ': changes are not in one column');
        lines.forEach((l, i) => { if (i) assert.ok(l.top >= lines[i - 1].bottom - 1 || l.top - lines[i - 1].bottom > -1, label + ': changes side by side'); });
        const still = await boxes(page, '.stage, .side, .seg, .vlist, .rtext');
        mock.state.open = { apfelkiste: { kanal: 'nightly', zeilen: 3 } };
        await refresh(page);
        await page.waitForSelector('.due');
        assert.deepEqual(await boxes(page, '.stage, .side, .seg, .vlist, .rtext'), still, label + ': changelog page moved when a list opened');
        await inspect(page, label + ' changelog with list');
        mock.state.open = {};

        // security: the overview with something urgent, the page of a project, the page across all projects
        mock.state.security = urgentSecurity();
        await v.go(ROWS);
        await ready(page);
        await inspect(page, label + ' overview urgent');
        await shot(page, `${width}-${mode}-overview-urgent`);
        await security.still(page, mock, { boxes, refresh, inspect, selector: STILL, label: label + ' overview' });
        mock.state.security = urgentSecurity();
        await v.go('/apfelkiste/sicherheit/');
        await ready(page);
        await inspect(page, label + ' security');
        await library(page, mode, label + ' security');
        await shot(page, `${width}-${mode}-security`);
        await security.still(page, mock, { boxes, refresh, inspect, selector: '.stage, main .now, .sum, .sum .counts, .sum .sline', label: label + ' security page' });
        mock.state.security = urgentSecurity();
        await v.go('/sicherheit/');
        await ready(page);
        await inspect(page, label + ' all findings');
        await library(page, mode, label + ' all findings');
        await shot(page, `${width}-${mode}-all`);
        await security.still(page, mock, { boxes, refresh, inspect, selector: '.ahead, main .now, .allsum, .filter', label: label + ' all page' });

        // about page
        await v.go('/_seite/ueber.html');
        await page.waitForSelector('.lib .tools', { state: 'attached' });
        await page.waitForFunction(() => document.getElementById('version').textContent.startsWith('v2026'));
        await inspect(page, `${label} about`);
        await library(page, mode, label + ' about');
        await shot(page, `${width}-${mode}-ueber`);
        // the font names its licence in full
        await page.click('details:has([data-licence]) summary');
        await page.waitForFunction(() => /Open Font License/i.test(document.querySelector('[data-licence]').textContent));
        await inspect(page, `${label} licence`);
        assert.deepEqual(v.problems, [], label);
        await v.done();
        await mock.close();
      });
    }
  }
});

describe('states', { concurrency: 8 }, () => {
  for (const [width, mode] of [[390, 'dark'], [1440, 'light']]) {
    test(`no project, folder not readable, server error, not reachable (${width} px)`, async () => {
      const mock = await startMock({ projects: [] });
      const v = await open(mock, { width, mode });
      const { page } = v;
      await v.go(ROWS);
      await ready(page);
      assert.match(await page.textContent('main'), /Noch kein Projekt/);
      await inspect(page, 'empty');
      await shot(page, `${width}-${mode}-empty`);

      mock.state.fail = 'folder';
      await v.go(ROWS);
      await page.waitForSelector('.problem');
      assert.match(await page.textContent('.problem h2'), /Projektordner konnte nicht gelesen werden \(Fehler 500\)/);
      assert.equal(await page.getAttribute('.problem details', 'open'), null);
      await page.click('.problem summary');
      assert.match(await page.textContent('.problem pre'), /EACCES/);
      await inspect(page, 'folder');
      await shot(page, `${width}-${mode}-folder`);

      mock.state.fail = 'http';
      await v.go(ROWS);
      await page.waitForSelector('.problem[lang="en"]');
      assert.match(await page.textContent('.problem h2'), /error 502/);

      mock.state.fail = null;
      mock.state.down = true;
      await v.go(ROWS);
      await page.waitForSelector('.problem[lang="en"]');
      assert.match(await page.textContent('.problem h2'), /not reachable/);
      await inspect(page, 'offline');
      await shot(page, `${width}-${mode}-offline`);
      mock.state.down = false;
      mock.state.projects = (await import('./mock.mjs')).sampleProjects();
      await refresh(page);
      await page.waitForSelector('.tiles');
      // the failed requests are what this test is about
      assert.deepEqual(v.problems.filter((p) => !p.includes('/_api/') && !/Failed to load resource/.test(p)), []);
      await v.done();
      await mock.close();
    });

    test(`unknown project, one area only, no version yet, open list without changelog (${width} px)`, async () => {
      const mock = await startMock();
      const v = await open(mock, { width, mode });
      const { page } = v;
      const answer = await v.go('/gibtesnicht/');
      assert.equal(answer.status(), 404);
      await page.waitForSelector('.status');
      assert.match(await page.textContent('.status'), /404.*Page not found/s);
      await homeAt(page, '404');
      await inspect(page, '404');
      await shot(page, `${width}-${mode}-404`);

      await v.go('/bergblick-verwaltungsportal/');
      await ready(page);
      assert.match(await page.textContent('.absent'), /Kein Changelog.*CHANGELOG\.md/s);
      await inspect(page, 'one area');
      await v.go('/nordlicht/');
      await ready(page);
      assert.match(await page.textContent('.absent.area-mockups'), /Keine Mockups.*index\.html/s);
      await v.go('/probe%3Bp/changelog/');
      await ready(page);
      assert.match(await page.textContent('.absent'), /Noch keine Version/);
      await inspect(page, 'no version');

      await v.go(ROWS);
      await ready(page);
      const tileOf = (name) => page.locator('.tiles .tile', { has: page.locator('.nm', { hasText: name }) });
      const nothing = (name, label) => tileOf(name).getByRole('img', { name: label }).textContent();
      assert.match(await tileOf('Müller').textContent(), /keine Zahlen/);
      assert.match(await tileOf('Bergblick').textContent(), /0 offen.*2 gesamt.*Changelog\s*–/s);
      assert.equal(await nothing('Bergblick', 'Kein Changelog'), '–');
      assert.doesNotMatch(await page.textContent('main'), /im Bau/);
      assert.equal(await nothing('Nordlicht', 'Keine Mockups'), '–');
      assert.match(await tileOf('Probe;P').textContent(), /noch keine Version.*0 fertig/s);
      mock.state.open = { 'bergblick-verwaltungsportal': { kanal: 'nightly', zeilen: 2 } };
      await refresh(page);
      // on a phone it may stand behind „weitere“
      await page.waitForSelector('.waitline .todos a[href="/bergblick-verwaltungsportal/changelog/"]', { state: 'attached' });
      assert.match(await tileOf('Bergblick').textContent(), /Changelog.*wartet auf dich.*1 offen.*0 fertig/s);
      assert.equal(await tileOf('Bergblick').locator('a[data-row="changelog"]').count(), 1);
      // only the expected 404 of the unknown address
      assert.deepEqual(v.problems.filter((p) => !p.includes('gibtesnicht')), []);
      await v.done();
      await mock.close();
    });
  }
});

/** Label, note and words of one row in every tile. */
const tileWords = async (page, row) => Object.fromEntries(await page.$$eval('.tiles .tile', (tiles, kind) => tiles.map((t) =>
  [t.querySelector('.nm').textContent, [...t.querySelector('[data-row="' + kind + '"]').querySelectorAll('.zt b, .zt small, .nothing, .minus, .w')].map((e) => e.textContent)]), row));
/** No hole to close either. */
const quietSecurity = () => securityOf({ Apfelkiste: checked(), Sternwarte: checked() });
/** Sample projects without a mockup that waits, so only open lists stand in the head. */
const quiet = () => sampleProjects().map((p) => (p.mockups && p.mockups.zahlen ? { ...p, mockups: { ...p.mockups, zahlen: { ...p.mockups.zahlen, offen: 0 } } } : p));

describe('numbers', { concurrency: 8 }, () => {
  test('mockups and changelog rows: words, order and the length of the parts', async () => {
    const mock = await startMock();
    const v = await open(mock);
    const { page } = v;
    await v.go(ROWS);
    await ready(page);
    assert.deepEqual(await tileWords(page, 'mockups'), {
      Apfelkiste: ['Mockups', '72 gesamt', '0 offen', '3 in Arbeit', '69 fertig'],
      'Bergblick-Verwaltungsportal': ['Mockups', '0 offen', '2 gesamt'],
      'Müller': ['Mockups', 'keine Zahlen'],
      Nordlicht: ['Mockups', '–'],
      'Probe;P': ['Mockups', '–'],
      Sternwarte: ['Mockups', 'wartet auf dich', '1 offen', '6 in Arbeit', '7 fertig'],
      Zeitwerk: ['Mockups', 'wartet auf dich', '11 offen', '24 in Arbeit', '85 fertig'],
    });
    assert.deepEqual(await tileWords(page, 'changelog'), {
      Apfelkiste: ['Changelog', 'v2026.12.40.0.100', '0 offen', '3 fertig'],
      'Bergblick-Verwaltungsportal': ['Changelog', '–'],
      'Müller': ['Changelog', 'v2026.12.40.0.100', '0 offen', '3 fertig'],
      Nordlicht: ['Changelog', 'v2026.12.40.0.100', '0 offen', '1 fertig'],
      'Probe;P': ['Changelog', 'noch keine Version', '0 offen', '0 fertig'],
      Sternwarte: ['Changelog', 'v2026.11.19 (2.0007 β)', '0 offen', '3 fertig'],
      Zeitwerk: ['Changelog', 'v2026.12.52.13.26880', '0 offen', '3 fertig'],
    });
    const parts = (name, row) => page.locator('.tiles .tile', { has: page.locator('.nm', { hasText: name }) }).locator('[data-row="' + row + '"] .shares i')
      .evaluateAll((els) => els.map((e) => e.className + ' ' + getComputedStyle(e).flexGrow));
    assert.deepEqual(await parts('Sternwarte', 'mockups'), ['s-o 1', 's-b 6', 's-f 7']);
    // only a total is known: the rest of the bar is an outline
    assert.deepEqual(await parts('Bergblick', 'mockups'), ['s-r 2']);
    assert.deepEqual(await parts('Probe;P', 'changelog'), []);
    // the three rows are built the same way
    assert.equal(await page.locator('.tiles .viz > .bars > .shares + .words').count(), await page.locator('.tiles .bars').count());

    await v.go('/sternwarte/');
    await ready(page);
    // as they are read on the screen: the number and its word
    const words = async (kind) => (await page.locator('.area-' + kind + ' .nc').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
    assert.deepEqual(await words('mockups'), ['1 offen', '6 in Arbeit', '7 fertig']);
    assert.deepEqual(await words('changelog'), ['0 offen', '3 fertig']);
    assert.deepEqual(await words('roadmap'), ['1 offen', '0 in Arbeit', '16 fertig']);
    // the note on what waits stands in the head, beside the total
    assert.equal(await page.textContent('.area-mockups .thead small'), '1 wartet auf dich · 14 gesamt');
    assert.match(await page.textContent('.area-roadmap'), /17 gesamt/);
    assert.equal(await page.getAttribute('.area-roadmap a.go', 'href'), '/sternwarte/roadmap/');
    assert.doesNotMatch(await page.textContent('main'), /im Bau/);

    await v.go('/nordlicht/');
    await ready(page);
    assert.equal(await page.locator('.absent').count(), 2);
    assert.match(await page.textContent('.absent.area-roadmap'), /–.*Keine Roadmap/s);
    assert.deepEqual(v.problems, []);
    await v.done();
    await mock.close();
  });
});

describe('the page of a roadmap', { concurrency: 8 }, () => {
  const numbers = (page, key) => page.locator(`#rg-${key} .rnum`).allTextContents();
  const unfolded = (page) => page.$$eval('.rgh', (els) => els.map((e) => e.getAttribute('aria-expanded')));

  test('open first, then in progress, then done as small lines; the address keeps what is folded and unfolded', async () => {
    const mock = await startMock();
    const v = await open(mock);
    const { page } = v;
    await v.go(ROWS);
    await ready(page);
    await page.click('.tiles .tile >> nth=0 >> a.road');
    await page.waitForSelector('.rsum');
    assert.equal(new URL(page.url()).pathname, '/apfelkiste/roadmap/');
    assert.equal(await page.title(), 'Roadmap · Apfelkiste · Projuvo');
    assert.deepEqual(await page.locator('.rgh > span:not(.zs), .sec > span:not(.zs)').allTextContents(), ['offen', 'in Arbeit', 'fertig']);
    assert.deepEqual(await page.locator('.rgh b, .sec b').allTextContents(), ['2', '1', '14']);
    assert.deepEqual((await page.locator('.rfields .fld').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim()), ['17 alle', '2 offen', '1 in Arbeit', '14 fertig']);
    assert.deepEqual(await unfolded(page), ['true', 'true']);
    assert.deepEqual(await numbers(page, 'offen'), ['2.2', '2.3']);
    // every finished step is there as a line, none shows its text
    assert.equal((await numbers(page, 'fertig')).length, 14);
    assert.equal(await page.locator('.fl[aria-expanded="false"]').count(), 14);
    assert.equal(await page.locator('.fm').count(), 0);
    // one below the other, never side by side
    const lefts = await page.$$eval('.rg', (els) => new Set(els.map((e) => e.getBoundingClientRect().left)).size);
    assert.equal(lefts, 1);

    // the whole text stands there, as paragraphs and a list, and stays text
    assert.deepEqual(await page.locator('#rg-arbeit .rmore > p').allTextContents(), ['<img src=x onerror="document.title=\'broken\'"> bleibt Text.', 'Spalte: ein Wert aus einer Tabelle']);
    assert.deepEqual(await page.locator('#rg-arbeit .rmore li').evaluateAll((els) => els.map((e) => e.className + ' ' + e.lastChild.textContent)),
      ['m-dot Ein erster Teil der Arbeit', 'm-done Ein Teil, der schon steht', 'm-open Ein Teil, der noch fehlt']);
    assert.equal(await page.locator('.rg img, .rg details, .fin img, .fin details').count(), 0);
    // a phase stands once above its steps and not where it only repeats the title
    assert.deepEqual(await page.locator('#rg-offen .rph').allTextContents(), ['Phase 2: Ein Abschnitt']);

    // the field of the finished steps shows them alone, a second click everything again
    await page.click('.rfields .fld >> nth=3');
    assert.equal(await page.locator('.rg').count(), 0);
    await page.click('.rfields .fld >> nth=3');
    assert.equal(await page.locator('.rg').count(), 2);
    // newest first: by the date in the entry, then by number
    assert.deepEqual((await numbers(page, 'fertig')).slice(0, 3), ['1.14', '1.13', '1.12']);
    assert.equal(await page.textContent('#rg-fertig .fli >> nth=1 >> .rda'), '13.12.2026');
    await page.click('#rg-offen .rgh');
    assert.equal(new URL(page.url()).search, '?auf=arbeit');
    await page.reload();
    await page.waitForSelector('.rsum');
    assert.deepEqual(await unfolded(page), ['false', 'true']);
    // the keyboard folds too and keeps its place
    await page.focus('#rg-offen .rgh');
    await page.keyboard.press('Enter');
    assert.deepEqual(await unfolded(page), ['true', 'true']);
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'offen2');
    await page.click('.stage .title a');
    await ready(page);
    assert.equal(new URL(page.url()).pathname, '/apfelkiste/');
    assert.equal(await page.getAttribute('.area-roadmap a.go', 'href'), '/apfelkiste/roadmap/');
    assert.deepEqual(v.problems, []);
    await v.done();
    await mock.close();
  });

  test('empty groups, a shortened list, no numbers, no roadmap and a failed answer are said honestly', async () => {
    const short = sampleRoadmap(3);
    const all = short.punkte;
    short.punkte = short.punkte.filter((x) => x.stand === 'fertig');
    const mock = await startMock({ road: { zahlen: { alle: 3, offen: 0, arbeit: 0, fertig: 3 }, punkte: short.punkte, gekuerzt: true }, failRoad: true });
    const v = await open(mock);
    const { page } = v;
    await v.go('/apfelkiste/roadmap/');
    await page.waitForFunction(() => /500/.test(document.querySelector('main').textContent + (document.querySelector('.notice')?.textContent || '')));
    assert.equal(await page.locator('.rsum').count(), 0);
    mock.state.failRoad = false;
    await refresh(page);
    await page.waitForSelector('.rsum');
    // nothing open and nothing in progress: one calm card instead of two empty ones
    assert.equal(await page.locator('.rg').count(), 0);
    assert.equal(await page.textContent('.allcalm'), 'Alles fertigNichts ist offen oder in Arbeit.');
    assert.equal(await page.locator('.fli').count(), 3);
    assert.deepEqual(await page.locator('.rfields .fld').evaluateAll((els) => els.map((e) => e.disabled)), [false, true, true, false]);
    assert.match(await page.textContent('.rcut'), /^Gekürzt:/);
    await inspect(page, 'roadmap shortened');
    // only what is in progress is missing: its head is not there, the open one is; nothing finished is said as such
    mock.state.road = { zahlen: { alle: 2, offen: 2, arbeit: 0, fertig: 0 }, punkte: all.filter((x) => x.stand === 'offen'), gekuerzt: false };
    await refresh(page);
    await page.waitForSelector('#rg-offen');
    assert.equal(await page.locator('#rg-arbeit, .allcalm').count(), 0);
    assert.equal(await page.textContent('#rg-fertig .calm'), 'Noch ist nichts fertig.');
    mock.state.road = { zahlen: null, punkte: [], gekuerzt: false };
    await refresh(page);
    await page.waitForFunction(() => /noch nicht zählen/.test(document.querySelector('main').textContent));
    await inspect(page, 'roadmap without numbers');
    await v.go('/nordlicht/roadmap/');
    await ready(page);
    assert.match(await page.textContent('main'), /Keine Roadmap/);
    assert.deepEqual(v.problems.filter((p) => !/500|404/.test(p)), []);
    await v.done();
    await mock.close();
  });

  for (const [width, height] of [[390, 844], [1440, 900], [2560, 1440], [5120, 1440]]) {
    for (const mode of ['light', 'dark']) {
      test(`looks right, ${width} px ${mode}`, async () => {
        const mock = await startMock();
        const v = await open(mock, { width, height, mode });
        const { page } = v;
        await v.go('/apfelkiste/roadmap/?auf=offen,arbeit&zeile=1.1');
        await page.waitForSelector('#rg-fertig .fm');
        await inspect(page, `roadmap ${width} ${mode}`);
        await shot(page, `${width}-${mode}-roadmap`);
        assert.deepEqual(v.problems, []);
        await v.done();
        await mock.close();
      });
    }
  }
});

describe('logo and wordmark', { concurrency: 8 }, () => {
  const KINDS = {
    apfelkiste: { logo: 'logo', wortmarke: 'word' }, 'bergblick-verwaltungsportal': { wortmarke: 'long' }, 'müller': { logo: 'logo' },
    nordlicht: { logo: 'logo', wortmarke: 'two' }, sternwarte: { wortmarke: 'tail', nur: 'hell' }, zeitwerk: { logo: 'missing', wortmarke: 'missing' },
  };
  const branded = (state = {}) => { const b = brands(sampleProjects(), KINDS); return { projects: b.projects, files: b.files, ...state }; };
  /** What the head of every tile shows: the parts that can be seen, and the name it has for reading aloud. */
  const heads = (page) => page.$$eval('.tiles a.name', (links) => Object.fromEntries(links.map((a) => {
    const seen = [...a.children].filter((c) => c.getClientRects().length);
    return [a.getAttribute('aria-label') || a.textContent, {
      parts: seen.map((c) => (c.matches('.brand') ? (c.matches('.logo') ? 'logo ' : 'word ') + c.querySelector('img').src.split('-').pop() : c.matches('.sign') ? 'sign' : 'name')),
      title: a.getAttribute('title'), height: Math.round(a.getBoundingClientRect().height),
    }];
  })));
  const only = (all) => Object.fromEntries(Object.entries(all).map(([name, x]) => [name, x.parts.join(', ')]));

  test('a logo replaces the sign, a wordmark the name; without them sign and name stay; theme switches the variant', async () => {
    const mock = await startMock(branded());
    const v = await open(mock);
    const { page } = v;
    await v.go(ROWS);
    await ready(page);
    const light = await heads(page);
    assert.deepEqual(only(light), {
      Apfelkiste: 'logo hell, word hell', 'Bergblick-Verwaltungsportal': 'word hell', 'Müller': 'logo hell, name',
      Nordlicht: 'logo hell, word hell', 'Probe;P': 'sign, name', Sternwarte: 'word hell', Zeitwerk: 'sign, name',
    });
    assert.equal(light.Apfelkiste.title, 'Apfelkiste');
    assert.equal(light['Probe;P'].title, null);
    assert.equal(new Set(Object.values(light).map((x) => x.height)).size, 1);
    assert.equal(await page.getByRole('link', { name: 'Bergblick-Verwaltungsportal', exact: true }).count(), 1);
    // neither stretched nor wider than its tile
    const shapes = await page.$$eval('.tiles .brand img', (images) => images.filter((i) => i.getClientRects().length).map((i) => {
      const box = i.getBoundingClientRect(), slot = i.parentElement.getBoundingClientRect(), tile = i.closest('.tile').getBoundingClientRect();
      return { off: Math.abs(box.width / box.height - i.naturalWidth / i.naturalHeight), wide: slot.width, inside: slot.left >= tile.left && slot.right <= tile.right };
    }));
    assert.deepEqual(shapes.filter((x) => x.off > .02 || x.wide > 34 * 5.2 + 8 || !x.inside), []);
    await inspect(page, 'brands light');
    const calm = await boxes(page, STILL);
    await page.click('[data-act="theme"]');
    assert.deepEqual(only(await heads(page)), {
      Apfelkiste: 'logo dunkel, word dunkel', 'Bergblick-Verwaltungsportal': 'word dunkel', 'Müller': 'logo dunkel, name',
      Nordlicht: 'logo dunkel, word dunkel', 'Probe;P': 'sign, name', Sternwarte: 'sign, name', Zeitwerk: 'sign, name',
    });
    assert.deepEqual(await boxes(page, STILL), calm, 'the theme switch moved something');
    await inspect(page, 'brands dark');
    // focus and tile click stay what they were
    await page.click('.tiles .tile >> nth=0 >> a.name');
    await ready(page);
    assert.equal(new URL(page.url()).pathname, '/apfelkiste/');
    assert.deepEqual(v.problems.filter((x) => !/zeitwerk|404/.test(x)), []);
    await v.done();
    await mock.close();
  });

  test('pictures move nothing: tiles and rows lie where they lie without them', async () => {
    const plain = await startMock();
    const own = await startMock(branded());
    for (const width of [390, 1440]) {
      const seen = [];
      for (const mock of [plain, own]) {
        const v = await open(mock, { width });
        await v.go(ROWS);
        await ready(v.page);
        seen.push(await boxes(v.page, '.stage, .waitline, .tiles .tile, .tiles .zl'));
        await v.done();
      }
      assert.deepEqual(seen[1], seen[0], width + ' px');
    }
    await plain.close();
    await own.close();
  });

  test('on the stage the dark variant stands in both themes; chips show the logo and keep the name', async () => {
    const mock = await startMock(branded({ security: urgentSecurity() }));
    for (const mode of ['light', 'dark']) {
      const v = await open(mock, { mode });
      const { page } = v;
      await v.go('/apfelkiste/');
      await ready(page);
      assert.deepEqual(await page.$$eval('.stage .title img, .stage .real', (images) => images.map((i) => i.getAttribute('src'))), ['/apfelkiste/_marke/logo-dunkel', '/apfelkiste/_marke/wortmarke-dunkel']);
      assert.equal(await page.getByRole('heading', { level: 1, name: 'Apfelkiste' }).count(), 1);
      await shot(page, `brands-${mode}-project`);
      await v.go('/apfelkiste/roadmap/');
      await ready(page);
      assert.equal(await page.textContent('h1'), 'Roadmap');
      assert.equal(await page.locator('.stage a[aria-label="Zurück zu Apfelkiste"] img[src$="wortmarke-dunkel"]').count(), 1);
      await v.go('/sicherheit/');
      await ready(page);
      const chip = page.locator('.pchip', { hasText: 'Apfelkiste' }).first();
      assert.match(await chip.locator('.brand.logo:visible img').getAttribute('src'), new RegExp('logo-' + (mode === 'dark' ? 'dunkel' : 'hell')));
      await inspect(page, 'brand chips ' + mode);
      assert.deepEqual(v.problems.filter((x) => !/zeitwerk|404/.test(x)), []);
      await v.done();
    }
    await mock.close();
  });

  test('only the two addresses of a project itself are asked for', async () => {
    const b = brands(sampleProjects(), {});
    b.projects[0].marke = { logo: { hell: 'http://example.invalid/logo.svg', dunkel: '/nordlicht/_marke/logo-dunkel' }, wortmarke: { hell: '/apfelkiste/mockups/hell.svg', dunkel: null } };
    const mock = await startMock({ projects: b.projects });
    const v = await open(mock);
    const { page } = v;
    await v.go(ROWS);
    await ready(page);
    assert.equal(await page.locator('.brand').count(), 0);
    assert.deepEqual(mock.state.pictures, []);
    assert.deepEqual(v.problems, []);
    await v.done();
    await mock.close();
  });

  for (const [width, height] of [[360, 740], [390, 844], [1440, 900], [1920, 1080]]) {
    for (const mode of ['light', 'dark']) {
      test(`looks right, ${width} px ${mode}`, async () => {
        const mock = await startMock(branded());
        const v = await open(mock, { width, height, mode });
        const { page } = v;
        await v.go(ROWS);
        await ready(page);
        await inspect(page, `brands ${width} ${mode}`);
        await shot(page, `brands-${width}-${mode}`);
        await v.done();
        await mock.close();
      });
    }
  }
});

describe('the head: what waits', { concurrency: 8 }, () => {
  const names = ['Ahorn', 'Birkenwald-Genossenschaftsverwaltung', 'Zeder', 'Distel', 'Esche', 'Farn', 'Ginster', 'Hasel', 'Iris', 'Jasmin', 'Kiefer', 'Linde'];
  const many = () => names.map((ordner) => ({ ...quiet()[5], ordner, pfad: encodeURIComponent(ordner.toLowerCase()) }));
  const lists = (n) => Object.fromEntries(names.slice(0, n).map((name) => [name.toLowerCase(), { kanal: 'nightly', zeilen: 1 }]));
  const settled = (page, n) => page.waitForFunction((k) => document.querySelectorAll(k > 1 ? '.waitline .pop a' : '.waitline .todos a').length === k, n);
  /** What the button for the rest says on the screen. */
  const rest = (page) => page.locator('.waitline .more').innerText();

  test('open lists, open mockups and holes that can be closed, lists first, each a direct link', async () => {
    const mock = await startMock({ open: { apfelkiste: { kanal: 'nightly', zeilen: 3 } } });
    const v = await open(mock, { width: 1920, height: 1080 });
    const { page } = v;
    await v.go(ROWS);
    await ready(page);
    assert.deepEqual(await page.locator('.waitline .pop a').evaluateAll((els) => els.map((e) => [e.getAttribute('href'), e.textContent, e.getAttribute('aria-label')])), [
      ['/apfelkiste/changelog/', 'ApfelkisteListe prüfen', 'Liste von Apfelkiste prüfen'],
      ['/sternwarte/mockups/', 'SternwarteMockup wählen', 'Mockup von Sternwarte ansehen'],
      ['/zeitwerk/mockups/', 'Zeitwerk11 Mockups wählen', '11 Mockups von Zeitwerk ansehen'],
      ['/sternwarte/sicherheit/', 'Sternwarte1 Lücke', '1 Lücke bei Sternwarte schließen'],
      ['/apfelkiste/sicherheit/', 'Apfelkiste1 Lücke', '1 Lücke bei Apfelkiste schließen'],
    ]);
    assert.equal(await page.textContent('.waitline h2'), 'Wartet auf dich');
    assert.deepEqual(await page.locator('.waitline .todos a:visible').evaluateAll((els) => els.map((e) => e.getAttribute('href'))), ['/apfelkiste/changelog/', '/sternwarte/mockups/', '/zeitwerk/mockups/']);
    await page.click('.waitline a[href="/sternwarte/mockups/"]');
    await page.waitForSelector('#stub');
    await page.setViewportSize({ width: 1440, height: 900 });
    await v.go(ROWS);
    await ready(page);
    assert.equal(await rest(page), '+2 weitere');
    await page.click('.waitline .more');
    assert.equal(await page.locator('.pop a:visible').count(), 5);
    await page.click('.pop a[href="/sternwarte/mockups/"]');
    await page.waitForSelector('#stub');
    assert.deepEqual(v.problems, []);
    await v.done();
    await mock.close();
  });

  for (const width of [390, 1080, 1440]) {
    for (const first of [0, 1, 4, 12]) {
      test(`${first} entries at load, ${width} px: later news move no tile`, async () => {
        const mock = await startMock({ projects: many(), open: lists(first) });
        const v = await open(mock, { width, mode: first % 4 ? 'dark' : 'light' });
        const { page } = v;
        await v.go(ROWS);
        await ready(page);
        await settled(page, first);
        const calm = await boxes(page, STILL);
        const check = async (n) => {
          const label = `${width} px, ${first} then ${n}`;
          await inspect(page, label);
          if (!n) assert.match(await page.textContent('.waitline .todos'), /Gerade nichts/, label);
          const seen = await page.locator('.waitline .todos a:visible').count();
          const more = page.locator('.waitline .more');
          // three stand in the line, one on a phone
          assert.equal(seen, Math.min(n, width < 900 ? 1 : 3), label);
          if (seen === n) assert.equal(await more.isVisible(), false, label);
          else {
            assert.equal(await rest(page), `+${n - seen} weitere`, label);
            await more.click();
            assert.equal(await page.locator('.pop a:visible').count(), n, label);
            await inspect(page, label + ' box open');
            await shot(page, `${width}-head-${first}-${n}`);
            await page.keyboard.press('Escape');
            assert.equal(await page.locator('.pop').isVisible(), false, label);
          }
        };
        await check(first);
        await shot(page, `${width}-head-${first}`);
        for (const n of [0, 1, 4, 12].filter((k) => k !== first).concat(first)) {
          mock.state.open = lists(n);
          await refresh(page);
          await settled(page, n);
          assert.deepEqual(await boxes(page, STILL), calm, `${width} px: tiles moved, ${first} to ${n} entries`);
          await check(n);
        }
        assert.deepEqual(v.problems, []);
        await v.done();
        await mock.close();
      });
    }
  }

  test('a phone turned or a window resized is measured anew', async () => {
    const mock = await startMock({ projects: many(), open: lists(4) });
    const v = await open(mock, { width: 390 });
    const { page } = v;
    await v.go(ROWS);
    await ready(page);
    // on a phone the head stays slim: one line, the rest behind „weitere“
    assert.equal(await page.locator('.waitline .todos a:visible').count(), 1);
    assert.equal(await rest(page), '+3 weitere');
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.equal(await page.locator('.waitline .todos a:visible').count(), 3);
    assert.equal(await rest(page), '+1 weitere');
    await inspect(page, 'resized');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.locator('.waitline .todos a:visible').count(), 1);
    assert.equal(await rest(page), '+3 weitere');
    assert.deepEqual(v.problems, []);
    await v.done();
    await mock.close();
  });
});

describe('behaviour', { concurrency: 8 }, () => {
  test('roadmap row: words and order, a link to its page, nothing strong', async () => {
    const mock = await startMock();
    const v = await open(mock);
    const { page } = v;
    await v.go(ROWS);
    await ready(page);
    assert.deepEqual(await tileWords(page, 'roadmap'), {
      Apfelkiste: ['Roadmap', '582 gesamt', '199 offen', '12 in Arbeit', '371 fertig'],
      'Bergblick-Verwaltungsportal': ['Roadmap', '0 gesamt', '0 offen', '0 in Arbeit', '0 fertig'],
      'Müller': ['Roadmap', 'keine Zahlen'],
      Nordlicht: ['Roadmap', '–'],
      'Probe;P': ['Roadmap', '–'],
      Sternwarte: ['Roadmap', '17 gesamt', '1 offen', '0 in Arbeit', '16 fertig'],
      Zeitwerk: ['Roadmap', '1250 gesamt', '1111 offen', '88 in Arbeit', '51 fertig'],
    });
    assert.equal(await page.locator('.tiles .zl.road').count(), 7);
    // every roadmap that exists is a link with an arrow, a missing one is none; nothing in it waits for anyone
    assert.equal(await page.locator('a.road').count(), 5);
    assert.equal(await page.locator('a.road .zt svg').count(), 5);
    assert.equal(await page.locator('span.road.leer').count(), 2);
    assert.equal(await page.locator('.road .waitlines').count(), 0);
    for (const a of await page.locator('a.road').all()) assert.match(await a.getAttribute('href'), /^\/[^/]+\/roadmap\/$/);
    // zeros step back
    const sternwarte = page.locator('.tiles .tile', { has: page.locator('.nm', { hasText: 'Sternwarte' }) }).locator('.road');
    assert.deepEqual(await sternwarte.locator('.w.null').allTextContents(), ['0 in Arbeit']);
    assert.deepEqual(await sternwarte.locator('.shares i').evaluateAll((els) => els.map((e) => e.className)), ['s-o', 's-f']);
    assert.deepEqual(v.problems, []);
    await v.done();
    await mock.close();
  });

  test('links, back, reload, chosen version and channel', async () => {
    const mock = await startMock();
    const v = await open(mock);
    const { page } = v;
    await v.go(ROWS);
    await ready(page);
    await page.click('a.zl[data-row="mockups"] >> nth=0');
    await page.waitForSelector('#stub');
    assert.equal(new URL(page.url()).pathname, '/apfelkiste/mockups/');
    await page.goBack();
    await ready(page);
    await page.click('a.name >> nth=0');
    await ready(page);
    assert.equal(new URL(page.url()).pathname, '/apfelkiste/');
    await page.click('.area-changelog a.go');
    await ready(page);
    assert.equal(new URL(page.url()).pathname, '/apfelkiste/changelog/');

    // a choice is a history entry without a new page load
    await page.evaluate(() => { window.sameDocument = true; });
    await page.click('.vlist a >> nth=2');
    const chosen = await page.textContent('.rtext h2');
    assert.equal(chosen, 'v2026.12.38.0.100');
    assert.equal(await page.evaluate(() => window.sameDocument), true);
    assert.match(page.url(), /\?v=nightly%3Av2026/);
    await page.reload();
    await ready(page);
    assert.equal(await page.textContent('.rtext h2'), chosen);
    await page.click('.seg a.sg >> text=Release');
    assert.match(page.url(), /kanal=release/);
    assert.equal(await page.textContent('.rtext h2'), 'v2026.12.36.0.100');
    await page.goBack();
    await page.waitForFunction((t) => document.querySelector('.rtext h2').textContent === t, chosen);
    await page.click('.seg a.sg >> text=Beta');
    assert.match(await page.textContent('.rtext'), /Im Kanal Beta β steht noch nichts/);
    assert.equal(await page.title(), 'Changelog · Apfelkiste · Projuvo');

    // text from the project stays text
    await page.click('.seg a.sg >> text=Alle');
    assert.equal(await page.locator('.rtext img').count(), 0);
    assert.match(await page.textContent('.rtext'), /<img src=x.*bleibt Text/s);
    assert.match(await page.textContent('.rtext'), /Eine unbekannte Art steht als Text da/);

    // the way to the overview is the house
    await page.click('.lib .homeRow');
    await ready(page);
    assert.equal(new URL(page.url()).pathname, '/');
    // the address of an open list is loaded for real
    mock.state.open = { apfelkiste: { kanal: 'nightly', zeilen: 3 } };
    await refresh(page);
    await page.click('.waitline .todos a[href="/apfelkiste/changelog/"]');
    await page.waitForSelector('#stub');
    assert.equal(new URL(page.url()).pathname, '/apfelkiste/changelog/');
    assert.deepEqual(v.problems, []);
    await v.done();
    await mock.close();
  });

  test('a list appears by itself after about 15 seconds; focus, scroll and an open popup stay', async () => {
    const mock = await startMock({ projects: quiet(), security: quietSecurity() });
    const v = await open(mock, { width: 390, height: 700 });
    const { page } = v;
    await page.clock.install();
    await v.go(ROWS);
    await ready(page);
    await page.focus('a.name >> nth=3');
    await page.evaluate(() => scrollTo(0, 420));
    const y = await page.evaluate(() => scrollY);
    const wait = (...names) => Object.fromEntries(names.map((n) => [n, { kanal: 'nightly', zeilen: 2 }]));
    mock.state.open = wait('sternwarte', 'zeitwerk', 'apfelkiste', 'nordlicht');
    await page.clock.runFor(16000);
    await page.waitForSelector('.waitline.on');
    assert.equal(await page.evaluate(() => scrollY), y);
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Nordlicht');

    // the head keeps the one line it had when the page was loaded
    assert.equal(await page.locator('.waitline .more').innerText(), '+3 weitere');
    await page.click('.waitline .more');
    assert.equal(await page.locator('.pop a').count(), 4);
    mock.state.open = wait('sternwarte', 'zeitwerk', 'apfelkiste');
    await refresh(page);
    await page.waitForFunction(() => document.querySelectorAll('.pop a').length === 3);
    assert.equal(await page.locator('.pop').isVisible(), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.pop').isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement.innerText), '+2 weitere');
    // as soon as all of them fit, they stand in the head itself
    mock.state.open = wait('sternwarte');
    await refresh(page);
    await page.waitForFunction(() => document.querySelectorAll('.waitline .todos a').length === 1);
    assert.equal(await page.locator('.waitline .todos a').isVisible(), true);
    assert.equal(await page.locator('.waitline .more').isVisible(), false);
    assert.deepEqual(v.problems, []);
    await v.done();
    await mock.close();
  });

  for (const [width, height] of [[390, 844], [1440, 900], [2560, 1440], [5120, 1440]]) {
    test(`the library stays beside the page, the head above the cards, ${width} px`, async () => {
      const mock = await startMock({ security: urgentSecurity() });
      for (const mode of ['light', 'dark']) {
        const v = await open(mock, { width, height, mode });
        const { page } = v;
        for (const path of ['/', '/apfelkiste/', '/apfelkiste/changelog/', '/apfelkiste/roadmap/', '/apfelkiste/sicherheit/', '/sicherheit/', '/_seite/ueber.html']) {
          await v.go(path);
          await page.waitForSelector(path.includes('ueber') ? '.doc .area' : 'main[aria-busy="false"]');
          const label = `${width} ${mode} ${path}`;
          const r = await page.evaluate(() => {
            const box = (e) => e.getBoundingClientRect();
            const lib = box(document.querySelector('.lib')), main = box(document.querySelector('main'));
            const head = [...document.querySelectorAll('main .stage, main .waitline, main .ahead')].filter((e) => e.getClientRects().length).map((e) => box(e).bottom);
            const cards = [...document.querySelectorAll('main .tile, main .area, main .card, main .xr, main .sum, main .allsum, main .side, main .rtext, main .seg, main .surface, main .rsum')]
              .filter((e) => e.getClientRects().length).map((e) => box(e).top);
            return { lib: [lib.left, lib.top, lib.width, lib.height], main: [main.left, main.top, main.right], gap: Math.min(...cards) - Math.max(...head), cards: cards.length };
          });
          assert.ok(r.cards > 0, label + ': no card found');
          assert.ok(r.gap >= 12 && r.gap <= 48, `${label}: ${r.gap} px between head and first card`);
          // the library beside the page and as high as the window, or a slim bar above it
          assert.deepEqual(r.lib, width < 900 ? [0, 0, width, 57] : [0, 0, width < 1900 ? 288 : 336, height], label + ': library');
          assert.deepEqual(r.main, width < 900 ? [0, 57, width] : [r.lib[2], 0, width], label + ': page beside the library');
          await page.evaluate(() => scrollTo(0, 1e6));
          assert.equal(await page.evaluate(() => Math.abs(Math.round(document.querySelector('.lib').getBoundingClientRect().top))), 0, label + ': the library scrolls away');
        }
        assert.deepEqual(v.problems, []);
        await v.done();
      }
      await mock.close();
    });
  }

  test('many entries that come later never make the head grow', async () => {
    const mock = await startMock({ projects: quiet(), security: quietSecurity() });
    const v = await open(mock, { width: 1080 });
    const { page } = v;
    await v.go(ROWS);
    await ready(page);
    const head = async () => Math.round((await page.locator('.waitline').boundingBox()).height);
    const height = await head();
    mock.state.open = Object.fromEntries(mock.state.projects.map((p) => [decodeURIComponent(p.pfad), { kanal: 'nightly', zeilen: 1 }]));
    await refresh(page);
    await page.waitForSelector('.waitline .more');
    await page.waitForFunction(() => document.querySelectorAll('.waitline .pop a').length === 7);
    assert.equal(await head(), height);
    await page.click('.waitline .more');
    assert.equal(await page.locator('.pop a').count(), 7);
    await inspect(page, 'many lists');
    assert.deepEqual(v.problems, []);
    await v.done();
    await mock.close();
  });

  test('light and dark: the system once, then the own choice, kept in the cookie', async () => {
    const mock = await startMock();
    const v = await open(mock, { mode: 'dark' });
    const { page, context } = v;
    const cookie = async () => (await context.cookies()).find((c) => c.name === 'clr-mode');
    await v.go(ROWS);
    await ready(page);
    assert.equal(await page.getAttribute('html', 'data-m'), 'dark');
    assert.equal((await cookie()).value, 'dark');
    await page.click('[data-act="theme"]');
    assert.equal(await page.getAttribute('html', 'data-m'), 'light');
    assert.equal((await cookie()).value, 'light');
    assert.equal((await cookie()).path, '/');
    await page.reload();
    await ready(page);
    assert.equal(await page.getAttribute('html', 'data-m'), 'light');
    // the confirm list may change it in another tab
    await context.addCookies([{ name: 'clr-mode', value: 'dark', url: mock.address }]);
    await refresh(page);
    await page.waitForFunction(() => document.documentElement.dataset.m === 'dark');
    assert.deepEqual(v.problems, []);
    await v.done();
    await mock.close();
  });

  test('keyboard: every link is reachable and shows its focus', async () => {
    const mock = await startMock();
    const v = await open(mock);
    const { page } = v;
    for (const path of ['/', '/apfelkiste/changelog/', '/sternwarte/']) {
      await v.go(path);
      await ready(page);
      const total = await page.$$eval('a[href], button:not(:disabled), input, summary, .tscroll', (els) => els.filter((e) => e.getClientRects().length && getComputedStyle(e).visibility === 'visible').length);
      const seen = new Set();
      for (let i = 0; i < Math.min(total, 60); i++) {
        await page.keyboard.press('Tab');
        const at = await page.evaluate(() => {
          // a name draws its ring around all of its tile, the heading of a tile on the page of a project lets the tile draw it
          const at = document.activeElement, e = at.matches('.tile4 a.go') ? at.closest('.tile4') : at.matches('.find input') ? at.closest('.find') : at, s = getComputedStyle(e, e.matches('a.name') ? '::after' : null);
          const lum = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number).map((n) => { n /= 255; return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; }).reduce((sum, n, i) => sum + n * [0.2126, 0.7152, 0.0722][i], 0);
          // the ring lies outside the element, or inside it where its offset is negative
          let under = parseFloat(s.outlineOffset) < 0 ? e : e.parentElement;
          while (under.parentElement && getComputedStyle(under).backgroundColor === 'rgba(0, 0, 0, 0)') under = under.parentElement;
          const a = lum(s.outlineColor), b = lum(getComputedStyle(under).backgroundColor);
          return { tag: at.tagName, what: at.className + ' ' + (at.getAttribute('href') || at.getAttribute('data-lib') || at.getAttribute('data-value') || at.getAttribute('data-act') || at.getAttribute('aria-label') || '') + ' ' + (at.closest('.tile4')?.dataset.k || ''), ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2,
            contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
        });
        assert.ok(at.ring, path + ': no focus ring on ' + at.what);
        assert.ok(at.contrast >= 3, path + ': faint focus ring on ' + at.what + ' ' + at.contrast.toFixed(2));
        seen.add(at.what);
      }
      assert.equal(seen.size, Math.min(total, 60), path + ': focus got stuck');
    }
    await v.go(ROWS);
    await ready(page);
    await page.focus('a.zl[data-row="mockups"] >> nth=0');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#stub');
    assert.deepEqual(v.problems, []);
    await v.done();
    await mock.close();
  });

  test('without a version file the about page says so', async () => {
    const mock = await startMock({ version: null });
    const v = await open(mock);
    await v.go('/_seite/ueber.html');
    await v.page.waitForFunction(() => document.getElementById('version').textContent.includes('ohne Versionsnummer'));
    assert.deepEqual(v.problems.filter((p) => !p.includes('version.json')), []);
    await v.done();
    await mock.close();
  });
});

const tools = { describe, test, assert, open, startMock, ready, refresh, boxes, inspect, shot, homeAt };
security.register(tools);
house.register(tools);
overview.register(tools);
account.register(tools);
numbers.register(tools);
projectPage.register(tools);
settingsPage.register(tools);
backdrop.register(tools);
logo.register(tools);
widths.register(tools);
stages.register(tools);
libraryPage.register(tools);
designs.register(tools);

describe('sign', { concurrency: 8 }, () => {
  const NAMES = ['Ahorn', 'Birke', 'Zeder', 'Distel', 'Esche', 'Farn', 'Ginster', 'Hasel', 'Iris', 'Jasmin', 'Kiefer', 'Linde', 'Mohn', 'Nelke', 'Olive', 'Pappel', 'Quitte', 'Rose', 'Salbei', 'Tanne', 'Ulme', 'Veilchen', 'Weide', 'Ysop', 'Äpfel & Birnen'];
  const make = (names) => names.map((ordner) => ({ ...sampleProjects()[5], ordner, pfad: encodeURIComponent(ordner.normalize('NFC').toLowerCase()) }));
  /** Name and drawing of everything on the overview. */
  const looks = async (page) => Object.fromEntries(await page.$$eval('.tiles .tile', (els) => els.map((e) => [e.querySelector('.nm').textContent, e.querySelector('.sign').innerHTML])));

  test('the sign of a project never changes when others come or go, and is the same on its page', async () => {
    const mock = await startMock({ projects: make(NAMES) });
    const v = await open(mock);
    const { page } = v;
    await v.go(ROWS);
    await ready(page);
    const all = await looks(page);
    assert.equal(Object.keys(all).length, NAMES.length);
    assert.ok(new Set(Object.values(all)).size > 6, 'the names spread over the signs');
    for (const some of [NAMES.slice(0, 15), NAMES.slice(10), NAMES.filter((n, i) => i % 3 === 0), [NAMES[4]]]) {
      mock.state.projects = make(some);
      await refresh(page);
      await page.waitForFunction((n) => document.querySelectorAll('.tiles .tile').length === n, some.length);
      for (const [name, sign] of Object.entries(await looks(page))) assert.equal(sign, all[name], name);
    }
    mock.state.projects = make(NAMES);
    await v.go('/linde/');
    await ready(page);
    assert.equal(await page.$eval('.stage .real.sign', (e) => e.innerHTML), all.Linde);
    assert.deepEqual(v.problems, []);
    await v.done();
    await mock.close();
  });
});

// one after the other: both use the clipboard of the headless browser
describe('copying', () => {
  test('a failed update keeps the page, says so and can be copied; reload keeps the place', async () => {
    const mock = await startMock();
    const v = await open(mock, { context: { permissions: ['clipboard-read', 'clipboard-write'] } });
    const { page } = v;
    await v.go('/apfelkiste/changelog/?v=nightly%3Av2026.12.20.0.100');
    await ready(page);
    const still = await boxes(page, '.stage, .side, .seg, .vlist, .rtext');
    mock.state.failChangelog = true;
    await refresh(page);
    await page.waitForSelector('.notice');
    assert.equal(await page.textContent('.rtext h2'), 'v2026.12.20.0.100');
    assert.deepEqual(await boxes(page, '.stage, .side, .seg, .vlist, .rtext'), still);
    assert.match(await page.textContent('.notice .head'), /nicht aktualisiert.*Fehler 500/);
    await page.click('.notice .swap');
    await page.waitForSelector('.notice .swap.done');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(copied, /nicht aktualisiert.*Status: 500.*Version: v2026\.12\.1\.0\.1.*Zeit: /s);
    await inspect(page, 'stale notice');
    await shot(page, '1440-light-stale');
    mock.state.failChangelog = false;
    await refresh(page);
    await page.waitForSelector('.notice', { state: 'detached' });

    await v.go(ROWS);
    await ready(page);
    await page.setViewportSize({ width: 390, height: 600 });
    // the head is measured anew for the narrow width first
    await page.waitForTimeout(300);
    await page.evaluate(() => scrollTo(0, 500));
    await page.waitForFunction(() => history.state && history.state.y === 500);
    await page.reload();
    await ready(page);
    assert.equal(await page.evaluate(() => scrollY), 500);
    assert.deepEqual(v.problems.filter((p) => !/500/.test(p)), []);
    await v.done();
    await mock.close();
  });

  test('copying works without navigator.clipboard, as on http://projekte/', async () => {
    const mock = await startMock({ fail: 'folder' });
    const v = await open(mock, {
      context: { permissions: ['clipboard-read', 'clipboard-write'] },
      init: () => {
        window.read = navigator.clipboard.readText.bind(navigator.clipboard);
        Object.defineProperty(navigator, 'clipboard', { value: undefined });
      },
    });
    await v.go(ROWS);
    await v.page.click('.problem .swap');
    await v.page.waitForSelector('.problem .swap.done');
    assert.match(await v.page.evaluate(() => window.read()), /Fehler 500.*EACCES.*Zeit: /s);
    await v.done();
    await mock.close();
  });
});
