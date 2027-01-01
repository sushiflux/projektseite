// The settings page: every state of the contract on the PC and on a server, what each button sends, its own dialogs,
// the switch of the folder while the server is away, and the gear that leads there. All names and addresses are
// invented. Runs as part of check.mjs, which hands over its helpers.
import { sampleAccount, settingsOf, serverSettings, githubOf, githubOn, unraidOf, order, orderId, chosen, ago, NEW_APP } from './mock.mjs';

const HELPER = 'Das Hilfsprogramm auf diesem PC läuft nicht. Es startet mit Windows, oder sofort mit diesem Befehl im Ordner von Projuvo: .\\projektseite.ps1 start';
const CODE = 'K7QM-2XHD-RF4P-N6TA';
const signIn = (extra) => ({ code: 'WDJB-MJHT', adresse: 'https://github.com/login/device', bis: ago(-0.2), stand: 'wartet', ...extra });
const folderError = (fehler, kopf, text) => ({ fehler, kopf, text: text + '\n\nOrdner: E:\\Sehr\\Tief\\Verschachtelt\\Projekte' });
const connected = unraidOf({ stand: 'an', adresse: 'http://192.0.2.10:8080', bekannt: true, gesendet: ago(0.02) });
const many = Array.from({ length: 200 }, (x, i) => 'Projekt-' + String(i + 1).padStart(3, '0') + (i % 17 ? '' : '-mit-einem-sehr-langen-namen-ohne-leerzeichen'));
const preview = (extra) => chosen({ vorschau: { pfad: 'E:\\Arbeit\\Projekte', gleich: false, projekte: 214, namen: many, ...extra } });

