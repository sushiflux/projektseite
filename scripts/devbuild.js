// Prompt counter for the fourth segment of the version (see scripts/git-hooks/pre-commit); the post-commit hook resets it.
// Usage: node scripts/devbuild.js --bump=N   adds N prompts
//        node scripts/devbuild.js            prints the current count
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const state = new URL('../.run/devbuild.json', import.meta.url);

let prompts = 0;
try {
  prompts = Number(JSON.parse(readFileSync(state, 'utf8')).prompts) || 0;
} catch {
  // no state yet
}

const bump = process.argv.find((arg) => arg.startsWith('--bump'));
if (bump) {
  const amount = Number(bump.split('=')[1] ?? 1);
  if (!Number.isInteger(amount) || amount < 1) {
    console.error('--bump erwartet eine positive ganze Zahl, z. B. --bump=3');
    process.exit(1);
  }
  prompts += amount;
  mkdirSync(new URL('.', state), { recursive: true });
  writeFileSync(state, `${JSON.stringify({ prompts }, null, 2)}\n`);
}

console.log(prompts);
