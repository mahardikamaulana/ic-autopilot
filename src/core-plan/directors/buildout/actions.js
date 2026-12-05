import { REGION, ACRE_CAP, HOUR, amt } from './plan.js';

const GLOBAL_ITEMS = ['Inspiration', 'Manufacturing Data', 'Research Data', 'Construction Data', 'Data'];

export function createBuildoutActions(cp, core, cfg, P) {
  const usd = cp._usd;
  const { FURN, ENGINE, BENCH_HOURS, BLOCK_SHARE, T } = P;
  const {
    conversionStage, acreCapCents, modCount, furnitureSplit, furnValue, allocOf, planksRoom,
    engine, chainRates, failKeep, benchHeld, targets, nextWorkshopRecipe, floorMissing,
    movableFt, wfKeep, valueMode, furnGaps, blockHourly, cottonFarms, holdFor,
  } = P;

  const short = (v, list, n = 1) => {
    const need = {};
    for (const x of list) need[x.item] = (need[x.item] ?? 0) + x.amount * n;
    const st = v.st.stock?.[REGION] ?? {}, items = v.st.items ?? {};
    return Object.entries(need).filter(([i, a]) => (st[i] ?? items[i] ?? 0) < a).map(([i, a]) => Math.ceil(a - (st[i] ?? items[i] ?? 0)) + ' ' + (v.C.items[i]?.name ?? 'item ' + i));
  };

  const groupById = (x, id) => x.groups.find((g) => g.id === id);

  function assignAction(v, b, g, n, why) {
    const c0 = g.count;
    return {
      id: 'bo:assign:' + g.id,
      text: why + ': assign ' + n + ' ' + v.bld(b).name + ' to group ' + g.id + (g.name ? ' (' + g.name + ')' : ''),
      steps: [{ msg: { type: 'AssignBuildings', group: g.id, amount: n }, until: (x) => (groupById(x, g.id)?.count ?? 0) >= c0 + n }],
    };
  }
  function createAction(v, b, n, name, why) {
    const ids = new Set(v.groups.map((g) => g.id));
    return {
      id: 'bo:create:' + b + ':' + name,
      text: why + ': new group "' + name + '" with ' + n + ' ' + v.bld(b).name,
      steps: [{ msg: { type: 'CreateGroup', building: b, amount: n, name, region: REGION }, until: (x) => x.groups.some((g) => !ids.has(g.id) && g.building === b && g.count >= n) }],
    };
  }
  function recipeAction(v, g, r, why) {
    return {
      id: 'bo:recipe:' + g.id + ':' + r.id,
      text: why + ': group ' + g.id + ' (' + g.count + ' ' + v.bld(g.building).name + ') to ' + r.name,
      steps: [{ msg: { type: 'SetRecipe', group: g.id, recipe: r.id }, until: (x) => groupById(x, g.id)?.recipe === r.id }],
    };
  }
  function pauseAction(v, g, paused, why) {
    return {
      id: 'bo:pause:' + g.id + ':' + paused,
      text: why + ': ' + (paused ? 'pause' : 'resume') + ' group ' + g.id + ' (' + (v.C.recipes[g.recipe]?.name ?? 'no recipe') + ')',
      steps: [{ msg: { type: 'SetPaused', group: g.id, paused }, until: (x) => !!groupById(x, g.id)?.paused === paused }],
    };
  }

  const homeGroup = (e, b, r) => e.groupsOf(b, r).filter((g) => !g.paused || !FURN.some(([k]) => e.R[k].id === r.id)).sort((a, c) => c.count - a.count)[0]
    ?? e.groupsOf(b).filter((g) => g.recipe == null && g.name === r.name).sort((a, c) => c.count - a.count)[0] ?? null;

  function powerFor(v, ctx, mw) {
    const au = ctx.mods?.autoUtil;
    if (!au?._measure) return Infinity;
    const free = Math.max(0, au._measure('power', REGION, v.st, v.catalog, ctx.tick ?? 0, ctx.contracts ?? []).free ?? 0);
    if (free + 1e-9 < mw && ctx.live) au.ask?.('power', REGION, mw, ctx.tick ?? 0);
    return free;
  }

  function poolWorkshopRecipe(v, ctx, e, tg, n) {
    if (tg && tg.bench > e.benchNow && !benchHeld(v, e, tg)) return e.R.bench;
    const furnTotal = FURN.reduce((a, [k]) => a + e.furnNow[k], 0);
    const al = allocOf(v, ctx, e);
    const want = al ? al.byKey : failKeep(ctx, tg ? tg.furn : furnitureSplit(ctx.retailBoard, 0, v.C).alloc(furnTotal + n));
    const headroom = planksRoom(v, ctx, e);
    const cur = al ? e.furnRun : e.furnNow;
    const gaps = FURN.map(([k]) => ({ k, gap: want[k] - cur[k] })).filter((x) => x.gap > 0).sort((a, b) => b.gap - a.gap);
    const ok = gaps.find((x) => !floorMissing(e, e.R[x.k]) && headroom + 1e-9 >= e.wsPlanksH(e.R[x.k]));
    if (al && ok) return holdFor(ctx, 'pool', true) ? e.R[ok.k] : null;
    if (al) holdFor(ctx, 'pool', false);
    return ok ? e.R[ok.k] : !al || e.ftNow < (tg?.ft ?? cfg.keepFrameTimber) ? e.R.ft : null;
  }

  function track(v, ctx, b, a) {
    const ids = new Set(v.groups.map((g) => g.id));
    for (const st of a.steps) {
      const t = st.msg?.type, n = st.msg?.amount ?? 1, u = st.until;
      const sign = t === 'BuyBuilding' || t === 'UnassignBuildings' ? 1 : t === 'AssignBuildings' || t === 'CreateGroup' ? -1 : 0;
      if (!sign) continue;
      let seen = false;
      st.until = (x) => {
        const ok = u(x), m = ctx.mem?.('buildout');
        if (ok && !seen && m) {
          seen = true;
          const pm = { ...(m.get().poolMine ?? {}) }, patch = { poolMine: pm };
          pm[b] = Math.max(0, (pm[b] ?? 0) + sign * n);
          if (t === 'CreateGroup') patch.groupsMine = [...new Set([...(m.get().groupsMine ?? []), ...x.groups.filter((g) => !ids.has(g.id) && g.building === b).map((g) => g.id)])];
          m.set(patch);
        }
        return ok;
      };
    }
    return a;
  }

  function planGroupOf(v, e, bn, mineG) {
    const b = v.idB(bn), pr = (bn === 'Lumber Camp' ? [e.R.wood] : bn === 'Sawmill' ? [e.R.planks] : [e.R.ft, e.R.rivet, e.R.bookshelf, e.R.table, e.R.chair, e.R.bench]).filter(Boolean);
    return (g) => mineG.has(g.id) || pr.some((r) => r.id === g.recipe || (g.recipe == null && r.name === g.name && r.building === b));
  }

  function poolTake(v, ctx, e, bn) {
    const mm = ctx.mem?.('buildout')?.get?.() ?? {}, b = v.idB(bn), plan = planGroupOf(v, e, bn, new Set(mm.groupsMine ?? []));
    return v.groups.some((g) => g.building === b && g.count > 0 && !plan(g)) ? Math.min(e.ownPool(b), mm.poolMine?.[b] ?? 0) : e.ownPool(b);
  }

  function tidy(v, ctx, e, tg) {
    const mineG = new Set(ctx.mem?.('buildout')?.get?.()?.groupsMine ?? []);
    for (const bn of ENGINE) {
      const b = v.idB(bn);
      if (bn === 'Lumber Camp' && ctx.boCdBusy) continue;
      const n = poolTake(v, ctx, e, bn);
      if (!n) continue;
      let r = bn === 'Lumber Camp' ? e.R.wood : bn === 'Sawmill' ? e.R.planks : null;
      if (bn === 'Workshop') { r = poolWorkshopRecipe(v, ctx, e, tg, n); if (!r) continue; }
      const g = homeGroup(e, b, r);
      if (bn === 'Workshop' && g?.work?.length && powerFor(v, ctx, v.bld(b).draws?.power ?? 0) < (v.bld(b).draws?.power ?? 0)) continue;
      const k = bn === 'Workshop' ? 1 : n;
      return track(v, ctx, b, g ? assignAction(v, b, g, k, 'pool') : createAction(v, b, k, r.name, 'pool'));
    }
    for (const bn of ENGINE) {
      const b = v.idB(bn), plan = planGroupOf(v, e, bn, mineG);
      const named = (g) => Object.values(v.C.recipes).find((r) => r.building === b && r.name === g.name);
      const g = v.groups.find((x) => x.building === b && x.count > 0 && (x.recipe == null || !v.C.recipes[x.recipe]) && (bn !== 'Workshop' || plan(x)));
      if (!g) continue;
      const r = named(g) ?? (bn === 'Lumber Camp' ? e.R.wood : bn === 'Sawmill' ? e.R.planks : (tg ? nextWorkshopRecipe(e, tg)?.r : null) ?? e.R.ft);
      return recipeAction(v, g, r, 'new group');
    }
    return null;
  }

  const confirmed = (a, fn) => { const u = a.steps[0].until; a.steps[0].until = (x) => { const ok = u(x); if (ok) fn(); return ok; }; return a; };

  function kilnStep(v, ctx, e) {
    const kilns = e.groupsOf(e.id.kiln).filter((g) => g.count > 0);
    if (!kilns.length) return { wait: 'no Kiln group' };
    const km = ctx.mem?.('buildout')?.get?.() ?? {};
    const mine = new Set(km.kilnMine ?? []), user = new Set(km.kilnUser ?? []);
    const note = (gid, add) => () => {
      const m = ctx.mem?.('buildout'); if (!m) return;
      const s = new Set(m.get().kilnMine ?? []);
      if (add) s.add(gid); else s.delete(gid);
      m.set({ kilnMine: [...s] });
    };
    const manual = [];
    const benchN = Math.max(e.benchNow, P.benchWanted(v, ctx, e) ? Math.max(0, cfg.benchWorkshops) : 0);
    const cGate = cfg.concreteGate + (benchN > 0 ? Math.ceil(e.benchConcreteH(benchN) * BENCH_HOURS) : 0);
    const want = { [e.R.glass.id]: v.has('Glass') < cfg.glassGate, [e.R.concrete.id]: v.has('Concrete') < cGate };
    const making = (rid) => kilns.some((g) => !g.paused && g.recipe === rid);
    for (const g of kilns) {
      if (user.has(g.id)) continue;
      const low = want[g.recipe];
      if (g.paused && low) {
        if (!mine.has(g.id)) { manual.push('manual: Kiln group ' + g.id + ' is paused (not by Core plan): resume it for ' + v.C.recipes[g.recipe].name); continue; }
        const mw = (v.bld(g.building).draws?.power ?? 0) * g.count, bill = cp._billNeed(v, mw), floor = ctx.floorCents ?? 0;
        if (v.money < floor + bill) return { wait: 'Kiln gate: resume group ' + g.id + ' waits: cash ' + usd(v.money) + ' < ' + usd(floor + bill) + ' (money floor + ' + mw + ' MW bills)' };
        return { action: confirmed(pauseAction(v, g, false, 'Kiln gate (' + v.C.recipes[g.recipe].name + ' below its gate)'), note(g.id, false)) };
      }
      if (!g.paused && low === false) {
        const other = [e.R.glass, e.R.concrete].find((r) => r.id !== g.recipe && want[r.id] && !making(r.id));
        if (other) return { action: recipeAction(v, g, other, 'Kiln gate (' + other.name + ' below its gate)') };
        return { action: confirmed(pauseAction(v, g, true, 'Kiln gate reached'), note(g.id, true)) };
      }
      if (g.paused && low === false && mine.has(g.id)) {
        const other = [e.R.glass, e.R.concrete].find((r) => want[r.id] && !making(r.id));
        if (other) return { action: recipeAction(v, g, other, 'Kiln gate (' + other.name + ' below its gate)') };
      }
    }
    return { wait: (manual.length ? manual.join('; ') + '; ' : '') + 'Glass ' + Math.floor(v.has('Glass')) + '/' + cfg.glassGate + ', Concrete ' + Math.floor(v.has('Concrete')) + '/' + cGate + (cGate > cfg.concreteGate ? ' (gate ' + cfg.concreteGate + ' + 48 h of Bench use)' : '') };
  }

  function ftStep(v, ctx, e) {
    const keep = wfKeep(v, ctx, e), wf = v.has('Wooden Frame');
    const km = ctx.mem?.('buildout')?.get?.() ?? {};
    const mine = new Set(km.ftMine ?? []), user = new Set(km.ftUser ?? []);
    const note = (gid, add) => () => {
      const m = ctx.mem?.('buildout'); if (!m) return;
      const s = new Set(m.get().ftMine ?? []);
      if (add) s.add(gid); else s.delete(gid);
      m.set({ ftMine: [...s] });
    };
    const line = 'Wooden Frame ' + Math.floor(wf) + ', keep line ' + keep;
    const paused = v.groups.filter((g) => mine.has(g.id) && g.paused && g.count > 0);
    const back = paused.find((g) => g.recipe !== e.R.ft.id) ?? (wf < keep / 2 ? paused[0] : null);
    if (back) {
      const mw = (v.bld(back.building).draws?.power ?? 0) * back.count, bill = cp._billNeed(v, mw), floor = ctx.floorCents ?? 0;
      if (v.money < floor + bill) return { wait: 'WF gate: resume group ' + back.id + ' waits: cash ' + usd(v.money) + ' < ' + usd(floor + bill) + ' (money floor + ' + mw + ' MW bills)' };
      return { action: confirmed(pauseAction(v, back, false, 'Wooden Frame gate (' + line + ')'), note(back.id, false)) };
    }
    if (!(keep > 0) || wf < keep) return { wait: line };
    if (!ctx.boMemOk) return { wait: line + ': Frame Timber not paused, browser storage does not save (a pause it forgets would starve Rivet)' };
    const since = km.ftBlockedSince, blocked = since != null && (ctx.now ?? Date.now()) - since >= cfg.ftBlockedMin * 60000;
    const room = blocked ? Infinity : cfg.keepFrameTimber - e.sum(paused.filter((x) => x.recipe === e.R.ft.id));
    const run = e.groupsOf(e.id.ws, e.R.ft).filter((x) => !x.paused && x.count > 0 && !user.has(x.id));
    const g = run.find((x) => x.count <= room);
    if (!g) return { wait: line + (run.length ? ' (Frame Timber above the ' + cfg.keepFrameTimber + ' kept goes to furniture, not paused)' : '') };
    return { action: confirmed(pauseAction(v, g, true, 'Wooden Frame gate (' + line + ')' + (blocked && g.count > cfg.keepFrameTimber ? ': the switch has been blocked ' + cfg.ftBlockedMin + ' min' : '')), note(g.id, true)) };
  }

  const pieceBom = (v, cells) => {
    const pieces = v.N.pieces ?? {};
    if (!Object.keys(pieces).length) return null;
    const out = {};
    for (const c of Object.values(cells)) for (const m of pieces[c.item]?.materials ?? []) out[m.item] = (out[m.item] ?? 0) + m.amount;
    return out;
  };

  function floorStep(v, ctx, e, tg) {
    if (!cfg.applyFurnitureFloor || !cfg.needFurnitureFloor) return null;
    const nx = tg ? nextWorkshopRecipe(e, tg) : null;
    const soon = (k) => e.furnNow[k] > 0 || e.ftNow > cfg.keepFrameTimber || nx?.r?.id === e.R[k].id;
    const want = FURN.filter(([k]) => floorMissing(e, e.R[k]) && soon(k)).map(([k]) => ({ r: e.R[k], n: e.furnNow[k], ...T.floors.furniture }));
    if (e.R.bench && tg?.bench > 0 && floorMissing(e, e.R.bench)) want.push({ r: e.R.bench, n: e.benchNow, ...T.floors.bench });
    if (!want.length) return null;
    const ap = ctx.mods?.earlyGame, apFloors = !!(ap && ap.busy && ap.cfg?.floorUpgrades !== false);
    const waits = [];
    for (const { r, n, design, label } of want) {
      const obj = cp._floorObj(design);
      if (!obj) { waits.push('floors: no ' + label + ' design in the core'); continue; }
      if (n > 0 && apFloors) { waits.push('floors: Autopilot applies the ' + r.name + ' floor upgrade while it runs live'); continue; }
      if (n > 0) {
        const bom = pieceBom(v, obj);
        if (!bom) { waits.push('floors: ' + r.name + ': the catalog has no floor pieces, parts for its ' + n + ' Workshop(s) cannot be checked'); continue; }
        const cur = Object.fromEntries((v.bld(e.id.ws).default_kit ?? []).map((i) => [i.item, i.amount]));
        const st = v.st.stock?.[REGION] ?? {}, items = v.st.items ?? {}, res = ctx.reserveItems ?? {};
        /** @type {Array<[string, number]>} */
        const lack = Object.entries(bom).map(([i, a]) => /** @type {[string, number]} */ ([i, Math.max(0, a - (cur[i] ?? 0)) * n - Math.max(0, (st[i] ?? items[i] ?? 0) - (res[i] ?? 0))])).filter(([, d]) => d > 0);
        if (lack.length) { waits.push('floors: ' + r.name + ' (' + n + ' Workshops) waits for parts: ' + lack.map(([i, d]) => Math.ceil(d) + ' more ' + (v.C.items[i]?.name ?? 'item ' + i)).join(', ')); continue; }
      }
      const f = cp._floorAction(ctx, 'buildout', 'floors', r, obj, 'floors: the server did not apply the last floor', { id: 'floor:' + r.id, text: 'apply the ' + label + ' to ' + r.name + (n > 0 ? ' (' + n + ' Workshops pay the added parts)' : '') });
      if (f.action) return f;
      waits.push(f.wait);
    }
    return { wait: [...new Set(waits)].join('; ') };
  }

  function noteBlocked(v, ctx, e, sw) {
    const m = ctx.mem?.('buildout');
    if (!m) return;
    const blocked = !sw?.action && !!sw?.wait && valueMode(v, ctx, e), since = m.get().ftBlockedSince ?? null;
    if (blocked && since == null) m.set({ ftBlockedSince: ctx.now ?? Date.now() });
    else if (!blocked && since != null) m.set({ ftBlockedSince: null });
  }

  function filled(ctx, gid, a) {
    if (gid == null || !ctx.mem) return a;
    const st = a.steps[a.steps.length - 1], u = st.until;
    st.until = (x) => { const ok = u(x); if (ok) { const m = ctx.mem('buildout'); m.set({ filled: [...(m.get().filled ?? []).filter((id) => id !== gid), gid].slice(-20) }); } return ok; };
    return a;
  }

  function switchStep(v, ctx, e, tg) {
    const keep = cfg.keepFrameTimber;
    const fts = movableFt(ctx, e);
    const spare = e.sum(fts) - keep;
    if (spare <= 0) return null;
    const al = allocOf(v, ctx, e), split = al ? null : tg?.split ?? furnitureSplit(ctx.retailBoard, 0, v.C);
    const cur = al ? e.furnRun : e.furnNow, furnTotal = FURN.reduce((a, [k]) => a + cur[k], 0);
    const cap = typeof ctx.retailCap === 'number' ? Math.max(0, Math.floor(ctx.retailCap)) : Infinity;
    const n = Math.min(furnTotal + spare, cap);
    if (n <= furnTotal) return { wait: 'switch: furniture at the retail cap (' + cap + '), spare Frame Timber stays' };
    const val = !al && valueMode(v, ctx, e) ? furnValue(v, ctx, e) : null;
    const want = al ? al.byKey : failKeep(ctx, val ? Object.fromEntries(FURN.map(([k]) => [k, Infinity])) : split.alloc(n));
    const net = al ? FURN.reduce((a, [k]) => a + want[k] - cur[k], 0) : Infinity;
    const noFloorAll = FURN.filter(([k]) => floorMissing(e, e.R[k])).map(([k]) => e.R[k].name);
    const surplus = al && !ctx.retailFail && !noFloorAll.length ? spare - Math.max(0, net) : 0, pk = fts[0], park = Math.min(surplus, pk.count - (fts.length === 1 ? keep : 0));
    if (al && holdFor(ctx, 'park', park > 0)) {
      const c0 = pk.count;
      return {
        action: track(v, ctx, e.id.ws, {
          id: 'bo:park:' + pk.id + ':' + c0,
          text: 'switch: park ' + park + ' spare Frame Timber Workshop(s) of group ' + pk.id + ' in the pool (the plan has no Planks for them: ' + al.detail + ')',
          steps: [{ msg: { type: 'UnassignBuildings', group: pk.id, amount: park }, until: (x) => (groupById(x, pk.id)?.count ?? 0) <= c0 - park }],
        }),
      };
    }
    const gaps = FURN.map(([k]) => ({ k, gap: Math.min(want[k] - cur[k], n - furnTotal, net) })).filter((x) => x.gap > 0).sort((a, b) => (val ? val[b.k] - val[a.k] : 0) || b.gap - a.gap);
    if (!gaps.length) return al && noFloorAll.length && !cfg.applyFurnitureFloor ? { wait: 'switch: manual: apply the v1 floor for ' + noFloorAll.join(', ') + ' (furniture Workshops wait for it)' } : null;
    const headroom = planksRoom(v, ctx, e), ftUse = al && fts[0].paused ? 0 : e.wsPlanksH(e.R.ft);
    const why = al ? 'allocator: ' + al.binding : val ? 'best $ per Workshop-hour' : split.source;
    const fits = (k) => { const d = e.wsPlanksH(e.R[k]) - ftUse; return d <= 0 ? Infinity : Math.floor((headroom + 1e-9) / d); };
    const noFloor = gaps.filter((x) => floorMissing(e, e.R[x.k]));
    const pickGap = gaps.find((x) => fits(x.k) > 0 && !floorMissing(e, e.R[x.k]));
    if (!pickGap && noFloor.length) return { wait: 'switch: manual: apply the v1 floor for ' + noFloor.map((x) => e.R[x.k].name).join(', ') + ' (furniture Workshops wait for it)' };
    if (!pickGap) return { wait: 'switch: planks ' + Math.round(e.planksSupply) + '/h made, ' + Math.round(e.planksDemand) + '/h used: more Sawmills before more furniture' };
    const { k } = pickGap, r = e.R[k], gap = Math.min(pickGap.gap, fits(k));
    const room = Math.min(gap, spare);
    const whole = fts.filter((g) => g.count <= room).sort((a, b) => b.count - a.count)[0];
    const kit = (cnt) => short(v, e.kitOf(e.id.ws, r).filter((x) => !(v.bld(e.id.ws).build_items ?? []).includes(x)), cnt);
    if (whole) {
      const lack = kit(whole.count);
      if (lack.length) return { wait: 'switch: kit short for ' + whole.count + ' x ' + r.name + ': ' + lack.join(', ') };
      return { action: filled(ctx, whole.id, recipeAction(v, whole, r, 'switch spare Frame Timber to furniture (' + why + ')')) };
    }
    const g = fts[0], home = homeGroup(e, e.id.ws, r);
    let take = Math.min(room, g.count - (fts.length === 1 ? keep : 0));
    if (take <= 0) return null;
    const perB = v.bld(e.id.ws).draws?.power ?? 0, adds = perB > 0 && home?.work?.length > 0 && !(g.work?.length > 0);
    if (adds) {
      const pw = powerFor(v, ctx, take * perB);
      take = Math.min(take, Math.floor(pw / perB + 1e-9));
      if (take <= 0) return { wait: 'switch: waits for power (' + Math.max(0, Math.floor(pw)) + ' MW free for ' + perB + ' MW a Workshop; asked Auto utilities)' };
    }
    const lack = kit(take);
    if (lack.length) return { wait: 'switch: kit short for ' + take + ' x ' + r.name + ': ' + lack.join(', ') };
    const c0 = g.count;
    const ids = new Set(v.groups.map((x) => x.id));
    const place = home
      ? { msg: { type: 'AssignBuildings', group: home.id, amount: take }, until: ((h0) => (x) => (groupById(x, home.id)?.count ?? 0) >= h0 + take)(home.count) }
      : { msg: { type: 'CreateGroup', building: e.id.ws, amount: take, name: r.name, region: REGION }, until: (x) => x.groups.some((y) => !ids.has(y.id) && y.building === e.id.ws && y.count >= take) };
    return {
      action: filled(ctx, home?.id, track(v, ctx, e.id.ws, {
        id: 'bo:split:' + g.id,
        text: 'switch spare Frame Timber to furniture (' + why + '): move ' + take + ' Workshop(s) from group ' + g.id + ' to ' + r.name + (home ? ' (group ' + home.id + ')' : ' (new group)'),
        steps: [{ msg: { type: 'UnassignBuildings', group: g.id, amount: take }, until: (x) => (groupById(x, g.id)?.count ?? 0) <= c0 - take }, place],
      })),
    };
  }

  function rebalanceStep(v, ctx, e) {
    const al = allocOf(v, ctx, e), gaps = ctx.retailFail || (!al && valueMode(v, ctx, e)) ? null : furnGaps(v, ctx, e);
    if (!gaps) return null;
    const keys = FURN.map(([k]) => k).filter((k) => gaps[k]);
    if (!keys.some((k) => gaps[k] > 0) || !keys.some((k) => gaps[k] < 0)) return null;
    const seen = ctx.mem?.('buildout')?.get?.()?.rebal ?? {}, now = ctx.now ?? Date.now(), holdMs = Math.max(0, cfg.rebalanceHours) * HOUR;
    const ready = (k) => seen[k]?.dir === (gaps[k] > 0 ? 'under' : 'over') && now - seen[k].at >= holdMs;
    const line = keys.map((k) => e.R[k].name + ' ' + (gaps[k] > 0 ? '+' : '') + gaps[k]).join(', ');
    const under = keys.filter((k) => gaps[k] > 0 && ready(k)).sort((a, b) => gaps[b] - gaps[a]);
    const over = keys.filter((k) => gaps[k] < 0 && ready(k)).sort((a, b) => gaps[a] - gaps[b]);
    if (!under.length || !over.length) return { wait: 'rebalance: ' + line + ' (moves once held ' + cfg.rebalanceHours + ' h)' };
    const headroom = planksRoom(v, ctx, e), why = [];
    for (const to of under) {
      const r = e.R[to];
      if (floorMissing(e, r)) { why.push(r.name + ' has no floor'); continue; }
      const lack = short(v, e.kitOf(e.id.ws, r).filter((x) => !(v.bld(e.id.ws).build_items ?? []).includes(x)));
      if (lack.length) { why.push(r.name + ' kit short: ' + lack.join(', ')); continue; }
      for (const from of over) {
        if (e.wsPlanksH(r) - e.wsPlanksH(e.R[from]) > headroom + 1e-9) { why.push('planks cannot feed ' + e.R[from].name + ' -> ' + r.name); continue; }
        const g = e.groupsOf(e.id.ws, e.R[from]).filter((x) => x.count > 0 && !x.paused).sort((a, b) => modCount(a) - modCount(b) || b.count - a.count)[0];
        if (!g) continue;
        const c0 = g.count, home = homeGroup(e, e.id.ws, r), ids = new Set(v.groups.map((x) => x.id));
        const place = home
          ? { msg: { type: 'AssignBuildings', group: home.id, amount: 1 }, until: ((h0) => (x) => (groupById(x, home.id)?.count ?? 0) >= h0 + 1)(home.count) }
          : { msg: { type: 'CreateGroup', building: e.id.ws, amount: 1, name: r.name, region: REGION }, until: (x) => x.groups.some((y) => !ids.has(y.id) && y.building === e.id.ws) };
        return {
          action: track(v, ctx, e.id.ws, {
            id: 'bo:rebal:' + g.id,
            text: 'rebalance furniture to the ' + (al ? 'allocator plan' : 'board') + ' (' + line + '): move 1 Workshop from group ' + g.id + ' (' + e.R[from].name + ') to ' + r.name + (home ? ' (group ' + home.id + ')' : ' (new group)'),
            steps: [{ msg: { type: 'UnassignBuildings', group: g.id, amount: 1 }, until: (x) => (groupById(x, g.id)?.count ?? 0) <= c0 - 1 }, place],
          }),
        };
      }
    }
    return { wait: 'rebalance: ' + line + ' waits: ' + why.join('; ') };
  }

  function noteRebal(v, ctx, e) {
    const m = ctx.mem?.('buildout'), gaps = m ? furnGaps(v, ctx, e) : null;
    if (!gaps) return;
    const old = m.get().rebal ?? {}, rebal = {};
    for (const [k, g] of Object.entries(gaps)) if (g) { const dir = g > 0 ? 'under' : 'over'; rebal[k] = old[k]?.dir === dir ? old[k] : { dir, at: ctx.now }; }
    if (JSON.stringify(rebal) !== JSON.stringify(old)) m.set({ rebal });
  }

  function stepBackStep(v, ctx, e) {
    const al = allocOf(v, ctx, e);
    if (!al || ctx.retailFail) return null;
    const gap = (k) => al.byKey[k] - e.furnRun[k];
    const excess = -FURN.reduce((a, [k]) => a + gap(k), 0);
    if (!holdFor(ctx, 'stepback', excess > 0)) return excess > 0 ? { wait: 'step back: ' + excess + ' furniture Workshop(s) over the plan, moves once that holds ' + cfg.planHoldMin + ' min' } : null;
    const over = new Set(FURN.filter(([k]) => gap(k) < 0).map(([k]) => e.R[k].id));
    const src = v.groups.filter((g) => g.building === e.id.ws && g.count > 0 && !g.paused && over.has(g.recipe));
    const recent = [...(ctx.mem?.('buildout')?.get?.()?.filled ?? [])].reverse();
    const g = recent.map((id) => src.find((x) => x.id === id)).find(Boolean) ?? [...src].sort((a, b) => modCount(a) - modCount(b) || a.count - b.count)[0];
    const line = 'step back: ' + excess + ' furniture Workshop(s) over the plan (' + al.detail + ')';
    if (!g) return { wait: line + ', all in paused groups (left alone)' };
    const c0 = g.count;
    return {
      action: track(v, ctx, e.id.ws, {
        id: 'bo:stepback:' + g.id + ':' + c0,
        text: line + ': 1 Workshop from group ' + g.id + ' (' + v.C.recipes[g.recipe].name + ') to the pool, parked until the plan has a gap',
        steps: [{ msg: { type: 'UnassignBuildings', group: g.id, amount: 1 }, until: (x) => (groupById(x, g.id)?.count ?? 0) <= c0 - 1 }],
      }),
    };
  }

  function waveState(v, ctx, e) {
    const m = ctx.mem?.('buildout')?.get?.() ?? {};
    const base = m.base ?? cottonFarms(v, e), waves = Math.max(1, cfg.conversionWaves);
    const size = Math.ceil(base / waves);
    return { base, waves, size, wave: m.wave ?? 0, at: m.at ?? null, farms: cottonFarms(v, e), targetAfter: (k) => Math.max(0, base - (k + 1) * size) };
  }

  function blocksRunning(v, ctx, e) {
    const ftHeld = new Set(ctx.mem?.('buildout')?.get?.()?.ftMine ?? []);
    for (const bn of ENGINE) {
      const b = v.idB(bn);
      if (poolTake(v, ctx, e, bn) > 0 && !(bn === 'Workshop' && allocOf(v, ctx, e))) return v.bld(b).name + ' in the pool';
      const g = v.groups.find((x) => x.building === b && x.count > 0 && !ftHeld.has(x.id) && (x.paused || (x.equipped ?? x.count) < x.count));
      if (g) return 'group ' + g.id + ' (' + (g.name ?? v.bld(b).name) + ') ' + (g.paused ? 'paused' : 'equipped ' + g.equipped + '/' + g.count);
    }
    return null;
  }

  function waveGate(v, ctx, e, rule, stage, n) {
    const freed = n * (v.bld(e.id.farm).acres || 1);
    const s = nextBuildStep({ ...v, freeAcres: v.freeAcres + freed }, { ...ctx, _boEngine: e, _boNoCash: true }, rule, stage);
    if (!s.pick) return { wait: 'nothing can be built on the ' + freed + ' freed acres yet (' + s.wait + ')' };
    const bd = v.bld(s.b), blocks = Math.max(1, Math.floor(freed / (bd.acres || 1)));
    const ahead = Math.max(1, Math.min(blocks, cfg.waveCashAhead));
    const lack = short(v, e.kitOf(s.b, s.pick.r), ahead);
    if (lack.length) return { wait: 'kit short for ' + ahead + ' x ' + s.pick.label + ': ' + lack.join(', ') };
    let cost = 0;
    for (let i = 0; i < ahead; i++) cost += core.planner.price(bd.cost, v.ownedAll(s.pick.bn), i);
    const bill = cp._billNeed(v, (bd.draws?.power ?? 0) * ahead), floor = ctx.floorCents ?? 0;
    if (v.money - cost < floor + bill) return { wait: 'cash ' + usd(v.money) + ' < ' + usd(cost + floor + bill) + ' for ' + ahead + ' x ' + s.pick.label + ' + bill floor + money floor', need: cost + floor + bill };
    return { ok: true, need: cost + floor + bill };
  }

  function waveStep(v, ctx, e, tg, rule, stage) {
    const w = waveState(v, ctx, e);
    const status = 'wave ' + Math.min(w.wave, w.waves) + '/' + w.waves + ', ' + w.farms + ' cotton Farms';
    const ownFarms = e.ownPool(e.id.farm);
    if (ownFarms > 0 && !ctx.boCdBusy) {
      const p0 = v.pool[e.id.farm] ?? 0;
      return {
        status,
        action: {
          id: 'bo:demolish',
          text: 'Farm conversion: demolish ' + ownFarms + ' Farm(s) left in the pool',
          steps: [{ msg: { type: 'DemolishBuilding', building: e.id.farm, amount: ownFarms, region: REGION }, until: (x) => (x.pool[e.id.farm] ?? 0) <= p0 - ownFarms }],
        },
      };
    }
    if (!w.farms) return { status: 'conversion done (0 cotton Farms)' };
    if (w.wave >= w.waves) return { status, wait: 'conversion: all ' + w.waves + ' waves done, ' + w.farms + ' Farms left' };
    if (ctx.retailOk === false) return { status, wait: 'retail checkpoint failed: remaining Farms stay on Cotton' };
    const cot = v.idI('Cotton'), eater = v.groups.find((g) => g.count > 0 && (v.C.recipes[g.recipe]?.inputs ?? []).some((i) => i.item === cot));
    if (eater) return { status, wait: 'conversion: group ' + eater.id + ' (' + (eater.name ?? v.C.recipes[eater.recipe].name) + ') eats Cotton: Farms stay' };
    if (ctx.boCdBusy) return { status, wait: 'conversion: CD Farm is running' };
    if (!ctx.boMemOk || ctx.mem?.('buildout')?.get?.()?.base == null) return { status, wait: 'conversion: wave memory not saved (browser storage), no wave' };
    if (w.wave > 0 && w.at != null && ctx.now - w.at < cfg.waveGapHours * HOUR) return { status, wait: 'conversion: next wave in ' + ((cfg.waveGapHours * HOUR - (ctx.now - w.at)) / 60000).toFixed(0) + ' min' };
    if (w.wave > 0) {
      const busy = blocksRunning(v, ctx, e);
      if (busy) return { status, wait: 'conversion: last wave not running yet: ' + busy };
      const left = v.freeAcres - cfg.bufferAcres;
      const need = rule && (rule.need.camps || rule.need.sawmills || rule.need.workshops);
      if (need && left > cfg.waveSlackAcres) return { status, wait: 'conversion: ' + left + ' acres of the last wave not built yet' };
    }
    const g = homeGroup(e, e.id.farm, e.R.cotton);
    const n = Math.min(g.count, w.farms - w.targetAfter(w.wave));
    if (n <= 0) return { status };
    const gate = waveGate(v, ctx, e, rule, stage, n);
    if (!gate.ok) return { status, wait: 'conversion: wave ' + (w.wave + 1) + ' waits: ' + gate.wait };
    const c0 = g.count, o0 = v.owned('Farm');
    return {
      status,
      action: {
        id: 'bo:wave:' + w.wave,
        text: 'Farm conversion wave ' + (w.wave + 1) + '/' + w.waves + ': unassign and demolish ' + n + ' Farms',
        hold: true,
        steps: [
          { msg: { type: 'UnassignBuildings', group: g.id, amount: n }, until: (x) => (groupById(x, g.id)?.count ?? 0) <= c0 - n },
          { msg: { type: 'DemolishBuilding', building: e.id.farm, amount: n, region: REGION }, until: (x) => x.owned('Farm') <= o0 - n },
        ],
      },
    };
  }

  function convertStep(v, ctx, e, tg, rule, stage, start) {
    const m = ctx.mem?.('buildout'), mm = m?.get?.() ?? {}, cv = mm.conv ?? null;
    const mf = () => ctx.mem('buildout');
    const cb = e.id.camp, sb = e.id.saw, campA = v.bld(cb).acres || 1, sawA = v.bld(sb).acres || 1;
    const demolishing = (b) => (v.st.construction?.demolitions ?? []).filter((x) => x.building === b && (x.region ?? REGION) === REGION).reduce((a, x) => a + x.count, 0);
    if (cv) {
      const name = v.bld(cv.b).name, wantA = cv.camps * campA + cv.saws * sawA;
      if ((ctx.now ?? Date.now()) - (cv.at ?? 0) > HOUR) { m.set({ conv: null }); return { status: 'conversion dropped after 1 h (the build-out buys what is missing): ' + cv.text }; }
      const dq = demolishing(cv.b);
      if (dq > 0 && v.freeAcres < wantA) return { status: cv.text, wait: 'conversion: ' + dq + ' ' + name + ' demolition(s) left before the chain is bought' };
      const pooled = Math.min(cv.n, Math.max(0, (v.pool[cv.b] ?? 0) - (cv.p0 ?? Infinity)));
      if (!cv.demolished && pooled > 0) {
        const p1 = v.pool[cv.b] ?? 0;
        return {
          status: cv.text,
          action: {
            id: 'bo:convert:demolish:' + cv.b,
            text: 'conversion: demolish the ' + pooled + ' ' + name + ' it left in the pool',
            hold: true,
            steps: [{ msg: { type: 'DemolishBuilding', building: cv.b, amount: pooled, region: REGION }, until: (x) => { const ok = (x.pool[cv.b] ?? 0) <= p1 - pooled; if (ok) { const h = mf(); h.set({ conv: { ...h.get().conv, demolished: true } }); } return ok; } }],
          },
        };
      }
      const sent = cv.sent ?? {}, steps = [];
      const left = (sent[cb] ? 0 : cv.camps * campA) + (sent[sb] ? 0 : cv.saws * sawA), f = left > 0 ? Math.min(1, Math.max(0, v.freeAcres) / left) : 0;
      for (const [b, n, bn] of [[cb, cv.camps, 'Lumber Camp'], [sb, cv.saws, 'Sawmill']]) {
        const k = Math.floor(n * f + 1e-9);
        if (sent[b] || k <= 0) continue;
        const o0 = v.ownedAll(bn);
        let marked = false;
        steps.push({
          msg: { type: 'BuyBuilding', building: b, amount: k, region: REGION },
          until: (x) => {
            const h = mf();
            if (!marked) { marked = true; const c = h.get().conv; if (c) h.set({ conv: { ...c, sent: { ...(c.sent ?? {}), [b]: true } } }); }
            const ok = x.ownedAll(bn) >= o0 + k;
            if (ok) { const pm = { ...(h.get().poolMine ?? {}) }; pm[b] = (pm[b] ?? 0) + k; h.set({ poolMine: pm }); }
            return ok;
          },
        });
      }
      if (!steps.length) { m.set({ conv: null, convDone: (mm.convDone ?? 0) + 1 }); return { status: 'conversion done: ' + cv.text }; }
      return { status: cv.text, action: { id: 'bo:convert:buy:' + cv.b, text: 'conversion: buy ' + steps.map((s) => s.msg.amount + ' ' + v.bld(s.msg.building).name).join(' + ') + ' on the freed acres', hold: true, steps } };
    }
    const al = tg?.al;
    if (!start || !tg?.chain || !al?.bestWs || !al.valueAt || ctx.retailFail) return null;
    if (v.groups.some((g) => (g.building === cb || g.building === sb) && g.process != null)) return { status: 'no conversion: a Camp / Sawmill group runs a Lab process' };
    const cGap = Math.max(0, tg.chain.camps - e.camps), sGap = Math.max(0, tg.chain.sawmills - e.saws);
    const coming = core.planner.queued({ st: v.st, catalog: v.catalog, region: REGION }).demolishAcres;
    const free = Math.max(0, v.freeAcres + coming - cfg.bufferAcres), need = cGap * campA + sGap * sawA - free;
    if (!sGap || need <= 0) return al.burn && al.extra > 0 && tg.chain.sawmillsNoStock > e.saws ? { status: 'no conversion while the Planks stock above the reserve feeds the Workshops (' + Math.round(v.has('Planks')) + ' in stock, burned at +' + Math.round(al.extra) + '/h)' } : null;
    const acreCap = core.hq?.acreCap?.(v.st, 0, v.catalog) ?? ACRE_CAP;
    if (v.acresOwned < Math.min(rule?.lastAcre ?? acreCap, acreCap)) return null;
    if (!(ctx.deals ?? []).length) return { status: 'no conversion: market rows not loaded (an output is only valued by its bid)' };
    const nb = nextBuildStep(v, { ...ctx, _boEngine: e, _boTargets: tg }, rule, stage);
    if (nb.pick || nb.saving) return null;
    const rt = chainRates(e), wpp = amt(e.R.planks.inputs, e.woodId) / (e.R.planks.outputs[0]?.amount || 1), bw = al.bestWs;
    const chainAcreH = bw.cents / ((v.bld(e.id.ws).acres || 2) + bw.planksH / rt.smPlanksH * sawA + bw.planksH * wpp / rt.campWoodH * campA);
    const used = new Set(), C = v.C;
    for (const g of Object.values(v.st.groups ?? {})) if (g.count > 0) for (const i of (v.st.recipes?.[g.recipe] ?? C.recipes[g.recipe])?.inputs ?? []) used.add(i.item);
    for (const r of Object.values(e.R)) for (const i of r?.inputs ?? []) used.add(i.item);
    for (const p of Object.values(v.N.pieces ?? {})) for (const x of p.materials ?? []) used.add(x.item);
    for (const bd of Object.values(C.buildings)) {
      for (const x of bd.build_items ?? []) used.add(x.item);
      if (v.unlocked(bd.name)) for (const x of bd.default_kit ?? []) used.add(x.item);
    }
    for (const l of Object.values(v.st.layouts ?? {})) for (const x of l?.bom ?? []) used.add(x.item);
    for (const x of Object.values(v.st.mfg_research ?? {})) if (x?.product != null) used.add(x.product);
    for (const x of ctx.mods?.labRunner?.cfg?.list ?? []) used.add(x.product);
    for (const [n] of cp._cadence?.TARGETS ?? []) used.add(v.idI(n));
    for (const [i, k] of Object.entries(ctx.reserveItems ?? {})) if (k > 0) used.add(+i);
    const protect = new Set([].concat(cfg.convertProtect ?? []).map(String)), units = ctx.boFarmUnits ?? {};
    const skipB = new Set([cb, sb, e.id.ws, e.id.farm, v.idB('Retail Store'), v.idB('Manufacturing Lab')]);
    const sellByItem = new Map();
    for (const d of ctx.deals ?? []) {
      if (d.side !== 'Sell' || (d.region ?? REGION) !== REGION || !(d.amount > 0)) continue;
      let arr = sellByItem.get(d.item);
      if (!arr) sellByItem.set(d.item, arr = []);
      arr.push({ price: d.price / d.amount, amount: d.amount });
    }
    for (const arr of sellByItem.values()) if (arr.length > 1) arr.sort((x, y) => y.price - x.price);
    const bidAtDepth = (item, have) => {
      const lots = sellByItem.get(item);
      if (!lots) return 0;
      let left = Math.max(0, have);
      for (const l of lots) { if (left < l.amount) return l.price; left -= l.amount; }
      return 0;
    };
    const cands = [];
    for (const g of v.groups) {
      const r = v.st.recipes?.[g.process ?? g.recipe] ?? C.recipes[g.recipe], out = r?.outputs?.[0], it = C.items[out?.item];
      if (!(g.count > 0) || g.paused || !r || !out || !it || (r.inputs ?? []).length || skipB.has(g.building) || (units[g.building] ?? 0) > 0 || protect.has(String(g.id)) || (g.name && protect.has(g.name))) continue;
      if ((r.outputs ?? []).some((o) => used.has(o.item)) || it.intangible || GLOBAL_ITEMS.includes(it.name) || cp.ENGINE_ITEMS.includes(it.name) || demolishing(g.building) > 0) continue;
      const bid = bidAtDepth(out.item, v.st.stock?.[REGION]?.[out.item] ?? 0);
      if (!(bid > 0)) continue;
      const perH = g.count * out.amount * P.runsH(r, v.st.layouts?.[g.process ?? g.recipe]?.fx?.rate ?? 1) * bid, acres = g.count * (v.bld(g.building).acres || 1);
      if (perH / acres < chainAcreH) cands.push({ g, r, item: it.name, perH, acreH: perH / acres });
    }
    cands.sort((a, b) => a.acreH - b.acreH);
    const why = [];
    const kitCents = (list) => list.reduce((a, x) => a + x.amount * (C.items[x.item]?.base_value ?? 0), 0);
    for (const c of cands) {
      const bA = v.bld(c.g.building).acres || 1, n = Math.min(c.g.count, Math.ceil(need / bA - 1e-9)), A = n * bA + free;
      const s = Math.max(0, Math.min(sGap, Math.floor((e.woodSupply - e.woodDemand + A / campA * rt.campWoodH) / (e.woodPerSaw + sawA / campA * rt.campWoodH) + 1e-9)));
      const k = Math.max(0, Math.min(Math.floor((A - s * sawA) / campA + 1e-9), Math.ceil((e.woodDemand + s * e.woodPerSaw - e.woodSupply) / rt.campWoodH - 1e-9)));
      if (!s) continue;
      let cost = k * kitCents(e.kitOf(cb, e.R.wood)) + s * kitCents(e.kitOf(sb, e.R.planks));
      for (let i = 0; i < k; i++) cost += core.planner.price(v.bld(cb).cost, v.ownedAll('Lumber Camp'), i);
      for (let i = 0; i < s; i++) cost += core.planner.price(v.bld(sb).cost, v.ownedAll('Sawmill'), i);
      const refund = n * Math.floor((v.bld(c.g.building).cost ?? 0) / 2), groupH = c.perH * n / c.g.count;
      const gain = (al.valueAt(s * rt.smPlanksH) - al.valueAt(0)) * 100 - groupH;
      const pb = gain > 0 ? (cost - refund) / gain : Infinity;
      const text = 'Convert ' + n + ' ' + v.bld(c.g.building).name + ' (' + c.item + ', ' + usd(groupH) + '/h) to ' + k + ' Lumber Camps + ' + s + ' Sawmills: +' + usd(Math.max(0, gain)) + '/h, payback ' + (Number.isFinite(pb) ? pb.toFixed(1) : 'never') + ' h';
      if (pb > cfg.convertPaybackH) { why.push(text + ' > ' + cfg.convertPaybackH + ' h'); continue; }
      const lack = [...short(v, e.kitOf(cb, e.R.wood), k), ...short(v, [...e.kitOf(sb, e.R.planks), { item: e.woodId, amount: (e.saws + s) * cfg.woodRunsPerSawmill * amt(e.R.planks.inputs, e.woodId) / s }], s)];
      if (lack.length) return { status: text, wait: 'conversion waits: kit / wood short: ' + lack.join(', ') };
      const floor = ctx.floorCents ?? 0, bill = cp._billNeed(v, 0);
      if (v.money - cost < floor + bill) return { status: text, wait: 'conversion waits: cash ' + usd(v.money) + ' < ' + usd(cost + floor + bill) + ' (chain + money floor + bills)' };
      if (!ctx.boMemOk || !m) return { status: text, wait: 'conversion: memory not saved (browser storage), no demolition' };
      if (!cfg.convertConfirmed) {
        const key = c.g.id + ':' + n + ':' + k + ':' + s, o = mm.convOffer ?? {}, now = ctx.now ?? Date.now();
        if (ctx.live && (o.key !== key || now - (o.at ?? 0) >= HOUR)) {
          m.set({ convOffer: { key, at: now } });
          try { core.toast?.(text + ' (Core plan, first conversion)', { kind: 'info', action: { label: 'Confirm', run: () => cp.importCfg({ convertConfirmed: true }) } }); } catch (err) { console.error(err); }
        }
        return { status: text + ': waits for your Confirm', wait: 'conversion offer: ' + text + ' -- Confirm on the toast, or corePlan.importCfg({ convertConfirmed: true })' };
      }
      const g = c.g, c0 = g.count, p0 = v.pool[g.building] ?? 0, conv = { g: g.id, b: g.building, n, p0, camps: k, saws: s, text, at: ctx.now ?? Date.now() };
      return {
        status: text,
        action: {
          id: 'bo:convert:' + g.id + ':' + c0,
          text: 'conversion: ' + text + ': unassign and demolish ' + n + ' ' + v.bld(g.building).name,
          hold: true,
          steps: [
            { msg: { type: 'UnassignBuildings', group: g.id, amount: n }, until: (x) => { const ok = (groupById(x, g.id)?.count ?? 0) <= c0 - n; if (ok) { const h = mf(); if (!h.get().conv) h.set({ conv }); } return ok; } },
            { msg: { type: 'DemolishBuilding', building: g.building, amount: n, region: REGION }, until: (x) => { const ok = (x.pool[g.building] ?? 0) <= p0; if (ok) { const h = mf(); h.set({ conv: { ...(h.get().conv ?? conv), demolished: true } }); } return ok; } },
          ],
        },
      };
    }
    return why.length ? { status: 'no conversion: ' + why.join('; ') } : null;
  }

  function nextBuildStep(v, ctx, rule, stage) {
    const e = ctx._boEngine ?? engine(v, ctx);
    if (e.missing) return { wait: 'catalog lacks ' + e.missing.join(', ') };
    if (!rule) return { wait: 'land rule unavailable' };
    const tg = ctx._boTargets ?? targets(v, ctx, rule, e);
    const gap = { camp: tg.camps - e.camps, saw: tg.sawmills - e.saws };
    const nx = nextWorkshopRecipe(e, tg);
    const wsWhy = (r) => 'Workshop (' + r.name + ')';
    let pick = null, held = [], planksHolds = 0, planksNeed = 0;
    if (tg.bench > e.benchNow) {
      const label = 'Workshop (' + e.R.bench.name + ')', why = benchHeld(v, e, tg);
      if (why) { held.push(label + ': ' + why); if (why.startsWith('planks ')) { planksHolds++; planksNeed = Math.max(planksNeed, e.planksDemand + e.benchPlanksH); } }
      else pick = { bn: 'Workshop', r: e.R.bench, label };
    }
    if (!pick && nx && e.sum(movableFt(ctx, e)) > tg.ft) held.push('Workshop: switch the spare Frame Timber Workshops first');
    else if (!pick && nx && poolTake(v, ctx, e, 'Workshop') > 0) held.push('Workshop: the ' + poolTake(v, ctx, e, 'Workshop') + ' in the pool go first');
    else if (!pick && nx) {
      const extra = e.wsPlanksH(nx.r);
      const covered = e.planksSupply >= e.planksDemand + extra;
      if (floorMissing(e, nx.r)) held.push(wsWhy(nx.r) + ': manual: apply the v1 floor for ' + nx.r.name);
      else if (!covered) { held.push(wsWhy(nx.r) + ': planks ' + Math.round(e.planksSupply) + '/h cannot feed ' + Math.round(e.planksDemand + extra) + '/h'); planksHolds++; planksNeed = Math.max(planksNeed, e.planksDemand + extra); }
      else pick = { bn: 'Workshop', r: nx.r, label: wsWhy(nx.r) };
    }
    if (!pick && gap.saw > 0) {
      const woodShort = e.woodSupply < e.woodDemand + e.woodPerSaw;
      if (woodShort && gap.camp > 0) pick = { bn: 'Lumber Camp', r: e.R.wood, label: 'Lumber Camp (Wood ' + Math.round(e.woodSupply) + '/h short of Sawmills)' };
      else pick = { bn: 'Sawmill', r: e.R.planks, label: 'Sawmill' };
    }
    if (!pick && gap.camp > 0) pick = { bn: 'Lumber Camp', r: e.R.wood, label: 'Lumber Camp' };
    if (!pick && held.length && planksHolds === held.length) {
      const m = core.coreMath.engineModel(v.C), cap = Math.min(tg.sawmills * m.smPlanksH, tg.camps * m.campWoodH / m.woodPerPlank);
      if (cap < planksNeed) return { closed: true, wait: held.join('; ') + ' (the targets, ' + tg.camps + ' Camps / ' + tg.sawmills + ' Sawmills, make ' + Math.round(cap) + '/h: closed)' };
    }
    if (!pick) return { wait: held.length ? held.join('; ') : 'build-out at target (' + e.camps + ' Camps, ' + e.saws + ' Sawmills, ' + e.workshops + ' Workshops)', done: !held.length };
    const b = v.idB(pick.bn), bd = v.bld(b);
    const why = 'next ' + pick.label;
    const acres = stage === 'B' ? Math.max(0, bd.acres - Math.max(0, v.freeAcres - cfg.bufferAcres)) : Math.max(0, cfg.bufferAcres + bd.acres - v.freeAcres);
    let landCents = 0;
    if (acres > 0) {
      const acreCap = core.hq?.acreCap?.(v.st, 0, v.catalog) ?? ACRE_CAP;
      if (stage === 'B') {
        const last = cp._acrePriceCents(v.landBought + acres - 1), pb = (last / 100 + BLOCK_SHARE) / blockHourly(ctx, e);
        if (pb > cfg.landPaybackAB) return { closed: true, wait: why + ': acre #' + (v.acresOwned + acres) + ' ' + usd(last) + ' + block ' + usd(BLOCK_SHARE * 100) + ' pays back in ' + pb.toFixed(1) + ' h > ' + cfg.landPaybackAB + ' h (Stage A-B rule closed)' };
        if (v.acresOwned + acres > acreCap) return { closed: true, wait: why + ': no free acre and Heartland is at its cap (' + acreCap + ' acres)' };
      } else {
        if (stage !== 'C' && stage !== 'D') return { wait: why + ': no free acre (stage ' + stage + ' builds on free land only, ' + v.freeAcres + ' free, buffer ' + cfg.bufferAcres + ')' };
        if (v.acresOwned + acres > Math.min(rule.lastAcre, acreCap)) return { closed: true, wait: why + ': no free acre and the land rule closes at #' + Math.min(rule.lastAcre, acreCap) };
        const capC = acreCapCents(v), lastC = cp._acrePriceCents(v.landBought + acres - 1);
        if (lastC > capC) return { closed: true, wait: why + ': acre #' + (v.acresOwned + acres) + ' ' + usd(lastC) + ' is dearer than a region acre (' + usd(capC) + ', cfg.heartlandLandCap)' };
      }
      for (let i = 0; i < acres; i++) landCents += cp._acrePriceCents(v.landBought + i);
    }
    const lack = short(v, e.kitOf(b, pick.r));
    if (lack.length) return { wait: why + ': kit short: ' + lack.join(', ') };
    if (pick.bn === 'Sawmill') {
      const need = (e.saws + 1) * cfg.woodRunsPerSawmill * amt(e.R.planks.inputs, e.woodId);
      if (v.has('Wood') < need) return { wait: why + ': wood gate: Wood ' + Math.floor(v.has('Wood')) + ' < ' + need + ' (Sawmills x ' + cfg.woodRunsPerSawmill + ' runs)' };
    }
    const price = core.planner.price(bd.cost, v.ownedAll(pick.bn), 0), cost = price + landCents;
    const mw = bd.draws?.power ?? 0, bill = cp._billNeed(v, mw), floor = ctx.floorCents ?? 0;
    if (ctx._boNoCash) return { pick, b, acres, cost, landCents, price, why };
    if (v.money - cost < bill) return { saving: pick.label, wait: why + ': bill floor: cash ' + usd(v.money) + ' - ' + usd(cost) + ' < ' + usd(bill) + ' (' + mw + ' new MW x $20 + 2 h of bills)' };
    if (v.money - cost < floor + bill) return { saving: pick.label, wait: why + ': money floor: needs ' + usd(floor + bill + cost - v.money) + ' more above the floor ' + usd(floor) };
    if (pick.bn === 'Workshop' && homeGroup(e, b, pick.r)?.work?.length && mw > 0 && powerFor(v, ctx, mw) < mw) return { wait: why + ': waits for ' + mw + ' MW free power (asked Auto utilities)' };
    return { pick, b, acres, cost, landCents, price, why };
  }

  function buyAction(v, e, s) {
    const { b, pick, acres } = s;
    const g = homeGroup(e, b, pick.r), steps = cp._buySteps(v, b, acres, g, pick.r.name);
    const text = 'build-out: buy ' + (acres ? acres + ' acre(s) #' + (v.acresOwned + 1) + ' ' + usd(s.landCents) + ' + ' : '') + pick.label + ' ' + usd(s.price) + (g ? ' into group ' + g.id : ' (new group)');
    return { id: 'bo:buy:' + pick.bn + ':' + v.owned(pick.bn), text, steps, hold: true };
  }

  return {
    track, tidy, kilnStep, ftStep, floorStep, noteBlocked, switchStep,
    rebalanceStep, noteRebal, stepBackStep, waveState, waveGate, waveStep, convertStep,
    nextBuildStep, buyAction,
  };
}