/** name, state of the server, query of the address, what is on screen */
const STATES = [
  ['pc first start', settingsOf(), '', /D:\\Projekte.*12 Projekte gefunden.*Adresse auf Unraid.*Noch nicht verbunden/s],
  ['helper missing', settingsOf({ helfer: { laeuft: false, text: HELPER } }), '', /Das Hilfsprogramm auf diesem PC läuft nicht.*projektseite\.ps1 start/s],
  ['helper never seen', settingsOf({ helfer: null, ordner: null }), '', /Noch nicht bekannt.*hat sich noch nicht gemeldet/s],
  ['folder gone', settingsOf({ ordner: { pfad: 'D:\\Projekte', da: false, projekte: 0 } }), '', /Diesen Ordner gibt es nicht mehr.*Neuen Ordner wählen/s],
  ['window open', settingsOf({ auftrag: order('waehlen') }), '', /Das Fenster von Windows ist offen/],
  ['preview', settingsOf({ auftrag: preview() }), '', /Diesen Ordner nehmen\?.*214 Projekte gefunden.*Dazu 14 weitere/s],
  ['same folder', settingsOf({ auftrag: preview({ gleich: true }) }), '', /Kein Wechsel nötig/],
  ['refused folder', settingsOf({ auftrag: order('waehlen', { stand: 'fehler', fehler: folderError('gesperrt', 'Diesen Ordner nimmt die Seite nicht', 'Ganze Laufwerke sind nicht möglich.') }) }), '', /Dieser Ordner geht nicht.*nimmt die Seite nicht.*Anderen Ordner wählen/s],
  ['rolled back', settingsOf({ auftrag: order('wechseln', { stand: 'fehler', pfad: 'E:\\Arbeit', fehler: folderError('start', 'Der Wechsel hat nicht geklappt', 'Der alte Ordner gilt wieder.') }) }), '', /Ordner nicht gewechselt.*E:\\Arbeit.*Der Wechsel hat nicht geklappt/s],
  ['switching', settingsOf({ auftrag: order('wechseln') }), '', /Ordner wird gewechselt.*gleich wieder da/s],
  ['switched', settingsOf({ auftrag: order('wechseln', { stand: 'fertig' }) }), '', /Ordner gewechselt, 12 Projekte gefunden/],
  ['switched long ago', settingsOf({ auftrag: order('wechseln', { stand: 'fertig', seit: new Date(Date.now() - 3600000).toISOString() }) }), '', /^(?!.*Ordner gewechselt).*12 Projekte gefunden/s],
  ['unraid connecting', settingsOf({ auftrag: order('verbinden') }), '', /Die Seite verbindet sich mit Unraid/],
  ['unraid connected', settingsOf({ unraid: { ...connected, fehler: 'Beim letzten Mal war der Server nicht erreichbar.' } }), '', /192\.0\.2\.10:8080.*Verbunden.*Zuletzt gesendet.*nicht erreichbar.*Trennen/s],
  ['unraid known', settingsOf({ unraid: unraidOf({ bekannt: true }) }), '', /PC-Code \(nicht noch einmal nötig\).*Die Adresse reicht/s],
  ['unraid refused', settingsOf({ auftrag: order('verbinden', { stand: 'fehler', fehler: { fehler: 'falsch', kopf: 'Der PC-Code stimmt nicht', text: 'Sieh im Log von Unraid nach.' } }) }), '', /Verbinden hat nicht geklappt: Der PC-Code stimmt nicht/],
  ['unraid ask to leave', settingsOf({ unraid: connected }), '?dialog=unraid-trennen', /Verbindung zu Unraid trennen\?/],
  ['github prepare', settingsOf(), '?dialog=github', /Einmal vorbereiten.*Enable Device Flow.*Client ID/s],
  ['github prepared', settingsOf({ github: githubOf({ stand: 'aus', kennung: 'Iv23liBeispiel0001' }) }), '', /es fehlt nur noch der Code/],
  ['github code', settingsOf({ github: githubOf({ stand: 'aus', anmeldung: signIn() }) }), '', /WDJB-MJHT.*Warte auf deine Bestätigung/s],
  ['github confirmed', settingsOf({ github: githubOf({ stand: 'aus', anmeldung: signIn({ stand: 'bestaetigt' }) }) }), '', /Bestätigt\. Verbinde/],
  ['github expired code', settingsOf({ github: githubOf({ stand: 'aus', fehler: { fehler: 'abgelaufen', kopf: 'Der Code ist abgelaufen', text: 'Hole dir einen neuen.' } }) }), '', /Die Verbindung hat nicht geklappt.*Der Code ist abgelaufen.*Noch einmal/s],
  ['github no repos', settingsOf({ github: githubOn({ repos: [] }) }), '', /Noch keine Repos ausgewählt.*Install App.*Repos auswählen/s],
  ['github reading', settingsOf({ github: githubOn({ repos: [], abgerufen: null }) }), '', /Die Auswahl wird gerade gelesen/],
  ['github connected', settingsOf({ github: githubOn({ meldung: 'GitHub hat beim letzten Mal nicht geantwortet.' }) }), '', /beispiel-konto.*Verbunden.*Nur lesen.*nicht geantwortet.*Bücherregal.*der Ordner gilt.*Alle Projekte.*Auswahl ändern/s],
  ['github access expired', settingsOf({ github: githubOf({ stand: 'abgelaufen', kennung: 'Iv23liBeispiel0001', konto: 'beispiel-konto', abgerufen: ago(900) }) }), '', /Abgelaufen.*Der Zugang zu GitHub ist abgelaufen.*Neu verbinden/s],
  ['github ask to leave', settingsOf({ github: githubOn() }), '?dialog=github-trennen', /GitHub trennen\?.*nur von GitHub kommen, verschwinden.*Ordner bleiben/s],
  ['server without a PC', serverSettings(), '', /Noch kein PC verbunden.*K7QM-2XHD-RF4P-N6TA.*projektseite\.ps1 verbinden http.*Warte auf den PC/s],
  ['server with a PC', serverSettings({ pc: { stand: 'an', code: null, projekte: 9, kontakt: ago(0.03) } }), '', /9 Projekte vom PC.*Verbunden.*Letzter Kontakt vor \d+ Minuten?/s],
  ['server with a broken key', serverSettings({ pc: { stand: 'defekt', code: null, projekte: 2, kontakt: null } }), '', /Die Schlüsseldatei des PCs ist beschädigt/],
  ['server with GitHub', serverSettings({ github: githubOn({ repos: [{ repo: 'notizblock', projekt: 'Notizblock', art: 'pc' }] }) }), '', /kommt auch vom PC, der gilt/],
];

