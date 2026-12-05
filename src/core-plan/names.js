export const REGION = 0;
export const MONEY = 0;
export const CD = 24;
export const STARTER_ACRES = 25;
export const FIRST_ACRE = 5000;
export const ACRE_CAP = 360; // FIRST_ACRE in cents
export const REFINERY_CD = 500000; // fallback when the tech tree lacks it (wiki data/tech-tree.md, 2026-11-24 patch)

export const acrePriceCents = (n) => {
  let p = FIRST_ACRE;
  for (let i = 0; i < n; i++) p = Math.floor(p * 41 / 40);
  return p;
};

export const usd = (c) => '$' + (c / 100).toLocaleString('en-US', { maximumFractionDigits: 0 });

export function createHelpers(core, cfg) {
  const P = core.planner;
  const idxRef = new WeakMap();

  function names(raw) {
    let x = idxRef.get(raw);
    if (!x) {
      const C = P.normalize(raw);
      const by = (m) => Object.fromEntries(Object.values(m ?? {}).map((e) => [e.name, e.id]));
      const pieces = Object.fromEntries([...(raw.machines ?? []), ...(raw.belts ?? [])].map((p) => [p.item, p]));
      const baseByKey = new Map();
      for (const r of Object.values(C.recipes)) {
        const out = r.outputs?.[0]?.item;
        if (r.inputs?.length && out != null) {
          const bk = r.building + ':' + out;
          if (!baseByKey.has(bk)) baseByKey.set(bk, r);
        }
      }
      x = { C, techs: raw.techs ?? [], pieces, baseByKey, b: by(C.buildings), r: by(C.recipes), i: by(C.items) };
      idxRef.set(raw, x);
    }
    return x;
  }

  // cents: $20 per new MW + 2 h of bills ($60/MW/h), times a world event's NPC power price multiplier
  const billNeed = (v, newMW) => (newMW * 2000 + (v.st.subscriptions?.[REGION]?.power ?? 0) * 12000) * (core.powerPriceMult?.() ?? 1);

  // One purchase: BuyLand (if acres), BuyBuilding, then the building into group g, else a new group of `amount` named `name`.
  function buySteps(v, b, acres, g, name, amount = 1) {
    const p0 = v.pool[b] ?? 0, l0 = v.landBought, steps = [];
    if (acres) steps.push({ msg: { type: 'BuyLand', amount: acres, region: REGION }, until: (x) => x.landBought >= l0 + acres });
    steps.push({ msg: { type: 'BuyBuilding', building: b, amount: 1, region: REGION }, until: (x) => (x.pool[b] ?? 0) >= p0 + 1 });
    if (g) {
      const c0 = g.count;
      steps.push({ msg: { type: 'AssignBuildings', group: g.id, amount: 1 }, until: (x) => (x.groups.find((y) => y.id === g.id)?.count ?? 0) >= c0 + 1 });
    } else {
      const ids = new Set(v.groups.map((x) => x.id));
      steps.push({ msg: { type: 'CreateGroup', building: b, amount, name, region: REGION }, until: (x) => x.groups.some((y) => !ids.has(y.id) && y.building === b) });
    }
    return steps;
  }

  const floorObj = (design) => {
    const cells = core?.floorDesigns?.[design];
    return cells ? Object.fromEntries(cells.split(' ').map((t) => { const [x, y, item, rot] = t.split(/[,:]/).map(Number); return [x + ',' + y, { item, rot }]; })) : null;
  };

  const floorFail = new Map();
  function floorAction(ctx, memName, key, r, obj, waitPre, act) {
    const mm = ctx.mem?.(memName), mk = memName + ':' + key, m = mm?.get?.() ?? {}, now = ctx.now ?? Date.now();
    const failAt = m.floorFail?.[key] ?? floorFail.get(mk) ?? null, retryMs = Math.max(0, cfg.floorRetryMin ?? 10) * 60000;
    if (floorFail.size > 200) {
      for (const [k, ft] of floorFail) if (ft == null || now - ft >= retryMs) floorFail.delete(k);
    }
    if (failAt != null && now - failAt < retryMs) return { wait: waitPre + ': retry in ' + Math.ceil((retryMs - (now - failAt)) / 60000) + ' min' };
    let marked = false;
    const until = (x) => {
      const ok = !!x.st.layouts?.[r.id];
      if (ok || !marked) {
        const t = ok ? null : Date.now();
        floorFail.set(mk, t);
        if (mm) mm.set({ floorFail: { ...mm.get().floorFail, [key]: t } });
      }
      marked = true;
      return ok;
    };
    return { action: { ...act, steps: [{ msg: { type: 'EditLayout', recipe: r.id, cells: obj }, until }] } };
  }

  function view(st, raw, deals = [], region = REGION) {
    const N = names(raw), C = N.C;
    const baseOf = (r) => N.baseByKey.get(r.building + ':' + r.outputs?.[0]?.item) ?? null;
    const groups = Object.entries(st.groups ?? {}).map(([id, g]) => {
      const pr = g.recipe != null && !C.recipes[g.recipe] ? st.recipes?.[g.recipe] : null, b = pr ? baseOf(pr) : null;
      return { id: +id, ...g, ...(b ? { recipe: b.id, process: g.recipe } : {}) };
    }).filter((g) => (g.region ?? 0) === region);
    const pool = st.building_pool?.[region] ?? {};
    const stock = st.stock?.[region] ?? {}, items = st.items ?? {};
    const bld = (b) => C.buildings[b] ?? { name: 'building ' + b, cost: 0, acres: 1, build_items: [] };
    const idB = (n) => N.b[n], idI = (n) => N.i[n], idR = (n) => N.r[n];
    const ownedId = (b) => groups.filter((g) => g.building === b).reduce((a, g) => a + g.count, 0) + (pool[b] ?? 0);
    const owned = (n) => (N.b[n] == null ? 0 : ownedId(N.b[n]));
    const q = P.queued({ st, catalog: raw, region });
    const ownedAll = (n) => {
      const b = N.b[n];
      if (b == null) return 0;
      let c = q.owned[b] ?? 0;
      for (const g of Object.values(st.groups ?? {})) if (g.building === b) c += g.count ?? 0;
      for (const p of Object.values(st.building_pool ?? {})) c += p?.[b] ?? 0;
      return c;
    };
    const landBought = st.land_bought?.[region] ?? 0;
    let acresUsed = q.acres;
    for (const g of groups) acresUsed += bld(g.building).acres * g.count;
    for (const [b, n] of Object.entries(pool)) acresUsed += bld(+b).acres * n;
    const acresOwned = STARTER_ACRES + landBought;
    const unlockedList = st.unlocked_buildings ?? [];
    const unlocked = (n) => N.b[n] != null && (n === 'Lumber Camp' || n === 'Farm' || unlockedList.includes(N.b[n]));
    const has = (n) => { const i = N.i[n]; return i == null ? 0 : (stock[i] ?? items[i] ?? 0); };
    const running = (bn, rn) => groups.filter((g) => g.building === N.b[bn] && g.recipe === N.r[rn] && !g.paused && g.count > 0).reduce((a, g) => a + g.count, 0);
    const cottonGroup = groups.find((g) => g.building === N.b.Farm && g.recipe === N.r['Grow Cotton'] && !g.paused);
    const engineAcres = ['Lumber Camp', 'Farm', 'Sawmill', 'Workshop'].reduce((a, n) => a + owned(n) * (N.b[n] == null ? 0 : bld(N.b[n]).acres), 0);
    const cottonBids = deals.filter((d) => d.side === 'Sell' && d.item === N.i.Cotton && (d.region ?? 0) === region && d.amount > 0);
    return {
      catalog: raw, region,
      N, C, st, groups, pool, bld, idB, idI, idR, owned, ownedAll, has, unlocked, running, cottonGroup,
      cottonBid: cottonBids.length > 0, dealsLoaded: deals.length > 0,
      cottonUnit: cottonBids.reduce((a, d) => Math.max(a, d.price / d.amount), 0) || null,
      money: items[MONEY] ?? 0, cd: items[CD] ?? 0,
      landBought, acresUsed, acresOwned, freeAcres: Math.max(0, acresOwned - acresUsed), fixedAcres: Math.max(0, acresUsed - engineAcres),
      nextAcreCents: acrePriceCents(landBought),
      research: st.research ?? null, researchIdle: !st.research && !(st.research_queue ?? []).length,
      mutTick: st.ssi?.last_user_mutation_tick ?? 0,
    };
  }

  return { names, billNeed, buySteps, floorObj, floorAction, view };
}
