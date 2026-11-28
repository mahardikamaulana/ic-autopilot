export function registerEndgameDirector(cp, core) {
  const cfg = cp.cfg, usd = cp._usd;
  const TARGETS = cp._cadence?.TARGETS;
  if (!TARGETS) throw new Error('cp-cadence did not load');
  const REGION = 0, ACRE_CAP = 360;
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
    if (v.acresOwned + acres > ACRE_CAP) return { wait: label + ': no free acre and Heartland is at its cap (' + ACRE_CAP + ' acres)' };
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
    const met = (n) => v.has(n) >= TARGETS.find(([x]) => x === n)[1];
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

  function solveChain(v, targetRate = 1) {
    const sc = ET.scale;
    if (!sc) return [];
    const rootId = v.idR(sc.recipe);
    const rootR = rootId != null ? v.C.recipes[rootId] : null;
    if (!rootR) return [];
    const makerOf = {};
    for (const r of Object.values(v.C.recipes)) {
      const out = r.outputs?.[0]?.item;
      if (out != null && makerOf[out] == null) makerOf[out] = r;
    }
    const rootItem = rootR.outputs?.[0]?.item;
    if (rootItem != null) makerOf[rootItem] = rootR;

    const demand = {};
    const order = [];
    const seen = new Set();
    function visit(itemId, qtyPerHr) {
      demand[itemId] = (demand[itemId] ?? 0) + qtyPerHr;
      const r = makerOf[itemId];
      if (!r) return;
      const outAmt = r.outputs.find((o) => o.item === itemId)?.amount || 1;
      const runsPerHr = qtyPerHr / outAmt;
      for (const inp of r.inputs ?? []) visit(inp.item, runsPerHr * inp.amount);
      if (!seen.has(r.id)) {
        seen.add(r.id);
        order.push({ r, itemId });
      }
    }
    if (rootItem != null) visit(rootItem, targetRate);

    return order.map(({ r, itemId }) => {
      const b = r.building;
      const bd = v.bld(b);
      const bn = bd.name;
      const rn = r.name;
      const qtyPerHr = demand[itemId] ?? 0;
      const outAmt = r.outputs.find((o) => o.item === itemId)?.amount || 1;
      const floorSpec = sc.floors?.[rn] ?? sc.floors?.[bn] ?? null;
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
    let best = 1;
    for (let t = 1; t <= 50; t++) {
      const nodes = solveChain(v, t);
      if (!nodes.length) break;
      const needAcres = nodes.reduce((a, n) => a + n.acres, 0) + fixedNonChainAcres(v, nodes);
      if (needAcres <= ACRE_CAP - cfg.bufferAcres) best = t;
      else break;
    }
    return best;
  }

  function reclaimStep(v, needAcres, nodes) {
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
    for (const rn of ET.scale?.reclaimRecipes ?? []) {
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
    return { wait: 'Heartland at cap (' + ACRE_CAP + ' acres): need ' + needAcres + ' acre(s) and no reclaimable buildings left' };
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
      if (v.acresOwned + acresShort > ACRE_CAP) return { ...reclaimStep(v, acresShort, nodes), readout };
      return { ...buyStep(v, ctx, node.bn, node.r, label), readout };
    }

    if (skippedLocked && unlockWait) return { ...unlockWait, readout };
    return { wait: sc.product + ' Chain at max capacity: ' + maxT + ' ' + sc.product + '/h (' + nodes.length + '/' + nodes.length + ' steps)', readout };
  }

  function endgameDecide(v, ctx, out) {
    const checklist = TARGETS.map(([n, want]) => ({ item: n, have: Math.floor(v.has(n)), want, ok: v.has(n) >= want }));
    const finished = !!out.finished || (Array.isArray(out.E) && out.E.length > 0 && out.E.every((c) => c.ok));
    if (!finished) {
      const r = gateStep(v, ctx, 'resume');
      return { ...(r ?? {}), wait: r?.wait ?? (r?.action ? undefined : 'end conditions E1-E5 not all true'), readout: { checklist } };
    }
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
    context: egContext,
    decide: endgameDecide,
    whenOff: (v, ctx) => gateStep(v, ctx, 'off'),
    duties: () => [{ duty: 'endgame: Assembly Plant, copper Mines, wire Smelter, stock gates, Refinery start (off unless cfg.dir_endgame)', owner: 'Core plan', done: cfg.dir_endgame === true }],
  });
  cp._endgame = { endgameDecide, gateStep, egContext, CHAIN, MINES_PER_SMELTER, solveChain, maxTier, reclaimStep, scaleDecide };
}
