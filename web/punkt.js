// What a step of a roadmap is called and, in a few words, what is done in it. Both come from the text of the roadmap
// itself: nothing is invented, a step without any text has its title only. No dependencies, no page needed.
(function () {
  'use strict';
  const str = (v) => (v === null || v === undefined ? '' : String(v));
  const MAX = 130;
  // titles that say nothing without their phase
  const BARE = /^(?:abschluss|abnahme|fundament|grundlagen?|grundgerüst|vorbereitung|rest|reste|tests?|aufräumen|feinschliff|nacharbeiten|phase)$/i;
  // "Ziel:", "Fertig, wenn:", "Stand 12.11.2026:", "To-Do:" in front of a line
  const LABEL = /^(?:[^\p{L}\p{N}„"(]+\s*)?([\p{Lu}][^.:;!?()„“"]{0,40}(?:\d{1,2}\.\d{1,2}\.\d{2,4})?(?:\s*\([^()]{0,60}\))?):(?=\s|$)\s*/u;
  const GOAL = /^(?:ziel|zweck|worum es geht)/i;
  // where things stand, when they are done and what somebody said is not what the step is about
  const ASIDE = /^(?:[^\p{L}\p{N}„"(]*\s*)?(?:stand|status|fertig|erledigt|gebaut|umgesetzt|offen|noch offen|vorgabe|wunsch|wünsche|entscheidung|reihenfolge|hinweis|warte|wartet|to-?do|quelle|siehe)(?![\p{L}])/iu;

  // a note about the work instead of what it is: when it was built, chosen, asked for or published
  const NOTE = /^(?:in arbeit|jetzt (?:bauen|umsetzen)|gewählt am|entschieden am|anforderungen|ist-zustand|eigentümer,|rückmeldung vom|(?:sicherheitsprüfung|nachprüfung|angriffstest) (?:vom )?\d|aus dem angriffstest|\d{1,2}\.\s?\d{1,2}\.\s?\d{4}|\d{4}-\d\d-\d\d)|veröffentlicht (?:als|mit) /i;
  // a title as long as this says what is done already
  const SPEAKS = 90;

  /** "Phase 4: Community" -> { n: '4', name: 'Community' }; the number of the step says the phase where its heading does not. */
  function phaseOf(x) {
    const m = /^(?:phase\s+)?(\d{1,4})(?:\s*[:.)–-]\s*|\s+|$)(.*)$/i.exec(str(x.phase).trim());
    const own = str(x.nummer).split('.')[0];
    return m && m[1] === own ? { n: own, name: m[2].replace(/\s*\([^()]*\)\s*$/, '').trim() } : { n: own, name: '' };
  }
  /** The titles that stand more than once in a roadmap. */
  function repeated(all) {
    const seen = new Set(), twice = new Set();
    for (const x of all) {
      const t = str(x.titel).trim().toLowerCase();
      if (seen.has(t)) twice.add(t);
      seen.add(t);
    }
    return twice;
  }
  /** "Abschluss" -> "Abschluss Phase 4 (Community)"; a title that speaks for itself stays as it is. */
  function title(x, twice) {
    // "(vorgezogen 2026-12-26)" is a note, no part of the name
    const t = str(x.titel).replace(/\s*\([^()]*(?:\d{4}-\d\d-\d\d|\d{1,2}\.\d{1,2}\.\d{4})[^()]*\)/g, '').trim() || str(x.titel).trim();
    if (!/^\d/.test(str(x.nummer)) || /phase\s+\d/i.test(t) || !(BARE.test(t) || (twice && twice.has(t.toLowerCase())))) return t;
    const { n, name } = phaseOf(x);
    return t + ' Phase ' + n + (name && name.length <= 50 && name.toLowerCase() !== t.toLowerCase() ? ' (' + name + ')' : '');
  }

  const bare = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  /** Cut to one short statement: no brackets, one sentence, at most MAX characters. */
  function short(text, sentence) {
    let s = text.replace(/\s*\bfertig,?\s+wenn\b.*$/iu, '');
    for (let i = 0; i < 2; i++) s = s.replace(/\s*\([^()]*\)/g, '');
    s = sentence(s.replace(/\s*\([^()]*$/, '').replace(/\s+/g, ' ').trim());
    if (s.length > MAX) {
      // a finished part of the sentence is better than a cut one
      const part = /^(.{40,}?)(?:;|:| – )\s/.exec(s.slice(0, MAX));
      s = part ? part[1] : s.slice(0, s.lastIndexOf(' ', MAX - 1) > 40 ? s.lastIndexOf(' ', MAX - 1) : MAX - 1).replace(/[\s,;:–-]+$/, '') + ' …';
    }
    return s.replace(/^[\s:;,–-]+|[.;:,\s]+$/g, '');
  }
  /** What is done in a step: its goal, else the first sentence of its text. Empty where the text says nothing of the kind. */
  function brief(x, sentence) {
    const own = bare(title(x));
    if (own.length > SPEAKS) return '';
    const lines = str(x.mehr).slice(0, 4000).split('\n').map((l) => l.trim()).filter(Boolean);
    /** The text from line i on: wrapped lines belong together until a sentence, a label or a list entry ends them. */
    const from = (i, first) => {
      let s = first;
      for (let j = i + 1; j < lines.length && s.length < 400 && !/[.!?]$/.test(s) && !/^[✓○•*-]\s/.test(lines[j]) && !LABEL.test(lines[j]); j++) s += (s ? ' ' : '') + lines[j];
      return s;
    };
    const fits = (s) => { const t = short(s, sentence); return t.length > 3 && !NOTE.test(t) && !/^[^(]*\)/.test(t) && !bare(t).startsWith(own) ? t : ''; };
    for (let i = 0; i < lines.length; i++) {
      const m = LABEL.exec(lines[i]);
      const t = m && GOAL.test(m[1]) ? fits(from(i, lines[i].slice(m[0].length))) : '';
      if (t) return t;
    }
    for (let i = 0; i < lines.length; i++) {
      if (/^[✓○]/.test(lines[i]) || ASIDE.test(lines[i])) continue;
      const m = LABEL.exec(lines[i]), rest = m ? lines[i].slice(m[0].length) : lines[i].replace(/^[•*-]\s+/, '');
      // a label alone is the heading of what follows
      const t = rest ? fits(from(i, rest)) : '';
      if (t) return t;
    }
    return '';
  }
  window.projuvoPunkt = { title, brief, repeated };
})();
