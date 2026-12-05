// ---- CD FARM STATE, SNAPSHOT & RATES ---------------------------------------
export const MONEY = 0;
export const CD = 24;
export const RATE_WINDOW_MS = 15 * 60 * 1000;
export const MIN_RATE_CYCLES = 3;

export const DEFAULTS = {
  building: 'auto',
  region: 'auto',
  batch: 10,
  fullBatch: false,
  cycles: Infinity,
  reserveAcres: 0,
  minMoney: 30000,
  budget: 'reserve',
  maxSpendPerMin: Infinity,
  maxSpend: Infinity,
  targetCd: Infinity,
  existingPool: 'keep',
  autoResume: true,
  pace: 'balanced',
  land: 'plan',
  autoStart: true,
  solo: true,
  autoFloor: 0,
  maxTypes: 2,
  cmdsPerMin: 20,
  dryRun: false,
  timeoutMs: 8000,
  reconnectMs: 60000,
  maxReconnects: 3,
};

export const freshStats = () => ({
  cycles: 0, built: 0, spent: 0, refunded: 0,
  cdStart: 0, moneyStart: 0, startedAt: 0, baselinePool: 0, rushCd: 0,
  samples: [], spends: [], last: '', by: '', building: null,
  baseline: {}, types: [], byType: {}, land: 0, acresBought: 0, holding: {},
});

export class ConnError extends Error { }

