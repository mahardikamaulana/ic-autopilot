import { allocate, createBuildoutPlan } from './plan.js';
import { createBuildoutActions } from './actions.js';

export function registerBuildoutDirector(cp, core) {
  const cfg = cp.cfg, usd = cp._usd;
  const P = createBuildoutPlan(cp, core, cfg);
  P.runsH = (r, rate) => (r ? rate * 3600 / (r.ticks / 2) : 0);
  const A = createBuildoutActions(cp, core, cfg, P);
  const { FURN, DEFAULTS, T, conversionStage, allocOf, engine, targets, benchHeld, cottonFarms } = P;
  const {
    tidy, kilnStep, ftStep, floorStep, noteBlocked, switchStep, rebalanceStep,
    noteRebal, stepBackStep, waveState, waveGate, waveStep, convertStep, nextBuildStep, buyAction, track,
  } = A;

  const boProbeOk = new WeakSet();
  const dir = {
    name: 'buildout',
    order: 40,
    defaults: DEFAULTS,
    furnitureSplit: P.furnitureSplit,
    nextBuildStep,
    convertStep: (v, ctx, rule, stage) => { const e = engine(v, ctx); return convertStep(v, ctx, e, targets(v, ctx, rule, e), rule, stage, true); },
    alloc: (v, ctx) => allocOf(v, ctx),
    stepBackStep: (v, ctx) => stepBackStep(v, ctx, engine(v, ctx)),
    targets: (v, ctx, rule) => targets(v, ctx, rule, engine(v, ctx)),
    benchHeld: (v, ctx, rule) => { const e = engine(v, ctx); return benchHeld(v, e, targets(v, ctx, rule, e)); },
    rebalanceStep: (v, ctx) => rebalanceStep(v, ctx, engine(v, ctx)),
    waveState: (v, ctx) => waveState(v, ctx, engine(v, ctx)),
    allocate,
    waveStep: (v, ctx, rule, stage) => waveStep(v, ctx, engine(v, ctx), null, rule, stage),
    wfKeep: (v, ctx) => P.wfKeep(v, ctx ?? {}),
    waveGate: (v, ctx, rule, stage, n) => waveGate(v, ctx, engine(v, ctx), rule, stage, n),
    buyAction: (v, ctx, s) => buyAction(v, engine(v, ctx), s),
    pendingInvest(v, ctx, rule, stage) {
      if (!rule || (stage !== 'B' && stage !== 'C' && stage !== 'D')) return [];
      const nb = nextBuildStep(v, ctx, rule, stage);
      return nb.done || nb.closed ? [] : [{ what: 'build-out (' + (nb.pick?.label ?? nb.wait) + ')', paybackH: null }];
    },
    context(v, ctx) {
      const cd = ctx.mods?.cdFarm;
      let units = {};
      try { units = cd?.farmUnits ?? {}; } catch {}
      ctx.boFarmUnits = units;
      ctx.boCdBusy = !!(cd && (cd.running || cd.active));
      if (!ctx.mem) return;
      const m = ctx.mem('buildout');
      const memRoot = ctx.mem._root;
      if (memRoot && !memRoot._hasWriteError?.() && boProbeOk.has(memRoot)) {
        ctx.boMemOk = true;
      } else {
        m.set({ chk: ctx.now });
        ctx.boMemOk = ctx.mem('buildout').get().chk === ctx.now;
        if (ctx.boMemOk && memRoot && !memRoot._hasWriteError?.()) boProbeOk.add(memRoot);
      }
      const gm = m.get().groupsMine ?? [], gm2 = gm.filter((id) => v.groups.some((g) => g.id === id));
      if (gm2.length !== gm.length) m.set({ groupsMine: gm2 });
      const pm = m.get().poolMine ?? {}, pm2 = Object.fromEntries(Object.entries(pm).map(([b, n]) => [b, Math.min(n, v.pool[b] ?? 0)]));
      if (Object.entries(pm).some(([b, n]) => pm2[b] !== n)) m.set({ poolMine: pm2 });
      const kilnId = v.idB('Kiln');
      const mine = m.get().kilnMine ?? [];
      const resumed = mine.filter((id) => { const g = v.groups.find((x) => x.id === id); return !g || g.building !== kilnId || !g.paused; });
      if (resumed.length) m.set({ kilnMine: mine.filter((id) => !resumed.includes(id)), kilnUser: [...new Set([...(m.get().kilnUser ?? []), ...resumed])] });
      const ftR = v.idR(T.recipes.ft), ftMine = m.get().ftMine ?? [], ftKeep = [], ftUser = [];
      for (const id of ftMine) { const g = v.groups.find((x) => x.id === id); if (g && g.count > 0 && g.paused) ftKeep.push(id); else if (g && g.recipe === ftR) ftUser.push(id); }
      if (ftKeep.length !== ftMine.length) m.set({ ftMine: ftKeep, ...(ftUser.length ? { ftUser: [...new Set([...(m.get().ftUser ?? []), ...ftUser])] } : {}) });
      const e = engine(v, ctx);
      if (e.missing) return;
      if (!conversionStage(v)) return;
      const farms = cottonFarms(v, e);
      if (m.get().base == null) { if (farms > 0) m.set({ base: farms, wave: 0, at: null }); return; }
      const w = waveState(v, ctx, e);
      let k = w.wave;
      while (k < w.waves && farms <= w.targetAfter(k)) k++;
      if (k > w.wave) m.set({ wave: k, at: ctx.now });
    },
    decide(v, ctx, out) {
      const stage = out.stage;
      if (stage !== 'B' && stage !== 'C' && stage !== 'D') return { wait: 'waits for stage B (now ' + (stage ?? '-') + ')' };
      const e = engine(v, ctx);
      if (e.missing) return { wait: 'off: catalog lacks ' + e.missing.join(', ') };
      const rule = out.rule;
      const tg = rule ? targets(v, ctx, rule, e) : null;
      noteRebal(v, ctx, e);
      const al = allocOf(v, ctx, e);
      const readout = {
        camps: e.camps + '/' + (tg?.camps ?? '?'),
        sawmills: e.saws + '/' + (tg?.sawmills ?? '?'),
        workshops: e.workshops + '/' + (tg?.workshops ?? '?'),
        furniture: tg ? FURN.map(([k, n]) => n + ' ' + e.furnNow[k] + '/' + tg.furn[k]).join(', ') + ', Frame Timber ' + e.ftNow + '/' + tg.ft + ' (' + tg.source + ')' : null,
        plan: al ? usd(al.dollarsPerHour * 100) + '/h planned (' + al.detail + ')' + (al.burn ? ', burning Planks stock above ' + Math.round(al.reserve) + ' at +' + Math.round(al.extra) + '/h' : '') : null,
        planks: Math.round(e.planksSupply) + '/h made, ' + Math.round(e.planksDemand) + '/h used',
      };
      const never = ctx.ap?.neverSell;
      if (never && ['Wood', 'Planks', 'Bookshelf', 'Table', 'Chair'].some((n) => !never.includes(v.idI(n)))) readout.selling = 'hand-off pending: Autopilot may still sell Wood, Planks or furniture';
      const waits = [];
      const done = (action, extra) => ({ action, readout: { ...readout, ...extra, next: action.text } });
      const t1 = tidy(v, ctx, e, tg);
      if (t1) return done(t1);
      const cv0 = convertStep(v, ctx, e, tg, rule, stage, false);
      if (cv0) readout.convert = cv0.status;
      if (cv0?.action) return done(cv0.action);
      if (cv0?.wait) waits.push(cv0.wait);
      const k = kilnStep(v, ctx, e);
      readout.kiln = k.wait ?? k.action?.text;
      if (k.action) return done(k.action);
      const fs = ftStep(v, ctx, e);
      readout.frames = fs.wait ?? fs.action?.text;
      if (fs.action) return done(fs.action);
      const fl = floorStep(v, ctx, e, tg);
      if (fl?.action) return done(fl.action);
      if (fl?.wait) waits.push(fl.wait);
      const sb = stepBackStep(v, ctx, e);
      if (sb?.action) return done(sb.action);
      if (sb?.wait) waits.push(sb.wait);
      const sw = switchStep(v, ctx, e, tg);
      noteBlocked(v, ctx, e, sw);
      if (sw?.action) return done(sw.action);
      if (sw?.wait) waits.push(sw.wait);
      const rb = rebalanceStep(v, ctx, e);
      if (rb?.action) return done(rb.action);
      if (rb?.wait) waits.push(rb.wait);
      const cv = cv0 ? null : convertStep(v, ctx, e, tg, rule, stage, true);
      if (cv) readout.convert = cv.status;
      if (cv?.action) return done(cv.action);
      if (cv?.wait) waits.push(cv.wait);
      if (conversionStage(v)) {
        const ws = waveStep(v, ctx, e, tg, rule, stage);
        readout.waves = ws.status;
        if (ws.action) return done(ws.action);
        if (ws.wait) waits.push(ws.wait);
      } else readout.waves = 'Stage C: ' + cottonFarms(v, e) + ' cotton Farms to convert';
      const nb = cv0 ? { wait: 'waits for the land conversion' } : nextBuildStep(v, { ...ctx, _boEngine: e, _boTargets: tg ?? undefined }, rule, stage);
      if (nb.pick) return done(track(v, ctx, nb.b, buyAction(v, e, nb)));
      waits.push('build-out: ' + nb.wait);
      readout.next = waits[waits.length - 1];
      return { wait: waits.join(' | '), readout };
    },
    duties: () => [
      { duty: 'Stage C-D land, engine build-out, Farm conversion', owner: 'Core plan', done: true },
      { duty: 'spare Frame Timber Workshops to furniture, Kiln Glass / Concrete gate, Wooden Frame gate', owner: 'Core plan', done: true },
      { duty: 'land conversion: confirm the first one (the toast, or corePlan.importCfg({ convertConfirmed: true })); protect groups with cfg.convertProtect', owner: 'you', done: !!cfg.convertConfirmed },
    ],
  };

  cp.addDirector(dir);
  cp._buildout = dir;
}
