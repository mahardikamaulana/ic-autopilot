import { REGION, ACRE_CAP, usd } from './names.js';

export function createConditions(core, cfg, DEFAULTS, PLAN, { directors, getCorePlan, getEarlyGame, restore }) {
  const P = core.planner, M = core.coreMath;
  const ENGINE_ITEMS = PLAN.engineItems;
  const UNLOCKS = PLAN.unlocks;

  const cond = (id, ok, why) => ({ id, ok, why });

  function planView(v, ctx, rule = null, S = null) {
    return {
      unlocked: (n) => v.unlocked(n), owned: (n) => v.owned(n), running: (b, r) => v.running(b, r), has: (n) => v.has(n),
      researching: (n) => { const b = v.idB(n); return b != null && (v.research?.building === b || (v.st.research_queue ?? []).some((q) => q?.building === b)); },
      get acresUsed() { return v.acresUsed; },
      types: CP_TYPES, v, ctx, rule, S,
    };
  }

  const CP_TYPES = {
    cashRising: (c, { ctx }) => { const c10 = ctx.cashDelta10; return [c10 == null ? null : c10 > 0, c10 == null ? 'not enough cash samples yet (needs 10 min)' : 'money ' + (c10 > 0 ? 'rose ' : 'fell ') + usd(Math.abs(c10)) + ' over 10 min']; },
    cottonBid: (c, { v }) => (!v.dealsLoaded ? [null, 'market board not loaded (open the Market page once)'] : [v.cottonBid, v.cottonBid ? 'Cotton bid in Heartland' : 'no Cotton bid in Heartland']),
    startOk: (c, { S }) => { const ok = S.filter((x) => !c.ignore.includes(x.id)).every((x) => (c.strict.includes(x.id) ? x.ok === true : x.ok !== false)); return [ok && S.find((x) => x.id === c.gate).ok, '']; },
    retailSelling: (c, { v, ctx }) => { const retail = v.owned('Retail Store') >= 1; return [retail && ctx.retailE1 === true, !retail ? 'Retail Store not built' : ctx.retailE1 === true ? 'selling ' + c.hoursText + ' in a row with the checkpoint rows passing' : ctx.retailOk === true ? 'checkpoint passed, not yet ' + c.hoursText + ' in a row' : ctx.retailOk === false ? 'retail checkpoint failed' : 'retail checkpoint not decided yet']; },
    cdFarmCycle: (c, { v, ctx }) => e3Of(v, ctx, c),
    landDone: (c, { v, rule }) => {
      if (!rule) return [false, 'land rule unavailable'];
      const tw = ' (T_wall ' + rule.tWall.toFixed(1) + ' h from the ' + rule.tWallFrom + ' CD rate)';
      return [v.acresOwned >= rule.lastAcre && v.freeAcres <= cfg.bufferAcres, (v.acresOwned < rule.lastAcre ? v.acresOwned + ' acres, rule closes at #' + rule.lastAcre : v.freeAcres > cfg.bufferAcres ? v.freeAcres + ' free acres, buffer ' + cfg.bufferAcres : 'rule closed, acres built') + tw];
    },
    cashInHand: (c, { v, ctx, rule }) => (rule ? e5Of(v, rule, ctx, c) : [false, 'land rule unavailable']),
    charteredRegions: (c, { v }) => {
      const n = 1 + [1, 2, 3].filter((r) => (v.st.charters?.[r] ?? 0) > 0).length;
      return [n >= c.min, n + ' region(s) chartered (need ' + c.min + ')'];
    },
  };

  function startConditions(v, ctx) {
    const a = planView(v, ctx);
    const S = PLAN.start.map((c) => (c.covers ? null : cond(c.id, ...core.plans.check(c, a))));
    PLAN.start.forEach((c, i) => {
      if (!c.covers) return;
      const cov = S.filter((x) => x && c.covers.includes(x.id)), all = cov.every((x) => x.ok), done = ctx.planDone === true;
      S[i] = cond(c.id, done || all, done ? c.doneWhy : all ? c.okWhy : c.noWhy);
      if (done) for (const x of cov) if (!x.ok && (!c.keep?.[x.id] || v.running(...c.keep[x.id]))) { x.ok = true; x.why = c.doneWhy + ' (' + x.why + ')'; }
    });
    return S;
  }

  function stageOf(v, S, ctx) {
    const a = planView(v, ctx, null, S), st = PLAN.stages;
    for (let i = st.length - 1; i >= 0; i--) if (core.plans.check(st[i].when, a)[0]) return st[i].id;
    return null;
  }

  function landInput(v, ctx) {
    const o = (n) => v.owned(n);
    return {
      acres: v.acresOwned, acrePrice: v.nextAcreCents / 100, camps: o('Lumber Camp'), farms: o('Farm'), sawmills: o('Sawmill'), workshops: o('Workshop'),
      docks: 0, pastures: 0, fixedAcres: v.fixedAcres,
      fixedExtra: PLAN.landRule.later.reduce((n, [b, a]) => n + (v.owned(b) ? 0 : a), 0), cyclesPerHour: ctx.cyclesPerHour ?? cfg.cyclesPerHour, cdBufferAcres: cfg.bufferAcres,
    };
  }

  function ifNeed(v, except, item = 'Iron Frame') {
    const ifId = v.idI(item);
    if (ifId == null) return 0;
    const queued = (v.st.research_queue ?? []).map((q) => q.building);
    let n = 0;
    for (const name of UNLOCKS) {
      const b = v.idB(name);
      if (b == null) continue;
      const per = (v.bld(b).build_items ?? []).find((i) => i.item === ifId)?.amount ?? 0;
      if (!v.unlocked(name) && v.research?.building !== b && !queued.includes(b)) n += per;
      if (v.owned(name) === 0 && name !== except) n += per;
    }
    return n;
  }

  function e3Of(v, ctx, c) {
    const fail = !!ctx.retailFailPath, pre = fail ? 'fail path: ' : '';
    const no = (why) => [false, pre + why];
    const B = c.building, FR = c.frames, below = c.framesBelow, slack = c.failSlack;
    const lad = ctx.ladder ?? {}, fc = ctx.mods?.cdFarm?.cfg;
    const held = (n) => lad.held?.[v.idB(n)] ?? 0;
    const farms = v.owned(B) - held(B), wf = v.has(FR);
    if (!fail && farms > 0) return no(farms + ' ' + B + 's owned');
    if (!fail && wf >= below) return no(FR + ' stock ' + wf + ' >= ' + below);
    let keep = null;
    if (fail) {
      try { keep = getCorePlan()?._buildout?.wfKeep?.(v, ctx) ?? null; } catch {}
      if (keep == null) return no(FR + ' keep line unknown (build-out director not loaded)');
      if (wf > keep + slack) return no(FR + ' stock ' + wf + ' > keep line ' + keep + ' + ' + slack);
    }
    if (!fc) return no('CD Farm is not loaded');
    if (fc.building !== 'auto') return no('CD Farm Building is ' + fc.building + ', not Auto');
    if (fail && !fc.autoStart) return no('CD Farm Auto is off');
    const units = lad.plan?.units ?? [];
    if (!units.length) return no('CD Farm plan not measured yet');
    if (!fail && !units.every((u) => u.b === v.idB(B))) return no('CD Farm plan is ' + units.map((u) => u.n + ' ' + u.name).join(' + ') + ', not ' + B + '-only');
    const income = lad.income > 0 ? lad.income / 100 : null, cycles = lad.rates?.cyclesh15 > 0 ? lad.rates.cyclesh15 : null;
    if (!income || !cycles) return no('batch not measured yet (no ' + [!income && 'income', !cycles && 'cycles per hour'].filter(Boolean).join(' or ') + ')');
    const best = M.bestBatch(c.batchType, 0, income, cycles).k;
    if (!(Math.abs(fc.batch - best) <= c.batchWithin)) return no('CD Farm batch ' + fc.batch + ', measured best ' + best + ' (within ' + c.batchWithin + ')');
    return [true, pre + (fail ? 'Auto on, frames ' + wf + ' <= keep line ' + keep + ' + ' + slack + ', ' + units.map((u) => u.n + ' ' + u.name).join(' + ') + ' plan' : '0 ' + B + 's, frames ' + wf + ', ' + B + '-only plan') + ', batch ' + fc.batch + ' (measured best ' + best + ')'];
  }

  function e5Of(v, rule, ctx, c) {
    const inc = ctx.netIncomeH, h = c.hours;
    if (inc == null) return [false, 'income not measured yet (needs 60 min of cash samples)'];
    if (!(inc > 0)) return [false, 'net income ' + usd(inc) + '/h is not positive'];
    if (v.money < inc * h) return [false, 'money ' + usd(v.money) + ' < ' + h + ' h of net income ' + usd(inc * h)];
    const left = rule.acresToBuy ? [rule.acresToBuy + ' acres'] : [];
    for (const [k, n] of [['camps', 'Camps'], ['sawmills', 'Sawmills'], ['workshops', 'Workshops']]) if (rule.need[k]) left.push(rule.need[k] + ' ' + n);
    for (const p of ctx.pendingInvest ?? []) if (!(p.paybackH > rule.limitHours)) left.push(p.what);
    if (left.length) return [false, 'still to buy: ' + left.join(', ')];
    return [true, 'money ' + usd(v.money) + ' >= ' + h + ' h of net income ' + usd(inc * h) + ', nothing left to buy'];
  }

  function endConditions(v, rule, ctx) {
    const a = planView(v, ctx, rule);
    return PLAN.end.map((c) => cond(c.id, ...core.plans.check(c, a)));
  }

  function nextUnlock(v) {
    for (const n of UNLOCKS) {
      if (v.unlocked(n)) continue;
      const b = v.idB(n), tech = v.N.techs.find((t) => t.building === b);
      const out = { b, name: n, cd: tech?.cost ?? 0, prereqsMet: true, note: '', tech };
      if (!tech) { out.prereqsMet = false; out.note = 'not in the tech tree'; return out; }
      if (tech.requires != null && !v.st.unlocked_buildings?.includes(tech.requires) && v.C.buildings[tech.requires]?.name !== 'Lumber Camp') {
        out.prereqsMet = false;
        out.note = 'needs ' + (v.C.buildings[tech.requires]?.name ?? 'building ' + tech.requires) + ' first';
      }
      return out;
    }
    return null;
  }

  function unlockAction(v, ctx, nx) {
    if (!nx) return { wait: 'all three unlocks are in' };
    const why = 'unlock ' + nx.name;
    if (PLAN.unlockGates?.[nx.name] === 'retailCheckpoint' && ctx.retailOk !== true) return { wait: why + ': waits for the retail checkpoint' + (ctx.retailOk === false ? (ctx.retailFail ? ' (failed: a new run measures the capped output)' : ' (failed with no unsold stock, so no cap: a new run checks again)') : '') };
    if (ctx.apNextTech) return { wait: why + ': Autopilot still owns "' + ctx.apNextTech.name + '"' };
    if (!nx.prereqsMet) return { wait: why + ': ' + nx.note };
    if (v.research) return { wait: why + ': research slot busy' };
    if (v.cd < nx.cd) return { wait: why + ': ' + Math.floor(v.cd) + ' / ' + nx.cd + ' CD' };
    const proto = v.bld(nx.b).build_items ?? [];
    const lack = proto.filter((i) => (v.st.stock?.[REGION]?.[i.item] ?? v.st.items?.[i.item] ?? 0) < i.amount);
    if (lack.length) return { wait: why + ': need ' + lack.map((i) => Math.ceil(i.amount - (v.st.stock?.[REGION]?.[i.item] ?? v.st.items?.[i.item] ?? 0)) + ' more ' + (v.C.items[i.item]?.name ?? 'item ' + i.item)).join(', ') };
    return {
      action: {
        id: 'tech:' + nx.b,
        text: why + ' (' + nx.cd + ' CD' + (proto.length ? ' + ' + proto.map((i) => i.amount + ' ' + (v.C.items[i.item]?.name ?? i.item)).join(', ') : '') + ')',
        steps: [{ msg: { type: 'StartTech', building: nx.b, region: REGION }, until: (x) => x.research?.building === nx.b || x.unlocked(nx.name) }],
      },
    };
  }

  function cottonHourly(v) {
    const rc = v.C.recipes[v.idR('Grow Cotton')], w = v.cottonGroup?.work?.find((x) => x.recipe === rc?.id);
    if (!v.cottonUnit || !rc?.ticks || !(w?.buildings > 0 && w.runs > 0)) return cfg.cottonFarmHourly;
    return v.cottonUnit * w.runs / w.buildings * (rc.outputs?.[0]?.amount ?? 1) * 7200 / rc.ticks / 100;
  }

  function landAction(v, stage, floorCents, block) {
    if (!PLAN.land.stages.includes(stage)) return { wait: 'land: stage ' + stage + ' land is bought by the buildout director with its blocks' };
    if (block) return { wait: 'land: ' + block };
    if (!v.cottonGroup) return { wait: 'land: no running Cotton Farm group to add to' };
    const acreCap = core.hq?.acreCap?.(v.st, 0, v.catalog) ?? ACRE_CAP;
    if (v.acresOwned >= acreCap) return { wait: 'land: Heartland cap (' + acreCap + ' acres)' };
    const farm = v.idB('Farm'), farmCents = P.price(v.bld(farm).cost, v.ownedAll('Farm'), 0);
    const needAcre = v.freeAcres - cfg.bufferAcres < 1;
    const cost = farmCents + (needAcre ? v.nextAcreCents : 0);
    const payback = cost / 100 / cottonHourly(v);
    const line = (needAcre ? 'acre #' + (v.acresOwned + 1) + ' ' + usd(v.nextAcreCents) + ' + ' : '') + 'Cotton Farm ' + usd(farmCents) + ', payback ' + payback.toFixed(1) + ' h';
    if (payback > cfg.landPaybackAB) return { wait: 'land: ' + line + ' > ' + cfg.landPaybackAB + ' h, rule closed' };
    if (v.money - cost < floorCents) return { wait: 'land: ' + line + ': need ' + usd(floorCents + cost - v.money) + ' more above the floor' };
    const g = v.cottonGroup, c0 = g.count, p0 = v.pool[farm] ?? 0, l0 = v.landBought;
    const steps = [];
    if (needAcre) steps.push({ msg: { type: 'BuyLand', amount: 1, region: REGION }, until: (x) => x.landBought >= l0 + 1 });
    steps.push({ msg: { type: 'BuyBuilding', building: farm, amount: 1, region: REGION }, until: (x) => (x.pool[farm] ?? 0) >= p0 + 1 });
    steps.push({ msg: { type: 'AssignBuildings', group: g.id, amount: 1 }, until: (x) => (x.groups.find((y) => y.id === g.id)?.count ?? 0) >= c0 + 1 });
    return { action: { id: 'land:' + (v.acresOwned + 1), text: 'buy ' + line, steps, hold: true } };
  }

  function handoffAction(v, ctx) {
    if (!cfg.handoff || !ctx.ap) return null;
    const ids = ENGINE_ITEMS.map((n) => v.idI(n)).filter((i) => i != null);
    const never = ctx.ap.neverSell ?? [];
    const lacking = ids.filter((i) => !never.includes(i));
    if (!lacking.length && ctx.ap.cdBooster === false) {
      const m = ctx.mem?.('handoff');
      if (!m || m.get().stopped || cfg.handoffStopAutopilot === false) return null;
      if (!directors.some((d) => d.name === 'resume') || cfg.dir_resume === false) return null;
      if (ctx.mods?.autoUtil?.conf?.power?.on !== true) return { wait: 'hand-off: Autopilot keeps running until Auto utilities power is on (it raises the power subscription)' };
      const t = ctx.now ?? Date.now();
      m.set({ chk: t });
      if (ctx.mem('handoff').get().chk !== t) return { wait: 'hand-off: Autopilot keeps running: browser storage does not save, so its stop could not be kept to once' };
      const on = !!ctx.ap.running;
      const eg = getEarlyGame();
      return {
        id: 'handoff:stop',
        text: on ? 'hand-off: stop Autopilot (Core plan resumes bill-paused groups now)' : 'hand-off: Autopilot is not running; recorded (a later start is left alone)',
        run: async () => {
          const egNow = getEarlyGame();
          if (on && !egNow?.stop) return false;
          m.set({ stopped: t });
          if (ctx.mem('handoff').get().stopped !== t) return false;
          if (on) (egNow || eg).stop();
          return true;
        },
      };
    }
    return {
      id: 'handoff',
      text: 'hand-off: ' + (lacking.length ? lacking.length + ' engine items to Autopilot neverSell' : '') + (ctx.ap.cdBooster !== false ? (lacking.length ? ', ' : '') + 'CD booster off' : ''),
      patch: { neverSell: ids, cdBooster: false },
    };
  }

  function addDirector(d) {
    if (!d?.name || typeof d.decide !== 'function') throw new Error('addDirector: name and decide() are required');
    const i = directors.findIndex((x) => x.name === d.name);
    if (i >= 0) directors.splice(i, 1);
    const ord = (x) => PLAN.directors?.[x.name]?.order ?? x.order ?? 50;
    directors.push(d);
    directors.sort((a, b) => ord(a) - ord(b));
    for (const [k, val] of Object.entries({ ['dir_' + d.name]: PLAN.directors?.[d.name]?.on ?? true, ...(d.defaults ?? {}) })) {
      if (!(k in DEFAULTS)) { DEFAULTS[k] = val; cfg[k] = val; }
    }
    restore();
    return () => { const j = directors.indexOf(d); if (j >= 0) directors.splice(j, 1); };
  }

  function landCdRate(ctx) {
    const m = ctx.mem?.('landRate'), r = ctx.ladder?.rates?.cdh15, t = ctx.now;
    if (!m || t == null) return null;
    let { since = null, s = [] } = m.get();
    if (!(r > 0)) { if (since != null) m.set({ since: null, s: [] }); return null; }
    if (!s.length || t - s[s.length - 1].t > 300000) { since = t; s = []; }
    if (!s.length || t - s[s.length - 1].t >= 30000) { s = [...s, { t, r }].filter((x) => t - x.t <= 1800000); m.set({ since, s }); }
    return t - since >= 1800000 ? s.reduce((a, x) => a + x.r, 0) / s.length : null;
  }

  function decideDirectors(v, ctx, out, noStage) {
    for (const dir of directors) {
      if (noStage && !dir.always) continue;
      const off = cfg['dir_' + dir.name] === false;
      if (off) { out.waits.push(dir.name + ': off'); if (!dir.whenOff) continue; }
      let r = null;
      try { r = (off ? dir.whenOff : dir.decide)(v, ctx, out); } catch (e) { console.error('[corePlan] ' + dir.name, e); out.waits.push(dir.name + ': error ' + (e.message ?? e)); continue; }
      if (!r) continue;
      for (const a of [...(r.actions ?? []), ...(r.action ? [r.action] : [])]) out.actions.push({ ...a, director: dir.name });
      if (r.wait) out.waits.push(dir.name + ': ' + r.wait);
      if (r.readout !== undefined) out.readouts[dir.name] = r.readout;
    }
    return out;
  }

  function decide(v, ctx = {}) {
    const S = startConditions(v, ctx);
    const stage = stageOf(v, S, ctx);
    for (const dir of directors) { try { dir.context?.(v, ctx, stage); } catch (e) { console.error('[corePlan] ' + dir.name + '.context', e); } }
    let rule = null;
    try {
      const caps = [ctx.retail?.demandPlanksH > 0 ? ctx.retail.demandPlanksH : null, ctx.retailFail && typeof ctx.retailCap === 'number' ? ctx.retailCap / M.engineModel(v.C).wsPerPlank : null].filter((x) => typeof x === 'number');
      const planksCap = caps.length ? Math.min(...caps) : undefined;
      rule = M.landRule(landInput(v, ctx), v.C, { wallCd: PLAN.landRule.wallCd, batchType: PLAN.landRule.batchType, limitDivisor: PLAN.landRule.limitDivisor, cyclesPerHour: ctx.cyclesPerHour ?? cfg.cyclesPerHour, planksCap, cdPerHour: landCdRate(ctx) ?? undefined, acreCap: core.hq?.acreCap?.(v.st, 0, v.catalog) ?? ACRE_CAP });
    } catch (e) { console.error(e); }
    ctx.pendingInvest = [];
    for (const dir of directors) {
      if (!dir.pendingInvest || cfg['dir_' + dir.name] === false) continue;
      try { ctx.pendingInvest.push(...(dir.pendingInvest(v, ctx, rule, stage) ?? [])); } catch (e) { console.error('[corePlan] ' + dir.name + '.pendingInvest', e); }
    }
    const E = endConditions(v, rule, ctx);
    const out = { stage, S, E, rule, actions: [], waits: [], nextUnlock: null, finished: stage === 'D' && E.every((c) => c.ok), readouts: {} };
    if (out.finished) {
      out.stage = 'END';
      if (PLAN.lategame) {
        const aLg = planView(v, ctx, rule);
        out.L = (PLAN.lategame.conditions ?? []).map((c) => cond(c.id, ...core.plans.check(c, aLg)));
        const l3 = out.L.find((c) => c.id === 'L3')?.ok;
        out.lategameStage = l3 && (v.owned('Refinery') >= 1 || out.L.find((c) => c.id === 'L4')?.ok) ? 'G' : v.unlocked('Refinery') ? 'F' : 'E';
        out.achievements = core.achievements?.summary?.(v.st, v.catalog) ?? null;
      }
    }
    if (!stage) {
      out.waits.push('stage: start conditions do not hold (' + S.filter((c) => c.ok === false).map((c) => c.id + ': ' + c.why).join('; ') + ')');
      return decideDirectors(v, ctx, out, true);
    }
    const cpNow = getCorePlan();
    out.nextUnlock = nextUnlock(v);
    out._ifId = v.idI('Iron Frame'); out._ifNeed = ifNeed(v); out._wfId = v.idI('Wooden Frame'); out._keepIds = PLAN.reserve.items.map((n) => v.idI(n));
    out._failPath = !!ctx.retailFailPath;
    try { out._wfKeep = cpNow?._buildout?.wfKeep?.(v, ctx) ?? null; } catch { out._wfKeep = null; }
    const ho = ctx.planDone === true ? handoffAction(v, ctx) : null;
    if (ho?.wait) out.waits.push(ho.wait); else if (ho) out.actions.push(ho);
    if (ctx.ap?.running && ctx.mem?.('handoff')?.get?.()?.stopped) out.readouts.handoff = { alert: 'Autopilot was started again after the hand-off: left running (it also sells and resumes groups)' };
    const u = unlockAction(v, ctx, out.nextUnlock);
    if (cfg.unlocks) { if (u.action) out.actions.push(u.action); else out.waits.push(u.wait); }
    let block = null;
    if (stage === PLAN.land.cdBlock && !u.action && out.nextUnlock && unlockAction({ ...v, cd: Infinity }, ctx, out.nextUnlock).action) block = 'CD is the bottleneck: cash goes to the CD farm';
    if (stage === PLAN.land.buildoutBlock && cfg.dir_buildout !== false && cpNow?._buildout?.nextBuildStep) {
      try {
        const nb = cpNow._buildout.nextBuildStep(v, ctx, rule, stage);
        if (nb?.pick) block = 'build-out goes first (' + nb.why + ')';
        else if (nb?.saving) block = 'build-out is saving for ' + nb.saving;
      } catch (e) { console.error('[corePlan] buildout.nextBuildStep', e); }
    }
    if (cfg.land) { const l = landAction(v, stage, ctx.floorCents ?? 0, block); if (l.action) out.actions.push(l.action); else out.waits.push(l.wait); }
    return decideDirectors(v, ctx, out, false);
  }

  return { ifNeed, startConditions, endConditions, nextUnlock, addDirector, decide };
}
