// ---- saved floor designs and power/courier helpers shared across modules ----
import { fleetCells } from './modules.js';
import {
  courierCargoBonus,
  courierTurnaroundCut,
  fleetFuelBonus,
  fleetSpeedBonus,
  batteryStorageMult,
} from './hq.js';

export const floorDesigns = Object.freeze({
  workshopV1: '0,0:114:0 0,1:114:0 0,2:114:0 0,3:114:0 0,4:114:0 10,1:123:0 10,2:116:2 10,4:123:0 11,0:123:0 11,1:126:0 11,4:123:0 12,0:123:0 12,1:123:0 12,4:123:0 13,0:123:0 13,1:126:0 13,2:123:1 13,3:123:2 13,4:123:0 14,0:123:0 14,1:123:1 14,2:123:0 14,4:123:0 15,0:116:0 15,2:116:0 15,4:123:0 16,4:123:0 17,4:123:0 2,0:123:0 2,1:123:0 2,2:123:0 2,3:123:0 2,4:123:0 3,0:123:0 3,1:123:1 3,2:127:0 3,3:123:3 3,4:123:0 4,0:116:0 4,2:123:0 4,3:116:0 5,2:123:0 6,2:123:0 7,0:123:0 7,1:123:0 7,2:123:3 7,3:123:0 8,0:123:1 8,1:128:0 8,2:123:1 8,3:127:1 8,4:123:0 9,1:123:0 9,3:123:1 9,4:127:0',
  rivetX3: '0,0:123:0 0,1:123:1 0,2:123:1 0,3:123:1 0,4:123:0 1,0:123:0 1,4:123:0 10,1:123:0 10,2:123:0 10,4:123:0 11,1:123:0 11,2:123:0 11,4:123:0 12,1:123:0 12,2:116:0 12,4:123:0 13,1:123:0 13,4:123:0 14,1:123:0 14,4:123:0 15,0:116:0 15,2:123:0 15,3:116:0 16,2:123:0 17,2:123:0 2,0:126:0 2,1:123:1 2,2:126:1 2,3:123:0 2,4:123:0 3,0:123:0 3,2:123:0 3,3:114:0 3,4:123:0 4,0:114:0 4,2:114:0 4,4:123:0 5,3:123:0 5,4:123:0 6,0:123:0 6,2:123:0 6,3:127:0 6,4:123:3 7,0:123:1 7,1:123:1 7,2:127:0 7,3:123:3 8,2:123:0 9,1:123:0 9,2:126:0 9,3:123:1 9,4:123:0',
  mineX3: '0,0:121:0 0,1:121:0 1,0:123:0 1,1:123:0 2,0:127:0 2,1:123:3 3,0:123:0 4,0:123:0 4,1:121:0',
  sawX2: '0,0:123:1 0,1:123:0 1,0:123:0 1,1:126:0 2,0:123:0 2,1:123:0 3,0:114:0 3,1:114:0 5,0:123:0 5,1:123:0',
  smeltX3: '0,0:123:1 0,1:127:1 0,2:123:1 0,3:123:0 1,0:113:0 1,2:123:3 1,3:126:0 2,3:123:0 3,0:123:0 3,2:123:0 3,3:126:0 4,0:123:0 4,1:113:0 4,3:123:0 5,0:123:0 5,3:123:0 6,0:123:0 6,1:123:0 6,2:113:0 7,0:123:0 7,1:123:0 8,0:123:0 8,1:123:0 8,2:123:0 9,0:114:0 9,1:114:0 9,2:114:0',
  kilnX3: '0,0:123:1 0,1:127:1 0,2:123:1 0,3:123:0 1,0:113:0 1,2:123:3 1,3:126:0 2,3:123:0 3,0:123:0 3,2:123:0 3,3:126:0 4,0:123:0 4,1:113:0 4,3:123:0 5,0:123:0 5,3:123:0 6,0:123:0 6,1:123:0 6,2:113:0 7,0:123:0 7,1:123:0',
  powerX2: '0,0:113:0 0,2:113:0 2,0:123:0 2,2:123:0 3,0:123:0 3,2:123:0 4,0:123:0 4,2:123:0 5,0:123:0 5,2:123:0 6,0:123:0 6,2:123:0 7,0:120:0 7,2:120:0',
});

export const POWER_EVENT_TICKS = 14400;
const POWER_DAY = 28800, POWER_DAYLIGHT = 21600, POWER_NIGHT_PCT = 25, POWER_BILL_TICKS = 1200;
const INTANGIBLE_ITEMS = new Set([0, 24, 25, 26, 106, 107, 108, 109, 110, 111, 135]);
const powerIdx = new WeakMap();