export const fmtRate = (fmt, x) => (x == null ? '-' : fmt(Math.round(x)));
export const fmtH = (h) => {
  if (h == null) return '-';
  if (h === 0) return 'done';
  const m = Math.round(h * 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
};
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function createCdFarmState({ core, KEY = 'cdFarm.v1' }) {
  const fmt = core.ui.fmt;
  const PL = () => core.planner;
  const BUILDINGS = [
    { id: 0, name: 'Lumber Camp', plural: 'camps', base: 41 },
    { id: 10, name: 'Farm', plural: 'farms', base: 41 },
  ];
  const isBuilding = (v) => v === 'auto' || v === 'cheapest' || BUILDINGS.some((b) => b.id === v);
  let retailId = 38;

  const cfg = { ...DEFAULTS };
  const state = {
    running: false,
    active: false,
    unloaded: false,
    resumable: false,
    stopReason: '',
    phase: 'idle',
    inFlight: null,
    stats: freshStats(),
    restoreCfg: null,
    lastEval: null,
    idleNote: '',
    spendLog: [],
    quarantine: {},
    hist: { at: 0, money: [], cd: [], stock: {}, use: {}, slopes: {}, cum: { net: 0, farmCd: 0, items: {} } },
  };

  const runBuilding = () => ((state.running || state.active || state.resumable) && state.stats.building != null ? state.stats.building : cfg.building);
  const isAuto = () => runBuilding() === 'auto';
  const farmId = () => {
    const b = runBuilding();
    return typeof b === 'number' ? b : b === 'cheapest' ? cheaperId() : BUILDINGS[0].id;
  };
  const bld = () => BUILDINGS.find((b) => b.id === farmId()) ?? BUILDINGS[0];
  const unitRefund = () => bld().base / 2;
  const netSpend = () => state.stats.spent - state.stats.refunded;
  const perCd = () => { const netCd = state.stats.built - (state.stats.rushCd ?? 0); return netCd > 0 ? (netSpend() / netCd).toFixed(2) : '-'; };

  function cheaperId() {
    const { st, catalog } = core.walk();
    if (!st || !catalog) return BUILDINGS[0].id;
    const own = PL().ownedAll({ st, catalog });
    return [...BUILDINGS].sort((a, b) => a.base * (20 + (own[a.id] ?? 0)) - b.base * (20 + (own[b.id] ?? 0)))[0].id;
  }

  function region(st, catalog) {
    if (state.running || state.active || state.resumable) return state.stats.region ?? 0;
    if (!st) ({ st, catalog } = core.walk());
    return st && catalog ? PL().pickRegion({ st, catalog, choice: cfg.region }) : 0;
  }
  const pickRegionNow = () => { const { st, catalog } = core.walk(true); return st && catalog ? PL().pickRegion({ st, catalog, choice: cfg.region }) : 0; };

  const synced = new WeakSet();
  function syncIds(catalog) {
    if (synced.has(catalog)) return;
    synced.add(catalog);
    const byName = (n) => (catalog.buildings ?? []).find((b) => b.name === n);
    for (const b of BUILDINGS) { const x = byName(b.name); if (x) { b.id = x.id; b.base = x.cost / 100; } }
    retailId = byName('Retail Store')?.id ?? retailId;
  }

  const replacer = (_k, v) => (v === Infinity ? 'Infinity' : v);
  const reviver = (_k, v) => (v === 'Infinity' ? Infinity : v);
  let saveTimer = 0;
  function flushSave() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
    if (state.unloaded) return;
    const now = Date.now();
    for (const [b, t] of Object.entries(state.quarantine)) if (!(t > now)) delete state.quarantine[b];
    try { localStorage.setItem(KEY, JSON.stringify({ cfg, stats: state.stats, running: state.running, inFlight: state.inFlight, stopReason: state.stopReason, restoreCfg: state.restoreCfg, quarantine: state.quarantine, measure: core.measure?.save() }, replacer)); } catch { }
  }
  function save(immediate = false) {
    if (state.unloaded) return;
    if (immediate) return flushSave();
    if (!saveTimer) saveTimer = setTimeout(flushSave, 1500);
  }
  function load() {
    try { const s = localStorage.getItem(KEY); return s ? JSON.parse(s, reviver) : null; } catch { return null; }
  }

  function campCost(owned, n) {
    let c = 0;
    const base = bld().base;
    for (let i = 0; i < n; i++) c += base * (20 + owned + i) / 20;
    return c;
  }

  const baseFloor = (scale, moneyStart) => PL().manualFloor({ minMoney: cfg.minMoney, isDefault: scale, moneyStart });
  const moneyFloor = () => { const f = baseFloor(!!state.stats.scaleFloor, state.stats.moneyStart); return cfg.budget === 'income' ? Math.max(f, state.stats.moneyStart) : f; };

  function read(fresh = false) {
    const { ws, st, catalog } = core.walk(fresh);
    if (!st || !catalog) return null;
    syncIds(catalog);
    const R = region(st, catalog);
    const id = farmId();
    const unassignedCamps = st.building_pool?.[R]?.[id] ?? 0;
    const q = PL().queued({ st, catalog, region: R });
    const ra = PL().regionAcres({ st, catalog, region: R });
    let campsInGroups = 0;
    for (const g of Object.values(st.groups)) if (g.building === id) campsInGroups += g.count;

    const acresOwned = ra.owned, acresUsed = ra.used, freeAcres = ra.free;
    const money = (st.items?.[MONEY] ?? 0) / 100;
    const ownedCamps = PL().ownedAll({ st, catalog })[id] ?? 0;
    const usableAcres = Math.max(0, freeAcres - cfg.reserveAcres);
    const f0 = baseFloor(cfg.minMoney === DEFAULTS.minMoney, money);
    const floor = !(state.running || state.active || state.resumable) ? (cfg.budget === 'income' ? Math.max(f0, money) : f0) : moneyFloor();

    let affordable = 0;
    while (affordable < cfg.batch && money - campCost(ownedCamps, affordable + 1) >= floor) affordable++;
    const nextBatch = Math.min(cfg.batch, usableAcres, affordable);
    const sec = PL().secsOf(catalog, id);

    return {
      money, cd: st.items?.[CD] ?? 0, region: R,
      unassignedCamps, campsInGroups, ownedCamps,
      acresOwned, acresUsed, freeAcres, usableAcres, moneyFloor: floor,
      nextBatch, nextBatchCost: campCost(ownedCamps, nextBatch),
      buildSec: sec.build, demolishSec: sec.demolish, queue: { build: q.build, demolish: q.demolish }, acresComing: q.demolishAcres,
      mutTick: st.ssi?.last_user_mutation_tick ?? 0,
      wsOpen: ws?.readyState === 1, ws,
    };
  }
  function mustRead(fresh = false) {
    const r = read(fresh);
    if (!r) throw new ConnError('game state not found');
    return r;
  }

  function readPool(fresh = false) {
    const { ws, st, catalog } = core.walk(fresh);
    if (!st) return null;
    const R = region(st, catalog);
    return {
      ws, wsOpen: ws?.readyState === 1, pool: { ...(st.building_pool?.[R] ?? {}) }, money: st.items?.[MONEY] ?? 0, cd: st.items?.[CD] ?? 0,
      landBought: st.land_bought?.[R] ?? 0, mutTick: st.ssi?.last_user_mutation_tick ?? 0,
    };
  }

  function readAuto(fresh = false) {
    const { ws, st, catalog, deals } = core.walk(fresh);
    if (!st || !catalog || !PL()) return null;
    syncIds(catalog);
    const R = region(st, catalog);
    const cat = PL().normalize(catalog);
    const pool = { ...(st.building_pool?.[R] ?? {}) };
    const owned = PL().ownedAll({ st, catalog: cat }), activeInputs = new Set(), recipes = [];
    for (const g of Object.values(st.groups ?? {})) {
      if ((g.region ?? 0) !== R || g.paused) continue;
      recipes.push(g.recipe);
      for (const i of cat.recipes[g.recipe]?.inputs ?? []) activeInputs.add(i.item);
    }
    const q = PL().queued({ st, catalog: cat, region: R });
    const ra = PL().regionAcres({ st, catalog: cat, region: R });
    const bids = {};
    for (const d of deals ?? []) if (d.region === R && d.side === 'Sell' && d.amount > 0) (bids[d.item] ||= []).push({ price: d.price / d.amount, amount: d.amount });
    const unlocked = st.unlocked_buildings ?? [];
    const landBought = st.land_bought?.[R] ?? 0;
    return {
      ws, wsOpen: ws?.readyState === 1, cat, region: R, pool, owned, running: activeInputs, recipes, bids, unlocked, landBought, acresOwned: ra.owned, acresUsed: ra.used, queue: { build: q.build, demolish: q.demolish },
      freeAcres: ra.free, stock: st.stock?.[R] ?? {},
      money: st.items?.[MONEY] ?? 0, cd: st.items?.[CD] ?? 0, retail: unlocked.includes(retailId) || (owned[retailId] ?? 0) > 0,
      nextTech: cfg.solo ? PL().nextLockedTech({ catalog, unlocked, research: st.research, queue: st.research_queue ?? [] }) : null,
      mutTick: st.ssi?.last_user_mutation_tick ?? 0,
    };
  }

  function sample(now = Date.now()) {
    const net = netSpend(), prev = state.stats.netLogged ?? 0;
    if (net !== prev) state.spendLog.push({ t: now, amount: net - prev });
    state.stats.netLogged = net;
    state.spendLog = state.spendLog.filter((s) => now - s.t <= 3600000);
    state.stats.samples.push({ t: now, cycles: state.stats.cycles, built: state.stats.built, net });
    state.stats.samples = state.stats.samples.filter((s) => now - s.t <= RATE_WINDOW_MS);
  }

  function rates(r = read(), now = Date.now()) {
    const s = state.stats.samples.filter((x) => now - x.t <= RATE_WINDOW_MS);
    let cdh15 = null, spendh15 = null, cyclesh15 = null;
    if (s.length >= 2) {
      const a = s[0], b = s[s.length - 1];
      const h = (b.t - a.t) / 3.6e6;
      if (h > 0 && b.cycles - a.cycles >= MIN_RATE_CYCLES) {
        cdh15 = (b.built - a.built) / h;
        spendh15 = (b.net - a.net) / h;
        cyclesh15 = (b.cycles - a.cycles) / h;
      }
    }
    const hAll = state.stats.startedAt ? (now - state.stats.startedAt) / 3.6e6 : 0;
    const cdhAll = hAll > 0 && state.stats.cycles >= MIN_RATE_CYCLES ? state.stats.built / hAll : null;
    const target = Number.isFinite(cfg.targetCd) ? cfg.targetCd : 20000;
    const rate = cdh15 ?? cdhAll;

    let reachableCd = null, capped = false;
    if (r && !isAuto()) {
      const per = (campCost(r.ownedCamps, cfg.batch) - cfg.batch * unitRefund()) / cfg.batch;
      reachableCd = r.cd + Math.max(0, Math.floor((r.money - r.moneyFloor) / per));
      capped = cfg.budget === 'reserve' && reachableCd < target;
    }
    const goal = capped ? reachableCd : target;
    const etaH = r && rate > 0 ? Math.max(0, goal - r.cd) / rate : null;
    const spendH = state.spendLog.filter((x) => now - x.t <= 3600000).reduce((a, x) => a + x.amount, 0);
    return { cdh15, spendh15, cyclesh15, spendH, cdhAll, target, etaH, reachableCd, capped };
  }

  function etaText(rt) {
    if (rt.capped) return `cash runs out at ~${fmt(rt.reachableCd)} CD${rt.etaH != null ? ` (${fmtH(rt.etaH)})` : ''}`;
    return rt.etaH == null ? 'after 3 cycles' : fmtH(rt.etaH);
  }

  function status() {
    const r = read();
    if (!r) return console.error('[cdFarm] game state not found');
    const rt = rates(r);
    console.table({
      Money: `$${fmt(r.money)} (floor $${fmt(r.moneyFloor)}, ${cfg.budget})`,
      CD: `${fmt(r.cd)}${state.stats.built ? ` (+${state.stats.built} farmed)` : ''}`,
      [`Unassigned ${bld().plural}`]: `${r.unassignedCamps} (baseline ${state.stats.baselinePool})`,
      [`${cap(bld().plural)} in groups`]: r.campsInGroups,
      Acres: `${r.acresUsed} / ${r.acresOwned} (${r.freeAcres} free)`,
      'Next batch': `${r.nextBatch} ${bld().plural}, $${fmt(r.nextBatchCost)}`,
      Cycles: state.stats.cycles,
      'Net $/CD': perCd(),
      'CD/h (15m / run)': `${fmtRate(fmt, rt.cdh15)} / ${fmtRate(fmt, rt.cdhAll)}`,
      'Spend/h (15m)': rt.spendh15 == null ? '-' : `$${fmt(Math.round(rt.spendh15))}`,
      [`ETA to ${fmt(rt.target)} CD`]: etaText(rt),
      State: state.running ? state.phase : (state.resumable ? 'interrupted (resume available)' : (state.stopReason || 'idle')),
    });
  }

  return {
    BUILDINGS, isBuilding, cfg, state,
    runBuilding, isAuto, farmId, bld, unitRefund, netSpend, perCd, cheaperId, region, pickRegionNow,
    save, flushSave, load, campCost, read, mustRead, readPool, readAuto, sample, rates, etaText, status,
  };
}
