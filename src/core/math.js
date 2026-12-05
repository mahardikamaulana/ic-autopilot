// ---- CORE MATH (idleCore.coreMath) -----------------------------------------
const M = { camp: 3, sawmill: 2, workshop: 5 };
const MIX = [0.4, 0.3, 0.3];
const RETAIL = 1.52, WALL_CD = 505000, BLD_ACRE = 1200, FIXED_EXTRA = 3 + 5;
const FURNITURE = ['Make Bookshelf', 'Make Table', 'Make Chair'];

export const TYPES = { farm: { base: 41, cd: 1, items: 0 }, camp: { base: 41, cd: 1, items: 0 }, dock: { base: 150, cd: 1, items: 20 * 1.0 }, pasture: { base: 250, cd: 1, items: 30 * 1.0 } };

export const batchCost = (type, owned, k) => {
  const t = TYPES[type];
  let c = 0;
  for (let i = 0; i < k; i++) c += Math.floor(t.base * 100 * (20 + owned + i) / 20) / 100 - t.base / 2 + t.items;
  return c;
};

export function bestBatch(type, owned, income, cycles) {
  const t = TYPES[type], cd = t.cd, cap = 360 * cd, halfBase = t.base / 2;
  let best = null, c = 0;
  for (let k = 1; k <= 200; k++) {
    c += Math.floor(t.base * 100 * (20 + owned + k - 1) / 20) / 100 - halfBase + t.items;
    const batchesH = Math.min(cycles, cap / (k * cd));
    const spendH = batchesH * c;
    if (spendH > income) break;
    const cdH = batchesH * k * cd, perCd = c / (k * cd);
    if (!best || cdH > best.cdH + 1e-9 || (Math.abs(cdH - best.cdH) < 1e-9 && perCd < best.perCd)) best = { k, perCd, cdH, spendH };
  }
  return best ?? { k: 1, perCd: batchCost(type, owned, 1), cdH: 0, spendH: 0 };
}

export function acrePrice(first, n) {
  let p = first;
  for (let i = 0; i < n; i++) p = Math.floor(p * 100 * 41 / 40) / 100;
  return p;
}

const list = (x) => (Array.isArray(x) ? x : Object.values(x ?? {}));
const modelCache = new WeakMap();

export function engineModel(catalog) {
  if (modelCache.has(catalog)) return modelCache.get(catalog);
  const items = Object.fromEntries(list(catalog.items).map((i) => [i.id, i]));
  const recipes = list(catalog.recipes);
  const R = (n) => {
    const r = recipes.find((x) => x.name === n);
    if (!r) throw new Error('recipe not in catalog: ' + n);
    return r;
  };
  const wood = R('Fell Wood'), saw = R('Saw Planks');
  const campWoodH = wood.outputs[0].amount * M.camp * 3600 / (wood.ticks / 2);
  const smPlanksH = saw.outputs[0].amount * M.sawmill * 3600 / (saw.ticks / 2);
  const woodPerPlank = saw.inputs[0].amount / saw.outputs[0].amount;
  const furn = FURNITURE.map((n) => {
    const r = R(n), o = r.outputs[0];
    const unitsH = M.workshop * o.amount * 3600 / (r.ticks / 2);
    return { name: n.replace('Make ', ''), planksH: unitsH * r.inputs[0].amount, unitsH, rev: unitsH * items[o.item].base_value / 100 * RETAIL };
  });
  const perPlank = furn[0].rev / furn[0].planksH;
  const wsPerPlank = MIX.reduce((a, s, i) => a + s / furn[i].planksH, 0);
  const acresOf = (p) => p * woodPerPlank / campWoodH + p / smPlanksH + 2 * (p * wsPerPlank + 2);
  const planksFor = (E) => {
    let lo = 0, hi = 1e6;
    for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (acresOf(mid) > E) hi = mid; else lo = mid; }
    return lo;
  };
  const m = { campWoodH, smPlanksH, woodPerPlank, furn, perPlank, wsPerPlank, acresOf, planksFor };
  modelCache.set(catalog, m);
  return m;
}

