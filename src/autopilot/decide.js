import { REGION, MAX_POWER } from './snapshot.js';

export function createDecide(core, cfg, S, deps) {
  const { B, R, bId, rId, iId, PLAN, whyNoneMade, usd, iname, bname, moneyFloor, acrePrice, buildCost } = S;

  let TASK = {}, NAMES = {}, HOME_MADE = [], NEVER_SELL = [], NEVER_BUY = [], TECHS = [], TARGETS = [], ASSIGN = {}, SELL = {}, BOOSTER = {}, tablesFor = null;

  const GATES = {
    stockOrMade(s, b, g) {
      const item = iId(g.item), need = cfg[g.need];
      if (s.has(item) >= need) return true;
      const proto = (s.bld(b).build_items ?? []).find((i) => i.item === item)?.amount ?? 0;
      const tech = s.catalog.techs.find((t) => t.building === b);
      const net = (s.makePerMin[item] ?? 0) - (s.eatPerMin[item] ?? 0);
      if (tech && proto > 0 && s.has(item) >= proto && s.has(item) - proto + net * tech.ticks / 120 >= need - proto) return true;
      return `need ${need} ${g.item} on hand (or ${proto} and enough ${g.maker} output during the research)`;
    },
  };

  function tables() {
    const p = PLAN();
    TASK = {};
    ASSIGN = {};
    for (const a of p.assign) {
      const b = bId(a.b);
      if (a.task) { TASK[b] = rId(a.task); ASSIGN[b] = { task: TASK[b] }; } else if (a.pick) ASSIGN[b] = { pick: a.pick.map(rId) }; else ASSIGN[b] = { capped: rId(a.capped) };
    }
    NAMES = Object.fromEntries(Object.entries(p.groupNames).map(([r, n]) => [rId(r), n]));
    HOME_MADE = p.homeMade.map(iId);
    NEVER_SELL = p.neverSell.map(iId);
    NEVER_BUY = p.neverBuy.map(iId);
    TECHS = p.unlocks.map((u) => {
      const b = bId(u.b);
      return { b, phase: u.phase, ...(u.gate ? { gate: (s) => GATES[u.gate.type](s, b, u.gate) } : {}), ...(u.optional ? { optional: true } : {}), ...(u.when ? { when: u.when } : {}) };
    });
    TARGETS = p.targets.map((t) => ({ ...t, b: bId(t.b), r: rId(t.recipe) }));
    const sl = p.sell;
    SELL = {
      autoShip: { ...sl.autoShip, id: iId(sl.autoShip.item) },
      always: sl.always.map(iId),
      small: sl.smallLoads.items.map(iId),
      smallUntil: sl.smallLoads.until.map(bId),
      reserve: Object.fromEntries(Object.entries(sl.reserve).map(([n, k]) => [iId(n), k])),
    };
    BOOSTER = { b: bId(p.booster.building), after: bId(p.booster.after) };
    tablesFor = cfg.plan;
  }

  function planView(s) {
    const a = {
      unlocked: (n) => s.unlocked(bId(n)),
      owned: (n) => s.owned(bId(n)),
      running: (b, r) => s.running(bId(b), rId(r)),
      runningEquipped: (b, r) => s.runningEquipped(bId(b), rId(r)),
      has: (n) => s.has(iId(n)),
      get acresUsed() { return s.acresUsed; },
      ref: (n) => (n === 'requiredUnlocks' ? techPlan().every((t) => t.optional || s.unlocked(t.b)) : core.plans.test(PLAN().refs[n], a)),
      targetsMet: (list) => list.every((rn) => { const row = rowOf(rId(rn)); return haveOf(s, row) >= targetOf(s, row); }),
    };
    return a;
  }
  const planHolds = (s, spec) => core.plans.test(spec, planView(s));
  const techPlan = () => TECHS.filter((t) => !t.when || cfg[t.when]);

  function longestReady(s) {
    if (!s.researchIdle) return null;
    let best = null;
    for (const t of techPlan()) {
      const tech = s.catalog.techs.find((x) => x.building === t.b);
      if (!tech || s.unlocked(t.b) || s.cd < tech.cost || (tech.requires != null && !s.unlocked(tech.requires))) continue;
      if ((t.gate ? t.gate(s) : true) !== true || (s.bld(t.b).build_items ?? []).some((i) => s.has(i.item) < i.amount)) continue;
      if (!best || tech.ticks > best.ticks) best = { t, ticks: tech.ticks };
    }
    return best?.t ?? null;
  }

  function nextTech(s) {
    if (deps.coreOwns()) return null;
    if (deps.nowMs() < deps.getLongUnlockUntil()) { const t = longestReady(s); if (t) return t; }
    for (const t of techPlan()) {
      if (s.unlocked(t.b)) continue;
      if (s.research?.building === t.b || s.queue.some((q) => q.building === t.b)) return null;
      return t;
    }
    return null;
  }
  function nextQueueable(s) {
    if (deps.coreOwns() || !s.canQueue || s.researchIdle || 5 - s.queue.length - (s.research ? 1 : 0) <= 0) return null;
    return techPlan().find((t) => !s.unlocked(t.b) && s.research?.building !== t.b && !s.queue.some((q) => q.building === t.b)) ?? null;
  }
  const pendingTech = (s, b) => s.research?.building === b || s.queue.some((q) => q.building === b);

  const TARGET_FNS = {
    demand(s, row, t) {
      const started = bId(t.startedBy);
      if (!(s.unlocked(started) || s.research?.building === started)) return s.totalBuildings >= t.early.at ? t.early.n : t.early.else;
      const per = s.st.layouts?.[row.r]?.fx?.rate ?? 1;
      const item = iId(t.item), eat = s.eatPerMin[item] ?? 0;
      const forDemand = s.has(item) >= eat * t.stockMinutes ? 0 : Math.ceil(eat * t.headroom / per);
      return Math.max(cfg[t.cfg], t.per[1] * cfg[t.per[0]], forDemand);
    },
    feed(s, row, t) {
      const min = cfg[t.min], fr = rId(t.feeds);
      const sheet = s.recipe(fr), mine = s.recipe(row.r), out = mine?.outputs?.[0];
      const per = out && sheet?.inputs.find((i) => i.item === out.item)?.amount;
      if (!per) return min;
      const rate = (x) => s.st.layouts?.[x]?.fx?.rate ?? 1;
      const smelters = Math.max(cfg[t.count], s.running(bId(t.by), fr));
      const eat = smelters * rate(fr) * per / sheet.ticks, make = rate(row.r) * out.amount / mine.ticks;
      return Math.max(min, Math.ceil(eat / make - 1e-9));
    },
    gold: (s, row, t) => (Number.isFinite(cfg[t.cfg]) ? cfg[t.cfg] : techPlan().some((x) => !x.optional && !s.unlocked(x.b)) ? t.auto : 0),
  };

  const rowOf = (r) => TARGETS.find((x) => x.r === r);
  const targetOf = (s, row) => (row.target.type ? TARGET_FNS[row.target.type](s, row, row.target) : cfg[row.target.cfg]);
  const recipeTarget = (s, r) => targetOf(s, rowOf(r));
  const mineTarget = (s, r) => recipeTarget(s, r);
  const goldTarget = (s) => recipeTarget(s, R.MINE_GOLD);

  function pickRecipe(s, b) {
    for (const r of ASSIGN[b].pick) {
      const row = rowOf(r);
      if ((!row.assignWhen || planHolds(s, row.assignWhen)) && s.running(b, r) < targetOf(s, row)) return r;
    }
    return null;
  }
  const isPick = (b) => !!ASSIGN[b]?.pick;
  const cappedFree = (s, b) => Math.max(0, recipeTarget(s, ASSIGN[b].capped) - s.running(b, ASSIGN[b].capped));
  const isCapped = (b) => ASSIGN[b]?.capped != null;
  const poolTake = (s, b, n) => (isCapped(b) ? Math.min(n, cappedFree(s, b)) : n);
  function poolRecipe(s, b) {
    if (isCapped(b)) return cappedFree(s, b) > 0 ? ASSIGN[b].capped : null;
    return isPick(b) ? pickRecipe(s, b) : TASK[b];
  }
  const poolFor = (s, b, r) => ((s.pool[b] ?? 0) > 0 && pickRecipe(s, b) === r ? s.pool[b] : 0);
  const haveOf = (s, row) => (row.have === 'owned' ? s.owned(row.b) : row.have === 'running' ? s.running(row.b, row.r) : s.running(row.b, row.r) + poolFor(s, row.b, row.r));

  function criticalTargets(s) {
    const out = [];
    for (const row of TARGETS) {
      if (row.when && !planHolds(s, row.when)) continue;
      const target = targetOf(s, row), have = haveOf(s, row);
      if (s.unlocked(row.b) && have < target) out.push({ b: row.b, recipe: row.r, target, have });
    }
    return out;
  }

  const unpackCache = new Map();
  const unpack = (str) => {
    let o = unpackCache.get(str);
    if (!o) {
      o = Object.freeze(Object.fromEntries(str.split(' ').map((t) => {
        const [x, y, item, rot] = t.split(/[,:]/).map(Number);
        return [`${x},${y}`, Object.freeze({ item, rot })];
      })));
      unpackCache.set(str, o);
    }
    return o;
  };
  const X3_MERGE = (eq) => unpack(`0,0:${eq}:0 0,1:${eq}:0 1,0:123:0 1,1:123:0 2,0:127:0 2,1:123:3 3,0:123:0 4,0:123:0 4,1:${eq}:0`);
  const SMELT_X3 = '0,0:123:1 0,1:127:1 0,2:123:1 0,3:123:0 1,0:113:0 1,2:123:3 1,3:126:0 2,3:123:0 3,0:123:0 3,2:123:0 3,3:126:0 4,0:123:0 4,1:113:0 4,3:123:0 5,0:123:0 5,3:123:0 6,0:123:0 6,1:123:0 6,2:113:0 7,0:123:0 7,1:123:0';
  const WORKSHOP_V1 = core.floorDesigns.workshopV1;
  const RIVET_X3 = core.floorDesigns.rivetX3;
  const FURNITURE_V1 = new Set(['Make Bookshelf', 'Make Table', 'Make Chair']);
  const FURNITURE_RIVET = new Set(['Make Bench', 'Make Desk']);
  const FLOOR_LIBRARY = [
    {
      name: 'x3 merge', rate: 3,
      fits: (s, r) => {
        const rc = s.recipe(r), b = rc && s.bld(rc.building);
        if (!rc || rc.inputs.length || b.floor_w !== 5 || b.floor_h !== 2) return null;
        return b.operations?.includes('Extract') ? unpack(core.floorDesigns.mineX3) : b.operations?.includes('Cultivate') ? X3_MERGE(122) : null;
      },
    },
    { name: 'Saw x2', rate: 2, recipes: ['Saw Planks'], cells: '0,0:123:1 0,1:123:0 1,0:123:0 1,1:126:0 2,0:123:0 2,1:123:0 3,0:114:0 3,1:114:0 5,0:123:0 5,1:123:0' },
    { name: 'Smelt x3', rate: 3, recipes: ['Roll Iron Sheet', 'Roll Steel Sheet', 'Draw Copper Wire'], cells: core.floorDesigns.smeltX3 },
    { name: 'Kiln x3', rate: 3, recipes: ['Mix Concrete', 'Blow Glass'], cells: SMELT_X3 },
    { name: 'Frame Timber x5', rate: 5, recipes: ['Assemble Wooden Frame'], cells: WORKSHOP_V1 },
    { name: 'Workshop v1 x5', rate: 5, fits: (s, r) => (FURNITURE_V1.has(s.recipe(r)?.name) ? unpack(WORKSHOP_V1) : null) },
    { name: 'Rivet x3', rate: 3, recipes: ['Assemble Iron Frame'], cells: RIVET_X3 },
    { name: 'Rivet x3 (two inputs)', rate: 3, fits: (s, r) => (FURNITURE_RIVET.has(s.recipe(r)?.name) ? unpack(RIVET_X3) : null) },
  ];

  const keyCache = new WeakMap();
  const cellsKey = (cells) => {
    const frozen = cells && Object.isFrozen(cells);
    if (frozen) { const k = keyCache.get(cells); if (k !== undefined) return k; }
    const k = JSON.stringify(Object.entries(cells ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    if (frozen) keyCache.set(cells, k);
    return k;
  };
  function bomOf(s, cells) {
    const out = {};
    for (const c of Object.values(cells ?? {})) for (const m of s.catalog.pieces?.[c.item]?.materials ?? []) out[m.item] = (out[m.item] ?? 0) + m.amount;
    return out;
  }
  const listToMap = (list) => Object.fromEntries((list ?? []).map((i) => [i.item, i.amount]));

  const scoreCache = new Map();
  let scorerBroken = false;
  function engineRate(s, r, cells) {
    if (!s.engine || scorerBroken) return null;
    const k = `${r}|${cellsKey(cells)}`;
    if (scoreCache.has(k)) return scoreCache.get(k);
    try {
      const out = s.engine.evaluateLayout(r, JSON.stringify(cells));
      const rate = (typeof out === 'string' ? JSON.parse(out) : out)?.fx?.rate ?? null;
      if (scoreCache.size >= 20000) scoreCache.clear();
      scoreCache.set(k, rate);
      return rate;
    } catch { scorerBroken = true; return null; }
  }

  function floorPlans(s) {
    if (s._floors) return s._floors;
    const tasks = new Map();
    for (const g of s.groups) if (g.recipe != null && g.count > 0) tasks.set(g.recipe, (tasks.get(g.recipe) ?? 0) + g.count);
    const out = [];
    for (const [r, buildings] of tasks) {
      const rc = s.recipe(r);
      if (!rc) continue;
      const lay = s.st.layouts?.[r];
      const curBom = lay?.bom ? listToMap(lay.bom) : listToMap(s.bld(rc.building).default_kit);
      const cur = { name: lay ? 'current plan' : 'default plan', rate: lay?.fx?.rate ?? (lay ? engineRate(s, r, lay.cells) : null) ?? 1, key: lay ? cellsKey(lay.cells) : null };
      /** @type {any[]} */
      const cands = [];
      for (const e of FLOOR_LIBRARY) {
        const cells = e.fits ? e.fits(s, r) : e.recipes.includes(rc.name) ? unpack(e.cells) : null;
        if (cells) cands.push({ name: e.name, cells, known: e.rate });
      }
      for (const [name, d] of Object.entries(s.st.designs?.[r] ?? {})) cands.push({ name: `saved "${name}"`, cells: d.cells, known: d.fx?.rate ?? null });
      let best = null;
      for (const c of cands) {
        const scored = engineRate(s, r, c.cells);
        c.rate = scored ?? c.known ?? 0;
        c.scored = scored != null;
        c.bom = bomOf(s, c.cells);
        c.key = cellsKey(c.cells);
        c.value = Object.entries(c.bom).reduce((a, [i, n]) => a + n * (s.catalog.items[i]?.base_value ?? 0), 0);
        if (!best || c.rate > best.rate || (c.rate === best.rate && c.value < best.value)) best = c;
      }
      const upgrade = !!best && best.rate > cur.rate && best.key !== cur.key;
      const delta = {};
      if (upgrade) for (const [i, n] of Object.entries(best.bom)) { const d = (n - (curBom[i] ?? 0)) * buildings; if (d > 0) delta[i] = d; }
      out.push({ r, task: rc.name, building: rc.building, buildings, cur, best, upgrade, delta });
    }
    s._floors = out;
    return out;
  }

  function floorBlock(s, f) {
    const short = Object.entries(f.delta).filter(([i, n]) => s.has(+i) < n);
    if (!short.length) return null;
    return { why: `waiting for parts: ${short.map(([i, n]) => `${Math.floor(s.has(+i))}/${n} ${iname(s, +i)}`).join(', ')}`, short };
  }

  function floorReserve(s, item) {
    if (!cfg.floorUpgrades || !s.madeHere.has(item)) return 0;
    let r = 0;
    for (const f of floorPlans(s)) if (f.upgrade && floorBlock(s, f)) r += f.delta[item] ?? 0;
    return r;
  }

  function floorTable(s) {
    return floorPlans(s).map((f) => {
      const block = f.upgrade ? floorBlock(s, f) : null;
      return {
        task: f.task, buildings: f.buildings, now: `x${f.cur.rate}`, best: `x${f.best?.rate ?? '?'}`,
        plan: f.best?.name ?? '—', scored: f.best?.scored ? 'live' : 'known',
        parts: f.upgrade ? Object.entries(f.delta).map(([i, n]) => `${n} ${iname(s, +i)}`).join(', ') || '—' : '—',
        status: !f.upgrade ? '✓ at best' : block ? block.why : 'ready to apply',
      };
    });
  }

  const planDone = (s) => planHolds(s, PLAN().done);
  function phaseOf(s) {
    if (planDone(s)) return 'done';
    const ps = PLAN().phases;
    for (const p of ps) if (!planHolds(s, p.until)) return p.phase;
    return ps[ps.length - 1].phase + 1;
  }

  let A = null;
  const setActions = (actionsMod) => { A = actionsMod; };

  const STOP = Symbol('stop');
  function* candidates(s) {
    let owns, nt, qt;
    const ctx = {
      owns: () => (owns ??= deps.coreOwns()),
      nt: () => (nt === undefined ? (nt = nextTech(s)) : nt),
      qt: () => (qt === undefined ? (qt = ctx.nt() ? null : nextQueueable(s)) : qt),
    };
    for (const r of PLAN().rules) {
      if (!r.keep && ctx.owns()) continue;
      const f = RULES[r.rule];
      if (!f) throw new Error('plan preset: unknown rule ' + r.rule);
      if ((yield* f(s, ctx, r)) === STOP) return;
    }
  }

  const RULES = {
    *resumePaused(s) {
      if (!cfg.resumePaused) return;
      for (const g of s.groups) {
        if (!g.paused || !deps.billPaused.has(g.id) || deps.userPaused.has(g.id) || deps.keptPaused.has(g.id)) continue;
        const mw = s.drawOf(g.building) * g.count;
        if (s.money < moneyFloor(s, mw) + mw * 1000) { yield { wait: `"${g.name}" is paused (unpaid bill?): waiting for cash to resume` }; continue; }
        yield A.act(`resume:${g.id}`, `resume "${g.name}" (paused, bills affordable again)`,
          { msg: { type: 'SetPaused', group: g.id, paused: false }, until: (x) => !x.st.groups[g.id]?.paused });
      }
    },
    *power(s) {
      const powerShort = s.powerNeed - s.powerBought;
      if (powerShort > s.powerHave && !s.autoPower) {
        const level = Math.min(MAX_POWER, powerShort);
        if (level > s.powerHave) {
          yield A.act('power', `power: groups draw ${s.powerNeed} MW${s.powerBought > 0 ? `, ${s.powerBought} MW bought` : ''}, subscribed ${s.powerHave}`,
            { msg: { type: 'SetSubscription', region: REGION, utility: 'power', level }, until: (x) => x.powerHave === level });
        }
        if (powerShort > MAX_POWER) yield { wait: `power need ${powerShort} MW is above the ${MAX_POWER} MW grid cap` };
      }
    },
    *boosterCleanup(s) {
      for (const [bs, left] of Object.entries(deps.boosterLeft)) {
        const b = +bs, n = Math.min(left, s.pool[b] ?? 0);
        if (!left) continue;
        if (!n) { deps.boosterLeft[b] = 0; continue; }
        const p0 = s.pool[b];
        const a = A.act(`booster:cleanup:${b}`, `CD booster cleanup: demolish ${n} leftover ${bname(s, b)}`,
          { msg: { type: 'DemolishBuilding', building: b, amount: n, region: REGION }, until: (x) => (x.pool[b] ?? 0) <= p0 - n });
        a.meta = { b, n };
        yield a;
      }
    },
    *assignPool(s) {
      for (const [bs, total] of Object.entries(s.pool)) {
        const b = +bs;
        const n = total - (deps.boosterLeft[b] ?? 0) - deps.farmCamps(s, b);
        if (n <= 0) continue;
        const r = poolRecipe(s, b);
        if (r == null) continue;
        yield A.assignAction(s, b, r, isPick(b) ? 1 : poolTake(s, b, n));
      }
    },
    *idleGroups(s) {
      for (const g of s.groups) {
        if (g.recipe != null || isCapped(g.building)) continue;
        const r = poolRecipe(s, g.building);
        if (r == null) continue;
        yield A.act(`recipe:${g.id}`, `idle group "${g.name}" → ${NAMES[r]}`,
          { msg: { type: 'SetRecipe', group: g.id, recipe: r }, until: (x) => x.st.groups[g.id]?.recipe === r });
      }
    },
    *buyKits(s) {
      if (!cfg.buyKits) return;
      for (const p of A.partsToBuy(s)) {
        yield* A.withdrawActions(s, p.item, p.want, 'parts for kits/prototype');
        if (p.need > 0) yield* A.buyActions(s, p.item, p.need, 'parts for kits/prototype');
      }
    },
    *unlock(s, ctx) {
      const nt = ctx.nt(), qt = ctx.qt(), t6 = nt ?? qt;
      if (!t6) return;
      const tech = s.catalog.techs.find((t) => t.building === t6.b);
      const proto = s.bld(t6.b).build_items ?? [];
      const why = `${qt ? 'queue' : 'unlock'} ${bname(s, t6.b)}`;
      if (!tech) yield { wait: `${why}: not in the tech tree` };
      else if (!s.researchIdle && !qt) yield { wait: `${why}: research slot busy` };
      else if (tech.requires != null && !s.unlocked(tech.requires) && !(qt && pendingTech(s, tech.requires))) yield { wait: `${why}: needs ${bname(s, tech.requires)} first` };
      else if (s.cd < tech.cost) yield { wait: `${why}: ${s.cd} / ${tech.cost} CD` };
      else {
        const gate = t6.gate ? t6.gate(s) : true;
        const lack = proto.filter((i) => s.has(i.item) < i.amount);
        if (gate !== true) yield { wait: `${why}: ${gate}` };
        else if (lack.length) yield { wait: `${why}: need ${lack.map((i) => `${Math.ceil(i.amount - s.has(i.item))} more ${iname(s, i.item)}${whyNoneMade(s, i.item)}`).join(', ')}` };
        else {
          yield A.act(`tech:${t6.b}`, `${why} (${tech.cost} CD${proto.length ? ' + ' + proto.map((i) => `${i.amount} ${iname(s, i.item)}`).join(', ') : ''})`,
            { msg: { type: qt ? 'QueueTech' : 'StartTech', building: t6.b, region: REGION }, until: (x) => pendingTech(x, t6.b) || x.unlocked(t6.b) });
        }
      }
    },
    *floors(s) { yield* A.floorActions(s); },
    *sell(s) { yield* A.sellActions(s); },
    *planBuildings(s) {
      const targets = criticalTargets(s);
      for (const t of targets) {
        const items = s.bld(t.b).build_items ?? [];
        const short = items.find((i) => s.has(i.item) < i.amount + (HOME_MADE.includes(i.item) ? A.reserveFor(s, i.item, t, targets) : 0));
        const label = `${bname(s, t.b)}${isPick(t.b) ? ` (${NAMES[t.recipe]})` : ''} ${t.have + 1}/${t.target === Infinity ? '∞' : t.target}`;
        if (short) { yield { wait: `${label}: waiting for ${iname(s, short.item)}${whyNoneMade(s, short.item)}` }; continue; }
        if (s.owned(t.b) > s.equipped(t.b)) { yield { wait: `${label}: a ${bname(s, t.b)} is still waiting for its floor kit` }; continue; }
        const gold = !!TARGETS.find((x) => x.b === t.b && x.r === t.recipe)?.openEnded;
        const wall = gold ? Math.max(cfg.maxAcrePriceCritical, s.money / 100 * cfg.landCashShare) : Infinity;
        const a = A.buildSteps(s, t.b, label, wall, gold ? t.recipe : null, gold);
        if (a.steps) { yield a; continue; }
        if (a.money && cfg.saveForCritical) { yield { ...a, final: true }; return STOP; }
        yield a;
      }
    },
    *booster(s, ctx) { yield* A.boosterActions(s, ctx.nt()); },
    *fillers(s, ctx, r) {
      if (deps.farmInfo()?.resumable) { yield { wait: 'camps/farms wait: CD Farm has an interrupted run (resume or discard it in CD Farm)' }; return STOP; }
      const [fa, fb] = r.of.map(bId);
      const payback = (x) => { const inc = S.incomePerMin(s, TASK[x]); return inc > 0 ? (buildCost(s, x) + s.bld(x).acres * acrePrice(s.landBought)) / inc : Infinity; };
      const pf = payback(fa), pc = payback(fb);
      const b = pf < pc || (pf === pc && buildCost(s, fa) < buildCost(s, fb)) ? fa : fb;
      const unequipped = s.owned(fb) + s.owned(fa) - s.equipped(fb) - s.equipped(fa);
      if (unequipped >= cfg.maxUnequippedCamps) { yield { wait: `${unequipped} camps/farms still waiting for their Wood kit` }; return STOP; }
      const w = bId(r.wallAfter), workshopStarted = s.unlocked(w) || s.research?.building === w;
      yield A.buildSteps(s, b, `${bname(s, b)} #${s.owned(b) + 1}`, workshopStarted ? cfg.maxAcrePrice : cfg.maxAcrePriceEarly, TASK[b], true);
    },
  };

  function decide(s) {
    const waits = [];
    for (const c of candidates(s)) {
      if (c.steps) {
        if (deps.usesCourier(c)) c.meta = { ...(c.meta ?? {}), courierReadyAt: s.courierReadyAt };
        if (deps.cooling(c.key)) { waits.push(`backing off "${c.reason}" (${deps.cooldowns.get(c.key).why || 'not confirmed'})`); continue; }
        return c;
      }
      waits.push(c.wait);
      if (c.final) break;
    }
    const isNote = (w) => /^no seller|^courier busy|backing off/.test(w);
    const main = waits.find((w) => !isNote(w)) ?? waits[0] ?? 'nothing to do';
    const extra = waits.filter((w) => w !== main && /^no seller|backing off/.test(w));
    return { wait: main + (extra.length ? ` | ${extra.slice(0, 2).join(' | ')}` : ''), waits };
  }

  return {
    tables, setActions,
    getTablesFor: () => tablesFor,
    getNames: () => NAMES,
    getHomeMade: () => HOME_MADE,
    getNeverSell: () => NEVER_SELL,
    getNeverBuy: () => NEVER_BUY,
    getSell: () => SELL,
    getBooster: () => BOOSTER,
    getScorerBroken: () => scorerBroken,
    techPlan, nextTech, recipeTarget, mineTarget, goldTarget, criticalTargets,
    poolTake, poolRecipe, cellsKey, bomOf, floorPlans, floorBlock, floorReserve, floorTable, planDone, phaseOf, decide,
  };
}
