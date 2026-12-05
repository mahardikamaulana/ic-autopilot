// Runs every test of the toolkit side by side and prints one line per job.
//   bun test/run-all.js              # changed-only: a job whose input files are unchanged since its last pass is skipped
//   bun test/run-all.js --all        # everything, ignoring the cache (bun run test; always before a version bump)
//   bun test/run-all.js --fast       # no browser: build check, pacer, planner, simulation, toolkit (add --all to ignore the cache)
//   bun test/run-all.js --only=ui    # jobs whose name contains any of the comma-separated words
//   bun test/run-all.js --jobs=4     # at most 4 jobs at once (default: cpus - 1)
//   bun test/run-all.js --ok-lines=f # also write every "ok" line of every job, sorted, to f (to diff two runs)
//   bun test/run-all.js --list       # job names with their estimated seconds
// A job is a command plus the files it depends on. Its pass is cached in test/.cache.json by a hash of those
// files, so touching src/core/planner.js only re-runs jobs that transitively import it (and UI jobs if rebuilt).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const ROOT = path.join(__dirname, '..');
const T = (f) => path.join('test', f);
const BUILT = 'ic-autopilot.user.js';
const BOARD = [T('live-board.json'), T('floor-state.json')];
const BROWSER_CAP = 4;                      // Chrome pages compete for CPU: more than this makes timing checks flaky

const transpiler = new Bun.Transpiler({ loader: 'js' });
const depCache = new Map();
function resolveRel(fromAbs, spec) {
  const raw = path.resolve(path.dirname(fromAbs), spec);
  for (const cand of [raw, raw + '.js', raw + '.json', path.join(raw, 'index.js')]) {
    try { if (fs.statSync(cand).isFile()) return cand; } catch {}
  }
  return null;
}
function collectDeps(entryRel) {
  const start = path.normalize(entryRel);
  if (depCache.has(start)) return depCache.get(start);
  const seen = new Set();
  const walk = (rel) => {
    if (seen.has(rel)) return;
    seen.add(rel);
    if (!rel.endsWith('.js')) return;
    const abs = path.join(ROOT, rel);
    let src;
    try { src = fs.readFileSync(abs, 'utf8'); } catch { return; }
    for (const { path: spec } of transpiler.scanImports(src)) {
      if (!spec.startsWith('.')) continue;
      const hit = resolveRel(abs, spec);
      if (hit) walk(path.relative(ROOT, hit));
    }
  };
  walk(start);
  const list = [...seen];
  depCache.set(start, list);
  return list;
}

