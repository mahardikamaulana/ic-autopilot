export const REGION = 0;
export const STARTER_ACRES = 25;
export const ACRE_CAP = 360;
export const FIRST_ACRE = 5000;
export const COURIER_CU = 10000;
export const MAX_POWER = 200;

export const ID_NAMES = {
  building: {
    CAMP: 'Lumber Camp', MINE: 'Mine', QUARRY: 'Quarry', SAWMILL: 'Sawmill', SMELTER: 'Smelter', KILN: 'Kiln', WORKSHOP: 'Workshop',
    FARM: 'Farm', LAB: 'Manufacturing Lab', FACTORY: 'Factory', POWER_PLANT: 'Power Plant', PAPER_MILL: 'Paper Mill', DISPATCH: 'Dispatch Office',
  },
  recipe: {
    FELL_WOOD: 'Fell Wood', MINE_IRON: 'Mine Iron Ore', MINE_COAL: 'Mine Coal', LIMESTONE: 'Quarry Limestone', SAW_PLANKS: 'Saw Planks',
    IRON_SHEET: 'Roll Iron Sheet', FRAME_TIMBER: 'Assemble Wooden Frame', RIVET: 'Assemble Iron Frame', GROW_COTTON: 'Grow Cotton', MINE_GOLD: 'Mine Gold Ore', MIX_CONCRETE: 'Mix Concrete',
    BURN_COAL: 'Burn Coal',
  },
  item: {
    MONEY: 'Money', CD: 'Construction Data', LD: 'Logistics Data', MD: 'Manufacturing Data', RD: 'Research Data', WOOD: 'Wood', COAL: 'Coal', PLANKS: 'Planks',
    CONCRETE: 'Concrete', COTTON: 'Cotton', WFRAME: 'Wooden Frame', IFRAME: 'Iron Frame',
  },
};

export const KEY_OF = Object.fromEntries(Object.entries(ID_NAMES).map(([kind, m]) => [kind, Object.fromEntries(Object.entries(m).map(([k, n]) => [n, k]))]));
export const keyOf = (kind, name) => {
  const k = KEY_OF[kind][name];
  if (!k) throw new Error(`plan preset: unknown ${kind} "${name}" (add it to ID_NAMES)`);
  return k;
};

