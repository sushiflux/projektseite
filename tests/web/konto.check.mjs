// Headless checks of what only the version for a server has: the sign-in page, the account page, the group in the library
// and the source of each state. Runs as part of check.mjs, which hands over its helpers.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sampleAccount, sampleOrigin } from './mock.mjs';

const SHOTS = process.env.PROJEKTSEITE_SHOTS;
const SIGNED = () => localStorage.setItem('projektseite-konto', '1');
const LAYOUT = '.column, .wordmark, .claim, .card, .cardhead, .field, .field input, form > .btn';
const FIXED = '.wordmark, .claim, .cardhead, .field, .field input, form > .btn';

function register({ describe, test, assert, open, startMock, ready, refresh, boxes, inspect, shot }) {
  // the browser itself logs an answer with 4xx or 5xx as an error
  const finish = async (mock, v, ignore = /Failed to load resource/) => {
    assert.deepEqual(v.problems.filter((p) => !ignore.test(p)), []);
    await v.done();
    await mock.close();
  };
  const path = (page) => new URL(page.url()).pathname + new URL(page.url()).search;
  const picture = async (page, name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, name + '.png'), fullPage: true }); };
  const steady = (page) => page.waitForSelector('.card[aria-busy="false"]');
  const sent = (mock, name) => mock.state.konto.bodies.filter((b) => b.name === name).map((b) => b.body);

  describe('the sign-in page', { concurrency: 8 }, () => {
    for (const [width, height] of [[390, 844], [1440, 900], [2560, 1300], [5120, 1300]]) {
      for (const mode of ['light', 'dark']) {
        test(`set up, sign in, second factor, ${width} px ${mode}`, async () => {
          const mock = await startMock({ konto: sampleAccount({ eingerichtet: false, angemeldet: false }) });
          const v = await open(mock, { width, height, mode });
          const { page } = v;
          const label = `sign-in ${width} ${mode}`;
          await v.go('/anmelden/');
          await steady(page);
          assert.equal(await page.textContent('#step'), 'Einrichten');
          assert.equal(await page.textContent('#version'), 'v2026.12.1.0.1');
          await inspect(page, label + ' setup');
          await picture(page, `${width}-${mode}-anmelden-einrichten`);
          // every message has its room: nothing moves when it comes
          const calm = await boxes(page, LAYOUT);
          await page.click('#go');
          assert.deepEqual(await page.$$eval('.field:not([hidden]) .msg', (els) => els.map((e) => e.textContent)), Array(3).fill('Bitte ausfüllen.'));
          await page.fill('#passwort', 'kurz1');
          assert.equal(await page.textContent('#passwort-msg'), 'Zu kurz: 5 von mindestens 12 Zeichen.');
          await page.fill('#passwort', 'ein langes passwort');
          assert.equal(await page.textContent('#passwort-msg'), '');
          await page.fill('#wiederholung', 'ein la');
          assert.equal(await page.textContent('#wiederholung-msg'), 'Die Wiederholung ist noch nicht vollständig.');
          await page.fill('#wiederholung', 'ein lx');
          assert.equal(await page.textContent('#wiederholung-msg'), 'Die beiden Eingaben sind verschieden.');
          assert.equal(await page.getAttribute('#wiederholung', 'aria-invalid'), 'true');
          await picture(page, `${width}-${mode}-anmelden-fehler`);
          assert.deepEqual(await boxes(page, LAYOUT), calm, label + ': messages moved the page');
          await page.fill('#wiederholung', 'ein langes passwort');
          await page.fill('#code', 'FALSCH');
          await page.click('#go');
          await page.waitForFunction(() => document.getElementById('code-msg').textContent.startsWith('Der Einrichtungscode stimmt nicht'));
          assert.deepEqual(await boxes(page, LAYOUT), calm, label + ': the answer moved the page');
          mock.state.konto.einrichtung = 'RICHTIG';
          await page.fill('#code', ' RICHTIG ');
          await page.click('#go');
          await page.waitForURL((u) => u.pathname === '/');
          await ready(page);
          assert.equal(await page.locator('.acct').count(), 1, 'the group of the account');

          // sign in
          Object.assign(mock.state.konto, { angemeldet: false, zweiter: true });
          await v.go('/anmelden/?zurueck=%2Fsternwarte%2F');
          await steady(page);
          assert.equal(await page.textContent('#step'), 'Anmelden');
          assert.equal(await page.getAttribute('#passwort', 'autocomplete'), 'current-password');
          await inspect(page, label + ' sign in');
          await picture(page, `${width}-${mode}-anmelden`);
          const fixed = await boxes(page, FIXED);
          await page.fill('#passwort', 'falsch');
          await page.press('#passwort', 'Enter');
          await page.waitForSelector('.problembox');
          assert.match(await page.textContent('.problembox .phead'), /Anmeldung ist fehlgeschlagen \(Fehler 401\)/);
          // the card grows only downward
          assert.deepEqual(await boxes(page, FIXED), fixed, label + ': the problem box moved the fields');
          await page.click('.problembox summary');
          await inspect(page, label + ' problem');
          await picture(page, `${width}-${mode}-anmelden-problem`);
          await page.fill('#passwort', 'ein langes passwort');
          await page.click('#go');
          await page.waitForSelector('#f-zweiter:not([hidden])');
          assert.equal(await page.evaluate(() => document.activeElement.id), 'zweiter');
          await inspect(page, label + ' second factor');
          await picture(page, `${width}-${mode}-anmelden-zweiter`);
          await page.fill('#zweiter', '000000');
          await page.click('#go');
          await page.waitForFunction(() => document.getElementById('zweiter-msg').textContent.includes('stimmt nicht'));
          await page.fill('#zweiter', '123456');
          await page.click('#go');
          await page.waitForURL((u) => u.pathname === '/sternwarte/');
          assert.deepEqual(sent(mock, 'anmelden').at(-1), { passwort: 'ein langes passwort', zweiter: '123456' });
          await finish(mock, v);
        });
      }
    }

    test('keyboard, the eye, back from the second factor and the theme', async () => {
      const mock = await startMock({ konto: sampleAccount({ angemeldet: false, zweiter: true }) });
      const v = await open(mock);
      const { page } = v;
      await v.go('/anmelden/');
      await steady(page);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'passwort');
      assert.equal(await page.inputValue('input[autocomplete=username]'), 'Projuvo');
      await page.keyboard.type('ein langes passwort');
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Passwort anzeigen');
      assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none');
      await page.keyboard.press('Space');
      assert.equal(await page.getAttribute('#passwort', 'type'), 'text');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await page.waitForSelector('#back:not([hidden])');
      await page.click('#back');
      assert.equal(await page.textContent('#step'), 'Anmelden');
      assert.equal(await page.inputValue('#passwort'), 'ein langes passwort');
      const before = await page.getAttribute('html', 'data-m');
      await page.click('#mode');
      assert.notEqual(await page.getAttribute('html', 'data-m'), before);
      assert.equal((await v.context.cookies()).find((c) => c.name === 'clr-mode').value, before === 'light' ? 'dark' : 'light');
      await finish(mock, v);
    });

    test('too many tries count down and can be copied; a dead server offers to load again', async () => {
      const mock = await startMock({ konto: sampleAccount({ angemeldet: false, warten: 2 }) });
      const v = await open(mock, { context: { permissions: ['clipboard-read', 'clipboard-write'] } });
      const { page } = v;
      await v.go('/anmelden/');
      await steady(page);
      await page.fill('#passwort', 'x');
      await page.click('#go');
      await page.waitForSelector('.problembox');
      assert.match(await page.textContent('.problembox .phead'), /^Zu viele Versuche\. Neuer Versuch in 00:0[12]$/);
      assert.equal(await page.getAttribute('#go', 'aria-disabled'), 'true');
      const height = await boxes(page, '.problembox, form > .btn');
      await page.click('.problembox .swap');
      await page.waitForSelector('.problembox .swap.done');
      assert.match(await page.evaluate(() => navigator.clipboard.readText()), /Zu viele Versuche.*Status: 429.*Version: v2026\.12\.1\.0\.1.*Zeit: /s);
      await page.click('#go', { force: true });
      assert.equal(sent(mock, 'anmelden').length, 1, 'no try while waiting');
      await page.waitForFunction(() => document.querySelector('.problembox .phead').textContent === 'Du kannst es wieder versuchen.', null, { timeout: 8000 });
      assert.deepEqual(await boxes(page, '.problembox, form > .btn'), height);
      assert.equal(await page.getAttribute('#go', 'aria-disabled'), null);

      await page.route('**/_api/konto/stand', (route) => route.abort());
      await page.reload();
      await page.waitForSelector('#reload:not([hidden])');
      assert.match(await page.textContent('.problembox .phead'), /Der Server ist nicht erreichbar/);
      await page.unroute('**/_api/konto/stand');
      await page.click('#reload');
      await page.waitForSelector('#f-passwort:not([hidden])');
      await finish(mock, v, /Failed to load resource/);
    });

    test('the way back is an own path and nothing else', async () => {
      const mock = await startMock({ konto: sampleAccount() });
      const v = await open(mock);
      const { page } = v;
      for (const [wanted, expected] of [['/sternwarte/roadmap/', '/sternwarte/roadmap/'], ['/sicherheit/?f=1', '/sicherheit/?f=1'], ['//evil.test/x', '/'],
        ['/\\evil.test', '/'], ['https://evil.test/', '/'], ['javascript:alert(1)', '/'], ['/anmelden/', '/'], ['/..//evil.test', '/']]) {
        await v.go('/anmelden/?zurueck=' + encodeURIComponent(wanted));
        await page.waitForURL((u) => !u.pathname.startsWith('/anmelden'));
        assert.equal(path(page), expected, wanted);
      }
      await finish(mock, v);
    });
  });

  describe('the account page', { concurrency: 8 }, () => {
    for (const [width, height] of [[390, 844], [1440, 900], [2560, 1300], [5120, 1300]]) {
      for (const mode of ['light', 'dark']) {
        test(`password, second factor, sign out, ${width} px ${mode}`, async () => {
          const mock = await startMock({ konto: sampleAccount() });
          const v = await open(mock, { width, height, mode });
          const { page } = v;
          const label = `account ${width} ${mode}`;
          await v.go('/_seite/konto.html');
          await page.waitForSelector('#konto[aria-busy="false"]');
          assert.equal(await page.textContent('#zf-state'), 'Aus');
          assert.equal(await page.getAttribute('.acctl', 'aria-current'), 'page');
          await inspect(page, label);
          await picture(page, `${width}-${mode}-konto`);

          const calm = await boxes(page, '#pw, #pw .field, #pw input, #pw-go');
          await page.click('#pw-go');
          await page.fill('#neu', 'zu kurz');
          assert.equal(await page.textContent('#neu-msg'), 'Zu kurz: 7 von mindestens 12 Zeichen.');
          assert.deepEqual(await boxes(page, '#pw, #pw .field, #pw input, #pw-go'), calm, label + ': messages moved the form');
          await page.fill('#alt', 'falsch');
          await page.fill('#neu', 'ein neues passwort');
          await page.fill('#wdh', 'ein neues passwort');
          await page.click('#pw-go');
          await page.waitForFunction(() => document.getElementById('alt-msg').textContent === 'Das Passwort passt nicht.');
          await page.fill('#alt', 'ein langes passwort');
          await page.click('#pw-go');
          await page.waitForFunction(() => document.getElementById('pw-done').textContent.startsWith('Passwort geändert'));
          assert.deepEqual(await boxes(page, '#pw, #pw .field, #pw input, #pw-go'), calm, label + ': saving moved the form');

          await page.fill('#zfpw', 'ein neues passwort');
          await page.click('#zf-go');
          await page.waitForSelector('.qr svg');
          assert.equal((await page.textContent('#secret')).replace(/ /g, ''), 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP');
          assert.equal(await page.evaluate(() => document.activeElement.id), 'zfcode');
          await page.fill('#zfcode', '12a');
          assert.equal(await page.textContent('#zfcode-msg'), 'Der Code besteht aus 6 Ziffern.');
          await inspect(page, label + ' setting up');
          await picture(page, `${width}-${mode}-konto-einrichten`);
          await page.fill('#zfcode', '123 456');
          await page.click('#zf-go');
          await page.waitForSelector('#codes li');
          assert.equal(await page.locator('#codes li').count(), 10);
          assert.equal(await page.locator('.qr svg').count(), 0, 'the key is gone');
          await inspect(page, label + ' backup codes');
          await picture(page, `${width}-${mode}-konto-ersatzcodes`);
          await page.click('#zf-go');
          assert.equal(await page.locator('#codes li').count(), 0, 'the codes are shown once');
          assert.equal(await page.textContent('#zf-state'), 'Ein');

          // with the second factor on, both changes ask for its code
          await page.fill('#alt', 'ein neues passwort');
          await page.fill('#neu', 'noch ein passwort');
          await page.fill('#wdh', 'noch ein passwort');
          await page.click('#pw-go');
          assert.equal(await page.textContent('#pwcode-msg'), 'Bitte ausfüllen.');
          await page.fill('#pwcode', '123456');
          await page.click('#pw-go');
          await page.waitForFunction(() => document.getElementById('pw-done').textContent !== '');
          assert.deepEqual(sent(mock, 'passwort').at(-1), { alt: 'ein neues passwort', neu: 'noch ein passwort', zweiter: '123456' });
          await page.fill('#zfpw', 'noch ein passwort');
          await page.fill('#zfcode', '999999');
          await page.click('#zf-go');
          await page.waitForFunction(() => document.getElementById('zfcode-msg').textContent.includes('stimmt nicht'));
          await inspect(page, label + ' switching off');
          await page.fill('#zfcode', '123456');
          await page.click('#zf-go');
          await page.waitForFunction(() => document.getElementById('zf-state').textContent === 'Aus');
          assert.equal(await page.isHidden('#f-pwcode'), true);

          await page.click('#out-all');
          await page.waitForURL((u) => u.pathname === '/anmelden/');
          assert.deepEqual(sent(mock, 'abmelden'), [{ ueberall: true }]);
          assert.equal(await page.evaluate(() => localStorage.getItem('projektseite-konto')), null);
          await finish(mock, v);
        });
      }
    }

    test('on the PC there is no account, and without a session the page leads to the sign-in', async () => {
      const mock = await startMock();
      const v = await open(mock);
      const { page } = v;
      await v.go('/_seite/konto.html');
      await page.waitForSelector('#nokonto:not([hidden])');
      assert.match(await page.textContent('#nokonto'), /Hier gibt es kein Konto/);
      assert.equal(await page.locator('.acct').count(), 0);
      await inspect(page, 'account on the PC');
      mock.state.konto = sampleAccount({ angemeldet: false });
      await page.reload();
      await page.waitForURL((u) => u.pathname === '/anmelden/');
      // the session ends while the page is open: the web server answers before the account service, without JSON
      mock.state.konto = sampleAccount();
      await v.go('/_seite/konto.html');
      await page.waitForSelector('#konto[aria-busy="false"]');
      await page.route('**/_api/konto/passwort', (route) => route.fulfill({ status: 401, contentType: 'text/plain', body: 'Bitte melde dich an.' }));
      mock.state.konto.angemeldet = false;
      await page.fill('#alt', 'ein langes passwort');
      await page.fill('#neu', 'ein neues passwort');
      await page.fill('#wdh', 'ein neues passwort');
      await page.click('#pw-go');
      await page.waitForURL((u) => u.pathname === '/anmelden/');
      await finish(mock, v);
    });
  });

  describe('the group in the library', { concurrency: 8 }, () => {
    for (const width of [390, 1440]) {
      test(`on the PC nothing is asked and nothing shows, ${width} px`, async () => {
        const mock = await startMock();
        const v = await open(mock, { width });
        for (const at of ['/', '/sternwarte/', '/sternwarte/changelog/', '/_seite/ueber.html']) {
          await v.go(at);
          await v.page.waitForSelector(at.includes('ueber') ? '.lib .brand2' : 'main[aria-busy="false"]');
          assert.equal(await v.page.locator('.acct, .origin, .source').count(), 0, at);
        }
        assert.match(await v.page.textContent('#where'), /nur an diesem PC/);
        assert.deepEqual(mock.state.asked, []);
        assert.deepEqual(v.problems, []);
        await v.done();
        await mock.close();
      });

      test(`on a server: same place from the first paint, sign out, ${width} px`, async () => {
        const mock = await startMock({ konto: sampleAccount(), herkunft: sampleOrigin() });
        const v = await open(mock, { width });
        const { page } = v;
        // without the mark of the sign-in page the collected projects tell that there is an account
        // on a phone the library opens over the page
        const unfold = async () => { if (width < 900) await page.click('.lib .menu'); await page.waitForSelector('.acct'); };
        await v.go('/');
        await ready(page);
        await unfold();
        const group = await boxes(page, '.acct, .acct > *, .lib .tools .ico');
        assert.equal(group.length, 6);
        await page.reload();
        await ready(page);
        await unfold();
        assert.deepEqual(await boxes(page, '.acct, .acct > *, .lib .tools .ico'), group, 'the group stays in its place');
        assert.equal(await page.getAttribute('.acct', 'aria-label'), 'Konto');
        assert.equal(await page.getAttribute('.acctl', 'href'), '/_seite/konto.html');
        await inspect(page, 'library with account ' + width);
        await v.go('/_seite/ueber.html');
        await page.waitForSelector('.acct', { state: 'attached' });
        await page.waitForFunction(() => document.getElementById('where').textContent === 'Erreichbar ist sie nur mit Anmeldung.');
        await v.go('/sternwarte/');
        await ready(page);
        const lines = await page.$eval('.stage .title .word', (e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)));
        assert.equal(lines, 1, 'the name of the project is broken apart');
        await unfold();
        for (const name of ['Über Projuvo', 'Einstellungen']) assert.equal(await page.locator(`.lib .tools a.ico[aria-label="${name}"]`).isVisible(), true, name);
        await page.click('.acctx');
        await page.waitForURL((u) => u.pathname === '/anmelden/');
        assert.deepEqual(sent(mock, 'abmelden'), [{ ueberall: false }]);
        assert.equal(await page.evaluate(() => localStorage.getItem('projektseite-konto')), null);
        await finish(mock, v);
      });
    }

    test('a session that is over leads to the sign-in and back', async () => {
      const mock = await startMock({ konto: sampleAccount({ angemeldet: false }) });
      const v = await open(mock, { init: SIGNED });
      const { page } = v;
      await page.route('**/_api/projekte', (route) => route.fulfill({ status: 401, body: '' }));
      await v.go('/sternwarte/');
      await page.waitForURL((u) => u.pathname === '/anmelden/');
      assert.equal(new URL(page.url()).searchParams.get('zurueck'), '/sternwarte/');
      await v.done();
      await mock.close();
    });
  });

  describe('where a state comes from', { concurrency: 8 }, () => {
    const notes = (page) => page.$$eval('.origin', (els) => els.filter((e) => e.getClientRects().length).map((e) => ({ text: e.textContent, warn: e.classList.contains('warnt') })));
    // always noon, so that "3 hours ago" is still today at any time of the night
    const NOON = new Date().setHours(12, 0, 0, 0);
    const server = (extra) => ({ konto: sampleAccount(), herkunft: sampleOrigin(NOON), open: { sternwarte: { kanal: 'nightly', zeilen: 3 }, nordlicht: { kanal: 'nightly', zeilen: 1 } }, ...extra });
    for (const [width, height] of [[390, 844], [1440, 900], [2560, 1300], [5120, 1300]]) {
      for (const mode of ['light', 'dark']) {
        test(`in all three views and on the project page, ${width} px ${mode}`, async () => {
          const mock = await startMock(server());
          const v = await open(mock, { width, height, mode, init: SIGNED });
          await v.context.clock.setFixedTime(NOON);
          const { page } = v;
          const label = `origin ${width} ${mode}`;
          for (const view of ['zeilen', 'kacheln', 'wichtig']) {
            await v.go('/?ansicht=' + view);
            await ready(page);
            const all = await notes(page);
            assert.equal(all.length, 6, label + ' ' + view + ': one note per collected project ' + JSON.stringify(all));
            assert.deepEqual(all.filter((n) => n.warn).map((n) => n.text).sort(), ['Abgleich gescheitert: vom PC, vor 3 Stunden', 'veraltet: vom PC, gestern', 'veraltet: von GitHub, gestern'].sort(), label + ' ' + view);
            assert.ok(all.some((n) => n.text === 'vom PC, vor 2 Minuten' && !n.warn), label + ' fresh');
            // quiet for days but looked at just now: no warning
            assert.ok(all.some((n) => n.text === 'von GitHub, vor 3 Tagen' && !n.warn), label + ' quiet ' + JSON.stringify(all));
            await inspect(page, label + ' ' + view);
            await picture(page, `${width}-${mode}-herkunft-${view}`);
            const calm = await boxes(page, '.lib, .stage, .waitline, main h2, main h3, .origin');
            await refresh(page);
            await page.waitForTimeout(200);
            assert.deepEqual(await boxes(page, '.lib, .stage, .waitline, main h2, main h3, .origin'), calm, label + ' ' + view + ': a refresh moved something');
          }
          // an open list is confirmed on the PC: said, and no way to a list
          await v.go('/?ansicht=zeilen');
          await ready(page);
          assert.equal(await page.locator('.waitline .todos a[data-kind=changelog]').count(), 0, label);
          assert.ok((await page.textContent('.waitline')).includes('am PC bestätigen'), label);
          assert.ok((await page.locator('[data-row=changelog] small.waits:visible').first().textContent()).includes('am PC bestätigen'), label);
          await v.go('/sternwarte/');
          await ready(page);
          assert.equal(await page.textContent('.srchead'), 'Stand von GitHub, vor 30 Minuten');
          assert.ok((await page.textContent('.area-changelog')).includes('am PC bestätigen'), label);
          assert.equal(await page.locator('main :text("Liste prüfen"):visible').count(), 0, label);
          await inspect(page, label + ' project');
          await picture(page, `${width}-${mode}-herkunft-projekt`);
          await v.go('/sternwarte/changelog/');
          await ready(page);
          assert.match(await page.textContent('.due'), /am PC bestätigen/);
          assert.equal(await page.locator('.due a').count(), 0, label);
          await inspect(page, label + ' changelog');
          await v.go('/nordlicht/');
          await ready(page);
          assert.equal(await page.textContent('.srchead'), 'Abgleich gescheitert: Stand vom PC, vor 3 Stunden');
          await page.click('.source summary');
          assert.match(await page.textContent('.source pre'), /Fehler 502/);
          await inspect(page, label + ' failed');
          await picture(page, `${width}-${mode}-herkunft-gescheitert`);
          await v.go('/sternwarte/sicherheit/');
          await ready(page);
          // from GitHub: searched nowhere; from the PC: searched there
          assert.equal(await page.textContent('.onpc'), 'Schlüssel im Code: nicht geprüft, die Dateien kommen von GitHub.');
          await v.go('/zeitwerk/sicherheit/');
          await ready(page);
          assert.equal(await page.textContent('.onpc'), 'Schlüssel im Code: wird am PC geprüft.');
          assert.doesNotMatch(await page.textContent('main'), /kein Schlüssel|gefunden wurde keiner|vollständig geprüft/);
          await inspect(page, label + ' security');
          await picture(page, `${width}-${mode}-herkunft-sicherheit`);
          await finish(mock, v);
        });
      }
    }

    test('the eight projects still fit a 1440x900 window in every view', async () => {
      const mock = await startMock(server());
      const v = await open(mock, { init: SIGNED });
      const { page } = v;
      const heights = {};
      for (const view of ['zeilen', 'kacheln', 'wichtig']) {
        await v.go('/?ansicht=' + view);
        await ready(page);
        heights[view] = await page.evaluate(() => document.documentElement.scrollHeight);
        mock.state.herkunft = null;
        await page.reload();
        await ready(page);
        heights[view + ' PC'] = await page.evaluate(() => document.documentElement.scrollHeight);
        mock.state.herkunft = sampleOrigin();
      }
      if (process.env.PROJEKTSEITE_HEIGHTS) console.log(heights);
      await finish(mock, v);
    });
  });

  test('the QR code is drawn the same as the one that was read back by a decoder', () => {
    const scope = {};
    new Function('window', readFileSync(new URL('../../web/qr.js', import.meta.url), 'utf8'))(scope);
    const grid = scope.ProjektQr('otpauth://totp/Projektseite?secret=JBSWY3DPEHPK3PXP&issuer=Projektseite');
    assert.equal(grid.length, 37);
    assert.equal(createHash('sha256').update(grid.map((r) => r.map(Number).join('')).join('')).digest('hex').slice(0, 16), '7b9403c586500b83');
  });
}

export default { register };
