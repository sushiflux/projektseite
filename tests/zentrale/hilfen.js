// A Zentrale for one test: own temp folder, own port, a clock that can be moved, and sources that only count.
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dienst } from '../../zentrale/src/dienst.mjs';

export const HOST = 'projekte.example.org';
export const PASSWORT = 'richtig langes Passwort';

export function frage(port, path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((ok, nein) => {
    const r = http.request({ host: '127.0.0.1', port, path, method, agent: false, headers }, (a) => {
      const teile = [];
      a.on('data', (d) => teile.push(d));
      a.on('end', () => { const text = Buffer.concat(teile).toString('utf8'); let json = null; try { json = JSON.parse(text); } catch { /* no JSON */ } ok({ status: a.statusCode, headers: a.headers, kekse: a.headers['set-cookie'] ?? [], text, json }); });
      a.on('error', nein);
    });
    r.on('error', nein);
    r.end(body);
  });
}
export const kopfAus = (a) => a.kekse.map((k) => k.split(';')[0]).filter((k) => !k.endsWith('=')).join('; ');

/** `github`: addresses and pause for zugang.mjs. What the source is told to do ends up in `getan`. */
export async function zentrale(t, { github } = {}) {
  const ordner = mkdtempSync(join(tmpdir(), 'pspt-anm-'));
  const uhr = { vor: 0 }, log = [], empfangen = [];
  const e = { adressen: [{ name: HOST, port: null }], projekte: join(ordner, 'projekte'), daten: join(ordner, 'zentrale'), port: 0 };
  const getan = [], quelle = { wecken: () => getan.push('wecken'), leeren: async () => { getan.push('leeren'); }, zeige: () => ({ abgerufen: null, meldung: null, auswaehlen: null, repos: [] }) };
  let d;
  const start = async () => {
    d = await dienst({ e, sag: (s) => log.push(s), jetzt: () => Date.now() + uhr.vor, github, quellen: async () => ({ async empfang(q, a) { empfangen.push(q.url); q.resume(); a.end('angenommen'); }, github: quelle, pc: () => ({ projekte: 3, kontakt: Date.parse('2026-01-02T03:04:05Z') }), async ende() {} }) });
  };
  await start();
  t.after(async () => { await d.ende(); rmSync(ordner, { recursive: true, force: true, maxRetries: 5 }); });
  const hole = (path, o = {}) => frage(d.port, path, { ...o, headers: { Host: HOST, 'X-Echte-Adresse': '192.0.2.1', ...o.headers } });
  const sende = (name, inhalt, { keks, ip, headers = {} } = {}) => hole('/_api/konto/' + name, {
    method: 'POST', body: typeof inhalt === 'string' ? inhalt : JSON.stringify(inhalt),
    headers: { 'Content-Type': 'application/json', Origin: 'http://' + HOST, ...(keks ? { Cookie: keks } : {}), ...(ip ? { 'X-Echte-Adresse': ip } : {}), ...headers },
  });
  /** What nginx asks before a request. */
  const darf = (keks, { weg = '/', methode = 'GET', headers = {} } = {}) => hole('/innen/frage', { headers: { 'X-Methode': methode, 'X-Weg': weg, ...(keks ? { Cookie: keks } : {}), ...headers } });
  const code = () => /Einrichtungscode: ([A-Z2-7]{4}(?:-[A-Z2-7]{4}){3})/.exec(log.join('\n'))?.[1];
  return {
    ordner: e.daten, uhr, log, empfangen, getan, hole, sende, darf, code,
    neustart: async () => { await d.ende(); await start(); },
    einrichten: async () => kopfAus(await sende('einrichten', { code: code(), passwort: PASSWORT })),
  };
}