// est = seconds on an 8-core laptop (longest first keeps the critical path short).
const J = [];
const add = (name, cmd, inputs, est, heavy = false) => J.push({ name, cmd, inputs, est, heavy });
const SH = ['chrome', 'cdfarm', 'lab', 'utilities', 'modules', 'narrow', 'docked', 'motion', 'handoff', 'auto-a', 'auto-b', 'auto-c'];
const UI_EST = { chrome: 8, cdfarm: 10, lab: 8, utilities: 4, modules: 4, narrow: 2, docked: 3, motion: 2, handoff: 45, 'auto-a': 7, 'auto-b': 10, 'auto-c': 7 };
for (const s of SH) add('ui:' + s, ['bun', T('ui-harness.js'), 'check', s], [BUILT, ...collectDeps(T('ui-harness.js')), ...BOARD, T('live-stageB.json')], UI_EST[s], true);
for (let k = 0; k < 3; k++) add('toolkit:' + k, ['bun', T('toolkit-test.js'), '--shard=' + k + '/3'], [...collectDeps(T('toolkit-test.js')), ...BOARD], 4);
for (const s of ['rich', 'live', 'chaos', 'nobooster', 'cdfarm']) add('sim:' + s, ['bun', T('early-game-sim.js'), s, '44'], [...collectDeps(T('early-game-sim.js')), ...BOARD], 2);
add('split', ['bun', T('split-test.js')], [BUILT, 'build.js', ...(fs.existsSync(path.join(ROOT, 'dist')) ? fs.readdirSync(path.join(ROOT, 'dist')) : []).map((f) => path.join('dist', f)), ...collectDeps(T('split-test.js'))], 2);
add('pacer', ['bun', T('pacer-test.js')], collectDeps(T('pacer-test.js')), 1);
add('perf-regression', ['bun', T('perf-regression-test.js')], [...collectDeps(T('perf-regression-test.js')), T('live-board.json'), T('live-stageB.json')], 2);
add('sim:coreplan', ['bun', T('core-plan-sim.js')], [...collectDeps(T('core-plan-sim.js')), T('live-board.json')], 6);
for (const m of ['cp-buildout', 'cp-retail', 'cp-lab', 'cp-ladder', 'cp-cadence', 'cp-endgame']) add(m, ['bun', T(m + '-test.js')], [...collectDeps(T(m + '-test.js')), T('live-board.json'), T('live-stageB.json')], 4);
add('core-math', ['bun', T('core-math-test.js')], [...collectDeps(T('core-math-test.js')), '../scripts/core-plan/my-plan.js', '../scripts/core-plan/state-example.json', '../scripts/core-plan/catalog-2026-11-22.json'], 2);
add('autopilot-anycorp', ['bun', T('autopilot-anycorp-test.js')], [...collectDeps(T('autopilot-anycorp-test.js')), ...BOARD], 2);
add('planner', ['bun', T('planner-test.js')], [...collectDeps(T('planner-test.js')), ...BOARD], 1);
add('keep-online', ['bun', T('keep-online-test.js')], collectDeps(T('keep-online-test.js')), 1);
add('engine-power', ['bun', T('engine-power-test.js')], [...collectDeps(T('engine-power-test.js')), T('live-2026-11-28.json')], 6);   // real engine wasm; skips offline
// real engine wasm, one job per scenario (static 4 h, churn 8 h, reserve 10 h, board 9 h, pool 2 h); skips offline
for (const [sc, est] of [['static', 10], ['churn', 18], ['reserve', 22], ['board', 20], ['pool', 5], ['rival', 10], ['adopt', 20], ['convert', 20]]) add('engine-retail:' + sc, ['bun', T('engine-retail-test.js'), sc], [...collectDeps(T('engine-retail-test.js')), T('live-2026-11-28.json')], est);
add('cp-expand', ['bun', T('cp-expand-test.js')], [...collectDeps(T('cp-expand-test.js')), T('live-board.json'), T('live-2026-11-28.json')], 4);
for (const [sc, est] of [['golden', 40], ['phase1', 40], ['phase2', 120]]) add('engine-region:' + sc, ['bun', T('engine-region-test.js'), sc], [...collectDeps(T('engine-region-test.js')), T('golden-heartland.json'), T('live-2026-11-28.json'), T('live-stageB.json')], est);   // real engine wasm; skips offline
add('engine-expand', ['bun', T('engine-expand-test.js')], [...collectDeps(T('engine-expand-test.js')), T('live-2026-11-28.json')], 15);   // real engine wasm; skips offline
add('retail-alloc', ['bun', T('retail-alloc-test.js')], collectDeps(T('retail-alloc-test.js')), 1);
add('module-watch', ['bun', T('module-watch-test.js')], collectDeps(T('module-watch-test.js')), 1);
add('auto-modules', ['bun', T('auto-modules-test.js')], [...collectDeps(T('auto-modules-test.js')), T('live-2026-11-28.json')], 2);   // real engine wasm; skips offline
add('auto-courier', ['bun', T('auto-courier-test.js')], [...collectDeps(T('auto-courier-test.js')), T('live-board.json'), T('live-2026-11-28.json')], 2);
add('auto-transfer', ['bun', T('auto-transfer-test.js')], [...collectDeps(T('auto-transfer-test.js')), T('live-board.json'), T('live-2026-11-28.json')], 2);
add('hq', ['bun', T('hq-test.js')], [...collectDeps(T('hq-test.js')), T('live-2026-11-28.json')], 2);
const argv = process.argv.slice(2);
const flag = (n) => argv.includes('--' + n);
const val = (n) => (argv.find((a) => a.startsWith('--' + n + '=')) || '').slice(n.length + 3);
const CACHE = path.join(__dirname, '.cache.json');