export function bought(util, region, st, contracts, endBy = 0) {
  const corp = st?.ssi?.corp_id;
  let n = 0;
  for (const c of contracts ?? []) {
    if (c.utility !== util || c.region !== region || c.state !== 'Active' || c.buyer !== corp) continue;
    if (endBy > 0 && c.started_at != null && c.duration != null && c.started_at + c.duration <= endBy) continue;
    n += (c.amount ?? 0) - Math.max(0, Math.min(Math.max(c.drawn ?? 0, 0), c.amount ?? 0) - Math.max(c.delivered ?? 0, 0));
  }
  return n;
}

export const COURIER_MAX_LEVEL = 8;
export const FUEL_ITEM = 60;
export const FLEET_SLOTS = 2;
export const FLEET_REFINER_CAP = 50;

export function courierTurnaroundTicks(st, projectCut = 0) {
  const lv = Math.max(0, Number(st?.courier_levels?.turnaround) || 0);
  return Math.max(4, 20 - lv * 2 - courierTurnaroundCut(st)) - projectCut;
}

export function courierUpgradeFuelCost(level) {
  let c = 150;
  for (let i = 0; i < Math.max(0, level); i++) c = Math.floor(c * 3 / 2);
  return c;
}

export function fleetFuelCut(st) {
  const defs = st?.module_defs ?? {};
  let sum = fleetFuelBonus(st);
  for (const [, id] of fleetCells(st)) {
    const d = defs[id] ?? defs[String(id)];
    if (d && d.kind === 62) sum += Math.max(0, -(d.inputs_bonus ?? 0));
  }
  return Math.min(FLEET_REFINER_CAP, sum);
}

export function fleetSpeed(st) {
  const defs = st?.module_defs ?? {};
  let s = Math.min(Math.max(0, Number(st?.fleet_speed) || 0), 4) * 25 + fleetSpeedBonus(st);
  for (const [, id] of fleetCells(st)) {
    const d = defs[id] ?? defs[String(id)];
    if (d && d.kind === 61) s += Math.max(0, 15 - (d.ticks_bonus ?? 0));
  }
  return s;
}