function register({ describe, test, assert, open, startMock, ready, refresh, boxes, inspect, shot, homeAt }) {
  const finish = async (mock, v, ignore) => {
    assert.deepEqual(v.problems.filter((p) => !(ignore && ignore.test(p))), []);
    await v.done();
    await mock.close();
  };
  const start = async (state, query = '', options) => {
    const mock = await startMock(state);
    const v = await open(mock, options);
    await v.go('/einstellungen/' + query);
    await ready(v.page);
    return { mock, v, page: v.page };
  };
  /** Everything the page and an open dialog say. */
  const words = (page) => page.evaluate(() => [document.querySelector('main'), document.querySelector('.veil'), document.querySelector('.notice')]
    .filter(Boolean).map((e) => e.innerText).join('\n'));
  const dialog = (page) => page.locator('.dlg');
  const posts = (mock) => mock.state.settingsPosts.map((p) => [p.name, p.body]);
  const cards = (page) => boxes(page, '.scard');
  const set = (mock, extra) => { mock.state.settings = { ...mock.state.settings, ...extra }; };
  const focused = (page) => page.evaluate(() => document.activeElement && (document.activeElement.getAttribute('aria-label') || document.activeElement.textContent).trim());

  describe('settings: every state', { concurrency: 8 }, () => {
    for (const [name, settings, query, says] of STATES) {
      test(`${name}: light and dark, phone and desktop, the same after a reload`, async () => {
        const mock = await startMock({ settings, konto: name.startsWith('server') ? sampleAccount() : null });
        for (const [width, height, mode] of [[390, 844, 'light'], [390, 844, 'dark'], [1080, 800, 'light'], [1440, 900, 'dark'], [1920, 1080, 'light']]) {
          const v = await open(mock, { width, height, mode });
          const { page } = v;
          const label = `${name} ${width} ${mode}`;
          await v.go('/einstellungen/' + query);
          await ready(page);
          assert.match(await words(page), says, label);
          await inspect(page, label);
          await shot(page, `set-${name.replace(/ /g, '-')}-${width}-${mode}`);
          await page.reload();
          await ready(page);
          assert.match(await words(page), says, label + ' after a reload');
          // a dialog holds the focus, the page behind it is out of reach
          if (await dialog(page).count()) {
            assert.equal(await page.evaluate(() => !!document.activeElement.closest('.dlg')), true, label + ': focus outside the dialog');
            assert.deepEqual(await page.$$eval('body > :not(script, .veil, .thumb):not(:has(.dlg))', (els) => els.filter((e) => e.getClientRects().length).map((e) => e.inert)), [true, true], label);
          }
          assert.deepEqual(v.problems, [], label);
          await v.done();
        }
        assert.deepEqual(mock.state.settingsPosts, [], name + ': looking at a state changed something');
        await mock.close();
      });
    }
  });

  describe('settings: the folder', { concurrency: 8 }, () => {
    test('choose, look at what is there, take it over while the server is away, see it switched', async () => {
      for (const away of ['socket', 502, 503]) {
        const { mock, v, page } = await start({});
        const before = await cards(page);
        await page.click('[data-act=set-choose]');
        await page.waitForSelector('.turns .on:has-text("Das Fenster von Windows ist offen")');
        assert.deepEqual(posts(mock), [['ordner/waehlen', {}]]);
        assert.deepEqual(await cards(page), before, 'the cards moved while the window of Windows is open');
        assert.equal(await page.getAttribute('[data-act=set-choose]', 'aria-busy'), 'true');
        await page.click('[data-act=set-choose]');
        set(mock, { auftrag: preview({ projekte: 3, namen: ['Apfelkiste', 'Sternwarte', 'Zeitwerk'] }) });
        await dialog(page).waitFor();
        assert.equal(await focused(page), 'Übernehmen');
        assert.equal(mock.state.settingsPosts.length, 1, 'a second click while it runs asked again');
        await page.click('.dlg button:has-text("Übernehmen")');
        await page.waitForSelector('[data-dialog=switching]');
        assert.deepEqual(posts(mock)[1], ['ordner/uebernehmen', { id: orderId() }]);
        mock.state.away = away;
        // it cannot be closed, and the silence of the server is no error
        await page.keyboard.press('Escape');
        await page.mouse.click(5, 300);
        await page.waitForTimeout(2500);
        assert.equal(await dialog(page).getAttribute('data-dialog'), 'switching', String(away));
        assert.equal(await page.locator('.notice, .problembox, .dlg .corner').count(), 0, String(away));
        await page.reload();
        await page.waitForSelector('[data-dialog=switching]');
        await page.waitForTimeout(1500);
        assert.equal(await page.locator('main .problem, .notice').count(), 0, String(away) + ' after a reload');
        set(mock, { auftrag: order('wechseln', { stand: 'fertig' }), ordner: { pfad: 'E:\\Arbeit\\Projekte', da: true, projekte: 3 } });
        mock.state.away = null;
        await page.waitForSelector('.veil', { state: 'detached' });
        assert.match(await words(page), /E:\\Arbeit\\Projekte.*Ordner gewechselt, 3 Projekte gefunden/s);
        // the browser notes each refused request itself
        await finish(mock, v, /Failed to load resource/);
      }
    });

    test('after two minutes the page says so and offers to wait on', async () => {
      const mock = await startMock({ settings: settingsOf({ auftrag: order('wechseln') }) });
      const v = await open(mock);
      const { page } = v;
      await page.clock.install();
      await v.go('/einstellungen/');
      await page.waitForSelector('[data-dialog=switching]');
      mock.state.away = 502;
      for (let i = 0; i < 70 && !(await page.locator('[data-dialog=lost]').count()); i++) {
        await page.clock.fastForward(2000);
        await page.waitForTimeout(30);
      }
      assert.match(await words(page), /Die Seite antwortet noch nicht.*Nach 2 Minuten/s);
      await inspect(page, 'lost');
      await page.click('.dlg button:has-text("Weiter warten")');
      await page.waitForSelector('[data-dialog=switching]');
      await finish(mock, v, /Failed to load resource/);
    });

    test('cancel, the same folder and a refused folder say that the result was seen', async () => {
      const { mock, v, page } = await start({ settings: settingsOf({ auftrag: preview() }) });
      await page.keyboard.press('Escape');
      await page.waitForSelector('.veil', { state: 'detached' });
      assert.deepEqual(posts(mock), [['auftrag/schliessen', { id: orderId() }]]);
      set(mock, { auftrag: preview({ gleich: true }) });
      mock.state.settings.auftrag.id = orderId(2);
      await refresh(page);
      await page.click('.dlg button:has-text("Schließen")');
      assert.deepEqual(posts(mock)[1], ['auftrag/schliessen', { id: orderId(2) }]);
      // the reason of a refused folder keeps its lines, and another one can be chosen right away
      set(mock, { auftrag: order('waehlen', { id: orderId(3), stand: 'fehler', fehler: folderError('netz', 'x', 'y') }) });
      mock.state.settings.auftrag.fehler = folderError('fern', 'Netzlaufwerke gehen nicht', 'Wähle einen Ordner auf diesem PC.');
      await refresh(page);
      await page.click('.dlg summary');
      assert.equal(await page.locator('.dlg pre').innerText(), 'Wähle einen Ordner auf diesem PC.\n\nOrdner: E:\\Sehr\\Tief\\Verschachtelt\\Projekte');
      await page.click('.dlg button:has-text("Anderen Ordner wählen")');
      await page.waitForSelector('.turns .on:has-text("Das Fenster von Windows ist offen")');
      assert.deepEqual(posts(mock).slice(2).map((p) => p[0]), ['auftrag/schliessen', 'ordner/waehlen']);
      // the window closed without a choice: nothing is shown
      set(mock, { auftrag: order('waehlen', { id: orderId(9), stand: 'fertig', abgebrochen: true }) });
      await page.waitForFunction(() => !document.querySelector('[data-act=set-choose][aria-busy]'));
      await page.waitForTimeout(300);
      assert.equal(await page.locator('.veil').count(), 0);
      await finish(mock, v);
    });

    test('a refused request is said over the page with the words of the server, as text', async () => {
      const { mock, v, page } = await start({ refuse: { 'ordner/waehlen': [409, { fehler: 'laeuft', kopf: 'Es läuft schon etwas', text: '<img src=x onerror="document.title=1"> Bitte warte.' }] } });
      await page.click('[data-act=set-choose]');
      await page.waitForSelector('.notice');
      await page.click('.notice summary');
      assert.match(await page.textContent('.notice'), /Es läuft schon etwas.*<img src=x.*Status: 409/s);
      assert.equal(await page.locator('main img, .notice img').count(), 0);
      await inspect(page, 'refused request');
      await page.click('.notice .corner');
      assert.equal(await page.locator('.notice').count(), 0);
      await finish(mock, v, /409/);
    });

    test('a folder that is gone: the overview says it and leads to the settings', async () => {
      const mock = await startMock({ fail: 'gone', settings: settingsOf({ ordner: { pfad: 'D:\\Projekte', da: false, projekte: 0 } }) });
      for (const [width, mode] of [[390, 'dark'], [1440, 'light']]) {
        const v = await open(mock, { width, mode });
        const { page } = v;
        await v.go('/');
        await page.waitForSelector('.problem');
        assert.match(await page.textContent('.problem'), /Projekte-Ordner fehlt.*Deinen Projekte-Ordner gibt es gerade nicht/s);
        assert.equal(await page.locator('.notice').count(), 0);
        await inspect(page, 'folder gone ' + width); await shot(page, `set-overview-gone-${width}`);
        await page.click('.problem a:has-text("Einstellungen öffnen")');
        await ready(page);
        assert.equal(new URL(page.url()).pathname, '/einstellungen/');
        assert.match(await words(page), /Diesen Ordner gibt es nicht mehr/);
        await v.done();
      }
      // the folder disappears while the overview is open
      mock.state.fail = null;
      const v = await open(mock);
      await v.go('/');
      await ready(v.page);
      mock.state.fail = 'gone';
      await refresh(v.page);
      await v.page.waitForSelector('.problem a[href="/einstellungen/"]');
      assert.equal(await v.page.locator('.tiles').count(), 0);
      await v.done();
      await mock.close();
    });
  });

  describe('settings: Unraid', { concurrency: 8 }, () => {
    test('the fields check while one types, never stricter than the server', async () => {
      const { mock, v, page } = await start({});
      const before = await cards(page);
      const msg = (id) => page.textContent('#' + id + '-msg');
      // untouched fields are calm
      assert.equal(await msg('adresse') + await msg('pccode'), '');
      for (const fine of ['192.0.2.10:8080', 'http://192.0.2.10', 'https://tower.example:443/', 'tower', 'TOWER.local:80', 'http://[2001:db8::1]:8080']) {
        await page.fill('#adresse', fine);
        assert.equal(await msg('adresse'), '', fine);
      }
      for (const [bad, says] of [['a b', /keine Leerzeichen/], ['ftp://x', /http:\/\//], ['x/ordner', /nichts dahinter/], ['x:99999', /65535/], ['999.1.1.1', /bis 255/], ['', /ausfüllen/]]) {
        await page.fill('#adresse', bad);
        assert.match(await msg('adresse'), says, bad);
      }
      for (const fine of [CODE, CODE.toLowerCase(), CODE.replace(/-/g, ' '), 'K7QM2X']) {
        await page.fill('#pccode', fine);
        assert.equal(await msg('pccode'), '', fine);
      }
      await page.fill('#pccode', 'K7Q0');
      assert.match(await msg('pccode'), /0, 1, 8 und 9/);
      await page.fill('#adresse', 'a b');
      await page.click('[data-card=unraid] button[type=submit]');
      assert.equal(mock.state.settingsPosts.length, 0);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'adresse');
      assert.deepEqual(await cards(page), before, 'a message moved the cards');
      await inspect(page, 'bad input');
      await finish(mock, v);
    });

    test('connect, a wrong code at its field, then connected; disconnect after asking', async () => {
      const { mock, v, page } = await start({});
      const before = await cards(page);
      await page.fill('#adresse', ' 192.0.2.10:8080 ');
      await page.fill('#pccode', CODE);
      await page.press('#pccode', 'Enter');
      await page.waitForSelector('.turns .on:has-text("verbindet sich")');
      assert.deepEqual(posts(mock), [['unraid/verbinden', { adresse: '192.0.2.10:8080', code: CODE }]]);
      assert.equal(await page.locator('#adresse').isEditable(), false);
      assert.deepEqual(await cards(page), before, 'connecting moved the cards');
      // the address stays typed after a reload, the code does not
      await page.reload();
      await ready(page);
      assert.equal(await page.inputValue('#adresse'), ' 192.0.2.10:8080 ');
      assert.equal(await page.inputValue('#pccode'), '');
      set(mock, { auftrag: null });
      await refresh(page);
      await page.waitForSelector('#pccode:not([readonly])');
      await page.fill('#pccode', CODE);
      await page.click('[data-card=unraid] button[type=submit]');
      await page.waitForSelector('.turns .on:has-text("verbindet sich")');
      set(mock, { auftrag: order('verbinden', { stand: 'fehler', fehler: { fehler: 'falsch', kopf: 'Der PC-Code stimmt nicht', text: 'Sieh im Log nach.' } }) });
      await page.waitForSelector('.notice');
      await page.waitForFunction(() => document.getElementById('pccode-msg').textContent === 'Der PC-Code stimmt nicht.');
      await page.click('.notice .corner');
      await page.waitForSelector('.notice', { state: 'detached' });
      assert.deepEqual(posts(mock).at(-1), ['auftrag/schliessen', { id: orderId() }]);
      set(mock, { auftrag: order('verbinden', { id: orderId(5), stand: 'fertig' }), unraid: connected });
      await refresh(page);
      await page.waitForSelector('[data-act=set-ask-unraid]');
      assert.equal(await page.locator('#adresse').isVisible(), false);
      await page.click('[data-act=set-ask-unraid]');
      assert.equal(await focused(page), 'Abbrechen');
      // Tab stays inside the dialog, Escape closes it and gives the focus back
      for (let i = 0; i < 5; i++) {
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => !!document.activeElement.closest('.dlg')), true);
      }
      await page.keyboard.press('Escape');
      assert.equal(await focused(page), 'Trennen');
      await page.click('[data-act=set-ask-unraid]');
      await page.click('.dlg button:has-text("Trennen")');
      await page.waitForSelector('#adresse', { state: 'visible' });
      assert.deepEqual(posts(mock).at(-1), ['unraid/trennen', {}]);
      assert.match(await words(page), /PC-Code \(nicht noch einmal nötig\)/);
      // a PC that was connected needs no code
      await page.fill('#adresse', '192.0.2.10');
      await page.click('[data-card=unraid] button[type=submit]');
      await page.waitForTimeout(300);
      assert.deepEqual(posts(mock).at(-1), ['unraid/verbinden', { adresse: '192.0.2.10' }]);
      await finish(mock, v);
    });
  });

  describe('settings: GitHub', { concurrency: 8 }, () => {
    test('prepare once, take the code, confirm, choose repositories, disconnect', async () => {
      const { mock, v, page } = await start({}, '', { context: { permissions: ['clipboard-read', 'clipboard-write'] } });
      await page.click('[data-act=set-github]');
      await dialog(page).waitFor();
      assert.equal(new URL(page.url()).search, '?dialog=github');
      const link = page.locator('.dlg a');
      assert.deepEqual([await link.getAttribute('href'), await link.getAttribute('target'), await link.getAttribute('rel')], [NEW_APP, '_blank', 'noopener noreferrer']);
      await page.click('.dlg button:has-text("Weiter")');
      assert.match(await page.textContent('#kennung-msg'), /ausfüllen/);
      await page.fill('#kennung', '123456789012');
      await page.click('.dlg button:has-text("Weiter")');
      assert.match(await page.textContent('#kennung-msg'), /App ID/);
      assert.equal(mock.state.settingsPosts.length, 0);
      await page.fill('#kennung', ' Iv23liBeispiel0001 ');
      await page.press('#kennung', 'Enter');
      await page.waitForSelector('[data-dialog=code]');
      assert.deepEqual(posts(mock), [['github/kennung', { kennung: 'Iv23liBeispiel0001' }], ['github/verbinden', {}]]);
      assert.equal(await page.textContent('.devcode'), 'WDJB-MJHT');
      assert.equal(await page.getAttribute('.dlg a', 'href'), 'https://github.com/login/device');
      await page.click('.dlg button:has-text("Code kopieren")');
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'WDJB-MJHT');
      const height = (await dialog(page).boundingBox()).height;
      mock.state.settings.github.anmeldung.stand = 'bestaetigt';
      await page.waitForSelector('.turns .on:has-text("Bestätigt")');
      assert.equal(await page.evaluate(() => !!document.activeElement.closest('.dlg')), true, 'the focus left the dialog');
      assert.equal((await dialog(page).boundingBox()).height, height, 'the dialog changed its size');
      set(mock, { github: githubOn({ repos: [], abgerufen: ago(0) }) });
      await page.waitForSelector('.veil', { state: 'detached' });
      assert.match(await words(page), /Noch keine Repos ausgewählt/);
      await page.context().route('https://github.com/**', (r) => r.fulfill({ body: 'ok' }));
      const [popup] = await Promise.all([page.waitForEvent('popup'), page.click('[data-act=set-chose]')]);
      await popup.close();
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.waitForTimeout(500);
      assert.deepEqual(posts(mock).at(-1), ['github/abrufen', {}]);
      set(mock, { github: githubOn() });
      await refresh(page);
      await page.waitForSelector('.repos');
      await page.click('[data-act=set-ask-github]');
      assert.equal(await focused(page), 'Abbrechen');
      await page.click('.dlg button.fill');
      await page.waitForSelector('.veil', { state: 'detached' });
      assert.deepEqual(posts(mock).at(-1), ['github/trennen', {}]);
      // the card is drawn anew only after the answer of the server, a moment after the dialog is gone
      await page.waitForFunction(() => /es fehlt nur noch der Code/.test(document.body.innerText));
      assert.match(await words(page), /Noch nicht verbunden.*es fehlt nur noch der Code/s);
      await finish(mock, v, /outside request: https:\/\/github\.com/);
    });

    test('an unknown Client ID leads back to the preparation, a lost connection is said over the page', async () => {
      const unknown = { fehler: 'kennung', kopf: 'Diese Kennung stimmt nicht', text: 'GitHub kennt keine App mit dieser Kennung.' };
      const { mock, v, page } = await start({ settings: settingsOf({ github: githubOf({ stand: 'aus', kennung: 'Iv23liBeispiel0001' }) }), refuse: { 'github/verbinden': [400, unknown] } });
      await page.click('[data-act=set-github]');
      await page.waitForSelector('[data-dialog=prepare] .problembox');
      assert.match(await dialog(page).textContent(), /Diese Kennung stimmt nicht/);
      assert.equal(await page.inputValue('#kennung'), 'Iv23liBeispiel0001');
      await inspect(page, 'unknown id');
      await page.keyboard.press('Escape');
      for (const [status, kopf] of [[503, 'GitHub ist nicht erreichbar'], [429, 'Zu viele Versuche']]) {
        mock.state.refuse = { 'github/verbinden': [status, { fehler: status === 429 ? 'warten' : 'netz', kopf, text: 'Versuche es gleich noch einmal.' }] };
        await page.click('[data-act=set-github]');
        await page.waitForSelector('.notice:has-text("' + kopf + '")');
        assert.equal(await page.locator('.veil').count(), 0);
        await page.click('.notice .corner');
      }
      // cancel ends the sign-in, a second try asks again
      mock.state.refuse = {};
      await page.click('[data-act=set-github]');
      await page.waitForSelector('[data-dialog=code]');
      await page.click('.dlg .corner');
      await page.waitForSelector('.veil', { state: 'detached' });
      await page.waitForTimeout(300);
      assert.deepEqual(posts(mock).at(-1), ['github/abbrechen', {}]);
      await finish(mock, v, /status of (400|429|503)/);
    });

    test('a link from the server is only taken when it leads to github.com; its words stay text', async () => {
      const evil = 'https://github.com.example.test/apps';
      const { mock, v, page } = await start({ settings: settingsOf({ github: githubOn({ auswaehlen: evil, konto: '<b>x</b>', meldung: '<img src=x>' }) }) });
      assert.equal(await page.locator('[data-card=github] a').count(), 0);
      assert.match(await words(page), /<b>x<\/b>.*<img src=x>/s);
      set(mock, { github: githubOf({ vorbereiten: 'javascript:alert(1)' }) });
      await refresh(page);
      await page.click('[data-act=set-github]');
      await dialog(page).waitFor();
      assert.equal(await page.locator('.dlg a').count(), 0);
      set(mock, { github: githubOf({ stand: 'aus', anmeldung: signIn({ adresse: 'http://github.com/login/device' }) }) });
      await refresh(page);
      await page.waitForSelector('[data-dialog=code]');
      assert.equal(await page.locator('.dlg a').count(), 0);
      await finish(mock, v);
    });
  });

  describe('settings: the page itself', { concurrency: 8 }, () => {
    test('the gear is on every page at the same place, on a phone in the opened library, also with an account', async () => {
      for (const konto of [null, sampleAccount()]) {
        const mock = await startMock({ konto, settings: konto ? serverSettings() : settingsOf() });
        for (const width of [360, 390, 1440]) {
          const v = await open(mock, { width });
          const { page } = v;
          if (konto) await page.addInitScript(() => localStorage.setItem('projektseite-konto', '1'));
          for (const at of ['/', '/sternwarte/', '/sternwarte/changelog/', '/sternwarte/roadmap/', '/sternwarte/sicherheit/', '/sicherheit/', '/_seite/ueber.html', '/einstellungen/']) {
            await v.go(at);
            await page.waitForSelector(at.includes('ueber') ? '.lib .brand2' : 'main[aria-busy="false"]');
            const gear = page.locator('.lib .tools a[href="/einstellungen/"]');
            const label = `${konto ? 'server' : 'pc'} ${width} ${at}`;
            await homeAt(page, label);
            if (width < 900) await page.click('.lib .menu');
            assert.equal(await gear.isVisible(), true, label);
            assert.deepEqual([await gear.getAttribute('href'), await gear.getAttribute('aria-label'), await gear.getAttribute('aria-current')],
              ['/einstellungen/', 'Einstellungen', at === '/einstellungen/' ? 'page' : null], label);
            const box = await gear.boundingBox();
            assert.ok(box.width >= 44 && box.height >= 44 && box.x + box.width <= width && box.y + box.height <= 900 && box.y > 600, label + ' ' + JSON.stringify(box));
            if (at === '/einstellungen/') {
              const lines = await page.$eval('main h1', (e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)));
              assert.equal(lines, 1, label + ': the word is broken apart');
            }
          }
          if (konto) await shot(page, `set-gear-account-${width}`);
          await v.done();
        }
        await mock.close();
      }
    });

    test('the page asks only for what it and the library show, moves from one address to it and leads to the sign-in', async () => {
      const mock = await startMock();
      const v = await open(mock);
      const asked = [];
      v.page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/_api/')) asked.push(u.pathname); });
      await v.go('/einstellungen');
      await ready(v.page);
      assert.equal(new URL(v.page.url()).pathname, '/einstellungen/');
      assert.equal(await v.page.title(), 'Einstellungen · Projuvo');
      await refresh(v.page);
      await v.page.waitForTimeout(400);
      assert.deepEqual([...new Set(asked)].sort(), ['/_api/einstellungen', '/_api/projekte', '/_api/sicherheit']);
      mock.state.away = 401;
      await refresh(v.page);
      await v.page.waitForURL((u) => u.pathname === '/anmelden/');
      assert.equal(new URL(v.page.url()).searchParams.get('zurueck'), '/einstellungen/');
      await v.done();
      await mock.close();
    });

    test('nothing to be reached says so and comes back by itself; a later failure keeps what is there', async () => {
      const mock = await startMock({ away: 503 });
      const v = await open(mock);
      const { page } = v;
      await page.clock.install();
      await v.go('/einstellungen/');
      await page.waitForSelector('.problem');
      assert.match(await page.textContent('.problem'), /Die Einstellungen sind gerade nicht erreichbar.*projektseite\.ps1 start/s);
      await inspect(page, 'service down');
      mock.state.away = null;
      await page.clock.runFor(4000);
      await page.waitForSelector('[data-card=ordner] h2');
      mock.state.away = 'socket';
      await refresh(page);
      await page.waitForSelector('.notice');
      assert.match(await page.textContent('.notice'), /nicht aktualisiert.*keine Verbindung/s);
      assert.equal(await page.locator('.scard h2').count(), 4);
      mock.state.away = null;
      await refresh(page);
      await page.waitForSelector('.notice', { state: 'detached' });
      await finish(mock, v, /Failed to load resource/);
    });

    test('a server: the command and both codes are copied as they stand', async () => {
      const { mock, v, page } = await start({ settings: serverSettings(), konto: sampleAccount() }, '', { context: { permissions: ['clipboard-read', 'clipboard-write'] } });
      const read = () => page.evaluate(() => navigator.clipboard.readText());
      const host = new URL(page.url()).host;
      for (const [button, text] of [['Code kopieren', CODE], ['Adresse kopieren', host], ['Befehl kopieren', `.\\projektseite.ps1 verbinden http://${host} ${CODE}`]]) {
        await page.click('button:has-text("' + button + '")');
        assert.equal(await read(), text);
      }
      // another code: the same buttons copy the new one
      set(mock, { pc: { stand: 'aus', code: 'AAAA-BBBB-CCCC-DDDD', projekte: 0, kontakt: null } });
      await refresh(page);
      await page.waitForSelector('.codebig:has-text("AAAA")');
      await page.click('button:has-text("Code kopieren")');
      assert.equal(await read(), 'AAAA-BBBB-CCCC-DDDD');
      const before = await cards(page);
      set(mock, { pc: { stand: 'an', code: null, projekte: 4, kontakt: ago(0) } });
      await refresh(page);
      await page.waitForSelector('.st.on:has-text("4 Projekte vom PC")');
      assert.deepEqual(await cards(page), before, 'the arrival of the PC moved the page');
      await finish(mock, v);
    });
  });
}

export default { register };
