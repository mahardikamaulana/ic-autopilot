export function registerCadenceDirectors(cp, core) {
  const W = typeof window !== 'undefined' ? window : globalThis;
  const cfg = cp.cfg;
  const REGION = 0, TPH = 7200;
  const HOUR = 3600000, SIX = 6 * HOUR;
  const COURIER_CU = 10000;
  const usd = (c) => '$' + (c / 100).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const num = core.ui.num;
  const usd2 = (c) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const PC = core.plans.current().core, PD = PC.directors;
  const NEVER = PD.cadence.tables.never;
  const LATEGAME_NEVER = PD.cadence.tables.lategameNever ?? [];
  const UNLOCKS = PC.unlocks;
  const TARGETS = PD.cadence.tables.targets;

  const tickOf = (v, ctx) => ctx.tick ?? v.mutTick ?? 0;
  const deals = (ctx) => (Array.isArray(ctx.deals) ? ctx.deals : []);
  const unit = (d) => d.price / Math.max(1, d.amount);
  const stockOf = (v, i) => v.st.stock?.[REGION]?.[i] ?? v.st.items?.[i] ?? 0;
  const itemName = (v, i) => v.C.items[i]?.name ?? 'item ' + i;
  const RARE_NEVER = ['Manifest Seal', 'Trade Secret', 'Lockwire'];
  const neverIds = (v, out) => new Set([...(out?.finished || out?.stage === 'END' || v.unlocked('Refinery') ? [...NEVER, ...LATEGAME_NEVER] : NEVER), ...RARE_NEVER].map((n) => v.idI(n)).filter((i) => i != null));

  function activeFills(v, ctx) {
    const t = tickOf(v, ctx), board = deals(ctx);
    return Object.entries(v.st.standing_fills ?? {}).map(([id, f]) => ({ deal: +id, ...f, bid: board.find((d) => d.id === +id) ?? null }))
      .filter((f) => (f.region ?? REGION) === REGION && f.bid && (f.expires_at ?? f.bid.expires_at ?? 0) > t)
      .map((f) => ({ ...f, left: (f.expires_at ?? f.bid.expires_at) - t }));
  }

  function consumption(v) {
    const per = {};
    for (const g of v.groups) {
      if (!g.count || g.recipe == null) continue;
      const rc = v.C.recipes[g.recipe];
      if (!rc?.ticks) continue;
      const runs = g.work?.find((w) => w.recipe === g.recipe)?.runs ?? g.count;
      for (const i of rc.inputs ?? []) per[i.item] = (per[i.item] ?? 0) + runs * i.amount * TPH / rc.ticks;
    }
    return per;
  }

  function nextBuilds(v, rule, n) {
    const need = rule?.need ?? {};
    const out = [];
    for (const [k, name] of [['workshops', 'Workshop'], ['sawmills', 'Sawmill'], ['camps', 'Lumber Camp']]) {
      for (let i = 0; i < (need[k] ?? 0) && out.length < n; i++) out.push(name);
    }
    while (out.length < n) out.push('Workshop');
    return out;
  }

  const kitOf = (v, names) => {
    const k = {};
    for (const n of names) {
      const b = v.bld(v.idB(n));
      for (const it of [...(b.default_kit ?? []), ...(b.build_items ?? [])]) k[it.item] = (k[it.item] ?? 0) + it.amount;
    }
    return k;
  };

  function keepLine(v, rule, item, use = consumption(v), out = null) {
    const kit = kitOf(v, nextBuilds(v, rule, cfg.sellKitBuilds))[item] ?? 0;
    const target = TARGETS.find(([n]) => v.idI(n) === item)?.[1] ?? 0;
    const lgKeep = (out?.finished === true || out?.stage === 'END' || v.unlocked('Refinery'))
      && !core.achievements?.isUnlocked?.(v.st, 20)
      && (v.catalog?.goods?.all ?? []).includes(item) ? 1 : 0;
    return Math.ceil(Math.max(2 * kit, cfg.sellKeepHours * (use[item] ?? 0), target, lgKeep));
  }

  const storeItems = (v) => [...new Set(v.groups.filter((g) => g.building === v.idB('Retail Store')).flatMap((g) => g.assortment ?? []))];
  const shelfHours = (f, i) => { const g = f?.goods?.find((x) => x.id === i); return g ? cp._retail.shelfHours(g, f.share) : Infinity; };

  function apOwnsSlot(ctx) { const eg = ctx.mods?.earlyGame; return !!(eg && eg.running && eg.cfg?.autoShipCotton !== false); }
  function bidOk(v, ctx, d) { return d.side === 'Sell' && (d.region ?? REGION) === REGION && d.amount >= cfg.slotLotMin && d.expires_at - tickOf(v, ctx) >= cfg.slotMinMinutes * 120; }

  function slotFills(v, ctx) {
    const t = tickOf(v, ctx), board = deals(ctx), armed = ctx.mem('slot').get().armed ?? {};
    return Object.entries(v.st.standing_fills ?? {}).map(([id, f]) => {
      const deal = +id, bid = board.find((d) => d.id === deal) ?? null, exp = f.expires_at ?? bid?.expires_at ?? null;
      const here = (f.region ?? REGION) === REGION;
      return { ...f, deal, bid, here, mine: here ? armed[deal] ?? null : null, left: exp == null ? null : exp - t };
    });
  }

  const setArmed = (m, fn) => { const a = { ...(m.get().armed ?? {}) }; fn(a); m.set({ armed: a }); };

  function slotDecide(v, ctx, out) {
    const farms = v.owned('Farm');
    if (farms > 0 && apOwnsSlot(ctx)) return { wait: 'Autopilot keeps the Cotton slot', readout: 'Autopilot keeps the Cotton slot (autoShipCotton)' };
    if (!deals(ctx).length) return { wait: 'market board not loaded (open the Market page once)' };
    const m = ctx.mem('slot'), rearm = cfg.slotRearmMinutes * 120, fills = slotFills(v, ctx);
    const cotton = v.idI('Cotton'), never = neverIds(v, out), use = consumption(v);
    const expired = (f) => f.left != null && f.left <= 0;
    const ours = fills.filter((f) => f.mine), oursDone = (f) => !f.bid || expired(f) || f.left <= rearm;
    for (const f of ours.filter((x) => x.mine.mode === 'surplus' && !oursDone(x))) {
      const it = f.mine.item, spare = stockOf(v, it) - keepLine(v, out.rule, it, use, out);
      if (spare > 0 && !use[it] && !never.has(it)) continue;
      const why = never.has(it) || use[it] ? 'engine input now' : 'at the keep line';
      return {
        action: {
          id: 'slot:stop:' + f.deal,
          text: 'stop auto-ship slot: ' + itemName(v, it) + ' (' + why + ')',
          steps: [{ msg: { type: 'StopFilling', deal: f.deal }, until: (x) => { const ok = !x.st.standing_fills?.[f.deal]; if (ok) setArmed(m, (a) => delete a[f.deal]); return ok; } }],
        },
      };
    }
    const live = ours.find((f) => !oursDone(f));
    if (live) return { readout: 'slot: ' + itemName(v, live.mine.item) + ' bid #' + live.deal + ', ' + Math.floor(live.left / 120) + ' min left' };
    const user = fills.find((f) => !f.mine && !expired(f));
    if (user) {
      const txt = 'slot held by user fill #' + user.deal + (user.bid ? ' (' + itemName(v, user.bid.item) + ')' : '') + (user.left != null ? ', ' + Math.floor(user.left / 120) + ' min left' : '');
      return { wait: txt, readout: txt };
    }
    let pick = null, why = '', mode = 'cotton', amount = null;
    if (farms > 0) {
      pick = deals(ctx).filter((d) => d.item === cotton && bidOk(v, ctx, d)).sort((a, z) => unit(z) - unit(a))[0] ?? null;
      why = pick ? 'Cotton @ ' + usd2(unit(pick)) : 'no Cotton bid with a lot >= ' + num(cfg.slotLotMin) + ' and >= ' + cfg.slotMinMinutes + ' min left';
    } else {
      if (ctx.retailOk !== true) return { wait: 'no Farms: slot left empty until retail sells (5.2)' };
      const cands = deals(ctx).filter((d) => !never.has(d.item) && d.item !== cotton && !use[d.item] && bidOk(v, ctx, d))
        .map((d) => ({ d, spare: Math.floor(stockOf(v, d.item) - keepLine(v, out.rule, d.item, use)) })).filter((c) => c.spare > 0)
        .sort((a, z) => z.spare * unit(z.d) - a.spare * unit(a.d));
      pick = cands[0]?.d ?? null; mode = 'surplus';
      amount = cands[0] ? Math.max(1, cands[0].spare) : null;
      why = pick ? 'surplus ' + num(amount) + ' ' + itemName(v, pick.item) + ' @ ' + usd2(unit(pick)) : 'no surplus item with a bid: slot left empty';
    }
    if (!pick) return { wait: why };
    const stale = fills.filter((f) => f.here && f.deal !== pick.id && (f.mine || expired(f))).map((f) => f.deal);
    const steps = stale.map((id) => ({ msg: { type: 'StopFilling', deal: id }, until: (x) => { const ok = !x.st.standing_fills?.[id]; if (ok) setArmed(m, (a) => delete a[id]); return ok; } }));
    const item = pick.item;
    steps.push({
      msg: { type: 'KeepFilling', deal: pick.id, region: REGION, amount },
      until: (x) => { const ok = !!x.st.standing_fills?.[pick.id]; if (ok) setArmed(m, (a) => { a[pick.id] = { item, mode }; }); return ok; },
    });
    return { action: { id: 'slot:' + pick.id, text: 'auto-ship slot: ' + why + (stale.length ? ' (re-arm)' : ''), steps } };
  }

  function sellPlan(v, ctx, out) {
    const never = neverIds(v, out), cotton = v.idI('Cotton'), wood = v.idI('Wood');
    const use = consumption(v), rf = ctx.retail, t = tickOf(v, ctx);
    const filled = new Set(Object.keys(v.st.standing_fills ?? {}).map(Number));
    const jobs = ctx.sellJobs ?? [];
    const jobItems = new Set(jobs.map((j) => j.item)), jobDeals = new Set(jobs.map((j) => j.deal));
    const cool = ctx.mem?.('sell').get().cool ?? {}, now = ctx.now ?? 0;
    const kind = (i) => {
      if (never.has(i) || i === cotton || i === wood) return null;
      const it = v.C.items[i];
      if (!it) return null;
      if (it.category === 'Raw') return 'raw';
      if (/ Sheet$/.test(it.name)) return 'sheet';
      const g = rf?.share != null && storeItems(v).includes(i) ? rf.goods?.find((x) => x.id === i) : null;
      if (g) { const dem = cp._retail.demandH(g, rf.share, rf.demandMult ?? 1); if (g.outTick * TPH >= dem && g.stock >= cfg.sellSaturatedHours * dem) return 'saturated shelf'; }
      return null;
    };
    const best = {};
    for (const d of deals(ctx)) {
      if (d.side !== 'Sell' || (d.region ?? REGION) !== REGION || filled.has(d.id) || d.expires_at - t < cfg.slotMinMinutes * 120) continue;
      if (!kind(d.item) || jobItems.has(d.item) || jobDeals.has(d.id) || (cool[d.id] ?? 0) > now) continue;
      if (!best[d.item] || unit(d) > unit(best[d.item])) best[d.item] = d;
    }
    const out2 = [];
    for (const d of Object.values(best)) {
      const keep = keepLine(v, out?.rule, d.item, use, out), load = Math.floor(COURIER_CU / Math.max(1, v.C.items[d.item]?.cargo_weight || 1));
      const spare = stockOf(v, d.item) - keep;
      if (spare < load) continue;
      out2.push({ deal: d.id, item: d.item, name: itemName(v, d.item), kind: kind(d.item), keep, spare, unit: unit(d), value: spare * unit(d) });
    }
    return out2.sort((a, z) => z.value - a.value);
  }

  function sellDecide(v, ctx, out) {
    const as = ctx.mods?.autoSell, mem = ctx.mem('sell'), mine = mem.get().mine ?? [];
    const never = neverIds(v, out), use = consumption(v);
    if (as && ctx.live) for (const j of (ctx.sellJobs ?? []).filter((x) => mine.includes(x.deal))) {
      if (never.has(j.item)) {
        return {
          action: {
            id: 'sell:stop:' + j.deal,
            text: 'stop auto ship ' + itemName(v, j.item) + ' (engine input now)',
            run: async () => { try { as.stop(j.deal); mem.set({ mine: (mem.get().mine ?? []).filter((d) => d !== j.deal) }); return true; } catch { return null; } },
          },
        };
      }
      const keep = keepLine(v, out?.rule, j.item, use, out), had = j.keep ?? 0;
      if (keep > Math.ceil(had * 1.02)) {
        return {
          action: {
            id: 'sell:keep:' + j.deal + ':' + keep,
            text: 'auto ship ' + itemName(v, j.item) + ': keep ' + num(had) + ' -> ' + num(keep),
            run: async () => {
              try { as.start({ deal: j.deal, total: j.left ?? null, keep, fullLoads: j.fullLoads ?? true }); } catch { return null; }
              return (as.jobs?.() ?? []).some((x) => x.deal === j.deal && x.keep >= keep) ? true : null;
            },
          },
        };
      }
    }
    const plan = sellPlan(v, ctx, out);
    const readout = plan.map((p) => p.name + ' #' + p.deal + ' keep ' + num(p.keep) + ' spare ' + num(p.spare) + ' (' + p.kind + ')');
    if (!plan.length) return { readout: [] };
    if (!as) return { wait: 'Auto ship (autoSell) is not loaded', readout };
    if (!ctx.live) return { wait: 'dry run: would auto ship ' + plan[0].name + ' above ' + num(plan[0].keep), readout };
    const p = plan[0];
    return {
      readout,
      action: {
        id: 'sell:' + p.deal,
        text: 'auto ship ' + p.name + ' @ ' + usd2(p.unit) + ', keep ' + num(p.keep) + ', full loads',
        run: async () => {
          try { as.start({ deal: p.deal, total: null, keep: p.keep, fullLoads: true }); } catch { return null; }
          const ok = (as.jobs?.() ?? []).some((j) => j.deal === p.deal);
          if (ok) mem.set({ mine: [...new Set([...(mem.get().mine ?? []), p.deal])] });
          return ok ? true : null;
        },
      },
    };
  }

  function tickPeriods(m, now) {
    const o = m.get(), fired = { hourly: false, six: false }, patch = {};
    /** @type {Array<[string, string, number, string]>} */
    const specs = [['hourly', 'hLast', HOUR, 'hFires'], ['six', 'sLast', SIX, 'sFires']];
    for (const [k, last, per, cnt] of specs) {
      const l = o[last];
      if (l == null || now - l >= per) { fired[k] = true; patch[last] = l == null ? now : now - ((now - l) % per); patch[cnt] = (o[cnt] ?? 0) + 1; }
    }
    if (Object.keys(patch).length) m.set(patch);
    return fired;
  }

  const chk = (id, ok, why) => ({ id, ok, why });
  function powerLoad(v) {
    let mw = 0;
    for (const g of v.groups) if (!g.paused && g.count > 0) mw += (v.bld(g.building).draws?.power ?? 0) * g.count;
    return mw;
  }

  function hourlyChecks(v, ctx, out) {
    const c = [];
    const lr = ctx.mods?.labRunner;
    if (v.owned('Manufacturing Lab') > 0) c.push(chk('lab', !!(lr?.running && lr.cfg?.dryRun === false), !lr ? 'Lab runner not loaded' : !lr.running ? 'Lab runner stopped' : lr.cfg?.dryRun !== false ? 'Lab runner is a dry run' : 'Lab runner live'));
    if (v.owned('Farm') > 0 && !deals(ctx).length) c.push(chk('autoship', null, 'market board not loaded (open the Market page once)'));
    else if (v.owned('Farm') > 0) {
      const f = activeFills(v, ctx).sort((a, z) => z.left - a.left)[0];
      c.push(chk('autoship', !!f && f.left >= cfg.slotRearmMinutes * 120, !f ? 'no auto-ship running' : itemName(v, f.bid.item) + ' auto-ship, ' + Math.floor(f.left / 120) + ' min left'));
    }
    const au = ctx.mods?.autoUtil, sub = v.st.subscriptions?.[REGION]?.power ?? 0;
    const pm = core.powerMeasure('power', REGION, v.st, v.catalog, ctx.tick ?? 0, ctx.contracts ?? [], [], null, au?.conf?.contractLeadMin ?? 30);
    const need = Math.max(0, Math.ceil(pm.need - 1e-9));
    if (pm.load > 0) c.push(chk('power', !!au?.conf?.power?.on && sub >= need, (au?.conf?.power?.on ? 'Auto power on' : 'Auto power off') + ', ' + sub + ' MW subscribed' + (pm.imported > 0 ? ' + ' + pm.imported + ' MW bought' : '') + ' for ' + pm.load + ' MW load' + (pm.waiting > 0 ? ' + ' + pm.waiting + ' MW waiting' : '') + ': ' + need + ' MW needed' + (pm.ending > 0 ? ' (' + pm.ending + ' MW of contracts end within 30 min)' : '')));
    const floor = sub * 12000 * (core?.powerPriceMult?.() ?? 1);
    c.push(chk('cash', v.money >= floor, 'money ' + usd(v.money) + (v.money >= floor ? ' >= ' : ' < ') + 'bill floor ' + usd(floor) + ' (2 h of bills)'));
    if (out.stage === 'D' || out.stage === 'END') {
      const rf = ctx.retail;
      if (!rf?.goods) c.push(chk('shelves', null, 'retail board unreadable'));
      else if (rf.share == null) c.push(chk('shelves', null, 'retail share unknown'));
      else {
        const low = storeItems(v).filter((i) => shelfHours(rf, i) < cfg.shelfHours);
        c.push(chk('shelves', !low.length, low.length ? 'under ' + cfg.shelfHours + ' h: ' + low.map((i) => itemName(v, i)).join(', ') : 'every shelf >= ' + cfg.shelfHours + ' h'));
      }
    }
    return c;
  }

  function sixHourChecks(v, ctx, out) {
    const r = out.rule, c = [];
    c.push(chk('land', !!r, r ? 'land rule: last acre #' + r.lastAcre + ', T_wall ' + (+r.tWall).toFixed(1) + ' h, ' + (r.acresToBuy ?? 0) + ' acres to buy' : 'land rule unavailable'));
    const fm = cp._lab.freeModules(v);
    c.push(chk('modules', !fm.length, fm.length ? fm.length + ' module(s) not installed: ' + fm.map((d) => d.name ?? '#' + d.id).join(', ') : 'all modules installed'));
    const builds = nextBuilds(v, r, cfg.kitWaveBuilds), kit = kitOf(v, builds);
    const short = Object.entries(kit).filter(([i, n]) => stockOf(v, +i) < n);
    c.push(chk('kit', !short.length, short.length ? 'next wave (' + builds.join(', ') + ') short of ' + short.map(([i, n]) => num(n - stockOf(v, +i)) + ' ' + itemName(v, +i)).join(', ') : 'kit stock covers the next ' + builds.length + ' builds'));
    const we = ctx.worldEvents, ago = we ? Math.max(0, (ctx.now ?? Date.now()) - we.at) : 0;
    c.push(chk('world', null, we ? 'world events: last WorldEvents message ' + (ago < HOUR ? Math.round(ago / 60000) + ' min' : (ago / HOUR).toFixed(1) + ' h') + ' ago: ' + String(we.raw).slice(0, 200) : 'no WorldEvents message seen'));
    return c;
  }

  function cadenceDecide(v, ctx, out) {
    const o = ctx.mem('cadence').get(), fired = ctx.cadenceFired ?? { hourly: false, six: false };
    const evaluated = { hourly: !!fired.hourly || !o.hourly, six: !!fired.six || !o.six };
    const hourly = evaluated.hourly ? hourlyChecks(v, ctx, out) : o.hourly;
    const six = evaluated.six ? sixHourChecks(v, ctx, out) : o.six;
    const failing = [...hourly, ...six].filter((x) => x.ok === false);
    return { readout: { fired, evaluated, fires: { hourly: o.hFires ?? 0, six: o.sFires ?? 0 }, failing: failing.map((x) => x.id + ': ' + x.why), hourly, six, at: o.at ?? null } };
  }

  function cadenceSettle(prev, m, now, notify = (...a) => core?.notify?.(...a)) {
    const rc = prev?.readouts?.cadence;
    if (!rc?.evaluated || (!rc.evaluated.hourly && !rc.evaluated.six)) return null;
    const o = m.get(), patch = { at: now };
    if (rc.evaluated.hourly) patch.hourly = rc.hourly;
    if (rc.evaluated.six) patch.six = rc.six;
    const failing = [...(patch.hourly ?? o.hourly ?? []), ...(patch.six ?? o.six ?? [])].filter((x) => x.ok === false);
    const ids = failing.map((x) => x.id).sort(), fresh = ids.filter((id) => !(o.notified ?? []).includes(id));
    if (fresh.length) try { notify('CP', 'Core plan check failing', failing.filter((x) => fresh.includes(x.id)).map((x) => x.why).join('; ')); } catch {}
    m.set({ ...patch, notified: ids });
    return { ids, fresh };
  }

  const canSaveDesign = (st, recipe) => Object.keys(st?.designs?.[recipe] ?? st?.designs?.[String(recipe)] ?? {}).length < (st?.premium ? 10 : 4);

  function offlinePlan(v, hours, opts = {}) {
    const premium = opts.premium ?? !!v.st.premium, cap = premium ? 168 : 24, list = [], sends = [];
    const add = (id, ok, text) => list.push({ id, ok, text });
    add('cap', hours <= cap, hours <= cap ? hours + ' h is inside the ' + cap + ' h offline cap' : hours + ' h is over the ' + cap + ' h offline cap (' + (premium ? 'premium' : 'free plan') + '): production stops after ' + cap + ' h');
    const queue = v.st.research_queue ?? [], busyB = v.research?.building ?? null;
    const pending = new Set([busyB, ...queue.map((q) => q.building)].filter((b) => b != null));
    const retailGo = opts.retailOk === true;
    let cd = v.cd; const stock = { ...(v.st.stock?.[REGION] ?? {}) };
    const tech = (b) => v.N.techs.find((t) => t.building === b);
    const affordable = (b) => { const t = tech(b); if (!t || cd < t.cost) return false; return (v.bld(b).build_items ?? []).every((i) => (stock[i.item] ?? 0) >= i.amount); };
    const take = (b) => { cd -= tech(b).cost; for (const i of v.bld(b).build_items ?? []) stock[i.item] = (stock[i.item] ?? 0) - i.amount; };
    const reqOk = (b, allowPending) => { const t = tech(b); if (!t || t.requires == null) return !!t; return v.st.unlocked_buildings?.includes(t.requires) || v.C.buildings[t.requires]?.name === 'Lumber Camp' || (allowPending && pending.has(t.requires)); };
    const names = [];
    if (premium) {
      let slots = 5 - queue.length - (busyB != null ? 1 : 0), idle = busyB == null;
      for (const n of UNLOCKS) {
        const b = v.idB(n);
        if (b == null || v.unlocked(n) || pending.has(b) || slots <= 0) continue;
        if (n === 'Oil Rig' && !(idle && retailGo)) break;
        if (!reqOk(b, true) || !affordable(b)) break;
        sends.push({ type: idle ? 'StartTech' : 'QueueTech', building: b, region: REGION });
        take(b); pending.add(b); names.push(n); slots--; idle = false;
      }
    } else if (busyB == null) {
      const due = UNLOCKS.filter((n) => n !== 'Oil Rig' || retailGo).map((n) => v.idB(n))
        .filter((b) => b != null && !v.unlocked(v.C.buildings[b].name) && reqOk(b, false) && affordable(b)).sort((a, z) => (tech(z)?.ticks ?? 0) - (tech(a)?.ticks ?? 0));
      if (due.length) { sends.push({ type: 'StartTech', building: due[0], region: REGION }); names.push(v.C.buildings[due[0]].name); }
    }
    const busyName = busyB != null ? v.C.buildings[busyB]?.name ?? 'building ' + busyB : null;
    const oilWaits = !retailGo && !v.unlocked('Oil Rig') && UNLOCKS.slice(0, 2).every((n) => v.unlocked(n));
    add('unlock', names.length > 0 || busyB != null || oilWaits || UNLOCKS.every((n) => v.unlocked(n)),
      names.length ? (premium ? 'queue ' : 'start ') + names.join(' -> ') : busyName ? 'research running: ' + busyName : UNLOCKS.every((n) => v.unlocked(n)) ? 'all three unlocks are in'
        : oilWaits ? 'Oil Rig waits for the retail checkpoint' : 'no unlock can start (CD, prototype or prerequisite missing)');
    const mw = v.st.subscriptions?.[REGION]?.power ?? 0, pm = core?.powerPriceMult?.() ?? 1, need = mw * 6000 * pm * hours;
    add('cash', v.money >= need, 'cash ' + usd(v.money) + (v.money >= need ? ' >= ' : ' < ') + mw + ' MW x $' + +(60 * pm).toFixed(2) + ' x ' + hours + ' h = ' + usd(need));
    if (v.owned('Retail Store') > 0) {
      const rf = opts.retail?.goods ? opts.retail : null, items = storeItems(v);
      const low = rf ? items.filter((i) => shelfHours(rf, i) < hours) : [];
      if (rf && rf.share == null) add('shelves', null, 'retail share unknown: stock the shelves for ' + hours + ' h');
      else add('shelves', rf ? !low.length : null, !rf ? 'retail board unreadable: stock the shelves for ' + hours + ' h' : low.length ? 'shelves run dry before ' + hours + ' h: ' + low.map((i) => itemName(v, i)).join(', ') : 'every shelf holds ' + hours + ' h');
    } else add('shelves', true, 'no Retail Store yet');
    add('autoship', true, 'auto-ship and distributor sales stop while away');
    return { hours, premium, capHours: cap, ok: list.every((x) => x.ok !== false), checklist: list, sends };
  }

  let memRef = null;
  function offline(hours) {
    const w = core.walk(true);
    if (!w?.st || !w.catalog) return { error: 'game state not readable' };
    const v = cp._view(w.st, w.catalog, w.deals ?? []);
    let retail = null;
    try { const j = w.engine?.retailJson?.(); retail = cp._retail.facts(v, { retailBoard: typeof j === 'string' ? JSON.parse(j) : j }); } catch {}
    const cm = memRef?.('cadence').get() ?? {};
    return offlinePlan(v, +hours, { retail, retailOk: cm.retailOk ?? null });
  }

  const lastPaused = new Map();
  const drawOf = (v, g) => v.bld(g.building).draws?.power ?? 0;
  const powerHave = (v) => v.st.subscriptions?.[REGION]?.power ?? 0;
  const boughtPower = (v, ctx) => (core?.bought ? core.bought('power', REGION, v.st, ctx.contracts) : 0);

  function resumeObserve(v, m, ctx = {}) {
    const before = v.groups.reduce((a, g) => a + (lastPaused.get(g.id) === false ? drawOf(v, g) * g.count : 0), 0), have = powerHave(v), bought = boughtPower(v, ctx);
    const billShort = (ctx.mods?.autoUtil?.conf?.power?.on !== true && have + bought < before) || v.money < Math.max(have, before - bought) * 1000 * 2;
    const sent = ctx.pauseSent ?? {}, grace = (cfg.resumeGraceMin ?? 2) * 60000;
    const o = m.get(), bill = new Set(o.bill ?? []), user = new Set(o.user ?? []);
    let changed = false;
    for (const g of v.groups) {
      const prev = lastPaused.get(g.id);
      if (g.paused && prev !== true && !bill.has(g.id) && !user.has(g.id)) {
        (prev === false && billShort && drawOf(v, g) > 0 && !(ctx.now - sent[g.id] < grace) ? bill : user).add(g.id);
        changed = true;
      }
      if (!g.paused) { const d1 = bill.delete(g.id), d2 = user.delete(g.id); if (d1 || d2) changed = true; }
      lastPaused.set(g.id, !!g.paused);
    }
    if (changed) m.set({ bill: [...bill], user: [...user] });
  }

  function keptPaused() {
    try { const a = JSON.parse(W.localStorage?.getItem('earlyGame.v2') ?? 'null')?.keptPaused; return Array.isArray(a) ? a.map(Number) : []; } catch { return []; }
  }

  function resumeDecide(v, ctx) {
    if (!ctx.mem) return null;
    const bo = ctx.mem('buildout').get(), em = ctx.mem('endgame').get();
    const mine = new Set([...(bo.kilnMine ?? []), ...(bo.ftMine ?? []), ...(em.egMine ?? []), ...(ctx.apKept ?? [])]);
    const bill = new Set(ctx.mem('resume').get().bill ?? []);
    const list = v.groups.filter((g) => g.paused && g.count > 0 && bill.has(g.id) && !mine.has(g.id));
    if (!list.length) return null;
    const eg = ctx.mods?.earlyGame;
    if (eg?.running && eg.cfg?.resumePaused !== false) return { wait: 'Autopilot resumes the ' + list.length + ' bill-paused group(s) while it runs' };
    const have = powerHave(v), bought = boughtPower(v, ctx), load = powerLoad(v), waits = [], autoOn = ctx.mods?.autoUtil?.conf?.power?.on === true;
    for (const g of list) {
      const mw = drawOf(v, g) * g.count, name = '"' + (g.name ?? v.bld(g.building).name) + '"';
      if (!autoOn && have + bought < load + mw) { waits.push(name + ' is paused (unpaid bill?): power subscription ' + have + ' MW' + (bought > 0 ? ' + ' + bought + ' MW bought' : '') + ' < ' + (load + mw) + ' MW with it'); continue; }
      const need = Math.max(10000, (Math.max(have, load - bought) + mw) * 1000 * 6) + mw * 1000;
      if (v.money < need) { waits.push(name + ' is paused (unpaid bill?): waiting for cash ' + usd(v.money) + ' / ' + usd(need) + ' to resume'); continue; }
      return {
        action: {
          id: 'resume:' + g.id,
          text: 'resume ' + name + ' (paused by an unpaid bill, bills affordable again)',
          steps: [{ msg: { type: 'SetPaused', group: g.id, paused: false }, until: (x) => !x.groups.find((y) => y.id === g.id)?.paused }],
        },
      };
    }
    return { wait: waits.join(' | ') };
  }

  const UTIL_LOAD = Math.random().toString(36).slice(2, 8);
  let utilSession = 0, utilLiveAt = 0;

  function utilOffWhy(util, list) {
    let stopAt = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i];
      if (e.mod === '--' && /^stop all/.test(e.text)) { stopAt = e.t; continue; }
      if (e.mod !== 'AU') continue;
      if (e.text === 'Auto ' + util + ' on') return null;
      if (e.text.startsWith('Auto ' + util + ' switched off')) return 'error';
      if (e.text === 'Auto ' + util + ' off') return stopAt && stopAt - e.t < 5000 ? 'pause' : 'user';
    }
    return null;
  }

  function utilContext(v, ctx) {
    const gap = 3 * (cfg.intervalMs ?? 5000);
    let fresh = false;
    if (ctx.live) { if (!utilLiveAt || ctx.now - utilLiveAt > gap) { utilSession++; fresh = true; } utilLiveAt = ctx.now; }
    else utilLiveAt = 0;
    ctx.utilSession = UTIL_LOAD + ':' + utilSession;
    const au = ctx.mods?.autoUtil;
    if (!au?.conf || !ctx.mem) return;
    let list = [];
    try { list = core?.ledger?.list?.() ?? []; } catch {}
    const mm = ctx.mem('utilities');
    for (const u of ['power', 'water']) {
      const off = mm.get().off ?? {};
      if (au.conf[u]?.on) { if (off[u]) mm.set({ off: { ...off, [u]: null } }); continue; }
      if (off[u]) continue;
      const why = utilOffWhy(u, list) ?? (fresh && mm.get().cpOn?.[u] ? 'user' : null);
      if (why) mm.set({ off: { ...off, [u]: { why, session: fresh && why !== 'user' ? null : ctx.utilSession } } });
    }
  }

  function utilDecide(v, ctx) {
    const au = ctx.mods?.autoUtil;
    if (!au?.conf || !ctx.mem) return null;
    const m = ctx.mem('utilities').get(), sid = ctx.utilSession, alerts = [];
    const water = v.groups.some((g) => !g.paused && g.count > 0 && (v.bld(g.building).draws?.water ?? 0) > 0);
    const readout = { power: au.conf.power?.on ? 'on' : 'off', water: au.conf.water?.on ? 'on' : water ? 'off' : 'off (no running group draws water)', alerts };
    for (const u of ['power', 'water']) {
      if (au.conf[u]?.on || (u === 'water' && !water)) continue;
      const off = m.off?.[u];
      if (off?.why === 'user') { alerts.push('Auto ' + u + ' was switched off by you: Core plan does not switch it back on'); continue; }
      if (off ? off.session === sid : m.armed?.[u] === sid) { alerts.push('Auto ' + u + ' went off (' + (off?.why === 'pause' ? 'Alt+Shift+X' : off?.why === 'error' ? 'the game did not apply its changes' : 'not by a switch') + '): switched on again in the next Live session'); continue; }
      return {
        readout,
        action: {
          id: 'utilities:' + u,
          text: 'Auto utilities: ' + u + ' on (wiki 8.1' + (u === 'water' ? ', a running group draws water' : '') + ')',
          run: async () => {
            au.set(u, true);
            const mm = ctx.mem('utilities'), ok = au.conf[u]?.on === true;
            mm.set({ armed: { ...(mm.get().armed ?? {}), [u]: sid }, off: { ...(mm.get().off ?? {}), [u]: null }, ...(ok ? { cpOn: { ...(mm.get().cpOn ?? {}), [u]: true } } : {}) });
            return ok;
          },
        },
      };
    }
    return { readout };
  }

  const setTick = (v, ctx) => { if (ctx.tick == null) { let t = 0; try { t = core?.nowTick?.() ?? 0; } catch {} ctx.tick = Math.max(t, v.mutTick ?? 0); } };

  cp.addDirector({
    name: 'resume', order: 10, always: true,
    defaults: core.plans.copy(PD.resume.defaults),
    context(v, ctx) { ctx.apKept = keptPaused(); if (ctx.mem) resumeObserve(v, ctx.mem('resume'), ctx); },
    decide: resumeDecide,
    duties: () => [{ duty: 'resume groups paused by an unpaid bill (waits while Autopilot runs with resumePaused on)', owner: 'Core plan', done: true }],
  });
  cp.addDirector({
    name: 'utilities', order: 12, always: true,
    context: utilContext, decide: utilDecide,
    duties: () => [{ duty: 'Auto utilities: power on, water on while a group draws water', owner: 'Core plan', done: true }],
  });
  cp.addDirector({
    name: 'slot', order: 70,
    defaults: core.plans.copy(PD.slot.defaults),
    context(v, ctx) {
      setTick(v, ctx);
      const m = ctx.mem('slot'), a = m.get().armed ?? {}, sf = v.st.standing_fills ?? {};
      const gone = Object.keys(a).filter((id) => !sf[id]);
      if (gone.length) setArmed(m, (x) => { for (const id of gone) delete x[id]; });
    },
    decide: slotDecide,
    duties: () => [{ duty: 'native Cotton auto-ship slot (Core plan acts only while Autopilot is stopped or autoShipCotton is off)', owner: 'Core plan', done: true }],
  });
  cp.addDirector({
    name: 'sell', order: 75,
    defaults: core.plans.copy(PD.sell.defaults),
    context(v, ctx) {
      setTick(v, ctx);
      let read = false;
      if (ctx.sellJobs == null) { try { ctx.sellJobs = ctx.mods?.autoSell?.jobs?.() ?? null; read = Array.isArray(ctx.sellJobs); } catch {} ctx.sellJobs ??= []; } else read = true;
      if (!read || !ctx.mods?.autoSell) return;
      const m = ctx.mem('sell'), o = m.get(), now = ctx.now ?? 0, have = new Set(ctx.sellJobs.map((j) => j.deal));
      const was = o.mine ?? [], mine = was.map((d) => ctx.sellJobs.find((j) => j.from === d)?.deal ?? d), ended = mine.filter((d) => !have.has(d));
      const cool = Object.fromEntries(Object.entries(o.cool ?? {}).filter(([, until]) => until > now));
      for (const d of ended) cool[d] = now + cfg.sellCooldownMinutes * 60000;
      if (ended.length || mine.some((d, i) => d !== was[i]) || Object.keys(cool).length !== Object.keys(o.cool ?? {}).length) m.set({ mine: mine.filter((d) => have.has(d)), cool });
    },
    decide: sellDecide,
    duties: () => [{ duty: 'Auto ship jobs for ore, stone, sheets and saturated shelves (keep line)', owner: 'Core plan', done: true }],
  });
  cp.addDirector({
    name: 'cadence', order: 80,
    defaults: core.plans.copy(PD.cadence.defaults),
    context(v, ctx) {
      setTick(v, ctx); memRef = ctx.mem;
      ctx.worldEvents ??= core?.sock?.worldEvents ?? null;
      const m = ctx.mem('cadence');
      if ((m.get().retailOk ?? null) !== (ctx.retailOk ?? null)) m.set({ retailOk: ctx.retailOk ?? null });
      cadenceSettle(cp.plan?.(), m, ctx.now ?? 0);
      ctx.cadenceFired = tickPeriods(m, ctx.now ?? 0);
    },
    decide: cadenceDecide,
    duties: () => [{ duty: 'hourly and 6-hour checks (alerts on a new failure)', owner: 'Core plan', done: true }],
  });

  cp.offline = offline;
  cp.canSaveDesign = canSaveDesign;
  cp.worldEvents = () => core?.sock?.worldEvents ?? null;
  cp._cadence = { utilDecide, utilOffWhy, slotDecide, sellPlan, sellDecide, cadenceDecide, cadenceSettle, tickPeriods, hourlyChecks, sixHourChecks, offlinePlan, canSaveDesign, resumeObserve, keptPaused, resumeDecide, keepLine, consumption, activeFills, slotFills, NEVER, TARGETS };
}