export function createPowerHelpers({ walk, nowTick, W }) {
  const courierCU = (st = walk().st) => Math.min(50000, 10000 + Math.max(0, Number(st?.courier_levels?.capacity) || 0) * 5000 + courierCargoBonus(st));

  const priceMultMemo = new WeakMap();
  function powerPriceMult(engine = walk().engine, tick = nowTick()) {
    if (!(tick > 0) || typeof engine?.worldEventAt !== 'function') return 1;
    let tc = priceMultMemo.get(engine);
    if (tc?.has(tick)) return tc.get(tick);
    try {
      const ev = JSON.parse(engine.worldEventAt(tick));
      const v = ev?.outage && Number.isFinite(ev.percent) ? Math.max(0, (100 + ev.percent) / 100) : 1;
      if (!tc) priceMultMemo.set(engine, tc = new Map());
      else if (tc.size >= 64) tc.clear();
      tc.set(tick, v);
      return v;
    } catch { return 1; }
  }

  let powerEventMemo = { key: -1 };
  function powerEvent(engine = walk().engine, tick = nowTick(), ahead = 86400) {
    if (!(tick > 0) || typeof engine?.worldEventAt !== 'function') return null;
    const key = Math.floor(tick / 1200), mm = powerEventMemo;
    if (mm.key === key && mm.engine === engine && mm.ahead === ahead && !(mm.v && mm.v.end <= tick)) return mm.v;
    let v = null;
    try {
      for (let t = tick; t <= tick + ahead && !v; t += 1200) {
        const ev = JSON.parse(engine.worldEventAt(t));
        if (!ev?.outage || !Number.isFinite(ev.percent)) continue;
        const end = Number.isFinite(ev.ends_at) ? ev.ends_at : t + POWER_EVENT_TICKS;
        if (end > tick) v = { mult: Math.max(0, (100 + ev.percent) / 100), title: ev.title ?? null, start: end - POWER_EVENT_TICKS, end };
      }
    } catch { v = null; }
    powerEventMemo = { key, engine, ahead, v };
    return v;
  }

  function powerMeasure(util, region, st, catalog, tick, contracts, flows = [], ev = null, leadMin = 30) {
    const R = String(region);
    let ix = powerIdx.get(catalog);
    if (!ix) {
      const b = new Map(Object.values(catalog.buildings ?? {}).map((x) => [x.id, x]));
      const r = new Map(Object.values(catalog.recipes ?? {}).map((x) => [x.id, x]));
      const storageBlds = [];
      for (const x of b.values()) if (x.storage) storageBlds.push(x);
      powerIdx.set(catalog, ix = { b, r, storageBlds });
    }
    const bOf = ix.b, rOf = ix.r;
    const have = st.subscriptions?.[R]?.[util] ?? 0;
    const groups = Object.values(st.groups ?? {}).filter((g) => (g.region ?? 0) === region);
    const noRows = !groups.some((g) => g.work != null);
    const stockOf = (item) => (INTANGIBLE_ITEMS.has(item) ? (st.items?.[item] ?? 0) : (st.stock?.[R]?.[item] ?? 0));
    const diurnal = (p) => (((tick % POWER_DAY) + POWER_DAY) % POWER_DAY < POWER_DAYLIGHT ? p : Math.floor(p * POWER_NIGHT_PCT / 100));
    const hasWork = (g) => (g.work ?? []).some((w) => (w.runs ?? 1) > 0);
    let load = 0, gen = 0, base = 0;
    const groupCounts = {};
    const dp = (g) => (W.autoModules?.drawsPct?.(g) ?? 100) / 100;
    for (const g of groups) {
      groupCounts[g.building] = (groupCounts[g.building] ?? 0) + g.count;
      const work = g.work ?? [], bd = bOf.get(g.building), draw = (bd?.draws?.[util] ?? 0) * g.count * dp(g);
      if (bd?.baseload && !g.paused) { load += draw; base += draw; }
      else if (hasWork(g) || (noRows && !g.paused)) load += draw;
      for (const w of work) {
        const rc = rOf.get(w.recipe);
        if (!rc) continue;
        load += (rc.draws?.[util] ?? 0) * w.runs;
        const p = (rc.generates?.[util] ?? 0) * w.runs;
        gen += rc.diurnal ? diurnal(p) : p;
      }
    }
    const pool = st.building_pool?.[R] ?? {};
    let dischargeCap = 0, chargeCap = 0, storeMax = 0;
    for (const b of ix.storageBlds) {
      const s = b.storage[util], n = s ? (pool[b.id] ?? 0) + (groupCounts[b.id] ?? 0) : 0;
      if (n) { dischargeCap += (s.discharge_limit ?? 0) * n; chargeCap += (s.charge_limit ?? 0) * n; storeMax += (s.max ?? 0) * n; }
    }
    if (util === 'power' && storeMax > 0) storeMax = Math.floor(storeMax * batteryStorageMult(st, catalog));
    const stored = st.stored?.[R]?.[util] ?? 0, toBill = tick > 0 ? POWER_BILL_TICKS - (tick % POWER_BILL_TICKS) : 0;
    const mode = util === 'power' && dischargeCap + chargeCap > 0 ? ev?.mode ?? null : null;
    const toUse = mode === 'dear' && ev.end > tick ? ev.end - tick : toBill;
    const discharge = mode === 'pre' || mode === 'cheap' ? 0 : Math.min(dischargeCap, stored, toUse ? stored / toUse : stored);
    const charge = mode === 'cheap' ? Math.min(chargeCap, Math.max(0, storeMax - stored)) : 0;
    const lines = util === 'power' && Array.isArray(flows) ? flows : [];
    const lineIn = lines.filter((f) => f.to === region).reduce((a, f) => a + (Number(f.delivered) || 0), 0);
    const lineOut = lines.filter((f) => f.from === region && f.delivered > 0).reduce((a, f) => a + (Number(f.sent) || 0), 0);
    const corp = st.ssi?.corp_id;
    const importedNow = bought(util, region, st, contracts);
    const imported = tick > 0 ? bought(util, region, st, contracts, tick + leadMin * 120) : importedNow;
    const sold = (contracts ?? []).filter((c) => c.utility === util && c.region === region && c.state === 'Active' && c.seller === corp).reduce((a, c) => a + (c.amount ?? 0), 0);
    const free = Math.max(0, have + gen + discharge + imported + lineIn - load - sold - lineOut);
    let waiting = 0, unequipped = 0, starved = 0;
    for (const g of groups) {
      if (noRows || g.paused || hasWork(g) || bOf.get(g.building)?.baseload) continue;
      const rc = (g.recipe != null && (st.recipes?.[String(g.recipe)] ?? rOf.get(g.recipe))) || null;
      if (!rc) continue;
      const draw = (bOf.get(g.building)?.draws?.[util] ?? 0) * g.count * dp(g)
        + (rc.draws?.[util] ?? 0) * g.count * (st.layouts?.[String(g.recipe)]?.fx?.rate ?? 1);
      if (!(draw > 0) || draw <= free) continue;
      if (g.equipped === 0) { unequipped += draw; continue; }
      if (!(rc.inputs ?? []).every((i) => stockOf(i.item) >= i.amount)) { starved += draw; continue; }
      waiting += draw;
    }
    const need = load + sold + lineOut + waiting + charge - gen - discharge - imported - lineIn;
    return { util, region, have, load, base, free, sold, gen, discharge, charge, mode, imported, ending: importedNow - imported, lineIn, lineOut, waiting, unequipped, starved, need };
  }

  return {
    courierCU, courierTurnaroundTicks, courierUpgradeFuelCost, fleetFuelCut, fleetSpeed,
    powerPriceMult, powerEvent, bought, powerMeasure,
  };
}
