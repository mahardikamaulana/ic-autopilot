// Deterministic performance work-counter and algorithmic exactness regression tests (non-flaky, fast).
//   bun test/perf-regression-test.js
const assert = require('assert');
const F = require('./cp-fixtures');

let failed = 0;
async function t(name, fn) {
  try { await fn(); console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e.stack || e).split('\n').slice(0, 5).join('\n     ')); }
}

function refSlope(points) {
  if (!points || points.length < 3) return null;
  if (points.length > 60) {
    const step = (points.length - 1) / 59;
    points = Array.from({ length: 60 }, (_, i) => points[Math.round(i * step)]);
  }
  const ts = points.map((p) => p.t);
  if (Math.max(...ts) - Math.min(...ts) < 60000) return null;
  const out = [];
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const dt = points[j].t - points[i].t;
      if (dt !== 0) out.push(((points[j].v - points[i].v) / dt) * 3600000);
    }
  }
  if (!out.length) return null;
  out.sort((x, y) => x - y);
  const m = out.length >> 1;
  return out.length % 2 ? out[m] : (out[m - 1] + out[m]) / 2;
}

(async () => {
  await t('pacer.slope: quickselect and constant fast-path match naive Theil-Sen on odd, even, duplicate, and random series', () => {
    const { slope } = require('../src/core/pacer.js');
    assert.strictEqual(slope([{ t: 0, v: 10 }, { t: 10000, v: 20 }, { t: 20000, v: 30 }]), null);
    assert.strictEqual(slope([{ t: 0, v: 42 }, { t: 30000, v: 42 }, { t: 70000, v: 42 }]), 0);
    let seed = 98765;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (const n of [3, 4, 5, 6, 7, 17, 32, 60, 120]) {
      for (let c = 0; c < 15; c++) {
        const pts = [];
        for (let i = 0; i < n; i++) {
          const dup = c === 0 ? 500 : c === 1 ? (i % 3) * 100 : Math.round((rnd() * 1e5 - 2e4) * 100) / 100;
          pts.push({ t: i * 15000 + Math.floor(rnd() * 500), v: dup });
        }
        const got = slope(pts), want = refSlope(pts);
        if (want === null) assert.strictEqual(got, null);
        else assert.ok(Math.abs(got - want) <= 1e-9 * Math.max(1, Math.abs(want)), `n=${n} got=${got} want=${want}`);
      }
    }
  });

  await t('coreMath.bestBatch: O(K) accumulator is bit-exact against batchCost summation', () => {
    const { bestBatch, batchCost, TYPES } = require('../src/core/math.js');
    for (const type of Object.keys(TYPES)) {
      for (const owned of [0, 17, 65]) {
        for (const income of [100, 5000, 1e6, 1e9]) {
          const got = bestBatch(type, owned, income, 600);
          const cap = 360 * TYPES[type].cd;
          let want = null;
          for (let k = 1; k <= 200; k++) {
            const c = batchCost(type, owned, k);
            const batchesH = Math.min(600, cap / (k * TYPES[type].cd));
            const spendH = batchesH * c;
            if (spendH > income) break;
            const cdH = batchesH * k * TYPES[type].cd, perCd = c / (k * TYPES[type].cd);
            if (!want || cdH > want.cdH + 1e-9 || (Math.abs(cdH - want.cdH) < 1e-9 && perCd < want.perCd)) want = { k, perCd, cdH, spendH };
          }
          want ??= { k: 1, perCd: batchCost(type, owned, 1), cdH: 0, spendH: 0 };
          assert.deepStrictEqual(got, want);
        }
      }
    }
  });

  await t('socket Diff fast-path: skips JSON.parse when no Diff subscriber is active, parses WorldEvents once', () => {
    globalThis.idleCore?._unload?.();
    const { createCore } = require('../src/core/index.js');
    const core = createCore();
    const { createRetailFacts } = require('../src/core-plan/directors/retail/facts.js');
    const listeners = [];
    const fakeWs = {
      readyState: 1,
      addEventListener(t, fn) { if (t === 'message') listeners.push(fn); },
      removeEventListener(t, fn) { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); },
      send() {},
    };
    const origWalk = core.walk;
    const fakeRoot = {
      __reactContainer$t: {
        memoizedState: { memoizedState: { current: fakeWs }, next: { memoizedState: { ssi: { corp_id: 1, last_user_mutation_tick: 10 }, stock: { 0: {} }, groups: {} }, next: null } },
        memoizedProps: { catalog: F.board.catalog },
        child: null, sibling: null,
      },
    };
    // Trigger attach via walk-like root or call socket directly through fake document? No DOM needed if we test onFrame/attach!
    // Boot a minimal DOM only for getElementById? Or check createSocket directly:
    const { createTimers } = require('../src/core/timers.js');
    const { createSocket } = require('../src/core/socket.js');
    const sockMod = createSocket({ timers: createTimers(), state: { unloaded: false }, W: globalThis });
    sockMod.attach(fakeWs, null);

    let listingsCount = 0;
    const unsub = sockMod.onFrame((m) => { if (m.kind === 'Listings') listingsCount++; }, { kinds: ['Listings', 'ListingUpdate'] });

    const origParse = JSON.parse;
    let parses = 0;
    JSON.parse = function () { parses++; return origParse.apply(this, arguments); };
    try {
      const emit = (s) => listeners.forEach((f) => f({ data: s }));
      emit('{"kind":"Diff","tick":1234,"diff":{"tick":1234,"stock":{"0":{"1":50}}}}');
      emit('{"kind":"Diff","tick":1235,"diff":{"tick":1235,"ssi":{"last_user_mutation_tick":1235}}}');
      assert.strictEqual(parses, 0, 'routine Diff frames bypassed JSON.parse');
      assert.strictEqual(sockMod.sock.diffs, 2);
      assert.strictEqual(sockMod.sock.tick, 1235);
      assert.strictEqual(sockMod.sock.mutTick, 1235);
      assert.strictEqual(sockMod.sock.muts, 1);
      assert.strictEqual(listingsCount, 0);

      emit('{"kind":"Listings","listings":[]}');
      assert.strictEqual(parses, 1, 'Listings frame uses JSON.parse');
      assert.strictEqual(listingsCount, 1);

      emit('{"kind":"WorldEvents","active":[{"title":"Retail Demand Boom"}]}');
      assert.strictEqual(parses, 2);
      assert.ok(sockMod.sock.worldEvents.parsed, 'WorldEvents pre-parsed once on receipt');

      const cpMock = { ENGINE_ITEMS: [], cfg: {}, _usd: (x) => String(x) };
      const { demandEvent } = createRetailFacts({ ...cpMock, _core: core }, { ...core, plans: { current: () => ({ core: { maxShelves: 4, directors: { retail: { tables: { goods: {}, store: 'Retail Store', groupName: 'Store', ftRecipe: 'Assemble Wooden Frame', ftGroup: 'FT' } } } } }) } });
      assert.strictEqual(demandEvent(sockMod.sock.worldEvents, 1235), true);
      assert.strictEqual(parses, 2, 'demandEvent used pre-parsed WorldEvents without extra JSON.parse');

      unsub();
    } finally {
      JSON.parse = origParse;
      sockMod.cleanup();
      core._unload();
    }
  });

  await t('module-watch: zero walk() calls when 0 active watches, and remove() cleans stats', () => {
    globalThis.idleCore?._unload?.();
    const { createCore } = require('../src/core/index.js');
    const { createModuleWatch } = require('../src/features/module-watch.js');
    const core = createCore();
    let walks = 0;
    const origWalk = core.walk;
    core.walk = function () { walks++; return origWalk(); };
    const mw = createModuleWatch(core);
    mw._tick();
    mw._tick();
    assert.strictEqual(walks, 0, '0 walks with 0 watches');
    const w = mw.add('overclock mythic');
    mw.toggle(w.id, false);
    mw._tick();
    assert.strictEqual(walks, 0, '0 walks when all watches disabled');
    mw.remove(w.id);
    assert.strictEqual(mw.list().length, 0);
    mw._unload();
    core._unload();
  });

  await t('alerts: 2s title interval starts only when a badge is active and clears when removed', () => {
    const { createAlerts } = require('../src/core/alerts.js');
    const origSetInt = globalThis.setInterval, origClrInt = globalThis.clearInterval;
    const prevDoc = globalThis.document;
    let activeTimers = 0;
    globalThis.document = { title: 'Idle Corp' };
    globalThis.setInterval = () => { activeTimers++; return 999; };
    globalThis.clearInterval = (id) => { if (id) activeTimers = Math.max(0, activeTimers - 1); };
    try {
      const a = createAlerts({ hasDom: true, state: { unloaded: false }, ledgerApi: { add() {} }, realHidden: () => false, getUiShell: () => ({}) });
      assert.strictEqual(activeTimers, 0, 'no interval running when 0 badges');
      a.setBadge('AP', 'stalled');
      assert.strictEqual(activeTimers, 1, 'interval starts on first badge');
      a.setBadge('AP', '');
      assert.strictEqual(activeTimers, 0, 'interval clears when last badge removed');
      a.cleanup();
    } finally {
      globalThis.document = prevDoc;
      globalThis.setInterval = origSetInt;
      globalThis.clearInterval = origClrInt;
    }
  });

  await t('core-plan memOf & buildout boMemOk: cache hits skip JSON.parse, same-tab setItem is visible, boMemOk probes once', async () => {
    const prevLs = globalThis.localStorage;
    let gets = 0, sets = 0, parses = 0;
    const memStore = new Map();
    globalThis.localStorage = {
      getItem: (k) => { gets++; return memStore.has(k) ? memStore.get(k) : null; },
      setItem: (k, v) => { sets++; memStore.set(k, String(v)); },
      removeItem: (k) => memStore.delete(k),
    };
    const { cp } = F.boot(F.stageA(), { modules: ['cp-buildout'] });
    const origParse = JSON.parse;
    try {
      JSON.parse = function (s) { if (typeof s === 'string' && !s.includes('"shelves"')) parses++; return origParse.apply(this, arguments); };
      gets = 0; sets = 0; parses = 0;
      await cp._step();
      const firstSets = sets, firstParses = parses;
      await cp._step();
      await cp._step();
      // Subsequent steps must NOT repeat buildout's chk write-probe or re-parse unchanged mem keys
      assert.strictEqual(sets, firstSets, `expected 0 chk writes after first probe, saw total ${sets} vs first ${firstSets}`);
      assert.strictEqual(parses, firstParses, `expected 0 extra mem JSON.parse calls, saw total ${parses} vs first ${firstParses}`);

      // Same-tab external localStorage mutation must be visible immediately on status()
      assert.strictEqual(cp.status().handedOff, false);
      globalThis.localStorage.setItem('corePlan.v1.mem.handoff', JSON.stringify({ stopped: 12345 }));
      assert.strictEqual(cp.status().handedOff, true);
    } finally {
      JSON.parse = origParse;
      cp._unload();
      globalThis.idleCore?._unload?.();
      globalThis.localStorage = prevLs;
    }
  });

  await t('ui-shell uiLoop + logView.unseen: skips hidden ticks, triggers immediately on visibility restore, caches unseen count', () => {
    const { createUiShell } = require('../src/core/ui-shell.js');
    const prevDoc = globalThis.document;
    const visListeners = [];
    let hidden = false;
    globalThis.document = {
      body: {},
      documentElement: { classList: { toggle() {}, remove() {} } },
      createElement: (tag) => ({ tag, style: {}, classList: { toggle() {}, contains: () => false }, attributes: {}, setAttribute(k, v) { this.attributes[k] = v; }, getAttribute(k) { return this.attributes[k] ?? null; }, addEventListener() {}, append() {}, replaceChildren() {} }),
      addEventListener: (ev, fn) => { if (ev === 'visibilitychange') visListeners.push(fn); },
      removeEventListener: (ev, fn) => { const i = visListeners.indexOf(fn); if (i >= 0) visListeners.splice(i, 1); },
      querySelector: () => null,
    };
    try {
      let listCalls = 0, rev = 1;
      const entries = [{ t: Date.now() + 1000, mod: 'AP', kind: 'fail', text: 'err' }];
      const shell = createUiShell({
        hasDom: true,
        state: { unloaded: false },
        ledgerApi: { rev: () => rev, list: () => { listCalls++; return entries; } },
        realHidden: () => hidden,
      });
      const lv = shell.createLogView();
      assert.strictEqual(lv.unseen(), 1);
      assert.strictEqual(lv.unseen(), 1);
      assert.strictEqual(listCalls, 1, 'unseen() cached while ledger rev unchanged');
      rev = 2;
      assert.strictEqual(lv.unseen(), 1);
      assert.strictEqual(listCalls, 2);

      let runs = 0;
      const lp = shell.uiLoop(() => { runs++; }, { activeMs: 5000, idleMs: 5000, isActive: () => false });
      hidden = true;
      for (const fn of visListeners) fn();
      lp.trigger();
      assert.strictEqual(runs, 0, 'uiLoop.trigger() does not run while tab is hidden');
      hidden = false;
      for (const fn of visListeners) fn();
      assert.strictEqual(runs, 1, 'uiLoop fires immediately when tab becomes visible');
      lp.stop();
      shell.cleanup();
    } finally {
      globalThis.document = prevDoc;
    }
  });

  await t('autopilot scoreCache LRU (<=4000): evicts oldest entry and retains newest entry', () => {
    globalThis.idleCore?._unload?.();
    const { createCore } = require('../src/core/index.js');
    const { createDecide } = require('../src/autopilot/decide.js');
    const { createSnapshot } = require('../src/autopilot/snapshot.js');
    const core = createCore();
    const cfg = { ...core.plans.current().defaults, plan: core.plans.current().id };
    const snap = createSnapshot(core, cfg, { userPaused: new Set(), nowMs: Date.now, getCourierHoldUntil: () => 0, getTablesFor: () => null, poolRecipe: () => 0, poolTake: () => 0 });
    const dec = createDecide(core, cfg, snap, { userPaused: new Set(), billPaused: new Set(), keptPaused: new Set(), boosterLeft: {}, cooldowns: new Map(), coreOwns: () => false, nowMs: Date.now, getLongUnlockUntil: () => 0, farmInfo: () => null, farmCamps: () => 0, usesCourier: () => false, cooling: () => false });
    dec.tables();
    let evalCalls = 0;
    const cat = F.board.catalog;
    const rc = cat.recipes.find((r) => r.name === 'Fell Wood');
    const mkState = (designs) => ({
      groups: [{ building: rc.building, recipe: rc.id, count: 1 }],
      recipe: () => ({ ...rc, name: '__no_floor__', inputs: [{ item: 1, amount: 1 }] }),
      bld: (b) => cat.buildings.find((x) => x.id === b) || { default_kit: [] },
      unlocked: () => true,
      catalog: { items: Object.fromEntries(cat.items.map((i) => [i.id, i])), pieces: {} },
      st: { layouts: {}, designs: { [rc.id]: designs } },
      engine: { evaluateLayout: () => { evalCalls++; return JSON.stringify({ fx: { rate: 1.5 } }); } },
    });
    const designs = {};
    for (let i = 0; i < 4005; i++) designs['d' + i] = { cells: { [Math.floor(i / 500) + ',' + (i % 500)]: { item: 114, rot: 0 } } };
    dec.floorPlans(mkState(designs));
    assert.strictEqual(evalCalls, 4005);
    evalCalls = 0;
    dec.floorPlans(mkState({ d4004: designs.d4004 }));
    assert.strictEqual(evalCalls, 0, 'newest entry retained in 4000-entry LRU');
    dec.floorPlans(mkState({ d0: designs.d0 }));
    assert.strictEqual(evalCalls, 1, 'oldest entry evicted from 4000-entry LRU');
    core._unload();
  });

  await t('closed panels: lab skips summary/decide and autotransfer skips read() when closed', () => {
    const { createLabUi } = require('../src/features/lab/ui.js');
    const { createAutoTransferUi } = require('../src/features/autotransfer/ui.js');
    const prevDoc = globalThis.document, prevObs = globalThis.MutationObserver;
    globalThis.MutationObserver = class { observe() {} disconnect() {} };
    const mkEl = (tag = 'div') => ({
      tag, style: { setProperty() {} }, hidden: false, className: '', title: '', textContent: '', innerHTML: '', isConnected: false,
      classList: { toggle() {}, contains: () => false, add() {}, remove() {} },
      attributes: {}, dataset: {},
      setAttribute(k, v) { this.attributes[k] = v; },
      getAttribute(k) { return this.attributes[k] ?? null; },
      addEventListener() {}, removeEventListener() {}, append() {}, remove() {}, replaceChildren() {},
      querySelector: () => null, querySelectorAll: () => [],
    });
    globalThis.document = {
      body: mkEl('body'), head: mkEl('head'), documentElement: mkEl('html'),
      createElement: (tag) => mkEl(tag),
      addEventListener() {}, removeEventListener() {},
      querySelector: () => null, querySelectorAll: () => [],
    };
    try {
      const { createCore } = require('../src/core/index.js');
      const core = createCore();
      let sumCalls = 0;
      const labUi = createLabUi({
        core, hasDom: true, store: null,
        api: {
          cfg: { mode: 'process', tierMode: 'best', mdReserve: 5000, autoClaim: true, keepLive: true, dryRun: true, list: [] },
          mem: { counts: {}, next: 0 }, state: { running: false, active: false, unloaded: false, sess: { started: 0, claimed: 0 } },
          read: () => ({ st: { groups: {}, building_pool: {} }, catalog: F.board.catalog }),
          save() {}, start() {}, stop() {}, exportCfg: () => ({}), importCfg: () => ({}), resetCfg() {},
          summary: () => { sumCalls++; return { total: 0, busy: 0, rows: [], d: { md: 0, rd: 0, pending: 0, bonus: 0, labs: 0, insight: 0 }, ix: { products: new Map() } }; },
          successInfo: () => ({ text: '', note: '' }), tone: () => '', stateText: () => 'Idle',
        },
      });
      labUi.mountUi();
      labUi.render();
      assert.strictEqual(sumCalls, 0, 'closed lab panel does not call summary/decide');
      labUi.unmountUi();

      let atReads = 0;
      const atUi = createAutoTransferUi({
        core, hasDom: true, store: null,
        jobsApi: {
          jobs: new Map(), conf: { priorityMode: 'plan' }, state: { unloaded: false }, num: (x) => String(x),
          itemOf: () => null, nameOf: () => '', loadOf: () => 1, stockOf: () => 0, regionOpen: () => true, inFlightTo: () => 0,
          read: () => { atReads++; return null; },
          activeRules: () => 'balanced', start() {}, stop() {}, pause() {}, setPriorityPreset() {}, applyPlanRoutes: () => ({ count: 0 }), activeCount: () => 0,
        },
      });
      atUi.mountUi();
      atUi.render();
      assert.strictEqual(atReads, 0, 'closed autotransfer panel does not call read()');
      atUi.unmountUi();
      core._unload();
    } finally {
      globalThis.document = prevDoc;
      globalThis.MutationObserver = prevObs;
    }
  });

  console.log(failed ? '\n' + failed + ' failed' : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
