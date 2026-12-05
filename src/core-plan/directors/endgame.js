export function registerEndgameDirector(cp, core) {
  const cfg = cp.cfg, usd = cp._usd;
  const TARGETS = cp._cadence?.TARGETS;
  if (!TARGETS) throw new Error('cp-cadence did not load');
  const REGION = 0, ACRE_CAP = 360;
  const acreCapOf = (v) => core.hq?.acreCap?.(v?.st, 0, v?.catalog) ?? ACRE_CAP;
  const ET = core.plans.current().core.directors.endgame.tables;
  const MINES_PER_SMELTER = ET.minesPerSmelter, SMELTERS = ET.smelters;
  const CHAIN = ET.chain;
  const num = core.ui.num;
  const stockOf = (v, i) => v.st.stock?.[REGION]?.[i] ?? v.st.items?.[i] ?? 0;
  const itemName = (v, i) => v.C.items[i]?.name ?? 'item ' + i;
  const groupsOn = (v, b, r) => v.groups.filter((g) => g.building === b && g.recipe === r && g.count > 0);
  const setRecipe = (v, g, r) => ({
    id: 'eg:recipe:' + g.id + ':' + r.id,
    text: 'endgame: group ' + g.id + ' (' + g.count + ' ' + v.bld(g.building).name + ') to ' + r.name,
    steps: [{ msg: { type: 'SetRecipe', group: g.id, recipe: r.id }, until: (x) => x.groups.find((y) => y.id === g.id)?.recipe === r.id }],
  });

  function buyStep(v, ctx, bn, r, label) {
    const b = v.idB(bn), bd = v.bld(b);
    const acres = Math.max(0, cfg.bufferAcres + bd.acres - v.freeAcres);
    const cap = acreCapOf(v);
    if (v.acresOwned + acres > cap) return { wait: label + ': no free acre and Heartland is at its cap (' + cap + ' acres)' };
    let land = 0;
    for (let i = 0; i < acres; i++) land += cp._acrePriceCents(v.landBought + i);
    const need = {};
    for (const x of [...(bd.build_items ?? []), ...(v.st.layouts?.[r.id]?.bom ?? bd.default_kit ?? [])]) need[x.item] = (need[x.item] ?? 0) + x.amount;
    const lack = Object.entries(need).filter(([i, a]) => stockOf(v, +i) < a).map(([i, a]) => Math.ceil(a - stockOf(v, +i)) + ' ' + itemName(v, +i));
    if (lack.length) return { wait: label + ': kit short: ' + lack.join(', ') };
    const price = core.planner.price(bd.cost, v.ownedAll(bn), 0), mw = bd.draws?.power ?? 0, bill = cp._billNeed(v, mw), floor = ctx.floorCents ?? 0;
    const want = floor + land + price + bill;
    if (v.money < want) return { wait: label + ': cash ' + usd(v.money) + ' < ' + usd(want) + ' (money floor + ' + (land ? acres + ' acre(s) ' + usd(land) + ' + ' : '') + usd(price) + ' + ' + mw + ' MW bills)' };
    const g = groupsOn(v, b, r.id).sort((a, z) => z.count - a.count)[0], steps = cp._buySteps(v, b, acres, g, r.name);
    return { action: { id: 'eg:buy:' + bn + ':' + v.owned(bn), text: 'endgame: buy ' + (acres ? acres + ' acre(s) ' + usd(land) + ' + ' : '') + label + ' ' + usd(price) + (g ? ' into group ' + g.id : ' (new group "' + r.name + '")'), steps, hold: true } };
  }

  function buildStep(v, ctx, bn, rn, n, floor) {
    const b = v.idB(bn), r = v.C.recipes[v.idR(rn)];
    if (b == null || !r) return { wait: 'manual: the catalog has no ' + (b == null ? bn : rn) };
    const bare = v.groups.find((g) => g.building === b && g.count > 0 && g.recipe == null && g.name === r.name);
    if (bare) return { action: setRecipe(v, bare, r) };
    const have = groupsOn(v, b, r.id).reduce((a, g) => a + g.count, 0);
    if (have >= n) return null;
    const label = bn + ' (' + rn + ') ' + (have + 1) + '/' + n;
    if (floor && !v.st.layouts?.[r.id]) {
      const obj = cp._floorObj(floor.key);
      if (!obj) return { wait: label + ': no ' + floor.label + ' design in the core' };
      if (have > 0) return { wait: label + ': manual: apply the ' + floor.label + ' to ' + rn + ' (' + have + ' ' + bn + ' already run it without)' };
      return cp._floorAction(ctx, 'endgame', r.id, r, obj, label + ': the server did not apply the ' + floor.label, { id: 'eg:floor:' + r.id, text: 'endgame: apply the ' + floor.label + ' to ' + rn + ' (before its first ' + bn + ')' });
    }
    return buyStep(v, ctx, bn, r, label);
  }

  function plantStep(v, ctx) {
    const b = v.idB('Assembly Plant'), r = v.C.recipes[v.idR('Assemble Wired Frame')];
    if (b == null || !r) return { wait: 'manual: the catalog has no ' + (b == null ? 'Assembly Plant' : 'Assemble Wired Frame') };
    if (groupsOn(v, b, r.id).length) return null;
    const idle = v.groups.find((g) => g.building === b && g.count > 0 && g.recipe == null);
    if (idle) return { action: setRecipe(v, idle, r) };
    if (v.owned('Assembly Plant') > 0) return { wait: 'manual: your Assembly Plant runs another recipe or sits in the pool: put one on Assemble Wired Frame' };
    return buyStep(v, ctx, 'Assembly Plant', r, 'Assembly Plant');
  }

  const confirmed = (a, fn) => { const u = a.steps[0].until; a.steps[0].until = (x) => { const ok = u(x); if (ok) fn(); return ok; }; return a; };

  function gateStep(v, ctx, mode) {
    const m = ctx.mem?.('endgame');
    if (!m) return null;
    const o = m.get(), mine = new Set(o.egMine ?? []), user = new Set(o.egUser ?? []);
    const note = (gid, add) => () => { const s = new Set(m.get().egMine ?? []); if (add) s.add(gid); else s.delete(gid); m.set({ egMine: [...s] }); };
    const met = (n) => { const row = TARGETS.find(([x]) => x === n); return row ? v.has(n) >= row[1] : false; };
    const act = (g, why, paused) => ({
      id: 'eg:pause:' + g.id + ':' + paused,
      text: 'endgame stock gate (' + why + '): ' + (paused ? 'pause' : 'resume') + ' group ' + g.id,
      steps: [{ msg: { type: 'SetPaused', group: g.id, paused }, until: (x) => !!x.groups.find((y) => y.id === g.id)?.paused === paused }],
    });
    const resume = (g, why) => {
      const mw = (v.bld(g.building).draws?.power ?? 0) * g.count, need = (ctx.floorCents ?? 0) + cp._billNeed(v, mw);
      if (v.money < need) return { wait: 'stock gate: resume group ' + g.id + ' waits: cash ' + usd(v.money) + ' < ' + usd(need) + ' (money floor + ' + mw + ' MW bills)' };
      return { action: confirmed(act(g, why, false), note(g.id, false)) };
    };
    if (mode === 'off') {
      const g = v.groups.find((x) => mine.has(x.id) && !user.has(x.id) && x.paused && x.count > 0);
      return g ? resume(g, 'endgame off') : null;
    }
    for (const c of CHAIN) {
      const full = c.feeds.every(met), why = c.r + (full ? ': ' + c.feeds.join(', ') + ' at target' : ': ' + c.feeds.filter((n) => !met(n)).join(', ') + ' below target');
      for (const g of groupsOn(v, v.idB(c.b), v.idR(c.r))) {
        if (user.has(g.id)) continue;
        if (!g.paused && full && mode !== 'resume') return { action: confirmed(act(g, why, true), note(g.id, true)) };
        if (g.paused && !full && mine.has(g.id)) return resume(g, why);
      }
    }
    return null;
  }

  function techStep(v, name, b, t, cost, preOk) {
    if (b == null) return { wait: 'manual: no building named ' + name };
    if (v.unlocked(name)) return { wait: name + ' unlocked' };
    const proto = v.bld(b).build_items ?? [];
    const lack = proto.filter((i) => stockOf(v, i.item) < i.amount);
    if (v.research?.building === b) return { wait: name + ': research running' };
    if ((v.st.research_queue ?? []).some((q) => q?.building === b)) return { wait: name + ': research queued' };
    if (!preOk) return { wait: name + ': needs ' + (v.C.buildings[t?.requires]?.name ?? 'prereq') + ' first' };
    if (v.research) return { wait: name + ': research slot busy' };
    if (v.cd < cost) return { wait: name + ': ' + num(v.cd) + ' / ' + num(cost) + ' CD' };
    if (lack.length) return { wait: name + ': need ' + lack.map((i) => Math.ceil(i.amount - stockOf(v, i.item)) + ' more ' + itemName(v, i.item)).join(', ') };
    return {
      action: {
        id: 'tech:' + b,
        text: 'unlock ' + name + ' (' + num(cost) + ' CD' + (proto.length ? ' + ' + proto.map((i) => i.amount + ' ' + itemName(v, i.item)).join(', ') : '') + ')',
        steps: [{ msg: { type: 'StartTech', building: b, region: REGION }, until: (x) => x.research?.building === b || x.unlocked(name) }],
      },
    };
  }

  const chainCache = new WeakMap();
  const makerCache = new WeakMap();
  function solveChain(v, targetRate = 1, recipeName = ET.scale?.recipe) {
    const sc = ET.scale;
    if (!recipeName) return [];
    let byRec = chainCache.get(v.C);
    let tpl = byRec?.get(recipeName);
    if (!tpl) {
      const rootId = v.idR(recipeName);
      const rootR = rootId != null ? v.C.recipes[rootId] : null;
      if (!rootR) return [];
      let baseMaker = makerCache.get(v.C);
      if (!baseMaker) {
        baseMaker = {};
        for (const r of Object.values(v.C.recipes)) {
          const out = r.outputs?.[0]?.item;
          if (out != null && baseMaker[out] == null) baseMaker[out] = r;
        }
        makerCache.set(v.C, baseMaker);
      }
      const rootItem = rootR.outputs?.[0]?.item;
      const makerOf = rootItem != null && baseMaker[rootItem] !== rootR ? { ...baseMaker, [rootItem]: rootR } : baseMaker;
      const unitDemand = {};
      const order = [];
      const seen = new Set();
      function visit(itemId, qtyPerUnit) {
        unitDemand[itemId] = (unitDemand[itemId] ?? 0) + qtyPerUnit;
        const r = makerOf[itemId];
        if (!r) return;
        const outAmt = r.outputs.find((o) => o.item === itemId)?.amount || 1;
        const runsPerUnit = qtyPerUnit / outAmt;
        for (const inp of r.inputs ?? []) visit(inp.item, runsPerUnit * inp.amount);
        if (!seen.has(r.id)) {
          seen.add(r.id);
          order.push({ r, itemId, outAmt });
        }
      }
      if (rootItem != null) visit(rootItem, 1);
      tpl = { order, unitDemand };
      if (!byRec) chainCache.set(v.C, byRec = new Map());
      byRec.set(recipeName, tpl);
    }

    return tpl.order.map(({ r, itemId, outAmt }) => {
      const b = r.building;
      const bd = v.bld(b);
      const bn = bd.name;
      const rn = r.name;
      const qtyPerHr = (tpl.unitDemand[itemId] ?? 0) * targetRate;
      const floorSpec = sc?.floors?.[rn] ?? sc?.floors?.[bn] ?? null;
      const rate = v.st.layouts?.[r.id]?.fx?.rate ?? floorSpec?.rate ?? 1;
      const perBldH = (7200 / r.ticks) * outAmt * rate;
      const want = Math.max(1, Math.ceil(qtyPerHr / perBldH - 1e-9));
      const have = groupsOn(v, b, r.id).reduce((a, g) => a + g.count, 0);
      return {
        b, bn, r, rn, item: v.C.items[itemId]?.name ?? 'item ' + itemId, itemId,
        qtyPerHr, floorSpec, rate, perBldH, want, have, acres: want * (bd.acres ?? 1),
      };
    });
  }

  function fixedNonChainAcres(v, chainNodes) {
    const chainKeys = new Set(chainNodes.map((n) => n.b + ':' + n.r.id));
    const reclaimIds = new Set((ET.scale?.reclaimRecipes ?? []).map((rn) => v.idR(rn)).filter((id) => id != null));
    let fixed = 0;
    for (const g of v.groups) {
      if (!(g.count > 0)) continue;
      if (g.recipe != null && (chainKeys.has(g.building + ':' + g.recipe) || reclaimIds.has(g.recipe))) continue;
      fixed += g.count * (v.bld(g.building).acres ?? 1);
    }
    return fixed;
  }

  function maxTier(v) {
    const n1 = solveChain(v, 1);
    if (!n1.length) return 1;
    const capLeft = acreCapOf(v) - cfg.bufferAcres - fixedNonChainAcres(v, n1);
    if (n1.reduce((a, n) => a + n.acres, 0) > capLeft) return 1;
    let lo = 2, hi = 50, best = 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const nodes = solveChain(v, mid);
      const needAcres = nodes.reduce((a, n) => a + n.acres, 0);
      if (needAcres <= capLeft) { best = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    return best;
  }

  function reclaimStep(v, needAcres, nodes, reclaimRecipes = ET.scale?.reclaimRecipes ?? []) {
    const needPool = new Set(nodes.filter((n) => n.have < n.want).map((n) => n.b));
    for (const [bs, count] of Object.entries(v.pool)) {
      const b = +bs;
      if (!(count > 0) || needPool.has(b)) continue;
      const p0 = count, bn = v.bld(b).name;
      return {
        action: {
          id: 'eg:demolish:' + b + ':' + p0,
          text: 'endgame: demolish 1 pool ' + bn + ' to free ' + v.bld(b).acres + ' acre(s)',
          steps: [{ msg: { type: 'DemolishBuilding', building: b, amount: 1, region: REGION }, until: (x) => (x.pool[b] ?? 0) <= p0 - 1 }],
        },
      };
    }
    for (const rn of reclaimRecipes) {
      const rId = v.idR(rn);
      if (rId == null) continue;
      const g = v.groups.find((x) => x.recipe === rId && x.count > 0);
      if (!g) continue;
      const c0 = g.count, bn = v.bld(g.building).name;
      return {
        action: {
          id: 'eg:unassign:' + g.id + ':' + c0,
          text: 'endgame: unassign 1 ' + bn + ' from ' + (g.name || rn) + ' to reclaim acres',
          steps: [{ msg: { type: 'UnassignBuildings', group: g.id, amount: 1 }, until: (x) => (x.groups.find((y) => y.id === g.id)?.count ?? 0) <= c0 - 1 }],
        },
      };
    }
    for (const n of nodes) {
      if (n.have <= n.want) continue;
      const g = groupsOn(v, n.b, n.r.id).sort((a, z) => a.count - z.count)[0];
      if (!g) continue;
      const c0 = g.count;
      return {
        action: {
          id: 'eg:unassign:' + g.id + ':' + c0,
          text: 'endgame: unassign 1 surplus ' + n.bn + ' from ' + n.rn + ' to reclaim acres',
          steps: [{ msg: { type: 'UnassignBuildings', group: g.id, amount: 1 }, until: (x) => (x.groups.find((y) => y.id === g.id)?.count ?? 0) <= c0 - 1 }],
        },
      };
    }
    return { wait: 'Heartland at cap (' + acreCapOf(v) + ' acres): need ' + needAcres + ' acre(s) and no reclaimable buildings left' };
  }

  function ensureNodeStep(v, ctx, node, reclaimRecipes, nodes) {
    const bare = v.groups.find((g) => g.building === node.b && g.count > 0 && g.recipe == null && g.name === node.rn);
    if (bare) return { action: setRecipe(v, bare, node.r) };
    if (node.have >= node.want) return null;
    const label = node.bn + ' (' + node.rn + ') ' + (node.have + 1) + '/' + node.want;
    if (node.floorSpec && !v.st.layouts?.[node.r.id] && node.have === 0) {
      const obj = cp._floorObj(node.floorSpec.key);
      if (obj) {
        return cp._floorAction(ctx, 'endgame', node.r.id, node.r, obj, label + ': the server did not apply the ' + node.floorSpec.label,
          { id: 'eg:floor:' + node.r.id, text: 'endgame: apply the ' + node.floorSpec.label + ' to ' + node.rn + ' (before its first ' + node.bn + ')' });
      }
    }
    if ((v.pool[node.b] ?? 0) > 0) {
      const g = groupsOn(v, node.b, node.r.id).sort((a, z) => z.count - a.count)[0];
      if (g) {
        const c0 = g.count;
        return {
          action: {
            id: 'eg:assign:' + node.b + ':' + g.id,
            text: 'endgame: assign 1 ' + node.bn + ' from pool to ' + node.rn,
            steps: [{ msg: { type: 'AssignBuildings', group: g.id, amount: 1 }, until: (x) => (x.groups.find((y) => y.id === g.id)?.count ?? 0) >= c0 + 1 }],
          },
        };
      }
      const ids = new Set(v.groups.map((x) => x.id));
      return {
        action: {
          id: 'eg:group:' + node.b + ':' + node.r.id,
          text: 'endgame: create group "' + node.rn + '" from pool ' + node.bn,
          steps: [{ msg: { type: 'CreateGroup', building: node.b, amount: 1, name: node.rn, region: REGION }, until: (x) => x.groups.some((y) => !ids.has(y.id) && y.building === node.b) }],
        },
      };
    }
    const acresShort = Math.max(0, cfg.bufferAcres + v.bld(node.b).acres - v.freeAcres);
    if (v.acresOwned + acresShort > acreCapOf(v)) return reclaimStep(v, acresShort, nodes, reclaimRecipes);
    return buyStep(v, ctx, node.bn, node.r, label);
  }

  function powerGridPlan(v, ctx = {}) {
    const pg = ET.powerGrid;
    if (!pg) return null;
    const plantB = v.idB(pg.plantBuilding), plantR = v.C.recipes[v.idR(pg.plantRecipe)];
    const fuelB = v.idB(pg.fuelBuilding), fuelR = v.C.recipes[v.idR(pg.fuelRecipe)];
    if (plantB == null || !plantR || fuelB == null || !fuelR) return null;
    const plantRate = v.st.layouts?.[plantR.id]?.fx?.rate ?? pg.plantFloor?.rate ?? 1;
    const mwPerPlant = (plantR.generates?.power ?? 25) * plantRate;
    const coalId = v.idI('Coal');
    const coalPerRun = plantR.inputs?.find((i) => i.item === coalId)?.amount ?? 30;
    const coalPerPlantH = (7200 / plantR.ticks) * coalPerRun * plantRate;
    const fuelRate = v.st.layouts?.[fuelR.id]?.fx?.rate ?? pg.fuelFloor?.rate ?? 1;
    const coalOutAmt = fuelR.outputs?.[0]?.amount ?? 2;
    const coalPerMineH = (7200 / fuelR.ticks) * coalOutAmt * fuelRate;

    const havePlants = groupsOn(v, plantB, plantR.id).reduce((a, g) => a + g.count, 0);
    const haveCoalMines = groupsOn(v, fuelB, fuelR.id).reduce((a, g) => a + g.count, 0);
    const needMinesNow = havePlants > 0 ? Math.ceil((havePlants * coalPerPlantH) / coalPerMineH - 1e-9) : 0;
    const needMinesNext = Math.ceil(((havePlants + 1) * coalPerPlantH) / coalPerMineH - 1e-9);

    const reclaimIds = new Set((pg.reclaimRecipes ?? []).map((rn) => v.idR(rn)).filter((id) => id != null));
    const fixedKeys = new Set([plantB + ':' + plantR.id, fuelB + ':' + fuelR.id]);
    let fixedAcres = 0;
    for (const g of v.groups) {
      if (!(g.count > 0)) continue;
      if (g.recipe != null && (fixedKeys.has(g.building + ':' + g.recipe) || reclaimIds.has(g.recipe))) continue;
      fixedAcres += g.count * (v.bld(g.building).acres ?? 1);
    }
    for (const s of pg.support ?? []) {
      const sb = v.idB(s.b), sr = v.idR(s.r);
      if (sb == null || sr == null) continue;
      const have = groupsOn(v, sb, sr).reduce((a, g) => a + g.count, 0);
      if (have < s.min) fixedAcres += (s.min - have) * (v.bld(sb).acres ?? 1);
    }

    const usableAcres = Math.max(0, acreCapOf(v) - cfg.bufferAcres - fixedAcres);
    const plantAcres = v.bld(plantB).acres ?? 3, fuelAcres = v.bld(fuelB).acres ?? 2;
    let maxPlants = 0, maxMines = 0;
    for (let p = 1; p <= 200; p++) {
      const m = Math.ceil((p * coalPerPlantH) / coalPerMineH - 1e-9);
      if (p * plantAcres + m * fuelAcres <= usableAcres) { maxPlants = p; maxMines = m; }
      else break;
    }

    const pm = core.powerMeasure('power', REGION, v.st, v.catalog, ctx.tick ?? 0, ctx.contracts ?? []);
    const genMw = pm.gen > 0 ? pm.gen : havePlants * mwPerPlant;
    const ownLoadMw = pm.load + pm.waiting + pm.unequipped + pm.starved;
    const soldMw = pm.sold;
    const reserveMw = cfg.powerReserveMw ?? pg.offer?.reserveMw ?? 5;
    const safeSellableMw = Math.max(0, Math.floor(genMw - ownLoadMw - reserveMw));
    const coalPerMin = (havePlants * coalPerPlantH) / 60;
    const coalStock = coalId != null ? stockOf(v, coalId) : 0;
    const coalStockMin = coalPerMin > 0 ? coalStock / coalPerMin : (coalStock > 0 ? Infinity : 0);

    return {
      plantB, plantR, fuelB, fuelR, plantRate, mwPerPlant, coalPerPlantH, fuelRate, coalPerMineH,
      havePlants, haveCoalMines, needMinesNow, needMinesNext, maxPlants, maxMines, usableAcres,
      genMw, ownLoadMw, soldMw, reserveMw, safeSellableMw, coalStock, coalStockMin,
    };
  }

  function powerGridDecide(v, ctx, out, checklist) {
    const pg = ET.powerGrid;
    const plan = powerGridPlan(v, ctx);
    if (!plan) return { wait: 'manual: Power Grid catalog entries missing', readout: { checklist } };

    const m = ctx.mem?.('endgame');
    const mem = m?.get?.() ?? {};
    const prevSold = mem.pgLastSoldMw ?? 0;
    let pendingOfferMw = mem.pgOfferedMw ?? 0;
    if (plan.soldMw > prevSold) {
      pendingOfferMw = Math.max(0, pendingOfferMw - (plan.soldMw - prevSold));
      m?.set({ pgOfferedMw: pendingOfferMw, pgLastSoldMw: plan.soldMw });
    } else if (plan.soldMw < prevSold) {
      m?.set({ pgLastSoldMw: plan.soldMw });
    }
    const unofferedMw = Math.max(0, plan.safeSellableMw - plan.soldMw - pendingOfferMw);
    const readout = {
      checklist,
      powerGrid: {
        havePlants: plan.havePlants, maxPlants: plan.maxPlants,
        haveCoalMines: plan.haveCoalMines, needMinesNow: plan.needMinesNow, maxMines: plan.maxMines,
        genMw: plan.genMw, ownLoadMw: plan.ownLoadMw, soldMw: plan.soldMw,
        pendingOfferMw, safeSellableMw: plan.safeSellableMw, unofferedMw,
        coalStockMin: Number.isFinite(plan.coalStockMin) ? Math.round(plan.coalStockMin) : null,
      },
    };

    const mineNode = {
      b: plan.fuelB, bn: pg.fuelBuilding, r: plan.fuelR, rn: pg.fuelRecipe,
      have: plan.haveCoalMines, want: Math.max(plan.needMinesNow, plan.needMinesNext), floorSpec: pg.fuelFloor,
    };
    const plantNode = {
      b: plan.plantB, bn: pg.plantBuilding, r: plan.plantR, rn: pg.plantRecipe,
      have: plan.havePlants, want: plan.maxPlants, floorSpec: pg.plantFloor,
    };
    const supportNodes = (pg.support ?? []).map((s) => {
      const b = v.idB(s.b), r = v.C.recipes[v.idR(s.r)];
      const have = b != null && r ? groupsOn(v, b, r.id).reduce((a, g) => a + g.count, 0) : 0;
      return { b, bn: s.b, r, rn: s.r, have, want: s.min, floorSpec: s.floor };
    }).filter((n) => n.b != null && n.r != null);
    const allNodes = [...supportNodes, mineNode, plantNode];

    for (const n of [plantNode, mineNode, ...supportNodes]) {
      const bare = v.groups.find((g) => g.building === n.b && g.count > 0 && g.recipe == null && g.name === n.rn);
      if (bare) return { action: setRecipe(v, bare, n.r), readout };
    }

    for (const sNode of supportNodes) {
      if (sNode.have >= sNode.want || !v.unlocked(sNode.bn)) continue;
      const r = ensureNodeStep(v, ctx, sNode, pg.reclaimRecipes, allNodes);
      if (r) return { ...r, readout };
    }

    if (plan.haveCoalMines < plan.needMinesNow) {
      const r = ensureNodeStep(v, ctx, { ...mineNode, want: plan.needMinesNow }, pg.reclaimRecipes, allNodes);
      if (r) return { ...r, readout };
    }

    const minChunkMw = cfg.powerMinChunkMw ?? pg.offer?.minChunkMw ?? 25;
    const coalBufferMin = cfg.powerCoalBufferMin ?? pg.offer?.coalBufferMin ?? 30;
    if (cfg.powerSellAuto !== false && plan.havePlants > 0 && plan.haveCoalMines >= plan.needMinesNow
        && plan.coalStockMin >= coalBufferMin && unofferedMw >= minChunkMw) {
      const rate = cfg.powerOfferRate ?? pg.offer?.rate ?? 850;
      const duration = cfg.powerOfferDuration ?? pg.offer?.duration ?? 172800;
      const graceTicks = cfg.powerOfferGraceTicks ?? pg.offer?.graceTicks ?? 120;
      const t0 = v.mutTick ?? 0;
      const action = {
        id: 'eg:powerOffer:' + unofferedMw + ':' + t0,
        text: 'power-grid: post power offer for ' + unofferedMw + ' MW at ' + usd(rate) + '/MW/10m',
        steps: [{
          msg: { type: 'PostGridOffer', region: REGION, utility: 'power', capacity: unofferedMw, rate, duration, grace_ticks: graceTicks },
          until: (x) => (x.mutTick ?? 0) > t0,
        }],
      };
      if (m) {
        confirmed(action, () => {
          const cur = m.get();
          m.set({ pgOfferedMw: (cur.pgOfferedMw ?? 0) + unofferedMw, pgLastSoldMw: plan.soldMw });
        });
      }
      return { action, readout };
    }

    if (plan.havePlants < plan.maxPlants) {
      if (plan.haveCoalMines < plan.needMinesNext) {
        const r = ensureNodeStep(v, ctx, { ...mineNode, want: plan.needMinesNext }, pg.reclaimRecipes, allNodes);
        if (r) return { ...r, readout };
      }
      const r = ensureNodeStep(v, ctx, { ...plantNode, want: plan.havePlants + 1 }, pg.reclaimRecipes, allNodes);
      if (r) return { ...r, readout };
    }

    return {
      wait: 'Power Grid at max capacity: ' + plan.genMw + ' MW (' + plan.havePlants + '/' + plan.maxPlants + ' plants, '
        + plan.haveCoalMines + ' coal mines, ' + plan.soldMw + ' MW sold' + (pendingOfferMw > 0 ? ', ' + pendingOfferMw + ' MW offered' : '') + ')',
      readout,
    };
  }

  function scaleDecide(v, ctx, out, checklist) {
    const sc = ET.scale;
    let unlockWait = null;
    for (const name of sc.unlocks ?? []) {
      if (v.unlocked(name)) continue;
      const b = v.idB(name), t = b == null ? null : v.N.techs.find((x) => x.building === b);
      const cost = t?.cost ?? (name === 'Refinery' ? cp._refineryCd : 0);
      const preOk = !t?.requires || !!v.st.unlocked_buildings?.includes(t.requires);
      if (b != null && v.research?.building !== b && !(v.st.research_queue ?? []).some((q) => q?.building === b) && !out.cdNeed) {
        out.cdNeed = { b, name, cd: cost, prereqsMet: preOk, note: preOk ? '' : 'needs ' + (v.C.buildings[t?.requires]?.name ?? 'prereq') + ' first' };
      }
      const r = techStep(v, name, b, t, cost, preOk);
      if (r.action) return { ...r, readout: { checklist } };
      if (!unlockWait) unlockWait = r;
    }

    if (!v.unlocked('Refinery')) {
      for (const step of [
        () => plantStep(v, ctx),
        () => buildStep(v, ctx, 'Mine', 'Mine Copper Ore', MINES_PER_SMELTER * SMELTERS, { key: 'mineX3', label: 'x3 merge floor' }),
        () => buildStep(v, ctx, 'Smelter', 'Draw Copper Wire', SMELTERS, { key: 'smeltX3', label: 'Smelt x3 floor' }),
        () => gateStep(v, ctx),
      ]) {
        const r = step();
        if (r) return { ...r, readout: { checklist } };
      }
      return { ...(unlockWait ?? { wait: 'Refinery: waiting' }), readout: { checklist } };
    }

    const resumeGate = gateStep(v, ctx, 'off');
    if (resumeGate) return { ...resumeGate, readout: { checklist } };

    const maxT = maxTier(v);
    let targetT = 1;
    let nodes = solveChain(v, targetT);
    while (targetT < maxT && nodes.length && nodes.every((n) => n.have >= n.want)) {
      targetT++;
      nodes = solveChain(v, targetT);
    }
    const builtNodes = nodes.filter((n) => n.have >= n.want).length;
    const readout = { checklist, scale: { product: sc.product, targetRate: targetT, maxRate: maxT, built: builtNodes, total: nodes.length } };

    let skippedLocked = false;
    for (const node of nodes) {
      if (!v.unlocked(node.bn)) { skippedLocked = true; continue; }
      const bare = v.groups.find((g) => g.building === node.b && g.count > 0 && g.recipe == null && g.name === node.rn);
      if (bare) return { action: setRecipe(v, bare, node.r), readout };
      if (node.have >= node.want) continue;

      const label = node.bn + ' (' + node.rn + ') ' + (node.have + 1) + '/' + node.want;
      if (node.floorSpec && !v.st.layouts?.[node.r.id] && node.have === 0) {
        const obj = cp._floorObj(node.floorSpec.key);
        if (obj) {
          return {
            ...cp._floorAction(ctx, 'endgame', node.r.id, node.r, obj, label + ': the server did not apply the ' + node.floorSpec.label, { id: 'eg:floor:' + node.r.id, text: 'endgame: apply the ' + node.floorSpec.label + ' to ' + node.rn + ' (before its first ' + node.bn + ')' }),
            readout,
          };
        }
      }
      if ((v.pool[node.b] ?? 0) > 0) {
        const g = groupsOn(v, node.b, node.r.id).sort((a, z) => z.count - a.count)[0];
        if (g) {
          const c0 = g.count;
          return {
            action: {
              id: 'eg:assign:' + node.b + ':' + g.id,
              text: 'endgame: assign 1 ' + node.bn + ' from pool to ' + node.rn,
              steps: [{ msg: { type: 'AssignBuildings', group: g.id, amount: 1 }, until: (x) => (x.groups.find((y) => y.id === g.id)?.count ?? 0) >= c0 + 1 }],
            },
            readout,
          };
        }
        const ids = new Set(v.groups.map((x) => x.id));
        return {
          action: {
            id: 'eg:group:' + node.b + ':' + node.r.id,
            text: 'endgame: create group "' + node.rn + '" from pool ' + node.bn,
            steps: [{ msg: { type: 'CreateGroup', building: node.b, amount: 1, name: node.rn, region: REGION }, until: (x) => x.groups.some((y) => !ids.has(y.id) && y.building === node.b) }],
          },
          readout,
        };
      }
      const acresShort = Math.max(0, cfg.bufferAcres + v.bld(node.b).acres - v.freeAcres);
      if (v.acresOwned + acresShort > acreCapOf(v)) return { ...reclaimStep(v, acresShort, nodes), readout };
      return { ...buyStep(v, ctx, node.bn, node.r, label), readout };
    }

    if (skippedLocked && unlockWait) return { ...unlockWait, readout };
    return { wait: sc.product + ' Chain at max capacity: ' + maxT + ' ' + sc.product + '/h (' + nodes.length + '/' + nodes.length + ' steps)', readout };
  }

  function draftingInfo(v) {
    const dr = ET.drafting;
    if (!dr || cfg.draftingOn === false) return { enabled: false, tier: null, md: 0, minMd: cfg.draftingMinMd ?? 500000 };
    const minMd = cfg.draftingMinMd ?? 500000;
    const mdId = v.idI('Manufacturing Data');
    const md = mdId != null ? (v.st.items?.[mdId] ?? 0) : 0;
    const keepFor = (t) => (t.frame === 'Wired Frame' ? Math.max(t.keep, cfg.draftingWiredKeep ?? 12) : t.keep);
    const tier = md >= minMd ? (dr.tiers ?? []).find((t) => v.idR(t.recipe) != null && v.has(t.frame) > keepFor(t)) ?? null : null;
    return { enabled: true, tier, md, minMd, dr };
  }

  function draftingStep(v, ctx, needCd) {
    const info = draftingInfo(v);
    if (!info.enabled) return null;
    const { dr, tier, md, minMd } = info;
    const dbB = v.idB(dr.building);
    if (dbB == null) return null;
    const tierRids = new Set((dr.tiers ?? []).map((t) => v.idR(t.recipe)).filter((id) => id != null));
    const groups = v.groups.filter((g) => g.building === dbB && g.count > 0);
    const m = ctx.mem?.('endgame');

    if (!needCd || !tier) {
      const active = groups.find((g) => !g.paused && (g.recipe == null || tierRids.has(g.recipe)));
      if (active) {
        return {
          action: {
            id: 'eg:draft:pause:' + active.id,
            text: 'endgame: pause Drafting Bureau group ' + active.id + (!needCd ? ' (unlocks complete)' : md < minMd ? ' (MD below reserve)' : ' (frames at reserve)'),
            steps: [{ msg: { type: 'SetPaused', group: active.id, paused: true }, until: (x) => !!x.groups.find((y) => y.id === active.id)?.paused }],
          },
        };
      }
      return null;
    }

    if (!v.unlocked(dr.building)) {
      const t = v.N.techs.find((x) => x.building === dbB);
      const preOk = !t?.requires || !!v.st.unlocked_buildings?.includes(t.requires);
      const r = techStep(v, dr.building, dbB, t, t?.cost ?? 250, preOk);
      return r.action ? r : null;
    }

    const rId = v.idR(tier.recipe), r = rId != null ? v.C.recipes[rId] : null;
    if (!r) return null;
    const bare = groups.find((g) => g.recipe == null);
    if (bare) return { action: setRecipe(v, bare, r) };
    const wrong = groups.find((g) => tierRids.has(g.recipe) && g.recipe !== r.id);
    if (wrong) return { action: setRecipe(v, wrong, r) };
    const paused = groups.find((g) => g.paused && g.recipe === r.id);
    if (paused) {
      const mw = (v.bld(dbB).draws?.power ?? 1) * paused.count, need = (ctx.floorCents ?? 0) + cp._billNeed(v, mw);
      if (v.money < need) return { wait: 'Drafting Bureau: cash ' + usd(v.money) + ' < ' + usd(need) + ' to resume' };
      return {
        action: {
          id: 'eg:draft:resume:' + paused.id,
          text: 'endgame: resume Drafting Bureau group ' + paused.id + ' (' + tier.recipe + ')',
          steps: [{ msg: { type: 'SetPaused', group: paused.id, paused: false }, until: (x) => !x.groups.find((y) => y.id === paused.id)?.paused }],
        },
      };
    }

    const maxB = cfg.draftingMaxBureaus ?? 2;
    const have = groups.filter((g) => g.recipe === r.id).reduce((a, g) => a + g.count, 0);
    if (have < maxB) {
      if (m) m.set({ egDraft: true });
      const b = buyStep(v, ctx, dr.building, r, dr.building + ' (' + tier.recipe + ') ' + (have + 1) + '/' + maxB);
      if (b.action) return b;
    }
    return null;
  }

  function nextInfraTechStep(v, list, blockWait = false) {
    let firstWait = null;
    for (const name of list ?? []) {
      if (v.unlocked(name)) continue;
      const b = v.idB(name), t = b == null ? null : v.N.techs.find((x) => x.building === b);
      const cost = t?.cost ?? (name === 'Refinery' ? cp._refineryCd : 0);
      const preOk = !t?.requires || !!v.st.unlocked_buildings?.includes(t.requires);
      const r = techStep(v, name, b, t, cost, preOk);
      if (r.action) return r;
      if (blockWait && !firstWait) firstWait = r;
    }
    return blockWait ? firstWait : null;
  }

  function ownPowerStep(v, ctx) {
    const subMw = Object.values(v.st.subscriptions ?? {}).reduce((a, r) => a + (r?.power ?? 0), 0);
    if (subMw < (cfg.ownPowerMinMw ?? 150) || !v.unlocked('Power Plant')) return null;
    const plantB = v.idB('Power Plant'), plantR = v.C.recipes[v.idR('Burn Coal')];
    const mineB = v.idB('Mine'), mineR = v.C.recipes[v.idR('Mine Coal')];
    if (plantB == null || !plantR || mineB == null || !mineR) return null;
    const plantRate = v.st.layouts?.[plantR.id]?.fx?.rate ?? 2;
    const mwPerPlant = (plantR.generates?.power ?? 25) * plantRate;
    const havePlants = groupsOn(v, plantB, plantR.id).reduce((a, g) => a + g.count, 0);
    const wantPlants = Math.min(10, Math.floor(subMw / mwPerPlant));
    if (havePlants >= wantPlants) return null;
    const coalId = v.idI('Coal');
    const coalPerRun = plantR.inputs?.find((i) => i.item === coalId)?.amount ?? 30;
    const coalPerPlantH = (7200 / plantR.ticks) * coalPerRun * plantRate;
    const coalPerMineH = (7200 / mineR.ticks) * (mineR.outputs?.[0]?.amount ?? 2) * (v.st.layouts?.[mineR.id]?.fx?.rate ?? 3);
    const needMines = Math.ceil(((havePlants + 1) * coalPerPlantH) / coalPerMineH - 1e-9);
    const rMine = buildStep(v, ctx, 'Mine', 'Mine Coal', needMines, { key: 'mineX3', label: 'x3 merge floor' });
    if (rMine?.action) return rMine;
    const rPlant = buildStep(v, ctx, 'Power Plant', 'Burn Coal', havePlants + 1, { key: 'powerX2', label: 'Power x2 floor' });
    return rPlant?.action ? rPlant : null;
  }

  function achDone(v, id) {
    if (core.achievements?.isUnlocked?.(v.st, id)) return true;
    if (v.st.achievements != null) return false;
    if (id === 9) return (Number(v.st.courier_levels?.capacity) || 0) >= 8;
    if (id === 12) return v.unlocked('Refinery');
    if (id === 16) return v.money >= 1e11;
    if (id === 26) {
      const nodes = solveChain(v, 1, 'Assemble Car');
      return nodes.length > 0 && nodes.every((n) => n.have >= n.want);
    }
    return false;
  }

  function masterRefinerStep(v) {
    if (!v.unlocked('Refinery') || achDone(v, 13)) return null;
    const req = [
      { b: 'Oil Rig', r: 'Pump Crude Oil', min: 2, floor: { key: 'mineX3', label: 'x3 merge floor', rate: 3 } },
      { b: 'Refinery', r: 'Refine Fuel', min: 1 },
      { b: 'Refinery', r: 'Crack Plastic', min: 1 },
      { b: 'Refinery', r: 'Refine Rubber', min: 1 },
    ];
    for (const p of req) {
      const b = v.idB(p.b), rId = v.idR(p.r);
      const paused = b != null && rId != null ? v.groups.find((g) => g.building === b && g.recipe === rId && g.count > 0 && g.paused) : null;
      if (paused) {
        return {
          action: {
            id: 'eg:ach13:resume:' + paused.id,
            text: 'endgame (#13 Master Refiner): resume ' + p.b + ' (' + p.r + ')',
            steps: [{ msg: { type: 'SetPaused', group: paused.id, paused: false }, until: (x) => !x.groups.find((y) => y.id === paused.id)?.paused }],
          },
        };
      }
    }
    return null;
  }

  function qualityControlStep(v, ctx) {
    const m = ctx.mem?.('endgame');
    const pausedStoreId = m?.get?.().qcPausedStore;
    const resumeStore = (why) => {
      if (pausedStoreId == null) return null;
      const sg = v.groups.find((g) => g.id === pausedStoreId);
      if (!sg || !sg.paused) { m?.set({ qcPausedStore: null }); return null; }
      return {
        action: {
          id: 'eg:qc:resume:' + sg.id,
          text: 'endgame (#27 Quality Control): resume Retail Store (' + why + ')',
          steps: [{ msg: { type: 'SetPaused', group: sg.id, paused: false }, until: (x) => { const ok = !x.groups.find((y) => y.id === sg.id)?.paused; if (ok) m?.set({ qcPausedStore: null }); return ok; } }],
        },
      };
    };
    if (cfg.qualityControlOn === false || achDone(v, 27)) return resumeStore('done');
    const q10 = v.groups.find((g) => g.count > 0 && !g.paused && (v.st.recipes?.[g.process ?? g.recipe]?.quality ?? 0) >= 10);
    if (!q10) return resumeStore('no q10 group');
    const rc = v.st.recipes?.[q10.process ?? q10.recipe] ?? v.C.recipes[q10.recipe];
    const itemId = rc?.outputs?.[0]?.item;
    if (itemId == null) return resumeStore('no item');
    if (stockOf(v, itemId) >= 1000) return resumeStore('1,000 q10 held');
    const storeB = v.idB('Retail Store');
    const store = storeB != null ? v.groups.find((g) => g.building === storeB && g.count > 0 && !g.paused && (g.assortment ?? []).includes(itemId)) : null;
    if (store) {
      return {
        action: {
          id: 'eg:qc:pause:' + store.id,
          text: 'endgame (#27 Quality Control): pause Retail Store until 1,000 ' + itemName(v, itemId) + ' (q10) held',
          steps: [{ msg: { type: 'SetPaused', group: store.id, paused: true }, until: (x) => { const ok = !!x.groups.find((y) => y.id === store.id)?.paused; if (ok) m?.set({ qcPausedStore: store.id }); return ok; } }],
        },
      };
    }
    return null;
  }

  function courierAchStep(v) {
    if (achDone(v, 9) || v.owned('Dispatch Office') < 1) return null;
    const lv = Number(v.st.courier_levels?.capacity) || 0;
    if (lv >= 8) return null;
    const cost = core.courierUpgradeFuelCost?.(lv) ?? 150;
    if (v.has('Fuel') < cost + 50) return null;
    return {
      action: {
        id: 'eg:ach9:courier:' + lv,
        text: 'endgame (#9 Heavy Courier): upgrade courier capacity to lv ' + (lv + 1) + ' (' + cost + ' Fuel)',
        steps: [{ msg: { type: 'UpgradeCourier', track: 'capacity' }, until: (x) => (Number(x.st.courier_levels?.capacity) || 0) > lv }],
      },
    };
  }

  function allPointsStep(v, ctx) {
    if (achDone(v, 24)) return null;
    if (![1, 2, 3].every((r) => (v.st.charters?.[r] ?? 0) > 0)) return null;
    const tick = ctx.tick ?? 0;
    if ((v.st.courier_ready_at ?? 0) > tick) return null;
    const active = new Set((v.st.shipments ?? []).filter((s) => !s.returning && s.amount > 0).map((s) => s.region));
    const miss = [1, 2, 3].filter((r) => !active.has(r));
    if (!miss.length || active.size >= 3) return null;
    const wood = v.idI('Wood');
    if (wood == null || stockOf(v, wood) < 10) return null;
    const to = miss[0];
    return {
      action: {
        id: 'eg:ach24:ship:' + to,
        text: 'endgame (#24 All Points): send 1 Wood to region ' + to,
        steps: [{ msg: { type: 'TransferStock', from: 0, to, item: wood, amount: 1, courier: true }, until: (x) => (x.st.shipments ?? []).some((s) => s.region === to && !s.returning && s.amount > 0) }],
      },
    };
  }

  function powerAchStep(v, ctx) {
    if (cfg.powerAchOn === false) return null;
    const au = ctx.mods?.autoUtil;
    const tick = ctx.tick ?? 0;
    const dropGrid = (holdTicks, label) => {
      if ((v.st.subscriptions?.[0]?.power ?? 0) <= 0) return null;
      const hasBuyer = (ctx.contracts ?? []).some((c) => c.utility === 'power' && c.region === 0 && c.state === 'Active' && c.buyer === v.st.ssi?.corp_id);
      if (hasBuyer) return null;
      au?.holdPower?.(0, tick + holdTicks);
      return {
        action: {
          id: 'eg:ach:grid0:' + label,
          text: 'endgame (' + label + '): set Heartland grid power to 0 MW',
          steps: [{ msg: { type: 'SetSubscription', region: 0, utility: 'power', level: 0 }, until: (x) => (x.st.subscriptions?.[0]?.power ?? 0) === 0 }],
        },
      };
    };

    if (!achDone(v, 22) && v.unlocked('Power Plant')) {
      const powered = v.groups.filter((g) => g.count > 0 && !g.paused && (v.bld(g.building).draws?.power ?? 0) > 0).length;
      const pm = core.powerMeasure('power', 0, v.st, v.catalog, tick, ctx.contracts ?? []);
      if (powered >= 10 && pm.gen >= pm.load && pm.load > 0) {
        const d = dropGrid(1200, '#22 Off the Grid');
        if (d) return d;
      }
    }
    if (!achDone(v, 23) && v.unlocked('Solar Farm') && v.unlocked('Battery Bank')) {
      const rSolar = buildStep(v, ctx, 'Solar Farm', 'Harvest Sun', 1);
      if (rSolar?.action) return rSolar;
      const bb = v.idB('Battery Bank');
      if (bb != null && v.owned('Battery Bank') < 2) {
        const bd = v.bld(bb), acres = Math.max(0, cfg.bufferAcres + bd.acres - v.freeAcres);
        const lack = (bd.build_items ?? []).filter((i) => stockOf(v, i.item) < i.amount);
        if (!lack.length && v.acresOwned + acres <= acreCapOf(v)) {
          const price = core.planner.price(bd.cost, v.ownedAll('Battery Bank'), 0);
          let land = 0; for (let i = 0; i < acres; i++) land += cp._acrePriceCents(v.landBought + i);
          if (v.money >= (ctx.floorCents ?? 0) + land + price) {
            const p0 = v.pool[bb] ?? 0, l0 = v.landBought, steps = [];
            if (acres) steps.push({ msg: { type: 'BuyLand', amount: acres, region: REGION }, until: (x) => x.landBought >= l0 + acres });
            steps.push({ msg: { type: 'BuyBuilding', building: bb, amount: 1, region: REGION }, until: (x) => (x.pool[bb] ?? 0) >= p0 + 1 });
            return { action: { id: 'eg:buy:Battery Bank:' + v.owned('Battery Bank'), text: 'endgame (#23 Night Shift): buy Battery Bank', steps, hold: true } };
          }
        }
      }
      const pm = core.powerMeasure('power', 0, v.st, v.catalog, tick, ctx.contracts ?? []);
      const stored = v.st.stored?.[0]?.power ?? 0;
      if (v.owned('Solar Farm') >= 1 && v.owned('Battery Bank') >= 2 && pm.load > 0 && stored >= pm.load * 7200) {
        const d = dropGrid(8000, '#23 Night Shift');
        if (d) return d;
      }
    }
    if (achDone(v, 22) && achDone(v, 23)) au?.clearHold?.(0);
    return null;
  }

  function collectorStep(v, ctx) {
    if (cfg.collectorOn === false || !v.catalog?.goods || achDone(v, 20)) return null;
    const ach = core.achievements;
    const missing = ['raw', 'consumer', 'all'].flatMap((s) => ach.missingGoods(v.st, v.catalog, s));
    const seen = new Set();
    const makerOf = {};
    for (const r of Object.values(v.C.recipes)) {
      const out = r.outputs?.[0]?.item;
      if (out != null && makerOf[out] == null) makerOf[out] = r;
    }
    for (const id of missing) {
      if (seen.has(id)) continue;
      seen.add(id);
      const r = makerOf[id];
      if (!r) continue;
      const nodes = solveChain(v, 1, r.name);
      for (const n of nodes) {
        if (!v.unlocked(n.bn)) {
          const t = v.N.techs.find((x) => x.building === n.b);
          const preOk = !t?.requires || !!v.st.unlocked_buildings?.includes(t.requires);
          const tr = techStep(v, n.bn, n.b, t, t?.cost ?? 0, preOk);
          return tr.action ? tr : null;
        }
        const needStock = n.itemId === id ? 1 : 0;
        if (n.have >= 1 && (needStock === 0 || ach.totalStock(v.st, n.itemId) >= 1)) continue;
        const paused = v.groups.find((g) => g.building === n.b && g.recipe === n.r.id && g.count > 0 && g.paused);
        if (paused) {
          return {
            action: {
              id: 'eg:col:resume:' + paused.id,
              text: 'endgame (Collector ' + itemName(v, id) + '): resume ' + n.bn + ' (' + n.rn + ')',
              steps: [{ msg: { type: 'SetPaused', group: paused.id, paused: false }, until: (x) => !x.groups.find((y) => y.id === paused.id)?.paused }],
            },
          };
        }
        const bare = v.groups.find((g) => g.building === n.b && g.count > 0 && g.recipe == null && g.name === n.rn);
        if (bare) return { action: setRecipe(v, bare, n.r) };
        if (n.have >= 1) continue;
        if ((v.pool[n.b] ?? 0) > 0) return ensureNodeStep(v, ctx, { ...n, want: 1 }, ET.scale?.reclaimRecipes, nodes);
        const acresShort = Math.max(0, cfg.bufferAcres + v.bld(n.b).acres - v.freeAcres);
        if (v.acresOwned + acresShort > acreCapOf(v)) return reclaimStep(v, acresShort, nodes);
        return buyStep(v, ctx, n.bn, n.r, 'Collector: ' + n.bn + ' (' + n.rn + ')');
      }
    }
    return null;
  }

  function lategameDecide(v, ctx, out, checklist) {
    const goal = cfg.lategameGoal ?? 'achievements';
    const drInfo = draftingInfo(v);
    const hasFuel = v.running('Refinery', 'Refine Fuel') > 0 && v.has('Fuel') >= 150;
    const courierMod = ctx.mods?.autoCourier;
    const achSum = out.achievements ?? core.achievements?.summary?.(v.st, v.catalog) ?? null;
    const hints = [];
    if (!achDone(v, 14) || !achDone(v, 15)) hints.push('Module Watch: filter quirks >= 5 / mythic for #14/#15');
    if (!achDone(v, 25) && v.owned('Dispatch Office') >= 1) hints.push('Dispatch Office: buy 24 h offline auto-ship before going offline (#25)');
    if (!achDone(v, 8) && v.unlocked('Depot')) hints.push('Depot: max fleet speed for #8 Full Throttle');
    const lategame = {
      stage: out.lategameStage ?? (v.unlocked('Refinery') ? 'F' : 'E'),
      goal,
      drafting: !drInfo.enabled ? 'off' : drInfo.tier ? drInfo.tier.recipe : (drInfo.md < drInfo.minMd ? 'MD below reserve' : 'frames at reserve'),
      courier: hasFuel ? (courierMod?.conf?.on ? 'autoCourier on' : 'Fuel ready: enable autoCourier') : 'waiting for Fuel',
      ...(achSum ? { achievements: achSum.unlocked + '/' + achSum.total } : {}),
      ...(hints.length ? { hints } : {}),
    };
    const withLg = (res) => ({ ...res, readout: { ...(res.readout ?? {}), checklist, lategame } });

    if (!v.unlocked('Refinery')) {
      const b = v.idB('Refinery'), t = b == null ? null : v.N.techs.find((x) => x.building === b), cost = t?.cost ?? cp._refineryCd;
      const preOk = !t?.requires || !!v.st.unlocked_buildings?.includes(t.requires);
      if (b != null && v.research?.building !== b) out.cdNeed = { b, name: 'Refinery', cd: cost, prereqsMet: preOk, note: preOk ? '' : 'needs Oil Rig first' };
      const ref = techStep(v, 'Refinery', b, t, cost, preOk);
      if (ref.action) return withLg(ref);
      for (const step of [
        () => plantStep(v, ctx),
        () => buildStep(v, ctx, 'Mine', 'Mine Copper Ore', MINES_PER_SMELTER * SMELTERS, { key: 'mineX3', label: 'x3 merge floor' }),
        () => buildStep(v, ctx, 'Smelter', 'Draw Copper Wire', SMELTERS, { key: 'smeltX3', label: 'Smelt x3 floor' }),
      ]) {
        const r = step();
        if (r) return withLg(r);
      }
      const dr = draftingStep(v, ctx, true);
      if (dr) return withLg(dr);
      if (!(drInfo.enabled && drInfo.md >= drInfo.minMd && v.unlocked(ET.drafting.building))) {
        const g = gateStep(v, ctx);
        if (g) return withLg(g);
      }
      return withLg(ref);
    }

    const resumeGate = gateStep(v, ctx, 'off');
    if (resumeGate) return withLg(resumeGate);

    const allTechNames = goal === 'allTech' || (goal === 'achievements' && !achDone(v, 20))
      ? [...(ET.infraUnlocks ?? []), ...[...v.N.techs].sort((a, b) => (a.cost ?? 0) - (b.cost ?? 0)).map((t) => v.C.buildings[t.building]?.name).filter(Boolean)]
      : (ET.infraUnlocks ?? []);
    const uniqTechs = [...new Set(allTechNames)];
    const needCd = uniqTechs.some((n) => !v.unlocked(n));

    if (goal === 'achievements') {
      const rQc = qualityControlStep(v, ctx);
      if (rQc) return withLg(rQc);
      if (!v.unlocked('Chemical Plant')) {
        const rChem = nextInfraTechStep(v, ['Chemical Plant'], true);
        if (rChem?.action) return withLg(rChem);
        const rDraft = draftingStep(v, ctx, needCd);
        if (rDraft) return withLg(rDraft);
        return withLg(rChem ?? { wait: 'Chemical Plant: waiting' });
      }
      const rInfra = nextInfraTechStep(v, uniqTechs, false);
      if (rInfra) return withLg(rInfra);
      const rDraft = draftingStep(v, ctx, needCd);
      if (rDraft) return withLg(rDraft);
      const rMr = masterRefinerStep(v);
      if (rMr) return withLg(rMr);
      const rCour = courierAchStep(v);
      if (rCour) return withLg(rCour);
      const rPts = allPointsStep(v, ctx);
      if (rPts) return withLg(rPts);
      if (!achDone(v, 26)) {
        return withLg(scaleDecide(v, ctx, out, checklist));
      }
      const rPowAch = powerAchStep(v, ctx);
      if (rPowAch) return withLg(rPowAch);
      const rCol = collectorStep(v, ctx);
      if (rCol) return withLg(rCol);
      if (!achDone(v, 16)) {
        return withLg({ wait: 'Lategame (achievements): banking cash to $1B for #16 Ten Figures' });
      }
      return withLg({ wait: 'Lategame (achievements): all automated achievements complete' });
    }

    if (goal === 'supplyChain') {
      if (!v.unlocked('Chemical Plant')) {
        const rChem = nextInfraTechStep(v, ['Chemical Plant'], true);
        if (rChem?.action) return withLg(rChem);
        const rDraft = draftingStep(v, ctx, needCd);
        if (rDraft) return withLg(rDraft);
        return withLg(rChem ?? { wait: 'Chemical Plant: waiting' });
      }
      const rInfra = nextInfraTechStep(v, ET.infraUnlocks, false);
      if (rInfra) return withLg(rInfra);
      const rDraft = draftingStep(v, ctx, needCd);
      if (rDraft) return withLg(rDraft);
      return withLg(scaleDecide(v, ctx, out, checklist));
    }

    const rTech = nextInfraTechStep(v, uniqTechs, false);
    if (rTech) return withLg(rTech);

    for (const p of ET.petrochem ?? []) {
      if (!v.unlocked(p.b)) continue;
      const r = buildStep(v, ctx, p.b, p.r, p.min, p.floor);
      if (r) return withLg(r);
    }

    const rDraft = draftingStep(v, ctx, needCd);
    if (rDraft) return withLg(rDraft);

    const rPow = ownPowerStep(v, ctx);
    if (rPow) return withLg(rPow);

    if (goal === 'allTech' && needCd) {
      const waitTech = nextInfraTechStep(v, uniqTechs, true);
      if (waitTech) return withLg(waitTech);
    }
    return withLg({ wait: 'Lategame (' + goal + ') steady: infrastructure and petrochem online' });
  }

  function endgameDecide(v, ctx, out) {
    const checklist = TARGETS.map(([n, want]) => ({ item: n, have: Math.floor(v.has(n)), want, ok: v.has(n) >= want }));
    const finished = !!out.finished || (Array.isArray(out.E) && out.E.length > 0 && out.E.every((c) => c.ok));
    if (!finished) {
      const r = gateStep(v, ctx, 'resume');
      return { ...(r ?? {}), wait: r?.wait ?? (r?.action ? undefined : 'end conditions E1-E5 not all true'), readout: { checklist } };
    }
    if (ET.powerGrid) return powerGridDecide(v, ctx, out, checklist);
    if (ET.infraUnlocks) return lategameDecide(v, ctx, out, checklist);
    if (ET.scale) return scaleDecide(v, ctx, out, checklist);
    const b = v.idB('Refinery'), t = b == null ? null : v.N.techs.find((x) => x.building === b), cost = t?.cost ?? cp._refineryCd;
    const preOk = !t?.requires || !!v.st.unlocked_buildings?.includes(t.requires);
    if (b != null && !v.unlocked('Refinery') && v.research?.building !== b) out.cdNeed = { b, name: 'Refinery', cd: cost, prereqsMet: preOk, note: preOk ? '' : 'needs Oil Rig first' };
    const ref = techStep(v, 'Refinery', b, t, cost, preOk);
    if (ref.action) return { ...ref, readout: { checklist } };
    for (const step of [
      () => plantStep(v, ctx),
      () => buildStep(v, ctx, 'Mine', 'Mine Copper Ore', MINES_PER_SMELTER * SMELTERS, { key: 'mineX3', label: 'x3 merge floor' }),
      () => buildStep(v, ctx, 'Smelter', 'Draw Copper Wire', SMELTERS, { key: 'smeltX3', label: 'Smelt x3 floor' }),
      () => gateStep(v, ctx),
    ]) {
      const r = step();
      if (r) return { ...r, readout: { checklist } };
    }
    return { ...ref, readout: { checklist } };
  }

  function egContext(v, ctx) {
    if (!ctx.mem) return;
    const m = ctx.mem('endgame'), o = m.get(), mine = o.egMine ?? [];
    if (!mine.length) return;
    const keep = [], user = [];
    for (const id of mine) { const g = v.groups.find((x) => x.id === id); if (g && g.count > 0 && g.paused) keep.push(id); else if (g && g.count > 0) user.push(id); }
    if (keep.length !== mine.length) m.set({ egMine: keep, ...(user.length ? { egUser: [...new Set([...(o.egUser ?? []), ...user])] } : {}) });
  }

  cp.addDirector({
    name: 'endgame', order: 90, always: true,
    defaults: core.plans.copy(core.plans.current().core.directors.endgame.defaults ?? {}),
    context: egContext,
    decide: endgameDecide,
    whenOff: (v, ctx) => gateStep(v, ctx, 'off'),
    duties: () => [{ duty: 'endgame: Drafting Bureau, Refinery & infrastructure, petrochem, and supply chain scaling', owner: 'Core plan', done: cfg.dir_endgame === true }],
  });
  cp._endgame = { endgameDecide, gateStep, egContext, CHAIN, MINES_PER_SMELTER, solveChain, maxTier, reclaimStep, scaleDecide, powerGridPlan, powerGridDecide, draftingStep, ownPowerStep, lategameDecide, masterRefinerStep, qualityControlStep, courierAchStep, allPointsStep, powerAchStep, collectorStep };
}
