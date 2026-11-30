export function registerLadderDirector(cp, core) {
  const M = core.coreMath;
  const LT = core.plans.current().core.directors.ladder;
  const STORE = LT.tables.bankFor, AFTER = LT.tables.after ?? [];
  const RIG = AFTER[0] ?? 'Oil Rig', REFINERY = AFTER[1] ?? 'Refinery';
  const NAME = 'ladder', WALL_CD = 5000 + cp._refineryCd;
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const cfgOf = () => cp.cfg;
  const LOAD = Math.random().toString(36).slice(2, 8);
  let session = 0, liveAt = 0;

  function offWhy(since) {
    let list = [];
    try { list = core?.ledger?.list?.() ?? []; } catch {}
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i];
      if (since && e.t < since) break;
      if (e.mod !== 'CD') continue;
      if (/Auto switched off because you stopped it/.test(e.text)) return 'user';
      if (/Auto switched off \(stop all\)/.test(e.text)) return 'pause';
      if (/Auto switched off after \d+ errors/.test(e.text)) return 'error';
      if (/dry run: plan logged/.test(e.text)) return 'dry';
    }
    return 'user';
  }

  const researching = (v, b) => b != null && (v.research?.building === b || (v.st.research_queue ?? []).some((q) => q?.building === b));
  const gone = (v, name) => v.unlocked(name) || researching(v, v.idB(name));
  function needOf(v, name, note = '') {
    const b = v.idB(name), tech = b == null ? null : v.N.techs.find((t) => t.building === b);
    if (!tech) return { missing: name };
    return { b, name, cd: tech.cost, prereqsMet: true, note };
  }

  /** @returns {any} */
  function phaseOf(v, stage, ctx) {
    if (stage === 'A') return { key: 'A', arm: true };
    if (stage === 'B') {
      if (gone(v, STORE)) return { key: 'B-done', need: false, why: STORE + ' already unlocked or researching' };
      return { key: 'B', need: needOf(v, STORE, 'banked while the Assembly Plant researches'), arm: true };
    }
    if (stage === 'C') {
      if (gone(v, STORE)) return { key: 'C', need: false, pause: true, why: 'stage C: no CD cycling until the store passes the checkpoint (11.3)' };
      const n = needOf(v, STORE, 'not banked in stage B');
      if (n.missing || v.cd < n.cd) return { key: 'C-bank', need: n, arm: true, why: 'stage C: Retail Store research not started, ' + fmt(v.cd) + ' / ' + fmt(n.cd ?? 0) + ' CD' };
      return { key: 'C', need: false, pause: true, why: 'stage C: Retail Store CD is in hand, no CD cycling (11.3)' };
    }
    if (stage === 'D' || stage === 'END') {
      if (ctx.retailOk !== true) return { key: 'D-wait', need: false, pause: true, why: 'stage D: the store has not passed the retail checkpoint' + (ctx.retailOk === false ? (ctx.retailFail ? ' (it failed: a new run measures the capped output)' : ' (it failed with no unsold stock, so no cap: a new run checks again)') : ' yet') };
      const refIdx = AFTER.indexOf(REFINERY);
      for (let i = 0; i < AFTER.length; i++) {
        if (refIdx >= 0 && i > refIdx && !v.unlocked(REFINERY)) break;
        const name = AFTER[i];
        if (gone(v, name)) continue;
        const b = v.idB(name), tech = b == null ? null : v.N.techs.find((t) => t.building === b);
        const reqName = tech?.requires != null ? v.C.buildings[tech.requires]?.name : null;
        if (reqName && !gone(v, reqName)) continue;
        const note = reqName && !v.unlocked(reqName) ? reqName + ' research running' : '';
        return { key: 'D', need: needOf(v, name, note), arm: true, ladder: true };
      }
      return { key: 'D-done', need: false, why: (v.unlocked(REFINERY) ? 'all planned unlocks started' : REFINERY + ' research started') + ': no CD need left' };
    }
    return null;
  }

  function context(v, ctx, stage) {
    const ph = phaseOf(v, stage, ctx);
    ctx.ladderNeed = ph?.need && !ph.need.missing ? ph.need : false;
    const gap = 3 * (cfgOf().intervalMs ?? 5000);
    if (ctx.live) { if (!liveAt || ctx.now - liveAt > gap) session++; liveAt = ctx.now; }
    else liveAt = 0;
    const cf = ctx.mods?.cdFarm;
    if (!cf) return;
    const lad = { rates: null, plan: null, income: null, held: null, session: LOAD + ':' + session };
    try { lad.held = cf.farmUnits ?? null; } catch {}
    if (cf.cfg?.building === 'auto') {
      const mm = ctx.mem(NAME), m = mm.get();
      if (cf.cfg.autoStart) { if (m.off || !m.onAt) mm.set({ off: null, onAt: ctx.now }); }
      else if (!m.off && (m.armed || m.onAt)) mm.set({ off: { why: offWhy(m.onAt), session: lad.session } });
    }
    try { lad.rates = cf.rates?.() ?? null; } catch {}
    try { const ev = cf.evaluate?.(); lad.plan = ev?.plan ?? null; lad.income = ev?.income ?? null; lad.gate = ev?.idle ? (ev.gate + ': ' + ev.reason) : null; } catch {}
    ctx.ladder = lad;
  }

  function decide(v, ctx, out) {
    const c = cfgOf(), stage = out.stage;
    const ph = phaseOf(v, stage, ctx);
    if (!ph) return { wait: 'no stage yet' };
    const waits = [], alerts = [];
    if (ph.need?.missing) {
      out.cdNeed = false;
      return { wait: 'off: no tech named ' + ph.need.missing + ' in the catalog (the game changed?)', readout: { phase: ph.key, alerts: ['no tech named ' + ph.need.missing] } };
    }
    const lad = ctx.ladder ?? {};
    const cycles = lad.rates?.cyclesh15 > 0 ? lad.rates.cyclesh15 : ctx.cyclesPerHour ?? c.cyclesPerHour;
    const incomeH = lad.income > 0 ? lad.income / 100 : out.rule?.income ?? null;
    const batch = incomeH > 0 && cycles > 0 ? M.bestBatch(LT.tables.batchType, 0, incomeH, cycles).k : null;
    const spare = c.ladderSpareAcres;

    if (ph.ladder) {
      const cf0 = ctx.mods?.cdFarm, inRun = !!(cf0 && (cf0.running || cf0.active));
      const held = lad.held, farmId0 = v.idB('Farm');
      const heldAll = held ? Object.values(held).reduce((a, n) => a + (n > 0 ? n : 0), 0) : 0;
      const farms = inRun && !held ? 0 : v.owned('Farm') - (held?.[farmId0] ?? 0);
      if (ctx.retailFailPath) alerts.push('fail path: CD from Wooden Frames');
      else if (farms > 0) waits.push(farms + ' Farms owned: the ladder needs 0 (each one raises the next Farm price by $2.05)');
      const want = (batch ?? 1) + spare;
      if (!inRun && v.freeAcres + heldAll < want) waits.push('free acres ' + (v.freeAcres + heldAll) + ' < batch ' + (batch ?? '?') + ' + spare ' + spare);
      if (waits.length) { ph.need = false; ph.arm = false; }
      const units = lad.plan?.units ?? [];
      const farmId = v.idB('Farm');
      if (!ctx.retailFailPath && units.length && (!units.some((u) => u.b === farmId) || units.length > 2)) {
        alerts.push('CD Farm plan is ' + units.map((u) => u.n + ' ' + u.name).join(' + ') + ', not Farm-only (or Farm + 1 type): check Farms owned and the Wooden Frame reserve');
      }
    }
    if (ph.need !== undefined) out.cdNeed = ph.need;
    const need = ph.need || (ph.need === undefined ? out.nextUnlock : null);

    const measured = lad.rates ? (lad.rates.cdh15 ?? lad.rates.cdhAll ?? null) : null;
    const model = out.rule?.cdPerHour ?? null;
    const readout = {
      phase: ph.key,
      need: need ? need.name + ' ' + fmt(need.cd) + ' CD (' + fmt(Math.max(0, need.cd - v.cd)) + ' to go)' : 'none',
      cdPerHour: { measured: measured == null ? null : Math.round(measured), model: model == null ? null : Math.round(model) },
      tWallHours: { measured: measured > 0 ? +(WALL_CD / measured).toFixed(1) : null, model: model > 0 ? +(WALL_CD / model).toFixed(1) : null },
      batch, alerts,
    };
    if (ph.why) waits.push(ph.why);

    const cf = ctx.mods?.cdFarm;
    if (!cf?.cfg) { waits.push('CD Farm is not loaded'); return { wait: waits.join('; '), readout }; }
    if (lad.gate) readout.auto = lad.gate;
    const m = ctx.mem(NAME).get(), fc = cf.cfg, isAuto = fc.building === 'auto';
    if (!isAuto) { alerts.push('CD Farm Building is ' + fc.building + ', not Auto: Core plan leaves it as you set it'); return { wait: waits.join('; ') || undefined, readout }; }

    if (ph.pause && fc.autoStart && m.paused !== ph.key) {
      const key = ph.key;
      return {
        wait: waits.join('; ') || undefined,
        readout,
        action: {
          id: 'ladder:pause:' + key,
          text: 'CD Farm: pause Auto (' + ph.why + ')',
          run: async () => { const ok = cf.pauseAuto(); ctx.mem(NAME).set({ paused: key, off: { why: 'ladder' } }); return ok ? true : null; },
        },
      };
    }

    const want = { land: 'off', pace: ph.ladder ? c.ladderPaceD : c.ladderPace, reserveAcres: spare };
    if (batch && !(typeof fc.batch === 'number' && Math.abs(batch - fc.batch) < 2)) want.batch = batch;
    if ((stage === 'D' || stage === 'END') && !ctx.retailFailPath) want.maxTypes = 1;
    const sid = lad.session, off = m.off;
    if (ph.arm && !fc.autoStart) {
      if (!off || (off.why === 'ladder' && m.paused !== ph.key)) want.autoStart = true;
      else if (off.why === 'user') alerts.push('Auto was switched off by you: Core plan does not switch it back on (switch it on in CD Farm)');
      else if (off.session !== sid) want.autoStart = true;
      else alerts.push('Auto was switched off (' + (off.why === 'pause' ? 'Alt+Shift+X' : off.why === 'error' ? 'its own error stop' : off.why === 'dry' ? 'its dry run' : 'the Stage C pause') + '): Core plan switches it on again only after it resumes Live');
    }
    const rej = m.rejected ?? {}, diff = {};
    for (const [k, x] of Object.entries(want)) {
      if (fc[k] === x) continue;
      if (Object.prototype.hasOwnProperty.call(rej, k) && rej[k] === x) { alerts.push('CD Farm did not take ' + k + ' ' + x + ' (read back after importCfg); not retried until the wanted value changes'); continue; }
      diff[k] = x;
    }
    const keys = Object.keys(diff).sort(), sig = keys.map((k) => k + '=' + diff[k]).join(',');
    readout.tune = keys.length ? diff : 'in sync';
    const phKey = ph.key;
    if (keys.length) {
      if (cf.running || cf.active) waits.push('settings wait for the CD Farm run to end (' + keys.join(', ') + ')');
      else {
        const text = 'CD Farm settings: ' + keys.map((k) => k + ' ' + diff[k]).join(', ');
        return {
          wait: waits.join('; ') || undefined,
          readout,
          action: {
            id: 'ladder:tune:' + sig,
            text,
            run: async () => {
              if (cf.running || cf.active) return null;
              try { cf.importCfg({ cfg: diff }); } catch { return null; }
              const bad = keys.filter((k) => cf.cfg[k] !== diff[k]);
              const mm = ctx.mem(NAME), r = { ...(mm.get().rejected ?? {}) };
              for (const k of keys) { if (bad.includes(k)) r[k] = diff[k]; else delete r[k]; }
              const patch = { rejected: r };
              if (diff.autoStart && !bad.includes('autoStart')) Object.assign(patch, { armed: phKey, off: null, onAt: ctx.now });
              mm.set(patch);
              return bad.length ? false : true;
            },
          },
        };
      }
    }
    if (ph.arm && !fc.autoStart && need) waits.push('Auto is off while ' + need.name + ' needs CD: switch it on in CD Farm');
    return { wait: waits.join('; ') || undefined, readout };
  }

  cp.addDirector({
    name: NAME, order: 60,
    defaults: core.plans.copy(LT.defaults),
    context, decide,
    duties: () => [{ duty: 'CD farm per stage: need, Auto tuning, Stage C pause, Stage D Farm ladder gates', owner: 'Core plan', done: true }],
  });
}
