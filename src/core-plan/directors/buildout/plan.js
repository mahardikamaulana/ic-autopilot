export const REGION = 0;
export const ACRE_CAP = 360;
export const HOUR = 3600000;

export const runsH = (r, rate) => (r ? rate * 3600 / (r.ticks / 2) : 0);
export const recipeOf = (C, name) => Object.values(C.recipes).find((r) => r.name === name) ?? null;
export const itemOf = (C, name) => Object.values(C.items).find((i) => i.name === name) ?? null;
export const amt = (list, item) => (list ?? []).filter((x) => x.item === item).reduce((a, x) => a + x.amount, 0);

export function allocate(frac, n) {
  const keys = Object.keys(frac), sum = keys.reduce((a, k) => a + frac[k], 0);
  const out = {};
  if (!(sum > 0) || n <= 0) { for (const k of keys) out[k] = 0; return out; }
  const raw = keys.map((k) => ({ k, x: frac[k] * n / sum }));
  for (const r of raw) out[r.k] = Math.floor(r.x);
  let left = n - raw.reduce((a, r) => a + out[r.k], 0);
  for (const r of [...raw].sort((a, b) => (b.x - Math.floor(b.x)) - (a.x - Math.floor(a.x)) || b.x - a.x)) {
    if (left <= 0) break;
    out[r.k]++;
    left--;
  }
  return out;
}

