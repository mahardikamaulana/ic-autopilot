import { createSnapshot } from './snapshot.js';
import { createDecide } from './decide.js';
import { createActions } from './actions.js';
import { createUi } from './ui.js';
import { createRunner } from './runner.js';

export function createEarlyGame(core = globalThis.idleCore) {
  if (!core) throw new Error('the shared core did not load');
  const W = typeof window !== 'undefined' ? window : globalThis;
  const KEY = 'earlyGame.v2';
  const HAS_DOM = typeof document !== 'undefined' && !!document.body;
  const store = (() => { try { return W.localStorage ?? null; } catch { return null; } })();
  const sstore = (() => { try { return W.sessionStorage ?? null; } catch { return null; } })();
  if (W.earlyGame) W.earlyGame._unload?.();

  let saved = {};
  try { saved = JSON.parse(store?.getItem(KEY) || '{}'); } catch {}
  const planOf = (id) => core.plans.get(id);
  const planDefaults = planOf(saved.cfg?.plan).early.defaults;

  const cfg = {
    plan: core.plans.list()[0].id,
    dryRun: false,
    autoResume: true,
    ...planDefaults,
    neverSell: [...planDefaults.neverSell],
    billHours: 1,
    maxActionsPerMin: 20,
    intervalMs: 3000,
    maxIdleMs: 9000,
    stallMinutes: 20,
    liveResume: true,
    jitterMinMs: 150,
    jitterMaxMs: 900,
    timeoutMs: 8000,
  };
  const DEFAULTS = { ...cfg, neverSell: [...cfg.neverSell] };
  const SESSION_ONLY = ['dryRun', 'billHours'];
  const persistable = () => Object.fromEntries(Object.entries(cfg).filter(([k]) => !SESSION_ONLY.includes(k)));
  for (const [k, v] of Object.entries(saved.cfg || {})) if (!SESSION_ONLY.includes(k) && k in cfg) cfg[k] = v === null ? Infinity : v;
  cfg.plan = planOf(cfg.plan).id;

  const userPaused = new Set(saved.userPaused || []);
  const billPaused = new Set(saved.billPaused || []);
  const keptPaused = new Set(saved.keptPaused || []);
  const posted = { ...(saved.posted || {}) };
  const boosterLeft = { ...(saved.boosterLeft || {}) };
  const wasRunning = !!saved.running;
  const postedSeen = new Set();

  let nowMs = () => Date.now();
  const cooldowns = new Map(), successes = new Map(), failures = new Map();
  let courierHoldUntil = 0, courierMisses = 0, longUnlockUntil = 0, farmSeenBusyAt = -Infinity;
  const holds = new Set();
  const lastPaused = new Map();

  const TAB = Math.random().toString(36).slice(2);
  const LOCK_KEY = KEY + '.lock', LIVE_KEY = KEY + '.live';

  const state = {
    running: false,
    active: false,
    inStep: false,
    unloaded: false,
    sleep: core.sleep,
    TAB, LOCK_KEY, LIVE_KEY,
    userPaused, billPaused, keptPaused, posted, boosterLeft,
    cooldowns, successes, failures, holds,
    persistable,
    nowMs: () => nowMs(),
    setNowMs: (fn) => { nowMs = fn; },
    getCourierHoldUntil: () => courierHoldUntil,
    getLongUnlockUntil: () => longUnlockUntil,
    setLongUnlockUntil: (t) => { longUnlockUntil = t; },
    getFarmSeenBusyAt: () => farmSeenBusyAt,
    save: () => {
      try {
        store?.setItem(KEY, JSON.stringify({ cfg: persistable(), userPaused: [...userPaused], billPaused: [...billPaused], keptPaused: [...keptPaused], posted, running: state.running, boosterLeft }));
      } catch {}
    },
    usesCourier: (a) => a.steps.some((st) => st.msg.courier === true || st.msg.type === 'KeepFilling'),
    cooling: (key) => (cooldowns.get(key)?.until ?? 0) > nowMs(),
    prune(now = nowMs(), liveGroupIds = null) {
      for (const [k, c] of cooldowns) if ((c?.until ?? 0) <= now) cooldowns.delete(k);
      if (liveGroupIds) for (const gid of lastPaused.keys()) if (!liveGroupIds.has(gid)) lastPaused.delete(gid);
      const DYN_RE = /^(assign|fill|order|autoship|pause|resume):/;
      for (const m of [successes, failures]) {
        if (m.size <= 500) continue;
        for (const k of m.keys()) {
          if (m.size <= 300) break;
          if (DYN_RE.test(k)) m.delete(k);
        }
      }
    },
    report(key, ok, why = '') {
      if (!key) return;
      if (ok) { cooldowns.delete(key); successes.set(key, (successes.get(key) ?? 0) + 1); return; }
      failures.set(key, (failures.get(key) ?? 0) + 1);
      const c = cooldowns.get(key) ?? { n: 0 };
      c.n++;
      c.until = nowMs() + Math.min(600000, 15000 * 2 ** (c.n - 1));
      c.why = why;
      cooldowns.set(key, c);
    },
    observe(s) {
      const needAll = s.groups.reduce((a, g) => a + s.drawOf(g.building) * g.count, 0);
      const billShort = (!s.autoPower && s.powerHave + s.powerBought < needAll) || s.money < Math.max(s.powerHave, needAll - s.powerBought) * 1000 * 2;
      let changed = false;
      for (const g of s.groups) {
        const prev = lastPaused.get(g.id);
        if (g.paused && prev !== true && !billPaused.has(g.id) && !userPaused.has(g.id)) {
          if (prev === false && billShort && s.drawOf(g.building) > 0) billPaused.add(g.id);
          else userPaused.add(g.id);
          changed = true;
        }
        if (!g.paused) { const d1 = billPaused.delete(g.id), d2 = userPaused.delete(g.id); if (d1 || d2) changed = true; }
        lastPaused.set(g.id, !!g.paused);
      }
      for (const item of s.ordersKnown ? Object.keys(posted) : []) {
        const onBoard = s.myOrders?.some((o) => o.side === 'Buy' && o.item === +item);
        if (onBoard && !postedSeen.has(item)) postedSeen.add(item);
        else if (!onBoard && postedSeen.has(item)) { delete posted[item]; postedSeen.delete(item); changed = true; }
      }
      if (changed) state.save();
    },
    finish(a, ok, stepsDone, s, why = '') {
      if (ok && state.usesCourier(a)) courierMisses = 0;
      if (!ok && state.usesCourier(a) && a.steps[0].msg.type !== 'KeepFilling' && s) {
        const busy = s.courierWaitTicks > 0 || (s.courierReadyAt ?? 0) > (a.meta?.courierReadyAt ?? Infinity);
        if (busy || courierMisses < 2) {
          const knownMs = (s.courierWaitTicks ?? 0) * 500;
          if (knownMs > 0) courierHoldUntil = nowMs() + knownMs + 1000;
          else { courierMisses++; courierHoldUntil = nowMs() + Math.max(10000, 5000 * 2 ** Math.min(courierMisses, 6)); }
          return 'courier';
        }
      }
      state.report(a.key, ok, why);
      const m = a.meta;
      if (!m) return;
      if (a.key.startsWith('post:')) { posted[m.item] = nowMs(); state.save(); return; }
      if (a.key.startsWith('booster:cleanup') && ok) boosterLeft[m.b] = Math.max(0, (boosterLeft[m.b] ?? 0) - m.n);
      state.save();
    },
    resetClock(fn) {
      nowMs = fn; courierHoldUntil = 0; courierMisses = 0;
      cooldowns.clear(); successes.clear(); failures.clear();
      for (const k in boosterLeft) delete boosterLeft[k];
    },
  };

  let D = null, Rn = null;
  const S = createSnapshot(core, cfg, {
    userPaused,
    nowMs: () => nowMs(),
    getCourierHoldUntil: () => courierHoldUntil,
    getTablesFor: () => D?.getTablesFor() ?? null,
    poolRecipe: (s, b) => D.poolRecipe(s, b),
    poolTake: (s, b, n) => D.poolTake(s, b, n),
  });

  state.farmInfo = () => {
    const f = W.cdFarm;
    if (!f) return null;
    return { busy: !!(f.running || f.active), resumable: !!f.resumable, baseline: f.stats?.baselinePool ?? 0, building: f.building ?? S.B.CAMP, units: f.farmUnits ?? null, f };
  };
  state.farmCamps = (s, b = S.B.CAMP) => {
    const fi = state.farmInfo();
    if (!fi || !(fi.busy || fi.resumable)) return 0;
    if (fi.units) return fi.units[b] ?? 0;
    return b === fi.building ? Math.max(0, (s.pool[b] ?? 0) - fi.baseline) : 0;
  };
  state.heldReason = () => {
    if (state.farmInfo()?.busy) { farmSeenBusyAt = nowMs(); return 'CD Farm is running (it demolishes unassigned camps)'; }
    if (holds.size) return `held by ${[...holds].join(', ')}`;
    return '';
  };

  D = createDecide(core, cfg, S, {
    userPaused, billPaused, keptPaused, boosterLeft, cooldowns,
    coreOwns: () => Rn.coreOwns(),
    nowMs: () => nowMs(),
    getLongUnlockUntil: () => longUnlockUntil,
    farmInfo: state.farmInfo,
    farmCamps: state.farmCamps,
    usesCourier: state.usesCourier,
    cooling: state.cooling,
  });
  S.setTablesCallback(D.tables);
  D.tables();

  const A = createActions(core, cfg, S, {
    posted, boosterLeft, successes,
    nowMs: () => nowMs(),
    getCourierHoldUntil: () => courierHoldUntil,
    getFarmSeenBusyAt: () => farmSeenBusyAt,
    farmInfo: state.farmInfo,
    getNames: D.getNames,
    getHomeMade: D.getHomeMade,
    getNeverBuy: D.getNeverBuy,
    getNeverSell: D.getNeverSell,
    getSell: D.getSell,
    getBooster: D.getBooster,
    floorPlans: D.floorPlans,
    floorBlock: D.floorBlock,
    floorReserve: D.floorReserve,
    cellsKey: D.cellsKey,
    nextTech: D.nextTech,
    criticalTargets: D.criticalTargets,
  });
  D.setActions(A);

  const U = createUi(core, cfg, DEFAULTS, state, { W, store, HAS_DOM, S, D, A });
  Rn = createRunner(core, cfg, DEFAULTS, SESSION_ONLY, state, { W, store, sstore, KEY, HAS_DOM, S, D, A, U });
  U.setRunner(Rn);

  if (typeof addEventListener === 'function') addEventListener('pagehide', Rn.dropLock);

  const isLive = () => state.running && !cfg.dryRun;
  const api = {
    start: Rn.start,
    stop: Rn.stop,
    plan: Rn.plan,
    status: Rn.status,
    floors: Rn.floors,
    offline: Rn.offline,
    keepPaused: Rn.keepPaused,
    panel: U.panel,
    read: S.read,
    decide: D.decide,
    cfg,
    hold: Rn.hold,
    release: Rn.release,
    reserve: Rn.reserve,
    tune: Rn.tune,
    exportCfg: Rn.exportCfg,
    importCfg: Rn.importCfg,
    resetCfg: Rn.resetCfg,
    get stalled() { return Rn.stalled; },
    get running() { return state.running; },
    get active() { return state.active; },
    get busy() { return isLive(); },
    get held() { return state.heldReason(); },
    _core: {
      checkGame: Rn.checkGame,
      watchStall: Rn.watchStall,
      stalledNow: () => Rn.stalled,
      resetWatch: Rn.resetWatch,
      snapshot: S.fullSnapshot,
      normalize: S.normalize,
      decide: D.decide,
      checklist: Rn.checklist,
      phaseOf: D.phaseOf,
      planDone: D.planDone,
      mineTarget: D.mineTarget,
      goldTarget: D.goldTarget,
      incomePerMin: S.incomePerMin,
      buildCost: S.buildCost,
      buildSteps: A.buildSteps,
      sellersOf: A.sellersOf,
      priceCents: A.priceCents,
      idMissing: S.idMissing,
      finish: state.finish,
      observe: state.observe,
      userPaused,
      billPaused,
      floorTable: D.floorTable,
      bomOf: D.bomOf,
      transferMsg: A.transferMsg,
      setClock: state.resetClock,
    },
    _unload: () => {
      state.unloaded = true; state.running = false; holds.clear();
      Rn.dropLock(); core.setBadge('AP', ''); core.reserves?.unregister('earlyGame');
      if (typeof removeEventListener === 'function') removeEventListener('pagehide', Rn.dropLock);
      if (HAS_DOM) U.unmountUi();
    },
  };

  W.earlyGame = api;

  core.reserves?.register('earlyGame', {
    reserve: () => (W.earlyGame?.reserve ?? Rn.reserve)(),
    busy: () => (W.earlyGame ? W.earlyGame.busy : isLive()),
    hold: (w) => (W.earlyGame?.hold ?? Rn.hold)(w),
    release: (w) => (W.earlyGame?.release ?? Rn.release)(w),
  });

  if (HAS_DOM) (async () => {
    while (!document.querySelector('.primary-navigation') || !S.read()) {
      if (state.unloaded) return;
      await core.sleep(500);
    }
    U.mountUi();
    console.log('[earlyGame] ready (live by default). Open "Autopilot" in the sidebar, or earlyGame.status() / earlyGame.plan() / earlyGame.start() (live) / earlyGame.start({ dryRun: true })');
    if (W.cdFarm?.running) console.warn('[earlyGame] CD Farm is running; Autopilot waits until it stops.');
    if (wasRunning && cfg.autoResume) {
      while (!S.read()?.wsOpen) { if (state.unloaded) return; await core.sleep(500); }
      await core.sleep(2000);
      if (state.unloaded || state.running) return;
      for (let w = 0; Rn.lockOwner() && Rn.lockOwner() !== TAB; w++) {
        if (w === 33) { core.ledger.add('AP', 'fail', 'not resumed: another tab is running Autopilot'); return; }
        await core.sleep(2000);
        if (state.unloaded || state.running) return;
      }
      cfg.dryRun = false;
      console.log('[earlyGame] resuming the run from before the reload, LIVE');
      Rn.start({ dryRun: false });
    }
  })();

  return api;
}
