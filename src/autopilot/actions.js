import { REGION, ACRE_CAP } from './snapshot.js';

export function createActions(core, cfg, S, deps) {
  const { B, courierCU, usd, iname, bname, acrePrice, landCost, buildCost, moneyFloor } = S;
  const act = (key, reason, ...steps) => ({ key, reason, steps });
  const withMeta = (meta, a) => Object.assign(a, { meta });

  const courierBackInMs = (s) => Math.max(s.courierWaitTicks * 500, deps.getCourierHoldUntil() - deps.nowMs(), 0);
  function courierEta(s) {
    const ms = courierBackInMs(s);
    return ms > 0 ? `back in ${Math.ceil(ms / 1000)} s` : 'back now';
  }

  function groupFor(s, b, r) {
    return s.groups.filter((g) => g.building === b && g.recipe === r).sort((a, z) => z.count - a.count)[0];
  }

  function assignAction(s, b, r, n) {
    const g = groupFor(s, b, r);
    if (g) {
      const c0 = g.count;
      return act(`assign:${g.id}`, `pool: assign ${n} ${bname(s, b)} → "${g.name}"`,
        { msg: { type: 'AssignBuildings', group: g.id, amount: n }, until: (x) => (x.st.groups[g.id]?.count ?? 0) >= c0 + n });
    }
    const id = s.nextGroupId, NAMES = deps.getNames();
    return act(`create:${b}:${r}`, `pool: create group "${NAMES[r]}" with ${n} ${bname(s, b)}`,
      {
        msg: { type: 'CreateGroup', building: b, amount: n, name: NAMES[r] ?? bname(s, b), region: REGION },
        until: (x) => x.st.groups[id]?.building === b && x.st.groups[id]?.recipe == null,
      },
      { msg: { type: 'SetRecipe', group: id, recipe: r }, until: (x) => x.st.groups[id]?.recipe === r });
  }

  function sellersOf(s, item, amount) {
    const it = s.catalog.items[item] ?? {};
    const cap = (it.base_value || 0) * cfg.maxBuyPrice;
    return [
      ...s.deals.filter((d) => d.side === 'Buy' && d.item === item && d.amount > 0).map((d) => {
        const n = Math.min(amount, d.amount);
        return { key: `fill:${d.id}`, n, unit: d.price / d.amount, msg: { type: 'FillDeal', deal: d.id, amount: n, hire: null, region: REGION, courier: true } };
      }),
      ...s.orders.filter((o) => o.side === 'Sell' && o.item === item && o.amount > 0).map((o) => {
        const n = Math.min(amount, o.amount);
        return { key: `order:${o.id}`, n, unit: o.unit_price * 1.02, msg: { type: 'FillOrder', order: o.id, amount: n, hire: null, region: REGION, courier: false } };
      }),
    ].filter((o) => !cap || o.unit <= cap).sort((a, z) => a.unit - z.unit);
  }

  const priceCents = (s, item, mult) => Math.max(1, Math.round((s.catalog.items[item]?.base_value ?? 0) * mult));

  function* postBuyOrder(s, item, amount, unit, why) {
    const mine = s.myOrders.find((o) => o.side === 'Buy' && o.item === item);
    if (mine) { yield { wait: `${why}: your buy order for ${mine.amount} @ ${usd(mine.unit_price)} is waiting for a player` }; return; }
    const since = deps.nowMs() - (deps.posted[item] ?? -Infinity);
    if (since < cfg.orderHoldHours * 3600000) { yield { wait: `${why}: buy order posted ${Math.round(since / 60000)} min ago, waiting for a player` }; return; }
    if (!cfg.postBuyOrders || s.money - unit * amount * 1.02 < moneyFloor(s)) return;
    const n0 = s.myOrders.length;
    yield withMeta({ item }, act(`post:${item}`, `${why}: post a buy order for ${amount} ${iname(s, item)} @ ${usd(unit)} (escrows ${usd(unit * amount)})`,
      {
        msg: { type: 'PostOrder', side: 'Buy', item, amount, unit_price: unit, region: REGION },
        until: (x) => x.myOrders.length > n0 || x.myOrders.some((o) => o.side === 'Buy' && o.item === item),
      }));
  }

  function* floorPartBuys(s, item, need, why) {
    if (!(cfg.floorBuyMult > 0) || need <= 0) return;
    s.bookWanted = true;
    if (!s.ordersKnown) { yield { wait: `${why}: player order book not loaded yet` }; return; }
    const it = s.catalog.items[item] ?? {};
    const amount = Math.max(1, Math.min(Math.ceil(need), Math.floor(courierCU() / (it.cargo_weight || 1))));
    const cap = priceCents(s, item, cfg.floorBuyMult);
    const offers = s.orders.filter((o) => o.side === 'Sell' && o.item === item && o.unit_price * 1.02 <= cap).sort((a, z) => a.unit_price - z.unit_price);
    for (const o of offers) {
      const n = Math.min(amount, o.amount);
      const cost = Math.ceil(o.unit_price * 1.02 * n);
      if (s.money - cost < moneyFloor(s)) { yield { wait: `${why}: need ${usd(cost)} for ${n} ${iname(s, item)}` }; return; }
      const m0 = s.money, u0 = s.atExchange(item);
      yield act(`order:${o.id}`, `${why}: buy ${n} ${iname(s, item)} from a player @ ${usd(o.unit_price)} (lands at the Exchange)`,
        { msg: { type: 'FillOrder', order: o.id, amount: n, hire: null, region: REGION, courier: false }, until: (x) => x.atExchange(item) > u0 || x.money < m0 - cost / 2 });
    }
    if (!s.madeHere.has(item)) yield* postBuyOrder(s, item, amount, cap, why);
  }

  function* buyActions(s, item, need, why) {
    const it = s.catalog.items[item] ?? {};
    const amount = Math.max(1, Math.min(Math.ceil(need), Math.floor(courierCU() / (it.cargo_weight || 1))));
    s.bookWanted = true;
    if (!s.dealsKnown) { yield { wait: `${why}: market board not loaded (open the Market page once)` }; return; }
    if (!s.ordersKnown) { yield { wait: `${why}: player order book not loaded yet` }; return; }
    const offers = sellersOf(s, item, amount);
    if (!offers.length) {
      yield* postBuyOrder(s, item, amount, priceCents(s, item, cfg.buyOrderMult), `no seller for ${iname(s, item)}`);
      yield { wait: `no seller for ${Math.ceil(need)} ${iname(s, item)} under ${cfg.maxBuyPrice}× base (buy it by hand)` };
      return;
    }
    for (const o of offers) {
      const cost = Math.ceil(o.unit * o.n);
      if (s.money - cost < moneyFloor(s)) { yield { wait: `${why}: need ${usd(cost)} for ${o.n} ${iname(s, item)}` }; return; }
      if (o.msg.courier && !s.courierFree) { yield { wait: `courier busy (${courierEta(s)}): ${why}` }; return; }
      const id0 = s.shipId, m0 = s.money, u0 = s.atExchange(item);
      yield act(o.key, `${why}: buy ${o.n} ${iname(s, item)} for ~${usd(cost)}`,
        { msg: o.msg, until: (x) => x.shipId > id0 || x.atExchange(item) > u0 || x.money < m0 - cost / 2 });
    }
  }

  const transferMsg = (item, amount, toExchange, listCents = null) => ({
    type: 'TransferStock', from: REGION, to: REGION, item, amount,
    courier: true, from_exchange: !toExchange, to_exchange: toExchange, list_price: toExchange ? listCents : null,
  });

  function* withdrawActions(s, item, want, why) {
    if (s.autoDeliver) return;
    const load = Math.floor(courierCU() / (s.catalog.items[item]?.cargo_weight || 1));
    const n = Math.min(s.atExchange(item), Math.ceil(want - s.has(item) - (s.inbound[item] ?? 0)), load);
    if (!(n > 0)) return;
    if (!s.courierFree) { yield { wait: `courier busy (${courierEta(s)}): ${why}: withdraw ${n} ${iname(s, item)} from the Exchange` }; return; }
    const id0 = s.shipId, u0 = s.atExchange(item);
    yield act(`withdraw:${item}`, `${why}: withdraw ${n} ${iname(s, item)} from the Exchange`,
      { msg: transferMsg(item, n, false), until: (x) => x.shipId > id0 || x.atExchange(item) < u0 });
  }

  function* floorActions(s) {
    if (!cfg.floorUpgrades) return;
    for (const f of deps.floorPlans(s)) {
      if (!f.upgrade) continue;
      const label = `floorplan ${f.task}: x${f.cur.rate} → x${f.best.rate} (${f.best.name}${f.best.scored ? ', scored live' : ''}) on ${f.buildings} building(s)`;
      const block = deps.floorBlock(s, f);
      if (block) {
        for (const [i, n] of block.short) {
          yield* withdrawActions(s, +i, n, `parts for ${f.task} floorplan`);
          yield* floorPartBuys(s, +i, n - s.has(+i) - (s.inbound[+i] ?? 0) - s.atExchange(+i), `parts for ${f.task} floorplan`);
        }
        yield { wait: `${label}: ${block.why}` };
        continue;
      }
      const key = f.best.key, cells = f.best.cells, r = f.r;
      const parts = Object.entries(f.delta).map(([i, n]) => `${n} ${iname(s, +i)}`).join(', ') || 'no extra parts';
      yield withMeta({ r, rate: f.best.rate }, act(`floor:${r}`, `${label}, uses ${parts}`,
        { msg: { type: 'EditLayout', recipe: r, cells }, until: (x) => deps.cellsKey(x.st.layouts?.[r]?.cells) === key }));
    }
  }

  function reserveFor(s, item, t, targets) {
    const amt = (list) => (list ?? []).find((i) => i.item === item)?.amount ?? 0;
    const nt = deps.nextTech(s);
    let r = nt ? amt(s.bld(nt.b).build_items) : 0;
    for (const u of targets) { if (u === t) break; r += amt(s.bld(u.b).build_items); }
    return r;
  }

  function sellReserve(s, item) {
    const SELL = deps.getSell();
    const amt = (list) => (list ?? []).find((i) => i.item === item)?.amount ?? 0;
    let r = (SELL.reserve[item] != null ? cfg[SELL.reserve[item]] : 0) + cfg.sellKeepMinutes * (s.eatPerMin[item] ?? 0) + (s.kitOwed[item] ?? 0) + deps.floorReserve(s, item);
    const nt = deps.nextTech(s);
    if (nt) r += amt(s.bld(nt.b).build_items);
    for (const t of deps.criticalTargets(s).slice(0, 2)) r += amt(s.bld(t.b).build_items) + amt(s.kitFor(t.b, t.recipe));
    return Math.ceil(r);
  }

  function partsToBuy(s) {
    const HOME_MADE = deps.getHomeMade(), NEVER_BUY = deps.getNeverBuy();
    const want = {};
    for (const [item, n] of Object.entries(s.kitOwed)) if (!s.madeHere.has(+item)) want[item] = n;
    const nt = deps.nextTech(s);
    if (nt) {
      const tech = s.catalog.techs.find((t) => t.building === nt.b);
      if (tech && s.cd >= tech.cost) {
        for (const i of s.bld(nt.b).build_items ?? []) {
          if (HOME_MADE.includes(i.item) || NEVER_BUY.includes(i.item)) continue;
          want[i.item] = (want[i.item] ?? 0) + i.amount;
        }
      }
    }
    return Object.entries(want).map(([item, amount]) => ({ item: +item, want: amount, need: amount - s.has(+item) - (s.inbound[+item] ?? 0) - s.atExchange(+item) }));
  }

  function boosterAcresHeld(s) {
    const BOOSTER = deps.getBooster();
    if (!cfg.cdBooster || !s.unlocked(BOOSTER.after)) return 0;
    if (!(deps.successes.get('land:booster') || deps.successes.get('booster:cdfarm')) || !deps.nextTech(s)) return 0;
    return Math.min(cfg.boosterAcres, s.freeAcres);
  }

  function buildSteps(s, b, why, maxAcre, r = null, orWall = false) {
    const needAcres = Math.max(0, s.bld(b).acres - (s.freeAcres - boosterAcresHeld(s)));
    const floor = moneyFloor(s, s.drawOf(b));
    if (needAcres > 0) {
      const cap = s.acreCap ?? ACRE_CAP;
      if (s.acresOwned + needAcres > cap) return { wait: `${why}: Heartland is at its ${cap}-acre cap`, wall: true };
      const lc = landCost(s, needAcres);
      const inc = r == null ? 0 : S.incomePerMin(s, r);
      const top = acrePrice(s.landBought + needAcres - 1);
      const h = inc > 0 ? (lc + buildCost(s, b)) / inc / 60 : Infinity;
      if (inc > 0 && !orWall && h > cfg.landPaybackHours) return { wait: `${why}: ${needAcres} acre(s) + ${bname(s, b)} would pay back in ${h.toFixed(1)} h (limit ${cfg.landPaybackHours} h)`, wall: true };
      if ((!(inc > 0) || orWall) && h > cfg.landPaybackHours && top > maxAcre * 100) return { wait: `${why}: next acre ${usd(top)} is above the ${usd(maxAcre * 100)} land wall`, wall: true };
      if (s.money - lc - buildCost(s, b) < floor) return { wait: `${why}: saving for ${needAcres} acre(s) + ${bname(s, b)} (${usd(lc + buildCost(s, b))})`, money: true };
      const l0 = s.landBought;
      return act('land', `${why}: buy ${needAcres} acre(s) for ${usd(lc)}`,
        { msg: { type: 'BuyLand', amount: needAcres, region: REGION }, until: (x) => x.landBought >= l0 + needAcres });
    }
    const cost = buildCost(s, b);
    if (s.money - cost < floor) return { wait: `${why}: saving ${usd(cost)} for ${bname(s, b)} (have ${usd(s.money)})`, money: true };
    const o0 = s.owned(b);
    return act(`build:${b}`, `${why}: build ${bname(s, b)} for ${usd(cost)}`,
      { msg: { type: 'BuyBuilding', building: b, amount: 1, region: REGION }, until: (x) => x.owned(b) >= o0 + 1 });
  }

  function* boosterActions(s, nt) {
    const BOOSTER = deps.getBooster();
    if (!cfg.cdBooster || !nt || !s.unlocked(BOOSTER.after) || !s.researchIdle) return;
    const tech = s.catalog.techs.find((t) => t.building === nt.b);
    if (!tech || s.cd >= tech.cost || (tech.requires != null && !s.unlocked(tech.requires))) return;
    const fi = deps.farmInfo();
    if (fi?.resumable) { yield { wait: 'CD booster waits: CD Farm has an interrupted run (resume or discard it in CD Farm)' }; return; }
    if (typeof fi?.f.start !== 'function') { yield { wait: 'CD booster waits: CD Farm is not loaded' }; return; }
    if (Object.values(deps.boosterLeft).some((n) => n > 0)) return;
    if (s.money < cfg.boosterMinCash * 100) return;
    if (s.freeAcres < 1) {
      const want = Math.max(1, cfg.boosterAcres), acreCap = s.acreCap ?? ACRE_CAP;
      if (s.acresOwned + want > acreCap) return;
      const cap = Math.max(cfg.maxAcrePriceCritical, s.money / 100 * Math.max(cfg.landCashShare, 0.1)) * 100;
      if (acrePrice(s.landBought + want - 1) > cap) { yield { wait: `CD booster: next acre ${usd(acrePrice(s.landBought))} above the land wall` }; return; }
      const lc = landCost(s, want), l0 = s.landBought;
      if (s.money - lc < Math.max(moneyFloor(s), cfg.boosterKeepCash * 100)) return;
      yield act('land:booster', `CD booster: buy ${want} acre(s) to build on (${usd(lc)}, reused)`,
        { msg: { type: 'BuyLand', amount: want, region: REGION }, until: (x) => x.landBought >= l0 + want });
      return;
    }
    const keep = Math.max(moneyFloor(s), cfg.boosterKeepCash * 100);
    if (s.money - buildCost(s, BOOSTER.b) < keep) return;
    if (deps.nowMs() - deps.getFarmSeenBusyAt() < cfg.boosterFarmGapMs) { yield { wait: `CD booster: CD Farm just stopped, waiting ${cfg.boosterFarmGapMs / 1000} s before starting it again` }; return; }
    const opts = {
      targetCd: tech.cost, budget: 'reserve', minMoney: Math.ceil(keep / 100), batch: cfg.boosterBatch,
      reserveAcres: 0, fullBatch: false, existingPool: 'keep', maxSpendPerMin: Infinity,
      building: BOOSTER.b, region: REGION, runOnly: true, by: `Autopilot: CD for ${bname(s, nt.b)}`,
    };
    const a = act('booster:cdfarm', `CD booster via CD Farm: farm ${tech.cost - s.cd} CD for ${bname(s, nt.b)} (keeps ${usd(keep)})`);
    const W = typeof window !== 'undefined' ? window : globalThis;
    a.call = () => { fi.f.start(opts); return !!W.cdFarm?.running; };
    a.callInfo = `cdFarm.start(${JSON.stringify(opts)})`;
    yield a;
  }

  function* sellActions(s) {
    const SELL = deps.getSell(), NEVER_SELL = deps.getNeverSell();
    if (!s.dealsKnown) { yield { wait: 'selling: market board not loaded (open the Market page once)' }; return; }
    const load = (item) => Math.floor(courierCU() / (s.catalog.items[item]?.cargo_weight || 1));
    const bids = (item) => s.deals.filter((d) => d.side === 'Sell' && d.item === item).sort((a, z) => z.price / z.amount - a.price / a.amount);

    const standingIds = Object.keys(s.standing), ship = SELL.autoShip;
    const autoCotton = standingIds.some((id) => s.deals.find((d) => String(d.id) === id)?.item === ship.id);
    if (cfg[ship.cfg] && !autoCotton && standingIds.length === 0 && s.has(ship.id) > 0) {
      const d = bids(ship.id)[0];
      if (d) {
        yield act(`autoship:${d.id}`, `auto-ship ${ship.item} to bid @ ${usd(d.price / d.amount)}`,
          { msg: { type: 'KeepFilling', deal: d.id, region: REGION, amount: null }, until: (x) => !!x.standing[d.id], optional: true });
      }
    }
    if (!s.courierFree) { yield { wait: `courier busy (${courierEta(s)}): selling waits` }; return; }

    const early = SELL.smallUntil.reduce((n, b) => n + s.owned(b), 0) < cfg.smallLoadsUntil;
    const autoItems = new Set(standingIds.map((id) => s.deals.find((d) => String(d.id) === id)?.item).filter((i) => i != null));
    const items = new Set(cfg.sellAll ? Object.keys(s.stock).map(Number) : []);
    for (const i of SELL.always) items.add(i);
    const loads = [];
    for (const item of items) {
      if (autoItems.has(item) || NEVER_SELL.includes(item) || cfg.neverSell.includes(item) || s.catalog.items[item]?.intangible) continue;
      const spare = Math.floor(s.has(item) - sellReserve(s, item));
      const small = early && SELL.small.includes(item);
      const n = small ? Math.min(load(item), spare) : load(item);
      if (spare < n || n < (small ? cfg.minSmallLoad : 1)) continue;
      for (const d of bids(item)) {
        if (d.amount < n) continue;
        loads.push({ item, n, d, value: d.price / d.amount * n });
        break;
      }
    }
    loads.sort((a, z) => z.value - a.value);
    for (const { item, n, d, value } of loads) {
      const id0 = s.shipId;
      yield act(`fill:${d.id}`, `sell ${n} ${iname(s, item)} @ ${usd(d.price / d.amount)} = ${usd(value)}${n === load(item) ? ' (full courier load)' : ' (part load)'}`,
        { msg: { type: 'FillDeal', deal: d.id, amount: n, hire: null, region: REGION, courier: true }, until: (x) => x.shipId > id0 });
    }
  }

  return {
    act, withMeta, courierBackInMs, courierEta,
    assignAction, sellersOf, priceCents, postBuyOrder, floorPartBuys, buyActions, transferMsg,
    withdrawActions, reserveFor, sellReserve, partsToBuy, boosterAcresHeld, buildSteps, floorActions, boosterActions, sellActions,
  };
}