export function createSnapshot(core, cfg, deps) {
  const W = typeof window !== 'undefined' ? window : globalThis;
  const courierCU = () => core.courierCU?.() ?? COURIER_CU;

  let MONEY = 0, CD = 24, LD = 111, MD = 25, RD = 26;
  let WOOD = 1, COAL = 3, PLANKS = 9, CONCRETE = 14, COTTON = 76, WFRAME = 41, IFRAME = 42;
  const B = { CAMP: 0, MINE: 1, QUARRY: 2, SAWMILL: 4, SMELTER: 5, KILN: 6, WORKSHOP: 8, FARM: 10, LAB: 14, FACTORY: 15, POWER_PLANT: 19, PAPER_MILL: 23, DISPATCH: 36 };
  const R = { FELL_WOOD: 0, MINE_IRON: 1, MINE_COAL: 2, LIMESTONE: 5, SAW_PLANKS: 8, IRON_SHEET: 9, FRAME_TIMBER: 37, RIVET: 38, GROW_COTTON: 79, MINE_GOLD: 95, MIX_CONCRETE: 13, BURN_COAL: 72 };
  const FALLBACK = { building: { ...B }, recipe: { ...R }, item: { MONEY, CD, LD, MD, RD, WOOD, COAL, PLANKS, CONCRETE, COTTON, WFRAME, IFRAME } };

  const bId = (n) => B[keyOf('building', n)];
  const rId = (n) => (n == null ? null : R[keyOf('recipe', n)]);
  const iId = (n) => ({ MONEY, CD, LD, MD, RD, WOOD, COAL, PLANKS, CONCRETE, COTTON, WFRAME, IFRAME })[keyOf('item', n)];

  const idMissing = [];
  let idsOf = null;
  let onTables = null;
  const setTablesCallback = (fn) => { onTables = fn; };

  function resolveIds(c) {
    if (idsOf === c && deps.getTablesFor() === cfg.plan) return;
    idsOf = c;
    idMissing.length = 0;
    const find = (kind, list, key) => {
      const name = ID_NAMES[kind][key];
      const x = Object.values(list ?? {}).find((o) => o?.name === name);
      if (!x) idMissing.push(`${kind} "${name}"`);
      return x ? x.id : FALLBACK[kind][key];
    };
    for (const k of Object.keys(B)) B[k] = find('building', c.buildings, k);
    for (const k of Object.keys(R)) R[k] = find('recipe', c.recipes, k);
    const it = {};
    for (const k of Object.keys(ID_NAMES.item)) it[k] = find('item', c.items, k);
    ({ MONEY, CD, LD, MD, RD, WOOD, COAL, PLANKS, CONCRETE, COTTON, WFRAME, IFRAME } = it);
    onTables?.();
  }

  const planOf = (id) => core.plans.get(id);
  const PLAN = () => planOf(cfg.plan).early;

  const normCache = new WeakMap();
  function normalize(raw) {
    if (raw.byId) return raw;
    if (normCache.has(raw)) return normCache.get(raw);
    const key = (arr) => Object.fromEntries((arr ?? []).map((x) => [x.id, x]));
    const pieces = Object.fromEntries([...(raw.machines ?? []), ...(raw.belts ?? [])].map((x) => [x.item, x]));
    const c = { byId: true, items: key(raw.items), buildings: key(raw.buildings), recipes: key(raw.recipes), techs: raw.techs ?? [], pieces };
    normCache.set(raw, c);
    return c;
  }

  function snapshot(st, rawCatalog, tickNow) {
    const catalog = normalize(rawCatalog);
    resolveIds(catalog);
    const bld = (b) => catalog.buildings[b] ?? { name: `building ${b}`, cost: 0, acres: 1, build_items: [] };
    const recipe = (r) => catalog.recipes[r];
    const allGroups = Object.values(st.groups ?? {});
    const groups = Object.entries(st.groups ?? {}).map(([id, g]) => ({ id: +id, ...g })).filter((g) => (g.region ?? REGION) === REGION);
    const pool = st.building_pool?.[REGION] ?? {};
    const stock = st.stock?.[REGION] ?? {};
    const q = (st.construction && core.planner?.queued?.({ st, catalog, region: REGION })) || { owned: {}, acres: 0 };
    const queuedHere = {};
    for (const x of st.construction?.builds ?? []) if ((x.region ?? REGION) === REGION) queuedHere[x.building] = (queuedHere[x.building] ?? 0) + x.count;
    const owned = (b) => groups.filter((g) => g.building === b).reduce((a, g) => a + g.count, 0) + (pool[b] ?? 0) + (queuedHere[b] ?? 0);
    const ownedAll = (b) => allGroups.filter((g) => g.building === b).reduce((a, g) => a + g.count, 0)
      + Object.values(st.building_pool ?? {}).reduce((a, p) => a + (p?.[b] ?? 0), 0) + (q.owned[b] ?? 0);
    const equipped = (b) => groups.filter((g) => g.building === b).reduce((a, g) => a + (g.equipped ?? 0), 0);
    const running = (b, r) => groups.filter((g) => g.building === b && g.recipe === r).reduce((a, g) => a + g.count, 0);
    const runningEquipped = (b, r) => groups.filter((g) => g.building === b && g.recipe === r && !g.paused).reduce((a, g) => a + (g.equipped ?? 0), 0);
    let acresUsed = 0;
    for (const g of groups) acresUsed += bld(g.building).acres * g.count;
    for (const [b, n] of Object.entries(pool)) acresUsed += bld(+b).acres * n;
    acresUsed += q.acres;
    const landBought = st.land_bought?.[REGION] ?? 0;
    const drawOf = (b) => bld(b).draws?.power ?? 0;
    const powerNeed = Math.max(0, Math.ceil(core.powerMeasure('power', REGION, st, catalog, tickNow ?? 0, []).need - 1e-9));
    const powerHave = st.subscriptions?.[REGION]?.power ?? 0;
    const powerBought = 0;
    const inbound = {};
    for (const s of st.shipments ?? []) if (s.amount > 0 && !s.returning && s.inbound !== false && !s.to_exchange) inbound[s.item] = (inbound[s.item] ?? 0) + s.amount;
    const exch = st.exchange?.[REGION] ?? {};
    const atExchange = (item) => exch[item]?.units ?? 0;
    const autoDeliver = (st.auto_deliver ?? []).includes(REGION);
    const kitFor = (b, r) => st.layouts?.[r]?.bom ?? bld(b).default_kit ?? [];
    const items = st.items ?? {};
    return {
      st, catalog, bld, recipe, groups, pool, stock, items, inbound, atExchange, autoDeliver, kitFor, landBought, acresUsed,
      owned, ownedAll, equipped, running, runningEquipped, drawOf, powerNeed, powerHave, powerBought, tickNow,
    };
  }

  function enrich(s) {
    const { st, groups, pool, recipe, kitFor, items, stock } = s;
    const kitOwed = {};
    const owe = (list, n) => { for (const k of list) kitOwed[k.item] = (kitOwed[k.item] ?? 0) + k.amount * n; };
    for (const g of groups) if (g.count > (g.equipped ?? 0)) owe(kitFor(g.building, g.recipe), g.count - (g.equipped ?? 0));
    const madeHere = new Set(), eatPerMin = {}, makePerMin = {}, starved = [];
    for (const g of groups) {
      if (!(g.equipped > 0) || g.paused || g.recipe == null) continue;
      const r = recipe(g.recipe);
      if (!r) continue;
      for (const o of r.outputs) madeHere.add(o.item);
      const rate = st.layouts?.[g.recipe]?.fx?.rate ?? 1;
      for (const i of r.inputs) eatPerMin[i.item] = (eatPerMin[i.item] ?? 0) + i.amount * g.equipped * rate * 120 / r.ticks;
      for (const o of r.outputs) makePerMin[o.item] = (makePerMin[o.item] ?? 0) + o.amount * g.equipped * rate * 120 / r.ticks;
      if ((g.work ?? []).some((w) => w.inputs_pct != null && w.inputs_pct < 100)) starved.push(g);
    }
    Object.assign(s, {
      kitOwed, madeHere, eatPerMin, makePerMin, starved,
      money: items[MONEY] ?? 0, cd: items[CD] ?? 0,
      has: (item) => stock[item] ?? items[item] ?? 0,
      totalBuildings: groups.reduce((a, g) => a + g.count, 0) + Object.values(pool).reduce((a, n) => a + n, 0),
      unlocked: (b) => b === B.CAMP || b === B.FARM || (st.unlocked_buildings ?? []).includes(b),
      acresOwned: STARTER_ACRES + s.landBought,
      acreCap: core.hq?.acreCap?.(st, 0, s.catalog) ?? ACRE_CAP,
      freeAcres: Math.max(0, STARTER_ACRES + s.landBought - s.acresUsed),
      courierReadyAt: st.courier_ready_at ?? 0,
      courierWaitTicks: s.tickNow > 0 ? Math.max(0, (st.courier_ready_at ?? 0) - s.tickNow) : 0,
      courierFree: (s.tickNow === 0 || s.tickNow >= (st.courier_ready_at ?? 0)) && deps.nowMs() >= deps.getCourierHoldUntil(),
      research: st.research, queue: st.research_queue ?? [],
      researchIdle: !st.research && !(st.research_queue ?? []).length,
      canQueue: Array.isArray(st.research_queue) && st.research_queue.length < (core.hq?.researchQueueCap?.(st, s.catalog) ?? (st.premium ? 5 : 1)),
      nextGroupId: st.next_group_id ?? 0,
      shipId: st.next_shipment_id ?? 0, standing: st.standing_fills ?? {},
      mutTick: st.ssi?.last_user_mutation_tick ?? 0,
    });
    for (const [b, n] of Object.entries(pool)) {
      const r = deps.poolRecipe(s, +b);
      if (n && r != null) owe(kitFor(+b, r), deps.poolTake(s, +b, n));
    }
    return s;
  }

  function fullSnapshot(st, catalog, deals, orders, tickNow, engine = null) {
    const s = snapshot(st, catalog, tickNow);
    s.engine = engine;
    s.dealsKnown = Array.isArray(deals);
    s.ordersKnown = Array.isArray(orders);
    s.deals = (deals ?? []).filter((d) => d.region === REGION);
    s.orders = (orders ?? []).filter((o) => o.region === REGION && o.poster !== st.ssi?.corp_id);
    s.myOrders = (orders ?? []).filter((o) => o.region === REGION && o.poster === st.ssi?.corp_id);
    return enrich(s);
  }

  function read(fresh = false) {
    const { ws, st, catalog, deals, orders, engine, contracts } = core.walk(fresh);
    if (!st || !catalog) return null;
    core.seeTick(st.ssi?.last_user_mutation_tick);
    const s = fullSnapshot(st, catalog, deals, orders, core.nowTick(), engine);
    s.ws = ws; s.wsOpen = ws?.readyState === 1;
    if (core?.orderBook && s.wsOpen) s.ordersKnown = core.orderBook.live(REGION);
    s.autoPower = W.autoUtil?.conf?.power?.on === true;
    s.powerBought = core.bought('power', REGION, st, contracts);
    return s;
  }

  const buildCost = (s, b) => Math.round(s.bld(b).cost * (20 + s.ownedAll(b)) / 20);
  function unitValue(s, item, depth = 0) {
    const lots = (s.deals ?? []).filter((d) => d.side === 'Sell' && d.item === item).sort((x, y) => y.price / y.amount - x.price / x.amount);
    let v = 0, left = Math.max(0, depth);
    for (const d of lots) { if (left < d.amount) { v = d.price / d.amount; break; } left -= d.amount; }
    return Math.max(v, s.eatPerMin[item] > 0 ? s.catalog.items[item]?.base_value ?? 0 : 0);
  }
  function incomePerMin(s, r) {
    const rc = r != null && s.recipe(r);
    if (!rc) return 0;
    const runs = (s.st.layouts?.[r]?.fx?.rate ?? 1) * 120 / rc.ticks;
    let v = 0;
    for (const o of rc.outputs) v += o.amount * unitValue(s, o.item, s.has(o.item) + ((s.makePerMin[o.item] ?? 0) + o.amount * runs) * 60);
    for (const i of rc.inputs) v -= i.amount * unitValue(s, i.item);
    return Math.max(0, v * runs);
  }
  function acrePrice(n) { let p = FIRST_ACRE; for (let i = 0; i < n; i++) p = Math.floor(p * 41 / 40); return p; }
  function landCost(s, n) { let c = 0; for (let i = 0; i < n; i++) c += acrePrice(s.landBought + i); return c; }
  function moneyFloor(s, extraMW = 0) {
    const mw = Math.max(s.powerHave, s.powerNeed - s.powerBought) + extraMW;
    return mw > 0 ? Math.max(10000, mw * 1000 * 6 * cfg.billHours) : 0;
  }
  const powerText = (s) => `${s.powerHave} MW${s.powerBought > 0 ? ` + ${s.powerBought} MW bought` : ''} (need ${s.powerNeed})`;
  function whyNoneMade(s, item) {
    if (s.madeHere.has(item)) return '';
    const makers = s.groups.filter((g) => s.recipe(g.recipe)?.outputs.some((o) => o.item === item));
    if (!makers.length) return '';
    const paused = makers.filter((g) => g.paused);
    if (paused.length) return ` — nothing is making it: "${paused[0].name}" is paused${deps.userPaused.has(paused[0].id) ? ' by you' : ''}`;
    return ` — nothing is making it: "${makers[0].name}" has no floor kit yet`;
  }
  const usd = (c) => {
    if (!Number.isFinite(c)) return '$' + (c / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
    const cents = Math.round(Math.abs(c)), whole = Math.floor(cents / 100), rem = cents % 100;
    let s = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    if (rem) s += '.' + (rem < 10 ? '0' + rem : rem % 10 ? rem : rem / 10);
    return '$' + (c < 0 && cents ? '-' : '') + s;
  };
  const iname = (s, i) => s.catalog.items[i]?.name ?? `item ${i}`;
  const bname = (s, b) => s.bld(b)?.name ?? `building ${b}`;

  return {
    B, R, courierCU, bId, rId, iId, idMissing, resolveIds, setTablesCallback,
    planOf, PLAN, normalize, snapshot, enrich, fullSnapshot, read,
    buildCost, unitValue, incomePerMin, acrePrice, landCost, moneyFloor, powerText, whyNoneMade, usd, iname, bname,
    getIds: () => ({ MONEY, CD, LD, MD, RD, WOOD, PLANKS, COTTON, WFRAME, IFRAME }),
  };
}
