// The standalone dist/*.user.js scripts: each loads alone without errors, and any mix of them (and the combined
// ic-autopilot.user.js) shares one live window.idleCore.   bun test/split-test.js   (run bun build.js first)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const GLOBAL = {
  'cd-farm': 'cdFarm', lab: 'labRunner', 'auto-ship': 'autoSell', 'auto-withdraw': 'autoWithdraw', 'auto-transfer': 'autoTransfer',
  'auto-utilities': 'autoUtil', 'keep-online': 'keepOnline', 'module-watch': 'moduleWatch', 'auto-modules': 'autoModules',
  'auto-courier': 'autoCourier', 'auto-hq': 'autoHq', autopilot: 'earlyGame',
};
const src = (f) => fs.readFileSync(f, 'utf8');

let failed = 0;
function t(name, fn) {
  try { fn(); console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e.stack || e).split('\n').slice(0, 3).join('\n     ')); }
}

// A fresh page with no DOM; timers never fire, so only the load itself runs.
function page() {
  const errors = [], warns = [];
  const noop = () => 0;
  const ctx = {
    console: { log() {}, info() {}, debug() {}, warn: (...a) => warns.push(a.join(' ')), error: (...a) => errors.push(a.map(String).join(' ')) },
    setTimeout: noop, clearTimeout: noop, setInterval: noop, clearInterval: noop, queueMicrotask: noop,
    addEventListener: noop, removeEventListener: noop,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  return { ctx, errors, warns, run: (file) => vm.runInContext(src(file), ctx, { filename: file }) };
}

const parts = fs.readdirSync(DIST).filter((f) => f.endsWith('.user.js')).map((f) => f.replace('.user.js', ''));
t('every src/entries part has a dist script and a known global', () => {
  const entries = fs.readdirSync(path.join(ROOT, 'src', 'entries')).filter((f) => f.endsWith('.js') && f !== 'boot.js').map((f) => f.replace('.js', ''));
  assert.deepStrictEqual(parts.sort(), entries.sort());
  for (const p of parts) assert.ok(GLOBAL[p], 'no global listed for ' + p);
});

for (const p of parts) {
  t(p + ' loads alone', () => {
    const pg = page();
    pg.run(path.join(DIST, p + '.user.js'));
    assert.deepStrictEqual(pg.errors, []);
    assert.ok(pg.ctx[GLOBAL[p]], 'window.' + GLOBAL[p] + ' missing');
    assert.ok(pg.ctx.idleCore && !pg.ctx.idleCore.unloaded);
  });
}

t('two split scripts share one live core', () => {
  const pg = page();
  pg.run(path.join(DIST, 'lab.user.js'));
  const core = pg.ctx.idleCore;
  pg.run(path.join(DIST, 'auto-ship.user.js'));
  assert.strictEqual(pg.ctx.idleCore, core);
  assert.ok(!core.unloaded);
  assert.ok(pg.ctx.labRunner && pg.ctx.autoSell);
  assert.deepStrictEqual(pg.errors, []);
});

t('the combined script after a split one keeps the same core', () => {
  const pg = page();
  pg.run(path.join(DIST, 'cd-farm.user.js'));
  const core = pg.ctx.idleCore;
  pg.run(path.join(ROOT, 'ic-autopilot.user.js'));
  assert.strictEqual(pg.ctx.idleCore, core);
  assert.ok(!core.unloaded);
  for (const g of Object.values(GLOBAL)) assert.ok(pg.ctx[g], 'window.' + g + ' missing');
  assert.deepStrictEqual(pg.errors, []);
});

t('a core stamped by another version warns', () => {
  const pg = page();
  pg.run(path.join(DIST, 'lab.user.js'));
  pg.ctx.idleCore.build = '0.0.1';
  pg.run(path.join(DIST, 'keep-online.user.js'));
  assert.ok(pg.warns.some((w) => w.includes('0.0.1')), 'no version warning');
});

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all split-script checks passed');
