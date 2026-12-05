// Repeatable runtime performance benchmark for ic-autopilot (standalone).
//   bun test/perf-bench.js
//   bun test/perf-bench.js --json=/tmp/baseline.json
//   bun test/perf-bench.js --compare=/tmp/baseline.json
const fs = require('fs');
const path = require('path');
const { chromium } = (() => {
  for (const p of [process.env.PLAYWRIGHT_PATH, 'playwright', path.join(require('os').homedir(), '.bun/install/global/node_modules/playwright')]) {
    if (!p) continue;
    try { return require(p); } catch {}
  }
  throw new Error('playwright not found');
})();

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ROOT = path.join(__dirname, '..');
const BUILT_PATH = process.env.USERSCRIPT || path.join(ROOT, 'ic-autopilot.user.js');
const script = fs.readFileSync(BUILT_PATH, 'utf8');
const stageB = JSON.parse(fs.readFileSync(path.join(__dirname, 'live-stageB.json'), 'utf8'));

const SHELL_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Idle Corp</title><style>
:root{--page:#0d0d0f;--surface:#151517;--surface-2:#1d1d20;--surface-3:#27272a;--border:rgba(255,255,255,.09);--ink:#ededee;--ink-2:#b6b6ba;--muted:#808086;--accent:#5b8def;--accent-wash:rgba(91,141,239,.14);--status-good:#22b573;--status-warn:#f2a93b;--status-crit:#ef5b45;--ring-off:rgba(255,255,255,.16)}
*{box-sizing:border-box}body{margin:0;background:var(--page);color:var(--ink);font:14px/1.45 system-ui,sans-serif}
.shell{display:block;min-height:100vh;padding-left:200px}
.app-sidebar{position:fixed;inset:0 auto 0 0;z-index:40;width:200px;display:flex;flex-direction:column;padding:.7rem .75rem 1rem;background:var(--page);border-right:1px solid var(--border)}
.primary-navigation{display:flex;flex-direction:column;gap:2px}
.primary-navigation .page-tab{width:100%;height:34px;display:flex;align-items:center;gap:.65rem;padding:0 .6rem;border:none;border-radius:6px;background:none;color:var(--ink-2)}
.chrome{position:sticky;top:0;z-index:40;background:rgba(13,13,13,.65)}
.topbar{display:flex;align-items:center;gap:1rem;padding:.7rem 1.5rem;border-bottom:1px solid var(--border)}
.topbar-tools{display:flex;flex:1 1 auto;align-items:center;justify-content:flex-end;gap:.6rem}
.tip-anchor{display:inline-flex}
.page-body{display:flex;flex-direction:column;gap:1.25rem;padding:1.5rem}
.panel{background:var(--surface);border:1px solid var(--border);border-radius:12px}
.panel-head{display:flex;align-items:center;gap:.75rem;padding:4px 4px 4px 1rem;min-height:40px;border-bottom:1px solid var(--border)}
.panel-body{padding:.75rem 1rem 1rem}
</style></head><body>
<div id="root"><div class="shell">
<aside class="app-sidebar"><div class="sidebar-brand">IdleCorp</div><nav class="primary-navigation"><button class="page-tab active"><span class="nav-text">Corp</span></button><button class="page-tab"><span class="nav-text">Market</span></button></nav></aside>
<div class="chrome"><header class="topbar"><div class="topbar-context">Heartland</div><div class="topbar-tools"><span class="tip-anchor"></span></div><span class="balance">$1,775,058.39</span></header></div>
<div class="page-body"><div class="panel"><div class="panel-head"><h2>Overview</h2></div><div class="panel-body">Game content</div></div></div>
</div></div></body></html>`;

const INIT_SCRIPT = (data) => {
  class FakeWS {
    constructor() { this.readyState = 1; this.sent = []; this.l = []; }
    addEventListener(t, f) { if (t === 'message') this.l.push(f); }
    removeEventListener(t, f) { this.l = this.l.filter((x) => x !== f); }
    send(m) { this.sent.push(m); }
    emitRaw(raw) { for (const f of [...this.l]) f({ data: raw }); }
  }
  window.WebSocket = FakeWS;
  // Disable CD Farm auto-start so baseline steady-state stays comparable without spawning random purchase loops,
  // while leaving cdFarm's 2s controller tick & auto-modules' 5s tick running naturally.
  try {
    localStorage.setItem('cdFarm.v1', JSON.stringify({ cfg: { autoStart: false, pace: 'balanced' } }));
    localStorage.setItem('corePlan.v1.mem.handoff', JSON.stringify({ handedOff: true }));
    localStorage.setItem('earlyGame.ui', JSON.stringify({ open: false, tab: 'status', min: false }));
  } catch {}

  const ws = new FakeWS();
  window.__ws = ws;
  const st = data.st;
  st.ssi = st.ssi || {};
  st.ssi.corp_id = st.ssi.corp_id || 1;
  st.ssi.last_user_mutation_tick = st.ssi.last_user_mutation_tick || 1000;
  st.items[25] = st.items[25] ?? 200000;
  st.items[26] = st.items[26] ?? 20;
  st.building_pool[0] = st.building_pool[0] || {};
  st.building_pool[0][14] = st.building_pool[0][14] || 1;
  window.__st = st;

  // Build two realistic double-buffered 320-node React fiber trees with .child, .sibling, .return, .alternate.
  function makeTree() {
    const nodes = [];
    for (let i = 0; i < 320; i++) {
      // Give most fibers realistic tiny hook chains so DFS work resembles the real app
      const h2 = { memoizedState: i, next: null };
      const h1 = { memoizedState: { count: i }, next: h2 };
      nodes.push({ tag: 5, memoizedState: h1, memoizedProps: { idx: i }, child: null, sibling: null, return: null, alternate: null });
    }
    // Wire breadth/depth tree (~4 children per branch)
    for (let i = 0; i < nodes.length; i++) {
      const cStart = i * 4 + 1;
      if (cStart < nodes.length) {
        nodes[i].child = nodes[cStart];
        for (let k = 0; k < 4 && cStart + k < nodes.length; k++) {
          nodes[cStart + k].return = nodes[i];
          if (k + 1 < 4 && cStart + k + 1 < nodes.length) nodes[cStart + k].sibling = nodes[cStart + k + 1];
        }
      }
    }
    // Place key game objects deep in the tree (~index 210..290)
    const wsRef = { current: ws };
    const mapRef = { current: new Map([['Orders', null]]) };
    nodes[210].memoizedState = { memoizedState: wsRef, next: { memoizedState: mapRef, next: null } };
    nodes[235].memoizedProps = { catalog: data.catalog };
    nodes[255].memoizedState = { memoizedState: null, next: { memoizedState: st, next: { memoizedState: data.deals, next: null } } };
    nodes[275].memoizedProps = { engine: { evaluateLayout: () => '{}', moduleReport: () => '{}' }, contracts: [] };
    nodes[290].memoizedProps = { value: { setBoardFilter() {}, deliveries: { Orders: 1 }, truncated: {} } };
    return nodes;
  }
  const treeA = makeTree(), treeB = makeTree();
  for (let i = 0; i < treeA.length; i++) { treeA[i].alternate = treeB[i]; treeB[i].alternate = treeA[i]; }
  const fiberRoot = { current: treeA[0] };
  treeA[0].tag = 3; treeB[0].tag = 3;
  treeA[0].stateNode = fiberRoot; treeB[0].stateNode = fiberRoot;
  window.__flipFiber = () => { fiberRoot.current = fiberRoot.current === treeA[0] ? treeB[0] : treeA[0]; };
  window.__fiber = treeA[0];

  // Instrument Storage, JSON.parse, and Performance metrics before scripts load
  const ctrs = window.__perf = { domMutations: 0, walkCalls: 0, walkMs: 0, lsGets: 0, lsSets: 0, jsonParses: 0 };
  const origGet = Storage.prototype.getItem, origSet = Storage.prototype.setItem;
  Storage.prototype.getItem = function (k) { ctrs.lsGets++; return origGet.call(this, k); };
  Storage.prototype.setItem = function (k, v) { ctrs.lsSets++; return origSet.call(this, k, v); };
  const origParse = JSON.parse;
  JSON.parse = function () { ctrs.jsonParses++; return origParse.apply(this, arguments); };

  // Save real hidden descriptor before keep-online overrides document.hidden
  const realHiddenDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
  let simHidden = false;
  window.__setSimHidden = (v) => {
    simHidden = !!v;
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => simHidden });
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => (simHidden ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  };
  window.__restoreHiddenProto = () => {
    if (realHiddenDesc) Object.defineProperty(Document.prototype, 'hidden', realHiddenDesc);
  };
};

async function runBrowserBench() {
  const log = (s) => process.stderr.write('[bench] ' + s + '\n');
  log('launching chrome');
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => { errors.push(String(e)); log('pageerror: ' + e); });

  await page.addInitScript(INIT_SCRIPT, { st: stageB.st, catalog: stageB.catalog, deals: stageB.deals || [] });
  await page.route('https://idlecorp.test/', (r) => r.fulfill({ contentType: 'text/html', body: SHELL_PAGE }));
  await page.goto('https://idlecorp.test/');
  await page.evaluate(() => { document.getElementById('root').__reactContainer$x = window.__fiber; });
  log('injecting script');
  await page.addScriptTag({ content: script });
  for (const s of ['.egp-tab', '.cdf-tab', '.lab-tab', '.at-tab']) await page.waitForSelector(s, { state: 'attached', timeout: 15000 });
  log('chrome tabs attached');

  // Wrap idleCore.walk + body MutationObserver
  await page.evaluate(() => {
    const core = window.idleCore;
    const origWalk = core.walk;
    core.walk = function (fresh) {
      const t0 = performance.now();
      const res = origWalk(fresh);
      window.__perf.walkCalls++;
      window.__perf.walkMs += performance.now() - t0;
      return res;
    };
    window.__benchObs = new MutationObserver((list) => { window.__perf.domMutations += list.length; });
    window.__benchObs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });

    // Pre-seed typical 2 Hz diff payload (1.2 KB realistic diff frame)
    let tick = 20000;
    const bigStock = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [String(i + 1), 1000 + i]));
    window.__tickTimer = setInterval(() => {
      tick++;
      window.__flipFiber();
      window.__ws.emitRaw(JSON.stringify({ kind: 'Diff', tick, diff: { tick, stock: { 0: bigStock }, stored: { 0: { power: 5000, water: 3000 } } } }));
    }, 500);
  });

  async function measureWindow(name, setupFn, durationMs = 3000) {
    log('measuring ' + name);
    await page.evaluate(setupFn);
    await page.waitForTimeout(250);
    const out = await page.evaluate((ms) => new Promise((resolve) => {
      const c = window.__perf;
      c.domMutations = 0; c.walkCalls = 0; c.walkMs = 0; c.lsGets = 0; c.lsSets = 0; c.jsonParses = 0;
      const lags = [];
      let expected = performance.now() + 20;
      const lagTimer = setInterval(() => {
        const now = performance.now();
        lags.push(Math.max(0, now - expected));
        expected = now + 20;
      }, 20);
      setTimeout(() => {
        clearInterval(lagTimer);
        lags.sort((a, b) => a - b);
        const p95 = lags.length ? lags[Math.floor(lags.length * 0.95)] : 0;
        const max = lags.length ? lags[lags.length - 1] : 0;
        const heapMb = performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(2) : null;
        resolve({
          durationMs: ms,
          maxLagMs: +max.toFixed(2),
          p95LagMs: +p95.toFixed(2),
          domMutations: c.domMutations,
          walkCalls: c.walkCalls,
          walkMs: +c.walkMs.toFixed(2),
          lsGets: c.lsGets,
          lsSets: c.lsSets,
          jsonParses: c.jsonParses,
          heapMb,
        });
      }, ms);
    }), durationMs);
    return [name, out];
  }

  const results = {};
  for (const [k, v] of [
    await measureWindow('closed', () => {
      window.__setSimHidden(false);
      if (document.querySelector('.egp-panel')) document.querySelector('.egp-chip')?.click();
    }),
    await measureWindow('open', () => {
      window.__setSimHidden(false);
      if (!document.querySelector('.egp-panel')) document.querySelector('.egp-chip')?.click();
      else if (document.querySelector('.egp-panel.min')) document.querySelector('.egp-panel .idc-head')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    }),
    await measureWindow('minimized', () => {
      window.__setSimHidden(false);
      if (!document.querySelector('.egp-panel')) document.querySelector('.egp-chip')?.click();
      const p = document.querySelector('.egp-panel');
      if (p && !p.classList.contains('min')) p.querySelector('.idc-head')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    }),
    await measureWindow('hidden', () => {
      window.__setSimHidden(true);
    }),
  ]) results[k] = v;

  await page.evaluate(() => {
    clearInterval(window.__tickTimer);
    window.__benchObs?.disconnect();
    window.__restoreHiddenProto?.();
    window.earlyGame?._unload?.(); window.cdFarm?._unload?.(); window.labRunner?._unload?.();
    window.autoTransfer?._unload?.(); window.autoUtil?._unload?.(); window.autoModules?._unload?.();
    window.autoCourier?._unload?.(); window.autoHq?._unload?.(); window.moduleWatch?._unload?.();
    window.idleCore?._unload?.();
  });
  await browser.close();
  if (errors.length) console.error('[perf-bench browser errors]', errors);
  return results;
}

async function runAlgoBench() {
  const out = {};

  // 1. pacer.slope: 60 series x 60 points (40 changing + 20 flat) x 10 bursts
  {
    const { slope } = require('../src/core/pacer.js');
    const series = [];
    for (let s = 0; s < 60; s++) {
      const pts = [];
      for (let i = 0; i < 60; i++) {
        pts.push({ t: i * 30000, v: s < 40 ? (1000 + i * (s + 1) + ((i * 7 + s) % 11)) : 5000 });
      }
      series.push(pts);
    }
    // warmup
    for (let i = 0; i < 2; i++) for (const pts of series) slope(pts);
    const t0 = performance.now();
    const bursts = 10;
    for (let b = 0; b < bursts; b++) for (const pts of series) slope(pts);
    out.pacerSlopeBurstMs = +((performance.now() - t0) / bursts).toFixed(3);
  }

  // 2. coreMath.landRule + bestBatch
  {
    const CM = require('../src/core/math.js');
    const cat = JSON.parse(fs.readFileSync(path.join(ROOT, '..', 'scripts', 'core-plan', 'catalog-2026-11-24.json'), 'utf8'));
    const st = { camps: 20, sawmills: 10, workshops: 15, acres: 80, acrePrice: 5000, fixedAcres: 12 };
    for (let i = 0; i < 5; i++) CM.landRule(st, cat);
    const t0 = performance.now();
    for (let i = 0; i < 50; i++) CM.landRule(st, cat);
    out.landRule50Ms = +(performance.now() - t0).toFixed(2);
    const t1 = performance.now();
    for (let i = 0; i < 500; i++) CM.bestBatch('farm', 50, 1e9, 600);
    out.bestBatch500Ms = +(performance.now() - t1).toFixed(2);
  }

  // 3. retailAlloc (10 goods / 4 shelves)
  {
    const { retailAlloc } = require('../src/core/retail-alloc.js');
    const inp = {
      goods: Array.from({ length: 10 }, (_, k) => ({
        id: 'g' + k, name: 'g' + k, unitCents: 15000 + k * 2300, unitsPerWorkshopHour: 20 + k * 2, demandPerHour: 180 + k * 15,
        floorOk: true, inputs: { Planks: 5 + k, Iron: (k % 3) + 1 }, current: k < 4 ? 1 : 0,
      })),
      supply: { Planks: 2500, Iron: 600 }, stock: { Planks: 10000 }, reserve: { Planks: 2000 },
      workshops: { owned: 6, buildable: 2 }, stores: { R: 2 }, cfg: { maxShelves: 4, moveGainPct: 3 },
    };
    for (let i = 0; i < 5; i++) retailAlloc(inp);
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) retailAlloc(inp);
    out.retailAlloc100Ms = +(performance.now() - t0).toFixed(2);
  }

  // 4. corePlan.decide (Stage B) + endgame maxTier/solveChain
  {
    const F = require('./cp-fixtures.js');
    const { cp } = F.load(['cp-lab', 'cp-cadence', 'cp-endgame']);
    const CAT = F.stageB.catalog;
    const vB = cp._view(F.liveB(), CAT, F.stageB.deals);
    const ctxB = F.ctxOf({ retailBoard: F.stageB.retail, deals: F.stageB.deals });
    for (let i = 0; i < 5; i++) cp._decide(vB, ctxB);
    const t0 = performance.now();
    for (let i = 0; i < 50; i++) cp._decide(cp._view(F.liveB(), CAT, F.stageB.deals), F.ctxOf({ retailBoard: F.stageB.retail, deals: F.stageB.deals }));
    out.corePlanDecide50Ms = +(performance.now() - t0).toFixed(2);

    const endSt = F.liveB();
    endSt.unlocked_buildings = [...new Set([...endSt.unlocked_buildings, F.B('Assembly Plant', CAT), F.B('Retail Store', CAT), F.B('Oil Rig', CAT)])];
    const vE = cp._view(endSt, CAT, []);
    for (let i = 0; i < 3; i++) cp._endgame.solveChain(vE, 10);
    const t1 = performance.now();
    let chainLen = 0;
    for (let i = 0; i < 200; i++) chainLen = cp._endgame.solveChain(vE, 1 + (i % 15)).length;
    out.endgameSolveChain200Ms = +(performance.now() - t1).toFixed(2);
    out.endgameChainLen = chainLen;
    const t2 = performance.now();
    for (let i = 0; i < 20; i++) cp._endgame.maxTier(vE);
    out.endgameMaxTier20Ms = +(performance.now() - t2).toFixed(2);
    globalThis.corePlan?._unload?.();
    globalThis.idleCore?._unload?.();
  }

  // 5. lab.decide (500 calls)
  {
    const { createCore } = require('../src/core/index.js');
    const { createLabDecider } = require('../src/features/lab/decide.js');
    const core = createCore();
    const dec = createLabDecider(core);
    const st = JSON.parse(JSON.stringify(stageB.st));
    st.items[25] = 200000; st.items[26] = 20;
    for (let i = 0; i < 5; i++) dec.decide(st, stageB.catalog, { mode: 'process' }, { counts: {}, next: 0 });
    const t0 = performance.now();
    for (let i = 0; i < 500; i++) dec.decide(st, stageB.catalog, { mode: 'process' }, { counts: {}, next: 0 });
    out.labDecide500Ms = +(performance.now() - t0).toFixed(2);
    core._unload();
  }

  // 6. auto-modules planAsync via _step() (60 modules / 20 groups stress with real WASM) — totalMs & maxSliceMs
  {
    const eng = await require('./engine.js').load();
    if (!eng) {
      out.autoModulesTotalMs = null;
      out.autoModulesMaxSliceMs = null;
    } else {
      const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'live-2026-11-28.json'), 'utf8'));
      const cat = eng.catalog();
      const st = structuredClone(fx.snap);
      const baseDefs = Object.values(st.module_defs);
      const cols = ['b', 'r', 'g', 'y'];
      for (let i = 0; Object.keys(st.module_defs).length < 60; i++) {
        const id = 100 + i, src = baseDefs[i % baseDefs.length];
        let sides = '';
        for (let s = 0; s < 6; s++) sides += cols[(i * 5 + s * 3) % 4];
        st.module_defs[id] = { ...structuredClone(src), id, name: src.name + ' #' + i, ticks_bonus: (src.ticks_bonus || 0) - (i % 5), sides: i % 2 ? sides : undefined };
      }
      const activeGroups = Object.values(st.groups).filter((g) => g.count > 0 && !g.paused && g.recipe != null);
      for (let i = 0; Object.keys(st.groups).length < 20; i++) {
        const g = activeGroups[i % activeGroups.length];
        st.groups[200 + i] = { ...structuredClone(g), name: g.name + ' extra ' + i, modules: {}, count: Math.max(1, Math.round(g.count * (0.5 + (i % 4) * 0.25))) };
      }
      st.achievements = [];
      const e = new eng.Engine(st.ssi.corp_id);
      e.load(st);
      const { createCore } = require('../src/core/index.js');
      const { createAutoModules } = require('../src/features/auto-modules.js');
      const { createModuleWatch } = require('../src/features/module-watch.js');
      const runOnce = async () => {
        const realCore = createCore();
        const mw = createModuleWatch(realCore);
        const proxyCore = { ...realCore, walk: () => ({ ws: null, st, catalog: cat, engine: e }) };
        const am = createAutoModules(proxyCore, mw);
        const tStart = performance.now();
        await am._step();
        const total = performance.now() - tStart;
        const best = am._info?.best ?? 0;
        am._unload();
        mw._unload();
        realCore._unload();
        return { total, best };
      };
      // Warmup WASM + JIT
      await runOnce();

      const origSetTimeout = globalThis.setTimeout;
      let maxSlice = 0, lastYield = 0, yields = 0;
      globalThis.setTimeout = function (fn, ms, ...args) {
        if (ms === 0) {
          const now = performance.now();
          if (lastYield) maxSlice = Math.max(maxSlice, now - lastYield);
          yields++;
          return origSetTimeout(() => { lastYield = performance.now(); fn(...args); }, 0);
        }
        return origSetTimeout(fn, ms, ...args);
      };
      lastYield = performance.now();
      const { total, best } = await runOnce();
      maxSlice = Math.max(maxSlice, performance.now() - lastYield);
      globalThis.setTimeout = origSetTimeout;

      out.autoModulesTotalMs = +total.toFixed(2);
      out.autoModulesMaxSliceMs = +maxSlice.toFixed(2);
      out.autoModulesYields = yields;
      out.autoModulesTop = Math.round(best);
    }
  }

  return out;
}

async function main() {
  const jsonArg = process.argv.find((a) => a.startsWith('--json='));
  const cmpArg = process.argv.find((a) => a.startsWith('--compare='));
  process.stderr.write('[bench] running algo\n');
  const algo = await runAlgoBench();
  process.stderr.write('[bench] algo done\n');
  const browser = await runBrowserBench();
  process.stderr.write('[bench] browser done\n');
  const report = { built: path.basename(BUILT_PATH), at: new Date().toISOString(), algo, browser };

  if (jsonArg) fs.writeFileSync(jsonArg.slice(7), JSON.stringify(report, null, 2));

  console.log('\n=== ALGORITHMIC BENCHMARKS ===');
  for (const [k, v] of Object.entries(algo)) console.log(`  ${k.padEnd(26)} ${v}`);

  console.log('\n=== BROWSER 2Hz SUSTAINED TICK (4.2s each) ===');
  for (const [sc, m] of Object.entries(browser)) {
    console.log(`  [${sc.padEnd(9)}] maxLag=${m.maxLagMs}ms p95Lag=${m.p95LagMs}ms domMut=${m.domMutations} walk=${m.walkCalls}(${m.walkMs}ms) ls=${m.lsGets}r/${m.lsSets}w json=${m.jsonParses}${m.heapMb != null ? ` heap=${m.heapMb}MB` : ''}`);
  }

  if (cmpArg) {
    const base = JSON.parse(fs.readFileSync(cmpArg.slice(10), 'utf8'));
    console.log('\n=== BEFORE vs AFTER DELTA ===');
    for (const k of Object.keys(algo)) {
      if (base.algo[k] != null && algo[k] != null) {
        const pct = base.algo[k] ? (((algo[k] - base.algo[k]) / base.algo[k]) * 100).toFixed(1) : '0.0';
        console.log(`  algo.${k.padEnd(22)} ${base.algo[k]} -> ${algo[k]} (${pct}%)`);
      }
    }
    for (const sc of Object.keys(browser)) {
      if (!base.browser[sc]) continue;
      const b = base.browser[sc], a = browser[sc];
      console.log(`  browser.${sc}:`);
      for (const f of ['maxLagMs', 'p95LagMs', 'domMutations', 'walkCalls', 'walkMs', 'lsGets', 'lsSets', 'jsonParses']) {
        console.log(`    ${f.padEnd(14)} ${b[f]} -> ${a[f]}`);
      }
    }
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
