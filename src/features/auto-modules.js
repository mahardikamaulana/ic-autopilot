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
  const CELLS = ['0,-1', '1,-1', '-1,0', '1,0', '-1,1', '0,1'];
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

  function achievementLayout(st, groups, pool, def) {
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
        for (const g of groups) {
          if (g.fleet || g.lab || g.open.length + Object.keys(g.fixed).length !== 6) continue;
          if (Object.values(g.fixed).some((id) => !sidesOf(id)) || !edgesOk(g.fixed)) continue;
          const placed = { ...g.fixed }, used = new Set(Object.values(g.fixed));
          let visits = 0, solved = null;
          const dfs = (idx) => {
            if (solved || ++visits > 5000) return;
            if (idx === g.open.length) { solved = Object.fromEntries(g.open.map((c) => [c, placed[c]])); return; }
            const cell = g.open[idx];
            for (const id of sideCands) {
              if (used.has(id)) continue;
              placed[cell] = id;
              if (edgesOk(placed)) { used.add(id); dfs(idx + 1); used.delete(id); if (solved) return; }
              delete placed[cell];
            }
          };
          dfs(0);
          if (solved) return { achId: 29, group: g, cells: solved };
        }
      }
    }
    return null;
  }

  function plan(st, catalog, engine, { margin = cfg.margin, fleet = conf.fleet, achievements = conf.achievements, tuneResonator = conf.tuneResonator } = {}) {
    const items = new Map((catalog.items ?? []).map((i) => [i.id, i.base_value ?? 0]));
    const recipes = new Map((catalog.recipes ?? []).map((r) => [r.id, r]));
    const bName = new Map((catalog.buildings ?? []).map((b) => [b.id, b.name]));
    const defs = st.module_defs ?? {};
    const def = (id) => defs[id] ?? defs[String(id)] ?? null;
    const memo = new Map();
    const report = (b, layout) => {
      const k = b + JSON.stringify(layout);
      if (!memo.has(k)) memo.set(k, JSON.parse(engine.moduleReport(b, JSON.stringify(layout))));
      return memo.get(k);
    };
    const bOf = new Map((catalog.buildings ?? []).map((b) => [b.id, b]));
    const isLab = (g) => bName.get(g.building) === 'Manufacturing Lab';
    const retail = new Set(Object.values(st.groups ?? {}).filter((g) => !g.paused && Array.isArray(g.assortment)).flatMap((g) => g.assortment));
    const worth = (list, mult = (/** @type {any} */ _id) => 1) => (list ?? []).reduce((a, x) => a + x.amount * (items.get(x.item) ?? 0) * mult(x.item), 0);
    const sumQ = (layout, k) => Object.values(layout).reduce((a, id) => a + pctOf(def(id), k), 0);
    const projects = Object.values(st.mfg_research ?? {}).filter((x) => x && COST[x.tier] != null);
    const projTicks = (product) => {
      const ts = (catalog.recipes ?? []).filter((r) => r.inputs?.length && r.outputs?.some((o) => o.item === product)).map((r) => r.ticks);
      return Math.min(86400, Math.max(7200, (ts.length ? Math.min(...ts) : 240) * 4));
    };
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

    const groups = [];
    for (const [id, g] of Object.entries(st.groups ?? {})) {
      const rc = g.recipe != null ? st.recipes?.[String(g.recipe)] ?? recipes.get(g.recipe) : null;
      if (!(g.count > 0) || g.paused || (!rc && !isLab(g))) continue;
      const fixed = {}, cur = {};
      for (const [cell, m] of usedCells(g)) { const d = def(modId(m)); (d && movable(d) ? cur : fixed)[cell] = modId(m); }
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
    const bestMemo = new Map();
    function best(g, ids) {
      const key = g.id + ':' + [...ids].sort((a, b) => a - b).join(',');
      if (bestMemo.has(key)) return bestMemo.get(key);
      if (g.fleet) {
        if (ids.length > g.open.length || ids.some((m) => !FLEET_KINDS.has(def(m)?.kind))) {
          const r = { v: -Infinity, cells: {} };
          bestMemo.set(key, r);
          return r;
        }
        const cells = {}, keep = new Set();
        for (const [slot, m] of Object.entries(g.cur)) if (ids.includes(m)) { cells[slot] = m; keep.add(m); }
        let idx = 0;
        for (const m of ids) if (!keep.has(m)) { while (idx < g.open.length && g.open[idx] in cells) idx++; if (idx < g.open.length) cells[g.open[idx++]] = m; }
        const r = { v: val(g, { ...g.fixed, ...cells }), cells };
        bestMemo.set(key, r);
        return r;
      }
      let top = null;
      const curCells = Object.fromEntries(Object.entries(g.cur).filter(([, m]) => ids.includes(m)));
      if (Object.keys(curCells).length === ids.length) top = { v: val(g, { ...g.fixed, ...curCells }), cells: curCells };
      const pick = (i, used, cells) => {
        if (i === ids.length) { const v = val(g, { ...g.fixed, ...cells }); if (!top || v > top.v + 1e-9) top = { v, cells: { ...cells } }; return; }
        for (const c of g.open) if (!used.has(c)) { used.add(c); cells[c] = ids[i]; pick(i + 1, used, cells); delete cells[c]; used.delete(c); }
      };
      if (ids.length <= g.open.length) pick(0, new Set(), {});
      const r = top ?? { v: -Infinity, cells: {} };
      bestMemo.set(key, r);
      return r;
    }

    const on = new Map(pool.map((m) => [m, -1]));
    const setOf = (gi) => [...on].filter(([, x]) => x === gi).map(([m]) => m);
    const sv = (gi, ids) => (gi < 0 ? 0 : best(groups[gi], ids).v);
    const solo = (m) => Math.max(0, ...groups.map((g) => best(g, [m]).v));
    for (const m of [...pool].sort((a, b) => solo(b) - solo(a) || a - b)) {
      let bi = -1, bd = 1e-9;
      groups.forEach((g, gi) => { const s = setOf(gi); if (s.length >= g.open.length) return; const d = sv(gi, [...s, m]) - sv(gi, s); if (d > bd) { bd = d; bi = gi; } });
      on.set(m, bi);
    }
    for (let round = 0; round < 200; round++) {
      let bestD = 1e-6, apply = null;
      for (const m of pool) {
        const a = on.get(m), sa = setOf(a), sa2 = sa.filter((x) => x !== m), da = sv(a, sa2) - sv(a, sa);
        for (let b = -1; b < groups.length; b++) {
          if (b === a) continue;
          const sb = setOf(b);
          if (b >= 0 && sb.length < groups[b].open.length) { const d = da + sv(b, [...sb, m]) - sv(b, sb); if (d > bestD) { bestD = d; apply = [[m, b]]; } }
          else if (b < 0) { if (da > bestD) { bestD = da; apply = [[m, -1]]; } }
          for (const n of sb) {
            if (n <= m && a !== -1 && b !== -1) continue;
            const d = sv(a, [...sa2, n]) - sv(a, sa) + sv(b, [...sb.filter((x) => x !== n), m]) - sv(b, sb);
            if (d > bestD) { bestD = d; apply = [[m, b], [n, a]]; }
          }
        }
      }
      if (!apply) break;
      for (const [m, gi] of apply) on.set(m, gi);
    }

    const bestCells = {}, rows = [];
    let cur = 0, top = 0, curM = 0, topM = 0;
    groups.forEach((g, gi) => {
      const s = setOf(gi), b = best(g, s), nowL = { ...g.fixed, ...g.cur }, now = val(g, nowL);
      const sameSet = s.length === Object.keys(g.cur).length && s.every((m) => Object.values(g.cur).includes(m));
      const cells = sameSet && b.v - now < margin * Math.abs(now) ? g.cur : b.cells;
      const pn = parts(g, nowL), pb = cells === g.cur ? pn : parts(g, { ...g.fixed, ...cells });
      bestCells[g.id] = cells;
      rows.push({ group: g.id, name: g.name, now: pn.u, best: pb.u, nowM: pn.m, bestM: pb.m });
      cur += pn.u; top += pb.u; curM += pn.m; topM += pb.m;
    });
    const achPlan = achievements && st.achievements != null ? achievementLayout(st, groups, pool, def) : null;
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
      const why = b ? gname(b.group) + ' ' + gain(b.group) : 'it costs ' + gname(a.group) + ' ' + usd(-best(groups.find((g) => g.id === a.group), [m]).v) + '/h';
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

  let unloaded = false, busy = false, loopTimer = null, job = null, fails = 0, retryAt = 0, lastSig = '', lastAt = 0;
  const info = { note: 'Starting', cur: null, best: null, moves: [] };
  const log = [];
  const note = (kind, text) => { core.ledger.add(TAG, kind, text); log.push(new Date().toLocaleTimeString() + ' ' + text); if (log.length > 12) log.shift(); };
  function read(fresh = false) {
    const { ws, st, catalog, engine } = core.walk(fresh);
    if (!st || !catalog) return null;
    return { ws, st, catalog, engine, wsOpen: ws?.readyState === 1, mutTick: st.ssi?.last_user_mutation_tick ?? 0 };
  }
  const midMove = () => !!job && job.steps.some((s) => (s.msg.type === 'InstallModule' || s.msg.type === 'InstallFleetModule') && job.removed.has(s.module));
  const sigOf = (st) => JSON.stringify([
    Object.entries(st.groups ?? {}).map(([id, g]) => [id, g.count, g.recipe, g.paused, g.modules]),
    Object.entries(st.module_defs ?? {}).map(([id, d]) => [id, d?.sides]),
    st.fleet_modules,
    st.fleet_speed,
    st.hq?.nodes,
    st.achievements,
    (st.items?.[INSPIRATION_ITEM] ?? 0) >= TUNE_INSP_COST,
    sealStock(st) >= TUNE_SEAL_COST,
    (st.shipments ?? []).filter((s) => (s.trucks ?? 0) > 0).map((s) => [s.from_region ?? s.region ?? 0, s.corp_region ?? 0, s.trucks, s.transit]),
  ]);

  async function step(now = Date.now()) {
    if (busy || unloaded) return;
    busy = true;
    try {
      const r = read(true);
      if (!r) { info.note = 'Waiting for the game'; return; }
      if (typeof r.engine?.moduleReport !== 'function') { info.note = 'The game engine is not readable: nothing to score modules with'; return; }
      if (job && !conf.on && !midMove()) job = null;
      if (!job) {
        if (!conf.on) { info.note = 'Off'; info.moves = []; return; }
        const sig = sigOf(r.st);
        if (sig === lastSig && now - lastAt < cfg.replanMs) return;
        lastSig = sig; lastAt = now;
        const p = plan(r.st, r.catalog, r.engine);
        drawsMemo = p.drawsPct;
        Object.assign(info, { cur: p.cur, best: p.top, curM: p.curM, bestM: p.topM, moves: p.moves, note: p.moves.length ? '' : p.top > p.cur + 1e-6 ? 'Best layout adds under ' + cfg.margin * 100 + '%: left as it is' : 'Every module is where it adds the most' });
        if (!p.steps.length) return;
        job = { steps: p.steps, removed: new Set() };
        note('info', 'new layout: ' + usd(p.cur) + '/h → ' + usd(p.top) + '/h from modules, ' + p.moves.length + ' move' + (p.moves.length > 1 ? 's' : ''));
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
    finally { busy = false; render(); ensureLoop(); }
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
    lastSig = '';
    note('info', 'Auto modules ' + (on ? 'on' : midMove() ? 'off after the move in progress' : 'off'));
    ensureLoop(); render();
    return on;
  }
  function setFleet(on) {
    on = !!on;
    if (conf.fleet === on) return on;
    conf.fleet = on; save();
    lastSig = '';
    note('info', 'Include fleet ' + (on ? 'on' : 'off'));
    ensureLoop(); render();
    return on;
  }
  function setTuneResonator(on) {
    on = !!on;
    if (conf.tuneResonator === on) return on;
    conf.tuneResonator = on; save();
    lastSig = '';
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
  let styleEl = null, domOff = null, box = null, mounted = false, uiSig = '';
  function modulesPanel() {
    for (const hd of document.querySelectorAll('section.panel > .panel-head')) if (hd.querySelector(':scope > h2')?.textContent.trim() === 'Modules') return hd.parentElement;
    return null;
  }
  function inject() {
    if (!HAS_DOM || unloaded || !mounted) return;
    const panel = modulesPanel();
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
      uiSig = '';
    }
    if (box.previousElementSibling !== head) head.after(box);
    const sig = JSON.stringify([conf.on, conf.fleet, conf.tuneResonator, info, log]);
    if (sig === uiSig) return;
    uiSig = sig;
    box.querySelector('input[role="switch"]').checked = conf.on;
    box.querySelector('[data-am="fleet"]').checked = conf.fleet;
    box.querySelector('[data-am="tune"]').checked = conf.tuneResonator;
    box.querySelector('[data-am="val"]').textContent = info.cur != null ? 'Modules add ' + usd(info.cur) + '/h now · best ' + usd(info.best) + '/h' + (info.bestM ? ' (MD ' + info.curM.toFixed(0) + ' → ' + info.bestM.toFixed(0) + '/h, tie-break only)' : '') : '';
    const nt = box.querySelector('[data-am="note"]');
    nt.textContent = info.note || ''; nt.hidden = !info.note;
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
