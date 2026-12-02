import { REGION, TPS, TICKS_H, RATES, Q0, usd, pct, num, sameSet } from './facts.js';

export function createRetailBoard(cp, core, F) {
  const { MAX_SHELVES, STORE, GROUP_NAME, WORKSHOP, FT, FT_GROUP, cfg, demandEvent, facts, qRank, rivalOk, needOf, shelfPick, billsOf } = F;
  const P = core?.planner;

  function salesOver(samples, ids) {
    let sold = 0, model = 0;
    const by = {};
    for (const id of ids) by[id] = { sold: 0, model: 0, made: 0, ticks: 0 };
    for (let k = 1; k < samples.length; k++) {
      const a = samples[k - 1], b = samples[k], ticks = (b.t - a.t) / 1000 * TPS;
      for (const id of ids) {
        const ga = a.g[id], gb = b.g[id];
        if (!ga || !gb) continue;
        const made = ga.out * ticks;
        const s = Math.max(0, made - (gb.s - ga.s));
        const m = Math.min(ga.a / 240 * (a.share ?? 1) * ticks, made + Math.max(0, ga.s));
        by[id].sold += s; by[id].model += m; by[id].made += made; by[id].ticks += ticks; sold += s; model += m;
      }
    }
    return { sold, model, by };
  }

  function rowsOf(samples, mem, c, now, e1 = false, base = null, live = null, demandOn = false) {
    const s0 = samples[0], sN = samples[samples.length - 1], ids = Object.keys(s0?.g ?? {});
    const out = [];
    let worst = 0, worstName = '', grew = 0;
    for (const id of ids) {
      const a0 = base?.[id] ?? s0.g[id].a;
      for (const s of samples) {
        const d = a0 && s.g[id] ? 1 - s.g[id].a / a0 : 0;
        if (d > worst) { worst = d; worstName = s0.g[id].n; }
        if (-d > grew) grew = -d;
      }
    }
    const held0 = ids.reduce((a, id) => a + (s0.g[id].h ?? 0), 0), heldN = ids.reduce((a, id) => a + (sN.g[id]?.h ?? 0), 0);
    const steady = worst <= c.retailAppetiteTol / 100;
    out.push({ id: 'appetite', ok: samples.length < 2 || (!steady && demandOn) ? null : steady, why: 'max fall ' + pct(worst) + (worstName ? ' (' + worstName + ')' : '') + ', limit ' + c.retailAppetiteTol + '%' + (grew > 0 ? ', demand grew ' + pct(grew) : '') + (!steady && demandOn ? ' (a demand world event runs: unknown)' : '') + '; held ' + held0 + ' -> ' + heldN });

    const sv = salesOver(samples, ids);
    const per = ids.filter((id) => sv.by[id].model > 0).map((id) => ({ n: s0.g[id].n, ...sv.by[id], x: sv.by[id].sold / sv.by[id].model })).sort((a, b) => a.x - b.x);
    const w = per[0];
    out.push({
      id: 'sales',
      ok: per.length ? per.every((p) => p.x >= c.retailSamplePassPct / 100) : null,
      why: (w ? 'worst ' + w.n + ' sold ' + Math.round(w.sold) + ' of model ' + Math.round(w.model) + ' (' + pct(w.x) + ')' : 'no model yet') + ', all goods ' + Math.round(sv.sold) + ' of ' + Math.round(sv.model) + ', pass ' + c.retailSamplePassPct + '%',
    });

    let pw = 0, pName = '', bad = false;
    for (const s of samples) for (const id of ids) {
      const x = s.g[id], want = live?.[id] ?? sN.g[id]?.p;
      if (!x) continue;
      if (!(x.p > 0) || !(want > 0)) { bad = true; continue; }
      const d = Math.abs(x.p / want - 1);
      if (d > pw || !pName) { pw = d; pName = x.n + ' ' + (want / 10000 * Q0).toFixed(2) + 'x base'; }
    }
    out.push({ id: 'price', ok: bad || !pName ? null : true, why: bad ? 'a shelf row has no board price' : 'live board: ' + (pName || '-') + (pw > 0 ? ', board moved up to ' + pct(pw) + ' during the run' : '') });

    const rival = samples.some((s) => num(s.share) && s.share < 1);
    const rated = samples.filter((s) => num(s.r));
    const dl = mem.shelvedAt + c.retailRatingMin * 60000;
    const hit = rated.find((s) => s.r >= c.retailRating && s.t <= dl + c.retailSampleMin * 60000);
    const rate = rated.length >= 2 ? (rated[rated.length - 1].r - rated[0].r) / ((rated[rated.length - 1].t - rated[0].t) / 1000 * TPS) : null;
    const okR = !rival ? (samples.length ? true : null) : !rated.length ? null : e1 ? rated.every((s) => s.r >= c.retailRating) : hit ? true : now > dl + c.retailSampleMin * 60000 ? false : null;
    const ratingTxt = rated.length ? 'rating ' + rated[rated.length - 1].r + (rate != null ? ', ' + rate.toFixed(2) + ' per tick' : '') : 'no rating in st.retail_ratings';
    out.push({
      id: 'rating',
      ok: okR,
      why: !rival ? ratingTxt + '; no rival store on the board, so the rating is not checked (share 100%)'
        : ratingTxt + ', needs ' + c.retailRating + ' within ' + c.retailRatingMin + ' min (a rival store is on the board)' + (hit ? ' (reached at ' + Math.round((hit.t - mem.shelvedAt) / 60000) + ' min)' : ''),
    });
    return { rows: out, sales: sv };
  }

  function liveSales(win, ids, mid = Infinity) {
    const by = Object.fromEntries(ids.map((id) => [id, { sold: 0, made: 0, grew: 0, ticks: 0, h: [null, null] }]));
    let n = 0;
    for (let k = 1; k < win.length; k++) {
      const sv = salesOver([win[k - 1], win[k]], ids);
      if (!(sv.sold > 0)) continue;
      n++;
      for (const id of ids) {
        const a = win[k - 1].g[id], b = win[k].g[id], x = sv.by[id];
        if (!a || !b) continue;
        by[id].sold += x.sold; by[id].made += x.made; by[id].ticks += x.ticks; by[id].grew += b.s - a.s;
        const j = win[k].t <= mid ? 0 : 1; by[id].h[j] = (by[id].h[j] ?? 0) + b.s - a.s;
      }
    }
    return n ? by : null;
  }

  function capOf(samples, blockH, c = cfg()) {
    const sN = samples[samples.length - 1], ids = Object.keys(sN.g), from = sN.t - c.capStockHours * 3600000;
    const w = samples.filter((s) => s.t >= from);
    if (w.length < 2 || w[0].t > from + c.retailSampleMin * 60000) return null;
    const sv = liveSales(w, ids, from + c.capStockHours * 1800000);
    if (!sv) return null;
    const rv = liveSales(samples.filter((s) => s.t >= sN.t - 3600000), ids) ?? sv;
    let blocks = 0;
    const by = {}, why = [];
    for (const id of ids) {
      const x = sv[id], grew = x.grew;
      if (!w[0].g[id] || !(x.made > 0)) continue;
      if (!(grew > 0) || x.h.some((g) => g != null && !(g > 0)) || x.sold >= x.made * c.retailSamplePassPct / 100) continue;
      const r = rv[id], soldH = r.ticks ? r.sold / r.ticks * TICKS_H : 0, bh = blockH[id] || 0;
      if (!(soldH > 0) || !(bh > 0)) continue;
      const b = soldH / bh;
      by[sN.g[id].n] = +b.toFixed(2); blocks += b;
      why.push(sN.g[id].n + ' stock +' + Math.round(grew) + ' in ' + c.capStockHours + ' h, sold ' + Math.round(x.sold) + ' of ' + Math.round(x.made) + ' made');
    }
    return why.length ? { cap: Math.floor(blocks), by, why: why.join(', ') } : null;
  }

  function shapeOf(samples) {
    const tot = (s) => Object.values(s.g).reduce((a, x) => a + x.a, 0);
    const last = samples.slice(-3).map(tot), mean = last.reduce((a, b) => a + b, 0) / last.length;
    return last.every((x) => Math.abs(x / mean - 1) <= 0.05) ? 'saturating' : 'decaying';
  }

  const appetites = (smp) => Object.fromEntries(Object.entries(smp.g).map(([id, x]) => [id, x.a]));
  const SCHEMA = 2, RESET = { shelvedAt: null, samples: [], decision: null, prevDecision: null, streakStart: null, e1Base: null, e1: false };

  const workshopGroups = (v, wsB) => v.groups.filter((g) => g.building === wsB);

  function failAction(v, f, d) {
    const wsB = v.idB(WORKSHOP), ftR = v.idR(FT);
    if (wsB == null || ftR == null) return { wait: 'retail fail path: name not in the catalog: ' + (wsB == null ? WORKSHOP : FT) };
    const wg = workshopGroups(v, wsB);
    const unnamed = wg.find((g) => g.name === FT_GROUP && g.recipe == null);
    if (unnamed) {
      return {
        action: {
          id: 'retail:ft:recipe:' + unnamed.id,
          text: 'retail fail: group "' + FT_GROUP + '" on Frame Timber',
          hold: true,
          steps: [{ msg: { type: 'SetRecipe', group: unnamed.id, recipe: ftR }, until: (x) => x.groups.find((g) => g.id === unnamed.id)?.recipe === ftR }],
        },
      };
    }
    const pooled = v.pool[wsB] ?? 0;
    if (pooled > 0) {
      const ft = wg.filter((g) => g.recipe === ftR).sort((a, b) => b.count - a.count)[0];
      if (ft) {
        const c0 = ft.count;
        return {
          action: {
            id: 'retail:ft:assign:' + ft.id + ':' + c0,
            text: 'retail fail: ' + pooled + ' idle Workshop(s) to Frame Timber (group ' + ft.id + ')',
            hold: true,
            steps: [{ msg: { type: 'AssignBuildings', group: ft.id, amount: pooled }, until: (x) => (x.groups.find((g) => g.id === ft.id)?.count ?? 0) >= c0 + pooled }],
          },
        };
      }
      return {
        action: {
          id: 'retail:ft:create',
          text: 'retail fail: new group "' + FT_GROUP + '" with ' + pooled + ' idle Workshop(s)',
          hold: true,
          steps: [{ msg: { type: 'CreateGroup', building: wsB, amount: pooled, name: FT_GROUP, region: REGION }, until: (x) => x.groups.some((g) => g.building === wsB && g.name === FT_GROUP) }],
        },
      };
    }
    for (const g of f.goods) {
      if (!(g.name in (d.capBy ?? {}))) continue;
      const on = wg.filter((x) => x.recipe === g.rid && x.count > 0);
      const blocks = on.reduce((a, x) => a + x.count, 0), keep = Math.ceil(d.capBy[g.name] - 1e-9), excess = blocks - keep;
      if (excess <= 0) continue;
      const whole = on.filter((x) => x.count <= excess).sort((a, b) => b.count - a.count)[0];
      if (whole) {
        return {
          action: {
            id: 'retail:ft:switch:' + whole.id,
            text: 'retail fail: ' + g.name + ' group ' + whole.id + ' (' + whole.count + ' Workshops) to Frame Timber, keeping ' + keep + ' on ' + g.name,
            hold: true,
            steps: [{ msg: { type: 'SetRecipe', group: whole.id, recipe: ftR }, until: (x) => x.groups.find((y) => y.id === whole.id)?.recipe === ftR }],
          },
        };
      }
      const big = [...on].sort((a, b) => b.count - a.count)[0], c0 = big.count;
      const ft = wg.filter((x) => x.recipe === ftR).sort((a, b) => b.count - a.count)[0], f0 = ft?.count ?? 0;
      const to = ft ? { msg: { type: 'AssignBuildings', group: ft.id, amount: excess }, until: (x) => (x.groups.find((y) => y.id === ft.id)?.count ?? 0) >= f0 + excess }
        : { msg: { type: 'CreateGroup', building: wsB, amount: excess, name: FT_GROUP, region: REGION }, until: (x) => x.groups.some((y) => y.building === wsB && y.name === FT_GROUP) };
      return {
        action: {
          id: 'retail:ft:cut:' + big.id + ':' + c0,
          text: 'retail fail: move ' + excess + ' Workshops off ' + g.name + ' (group ' + big.id + ') to Frame Timber, keeping ' + keep,
          hold: true,
          steps: [{ msg: { type: 'UnassignBuildings', group: big.id, amount: excess }, until: (x) => (x.groups.find((y) => y.id === big.id)?.count ?? 0) <= c0 - excess }, to],
        },
      };
    }
    return null;
  }

  function sampler(v, ctx, f) {
    const c = cfg(), m = ctx.mem('retail');
    let mem = m.get();
    if (mem.schema !== SCHEMA) mem = m.set({ schema: SCHEMA, ...(mem.decision?.ok === false || mem.prevDecision ? RESET : {}) });
    const stale = (d) => !!d && !d.ok && ctx.now - (d.at ?? 0) >= c.failTtlHours * 3600000;
    if (stale(mem.decision)) mem = m.set(RESET);
    else if (stale(mem.prevDecision)) mem = m.set({ prevDecision: null });
    if (!f.storeGroup) {
      if (f.owned > 0) { if (mem.goneSince != null) mem = m.set({ goneSince: null }); }
      else if (v.groups.length && mem.shelvedAt) {
        if (mem.goneSince == null) mem = m.set({ goneSince: ctx.now });
        else if (ctx.now - mem.goneSince >= c.retailGoneMin * 60000) mem = m.set({ ...RESET, goneSince: null });
      }
      return { mem, n: 0 };
    }
    if (mem.goneSince != null) mem = m.set({ goneSince: null });
    const d0 = mem.decision;
    if (d0 && !d0.ok && !f.badBoard && (!d0.measured || !failAction(v, f, d0))) {
      mem = m.set({ prevDecision: d0, decision: null, shelvedAt: ctx.now, samples: [], streakStart: ctx.now, e1Base: null, e1: false });
    }
    const shelf = f.storeGroup.assortment ?? [];
    if (!mem.shelvedAt) {
      if (!shelf.length || f.badBoard) return { mem, n: 0 };
      mem = m.set({ shelvedAt: ctx.now, samples: [], decision: null, streakStart: ctx.now, e1Base: null, e1: false });
    }
    const samples = mem.samples ?? [];
    const lastT = samples.length ? samples[samples.length - 1].t : -Infinity;
    if (!f.badBoard && ctx.now - lastT >= c.retailSampleMin * 60000 && shelf.length) {
      const g = {};
      for (const x of f.goods) if (shelf.includes(x.id)) g[x.id] = { n: x.name, a: x.appetite, h: x.held, p: x.boardPrice, s: x.stock, out: x.outTick };
      samples.push({ t: ctx.now, r: f.rating, share: f.share, g });
      const keep = Math.max(60, Math.ceil(c.retailE1Hours * 60 / c.retailSampleMin) + 2);
      while (samples.length > keep) samples.shift();
      mem = m.set({ samples, ...(mem.e1Base ? {} : { e1Base: appetites(samples[samples.length - 1]) }) });
    }
    const res = { mem, n: samples.length };
    if (samples.length < 1) return res;
    const live = Object.fromEntries(f.goods.map((x) => [x.id, x.boardPrice]));
    const we = ctx.worldEvents ?? core?.sock?.worldEvents ?? null;
    const ev = rowsOf(mem.decision ? samples.filter((x) => x.t >= (mem.streakStart ?? 0)) : samples, mem, c, ctx.now, !!mem.decision, mem.decision ? mem.e1Base : null, live, !!demandEvent(we, ctx.tick));
    res.rows = ev.rows;
    const blockH = Object.fromEntries(f.goods.map((x) => [x.id, x.blockH]));
    const age = ctx.now - mem.shelvedAt;
    if (!mem.decision && age >= c.retailCheckHours * 3600000) {
      const bad = ev.rows.filter((r) => r.ok === false), open = ev.rows.filter((r) => r.ok === null);
      const un = samples.length >= 2 ? capOf(samples, blockH, c) : null;
      let d = null;
      if (!bad.length && !open.length && !un) d = { ok: true, kind: 'pass', at: ctx.now };
      else if (bad.length || un || age >= c.retailMaxHours * 3600000) {
        const kind = bad.some((r) => r.id === 'appetite') ? shapeOf(samples) : bad.length ? bad.map((r) => r.id).join('+') : un ? 'unsold' : 'undecided';
        const why = [...(bad.length ? bad : un ? [] : open).map((r) => r.id + ': ' + r.why), ...(un ? ['unsold: ' + un.why] : [])].join('; ');
        d = { ok: false, kind, cap: un?.cap ?? 0, capBy: un?.by ?? {}, measured: !!un, at: ctx.now, why };
      }
      if (d) mem = m.set({ decision: d });
      res.mem = mem;
    } else if (mem.decision?.ok && samples.length >= 2) {
      const un = capOf(samples, blockH, c);
      if (un) mem = m.set({ decision: { ok: false, kind: 'unsold', cap: un.cap, capBy: un.by, measured: true, at: ctx.now, why: 'after the pass, unsold: ' + un.why }, streakStart: ctx.now, e1: false });
      res.mem = mem;
    }
    if (mem.decision) {
      const run = ev.rows.filter((r) => r.id !== 'rating' || mem.decision.ok);
      if (run.some((r) => r.ok === false)) mem = m.set({ streakStart: ctx.now, e1Base: appetites(samples[samples.length - 1]), e1: false });
      else if (ctx.now - (mem.streakStart ?? mem.shelvedAt) >= c.retailE1Hours * 3600000 && mem.decision.ok) mem = m.set({ e1: true });
      res.mem = mem;
    }
    return res;
  }

  function context(v, ctx) {
    const f = facts(v, ctx);
    ctx.retail = f;
    if (f.err) return;
    shelfPick(f, ctx, ctx.mem('retail'));
    const s = sampler(v, ctx, f);
    f.sampler = s;
    const prev = s.mem.prevDecision ?? null, d = s.mem.decision ?? prev;
    f.decision = d;
    const capD = d && !d.ok && d.measured ? d : null;
    f.capDecision = capD;
    ctx.retailOk = f.storeGroup ? (d ? d.ok : null) : null;
    ctx.retailCap = capD ? capD.cap : null;
    ctx.retailE1 = !!(f.storeGroup && s.mem.e1);
    ctx.retailDecided = !!d;
    ctx.retailFail = !!(f.storeGroup && capD);
    ctx.retailFailPath = ctx.retailFail;
  }

  function readoutOf(f) {
    if (!f || f.err) return { error: f?.err ?? 'no facts' };
    const s = f.sampler ?? {}, d = s.mem?.decision, p = s.mem?.prevDecision;
    return {
      board: f.badBoard ? 'BAD: ' + f.badBoard : 'ok', share: f.share, rating: f.rating,
      rival: f.rival ? 'a rival store is on the board: shelves only goods with ' + cfg().rivalStockHours + ' h of stock at their drain, quality goods first' : null,
      shelf: (f.chosen ?? []).map((g) => g.name + ' appetite ' + g.appetite + '/2min, ' + usd(g.unit) + ', stock ' + Math.floor(g.stock) + (g.made ? ', ' + (g.outTick * TICKS_H).toFixed(1) + '/h made' : '')),
      samples: s.n ?? 0, shelvedAt: s.mem?.shelvedAt ?? null,
      rows: (s.rows ?? []).map((r) => r.id + ' ' + (r.ok === null ? '?' : r.ok ? 'pass' : 'FAIL') + ': ' + r.why),
      decision: d ? (d.ok ? (p?.measured ? 'PASS at the capped output: the earlier cap drops (scale to the land rule)' : 'PASS (scale to the land rule)')
        : 'FAIL ' + d.kind + (d.measured ? ': cap ' + d.cap + ' furniture blocks ' + JSON.stringify(d.capBy) + ', excess Workshops to Frame Timber' : ': no unsold stock, so no cap and no Workshop moves') + ', Farms stay on Cotton (' + d.why + ')')
        : p ? (p.measured ? 're-checkpoint at the capped output: sampling (the earlier FAIL and its cap hold meanwhile)' : 're-checkpoint: sampling (the earlier FAIL had no unsold stock, so no cap; retailOk stays false meanwhile)') : f.storeGroup ? 'sampling' : 'store not built',
      prevDecision: p ? 'FAIL ' + p.kind + (p.measured ? ': cap ' + p.cap + ' furniture blocks' : ': no unsold stock, no cap') + ' (' + p.why + ')' : null,
      e1: !!s.mem?.e1,
      plan: f.alloc ? usd(f.alloc.dollarsPerHour * 100) + '/h planned, with ' + (f.alloc.storesNeeded?.[REGION] ?? 1) + ' store(s)' : null,
      binding: f.alloc ? f.alloc.binding + ': ' + f.alloc.detail : null,
      alloc: f.alloc ? f.goods.filter((g) => f.alloc.alloc[g.id] > 0).map((g) => g.name + ' ' + f.alloc.alloc[g.id] + ' Workshop(s)').join(', ') || 'none' : null,
    };
  }

  function allocPick(f, al) {
    const planned = (g) => (al.alloc[g.id] ?? 0) > 0 || al.shelves.includes(g.id);
    const shelf = f.storeGroup?.assortment ?? [];
    const byUnit = (a, b) => (f.rival && qRank(a, b)) || b.unit - a.unit;
    return [...new Set([...f.goods.filter(planned), ...(f.keep ?? f.goods.filter(f.eligible))])].filter((g) => !f.rival || rivalOk(f, g, shelf))
      .sort((a, b) => (f.rival && qRank(a, b)) || planned(b) - planned(a) || byUnit(a, b)).slice(0, f.maxShelves ?? MAX_SHELVES).sort(byUnit);
  }

  function storeGate(v, ctx, f, out) {
    const bd = v.bld(f.storeB);
    const cost = P ? P.price(bd.cost, v.ownedAll(STORE), 0) : bd.cost;
    const ifId = v.idI('Iron Frame'), late = out?.stage === 'D' || out?.stage === 'END';
    const keepOf = (i) => (i === ifId && !late ? Math.min(cfg().ifReserve ?? 0, cp._ifNeed(v, STORE)) : 0);
    const res = (i) => { const r = ctx.reserveItems?.[i]; return Number.isFinite(r) ? r : 0; };
    const lack = (bd.build_items ?? []).filter((i) => (v.st.stock?.[REGION]?.[i.item] ?? 0) - i.amount < keepOf(i.item) + res(i.item));
    if (lack.length) return { wait: 'store needs ' + lack.map((i) => i.amount + ' ' + (v.C.items[i.item]?.name ?? i.item) + (keepOf(i.item) ? ' (+' + keepOf(i.item) + ' kept for prototypes)' : '') + (res(i.item) ? ' (+' + res(i.item) + ' other modules keep)' : '')).join(', ') };
    if (v.freeAcres < bd.acres) return { wait: 'store needs ' + bd.acres + ' free acres (' + v.freeAcres + ' free)' };
    const mw = bd.draws?.power ?? 0, billFloor = mw * 2000 * (core?.powerPriceMult?.() ?? 1) + 12 * billsOf(v.st);
    const need = (ctx.floorCents ?? 0) + cost + billFloor;
    if (v.money < need) return { wait: 'store ' + usd(cost) + ' + bill floor ' + usd(billFloor) + ' (' + mw + ' MW x $20 + 2 h of bills): need ' + usd(need - v.money) + ' more above the floor' };
    return { cost };
  }

  function decideHeartland(v, ctx, out) {
    const f = ctx.retail;
    if (f?.goods && !f.badBoard && f.share != null) {
      try { f.alloc = cp._buildout?.alloc?.(v, ctx) ?? null; } catch (e) { console.error('[corePlan] retail alloc', e); f.alloc = null; }
      if (f.alloc) { f.chosen = allocPick(f, f.alloc); needOf(f, cfg()); }
    }
    const readout = readoutOf(f);
    if (!f || f.err) return { wait: f?.err ?? 'no facts (context did not run)', readout };
    if (f.badBoard) return { wait: 'RETAIL BOARD SHAPE CHANGED: ' + f.badBoard + '; not building or shelving until it is checked', readout };
    if (f.share == null) return { wait: 'RETAIL BOARD: unknown "ratings" shape, share not computed; not acting', readout };
    if (!f.unlocked && !f.storeGroup && !f.pooled && !f.emptyGroup) return { wait: 'Retail Store not unlocked', readout };
    if (!f.chosen.length && !(f.rival && f.storeGroup)) return { wait: 'no shelf good: the Corporation makes or holds none of ' + f.names.join(', '), readout };
    const want = f.chosen.map((g) => g.id);
    const storeB = f.storeB, p0 = f.pooled;
    if (!f.storeGroup && f.emptyGroup) {
      const eg = f.emptyGroup;
      if (!p0) return { wait: 'manual: empty Retail group ' + eg.id + ' and no store in the pool (assign or delete it)', readout };
      return {
        action: {
          id: 'retail:store:assign:' + eg.id,
          text: 'put the pooled Retail Store into group ' + eg.id,
          hold: true,
          steps: [{ msg: { type: 'AssignBuildings', group: eg.id, amount: 1 }, until: (x) => (x.groups.find((g) => g.id === eg.id)?.count ?? 0) >= 1 }],
        },
        readout,
      };
    }
    if (!f.storeGroup) {
      const steps = [];
      if (!p0) {
        const short = f.need.filter((x) => x.g.stock < x.need);
        if (short.length) return { wait: 'pre-store gate: ' + short.map((x) => x.g.name + ' ' + Math.floor(x.g.stock) + ' / ' + x.need).join(', ') + ' (' + cfg().stockHoursPerShelf + ' h of sales at min(demand, output))', readout };
        const sg = storeGate(v, ctx, f, out);
        if (sg.wait) return { wait: sg.wait, readout };
        steps.push({ msg: { type: 'BuyBuilding', building: storeB, amount: 1, region: REGION }, until: (x) => (x.pool[storeB] ?? 0) >= 1 || x.groups.some((g) => g.building === storeB && g.count > 0) });
      }
      steps.push({ msg: { type: 'CreateGroup', building: storeB, amount: 1, name: GROUP_NAME, region: REGION }, until: (x) => x.groups.some((g) => g.building === storeB && g.count > 0) });
      return { action: { id: 'retail:store', text: (p0 ? '' : 'build 1 Retail Store, then ') + 'group it as "' + GROUP_NAME + '"', steps, hold: true }, readout };
    }
    const g = f.storeGroup, have = g.assortment ?? [];
    if (!sameSet(have, want)) {
      return {
        action: {
          id: 'retail:shelf:' + want.join(','),
          text: 'shelves: ' + (f.chosen.map((x) => x.name).join(', ') || 'none') + (f.rival ? ' (rival mode: only goods that stay stocked)' : ''),
          steps: [{ msg: { type: 'SetAssortment', group: g.id, items: want }, until: (x) => sameSet(x.groups.find((y) => y.id === g.id)?.assortment ?? [], want) }],
        },
        readout,
      };
    }
    const d = f.capDecision;
    if (d) {
      const fa = failAction(v, f, d);
      if (fa) return { ...fa, readout };
    }
    const nStores = f.alloc?.storesNeeded?.[REGION] ?? 0, c0 = g.count;
    const into = { msg: { type: 'AssignBuildings', group: g.id, amount: 1 }, until: (x) => (x.groups.find((y) => y.id === g.id)?.count ?? 0) >= c0 + 1 };
    if (nStores > c0) {
      const line = 'store ' + (c0 + 1) + ' of ' + nStores + ' (the planned shelves sell more than ' + c0 + ' store(s) carry)';
      const au = ctx.mods?.autoUtil, mw = v.bld(storeB).draws?.power ?? 0;
      const free = au?._measure ? Math.max(0, au._measure('power', REGION, v.st, v.catalog, ctx.tick ?? 0, ctx.contracts ?? []).free ?? 0) : Infinity;
      if (free + 1e-9 < mw) { if (ctx.live) au.ask?.('power', REGION, mw, ctx.tick ?? 0); return { wait: line + ': waits for ' + mw + ' MW free power (asked Auto utilities)', readout }; }
      if (p0 > 0) return { action: { id: 'retail:store:pool:' + g.id + ':' + c0, text: 'put the pooled Retail Store into group ' + g.id + ': ' + line, hold: true, steps: [into] }, readout };
      const sg = storeGate(v, ctx, f, out);
      if (sg.wait) return { wait: line + ': ' + sg.wait, readout };
      return {
        action: {
          id: 'retail:store:more:' + c0,
          text: 'build ' + line,
          hold: true,
          steps: [{ msg: { type: 'BuyBuilding', building: storeB, amount: 1, region: REGION }, until: (x) => (x.pool[storeB] ?? 0) >= 1 || (x.groups.find((y) => y.id === g.id)?.count ?? 0) > c0 }, into],
        },
        readout,
      };
    }
    return { wait: readout.decision, readout };
  }

  function regionShelf(v, ctx) {
    const em = ctx.mem?.('expand')?.get?.() ?? {};
    for (const r of new Set([...Object.keys(em.regions ?? {}).map(Number), em.run?.r])) {
      if (!(r > 0)) continue;
      const vr = cp._view(v.st, v.catalog, [], r), f = facts(vr, ctx);
      if (f.err || f.badBoard || f.share == null || !f.storeGroup) continue;
      shelfPick(f, ctx, ctx.mem('retail:' + r));
      const want = f.chosen.map((g) => g.id), g = f.storeGroup;
      if (!want.length || sameSet(g.assortment ?? [], want)) continue;
      return {
        id: 'retail:shelf:' + r + ':' + want.join(','),
        text: 'region ' + r + ' shelves: ' + f.chosen.map((x) => x.name).join(', ') + (f.rival ? ' (rival mode)' : ''),
        steps: [{ msg: { type: 'SetAssortment', group: g.id, items: want }, until: (x) => sameSet(x.st.groups?.[g.id]?.assortment ?? [], want) }],
      };
    }
    return null;
  }

  function decide(v, ctx, out) {
    const h = decideHeartland(v, ctx, out);
    if (h.action) return h;
    let a = null;
    try { a = regionShelf(v, ctx); } catch (e) { console.error('[corePlan] retail regionShelf', e); }
    return a ? { action: a, readout: h.readout } : h;
  }

  return { salesOver, rowsOf, capOf, shapeOf, context, decide };
}
