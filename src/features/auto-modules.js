// ---- AUTO MODULES (window.autoModules) -------------------------------------
import { KINDS, moduleName } from './module-watch.js';

export function createAutoModules(core, mwArg) {
  const W = typeof window !== 'undefined' ? window : globalThis;
  if (!core) throw new Error('the shared core did not load');
  const mw = mwArg ?? W.moduleWatch ?? { kinds: KINDS, name: moduleName };   // standalone script: Module watch not installed
  if (!mw?.kinds) throw new Error('module watch did not load');
  const HAS_DOM = typeof document !== 'undefined' && !!document.body;
  const KEY = 'autoModules.v1', TAG = 'AM';
  if (W.autoModules?._unload) W.autoModules._unload();
  const { modId, usedCells, fleetCells, freeModules } = core.modules;
  const h = core.h;
  const CELLS = ['0,-1', '1,-1', '1,0', '0,1', '-1,1', '-1,0'];
  const HEX_EDGES = [
    ['0,-1', 0, '1,-1', 3],
    ['1,-1', 5, '1,0', 2],
    ['1,0', 4, '0,1', 1],
    ['0,1', 3, '-1,1', 0],
    ['-1,1', 2, '-1,0', 5],
    ['-1,0', 1, '0,-1', 4],
  ];
  const FLEET_CELLS = ['0', '1'];
  const FLEET_KINDS = new Set([61, 62]);
  const CELL_NAME = { '0,-1': 'upper left', '1,-1': 'upper right', '-1,0': 'left', '1,0': 'right', '-1,1': 'lower left', '0,1': 'lower right' };
  const COORDS = [[0, 0], [1, 0], [-2, 1], [1, 2]];
  const hopsOf = (a = 0, b = 0) => {
    const p = COORDS[a] ?? [0, 0], q = COORDS[b] ?? [0, 0];
    const dq = p[0] - q[0], dr = p[1] - q[1];
    return 1 + (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
  };
  const KNOWN = new Set(Object.values(mw.kinds));
  const TIE = 1e-4;
  const POWER_CPH = 1000 * 6, WATER_CPH = 400 * 6;
  const MD_PER_QUIRK_H = 7200 / 240;
  const COST = [1000, 10000, 100000];
  const FUEL_ITEM = core.FUEL_ITEM ?? 60;
  const INSPIRATION_ITEM = 135, MANIFEST_SEAL_ITEM = 138, TUNE_INSP_COST = 1500, TUNE_SEAL_COST = 1;
  const COLORS = ['b', 'r', 'g', 'y'];
  const COLOR_NAME = { b: 'Blue', r: 'Red', g: 'Green', y: 'Yellow' };
  const sealStock = (st) => core.achievements?.totalStock?.(st, MANIFEST_SEAL_ITEM)
    ?? ((Number(st?.items?.[MANIFEST_SEAL_ITEM]) || 0) + Object.values(st?.stock ?? {}).reduce((a, r) => a + (Number(r?.[MANIFEST_SEAL_ITEM]) || 0), 0));
  const qf = (q) => 0.95 + 0.19 * q / (q + 10);
  const succ = (tier, focus, bonus) => Math.min(95, Math.floor(([90, 70, 50][tier] - 5 * focus) * (100 + bonus) / 100));
  const layoutKey = (b, mods) => b + JSON.stringify(mods);
  const curMods = (g) => Object.fromEntries(usedCells(g).map(([c, m]) => [c, modId(m)]));
  let drawsMemo = new Map();
  const drawsPct = (g) => (usedCells(g).length ? drawsMemo.get(layoutKey(g.building, curMods(g))) ?? 100 : 100);
  const MAX_FAILS = 3;
  const cfg = { cycleMs: 5000, confirmMs: 10000, backoffMs: 5000, margin: 0.02, replanMs: 60000 };
  const conf = { on: true, fleet: true, achievements: true, tuneResonator: false };
  const usd = (c) => (c < 0 ? '−$' : '$') + Math.abs(c / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const same = (a, b) => a != null && b != null && String(a) === String(b);
  const movable = (d) => KNOWN.has(d.kind);
  const pctOf = (d, k) => (d?.quirks ?? []).filter((q) => q?.kind === k).reduce((a, q) => a + (k === 'Insightful' ? q.pct ?? 0 : 1), 0);

  function* achievementLayoutGen(st, groups, pool, def) {
    const unlocked = core.achievements?.unlockedSet?.(st) ?? new Set();
    if (!unlocked.has(21)) {
      const isSpec = (id, b) => (def(id)?.quirks ?? []).some((q) => q?.kind === 'Specialist' && Number(q.building) === Number(b));
      for (const g of groups) {
        if (g.fleet || g.lab || !g.open.length) continue;
        if (Object.values(g.fixed).some((id) => !isSpec(id, g.building))) continue;
        const cands = pool.filter((id) => isSpec(id, g.building));
        if (cands.length >= g.open.length) {
          return { achId: 21, group: g, cells: Object.fromEntries(g.open.map((c, i) => [c, cands[i]])) };
        }
      }
    }
    if (!unlocked.has(29)) {
      const sidesOf = (id) => { const s = def(id)?.sides; return typeof s === 'string' && s.length === 6 ? s : null; };
      const sideCands = pool.filter((id) => sidesOf(id) != null);
      if (sideCands.length >= 6) {
        const edgesOk = (placed) => HEX_EDGES.every(([a, sa, b, sb]) => !(a in placed && b in placed) || sidesOf(placed[a])[sa] === sidesOf(placed[b])[sb]);
        const triedFixed = new Set();
        for (const g of groups) {
          if (g.fleet || g.lab || g.open.length + Object.keys(g.fixed).length !== 6) continue;
          if (Object.values(g.fixed).some((id) => !sidesOf(id)) || !edgesOk(g.fixed)) continue;
          const fKey = Object.entries(g.fixed).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([c, id]) => c + ':' + sidesOf(id)).join('|');
          if (triedFixed.has(fKey)) continue;
          triedFixed.add(fKey);
          const placed = { ...g.fixed }, used = new Set(Object.values(g.fixed));
          let visits = 0, solved = null;
          function* dfs(idx) {
            if (solved || ++visits > 5000) return;
            if ((visits & 63) === 0) yield;
            if (idx === g.open.length) { solved = Object.fromEntries(g.open.map((c) => [c, placed[c]])); return; }
            const cell = g.open[idx];
            for (const id of sideCands) {
              if (used.has(id)) continue;
              placed[cell] = id;
              if (edgesOk(placed)) { used.add(id); yield* dfs(idx + 1); used.delete(id); if (solved) return; }
              delete placed[cell];
            }
          }
          yield* dfs(0);
          if (solved) return { achId: 29, group: g, cells: solved };
        }
      }
    }
    return null;
  }
  function achievementLayout(st, groups, pool, def) {
    const gen = achievementLayoutGen(st, groups, pool, def);
    for (;;) {
      const res = gen.next();
      if (res.done) return res.value;
    }
  }

  /** @returns {Generator<void, any, void>} */
  function* planGen(st, catalog, engine, { margin = cfg.margin, fleet = conf.fleet, achievements = conf.achievements, tuneResonator = conf.tuneResonator, budgetMs = 200 } = {}) {
    const clock = () => globalThis.performance?.now?.() ?? Date.now();
    const tStart = clock();
    const items = new Map((catalog.items ?? []).map((i) => [i.id, i.base_value ?? 0]));
    const recipes = new Map((catalog.recipes ?? []).map((r) => [r.id, r]));
    const bName = new Map((catalog.buildings ?? []).map((b) => [b.id, b.name]));
    const defs = st.module_defs ?? {};
    const def = (id) => defs[id] ?? defs[String(id)] ?? null;
    const memo = new Map();
    const report = (b, layout) => {
      let k = String(b);
      for (let i = 0; i < 6; i++) {
        const id = layout[CELLS[i]];
        if (id != null) k += '|' + i + ':' + id;
      }
      let r = memo.get(k);
      if (!r) {
        r = JSON.parse(engine.moduleReport(b, JSON.stringify(layout)));
        memo.set(k, r);
      }
      return r;
    };
    const bOf = new Map((catalog.buildings ?? []).map((b) => [b.id, b]));
    const isLab = (g) => bName.get(g.building) === 'Manufacturing Lab';
    const retail = new Set(Object.values(st.groups ?? {}).filter((g) => !g.paused && Array.isArray(g.assortment)).flatMap((g) => g.assortment));
    const worth = (list, mult = (/** @type {any} */ _id) => 1) => (list ?? []).reduce((a, x) => a + x.amount * (items.get(x.item) ?? 0) * mult(x.item), 0);
    const sumQ = (layout, k) => Object.values(layout).reduce((a, id) => a + pctOf(def(id), k), 0);
    const projects = Object.values(st.mfg_research ?? {}).filter((x) => x && COST[x.tier] != null);
    const minProdTicks = new Map();
    for (const r of catalog.recipes ?? []) {
      if (!(r.inputs?.length > 0 && r.ticks > 0)) continue;
      for (const o of r.outputs ?? []) {
        const prev = minProdTicks.get(o.item);
        if (prev === undefined || r.ticks < prev) minProdTicks.set(o.item, r.ticks);
      }
    }
    const projTicks = (product) => Math.min(86400, Math.max(7200, (minProdTicks.get(product) ?? 240) * 4));
    const labsOwned = Object.values(st.groups ?? {}).filter(isLab).reduce((a, g) => a + g.count, 0) + Object.values(st.building_pool ?? {}).reduce((a, p) => a + Object.entries(p ?? {}).filter(([b]) => bName.get(Number(b)) === 'Manufacturing Lab').reduce((s, [, n]) => s + n, 0), 0);
    const mdSaved = (bonus0, bonus1) => projects.reduce((a, p) => {
      const f = p.context ?? 0, s0 = succ(p.tier, f, bonus0), s1 = succ(p.tier, f, bonus1);
      return s1 > 0 ? a + 7200 / projTicks(p.product) * COST[p.tier] * (1 - s0 / s1) : a;
    }, 0);
    const hqSpeed = core.hq?.productionSpeedBonus?.(st, catalog) ?? 0;
    const calBonus = core.hq?.calibratorQualityBonus?.(st, catalog) ?? 0;
    const fleetFuelBase = core.hq?.fleetFuelBonus?.(st, catalog) ?? 0;
    const fleetSpdBonus = core.hq?.fleetSpeedBonus?.(st, catalog) ?? 0;
    const fuelBase = items.get(FUEL_ITEM) ?? 0;
    const baseFleetSpd = Math.min(Math.max(0, Number(st.fleet_speed) || 0), 4) * 25 + fleetSpdBonus;
    const truckShips = (st.shipments ?? []).filter((s) => (s.trucks ?? 0) > 0).map((s) => {
      const hops = hopsOf(s.from_region ?? s.region ?? 0, s.corp_region ?? 0);
      const transit = Math.max(1, s.transit || s.remaining || Math.floor(240 * hops * 100 / (100 + baseFleetSpd)));
      const tripsH = s.trucks * 7200 / (2 * transit);
      const cargoVal = s.money > 0 ? s.money : (s.amount ?? 0) * (items.get(s.item) ?? 0);
      return { hops, tripsH, trucks: s.trucks, cargoVal };
    });
    const fleetValue = (layout) => {
      let cut = fleetFuelBase, spdBonus = 0;
      for (const id of Object.values(layout)) {
        const d = def(id);
        if (!d || !FLEET_KINDS.has(d.kind)) return { u: -Infinity, m: 0, v: -Infinity };
        if (d.kind === 62) cut += Math.max(0, -(d.inputs_bonus ?? 0));
        if (d.kind === 61) spdBonus += Math.max(0, 15 - (d.ticks_bonus ?? 0));
      }
      const baseCut = Math.min(50, fleetFuelBase);
      cut = Math.min(50, cut);
      let u = 0;
      for (const s of truckShips) {
        if (cut > baseCut) u += s.tripsH * (Math.floor(5 * s.hops * (100 - baseCut) / 100) - Math.floor(5 * s.hops * (100 - cut) / 100)) * fuelBase;
        if (spdBonus > 0) {
          const perTruckVal = s.cargoVal > 0 ? (s.cargoVal / Math.max(1, s.trucks)) * 0.02 : 100;
          u += s.tripsH * ((100 + baseFleetSpd + spdBonus) / (100 + baseFleetSpd) - 1) * perTruckVal;
        }
      }
      return { u, m: 0, v: u };
    };
    const value = (g, layout) => {
      if (g.fleet) return fleetValue(layout);
      let u = 0, m = 0;
      if (g.lab) m = mdSaved(g.bonus, g.bonus + sumQ(layout, 'Insightful'));
      else {
        const r = report(g.building, layout), rc = g.rc, bd = bOf.get(g.building);
        const t = Math.max(1, Math.floor(rc.ticks * 100 / (100 + r.speed + hqSpeed)));
        const q0 = rc.quality ?? 0, calCount = calBonus ? Object.values(layout).filter((id) => def(id)?.kind === 132).length : 0;
        const qm = (item) => (retail.has(item) ? qf(q0 + (r.quality + calCount * calBonus) / 100) / qf(0) : 1);
        u = g.count * g.rate * 7200 / t * (worth(rc.outputs, qm) * r.outputs_pct / 100 - worth(rc.inputs) * r.inputs_pct / 100)
          - g.count * ((bd?.draws?.power ?? 0) * POWER_CPH + (bd?.draws?.water ?? 0) * WATER_CPH) * r.draws_pct / 100;
        m = MD_PER_QUIRK_H * sumQ(layout, 'Instrumented');
      }
      return { u, m, v: u + TIE * m };
    };

    const cornerCell = new Map(), hasDirSides = new Map(), hasAdj = new Map();
    const noteTrait = (id, d) => {
      if (id == null || hasAdj.has(id)) return;
      const ct = (d?.quirks ?? []).find((q) => q?.kind === 'CornerTuned');
      if (ct?.cell) cornerCell.set(id, ct.cell);
      const ds = typeof d?.sides === 'string' && d.sides.length === 6 && !/^(.)\1{5}$/.test(d.sides);
      hasDirSides.set(id, ds);
      const adj = !!ct || ds || (d?.neighbor_pct ?? 0) !== 0 || d?.kind === 133
        || (typeof d?.sides === 'string' && d.sides.length === 6)
        || (d?.quirks ?? []).some((q) => q?.kind === 'Twinned' || q?.kind === 'Discordant' || q?.kind === 'Loner');
      hasAdj.set(id, adj);
    };
    for (const d of Object.values(defs)) if (d?.id != null) noteTrait(d.id, d);

    const groups = [];
    for (const [id, g] of Object.entries(st.groups ?? {})) {
      const rc = g.recipe != null ? st.recipes?.[String(g.recipe)] ?? recipes.get(g.recipe) : null;
      if (!(g.count > 0) || g.paused || (!rc && !isLab(g))) continue;
      const fixed = {}, cur = {};
      for (const [cell, m] of usedCells(g)) {
        const mid = modId(m), d = def(mid);
        noteTrait(mid, d);
        (d && movable(d) ? cur : fixed)[cell] = mid;
      }
      const x = { id: Number(id), name: g.name || bName.get(g.building) || 'group', building: g.building, count: g.count, rc, lab: !rc, rate: st.layouts?.[String(g.recipe)]?.fx?.rate ?? 1, fixed, cur, open: CELLS.filter((c) => !(c in fixed)) };
      if (x.lab) x.bonus = labsOwned + Object.entries(st.groups ?? {}).filter(([k, o]) => k !== id && isLab(o)).reduce((a, [, o]) => a + sumQ(curMods(o), 'Insightful'), 0);
      x.base = value(x, fixed);
      groups.push(x);
    }
    const dispatchId = (catalog.buildings ?? []).find((b) => b.name === 'Dispatch Office')?.id;
    const hasDispatch = fleetCells(st).length > 0 || (dispatchId != null && (
      Object.values(st.groups ?? {}).some((g) => g.building === dispatchId && g.count > 0) ||
      Object.values(st.building_pool ?? {}).some((p) => (p?.[dispatchId] ?? 0) > 0)
    ));
    if (fleet && hasDispatch) {
      const fixed = {}, cur = {};
      for (const [slot, id] of fleetCells(st)) {
        const d = def(id);
        noteTrait(id, d);
        (d && movable(d) && FLEET_KINDS.has(d.kind) ? cur : fixed)[slot] = id;
      }
      const fg = { id: 'fleet', fleet: true, name: 'Fleet', fixed, cur, open: FLEET_CELLS.filter((c) => !(c in fixed)) };
      fg.base = value(fg, fixed);
      groups.push(fg);
    }
    const drawsOut = new Map(groups.filter((g) => !g.lab && !g.fleet && usedCells(st.groups[g.id]).length).map((g) => { const mods = curMods(st.groups[g.id]); return [layoutKey(g.building, mods), report(g.building, mods).draws_pct]; }));
    const pool = [...freeModules(st).filter(movable).map((d) => d.id), ...groups.flatMap((g) => Object.values(g.cur))];

    const val = (g, layout) => value(g, layout).v - g.base.v;
    const parts = (g, layout) => { const x = value(g, layout); return { u: x.u - g.base.u, m: x.m - g.base.m }; };
    const trait = (map, id) => map.get(id) ?? map.get(Number(id)) ?? false;
    const cornerOf = (id) => cornerCell.get(id) ?? cornerCell.get(Number(id)) ?? null;
    const anyAdj = (g, ids) => ids.some((m) => trait(hasAdj, m)) || Object.values(g.fixed).some((m) => trait(hasAdj, m));
    const anyPos = (g, ids) => Object.keys(g.fixed).length > 0 || ids.some((m) => cornerOf(m) != null || trait(hasDirSides, m));

    function placeSimple(g, ids) {
      if (ids.length > g.open.length) return { v: -Infinity, cells: {} };
      if (g.fleet && ids.some((m) => !FLEET_KINDS.has(def(m)?.kind))) return { v: -Infinity, cells: {} };
      const cells = {}, keep = new Set();
      for (const [c, m] of Object.entries(g.cur)) if (ids.includes(m)) { cells[c] = m; keep.add(m); }
      let idx = 0;
      for (const m of ids) if (!keep.has(m)) {
        while (idx < g.open.length && g.open[idx] in cells) idx++;
        if (idx < g.open.length) cells[g.open[idx++]] = m;
      }
      return { v: val(g, { ...g.fixed, ...cells }), cells };
    }

    const soloMemo = new Map();
    function evalSolo(g, m) {
      const k = g.id + ':' + m;
      if (soloMemo.has(k)) return soloMemo.get(k);
      let r;
      if (g.fleet || g.lab) r = placeSimple(g, [m]);
      else if (!g.open.length) r = { v: -Infinity, cells: {} };
      else if (Object.keys(g.fixed).length === 0) {
        const ct = cornerOf(m);
        const cands = ct && g.open.includes(ct) ? [ct, g.open.find((c) => c !== ct)].filter(Boolean) : [g.open[0]];
        let best = null;
        for (const c of cands) {
          const cells = { [c]: m }, v = val(g, cells);
          if (!best || v > best.v + 1e-9) best = { v, cells };
        }
        r = best ?? { v: -Infinity, cells: {} };
      } else {
        let best = null;
        for (const c of g.open) {
          const cells = { [c]: m }, v = val(g, { ...g.fixed, ...cells });
          if (!best || v > best.v + 1e-9) best = { v, cells };
        }
        r = best ?? { v: -Infinity, cells: {} };
      }
      soloMemo.set(k, r);
      return r;
    }

    function evalAdd(g, baseCells, m) {
      const ks = Object.keys(baseCells);
      if (ks.length >= g.open.length) return { v: -Infinity, cells: {} };
      if (g.fleet || g.lab) return placeSimple(g, [...Object.values(baseCells), m]);
      if (!ks.length) return evalSolo(g, m);
      if (!anyAdj(g, [...Object.values(baseCells), m])) {
        const c = g.open.find((x) => !(x in baseCells));
        const cells = { ...baseCells, [c]: m };
        return { v: val(g, { ...g.fixed, ...cells }), cells };
      }
      let best = null;
      const empties = g.open.filter((c) => !(c in baseCells));
      for (const c of empties) {
        const cells = { ...baseCells, [c]: m }, v = val(g, { ...g.fixed, ...cells });
        if (!best || v > best.v + 1e-9) best = { v, cells };
      }
      const ct = cornerOf(m);
      if (ct && ct in baseCells && empties.length) {
        const old = baseCells[ct];
        for (const e of empties) {
          const cells = { ...baseCells, [ct]: m, [e]: old }, v = val(g, { ...g.fixed, ...cells });
          if (!best || v > best.v + 1e-9) best = { v, cells };
        }
      }
      if (best && ks.length >= 2) {
        const baseB = best.cells;
        const mc = Object.keys(baseB).find((c) => baseB[c] === m);
        for (const c of Object.keys(baseB)) {
          if (c === mc) continue;
          const cells = { ...baseB, [mc]: baseB[c], [c]: m }, v = val(g, { ...g.fixed, ...cells });
          if (v > best.v + 1e-9) best = { v, cells };
        }
      }
      return best ?? { v: -Infinity, cells: {} };
    }

    function evalRemove(g, baseCells, m) {
      if (g.fleet || g.lab) {
        const ids = Object.values(baseCells).filter((x) => x !== m);
        return ids.length ? placeSimple(g, ids) : { v: 0, cells: {} };
      }
      const cells = { ...baseCells };
      for (const c of Object.keys(cells)) if (cells[c] === m) { delete cells[c]; break; }
      return Object.keys(cells).length ? { v: val(g, { ...g.fixed, ...cells }), cells } : { v: 0, cells: {} };
    }

    function evalReplace(g, baseCells, outM, inM) {
      if (g.fleet || g.lab) return placeSimple(g, Object.values(baseCells).map((x) => (x === outM ? inM : x)));
      const base = { ...baseCells };
      let slot = null;
      for (const c of Object.keys(base)) if (base[c] === outM) { slot = c; break; }
      if (!slot) return { v: -Infinity, cells: {} };
      base[slot] = inM;
      let best = { v: val(g, { ...g.fixed, ...base }), cells: base };
      if (!anyAdj(g, Object.values(base))) return best;
      for (const c of g.open) {
        if (c === slot) continue;
        const cells = { ...base };
        if (c in cells) { cells[slot] = cells[c]; cells[c] = inM; }
        else { delete cells[slot]; cells[c] = inM; }
        const v = val(g, { ...g.fixed, ...cells });
        if (v > best.v + 1e-9) best = { v, cells };
      }
      return best;
    }

    function polish2opt(g, cur) {
      const ids = Object.values(cur.cells);
      if (ids.length < 2 || g.fleet || g.lab || !anyAdj(g, ids)) return cur;
      for (let pass = 0; pass < 3; pass++) {
        let improved = false;
        for (let i = 0; i < g.open.length; i++) {
          for (let j = i + 1; j < g.open.length; j++) {
            const ci = g.open[i], cj = g.open[j];
            if (!(ci in cur.cells) && !(cj in cur.cells)) continue;
            const cells = { ...cur.cells }, ti = cells[ci], tj = cells[cj];
            if (tj == null) delete cells[ci]; else cells[ci] = tj;
            if (ti == null) delete cells[cj]; else cells[cj] = ti;
            const v = val(g, { ...g.fixed, ...cells });
            if (v > cur.v + 1e-9) { cur = { v, cells }; improved = true; }
          }
        }
        if (!improved) break;
      }
      return cur;
    }

    function* bestExactGen(g, ids, start, overBudget) {
      if (!ids.length) return { v: 0, cells: {} };
      let top = start ?? null;
      const curCells = Object.fromEntries(Object.entries(g.cur).filter(([, m]) => ids.includes(m)));
      if (Object.keys(curCells).length === ids.length) {
        const cv = val(g, { ...g.fixed, ...curCells });
        if (!top || cv >= top.v - 1e-9) top = { v: cv, cells: curCells };
      }
      if (g.fleet || g.lab || !anyAdj(g, ids)) {
        const sim = placeSimple(g, ids);
        return top && top.v >= sim.v - 1e-9 ? top : sim;
      }
      if (ids.length === 1) {
        const sol = evalSolo(g, ids[0]);
        return top && top.v >= sol.v - 1e-9 ? top : sol;
      }
      if (overBudget) return polish2opt(g, top ?? placeSimple(g, ids));
      const sym = g.open.length === 6 && !anyPos(g, ids);
      const cells = {}, used = new Uint8Array(g.open.length);
      let leafCount = 0, timedOut = false;
      function* pick(i) {
        if (timedOut) return;
        if (i === ids.length) {
          const v = val(g, { ...g.fixed, ...cells });
          if (!top || v > top.v + 1e-9) top = { v, cells: { ...cells } };
          if ((++leafCount & 31) === 0) {
            if (clock() - tStart > budgetMs) { timedOut = true; return; }
            yield;
          }
          return;
        }
        if (sym && i === 0) {
          used[0] = 1; cells[g.open[0]] = ids[0];
          yield* pick(1);
          delete cells[g.open[0]]; used[0] = 0;
          return;
        }
        const maxJ = sym && i === 1 ? 4 : g.open.length;
        for (let j = 0; j < maxJ; j++) {
          if (used[j]) continue;
          used[j] = 1; cells[g.open[j]] = ids[i];
          yield* pick(i + 1);
          delete cells[g.open[j]]; used[j] = 0;
          if (timedOut) return;
        }
      }
      if (ids.length <= g.open.length) yield* pick(0);
      return top ?? { v: -Infinity, cells: {} };
    }

    const on = new Map(pool.map((m) => [m, -1]));
    const lays = groups.map(() => ({})), gv = groups.map(() => 0), gc = groups.map(() => 0);
    const setG = (gi, r) => {
      const p = polish2opt(groups[gi], r);
      lays[gi] = p.cells; gv[gi] = p.v; gc[gi] = Object.keys(p.cells).length;
    };
    const soloScore = new Map();
    for (const m of pool) {
      let bestS = 0;
      for (let gi = 0; gi < groups.length; gi++) {
        const sv = evalSolo(groups[gi], m).v;
        if (sv > bestS) bestS = sv;
      }
      soloScore.set(m, bestS);
      yield;
    }
    const orderedPool = [...pool].sort((a, b) => soloScore.get(b) - soloScore.get(a) || a - b);

    for (const m of orderedPool) {
      yield;
      let bi = -1, bd = 1e-9, br = null;
      for (let gi = 0; gi < groups.length; gi++) {
        if (gc[gi] >= groups[gi].open.length) continue;
        const r = evalAdd(groups[gi], lays[gi], m), d = r.v - gv[gi];
        if (d > bd) { bd = d; bi = gi; br = r; }
      }
      if (bi >= 0) { on.set(m, bi); setG(bi, br); }
    }

    let dirty = new Set([...groups.keys(), -1]);
    for (let pass = 0; pass < 30; pass++) {
      const nextDirty = new Set();
      for (const m of orderedPool) {
        if (clock() - tStart > budgetMs) break;
        yield;
        const a = on.get(m);
        const remA = a >= 0 ? evalRemove(groups[a], lays[a], m) : null;
        const da = a >= 0 ? remA.v - gv[a] : 0;
        let bestD = 1e-6, act = null;
        if (a >= 0 && dirty.has(a) && da > bestD) { bestD = da; act = { k: 'r', a, remA }; }
        for (let b = 0; b < groups.length; b++) {
          if ((b & 3) === 3) {
            if (clock() - tStart > budgetMs) break;
            yield;
          }
          if (b === a) continue;
          if (!dirty.has(a) && !dirty.has(b)) continue;
          if (gc[b] < groups[b].open.length) {
            const addB = evalAdd(groups[b], lays[b], m), d = da + addB.v - gv[b];
            if (d > bestD) { bestD = d; act = { k: 'm', a, b, remA, addB }; }
          }
          for (const n of Object.values(lays[b])) {
            const repB = evalReplace(groups[b], lays[b], n, m), dB = repB.v - gv[b];
            if (a < 0) {
              if (dB > bestD) { bestD = dB; act = { k: 'sf', b, m, n, repB }; }
            } else {
              const repA = evalReplace(groups[a], lays[a], m, n), d = repA.v - gv[a] + dB;
              if (d > bestD) { bestD = d; act = { k: 's', a, b, m, n, repA, repB }; }
            }
          }
        }
        if (act) {
          nextDirty.add(a);
          if (act.k === 'r') { on.set(m, -1); setG(a, act.remA); nextDirty.add(-1); }
          else if (act.k === 'm') { if (a >= 0) setG(a, act.remA); on.set(m, act.b); setG(act.b, act.addB); nextDirty.add(act.b); }
          else if (act.k === 'sf') { on.set(m, act.b); on.set(act.n, -1); setG(act.b, act.repB); nextDirty.add(act.b); nextDirty.add(-1); }
          else { on.set(m, act.b); on.set(act.n, a); setG(a, act.repA); setG(act.b, act.repB); nextDirty.add(act.b); }
        }
      }
      dirty = nextDirty;
      if (!dirty.size || clock() - tStart > budgetMs) break;
    }

    const bestCells = {}, rows = [];
    let cur = 0, top = 0, curM = 0, topM = 0;
    for (let gi = 0; gi < groups.length; gi++) {
      yield;
      const g = groups[gi], s = Object.values(lays[gi]);
      const b = yield* bestExactGen(g, s, { v: gv[gi], cells: lays[gi] }, clock() - tStart > budgetMs);
      const nowL = { ...g.fixed, ...g.cur }, nowV = val(g, nowL);
      const sameSet = s.length === Object.keys(g.cur).length && s.every((m) => Object.values(g.cur).includes(m));
      const cells = sameSet && b.v - nowV < margin * Math.abs(nowV) ? g.cur : b.cells;
      const pn = parts(g, nowL), pb = cells === g.cur ? pn : parts(g, { ...g.fixed, ...cells });
      bestCells[g.id] = cells;
      rows.push({ group: g.id, name: g.name, now: pn.u, best: pb.u, nowM: pn.m, bestM: pb.m });
      cur += pn.u; top += pb.u; curM += pn.m; topM += pb.m;
    }
    const achPlan = achievements && st.achievements != null ? yield* achievementLayoutGen(st, groups, pool, def) : null;
    const adopt = !!achPlan || (top - cur > 1e-6 && top - cur >= margin * Math.abs(cur)) || (top - cur > -1e-6 && topM - curM > 1e-6);
    const target = Object.fromEntries(groups.map((g) => [g.id, { ...g.fixed, ...(achPlan ? (g.id === achPlan.group.id ? achPlan.cells : g.cur) : adopt ? bestCells[g.id] : g.cur) }]));
    const where = new Map();
    for (const g of groups) for (const [cell, m] of Object.entries(g.cur)) where.set(m, { group: g.id, cell });
    const to = new Map();
    if (adopt) for (const g of groups) for (const [cell, m] of Object.entries(target[g.id])) if (!(cell in g.fixed)) to.set(m, { group: g.id, cell });
    const gname = (id) => (id === 'fleet' ? 'Fleet' : 'group ' + id + ' (' + (groups.find((g) => g.id === id)?.name ?? bName.get(st.groups[id]?.building) ?? '?') + ')');
    const locName = (loc) => (loc.group === 'fleet' ? 'Fleet slot ' + (Number(loc.cell) + 1) : gname(loc.group) + ' ' + CELL_NAME[loc.cell]);
    const gain = (id) => { const r = rows.find((x) => x.group === id); if (!r) return ''; const du = r.best - r.now, dm = r.bestM - r.nowM; return (du >= 0 ? '+' : '') + usd(du) + '/h' + (Math.abs(dm) > 0.05 ? ' · ' + (dm > 0 ? '+' : '') + dm.toFixed(1) + ' MD/h' : ''); };
    const moves = [];
    if (adopt) for (const m of pool) {
      const a = where.get(m) ?? null, b = to.get(m) ?? null;
      if (a && b && a.group === b.group && a.cell === b.cell) continue;
      if (!a && !b) continue;
      const name = mw.name(def(m));
      const text = name + ': ' + (a ? locName(a) : 'free') + ' → ' + (b ? locName(b) : 'free');
      const why = b ? gname(b.group) + ' ' + gain(b.group) : 'it costs ' + gname(a.group) + ' ' + usd(-evalSolo(groups.find((g) => g.id === a.group), m).v) + '/h';
      moves.push({ module: m, from: a, to: b, text, why });
    }
    /** @type {any[]} */
    const steps = [
      ...moves.filter((x) => x.from).map((x) => x.from.group === 'fleet'
        ? { msg: { type: 'RemoveFleetModule', slot: Number(x.from.cell) }, module: x.module, text: 'remove ' + x.text }
        : { msg: { type: 'RemoveModule', group: x.from.group, cell: x.from.cell }, module: x.module, text: 'remove ' + x.text }),
      ...moves.filter((x) => x.to).map((x) => x.to.group === 'fleet'
        ? { msg: { type: 'InstallFleetModule', slot: Number(x.to.cell), module: x.module }, module: x.module, text: 'install ' + x.text }
        : { msg: { type: 'InstallModule', group: x.to.group, cell: x.to.cell, module: x.module }, module: x.module, text: 'install ' + x.text }),
    ];
    if (tuneResonator && !steps.length && (st.items?.[INSPIRATION_ITEM] ?? 0) >= TUNE_INSP_COST && sealStock(st) >= TUNE_SEAL_COST) {
      const countCouplings = (layout, cell, color) => {
        let hits = 0;
        for (const [a, , b, sb] of HEX_EDGES) {
          if (a !== cell) continue;
          const nbId = layout[b];
          if (nbId != null && def(nbId)?.sides?.[sb] === color) hits++;
        }
        return hits;
      };
      for (const g of groups) {
        if (g.fleet || g.lab) continue;
        const lay = target[g.id] ?? {};
        for (const [cell, m] of Object.entries(lay)) {
          const d = def(m);
          if (!d?.tunable) continue;
          const curColor = d.sides?.[0] ?? null;
          const curMatches = curColor ? countCouplings(lay, cell, curColor) : 0;
          let bestColor = null, bestMatches = curMatches;
          for (const c of COLORS) {
            if (c === curColor) continue;
            const mc = countCouplings(lay, cell, c);
            if (mc > bestMatches) { bestMatches = mc; bestColor = c; }
          }
          if (bestColor) {
            const name = d.name || mw.name(d);
            moves.push({
              module: m, from: { group: g.id, cell }, to: { group: g.id, cell },
              text: name + ': tune ' + (COLOR_NAME[curColor] ?? curColor ?? '?') + ' → ' + COLOR_NAME[bestColor],
              why: gname(g.id) + ' ' + curMatches + ' → ' + bestMatches + ' couplings (1,500 Insp + 1 Seal)',
            });
            steps.push({ msg: { type: 'TuneModule', module: m, color: bestColor }, module: m, text: 'tune ' + name + ' to ' + COLOR_NAME[bestColor] });
            break;
          }
        }
        if (steps.length) break;
      }
    }
    return { target, moves, steps, cur, best: adopt ? top : cur, top, curM, topM, rows, adopt, drawsPct: drawsOut };
  }

  function plan(st, catalog, engine, opts = {}) {
    const gen = planGen(st, catalog, engine, { ...opts, budgetMs: opts.budgetMs ?? 200 });
    for (;;) {
      const res = gen.next();
      if (res.done) return res.value;
    }
  }

  async function planAsync(st, catalog, engine, opts = {}) {
    const clock = () => globalThis.performance?.now?.() ?? Date.now();
    const gen = planGen(st, catalog, engine, { ...opts, budgetMs: opts.budgetMs ?? 400 });
    let sliceAt = clock();
    for (;;) {
      const res = gen.next();
      if (res.done) return res.value;
      if (clock() - sliceAt >= 12) {
        await new Promise((r) => setTimeout(r, 0));
        if (unloaded) return null;
        sliceAt = clock();
      }
    }
  }

  const isFleetStep = (s) => s.msg.type === 'RemoveFleetModule' || s.msg.type === 'InstallFleetModule';
  const isRemoveStep = (s) => s.msg.type === 'RemoveModule' || s.msg.type === 'RemoveFleetModule';
  const isTuneStep = (s) => s.msg.type === 'TuneModule';
  const cellOf = (st, s) => (isFleetStep(s)
    ? (fleetCells(st).find(([slot]) => Number(slot) === Number(s.msg.slot))?.[1] ?? null)
    : modId(st.groups?.[s.msg.group]?.modules?.[s.msg.cell]));
  const defOf = (st, id) => st?.module_defs?.[id] ?? st?.module_defs?.[String(id)] ?? null;
  const done = (st, s) => (isTuneStep(s)
    ? defOf(st, s.module)?.sides === s.msg.color.repeat(6)
    : isRemoveStep(s) ? !same(cellOf(st, s), s.module) : same(cellOf(st, s), s.module));
  const valid = (st, s) => (isTuneStep(s)
    ? !!defOf(st, s.module)?.tunable && (st?.items?.[INSPIRATION_ITEM] ?? 0) >= TUNE_INSP_COST && sealStock(st) >= TUNE_SEAL_COST && defOf(st, s.module)?.sides !== s.msg.color.repeat(6)
    : isRemoveStep(s) ? same(cellOf(st, s), s.module)
    : cellOf(st, s) == null && freeModules(st).some((d) => same(d.id, s.module)));

  let unloaded = false, busy = false, loopTimer = null, job = null, fails = 0, retryAt = 0, lastSig = '', lastAt = 0, uiRev = 1;
  const info = { note: 'Starting', cur: null, best: null, moves: [] };
  const log = [];
  const note = (kind, text) => { core.ledger.add(TAG, kind, text); log.push(new Date().toLocaleTimeString() + ' ' + text); if (log.length > 12) log.shift(); uiRev++; };
  function read(fresh = false) {
    const { ws, st, catalog, engine } = core.walk(fresh);
    if (!st || !catalog) return null;
    return { ws, st, catalog, engine, wsOpen: ws?.readyState === 1, mutTick: st.ssi?.last_user_mutation_tick ?? 0 };
  }
  const midMove = () => !!job && job.steps.some((s) => (s.msg.type === 'InstallModule' || s.msg.type === 'InstallFleetModule') && job.removed.has(s.module));
  function sigOf(st) {
    let s = '';
    for (const [id, g] of Object.entries(st.groups ?? {})) {
      s += 'g' + id + ':' + g.count + ',' + g.recipe + ',' + (g.paused ? 1 : 0);
      if (g.modules) for (const [c, m] of Object.entries(g.modules)) s += ';' + c + '=' + modId(m);
      s += '|';
    }
    for (const [id, d] of Object.entries(st.module_defs ?? {})) s += 'd' + id + ':' + (d?.sides ?? '') + '|';
    if (st.fleet_modules) s += 'f:' + st.fleet_modules.join(',') + '|';
    s += 'fs:' + (st.fleet_speed ?? '') + '|';
    if (st.hq?.nodes) for (const [k, v] of Object.entries(st.hq.nodes)) s += 'h' + k + ':' + v + ',';
    if (Array.isArray(st.achievements)) s += 'a:' + st.achievements.join(',');
    s += '|i:' + ((st.items?.[INSPIRATION_ITEM] ?? 0) >= TUNE_INSP_COST) + ',' + (sealStock(st) >= TUNE_SEAL_COST);
    for (const sh of st.shipments ?? []) if ((sh.trucks ?? 0) > 0) s += '|s:' + (sh.from_region ?? sh.region ?? 0) + ',' + (sh.corp_region ?? 0) + ',' + sh.trucks + ',' + sh.transit;
    return s;
  }

  async function step(now = Date.now()) {
    if (busy || unloaded) return;
    busy = true;
    try {
      let r = read(true);
      if (!r) { info.note = 'Waiting for the game'; return; }
      if (typeof r.engine?.moduleReport !== 'function') { info.note = 'The game engine is not readable: nothing to score modules with'; return; }
      if (job && !conf.on && !midMove()) job = null;
      if (!job) {
        if (!conf.on) { info.note = 'Off'; info.moves = []; return; }
        const sig = sigOf(r.st);
        if (sig === lastSig && now - lastAt < cfg.replanMs) return;
        if (HAS_DOM) {
          await new Promise((res) => setTimeout(res, 0));
          if (unloaded) return;
          r = read(true);
          if (!r) { info.note = 'Waiting for the game'; return; }
          if (typeof r.engine?.moduleReport !== 'function') { info.note = 'The game engine is not readable: nothing to score modules with'; return; }
        }
        const p = await planAsync(r.st, r.catalog, r.engine);
        if (unloaded || !p) return;
        lastSig = sigOf(r.st); lastAt = Date.now();
        drawsMemo = p.drawsPct;
        Object.assign(info, { cur: p.cur, best: p.top, curM: p.curM, bestM: p.topM, moves: p.moves, note: p.moves.length ? '' : p.top > p.cur + 1e-6 ? 'Best layout adds under ' + cfg.margin * 100 + '%: left as it is' : 'Every module is where it adds the most' });
        if (!p.steps.length) return;
        job = { steps: p.steps, removed: new Set() };
        note('info', 'new layout: ' + usd(p.cur) + '/h → ' + usd(p.top) + '/h from modules, ' + p.moves.length + ' move' + (p.moves.length > 1 ? 's' : ''));
        r = read(true);
        if (!r || unloaded) return;
      }
      if (now < retryAt) { info.note = 'Retrying in ' + Math.ceil((retryAt - now) / 1000) + ' s'; return; }
      const s = job.steps[0];
      if (done(r.st, s)) { job.steps.shift(); if (s.msg.type === 'RemoveModule') job.removed.add(s.module); }
      else if (!valid(r.st, s)) { note('info', 'the sockets changed under the plan (' + s.text + '): planning again'); job = null; lastSig = ''; }
      else {
        if (!r.wsOpen) { info.note = 'Waiting for the game connection'; return; }
        const d0 = core.markSend(r.mutTick);
        r.ws.send(JSON.stringify(s.msg));
        let ok = null;
        try { ok = await core.waitConfirm({ read, d0, timeoutMs: cfg.confirmMs, pred: (x) => done(x.st, s), closed: () => { throw new Error('socket closed'); } }); } catch { ok = null; }
        if (ok) {
          fails = 0; retryAt = 0;
          job.steps.shift();
          if (s.msg.type === 'RemoveModule') job.removed.add(s.module);
          note('action', s.text);
        } else if (core.link().state === 'open') {
          fails++;
          retryAt = now + Math.min(60000, cfg.backoffMs * 2 ** fails);
          note('fail', 'not confirmed: ' + s.text + ' (' + fails + '/' + MAX_FAILS + ')');
          if (fails >= MAX_FAILS) { fails = 0; retryAt = now + 600000; note('fail', 'the server did not apply ' + MAX_FAILS + ' changes in a row; trying again in 10 min'); }
        }
      }
      if (job && !job.steps.length) { job = null; lastSig = ''; }
      info.moves = job ? info.moves : [];
      info.note = job ? (conf.on ? '' : 'Finishing the move in progress, then off') : info.note;
    } catch (e) { console.error('[autoModules]', e); }
    finally { busy = false; uiRev++; render(); ensureLoop(); }
  }

  function ensureLoop() {
    const want = (conf.on || midMove()) && !unloaded;
    if (want && !loopTimer) loopTimer = core.every(cfg.cycleMs, step);
    else if (!want && loopTimer) { loopTimer(); loopTimer = null; }
  }
  function save() { core.settings(KEY).save(conf); }
  function set(on) {
    on = !!on;
    if (conf.on === on) return on;
    conf.on = on; save();
    lastSig = ''; uiRev++;
    note('info', 'Auto modules ' + (on ? 'on' : midMove() ? 'off after the move in progress' : 'off'));
    ensureLoop(); render();
    return on;
  }
  function setFleet(on) {
    on = !!on;
    if (conf.fleet === on) return on;
    conf.fleet = on; save();
    lastSig = ''; uiRev++;
    note('info', 'Include fleet ' + (on ? 'on' : 'off'));
    ensureLoop(); render();
    return on;
  }
  function setTuneResonator(on) {
    on = !!on;
    if (conf.tuneResonator === on) return on;
    conf.tuneResonator = on; save();
    lastSig = ''; uiRev++;
    note('info', 'Tune Resonator ' + (on ? 'on' : 'off'));
    ensureLoop(); render();
    return on;
  }
  const status = () => (conf.on ? 'on' : 'off') + ': ' + (info.cur != null ? usd(info.cur) + '/h from modules, best ' + usd(info.best) + '/h' : '') + (info.moves.length ? '; ' + info.moves.length + ' move(s) pending' : '') + (info.note ? '; ' + info.note : '');

  const CSS = '.am-box{margin:0 0 12px;padding:10px 12px;border:1px solid var(--border,rgba(255,255,255,.12));border-radius:8px;background:var(--surface-2,rgba(255,255,255,.03));font-size:12px;line-height:1.45}' +
    '.am-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.am-val{color:var(--ink-2,#b6b6ba);font-variant-numeric:tabular-nums}' +
    '.am-sw{display:inline-flex;align-items:center;gap:6px;cursor:pointer;user-select:none;font-weight:600}.am-sw input{position:absolute;opacity:0;width:0;height:0}' +
    '.am-opt{display:inline-flex;align-items:center;gap:5px;cursor:pointer;user-select:none;color:var(--ink-2,#b6b6ba)}' +
    '.am-track{width:26px;height:14px;border-radius:7px;background:var(--surface-3,#27272a);border:1px solid var(--border,rgba(255,255,255,.18));position:relative;transition:background .15s}' +
    '.am-track::after{content:"";position:absolute;top:1px;left:1px;width:10px;height:10px;border-radius:50%;background:var(--ink-2,#b6b6ba);transition:transform .15s}' +
    '.am-sw input:checked+.am-track{background:var(--status-good,#22b573);border-color:transparent}.am-sw input:checked+.am-track::after{transform:translateX(12px);background:#fff}' +
    '.am-sw input:focus-visible+.am-track{outline:2px solid var(--accent,#5b8def);outline-offset:2px}' +
    '.am-list{margin:6px 0 0;padding-left:18px}.am-muted{color:var(--muted,#808086)}' +
    '@media (prefers-reduced-motion:reduce){.am-track,.am-track::after{transition:none}}';
  let styleEl = null, domOff = null, box = null, mounted = false, lastUiRev = -1;
  const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  function modulesPanel() {
    for (const hd of document.querySelectorAll('section.panel > .panel-head')) if (hd.querySelector(':scope > h2')?.textContent.trim() === 'Modules') return hd.parentElement;
    return null;
  }
  function inject() {
    if (!HAS_DOM || unloaded || !mounted || core.ui.isHidden?.()) return;
    const panel = box?.isConnected ? box.parentElement : modulesPanel();
    if (!panel) { box?.remove(); return; }
    const head = panel.querySelector(':scope > .panel-head');
    if (!box) {
      const input = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Auto modules', onchange: (e) => set(e.target.checked) });
      const fleetIn = h('input', { type: 'checkbox', 'aria-label': 'Include fleet', 'data-am': 'fleet', onchange: (e) => setFleet(e.target.checked) });
      const tuneIn = h('input', { type: 'checkbox', 'aria-label': 'Tune Resonator', 'data-am': 'tune', onchange: (e) => setTuneResonator(e.target.checked) });
      box = h('div', { class: 'am-box', 'data-am': 'box' },
        h('div', { class: 'am-head' },
          h('label', { class: 'am-sw', title: 'Arrange the modules over the group sockets for the most value per hour' }, input, h('span', { class: 'am-track' }), h('span', {}, 'Auto modules')),
          h('label', { class: 'am-opt', title: 'Include the 2 Fleet sockets on Logistics (Overclock and Refiner modules)' }, fleetIn, h('span', {}, 'Include fleet')),
          h('label', { class: 'am-opt', title: 'Automatically tune a tunable Harmonic Resonator (1,500 Inspiration + 1 Manifest Seal) when another color gives more couplings' }, tuneIn, h('span', {}, 'Tune Resonator')),
          h('span', { class: 'am-val', 'data-am': 'val' })),
        h('div', { class: 'am-muted', 'data-am': 'note', 'aria-live': 'polite' }), h('ul', { class: 'am-list', 'data-am': 'moves' }), h('ul', { class: 'am-list am-muted', 'data-am': 'log' }));
      lastUiRev = -1;
    }
    if (box.previousElementSibling !== head) { head.after(box); lastUiRev = -1; }
    if (uiRev === lastUiRev) return;
    lastUiRev = uiRev;
    const sw = box.querySelector('input[role="switch"]'); if (sw.checked !== conf.on) sw.checked = conf.on;
    const fl = box.querySelector('[data-am="fleet"]'); if (fl.checked !== conf.fleet) fl.checked = conf.fleet;
    const tn = box.querySelector('[data-am="tune"]'); if (tn.checked !== conf.tuneResonator) tn.checked = conf.tuneResonator;
    setText(box.querySelector('[data-am="val"]'), info.cur != null ? 'Modules add ' + usd(info.cur) + '/h now · best ' + usd(info.best) + '/h' + (info.bestM ? ' (MD ' + info.curM.toFixed(0) + ' → ' + info.bestM.toFixed(0) + '/h, tie-break only)' : '') : '');
    const nt = box.querySelector('[data-am="note"]'), ntTxt = info.note || '';
    setText(nt, ntTxt); if (nt.hidden !== !ntTxt) nt.hidden = !ntTxt;
    box.querySelector('[data-am="moves"]').replaceChildren(...info.moves.map((m) => h('li', {}, m.text + ' · ' + m.why)));
    box.querySelector('[data-am="log"]').replaceChildren(...log.slice(-6).map((l) => h('li', {}, l)));
  }
  const render = () => { if (mounted && !unloaded) inject(); };
  function mountUi() {
    mounted = true;
    styleEl = h('style', { id: 'am-style' }, CSS);
    document.head.append(styleEl);
    domOff = core.ui.onDom(inject);
    inject();
  }

  { const o = core.settings(KEY).load(); if (typeof o?.on === 'boolean') conf.on = o.on; if (typeof o?.fleet === 'boolean') conf.fleet = o.fleet; if (typeof o?.tuneResonator === 'boolean') conf.tuneResonator = o.tuneResonator; }
  W.autoModules = {
    set, setFleet, setTuneResonator, stop: () => set(false), status, cfg, conf, drawsPct,
    get running() { return conf.on || midMove(); },
    plan: () => { const r = read(true); return r?.engine?.moduleReport ? plan(r.st, r.catalog, r.engine) : null; },
    exportCfg: () => ({ on: conf.on, fleet: conf.fleet, tuneResonator: conf.tuneResonator }),
    importCfg(o) {
      const applied = [], skipped = [];
      if (typeof o?.on === 'boolean') { set(o.on); applied.push('on'); } else skipped.push('on');
      if (typeof o?.fleet === 'boolean') { setFleet(o.fleet); applied.push('fleet'); }
      if (typeof o?.tuneResonator === 'boolean') { setTuneResonator(o.tuneResonator); applied.push('tuneResonator'); }
      return { applied, skipped };
    },
    _plan: plan, _step: step, _info: info, _achievementLayout: (st, catalog) => {
      const defs = st.module_defs ?? {};
      const def = (id) => defs[id] ?? defs[String(id)] ?? null;
      const groups = Object.entries(st.groups ?? {}).filter(([, g]) => g.count > 0 && !g.paused && g.recipe != null).map(([id, g]) => {
        const fixed = {}, cur = {};
        for (const [cell, m] of usedCells(g)) { const d = def(modId(m)); (d && movable(d) ? cur : fixed)[cell] = modId(m); }
        return { id: Number(id), building: g.building, fixed, cur, open: CELLS.filter((c) => !(c in fixed)) };
      });
      const pool = [...freeModules(st).filter(movable).map((d) => d.id), ...groups.flatMap((g) => Object.values(g.cur))];
      return achievementLayout(st, groups, pool, def);
    },
    _unload() { unloaded = true; loopTimer?.(); loopTimer = null; domOff?.(); styleEl?.remove(); box?.remove(); mounted = false; },
  };
  ensureLoop();
  if (HAS_DOM) (async () => {
    while (!document.querySelector('.primary-navigation')) { if (unloaded) return; await core.sleep(500); }
    if (unloaded) return;
    mountUi();
  })();
  return W.autoModules;
}