export function createBuildoutPlan(cp, core, cfg) {
  const PC = core.plans.current().core;
  const PD = PC.directors.buildout, T = PD.tables;
  const FURN = T.furniture;
  const MIX = T.mix;
  const FLOOR = T.floor;
  const ENGINE = T.engine;
  const BENCH_FLOOR = T.bench.floor, BENCH_HOURS = T.bench.hours;
  const BLOCK_SHARE = T.block.share, BLOCK_HOURLY = T.block.hourly;
  const MAX_SHELVES = PC.maxShelves;
  const DEFAULTS = core.plans.copy(PD.defaults);

  const conversionStage = (v) => v.unlocked('Assembly Plant');
  const acreCapCents = (v) => (cfg.heartlandLandCap && Object.values(v.st.charters ?? {}).some((x) => x > 0) ? cp._expand?.regionAcreCents?.(v) ?? Infinity : Infinity);
  const modCount = (g) => Object.values(g.modules ?? {}).filter((m) => (m != null && typeof m === 'object' ? m.id : m) != null).length;

  /** @returns {any} */
  function furnitureSplit(board, planksH, catalog) {
    const C = catalog?.byId ? catalog : cp._names(catalog).C;
    const shelf = board?.shelves?.[REGION] ?? board?.shelves?.[String(REGION)] ?? null;
    const rows = FURN.map(([k, item, rec]) => {
      const r = recipeOf(C, rec), it = itemOf(C, item);
      if (!r || !it) throw new Error('furnitureSplit: ' + rec + ' / ' + item + ' not in the catalog');
      const ppu = amt(r.inputs, itemOf(C, 'Planks')?.id) / (r.outputs[0]?.amount || 1);
      const unitsH = (r.outputs[0]?.amount ?? 1) * runsH(r, FLOOR.Workshop);
      return { k, appetite: Math.max(0, +(shelf?.[it.id]?.appetite ?? 0) || 0), ppu, planksPerWs: unitsH * ppu };
    });
    const fromBoard = rows.some((r) => r.appetite > 0);
    const w = Object.fromEntries(rows.map((r) => [r.k, fromBoard ? r.appetite * r.ppu : MIX[r.k]]));
    const ws = Object.values(w).reduce((a, x) => a + x, 0);
    const shares = Object.fromEntries(rows.map((r) => [r.k, w[r.k] / ws]));
    const frac = Object.fromEntries(rows.map((r) => [r.k, Math.max(0, planksH || 0) * shares[r.k] / r.planksPerWs]));
    const total = Math.round(Object.values(frac).reduce((a, x) => a + x, 0));
    const counts = allocate(frac, total);
    const perWs = Object.fromEntries(rows.map((r) => [r.k, r.planksPerWs]));
    const unitFrac = Object.fromEntries(rows.map((r) => [r.k, shares[r.k] / r.planksPerWs]));
    return { source: fromBoard ? 'board' : 'default 40/30/30', shares, frac, ...counts, total, planksPerWs: perWs, alloc: (n) => allocate(unitFrac, n) };
  }

  function engine(v, ctx) {
    const C = v.C, st = v.st;
    const id = { camp: v.idB('Lumber Camp'), saw: v.idB('Sawmill'), ws: v.idB('Workshop'), farm: v.idB('Farm'), kiln: v.idB('Kiln') };
    const rec = (n) => recipeOf(C, n);
    const R = Object.fromEntries([...Object.entries(T.recipes), ...FURN.map(([k, , r]) => [k, r])].map(([k, n]) => [k, rec(n)]));
    const missing = [...Object.entries(id).filter(([, x]) => x == null).map(([k]) => 'building ' + k), ...Object.entries(R).filter(([, x]) => !x).map(([k]) => 'recipe ' + k)];
    if (missing.length) return { missing };
    const units = ctx.boFarmUnits ?? {};
    const ownPool = (b) => Math.max(0, (v.pool[b] ?? 0) - (units[b] ?? 0));
    const layout = (r) => st.layouts?.[r.id] ?? null;
    const rateNow = (r) => layout(r)?.fx?.rate ?? 1;
    const ratePlan = (r, b) => Math.max(rateNow(r), FLOOR[b] ?? 1);
    const planksId = v.idI('Planks'), woodId = v.idI('Wood');
    const groupsOf = (b, r) => v.groups.filter((g) => g.building === b && (r === undefined || g.recipe === (r?.id ?? r)));
    const sum = (gs) => gs.reduce((a, g) => a + g.count, 0);
    const furnKeys = FURN.map(([k]) => k);
    const wsGroups = groupsOf(id.ws);
    const furnNow = Object.fromEntries(furnKeys.map((k) => [k, sum(wsGroups.filter((g) => g.recipe === R[k].id))]));
    const furnRun = Object.fromEntries(furnKeys.map((k) => [k, sum(wsGroups.filter((g) => g.recipe === R[k].id && !g.paused))]));
    const ftNow = sum(wsGroups.filter((g) => g.recipe === R.ft.id));
    const planksPerSaw = (R.planks.outputs[0]?.amount ?? 1) * runsH(R.planks, rateNow(R.planks));
    const woodPerSaw = amt(R.planks.inputs, woodId) * runsH(R.planks, ratePlan(R.planks, 'Sawmill'));
    const woodPerCamp = (R.wood.outputs[0]?.amount ?? 1) * runsH(R.wood, rateNow(R.wood));
    const wsPlanksH = (r) => amt(r.inputs, planksId) * runsH(r, ratePlan(r, 'Workshop'));
    const live = (g) => !g.paused && g.count > 0;
    const ftHeld = new Set(ctx.mem?.('buildout')?.get?.()?.ftMine ?? []);
    const real = (g) => st.recipes?.[g.process] ?? C.recipes[g.recipe] ?? null;
    const perG = (gs, f) => gs.filter(live).reduce((a, g) => { const r = real(g); return a + (r ? g.count * f(r) : 0); }, 0);
    const planksSupply = perG(groupsOf(id.saw, R.planks), (r) => amt(r.outputs, planksId) * runsH(r, rateNow(r)));
    const runPlanksH = (r) => (layout(r) ? amt(r.inputs, planksId) * runsH(r, rateNow(r)) : wsPlanksH(r));
    const planksDemand = wsGroups.filter((g) => live(g) || (ftHeld.has(g.id) && g.count > 0)).reduce((a, g) => a + g.count * (real(g) ? runPlanksH(real(g)) : 0), 0);
    const planksLive = wsGroups.filter(live).reduce((a, g) => a + g.count * (real(g) ? runPlanksH(real(g)) : 0), 0);
    const woodSupply = perG(groupsOf(id.camp, R.wood), (r) => amt(r.outputs, woodId) * runsH(r, rateNow(r)));
    const woodDemand = perG(groupsOf(id.saw, R.planks), (r) => amt(r.inputs, woodId) * runsH(r, ratePlan(r, 'Sawmill')));
    const kitOf = (b, r) => [...(v.bld(b).build_items ?? []), ...((r && layout(r)?.bom) ?? v.bld(b).default_kit ?? [])];
    R.bench = rec(T.bench.recipe);
    const benchNow = R.bench ? sum(wsGroups.filter((g) => g.recipe === R.bench.id)) : 0;
    const benchRuns = R.bench ? runsH(R.bench, Math.max(rateNow(R.bench), BENCH_FLOOR)) : 0;
    const benchConcreteH = (n) => n * benchRuns * (R.bench ? amt(R.bench.inputs, v.idI('Concrete')) : 0);
    const benchPlanksH = R.bench ? benchRuns * amt(R.bench.inputs, planksId) : 0;
    return {
      id, R, ownPool, runPlanksH, benchNow, benchConcreteH, benchPlanksH, layout, rateNow, groupsOf, sum, furnNow, furnRun, ftNow, wsGroups,
      planksPerSaw, woodPerSaw, woodPerCamp, wsPlanksH, planksSupply, planksDemand, planksLive, woodSupply, woodDemand, kitOf, woodId, planksId,
      camps: v.owned('Lumber Camp'), saws: v.owned('Sawmill'), workshops: v.owned('Workshop'), farms: v.owned('Farm'),
    };
  }

  const floorMissing = (e, r) => cfg.needFurnitureFloor && (FURN.some(([k]) => e.R[k].id === r.id) || r.id === e.R.bench?.id) && !e.layout(r);
  const chainRates = (e) => ({
    campWoodH: (e.R.wood.outputs[0]?.amount ?? 1) * runsH(e.R.wood, Math.max(e.rateNow(e.R.wood), FLOOR['Lumber Camp'])),
    smPlanksH: (e.R.planks.outputs[0]?.amount ?? 1) * runsH(e.R.planks, Math.max(e.rateNow(e.R.planks), FLOOR.Sawmill)),
  });

  function furnValue(v, ctx, e) {
    const rows = ctx.retailBoard?.shelves?.[REGION] ?? ctx.retailBoard?.shelves?.[String(REGION)];
    if (!rows) return null;
    const val = {};
    for (const [k, n] of FURN) {
      const it = itemOf(v.C, n), r = e.R[k], row = it ? rows[it.id] : null;
      if (!(row?.price > 0) || !(it.base_value > 0)) return null;
      val[k] = it.base_value * row.price / 10000 * (r.outputs[0]?.amount ?? 1) * runsH(r, Math.max(e.rateNow(r), FLOOR.Workshop));
    }
    return val;
  }

  function movableFt(ctx, e) {
    const km = ctx.mem?.('buildout')?.get?.() ?? {}, mine = new Set(km.ftMine ?? []), user = new Set(km.ftUser ?? []);
    return e.groupsOf(e.id.ws, e.R.ft).filter((g) => g.count > 0 && (!g.paused || mine.has(g.id)) && !user.has(g.id)).sort((a, b) => b.count - a.count);
  }

  function wfKeep(v, ctx = {}, e = engine(v, ctx)) {
    if (e.missing) return null;
    const rivetH = e.sum(e.groupsOf(e.id.ws, e.R.rivet).filter((g) => !g.paused)) * runsH(e.R.rivet, e.rateNow(e.R.rivet)) * amt(e.R.rivet.inputs, v.idI('Wooden Frame'));
    return Math.min(cfg.ftKeepMax, Math.ceil(rivetH * cfg.ftKeepHours) + cp._ifNeed(v, null, 'Wooden Frame'));
  }

  function valueMode(v, ctx, e) {
    const wk = wfKeep(v, ctx, e), mine = new Set(ctx.mem?.('buildout')?.get?.()?.ftMine ?? []);
    return (wk > 0 && v.has('Wooden Frame') >= wk) || v.groups.some((g) => mine.has(g.id) && g.paused && g.recipe === e.R.ft.id && g.count > 0);
  }

  function plankReserve(v, ctx, e) {
    const pl = e.planksId, other = ctx.reserveItems?.[pl];
    const builds = amt(e.kitOf(e.id.ws, null), pl) * (cfg.kitWaveBuilds ?? 3);
    const wfShort = Math.max(0, (wfKeep(v, ctx, e) ?? 0) - v.has('Wooden Frame')) * amt(e.R.ft.inputs, pl);
    return cfg.plankReserve + (Number.isFinite(other) ? other : 0) + builds + wfShort;
  }

  function buildableWs(v, ctx, e, rule) {
    const bd = v.bld(e.id.ws), addBill = cp._billNeed(v, bd.draws?.power ?? 0) - cp._billNeed(v, 0);
    const cap = conversionStage(v) && rule ? Math.min(rule.lastAcre, core.hq?.acreCap?.(v.st, 0, v.catalog) ?? ACRE_CAP) : v.acresOwned;
    let cash = v.money - (ctx.floorCents ?? 0) - cp._billNeed(v, 0), free = Math.max(0, v.freeAcres - cfg.bufferAcres), bought = 0, n = 0;
    for (; n < 100; n++) {
      const lack = Math.max(0, bd.acres - free);
      if (v.acresOwned + bought + lack > cap) break;
      let c = core.planner.price(bd.cost, v.ownedAll('Workshop'), n) + addBill;
      for (let i = 0; i < lack; i++) c += cp._acrePriceCents(v.landBought + bought + i);
      if (lack && cp._acrePriceCents(v.landBought + bought + lack - 1) > acreCapCents(v)) break;
      if (cash < c) break;
      cash -= c; free += lack - bd.acres; bought += lack;
    }
    return n;
  }

  function smoothBoard(m, mm, goods, now) {
    const o = mm.board && now >= mm.board.t && now - mm.board.t < 6 * HOUR ? mm.board : null;
    const dtH = o ? (now - o.t) / HOUR : 0, a = o ? dtH / (dtH + cfg.boardSmoothHours) : 1;
    const p = {}, ap = {};
    for (const g of goods) {
      const op = o?.p?.[g.id], oa = o?.a?.[g.id];
      p[g.id] = op > 0 ? op + a * (g.boardPrice - op) : g.boardPrice;
      ap[g.id] = oa >= 0 ? oa + a * (g.appetite - oa) : g.appetite;
    }
    if (m && (!o || now - o.t >= 600000)) m.set({ board: { t: now, p, a: ap } });
    return { p, a: ap };
  }

  function plankCorr(m, mm, stock, model, now) {
    const p = mm.plk, dtH = p ? (now - p.t) / HOUR : -1;
    if (!m) return 0;
    if (!p || dtH < 0 || dtH > 1) { m.set({ plk: { t: now, s: stock, m: model, r: p?.r ?? 0, n: 0 } }); return 0; }
    if (Math.abs(model - p.m) > 1e-6) { m.set({ plk: { ...p, t: now, s: stock, m: model } }); return p.n >= 3 ? p.r : 0; }
    if (dtH < 1 / 6) return p.n >= 3 ? p.r : 0;
    const x = (stock - p.s) / dtH - p.m, r = p.r + dtH / (dtH + cfg.plankEmaHours) * (x - p.r);
    m.set({ plk: { t: now, s: stock, m: model, r, n: p.n + 1 } });
    return p.n + 1 >= 3 ? r : 0;
  }

  function holdFor(ctx, key, on) {
    const m = ctx.mem?.('buildout');
    if (!m) return on;
    const h = { ...(m.get().hold ?? {}) }, now = ctx.now ?? Date.now();
    if (!on) { if (h[key] != null) { delete h[key]; m.set({ hold: h }); } return false; }
    if (h[key] == null) { h[key] = now; m.set({ hold: h }); }
    return now - h[key] >= cfg.planHoldMin * 60000;
  }

  function failKeep(ctx, want) {
    const by = ctx.retailFail ? ctx.retail?.capDecision?.capBy : null;
    return by ? Object.fromEntries(FURN.map(([k, n]) => [k, n in by ? Math.min(want[k], Math.ceil(by[n] - 1e-9)) : want[k]])) : want;
  }

  function allocOf(v, ctx, e = engine(v, ctx), rule = null) {
    if (ctx._boAlloc?.v === v) return ctx._boAlloc.al;
    const f = ctx.retail, ra = core.retailAlloc;
    let al = null;
    if (!e.missing && ra && f?.goods && f.share != null && f.storeGroup) {
      const m = ctx.mem?.('buildout'), mm = m?.get?.() ?? {}, now = ctx.now ?? Date.now();
      const keyOf = Object.fromEntries(FURN.map(([k, n]) => [n, k]));
      const by = ctx.retailFail ? f.capDecision?.capBy ?? null : null;
      const sm = smoothBoard(m, mm, f.goods, now);
      const goods = f.goods.map((g) => {
        const k = keyOf[g.name], r = k ? e.R[k] : null;
        const uph = r ? (r.outputs[0]?.amount ?? 1) * runsH(r, Math.max(e.rateNow(r), FLOOR.Workshop)) : 0;
        const d = f.demandH({ ...g, appetite: sm.a[g.id] });
        const dem = by && g.name in by ? Math.min(d, Math.ceil(by[g.name] - 1e-9) * uph) : d;
        return {
          id: g.id, name: g.name, unitCents: g.unit * sm.p[g.id] / g.boardPrice, planksPerUnit: g.ppu, unitsPerWorkshopHour: uph, demandPerHour: dem,
          current: k ? e.furnRun[k] : 0, floorOk: !!r && (cfg.applyFurnitureFloor || !floorMissing(e, r)), region: REGION, stock: g.stock,
        };
      });
      const fts = movableFt(ctx, e), ftRate = e.wsPlanksH(e.R.ft), keep = cfg.keepFrameTimber;
      const ftPaused = e.sum(fts.filter((g) => g.paused)), ftRun = e.sum(fts.filter((g) => !g.paused));
      const spare = Math.max(0, ftPaused + ftRun - keep), spareRun = Math.max(0, ftRun - Math.max(0, keep - ftPaused));
      const furnUse = FURN.reduce((a, [k]) => a + e.furnRun[k] * e.runPlanksH(e.R[k]), 0);
      const stock = v.has('Planks'), net = e.planksSupply - e.planksLive + plankCorr(m, mm, stock, e.planksSupply - e.planksLive, now);
      const supply = Math.max(0, net + furnUse + spareRun * ftRate);
      const reserve = plankReserve(v, ctx, e), line = reserve + Math.max(0, -net) * cfg.stepBackHours;
      const burn = mm.burn ? stock > line : stock >= line * (1 + cfg.stockBand / 100);
      const from = burn ? Math.max(stock, mm.burn ? mm.burnFrom ?? 0 : 0) : null;
      if (m && (burn !== !!mm.burn || from !== (mm.burnFrom ?? null))) m.set({ burn, burnFrom: from });
      const maxUse = Math.max(...FURN.map(([k]) => e.wsPlanksH(e.R[k])));
      const wsOwned = FURN.reduce((a, [k]) => a + e.furnRun[k], 0) + spare + e.ownPool(e.id.ws), stores = { [REGION]: v.owned('Retail Store') };
      const maxShelves = core.hq?.maxShelves?.(v.st, MAX_SHELVES, v.catalog) ?? MAX_SHELVES;
      al = ra({
        goods, supply: { Planks: supply }, stock: { Planks: burn ? from : 0 }, reserve: { Planks: reserve },
        workshops: { owned: wsOwned, buildable: buildableWs(v, ctx, e, rule) },
        stores, cfg: { stockBurnHours: cfg.stockBurnHours, moveGainPct: cfg.moveGainPct, maxShelves, curSlack: burn ? { Planks: maxUse } : {} },
      });
      const free = ra({ goods, supply: { Planks: (wsOwned + 1) * maxUse * 10 }, workshops: { owned: wsOwned, buildable: 0 }, stores, cfg: { maxShelves, moveGainPct: cfg.moveGainPct } });
      const best = goods.filter((g) => g.floorOk && g.unitsPerWorkshopHour > 0).sort((a, b) => b.unitCents * b.unitsPerWorkshopHour - a.unitCents * a.unitsPerWorkshopHour)[0];
      Object.assign(al, {
        byKey: Object.fromEntries(FURN.map(([k, n]) => [k, al.alloc[v.idI(n)] ?? 0])),
        extra: (al.budget.Planks ?? 0) - supply, burn, reserve, net,
        planksWant: goods.reduce((a, g) => a + (free.alloc[g.id] ?? 0) * g.unitsPerWorkshopHour * g.planksPerUnit, 0),
        bestWs: best ? { name: best.name, cents: best.unitCents * best.unitsPerWorkshopHour, planksH: best.unitsPerWorkshopHour * best.planksPerUnit } : null,
        valueAt: (dPlanks) => ra({ goods: goods.map((g) => ({ ...g, current: 0 })), supply: { Planks: (al.budget.Planks ?? supply) + dPlanks }, workshops: { owned: wsOwned, buildable: 0 }, stores, cfg: { maxShelves, moveGainPct: 0 } }).lpDollarsPerHour,
      });
    }
    ctx._boAlloc = { v, al };
    return al;
  }

  const planksRoom = (v, ctx, e) => { const al = allocOf(v, ctx, e); return al ? al.net + al.extra : e.planksSupply - e.planksDemand; };
  const benchWanted = (v, ctx, e) => !!e.R.bench && v.owned('Retail Store') >= 1 && ctx.retailOk === true && !ctx.retailFail && !ctx.retailFailPath;

  function benchHeld(v, e, tg) {
    const r = e.R.bench, need = cfg.concreteGate + Math.ceil(e.benchConcreteH(tg.bench) * BENCH_HOURS);
    if (floorMissing(e, r)) return 'waits for the Rivet x3 floor';
    if (v.has('Concrete') < need) return 'Concrete ' + Math.floor(v.has('Concrete')) + ' < ' + need + ' (gate ' + cfg.concreteGate + ' + 48 h of Bench use)';
    if (e.planksSupply < e.planksDemand + e.benchPlanksH) return 'planks ' + Math.round(e.planksSupply) + '/h cannot feed ' + Math.round(e.planksDemand + e.benchPlanksH) + '/h';
    return null;
  }

  function targets(v, ctx, rule, e) {
    const al = allocOf(v, ctx, e, rule);
    const split = al ? null : furnitureSplit(ctx.retailBoard, rule.planksH, v.C);
    const furn = al ? { ...al.byKey } : { bookshelf: split.bookshelf, table: split.table, chair: split.chair };
    let ft = cfg.keepFrameTimber + (al && ctx.retailFail ? al.spareWorkshops : 0);
    const kept = al ? furn : failKeep(ctx, furn);
    if (!al && (kept !== furn || (typeof ctx.retailCap === 'number' && split.total > ctx.retailCap))) {
      const capped = kept !== furn ? kept : split.alloc(Math.max(0, Math.floor(ctx.retailCap)));
      const extra = Object.keys(furn).reduce((a, k) => a + (furn[k] - capped[k]) * split.planksPerWs[k], 0);
      Object.assign(furn, capped);
      ft += Math.ceil(extra / e.wsPlanksH(e.R.ft) - 1e-9);
    }
    const rivet = Math.max(1, e.sum(e.groupsOf(e.id.ws, e.R.rivet)));
    const bench = benchWanted(v, ctx, e) ? Math.max(0, cfg.benchWorkshops) : 0;
    let camps = rule.camps, sawmills = rule.sawmills, chain = null;
    if (bench > 0) {
      const m = core.coreMath.engineModel(v.C), p = Math.max(0, rule.planksH || 0), q = p + bench * e.benchPlanksH;
      camps += Math.ceil(q * m.woodPerPlank / m.campWoodH) - Math.ceil(p * m.woodPerPlank / m.campWoodH);
      sawmills += Math.ceil(q / m.smPlanksH) - Math.ceil(p / m.smPlanksH);
    }
    if (al) {
      const ftRun = Math.min(ft, e.sum(e.groupsOf(e.id.ws, e.R.ft).filter((g) => !g.paused)));
      const planksH = Math.max(0, al.planksWant + ftRun * e.wsPlanksH(e.R.ft) + rivet * e.runPlanksH(e.R.rivet) + bench * e.benchPlanksH - (al.burn ? al.extra : 0));
      const c = core.coreMath.chainFor(planksH, v.C, chainRates(e));
      chain = { planksH, ...c, sawmillsNoStock: al.burn ? core.coreMath.chainFor(planksH + al.extra, v.C, chainRates(e)).sawmills : c.sawmills };
      camps = Math.max(camps, c.camps); sawmills = Math.max(sawmills, c.sawmills);
    }
    return { split, al, chain, source: al ? 'allocator, ' + al.binding : split.source, furn, ft, rivet, bench, camps, sawmills, workshops: furn.bookshelf + furn.table + furn.chair + ft + rivet + bench };
  }

  function nextWorkshopRecipe(e, tg) {
    let best = null;
    const cur = tg.al ? e.furnRun : e.furnNow;
    for (const [k] of FURN) { const gap = tg.furn[k] - cur[k]; if (gap > 0 && (!best || gap > best.gap)) best = { k, gap }; }
    if (best) return { key: best.k, r: e.R[best.k] };
    if (e.ftNow < tg.ft) return { key: 'ft', r: e.R.ft };
    return null;
  }

  function furnGaps(v, ctx, e) {
    const al = allocOf(v, ctx, e);
    if (al) return Object.fromEntries(FURN.map(([k]) => [k, al.byKey[k] - e.furnRun[k]]));
    const split = furnitureSplit(ctx.retailBoard, 0, v.C);
    if (split.source !== 'board') return null;
    const want = split.alloc(FURN.reduce((a, [k]) => a + e.furnNow[k], 0));
    return Object.fromEntries(FURN.map(([k]) => [k, want[k] - e.furnNow[k]]));
  }

  function blockHourly(ctx, e) {
    const f = ctx.retail, gs = FURN.map(([, n]) => f?.goods?.find((g) => g.name === n));
    if (f?.share == null || gs.some((g) => !(g?.base > 0))) return BLOCK_HOURLY;
    if (f.demandPlanksH > 0 && e.planksSupply >= f.demandPlanksH) return 0;
    return BLOCK_HOURLY * gs.reduce((a, g, i) => a + MIX[FURN[i][0]] * g.unit / g.base, 0) / (1.6 * 0.952);
  }

  const cottonFarms = (v, e) => e.sum(e.groupsOf(e.id.farm, e.R.cotton));

  return {
    T, FURN, MIX, FLOOR, ENGINE, BENCH_FLOOR, BENCH_HOURS, BLOCK_SHARE, BLOCK_HOURLY, MAX_SHELVES, DEFAULTS,
    conversionStage, acreCapCents, modCount, furnitureSplit, furnValue, plankReserve, buildableWs,
    smoothBoard, plankCorr, holdFor, allocOf, planksRoom, engine, chainRates, failKeep,
    benchWanted, benchHeld, targets, nextWorkshopRecipe, floorMissing, movableFt, wfKeep, valueMode,
    furnGaps, blockHourly, cottonFarms,
  };
}
