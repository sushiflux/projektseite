// State files of the sign-in: mode 600, written beside and then renamed, so that a crash never leaves half a file.
import { chmod, mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { dirname } from 'node:path';

export async function ordnerAnlegen(ordner) {
  await mkdir(ordner, { recursive: true, mode: 0o700 });
  await chmod(ordner, 0o700); // also when it existed with wider rights
}

export async function schreibe(ziel, inhalt) {
  const neben = ziel + '.neu-' + randomBytes(4).toString('hex');
  try {
    const datei = await open(neben, 'wx', 0o600);
    // on the disk before the rename: a used one-time code must not come back after a power cut
    try { await datei.writeFile(inhalt); await datei.sync(); } finally { await datei.close(); }
    await rename(neben, ziel);
  } catch (fehler) { await rm(neben, { force: true }); throw fehler; }
  if (process.platform === 'win32') return; // folders cannot be synced there
  const ordner = await open(dirname(ziel), 'r');
  try { await ordner.sync(); } finally { await ordner.close(); }
}

/** Text of a file, or null only when there is none. Any other problem is an error: unreadable must never count as "not set up". */
export async function lies(pfad) {
  try { return await readFile(pfad, 'utf8'); } catch (fehler) { if (fehler.code === 'ENOENT') return null; throw fehler; }
}

/** Runs one task after the other. */
export function reihe() {
  let letzte = Promise.resolve();
  return (tun) => {
    const dran = letzte.then(tun);
    letzte = dran.catch(() => {});
    return dran;
  };
}