const hashOf = (files) => {
  const h = crypto.createHash('sha256');
  for (const f of [...files].sort()) { h.update(f + '\0'); try { h.update(fs.readFileSync(path.join(ROOT, f))); } catch { h.update('missing'); } }
  return h.digest('hex').slice(0, 16);
};

async function exec(cmd) {
  const t0 = performance.now();
  const p = Bun.spawn(cmd, { cwd: ROOT, stdout: 'pipe', stderr: 'pipe', env: { ...process.env, FORCE_COLOR: '0' } });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const code = await p.exited;
  return { code, out: out + err, s: (performance.now() - t0) / 1000 };
}

async function main() {
  if (flag('list')) { for (const j of J) console.log(j.est.toString().padStart(3) + ' s  ' + j.name + (j.heavy ? '  (browser)' : '')); return; }
  const t0 = performance.now();
  // The built script must match src, always (it is what every other job loads).
  const chk = await exec(['bun', 'build.js', '--check']);
  if (chk.code) { console.log('FAIL build check\n' + chk.out); process.exit(1); }

  let jobs = J;
  if (flag('fast')) jobs = jobs.filter((j) => !j.heavy);
  if (val('only')) { const w = val('only').split(','); jobs = jobs.filter((j) => w.some((x) => j.name.includes(x))); }
  jobs = [...jobs].sort((a, b) => b.est - a.est);

  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch { }
  const results = [];
  const maxJobs = Math.max(1, Number(val('jobs')) || Math.max(2, os.cpus().length - 1));
  const queue = [...jobs];
  let running = 0, heavyRunning = 0;
  await new Promise((resolve) => {
    const pump = () => {
      while (running < maxJobs) {
        const i = queue.findIndex((j) => !j.heavy || heavyRunning < BROWSER_CAP);
        if (i < 0) break;
        const j = queue.splice(i, 1)[0];
        const hash = hashOf(j.inputs);
        if (!flag('all') && cache[j.name] === hash) { results.push({ j, cached: true, code: 0, out: '', s: 0 }); console.log('skip ' + j.name + '  (unchanged since it last passed)'); continue; }
        running++; if (j.heavy) heavyRunning++;
        exec(j.cmd).then((r) => {
          running--; if (j.heavy) heavyRunning--;
          results.push({ j, hash, ...r });
          console.log((r.code ? 'FAIL ' : 'ok   ') + j.name + '  ' + r.s.toFixed(1) + ' s');
          pump();
        });
      }
      if (!running && !queue.length) resolve();
    };
    pump();
  });

  for (const r of results) if (!r.cached && !r.code) cache[r.j.name] = r.hash; else if (!r.cached) delete cache[r.j.name];
  try { fs.writeFileSync(CACHE, JSON.stringify(cache, null, 1)); } catch { }

  if (val('ok-lines')) {
    const lines = results.flatMap((r) => r.out.split('\n').filter((l) => /^ok   /.test(l)).map((l) => l.replace(/\s+\[\d+ ms\]$/, '')));
    fs.writeFileSync(val('ok-lines'), lines.sort().join('\n') + '\n');
  }
  const bad = results.filter((r) => r.code);
  for (const r of bad) console.log('\n===== ' + r.j.name + ' (exit ' + r.code + ') =====\n' + r.out.split('\n').filter((l) => !/^ok   /.test(l)).join('\n').trim());
  const wall = ((performance.now() - t0) / 1000).toFixed(1);
  const skipped = results.filter((r) => r.cached).length;
  console.log('\n' + (bad.length ? bad.length + ' of ' + results.length + ' jobs FAILED' : 'all passed') + '  (' + results.length + ' jobs' + (skipped ? ', ' + skipped + ' skipped' : '') + ', ' + wall + ' s)');
  process.exit(bad.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
