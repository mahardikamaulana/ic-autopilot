export const REGION = 0;
export const TPS = 2;
export const TICKS_H = 3600 * TPS;
export const RATES = { power: 1000, water: 400, bandwidth: 1500 };
export const Q0 = 0.95;

export const usd = (c) => '$' + (c / 100).toLocaleString('en-US', { maximumFractionDigits: 0 });
export const pct = (x) => (x * 100).toFixed(0) + '%';
export const num = (x) => typeof x === 'number' && Number.isFinite(x);
export const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
export const qOf = (st, id, r = REGION) => { const u = st.stock?.[r]?.[id] ?? 0; return u > 0 ? (st.quality_points?.[r]?.[id] ?? 0) / u / 100 : 0; };
export const qf = (st, id, r = REGION) => { const q = qOf(st, id, r); return Q0 + 0.19 * q / (q + 10); };

export function createRetailFacts(cp, core) {
  const PD = core.plans.current().core.directors.retail, T = PD.tables;
  const MAX_SHELVES = core.plans.current().core.maxShelves;
  const RECIPE = T.goods;
  const STORE = T.store, GROUP_NAME = T.groupName, WORKSHOP = 'Workshop', FT = T.ftRecipe, FT_GROUP = T.ftGroup;
  const cfg = () => cp.cfg;
  const recipesByOutCache = new WeakMap();
  const byOut = (C) => {
    let m = recipesByOutCache.get(C);
    if (!m) {
      m = new Map();
      for (const r of Object.values(C.recipes)) {
        const outId = r.outputs?.[0]?.item;
        if (outId == null) continue;
        let arr = m.get(outId);
        if (!arr) m.set(outId, arr = []);
        arr.push(r);
      }
      recipesByOutCache.set(C, m);
    }
    return m;
  };

  function checkBoard(board, ids, reg = REGION) {
    if (!board || typeof board !== 'object') return 'no board from engine.retailJson()';
    const rows = board.shelves?.[reg] ?? board.shelves?.[String(reg)];
    if (!board.shelves || typeof board.shelves !== 'object') return 'board has no "shelves"';
    if (!rows || typeof rows !== 'object') return 'board has no region ' + reg + ' under "shelves"';
    for (const [n, id] of Object.entries(ids)) {
      const r = rows[id];
      if (!r) return 'no shelf row for ' + n + ' (item ' + id + ')';
      const miss = ['appetite', 'price'].filter((k) => !num(r[k]));
      if (miss.length) return n + ' row lacks ' + miss.join(', ');
    }
    return null;
  }

  function shareOf(board, mine, corpId, reg = REGION) {
    const all = board.ratings;
    if (all == null || (typeof all === 'object' && !Object.keys(all).length)) return 1;
    const rows = all[reg] ?? all[String(reg)];
    if (rows == null) return Object.values(all).every((x) => x && typeof x === 'object') ? 1 : null;
    if (typeof rows !== 'object' || !Object.values(rows).every(num)) return null;
    const me = 1000 + (mine ?? 0);
    const others = Object.entries(rows).filter(([k]) => String(k) !== String(corpId)).reduce((a, [, r]) => a + 1000 + r, 0);
    return me / (me + others);
  }

  function ratingOf(st, reg = REGION) {
    const r = st.retail_ratings?.[reg] ?? st.retail_ratings?.[String(reg)];
    if (r == null) return 0;
    if (num(r)) return r;
    if (r && typeof r === 'object') { const x = r[st.ssi?.corp_id]; return num(x) ? x : null; }
    return null;
  }

  function goodsOf(v, board) {
    const reg = v.region ?? REGION;
    const rows = board?.shelves?.[reg] ?? board?.shelves?.[String(reg)];
    const out = {};
    const recMap = byOut(v.C);
    if (rows && typeof rows === 'object') for (const id of Object.keys(rows)) {
      const n = v.C.items[id]?.name;
      if (!n || (cp.ENGINE_ITEMS.includes(n) && !RECIPE[n])) continue;
      const rs = (recMap.get(+id) ?? []).filter((r) => v.unlocked(v.bld(r.building).name));
      const r = rs.find((x) => x.name === RECIPE[n]) ?? rs[0];
      if (r) out[n] = r.name;
    }
    return Object.keys(out).length ? out : RECIPE;
  }

  function demandEvent(we, tick) {
    if (!we) return null;
    let j = we.parsed ?? null;
    if (!j) {
      if (!we.raw) return null;
      try { j = typeof we.raw === 'string' ? JSON.parse(we.raw) : we.raw; } catch { return /demand/i.test(String(we.raw)); }
    }
    let hit = false;
    const walk = (o) => {
      if (hit || !o || typeof o !== 'object') return;
      const end = o.ends_at ?? o.end_tick ?? o.until ?? o.expires_at;
      if (Object.values(o).some((x) => typeof x === 'string' && /demand/i.test(x)) && !(typeof end === 'number' && tick != null && end <= tick)) { hit = true; return; }
      Object.values(o).forEach(walk);
    };
    walk(j);
    return hit;
  }

  function output(v, recipeId) {
    const rc = v.C.recipes[recipeId];
    if (!rc) return { perTick: 0, runsPerB: null };
    const amt = (rc.outputs ?? [])[0]?.amount ?? 1;
    let perTick = 0, runs = 0, blds = 0;
    for (const g of v.groups) {
      if (g.recipe !== recipeId || g.paused || !(g.count > 0)) continue;
      const w = (g.work ?? []).filter((x) => x.recipe === recipeId || (g.process != null && x.recipe === g.process));
      if (w.length) for (const x of w) { perTick += x.runs * amt * (x.outputs_pct ?? 100) / 100 / rc.ticks; runs += x.runs; blds += x.buildings ?? g.count; }
      else perTick += g.count * cfg().retailRunsPerWave * amt / rc.ticks;
    }
    return { perTick, runsPerB: blds ? runs / blds : null, amt, ticks: rc.ticks };
  }

  const perBlockH = (o) => (o.ticks ? (o.runsPerB ?? cfg().retailRunsPerWave) * o.amt * TICKS_H / o.ticks : 0);
  const demandH = (g, share, mult = 1) => g.appetite / 240 * (share ?? 0) * mult * TICKS_H;

  function shelfHours(g, share, mult = 1) {
    const drain = demandH(g, share, mult) - g.outTick * TICKS_H;
    return drain > 0 ? g.stock / drain : Infinity;
  }

  const qRank = (a, b) => Number(b.q >= 0.01) - Number(a.q >= 0.01);
  const pickOrder = (gs, qFirst = false, maxShelves = MAX_SHELVES) => [...gs].sort((a, b) => (qFirst && qRank(a, b)) || b.appetite * b.unit - a.appetite * a.unit).slice(0, maxShelves);
  const rivalOk = (f, g, shelf) => (shelf.includes(g.id) ? !(g.stock < 1 && shelfHours(g, f.share, f.demandMult ?? 1) < Infinity) : shelfHours(g, f.share, f.demandMult ?? 1) >= cfg().rivalStockHours);

  function needOf(f, c) {
    f.need = f.chosen.filter((g) => g.made).map((g) => ({ g, need: Math.ceil(Math.min(f.demandH(g), g.outTick * TICKS_H) * c.stockHoursPerShelf) }));
  }

  function shelfPick(f, ctx, m) {
    if (!f.storeGroup || f.badBoard || !f.goods) return;
    const c = cfg(), shelf = f.storeGroup.assortment ?? [], now = ctx.now;
    const absent = { ...(m.get().absentSince ?? {}) };
    let changed = false;
    const keep = f.goods.filter((g) => {
      if (f.eligible(g)) { if (absent[g.id] != null) { delete absent[g.id]; changed = true; } return true; }
      if (!shelf.includes(g.id)) { if (absent[g.id] != null) { delete absent[g.id]; changed = true; } return false; }
      if (absent[g.id] == null) { absent[g.id] = now; changed = true; }
      return now - absent[g.id] < c.retailShelfDropMin * 60000;
    });
    if (changed) m.set({ absentSince: absent });
    f.keep = f.rival ? keep.filter((g) => rivalOk(f, g, shelf)) : keep;
    f.chosen = pickOrder(f.keep, f.rival, f.maxShelves ?? MAX_SHELVES);
    needOf(f, c);
  }

  function facts(v, ctx) {
    const c = cfg(), reg = v.region ?? REGION;
    const storeB = v.idB(STORE);
    const ids = {}, miss = [], recipeOf = goodsOf(v, ctx.retailBoard);
    for (const [n, rn] of Object.entries(recipeOf)) { const i = v.idI(n), r = v.idR(rn); if (i == null || r == null) miss.push(i == null ? n : rn); else ids[n] = i; }
    if (storeB == null) miss.push(STORE);
    if (miss.length) return { err: 'name not in the catalog: ' + miss.join(', ') + ' (director off until the names match)' };
    const badBoard = checkBoard(ctx.retailBoard, ids, reg);
    const storeGroup = v.groups.find((g) => g.building === storeB && g.count > 0) ?? null;
    const emptyGroup = storeGroup ? null : v.groups.find((g) => g.building === storeB) ?? null;
    const f = { storeB, ids, names: Object.keys(recipeOf), storeGroup, emptyGroup, pooled: v.pool[storeB] ?? 0, owned: v.owned(STORE), unlocked: v.unlocked(STORE), rating: ratingOf(v.st, reg), badBoard };
    if (badBoard) return f;
    const rows = ctx.retailBoard.shelves[reg] ?? ctx.retailBoard.shelves[String(reg)];
    f.share = shareOf(ctx.retailBoard, f.rating, v.st.ssi?.corp_id, reg);
    const plId = v.idI('Planks');
    f.goods = Object.keys(ids).map((n) => {
      const id = ids[n], rid = v.idR(recipeOf[n]), row = rows[id], base = v.C.items[id]?.base_value ?? 0, o = output(v, rid), rc = v.C.recipes[rid];
      return {
        name: n, id, rid, appetite: row.appetite, held: row.held, boardPrice: row.price, base,
        unit: Math.floor(base * row.price / 10000 * qf(v.st, id, reg)), q: qOf(v.st, id, reg),
        stock: v.has(n), outTick: o.perTick, blockH: perBlockH(o), made: o.perTick > 0,
        assigned: v.groups.some((g) => g.recipe === rid && g.count > 0),
        ppu: (rc?.inputs ?? []).filter((x) => x.item === plId).reduce((a, x) => a + x.amount, 0) / (rc?.outputs?.[0]?.amount || 1),
      };
    });
    f.maxShelves = core.hq?.maxShelves?.(v.st, MAX_SHELVES, v.catalog) ?? MAX_SHELVES;
    f.demandMult = core.hq?.retailDemandMult?.(v.st, v.catalog) ?? 1;
    f.eligible = (g) => g.made || g.assigned || g.stock > 0;
    f.demandH = (g) => demandH(g, f.share, f.demandMult);
    f.rival = !!storeGroup && f.share < 1 && c.rivalStockHours > 0;
    const dShare = f.storeGroup ? f.share : shareOf(ctx.retailBoard, Math.max(f.rating ?? 0, c.retailRating ?? 0), v.st.ssi?.corp_id, reg);
    f.demandPlanksH = dShare == null ? null : pickOrder(f.goods.filter((g) => g.ppu > 0), false, f.maxShelves).reduce((a, g) => a + demandH(g, dShare, f.demandMult) * g.ppu, 0);
    f.chosen = pickOrder(f.goods.filter(f.eligible), false, f.maxShelves);
    needOf(f, c);
    return f;
  }

  function billsOf(st) {
    let t = (st.isp ?? 0) * RATES.bandwidth;
    const pm = core?.powerPriceMult?.() ?? 1;
    for (const o of Object.values(st.subscriptions ?? {})) for (const [k, l] of Object.entries(o ?? {})) t += (l ?? 0) * (RATES[k] ?? 0) * (k === 'power' ? pm : 1);
    return t;
  }

  return {
    PD, MAX_SHELVES, STORE, GROUP_NAME, WORKSHOP, FT, FT_GROUP, cfg,
    checkBoard, shareOf, goodsOf, demandEvent, facts, demandH, shelfHours,
    qRank, rivalOk, needOf, shelfPick, billsOf,
  };
}
