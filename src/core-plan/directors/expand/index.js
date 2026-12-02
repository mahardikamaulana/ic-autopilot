import { BASE, MULT, CAP, RATES, WS, createExpandEval } from './eval.js';

export function registerExpandDirector(cp, core) {
  const W = typeof window !== 'undefined' ? window : globalThis;
  const cfg = cp.cfg, usd = cp._usd, P = core.planner;
  const mem = (ctx) => ctx.mem?.('expand') ?? null;
  let holds = {}, keep = null;

  const E = createExpandEval(cp, core, cfg, { getKeep: () => keep });
  const { PC, NAMES, region, chain, goodsFor, allocFor, priceN, feeOf, billsOf, offerFor, shortOf, feedPick, regionAcreCents } = E;

  const capOf = (st, lv) => core.hq?.acreCap?.(st, lv) ?? CAP[lv];
  function publish(run, st = null) {
    holds = run ? { [run.r]: run.landTo ?? capOf(st, run.level) } : {};
    keep = null;
    if (run && !run.err) {
      for (const [s, f] of [['ship', 'shipped'], ['storeShip', 'storeShipped']]) {
        for (const [i, n] of Object.entries(run[s] ?? {})) {
          if (!run[f]?.[i]) (keep ??= {})[i] = (keep[i] ?? 0) + n;
        }
      }
    }
    core.acreHolds = holds;
  }

  try { publish(JSON.parse(W.localStorage?.getItem('corePlan.v1.mem.expand') || '{}')?.run ?? null); } catch {}
  core.reserves?.register('coreExpand', {
    reserve: () => (keep ? { moneyFloor: 0, items: { ...keep }, nextTech: null, phase: null } : null),
    busy: () => false,
  });

  function feedStep(v, ctx, short) {
    if (!cfg.expandFeed || !short) return null;
    const fed = mem(ctx).get().fed ?? [], R = (g) => v.C.recipes[g.recipe];
    for (const i of Object.keys(short).map(Number)) {
      const g = short[i] > 0 ? feedPick(v, short, i, fed) : null;
      if (!g) continue;
      const until = (x) => {
        const ok = !!x.groups.find((y) => y.id === g.id)?.paused, h = mem(ctx);
        if (ok && !(h.get().fed ?? []).some((f) => f.group === g.id)) h.set({ fed: [...(h.get().fed ?? []), { group: g.id, item: i, at: ctx.now ?? Date.now() }] });
        return ok;
      };
      return {
        action: {
          id: 'expand:feed:' + g.id,
          text: 'expand: pause group ' + g.id + ' (' + (g.name || R(g).name) + ') until ' + Math.ceil(short[i]) + ' more ' + (v.C.items[i]?.name ?? 'item ' + i) + ' are in Heartland and shipped',
          steps: [{ msg: { type: 'SetPaused', group: g.id, paused: true }, until }],
        },
      };
    }
    return null;
  }

  function feedResume(v, ctx, mm, now) {
    const run = mm.run;
    for (const f of mm.fed ?? []) {
      const g = v.groups.find((x) => x.id === f.group), drop = () => { const h = mem(ctx); h.set({ fed: (h.get().fed ?? []).filter((x) => x.group !== f.group) }); };
      if (!g?.paused) { drop(); continue; }
      const done = run && (run.shipped?.[f.item] || run.storeShipped?.[f.item] || !((run.ship?.[f.item] ?? 0) + (run.storeShip?.[f.item] ?? 0)));
      if (!(done || cfg.expand === 'off' || (!run && now - f.at > cfg.expandFeedH * 3600000))) continue;
      return {
        action: {
          id: 'expand:unfeed:' + g.id,
          text: 'expand: resume group ' + g.id + ' (' + (v.C.items[f.item]?.name ?? 'item ' + f.item) + ' shipped or no longer needed)',
          steps: [{ msg: { type: 'SetPaused', group: g.id, paused: false }, until: (x) => { const ok = !x.groups.find((y) => y.id === g.id)?.paused; if (ok) drop(); return ok; } }],
        },
      };
    }
    return null;
  }

  function adoptFor(v, ctx, r) {
    const ch = chain(v), rg = region(v, r), goods = ch ? goodsFor(v, ctx, r, ch) : null;
    const made = (goods ?? []).filter((g) => rg.groups.some((x) => x.recipe === g.rid && x.count > 0));
    if (!made.length) return null;
    const on = (k, rid) => rg.groups.filter((g) => g.building === ch.b[k] && g.recipe === rid).reduce((a, g) => a + g.count, 0);
    const ws = rg.owned(ch.b.ws), saws = on('saws', ch.saw.id), dph = allocFor(goods, ws, saws, ch, r, v.st).dollarsPerHour;
    if (rg.owned(ch.b.store)) return { r, level: rg.level, has: true, dph };
    const lack = Math.max(0, ch.acres('store') - rg.acres.free), landTo = rg.landBought + lack;
    if (landTo > capOf(v.st, rg.level)) return { why: NAMES[r] + ': no ' + ch.acres('store') + ' free acres for a store under charter ' + rg.level };
    const storeShip = {};
    for (const x of v.bld(ch.b.store).build_items ?? []) storeShip[x.item] = x.amount;
    const fee = feeOf(v, r, storeShip), land = lack ? P.landCost(P.firstAcre(r), rg.landBought, lack) : 0, store = priceN(v, 'store', ch, 1), cost = fee + land + store;
    const mw = Math.ceil(ws * ch.draw('ws') + ch.draw('store')), payback = dph > 0 ? cost / 100 / dph : Infinity;
    const line = NAMES[r] + ' (not opened by Core plan): ' + ['store ' + usd(store), land && lack + ' acres ' + usd(land), fee && 'courier ' + usd(fee)].filter(Boolean).join(' + ') + ' = ' + usd(cost)
      + ' to sell its ' + made.map((g) => g.name).join(', ') + ': +' + usd(dph * 100) + '/h, payback ' + (dph > 0 ? payback.toFixed(1) + ' h' : 'never');
    return { r, level: rg.level, adopt: true, landTo, total: { ws, camps: on('camps', ch.wood.id), saws, stores: 1 }, ws: {}, ship: {}, storeShip, cost, dph, payback, mw, newMW: Math.max(0, mw - (v.st.subscriptions?.[r]?.power ?? 0)), line };
  }

  function gate(v, ctx, o, maxPaybackH = cfg.expandPaybackH) {
    if (o.payback > maxPaybackH) return { why: o.line + ' > ' + maxPaybackH + ' h', offer: o };
    const all = shortOf(v, ctx, o);
    /** @type {string[] & { items?: Record<string, number> }} */
    const short = all.filter((s, k) => !feedPick(v, all.items, +Object.keys(all.items)[k]));
    short.items = all.items;
    if (short.length) return { why: o.line + ': Heartland needs ' + short.join(', ') + ' (Glass / Concrete: the Kiln; Iron Frame: a Workshop on Assemble Iron Frame)', offer: o, short };
    const bills = cfg.expandBillHours * 6 * (billsOf(v.st) + o.newMW * RATES.power * (core.powerPriceMult?.() ?? 1));
    const need = o.cost + (ctx.floorCents ?? 0) + bills;
    if (v.money < need) return { why: o.line + ': need ' + usd(need - v.money) + ' more (money floor + ' + cfg.expandBillHours + ' h of bills ' + usd(bills) + ')', offer: o };
    return { ok: true, offer: o };
  }

  function trigger(v, ctx, opened = {}, maxPaybackH = cfg.expandPaybackH) {
    for (let r = 1; r < NAMES.length; r++) {
      if (opened[r] || !(v.st.charters?.[r] > 0)) continue;
      const a = adoptFor(v, ctx, r), g = a?.adopt ? gate(v, ctx, a, maxPaybackH) : null;
      if (g?.ok || g?.short) return g;
    }
    let al = null;
    try { al = cp._buildout?.alloc?.(v, ctx) ?? null; } catch (e) { console.error('[corePlan] expand alloc', e); }
    const cap0 = capOf(v.st, 0);
    if (v.acresOwned < cap0 && !al) return { why: 'Heartland has ' + v.acresOwned + ' of ' + cap0 + ' acres: buildout grows it first' };
    if (!al) return { why: 'no retail allocator plan (needs the Heartland store and the board)' };
    const wsAcres = v.bld(v.idB(WS)).acres ?? 2, noLand = v.freeAcres - (cfg.bufferAcres ?? 0) < wsAcres;
    if (!(al.binding === 'planks' || (noLand && (al.binding === 'money' || al.binding === 'workshops')))) return { why: 'Heartland is held by ' + al.binding + ' (' + al.detail + '), not Planks or land' };
    const opts = [];
    for (let r = 1; r < NAMES.length; r++) {
      const lv = v.st.charters?.[r] ?? 0;
      if (!lv || !opened[r]) continue;
      const here = offerFor(v, ctx, r, lv);
      if (here.r != null) opts.push(here); else if (lv < 3) opts.push(offerFor(v, ctx, r, lv + 1));
    }
    const fresh = [1, 2, 3].find((r) => !(v.st.charters?.[r] > 0));
    if (fresh) opts.push(offerFor(v, ctx, fresh, 1));
    const ok = opts.filter((o) => o.r != null && o.dph > 0).sort((a, b) => a.payback - b.payback);
    const o = ok[0];
    if (!o) return { why: opts.map((x) => x.why ?? x.line).join('; ') || 'no region left to open or upgrade' };
    if (v.acresOwned < capOf(v.st, 0)) {
      const cap0 = capOf(v.st, 0);
      const h = v.acresOwned + o.acres <= cap0 ? P.landCost(P.firstAcre(0), v.landBought, o.acres) : Infinity;
      if (h <= o.charter + o.land + o.fee) return { why: 'Heartland has ' + v.acresOwned + ' of ' + cap0 + ' acres: its next ' + o.acres + ' cost ' + usd(h) + ', less than ' + o.line.split(':')[0] + "'s " + usd(o.charter + o.land + o.fee) + ' (charter, land, courier): buildout grows it first', offer: o };
    }
    return gate(v, ctx, o, maxPaybackH);
  }

  function act(ctx, run, key, text, msg, cond, o = {}) {
    const t = run.tries?.[key];
    if (t && t.n >= (o.tries ?? 1)) return { abort: text + ': sent ' + t.n + 'x, the game state never showed it' };
    let looked = false;
    const until = (x) => {
      const ok = !!cond(x), m = mem(ctx), cur = m?.get?.().run;
      if (cur) {
        const tries = { ...cur.tries };
        if (ok) delete tries[key]; else if (!looked) tries[key] = { n: (tries[key]?.n ?? 0) + 1, at: ctx.now ?? Date.now() };
        m.set({ run: { ...cur, tries, ...(ok && o.done ? o.done(cur) : {}) } });
      }
      looked = true;
      return ok;
    };
    return { action: { id: 'expand:' + key, text: 'expand ' + NAMES[run.r] + ': ' + text, hold: !!o.hold, steps: [{ msg, until }] } };
  }

  const shipsTo = (st, r, i) => (st.shipments ?? []).filter((s) => s.region === r && s.item === +i && !s.returning && s.amount > 0);

  function shipStep(v, ctx, run, rg, items, field, keepOwn) {
    const r = run.r, tick = ctx.tick ?? 0, haveFn = (i) => v.st.stock?.[0]?.[i] ?? 0;
    for (const [i, a] of Object.entries(items).sort(([i, a], [j, b]) => haveFn(i) / a - haveFn(j) / b)) {
      if (run[field]?.[i]) continue;
      if (shipsTo(v.st, r, i).some((s) => s.amount >= a) || (rg.stock[i] ?? 0) >= a) {
        const m = mem(ctx), cur = m.get().run;
        m.set({ run: { ...cur, [field]: { ...cur[field], [i]: a } } });
        continue;
      }
      const cra = v.st.courier_ready_at ?? 0;
      if (cra > tick) return { wait: 'courier busy for ' + (cra - tick) + ' ticks' };
      const res = ctx.reserveItems?.[i], kept = Math.max(0, (Number.isFinite(res) ? res : 0) - (keepOwn ? keepOwn[i] ?? 0 : 0)), have = v.st.stock?.[0]?.[i] ?? 0;
      const name = v.C.items[i]?.name ?? 'item ' + i;
      if (have - a < kept) return { short: { [i]: a + kept - have }, wait: 'Heartland has ' + Math.floor(have) + ' ' + name + ', ' + a + ' to ship' + (kept ? ' + ' + kept + ' other modules keep' : '') + (field === 'storeShipped' ? ' (Glass / Concrete: the Kiln; Iron Frame: a Workshop on Assemble Iron Frame)' : '') };
      return act(ctx, run, 'ship:' + field + ':' + i, 'ship ' + a + ' ' + name, { type: 'TransferStock', from: 0, to: r, item: +i, amount: a, courier: true },
        (x) => shipsTo(x.st, r, i).some((s) => s.amount >= a), { tries: 2, done: (cur) => ({ [field]: { ...cur[field], [i]: a } }) });
    }
    const fly = (v.st.shipments ?? []).filter((s) => s.region === r && s.amount > 0 && !s.returning && items[s.item] != null);
    return fly.length ? { wait: fly.length + ' shipment(s) to ' + NAMES[r] + ' in transit, ' + Math.max(...fly.map((s) => s.remaining ?? 0)) + ' ticks left' } : null;
  }

  function powerStep(v, ctx, run, mw) {
    const r = run.r, have = v.st.subscriptions?.[r]?.power ?? 0, au = ctx.mods?.autoUtil;
    if (!(au?.conf?.power?.on && au._measure)) {
      if (have >= run.mw) return null;
      return act(ctx, run, 'power:' + run.mw, 'grid power ' + run.mw + ' MW', { type: 'SetSubscription', region: r, utility: 'power', level: run.mw }, (x) => (x.st.subscriptions?.[r]?.power ?? 0) >= run.mw);
    }
    const free = au._measure('power', r, v.st, v.catalog, ctx.tick ?? 0, ctx.contracts ?? []).free ?? 0;
    if (free + 1e-9 >= mw) return null;
    if (ctx.live) au.ask?.('power', r, mw, ctx.tick ?? 0);
    return { wait: 'waits for ' + mw + ' MW free power in ' + NAMES[r] + ' (asked Auto utilities)' };
  }

  function groupStep(v, ctx, run, rg, k, ch, rid, n, name) {
    const b = ch.b[k], r = run.r, gs = rg.groups.filter((g) => g.building === b);
    const unset = gs.find((g) => g.recipe == null && g.name === name && rid != null);
    if (unset) return act(ctx, run, 'recipe:' + unset.id, name + ' on group ' + unset.id, { type: 'SetRecipe', group: unset.id, recipe: rid }, (x) => x.st.groups?.[unset.id]?.recipe === rid);
    const on = gs.filter((g) => rid == null || g.recipe === rid), c = on.reduce((a, g) => a + g.count, 0);
    if (c >= n) return null;
    const pool = rg.pool[b] ?? 0, bn = v.bld(b).name;
    if (!pool) return rg.queued(b) ? { wait: rg.queued(b) + ' ' + bn + ' still building' } : { abort: bn + ': ' + (n - c) + ' more wanted on ' + name + ', none in the ' + NAMES[r] + ' pool' };
    const k2 = Math.min(pool, n - c), g = on.sort((a, x) => x.count - a.count)[0];
    if (g) return act(ctx, run, 'assign:' + g.id + ':' + (g.count + k2), k2 + ' ' + bn + ' into ' + name + ' (group ' + g.id + ')', { type: 'AssignBuildings', group: g.id, amount: k2 }, (x) => (x.st.groups?.[g.id]?.count ?? 0) >= g.count + k2);
    const ids = new Set(gs.map((x) => x.id));
    return act(ctx, run, 'group:' + b + ':' + name, 'group ' + k2 + ' ' + bn + ' as "' + name + '"', { type: 'CreateGroup', building: b, amount: k2, name, region: r },
      (x) => region(x, r).groups.some((y) => !ids.has(y.id) && y.building === b && y.name === name));
  }

  function runStep(v, ctx, run) {
    const r = run.r, rg = region(v, r), ch = chain(v), now = ctx.now ?? Date.now();
    if (!ch) return { abort: 'the catalog lost a chain building or recipe' };
    const floor = ctx.floorCents ?? 0, cash = (c, what) => (v.money - c < floor ? { wait: what + ' ' + usd(c) + ': need ' + usd(floor + c - v.money) + ' more above the money floor' } : null);
    if (rg.level < run.level) {
      const c = BASE[r] * MULT[run.level];
      return cash(c, 'charter') ?? act(ctx, run, 'charter:' + run.level, 'charter level ' + run.level + ' (' + usd(c) + ')', { type: 'BuyCharter', region: r }, (x) => (x.st.charters?.[r] ?? 0) >= run.level, { hold: true });
    }
    const capA = run.landTo ?? capOf(v.st, run.level);
    if (rg.landBought < capA) {
      const n = capA - rg.landBought, c = P.landCost(P.firstAcre(r), rg.landBought, n);
      return cash(c, n + ' acres') ?? act(ctx, run, 'land:' + capA, 'buy ' + n + ' acres (' + usd(c) + ')', { type: 'BuyLand', amount: n, region: r }, (x) => (x.st.land_bought?.[r] ?? 0) >= capA, { hold: true });
    }
    const floorSpecs = [
      [ch.wood, 'mineX3', 'x3 merge floor'],
      [ch.saw, 'sawX2', 'Saw x2 floor'],
      ...Object.keys(run.ws).map((rid) => [v.C.recipes[+rid], 'workshopV1', 'Workshop v1 floor (x5)']),
    ];
    for (const [rc, key, label] of floorSpecs) {
      if (!rc || v.st.layouts?.[rc.id]) continue;
      const obj = cp._floorObj?.(key);
      if (obj && cp._floorAction) {
        const fa = cp._floorAction(ctx, 'expand', rc.id, rc, obj, 'expand ' + NAMES[r] + ': the server did not apply the ' + label + ' to ' + rc.name,
          { id: 'expand:floor:' + rc.id, text: 'expand ' + NAMES[r] + ': apply ' + label + ' to ' + rc.name });
        if (fa.action) return fa;
      }
    }
    const T = run.total;
    if (!['ws', 'camps', 'saws'].every((k) => rg.owned(ch.b[k]) >= T[k])) {
      const s = shipStep(v, ctx, run, rg, run.ship, 'shipped', keep);
      if (s) return s;
    }
    for (const k of ['ws', 'camps', 'saws']) {
      const b = ch.b[k], n = T[k] - rg.owned(b);
      if (n <= 0) continue;
      const lack = (v.bld(b).build_items ?? []).filter((i) => (rg.stock[i.item] ?? 0) < i.amount * n);
      if (lack.length) return { abort: 'shipped, but ' + NAMES[r] + ' lacks ' + lack.map((i) => (i.amount * n - Math.floor(rg.stock[i.item] ?? 0)) + ' ' + (v.C.items[i.item]?.name ?? i.item)).join(', ') + ' to build ' + n + ' ' + v.bld(b).name };
      const c = priceN(v, k, ch, n);
      return cash(c, n + ' ' + v.bld(b).name) ?? act(ctx, run, 'buy:' + k + ':' + T[k], 'buy ' + n + ' ' + v.bld(b).name + ' (' + usd(c) + ')', { type: 'BuyBuilding', building: b, amount: n, region: r }, (x) => region(x, r).owned(b) >= T[k], { hold: true });
    }
    const wsOn = (rid) => rg.groups.filter((g) => g.building === ch.b.ws && g.recipe === rid).reduce((a, g) => a + g.count, 0);
    const wsAdd = Object.entries(run.ws).reduce((a, [rid, n]) => a + Math.max(0, n - wsOn(+rid)), 0);
    if (wsAdd > 0) { const p = powerStep(v, ctx, run, wsAdd * ch.draw('ws')); if (p) return p; }
    for (const [rid, n] of Object.entries(run.ws)) { const s = groupStep(v, ctx, run, rg, 'ws', ch, +rid, n, v.C.recipes[rid]?.name ?? 'Workshops'); if (s) return s; }
    const unequipped = rg.groups.filter((g) => g.building === ch.b.ws && g.count > 0 && (g.equipped ?? g.count) < g.count);
    if (unequipped.length && !run.equipLate) {
      const since = run.equipSince ?? now;
      if (run.equipSince == null) { const m = mem(ctx); m.set({ run: { ...m.get().run, equipSince: now } }); }
      if (now - since < cfg.expandEquipMin * 60000) return { wait: 'Workshop group(s) ' + unequipped.map((g) => g.id + ' ' + (g.equipped ?? 0) + '/' + g.count).join(', ') + ' not equipped yet (' + Math.round((now - since) / 60000) + ' of ' + cfg.expandEquipMin + ' min)' };
      const m = mem(ctx); m.set({ run: { ...m.get().run, equipLate: 'Workshop group(s) ' + unequipped.map((g) => g.id + ' equipped ' + (g.equipped ?? 0) + '/' + g.count).join(', ') + ' after ' + cfg.expandEquipMin + ' min; went on' } });
    }
    for (const [k, rc] of [['camps', ch.wood], ['saws', ch.saw]]) { const s = groupStep(v, ctx, run, rg, k, ch, rc.id, T[k], rc.name); if (s) return s; }
    if (T.stores > rg.owned(ch.b.store)) {
      const s = shipStep(v, ctx, run, rg, run.storeShip, 'storeShipped', keep);
      if (s) return s;
      const n = T.stores - rg.owned(ch.b.store), lack = (v.bld(ch.b.store).build_items ?? []).filter((i) => (rg.stock[i.item] ?? 0) < i.amount * n);
      if (lack.length) return { abort: 'store materials shipped, but ' + NAMES[r] + ' lacks ' + lack.map((i) => (v.C.items[i.item]?.name ?? i.item)).join(', ') };
      const c = priceN(v, 'store', ch, n);
      return cash(c, 'store') ?? act(ctx, run, 'buy:store:' + T.stores, 'buy ' + n + ' Retail Store (' + usd(c) + ')', { type: 'BuyBuilding', building: ch.b.store, amount: n, region: r }, (x) => region(x, r).owned(ch.b.store) >= T.stores, { hold: true });
    }
    const sp = (rg.pool[ch.b.store] ?? 0) > 0 ? powerStep(v, ctx, run, (rg.pool[ch.b.store] ?? 0) * ch.draw('store')) : null;
    if (sp) return sp;
    const gs = groupStep(v, ctx, run, rg, 'store', ch, null, T.stores, 'Retail');
    if (gs) return gs;
    return { done: true };
  }

  const startRun = (o, now) => ({ r: o.r, level: o.level, landTo: o.landTo, adopt: o.adopt, total: o.total, ws: o.ws, ship: o.ship, storeShip: o.storeShip, mw: o.mw, dph: o.dph, cost: o.cost, line: o.line, at: now, shipped: {}, storeShipped: {}, tries: {} });

  function decide(v, ctx, out) {
    const m = mem(ctx);
    if (!m) return { wait: 'no director memory' };
    const mm = m.get(), now = ctx.now ?? Date.now();
    const autoAfter = cfg.expand === 'ask' && out?.finished === true && cfg.expandAfterGate === 'auto';
    const mode = autoAfter ? 'auto' : cfg.expand;
    const maxPaybackH = out?.finished === true && cfg.expandLategamePaybackH > cfg.expandPaybackH ? cfg.expandLategamePaybackH : cfg.expandPaybackH;
    const readout = { mode: autoAfter ? 'auto (after E1-E5)' : mode, regions: Object.entries(mm.regions ?? {}).map(([r, x]) => NAMES[r] + ' level ' + x.level + (x.cancelled ? ' (run cancelled: an offer can finish it)' : ', modelled +' + usd(x.dph * 100) + '/h')) };
    if (mm.fed?.length) { readout.fed = mm.fed.map((f) => 'group ' + f.group + ' paused for ' + (v.C.items[f.item]?.name ?? f.item)); const fr = feedResume(v, ctx, mm, now); if (fr) return { ...fr, readout }; }
    if (mm.run) {
      readout.run = mm.run.line;
      if (mm.run.equipLate) readout.alert = mm.run.equipLate;
      if (mm.run.err) return { wait: 'STOPPED: ' + mm.run.err + ' (corePlan._expand.reset() retries from the state, cancel() drops the run)', readout: { ...readout, alert: mm.run.err } };
      if (mode !== 'ask' && mode !== 'auto') return { wait: 'PAUSED (cfg.expand is "' + mode + '"): ' + mm.run.line + ' (set ask or auto to go on, corePlan._expand.cancel() drops the run)', readout };
      const s = runStep(v, ctx, mm.run);
      if (s.abort) {
        const cur = mem(ctx).get().run, stopped = { ...cur, err: s.abort, errAt: now };
        mem(ctx).set({ run: stopped });
        publish(stopped);
        if (ctx.live) core.notify?.('CP', 'Expansion stopped', s.abort);
        return { wait: 'STOPPED: ' + s.abort, readout: { ...readout, alert: s.abort } };
      }
      const fs = !s.done && s.short ? feedStep(v, ctx, s.short) : null;
      if (fs) return { ...fs, readout };
      if (!s.done) return { ...s, readout: { ...readout, next: s.action?.text ?? s.wait } };
      const cur = mem(ctx).get().run;
      mem(ctx).set({ run: null, regions: { ...mm.regions, [cur.r]: { level: cur.level, at: now, dph: cur.dph } } });
      publish(null);
      readout.regions.push(NAMES[cur.r] + ' level ' + cur.level + ': done');
    }
    if (!['off', 'ask', 'auto'].includes(mode)) return { wait: 'cfg.expand is "' + mode + '": off (use off, ask or auto)', readout };
    if (mode === 'off') { if (mm.go) m.set({ go: null }); return { wait: 'off (cfg.expand)', readout }; }
    for (let r = 1; r < NAMES.length; r++) {
      if (mem(ctx).get().regions?.[r] || !(v.st.charters?.[r] > 0)) continue;
      const a = adoptFor(v, ctx, r);
      if (a?.has) { const h = mem(ctx); h.set({ regions: { ...h.get().regions, [r]: { level: a.level, at: now, dph: a.dph, adopted: true } } }); readout.regions.push(NAMES[r] + ' level ' + a.level + ': adopted'); }
    }
    const t = trigger(v, ctx, mem(ctx).get().regions ?? {}, maxPaybackH);
    readout.offer = t.offer?.line ?? null;
    const go = mode === 'ask' ? mm.go ?? null : null;
    if (!t.ok) {
      if (go) m.set({ go: null, goMiss: 'Go pressed, but ' + t.why });
      return { wait: t.why, readout: { ...readout, ...(mm.goMiss ? { goMiss: mm.goMiss } : {}) } };
    }
    const shown = { r: t.offer.r, level: t.offer.level, cost: Math.round(t.offer.cost) };
    const goOk = !!go && go.r === shown.r && go.level === shown.level && shown.cost <= go.cost * 1.02;
    if (go && !goOk) m.set({ go: null, toastKey: null, goMiss: 'the offer changed after Go (' + NAMES[go.r] + ' level ' + go.level + ' ' + usd(go.cost) + ' -> ' + t.offer.line + '): asking again' });
    if (mode === 'ask' && !goOk && !(t.offer.adopt && t.offer.cost < 1e8)) {
      const mx = m.get(), old = mx.offer;
      if (!old || old.r !== shown.r || old.level !== shown.level || Math.abs(shown.cost / old.cost - 1) > 0.01) m.set({ offer: shown });
      const key = shown.r + ':' + shown.level;
      if (ctx.live && (mx.toastKey !== key || !(now - (mx.toastAt ?? 0) < cfg.expandToastMin * 60000))) {
        m.set({ toastKey: key, toastAt: now });
        core.toast?.('Core plan: open ' + t.offer.line, { action: { label: 'Go', run: () => mem(ctx)?.set({ go: shown }) } });
      }
      return { wait: 'offer: ' + t.offer.line + ' (Go on the toast, or corePlan._expand.go())', readout: { ...readout, ...(mx.goMiss ? { goMiss: mx.goMiss } : {}) } };
    }
    if (!ctx.live) return { wait: 'dry run: would start ' + t.offer.line, readout };
    const run = startRun(t.offer, now);
    m.set({ run, go: null, goMiss: null });
    publish(run, v.st);
    const s = runStep(v, ctx, run);
    return { ...(s.abort ? { wait: s.abort } : s), readout: { ...readout, run: run.line } };
  }

  cp.addDirector({
    name: 'expand',
    order: 47,
    defaults: core.plans.copy(PC.directors.expand.defaults),
    context: (v, ctx) => publish(mem(ctx)?.get?.()?.run ?? null, v.st),
    decide,
    duties: () => [{ duty: 'second region: charter, land, shipment, chain, store (plan C1, C2)', owner: 'Core plan', done: true }],
  });

  const KEYM = 'corePlan.v1.mem.expand';
  const disk = () => { try { return JSON.parse(W.localStorage?.getItem(KEYM) || '{}') ?? {}; } catch { return {}; } };
  const save = (o) => { try { W.localStorage?.setItem(KEYM, JSON.stringify(o)); } catch {} };

  cp._expand = {
    offerFor, regionAcreCents, trigger, region, chain, goodsFor, runStep,
    get holds() { return holds; },
    get keep() { return keep; },
    go: () => { const o = disk(); if (!o.offer) return 'no offer shown yet'; save({ ...o, go: o.offer }); return 'Go noted for ' + NAMES[o.offer.r] + ' level ' + o.offer.level + ' ' + usd(o.offer.cost) + ': the next Core plan step checks the offer again and starts it if it still holds'; },
    reset: () => { const o = disk(); if (!o.run) return 'no run'; const run = { ...o.run, err: null, errAt: null, tries: {} }; save({ ...o, run }); publish(run); return 'run resumes from the state at the next step'; },
    cancel: () => {
      const o = disk();
      if (!o.run) return 'no run';
      save({ ...o, run: null, go: null, regions: { ...o.regions, [o.run.r]: { level: o.run.level, at: Date.now(), dph: o.run.dph, cancelled: true } } });
      publish(null);
      if (cfg.expand === 'auto') cp.importCfg({ expand: 'ask' });
      return 'run dropped (bought things stay); ' + NAMES[o.run.r] + ' can be finished from a later offer; expand is "' + cfg.expand + '"';
    },
  };
}