const costTo = (base, have, want) => {
  let c = 0;
  for (let n = have; n < want; n++) c += Math.floor(base * 100 * (20 + n) / 20) / 100;
  return c;
};

export function chainFor(planksH, catalog, rates = {}) {
  const m = engineModel(catalog), p = Math.max(0, planksH || 0);
  const campWoodH = rates.campWoodH > 0 ? rates.campWoodH : m.campWoodH, smPlanksH = rates.smPlanksH > 0 ? rates.smPlanksH : m.smPlanksH;
  return { camps: Math.max(0, Math.ceil(p * m.woodPerPlank / campWoodH - 1e-9)), sawmills: Math.max(0, Math.ceil(p / smPlanksH - 1e-9)) };
}

export function landRule(state, catalog, opts = {}) {
  const wallCd = opts.wallCd ?? WALL_CD, batchType = opts.batchType ?? 'farm', div = opts.limitDivisor ?? 3, cap = opts.acreCap ?? 360;
  const m = engineModel(catalog);
  const st = state;
  const cycles = opts.cyclesPerHour ?? st.cyclesPerHour ?? 600;
  const fixed = (st.fixedAcres ?? 0) + (st.fixedExtra ?? FIXED_EXTRA), buffer = st.cdBufferAcres ?? 2;
  const Ecap = opts.planksCap != null ? m.acresOf(Math.max(0, opts.planksCap)) : Infinity;
  let E = Math.min(150, Ecap), rule = null;
  for (let it = 0; it < 40; it++) {
    const planks = m.planksFor(E), income = planks * m.perPlank;
    const b = bestBatch(batchType, 0, income, cycles), tWall = wallCd / (opts.cdPerHour > 0 ? opts.cdPerHour : b.cdH);
    let price = st.acrePrice, last = st.acres;
    const rev = planks * m.perPlank / (E - 4);
    for (let a = st.acres; a < cap; a++) {
      if ((price + BLD_ACRE) / rev <= tWall / div) last = a + 1; else break;
      price = Math.floor(price * 100 * 41 / 40) / 100;
    }
    rule = { planks, income, b, tWall, last };
    const Enew = Math.min(Ecap, Math.max(0, Math.max(last, st.acres) - fixed - buffer));
    if (Math.abs(Enew - E) < 0.5) { E = Enew; break; }
    E = (E + Enew) / 2;
  }
  if (Ecap < Infinity) rule.last = Math.min(rule.last, Math.max(st.acres, Math.ceil(Ecap + fixed + buffer)));
  const acreN = Math.max(rule.last, st.acres);
  const planks = m.planksFor(E);
  const { camps, sawmills: saws } = chainFor(planks, catalog);
  const ws = MIX.map((s, i) => Math.ceil(planks * s / m.furn[i].planksH));
  const wsTotal = ws.reduce((a, b) => a + b) + 2;
  const buildingCost = costTo(41, st.camps, Math.max(st.camps, camps)) + costTo(400, st.sawmills, Math.max(st.sawmills, saws)) + costTo(5000, st.workshops, Math.max(st.workshops, wsTotal));
  let landCost = 0, pr = st.acrePrice;
  for (let a = st.acres; a < acreN; a++) { landCost += pr; pr = Math.floor(pr * 100 * 41 / 40) / 100; }
  return {
    fixedAcres: fixed, bufferAcres: buffer,
    income: rule.income, batch: rule.b.k, perCd: rule.b.perCd, cdPerHour: rule.b.cdH,
    tWall: rule.tWall, limitHours: rule.tWall / div, tWallFrom: opts.cdPerHour > 0 ? 'measured' : 'model',
    lastAcre: rule.last, acresToBuy: Math.max(0, rule.last - st.acres), landCost,
    targetAcres: acreN, engineAcres: E, planksH: planks, camps, sawmills: saws,
    workshops: { bookshelf: ws[0], table: ws[1], chair: ws[2], frameTimber: 1, rivet: 1, total: wsTotal },
    revenueH: planks * m.perPlank, buildingCost,
    need: { camps: Math.max(0, camps - st.camps), sawmills: Math.max(0, saws - st.sawmills), workshops: Math.max(0, wsTotal - st.workshops) },
  };
}
