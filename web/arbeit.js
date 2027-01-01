// What a project tells about the work on it: the days of the last two weeks, when it was last touched, and whether it is
// being worked on. Shared by the library, the shelves and the sorting of the overview. No dependencies.
(function () {
  'use strict';
  const DAY_MS = 86400000, WINDOW = 14;
  /** Number of a calendar day of this browser. */
  const localDay = (ms) => { const d = new Date(ms); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS; };
  const today = () => localDay(Date.now());
  const touched = (p) => { const t = typeof p.zuletzt === 'string' ? Date.parse(p.zuletzt) : NaN; return Number.isNaN(t) ? null : t; };
  /**
   * The work of the last 14 days: { known, ages, score }. "ages" are the days with work as days before today, the youngest
   * first. Every day counts, a newer one more: 14 for today, 1 for the oldest. Where the source does not tell the days
   * (known false), the day of "zuletzt" stands for them.
   */
  function work(p) {
    const now = today(), known = Array.isArray(p.arbeitstage);
    let ages;
    if (known) ages = p.arbeitstage.map((t) => (/^\d{4}-\d\d-\d\d$/.test(t) ? now - Date.parse(t) / DAY_MS : NaN));
    else { const t = touched(p); ages = t === null ? [] : [now - localDay(t)]; }
    // a day ahead of the clock or time zone of this browser is today
    ages = [...new Set(ages.filter((a) => a < WINDOW).map((a) => Math.max(0, a)))].sort((a, b) => a - b);
    return { known, ages, score: ages.reduce((sum, a) => sum + WINDOW - a, 0) };
  }
  /** Days since the last work, else since the last touch; null where nothing is known. */
  function idle(p) {
    const w = work(p), t = touched(p);
    return w.ages.length ? w.ages[0] : t === null ? null : Math.max(0, today() - localDay(t));
  }
  /** On it: three days with work in two weeks, or work today or yesterday. */
  const active = (p) => { const w = work(p); return w.ages.length >= 3 || (w.ages.length > 0 && w.ages[0] < 2); };
  const dayWords = (n) => (n <= 0 ? 'heute' : n === 1 ? 'gestern' : 'vor ' + n + ' Tagen');
  /** The same in little room: "heute", "gestern", else the day. */
  function shortDay(n) {
    if (n === null) return '';
    if (n < 2) return dayWords(n);
    const d = new Date((today() - n) * DAY_MS);
    return String(d.getUTCDate()).padStart(2, '0') + '.' + String(d.getUTCMonth() + 1).padStart(2, '0') + '.';
  }
  /** Most worked on first; without work in the window the latest touch. */
  const more = (a, b) => work(b).score - work(a).score || (touched(b) || 0) - (touched(a) || 0);

  window.projuvoArbeit = { WINDOW, work, touched, localDay, today, idle, active, dayWords, shortDay, more };
})();
