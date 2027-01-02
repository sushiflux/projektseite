// The three steps in which the answers of a project move to its own address, see server/njs/umzug.js. Every step leads on
// before the page has loaded, so none of them stays in the history.
(function () {
  'use strict';
  var stand = JSON.parse(document.getElementById('umzug').textContent), werte = stand.werte || {};
  var ERLEDIGT = 'projuvo-umzug';
  /** Sends by a form: the one way to another host on which the browser names the page it comes from. */
  function senden(d) {
    var form = document.createElement('form'), feld = document.createElement('textarea');
    form.method = 'post';
    form.action = stand.ziel;
    form.enctype = 'text/plain';
    form.hidden = true;
    feld.name = 'd';
    feld.value = JSON.stringify(d);
    form.append(feld);
    document.body.append(form);
    form.submit();
  }
  /** Never again from this host. Before, only this tab knows that it was tried (haus.js). */
  function erledigt() {
    var haupt = new URL(stand.haupt).host, da = (localStorage.getItem(ERLEDIGT) || '').split(' ').filter(Boolean);
    if (da.indexOf(haupt) < 0) localStorage.setItem(ERLEDIGT, da.concat(haupt).join(' '));
  }
  /** One answer after the other: what has been answered here counts, only what is missing is taken over. */
  function zusammen(alt, neu) {
    var a = JSON.parse(alt), n = JSON.parse(neu);
    if (!a || !n || typeof a.t !== 'object' || typeof n.t !== 'object') return neu;
    return JSON.stringify(Object.assign({}, a, n, { t: Object.assign({}, a.t, n.t) }));
  }

  if (stand.schritt === 'holen') {
    var k = stand.schluessel;
    try {
      [k && k.antworten, k && k.modus].forEach(function (name) { var w = name && localStorage.getItem(name); if (typeof w === 'string') werte[name] = w; });
    } catch (e) { /* storage refused: there is nothing to move */ }
    // more than the server takes stays where it is, and the move does not count as done
    var zuviel = new Blob([JSON.stringify(werte)]).size > 900 * 1024;
    senden({ werte: zuviel ? {} : werte, z: stand.z, offen: !k || zuviel });
  } else if (stand.schritt === 'ablegen') {
    var da = {};
    try {
      Object.keys(werte).forEach(function (name) {
        var hier = localStorage.getItem(name), neu = werte[name];
        if (hier !== null) { try { neu = stand.schluessel && name === stand.schluessel.antworten ? zusammen(neu, hier) : hier; } catch (e) { neu = hier; } }
        if (neu !== hier) localStorage.setItem(name, neu);
        da[name] = werte[name];
      });
      // whose answers they are may become clear later
      if (!stand.offen) erledigt();
    } catch (e) { /* storage full or refused: what has arrived is removed there, the rest stays */ }
    if (Object.keys(da).length) senden({ werte: da, z: stand.z }); else location.replace(stand.haupt + stand.z);
  } else if (stand.schritt === 'raeumen') {
    try { Object.keys(werte).forEach(function (name) { if (localStorage.getItem(name) === werte[name]) localStorage.removeItem(name); }); } catch (e) { /* storage refused */ }
    location.replace(stand.z);
  }
})();
