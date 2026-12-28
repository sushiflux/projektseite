// Which folders and files of a project count.

// Never entered: foreign code, build output, caches, private notes. Copies of lockfiles in there belong to nobody.
const NIE = new Set(['node_modules', 'bower_components', 'bin', 'obj', 'dist', 'out', 'build', 'target', 'artifacts', 'coverage', 'testresults', 'test-results', 'playwright-report',
  'blob-report', '__pycache__', 'venv', 'site-packages', '_build', '_deps', '_results', 'cmakefiles', 'intern', 'worktrees', 'third_party', 'vendor']);
// Test data and experiments: often broken or outdated on purpose. Not checked, but named.
const VERSUCHE = new Set(['testdata', 'test-data', 'fixtures', '__fixtures__', 'fixture', 'samples', 'sample', 'examples', 'example', 'spikes']);
const TESTS = /^(tests?|e2e|ci|__tests__|specs?|.+\.tests?)$/i;
// Tools around the program: they run on the developer's machine and are not shipped
const WERKZEUGE = /^(scripts|tools|docs)$/i;

/** 'ja' (enter), 'versuch' (skipped, but named) or 'nie' (skipped without a word). */
export function ordnerArt(name) {
  const klein = name.toLowerCase();
  if (klein === '.config') return 'ja'; // .NET tools
  if (klein.startsWith('.') || NIE.has(klein)) return 'nie';
  return VERSUCHE.has(klein) ? 'versuch' : 'ja';
}

const ordnerVon = (pfad) => pfad.split('/').slice(0, -1);
export const inTests = (pfad) => ordnerVon(pfad).some((t) => TESTS.test(t));
/** Used only for developing and testing, judged by the place alone. */
export const nurEntwicklung = (pfad) => ordnerVon(pfad).some((t) => TESTS.test(t) || WERKZEUGE.test(t));

const PROBEN = /^(tests?|e2e|__tests__|specs?|.+\.tests?)$/i;
/** Test code and examples, where a password is nearly always an invented one. Folders for building are not among them. */
export const istProbe = (pfad) => ordnerVon(pfad).some((t) => PROBEN.test(t) || VERSUCHE.has(t.toLowerCase())) || /[._-](tests?|spec)\.[a-z]+$/i.test(pfad) || /[a-z0-9]Tests?\.[a-z]+$/.test(pfad) || /(^|[/._-])(example|sample|template|openapi|swagger)([._-][^/]*)?$/i.test(pfad);

/** Listed under the development packages by convention, but shipped with every program built on it. */
export const MITGELIEFERT = new Set(['electron']);

// Lockfiles OSV-Scanner reads by itself, with the name of their database
const SPERRDATEIEN = {
  'package-lock.json': 'npm', 'npm-shrinkwrap.json': 'npm', 'yarn.lock': 'npm', 'pnpm-lock.yaml': 'npm', 'bun.lock': 'npm', 'packages.lock.json': 'NuGet', 'go.mod': 'Go',
  'poetry.lock': 'PyPI', 'uv.lock': 'PyPI', 'pdm.lock': 'PyPI', 'pipfile.lock': 'PyPI', 'cargo.lock': 'crates.io', 'composer.lock': 'Packagist', 'gemfile.lock': 'RubyGems',
  'gradle.lockfile': 'Maven', 'pubspec.lock': 'Pub', 'mix.lock': 'Hex',
};

/** What a file name means: { art, oeko? } or null. */
export function dateiArt(name) {
  const klein = name.toLowerCase();
  if (SPERRDATEIEN[klein]) return { art: 'sperrdatei', oeko: SPERRDATEIEN[klein] };
  if (klein === 'package.json') return { art: 'npm-liste' };
  if (/\.(cs|fs|vb)proj$/.test(klein)) return { art: 'dotnet-projekt' };
  if (klein === 'directory.packages.props' || klein === 'directory.build.props' || klein === 'directory.build.targets') return { art: 'dotnet-vorgabe' };
  if (klein === 'dotnet-tools.json') return { art: 'dotnet-werkzeuge' };
  if (klein === 'nuget.config') return { art: 'nuget-quellen' };
  if (/^requirements.*\.txt$/.test(klein)) return { art: 'python-liste' };
  if (klein.endsWith('.dockerignore')) return null;
  if (/^(dockerfile|containerfile)(\..+)?$/.test(klein) || klein.endsWith('.dockerfile')) return { art: 'dockerfile' };
  if (/^(docker-)?compose([.-].+)?\.ya?ml$/.test(klein)) return { art: 'compose' };
  if (klein === 'cmakelists.txt' || klein === 'vcpkg.json' || klein === 'conanfile.txt' || klein === 'conanfile.py') return { art: 'cpp' };
  if (klein === 'build.gradle' || klein === 'build.gradle.kts') return { art: 'gradle' };
  if (klein === 'libs.versions.toml') return { art: 'gradle-katalog' };
  if (klein === 'pom.xml') return { art: 'java' };
  if (klein === 'pyproject.toml') return { art: 'python-projekt' };
  if (klein === 'cargo.toml') return { art: 'rust-projekt' };
  return null;
}

export const auswahl = { ordner: ordnerArt, datei: (name) => dateiArt(name) !== null };
