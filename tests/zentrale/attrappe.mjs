// Runs in the test container instead of the real start: the real sign-in with sources that only answer.
import { dienst } from '/zentrale/dienst.mjs';

const d = await dienst({
  quellen: async () => ({ async empfang(q, a) { let n = 0; for await (const t of q) n += t.length; a.end(`empfangen ${q.url} ${n} von ${q.headers['x-echte-adresse']} keks=${q.headers.cookie ?? '-'}`); }, github: { wecken() {}, async leeren() {}, zeige: () => ({ abgerufen: null, meldung: null, auswaehlen: null, repos: [] }) }, pc: () => ({ projekte: 0, kontakt: null }), async ende() {} }),
});
process.once('SIGTERM', () => d.ende().then(() => process.exit(0)));
