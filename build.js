// Builds ic-autopilot.user.js from src/index.js (ESM bundled cleanly via Bun.build) + src/header.js.
//
//   bun build.js                          # write the userscript
//   bun build.js --check                  # exit 1 if the userscript differs from what the sources build
//   bun build.js --force                  # overwrite even if the userscript was edited by hand
//   bun build.js --bump [patch|minor|major]   # raise @version in src/header.js first (default patch), then build
//
// The UI harness and userscript managers read ic-autopilot.user.js, so rebuild after editing src/.
// If ic-autopilot.user.js was edited by hand since the last build, the build stops instead of overwriting
// those edits: move them into src/ (or pass --force).
// Auto-update: the header's @updateURL / @downloadURL point at this file on GitHub; a userscript manager only installs an
// update when @version is higher than what it has, so every release is: bun build.js --bump, commit, push.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SRC = path.join(__dirname, 'src');
const OUT = path.join(__dirname, 'ic-autopilot.user.js');
const STAMP = path.join(SRC, '.built-sha');          // local only (git-ignored): the hash of the last build, to spot hand edits
const HEADER = 'header.js';

const IGNORED_SRC = new Set(['header.js', 'types.d.ts', '.built-sha']);
const transpiler = new Bun.Transpiler({ loader: 'js' });

function walkFiles(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name.startsWith('.')) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full));
    else if (/\.(js|ts|css)$/.test(ent.name)) out.push(path.relative(SRC, full));
  }
  return out;
}

function collectEsmDeps(entryRel, seen = new Set()) {
  if (seen.has(entryRel)) return seen;
  seen.add(entryRel);
  if (!/\.(js|ts)$/.test(entryRel)) return seen;
  const full = path.join(SRC, entryRel);
  const code = fs.readFileSync(full, 'utf8');
  for (const imp of transpiler.scanImports(code)) {
    if (!imp.path.startsWith('.')) continue;
    const resolved = path.relative(SRC, path.resolve(path.dirname(full), imp.path));
    if (fs.existsSync(path.join(SRC, resolved))) collectEsmDeps(resolved, seen);
    else if (fs.existsSync(path.join(SRC, resolved + '.js'))) collectEsmDeps(resolved + '.js', seen);
  }
  return seen;
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

async function main() {
  const esmFiles = collectEsmDeps('index.js');
  const allSrc = walkFiles(SRC).filter((f) => !IGNORED_SRC.has(f) && !f.endsWith('.d.ts'));
  const unlisted = allSrc.filter((f) => !esmFiles.has(f));
  if (unlisted.length) {
    console.error('src files not imported from src/index.js: ' + unlisted.join(', '));
    process.exit(1);
  }

  const args = process.argv.slice(2);
  if (args.includes('--bump')) {
    const kind = ['patch', 'minor', 'major'].find((k) => k === args[args.indexOf('--bump') + 1]) ?? 'patch';
    const file = path.join(SRC, HEADER);
    const text = fs.readFileSync(file, 'utf8');
    const m = text.match(/^(\/\/ @version\s+)(\d+)\.(\d+)\.(\d+)\s*$/m);
    if (!m) { console.error('no "// @version x.y.z" line in src/header.js'); process.exit(1); }
    const [maj, min, pat] = [+m[2], +m[3], +m[4]];
    const next = kind === 'major' ? [maj + 1, 0, 0] : kind === 'minor' ? [maj, min + 1, 0] : [maj, min, pat + 1];
    fs.writeFileSync(file, text.replace(m[0], () => m[1] + next.join('.')));
    console.log('version ' + [maj, min, pat].join('.') + ' -> ' + next.join('.'));
  }

  const headerText = fs.readFileSync(path.join(SRC, HEADER), 'utf8');
  let esmText = '';
  const entrySource = fs.readFileSync(path.join(SRC, 'index.js'), 'utf8');
  if (esmFiles.size > 1 || /\S/.test(entrySource.replace(/\/\/.*$/gm, ''))) {
    const res = await Bun.build({
      entrypoints: [path.join(SRC, 'index.js')],
      format: 'iife',
      target: 'browser',
      minify: false,
    });
    if (!res.success) {
      for (const log of res.logs) console.error(log);
      process.exit(1);
    }
    esmText = '\n' + (await res.outputs[0].text()).trimEnd() + '\n';
  }
  const built = headerText + esmText;
  const have = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : null;

  if (args.includes('--check')) {
    if (have === built) { console.log('ic-autopilot.user.js is up to date with src'); process.exit(0); }
    console.error('ic-autopilot.user.js differs from what src builds (run bun build.js)');
    process.exit(1);
  }
  if (have != null && have !== built && !args.includes('--force')) {
    const last = fs.existsSync(STAMP) ? fs.readFileSync(STAMP, 'utf8').trim() : null;
    if (last && sha(have) !== last) {
      console.error('ic-autopilot.user.js was edited by hand since the last build: not overwriting it.');
      console.error('Move those edits into src/, or run with --force to discard them.');
      process.exit(1);
    }
  }
  fs.writeFileSync(OUT, built);
  fs.writeFileSync(STAMP, sha(built) + '\n');
  console.log('built ' + path.relative(process.cwd(), OUT) + ' (' + built.split('\n').length + ' lines) from ' + esmFiles.size + ' ESM modules');
}

main().catch((e) => { console.error(e); process.exit(1); });
