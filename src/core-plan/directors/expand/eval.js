export const BASE = [0, 100000000, 300000000, 900000000];
export const MULT = [0, 1, 3, 32];
export const CAP = [360, 60, 150, 360];
export const HOPS = [1, 2, 3, 4];
export const WS = 'Workshop';
export const CAMP = 'Lumber Camp';
export const SAW = 'Sawmill';
export const STORE = 'Retail Store';
export const TICKS_H = 7200;
export const Q0 = 0.95;
export const RATES = { power: 1000, water: 400, bandwidth: 1500 };

export const runsH = (r, rate) => rate * 3600 / (r.ticks / 2);
export const amt = (list, item) => (list ?? []).filter((x) => x.item === item).reduce((a, x) => a + x.amount, 0);
export const out1 = (r) => r.outputs?.[0]?.amount ?? 1;
export const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

export function createExpandEval(cp, core, cfg, { getKeep }) {
  const P = core.planner;
  const PC = core.plans.current().core, MAX_SHELVES = PC.maxShelves;
  const capOf = (st, lv) => core.hq?.acreCap?.(st, lv) ?? CAP[lv];
  const demandMultOf = (st) => core.hq?.retailDemandMult?.(st) ?? 1;
  const maxShelvesOf = (st) => core.hq?.maxShelves?.(st, MAX_SHELVES) ?? MAX_SHELVES;
  const NAMES = core.REGION_NAMES;
  const usd = cp._usd;

  function region(v, r) {
    const st = v.st;
    const groups = Object.entries(st.groups ?? {}).map(([id, g]) => ({ id: +id, ...g })).filter((g) => (g.region ?? 0) === r);
    const pool = st.building_pool?.[r] ?? {};
    const queued = (b) => (st.construction?.builds ?? []).filter((x) => x.building === b && (x.region ?? 0) === r).reduce((a, x) => a + x.count, 0);
    const owned = (b) => groups.filter((g) => g.building === b).reduce((a, g) => a + g.count, 0) + (pool[b] ?? 0) + queued(b);
    return { r, groups, pool, queued, owned, acres: P.regionAcres({ st, catalog: v.catalog, region: r }), level: r === 0 ? 3 : (st.charters?.[r] ?? 0), landBought: st.land_bought?.[r] ?? 0, stock: st.stock?.[r] ?? {} };
  }

  function chain(v) {
    const R = (n) => v.C.recipes[v.idR(n)], wood = R('Fell Wood'), saw = R('Saw Planks');
    const b = { ws: v.idB(WS), camps: v.idB(CAMP), saws: v.idB(SAW), store: v.idB(STORE) };
    const woodId = v.idI('Wood'), plId = v.idI('Planks');
    if (!wood || !saw || woodId == null || plId == null || Object.values(b).some((x) => x == null)) return null;
    const rate = (r) => v.st.layouts?.[r.id]?.fx?.rate ?? 1;
    return {
      b, wood, saw, plId, rate,
      acres: (k) => v.bld(b[k]).acres ?? 1,
      draw: (k) => v.bld(b[k]).draws?.power ?? 0,
      planksPerSaw: out1(saw) * runsH(saw, rate(saw)),
      woodPerSaw: amt(saw.inputs, woodId) * runsH(saw, rate(saw)),
      woodPerCamp: out1(wood) * runsH(wood, rate(wood)),
      kit: (k, r) => [...(v.bld(b[k]).build_items ?? []), ...((r && v.st.layouts?.[r.id]?.bom) ?? v.bld(b[k]).default_kit ?? [])],
    };
  }

  function shareIn(board, st, r) {
    const rows = board?.ratings?.[r] ?? board?.ratings?.[String(r)];
    if (!rows || typeof rows !== 'object' || !Object.keys(rows).length) return 1;
    const me = 1000 + (Number(st.retail_ratings?.[r]) || 0);
    return me / (me + Object.entries(rows).filter(([k]) => String(k) !== String(st.ssi?.corp_id)).reduce((a, [, x]) => a + 1000 + (Number(x) || 0), 0));
  }

  function goodsFor(v, ctx, r, ch) {
    const rows = ctx.retailBoard?.shelves?.[r] ?? ctx.retailBoard?.shelves?.[String(r)];
    if (!ctx.retail?.goods || !rows) return null;
    const share = shareIn(ctx.retailBoard, v.st, r), mult = demandMultOf(v.st);
    return ctx.retail.goods.flatMap((g) => {
      const rc = v.C.recipes[g.rid], row = rows[g.id];
      if (!rc || !row || rc.building !== ch.b.ws || !(g.ppu > 0) || !(rc.inputs ?? []).every((x) => x.item === ch.plId)) return [];
      return [{ id: g.id, name: g.name, rid: g.rid, unitCents: Math.floor((g.base ?? 0) * row.price / 10000 * Q0), planksPerUnit: g.ppu, unitsPerWorkshopHour: out1(rc) * runsH(rc, ch.rate(rc)), demandPerHour: row.appetite / 240 * share * mult * TICKS_H, floorOk: true, region: r }];
    });
  }

  const allocFor = (goods, ws, saws, ch, r, st = null) => core.retailAlloc({ goods, supply: { Planks: saws * ch.planksPerSaw }, workshops: { owned: ws, buildable: 0 }, stores: { [r]: 1 }, cfg: { maxShelves: maxShelvesOf(st), moveGainPct: 0 } });
  const priceN = (v, k, ch, n) => { let c = 0; for (let i = 0; i < n; i++) c += P.price(v.bld(ch.b[k]).cost, v.ownedAll(v.bld(ch.b[k]).name), i); return c; };
  const feeOf = (v, r, ...ships) => { const cu = core.courierCU?.(v.st) ?? 10000; return ships.reduce((a, s) => a + Object.entries(s).reduce((b, [i, n]) => b + Math.max(0, n * (v.C.items[i]?.cargo_weight ?? 1) - cu) * 5 * HOPS[r], 0), 0); };

  function billsOf(st) {
    let t = (st.isp ?? 0) * RATES.bandwidth;
    const pm = core.powerPriceMult?.() ?? 1;
    for (const o of Object.values(st.subscriptions ?? {})) for (const [k, l] of Object.entries(o ?? {})) t += (l ?? 0) * (RATES[k] ?? 0) * (k === 'power' ? pm : 1);
    return t;
  }

  function offerFor(v, ctx, r, level) {
    const ch = chain(v);
    if (!ch) return { why: 'catalog lacks the chain (Lumber Camp, Sawmill, Workshop, Retail Store, Fell Wood, Saw Planks)' };
    const goods = goodsFor(v, ctx, r, ch);
    if (!goods?.length) return { why: NAMES[r] + ': no board row for a Planks good' };
    const rg = region(v, r), capA = capOf(v.st, level);
    const best = goods.filter((g) => g.demandPerHour > 0 && g.unitsPerWorkshopHour > 0).sort((a, b) => b.unitCents * b.unitsPerWorkshopHour - a.unitCents * a.unitsPerWorkshopHour)[0];
    if (!best) return { why: NAMES[r] + ': no demand for a Planks good' };
    const plH = best.unitsPerWorkshopHour * best.planksPerUnit;
    const have = { ws: rg.owned(ch.b.ws), saws: rg.owned(ch.b.saws), camps: rg.owned(ch.b.camps), stores: rg.owned(ch.b.store) };
    const other = rg.acres.used - ['ws', 'saws', 'camps', 'stores'].reduce((a, k) => a + have[k] * ch.acres(k === 'stores' ? 'store' : k), 0);
    const stores = Math.max(1, have.stores);
    let total = null;
    for (let w = Math.max(1, have.ws); w < 1000; w++) {
      const saws = Math.max(have.saws, Math.ceil(w * plH / ch.planksPerSaw - 1e-9)), camps = Math.max(have.camps, Math.ceil(saws * ch.woodPerSaw / ch.woodPerCamp - 1e-9));
      if (other + w * ch.acres('ws') + saws * ch.acres('saws') + camps * ch.acres('camps') + stores * ch.acres('store') > capA) break;
      total = { ws: w, saws, camps, stores };
    }
    if (!total) return { why: NAMES[r] + ': one Workshop chain does not fit ' + capA + ' acres' };
    const add = { ws: total.ws - have.ws, saws: total.saws - have.saws, camps: total.camps - have.camps, stores: total.stores - have.stores };
    if (!add.ws && !add.saws && !add.camps) return { why: NAMES[r] + ': level ' + level + ' adds nothing' };
    const al = allocFor(goods, total.ws, total.saws, ch, r, v.st), al0 = have.ws ? allocFor(goods, have.ws, have.saws, ch, r, v.st) : null;
    const dph = al.dollarsPerHour - (al0?.dollarsPerHour ?? 0);
    const onR = (rid) => rg.groups.filter((g) => g.building === ch.b.ws && g.recipe === rid).reduce((a, g) => a + g.count, 0);
    const ws = {};
    let left = add.ws;
    for (const g of goods) { const n = Math.min(left, Math.max(0, (al.alloc[g.id] ?? 0) - onR(g.rid))); if (n > 0) { ws[g.rid] = onR(g.rid) + n; left -= n; } }
    if (left > 0) ws[best.rid] = (ws[best.rid] ?? onR(best.rid)) + left;
    const ship = {}, put = (list, n) => { for (const x of list) ship[x.item] = (ship[x.item] ?? 0) + x.amount * n; };
    for (const [rid, n] of Object.entries(ws)) put(ch.kit('ws', v.C.recipes[rid]), n - onR(+rid));
    put(ch.kit('camps', ch.wood), add.camps); put(ch.kit('saws', ch.saw), add.saws);
    for (const i of Object.keys(ship)) ship[i] = Math.ceil(ship[i] * (1 + cfg.expandMarginPct / 100));
    ship[ch.plId] = (ship[ch.plId] ?? 0) + Math.ceil(add.ws * plH * cfg.expandPlanksH);
    const storeShip = {};
    for (const x of v.bld(ch.b.store).build_items ?? []) storeShip[x.item] = x.amount * add.stores;
    for (const k of Object.keys(ship)) if (!(ship[k] > 0)) delete ship[k];
    const fee = feeOf(v, r, ship, storeShip);
    const charter = rg.level >= level ? 0 : BASE[r] * MULT[level];
    const land = rg.landBought < capA ? P.landCost(P.firstAcre(r), rg.landBought, capA - rg.landBought) : 0;
    const blds = priceN(v, 'ws', ch, add.ws) + priceN(v, 'camps', ch, add.camps) + priceN(v, 'saws', ch, add.saws), store = priceN(v, 'store', ch, add.stores);
    const cost = charter + land + fee + blds + store;
    const mw = Math.ceil(total.ws * ch.draw('ws') + total.stores * ch.draw('store')), newMW = Math.max(0, mw - (v.st.subscriptions?.[r]?.power ?? 0));
    const line = NAMES[r] + (rg.level ? ' charter ' + rg.level + ' -> ' + level : '') + ': ' + [charter && 'charter ' + usd(charter), land && (capA - rg.landBought) + ' acres ' + usd(land), fee && 'courier ' + usd(fee), 'buildings ' + usd(blds), store && 'store ' + usd(store)].filter(Boolean).join(' + ')
      + ' = ' + usd(cost) + ' for +' + add.ws + ' Workshops, +' + add.camps + ' Camps, +' + add.saws + ' Sawmills' + (add.stores ? ', ' + add.stores + ' store' : '') + ': +' + usd(dph * 100) + '/h, payback ' + (dph > 0 ? (cost / 100 / dph).toFixed(1) + ' h' : 'never');
    const acres = add.ws * ch.acres('ws') + add.saws * ch.acres('saws') + add.camps * ch.acres('camps') + add.stores * ch.acres('store');
    return { r, level, total, add, ws, ship, storeShip, cost, charter, land, fee, acres, dph, payback: dph > 0 ? cost / 100 / dph : Infinity, mw, newMW, line };
  }

  function shortOf(v, ctx, o) {
    /** @type {string[] & { items?: Record<string, number> }} */
    const out = [];
    const need = {}, keep = getKeep();
    out.items = {};
    for (const s of [o.ship, o.storeShip]) for (const [i, n] of Object.entries(s)) need[i] = (need[i] ?? 0) + n;
    for (const [i, n] of Object.entries(need)) {
      const res = ctx.reserveItems?.[i], kept = Number.isFinite(res) ? Math.max(0, res - (keep?.[i] ?? 0)) : 0, have = v.st.stock?.[0]?.[i] ?? 0;
      if (have - kept >= n) continue;
      out.push(n + ' ' + (v.C.items[i]?.name ?? 'item ' + i) + ' (have ' + Math.floor(have) + (kept ? ', ' + kept + ' kept by other modules' : '') + ')');
      out.items[i] = n - (have - kept);
    }
    return out;
  }

  function feedPick(v, short, i, fed = []) {
    const R = (g) => v.C.recipes[g.recipe], live = v.groups.filter((g) => !g.paused && g.count > 0 && R(g));
    if (!cfg.expandFeed || !live.some((g) => (R(g).outputs ?? []).some((x) => x.item === i))) return null;
    return live.find((g) => (R(g).inputs ?? []).some((x) => x.item === i) && !(R(g).outputs ?? []).some((x) => short[x.item] > 0) && !fed.some((f) => f.group === g.id)) ?? null;
  }

  function regionAcreCents(v) {
    let best = Infinity;
    for (let r = 1; r < NAMES.length; r++) {
      const lv = v.st.charters?.[r] ?? 0, lb = v.st.land_bought?.[r] ?? 0;
      if (lv >= 3) continue;
      const add = capOf(v.st, lv + 1) - lb;
      if (add > 0) best = Math.min(best, (BASE[r] * MULT[lv + 1] + P.landCost(P.firstAcre(r), lb, add)) / add);
    }
    return best;
  }

  return { PC, NAMES, region, chain, goodsFor, allocFor, priceN, feeOf, billsOf, offerFor, shortOf, feedPick, regionAcreCents };
}
