export function createRunner(core, cfg, DEFAULTS, SESSION_ONLY, state, { W, store, sstore, KEY, HAS_DOM, S, D, A, U }) {
  const { B, bId, rId, PLAN, read, usd, iname, bname, moneyFloor, powerText, acrePrice, getIds } = S;
  const { sleep, TAB, LIVE_KEY, LOCK_KEY } = state;

  class ConnError extends Error {}
  const jitter = () => sleep(cfg.jitterMinMs + Math.random() * Math.max(0, cfg.jitterMaxMs - cfg.jitterMinMs));
  const waitConfirm = (until, d0) => core.waitConfirm({ read, pred: until, d0, timeoutMs: cfg.timeoutMs, closed: () => { throw new ConnError('socket closed while waiting'); } });

  function lockOwner() {
    try { const l = JSON.parse(store?.getItem(LOCK_KEY) || 'null'); return l && Date.now() - l.t < 60000 ? l.id : null; } catch { return null; }
  }
  const takeLock = () => { try { store?.setItem(LOCK_KEY, JSON.stringify({ id: TAB, t: Date.now() })); } catch {} };
  const dropLock = () => { try { if (lockOwner() === TAB) store?.removeItem(LOCK_KEY); } catch {} };

  let lastLine = '', actions = 0, fails = 0, log = [], stopReason = '';
  let sentTimes = [];
  let rateScale = 1, okStreak = 0, waitStreak = 0, stalled = '', lastPhase = null, handedOver = false, lastLiveCheck = 0, liveCountdownUntil = 0;
  const prog = { sig: '', at: 0, money: 0, acts: 0 };
  const cash = [];
  const INCOME_ACTION = /^(fill|autoship):/;
  const LEDGER_NOTE = /^(stopping|error:|not confirmed|skipped|not started|connection back|Live refused|stalled|slowing down|progress again)/;
  const heartbeatLive = () => { try { sstore?.setItem(LIVE_KEY, JSON.stringify({ t: Date.now() })); } catch {} };
  const clearLive = () => { try { sstore?.removeItem(LIVE_KEY); } catch {} };

  const note = (line) => {
    if (line === lastLine) return;
    lastLine = line;
    log = [`${new Date().toLocaleTimeString()} ${line}`, ...log].slice(0, 6);
    console.log('[earlyGame] ' + line);
    if (LEDGER_NOTE.test(line)) core.ledger.add('AP', /^(connection back|progress)/.test(line) ? 'info' : 'fail', line);
  };

  async function execute(a) {
    state.inStep = true;
    try { return await executeSteps(a); } finally { state.inStep = false; }
  }
  async function executeSteps(a) {
    if (a.call) {
      await jitter();
      if (!state.running) return true;
      if (state.heldReason()) return 'held';
      const ok = !!a.call();
      state.finish(a, ok, ok ? 1 : 0, read(), ok ? '' : 'CD Farm did not start');
      if (ok) core.ledger.add('AP', 'action', a.reason);
      if (!ok) note(`not started: ${a.reason} — backing off (see the CD Farm panel / console)`);
      return ok;
    }
    let done = 0, m0 = null;
    for (const step of a.steps) {
      await jitter();
      if (!state.running) { if (done) state.finish(a, false, done, read(), 'stopped'); return true; }
      if (done === 0 && state.heldReason()) return 'held';
      takeLock();
      const s = read(true);
      if (!s) throw new ConnError('game state not found');
      if (!s.wsOpen) throw new ConnError('socket not open');
      const d0 = core.markSend(s.mutTick);
      m0 ??= s.money;
      s.ws.send(JSON.stringify(step.msg));
      sentTimes.push(Date.now());
      if (!(await waitConfirm(step.until, d0))) {
        const after = read();
        if (state.finish(a, false, done, after, step.optional ? 'not available yet' : 'server did not apply it') === 'courier') {
          note(`courier busy (freight cooldown or auto-ship): "${a.reason}" waits ${Math.ceil((state.getCourierHoldUntil() - state.nowMs()) / 1000)} s`);
          return true;
        }
        note(`${step.optional ? 'skipped' : 'not confirmed'}: ${a.reason} — backing off`);
        return !!step.optional;
      }
      done++;
    }
    const after = read();
    state.finish(a, true, done, after);
    core.ledger.add('AP', 'action', a.reason, { dMoney: m0 != null && after ? Math.round((after.money - m0) / 100) : undefined });
    return true;
  }

  function watchStall(s, acting) {
    const t = state.nowMs(), ph = D.phaseOf(s);
    if (ph !== lastPhase) {
      if (lastPhase != null && state.running && !cfg.dryRun) core.notify('AP', ph === 'done' ? 'Autopilot: plan done' : 'Autopilot: phase ' + ph, 'Money ' + usd(s.money) + ', CD ' + s.cd);
      lastPhase = ph;
    }
    const sig = [ph, s.cd, s.totalBuildings, (s.st.unlocked_buildings ?? []).length, s.research ? 1 : 0, s.queue.length].join('|');
    if (sig !== prog.sig || s.money > prog.money * 1.1 + 10000 || ph === 'done' || !prog.at) {
      prog.sig = sig; prog.at = t; prog.money = s.money; prog.acts = 0;
      if (stalled) { stalled = ''; core.setBadge('AP', ''); note('progress again'); }
      return;
    }
    if (cfg.dryRun) return;
    if (acting) prog.acts++;
    if (!stalled && cfg.stallMinutes > 0 && prog.acts >= 20 && t - prog.at >= cfg.stallMinutes * 60000) {
      stalled = 'no plan progress for ' + Math.round((t - prog.at) / 60000) + ' min (' + prog.acts + ' actions since)';
      note('stalled: ' + stalled);
      core.setBadge('AP', 'AP stalled');
      core.notify('AP', 'Autopilot looks stalled', stalled);
    }
  }

  function handOver(s) {
    if (handedOver || !state.running || !W.corePlan || D.phaseOf(s) !== 'done') return;
    handedOver = true;
    if (!(W.corePlan.busy || (W.corePlan.running && cfg.dryRun))) {
      note('plan done: Core plan takes over' + (cfg.dryRun ? ' (dry run)' : ''));
      W.corePlan.start({ dryRun: !!cfg.dryRun });
    }
  }

  function coreOwns() {
    const c = W.corePlan;
    if (!c?.busy) return false;
    try { return handedOver || !!c.plan()?.stage || !!c.status().handedOff; } catch { return false; }
  }

  function checkGame(s) {
    const { MONEY, WOOD } = getIds();
    const bad = [];
    const miss = core.missingFields(s.st, ['groups', 'stock', 'ssi', 'items']);
    if (miss.length) bad.push('state is missing ' + miss.join(', '));
    const c = s.catalog;
    for (const k of ['items', 'buildings', 'recipes']) if (!Object.keys(c[k] ?? {}).length) bad.push('catalog.' + k + ' is empty');
    if (!c.techs?.length) bad.push('catalog.techs is empty');
    const camp = c.buildings[B.CAMP];
    if (!camp || typeof camp.cost !== 'number' || typeof camp.acres !== 'number') bad.push('Lumber Camp has no cost / acres');
    const fell = c.recipes[S.R.FELL_WOOD];
    if (!fell || !Array.isArray(fell.inputs) || !Array.isArray(fell.outputs) || typeof fell.ticks !== 'number') bad.push('Fell Wood recipe changed');
    if (typeof c.items[WOOD]?.base_value !== 'number') bad.push('Wood has no base_value');
    if (typeof s.st.items?.[MONEY] !== 'number') bad.push('money is not items[0]');
    if (S.idMissing.length) bad.push('not in the catalog: ' + S.idMissing.join(', '));
    return bad;
  }

  function liveBlocked(s) {
    if (!HAS_DOM || cfg.dryRun || !s) return '';
    const bad = checkGame(s);
    return bad.length ? 'the game data no longer looks like what this script expects (' + bad.join('; ') + ')' : '';
  }

  function trackCash(s) {
    const t = state.nowMs();
    if (!cash.length || t - cash[cash.length - 1].t >= 30000) cash.push({ t, m: s.money });
    while (cash.length && t - cash[0].t > 3600000) cash.shift();
  }
  function cashRate() {
    if (cash.length < 2) return null;
    const a = cash[0], b = cash[cash.length - 1], dt = b.t - a.t;
    return dt >= 300000 ? { perHour: (b.m - a.m) / (dt / 3600000), mins: Math.round(dt / 60000) } : null;
  }

  async function loop() {
    state.active = true;
    let lostSince = 0, courierWaiting = false, lastPruneAt = 0;
    waitStreak = 0;
    while (state.running) {
      let pause = cfg.intervalMs;
      try {
        const s = read();
        if (s && state.nowMs() - lastPruneAt >= 60000) {
          lastPruneAt = state.nowMs();
          state.prune?.(lastPruneAt, new Set(s.groups.map((g) => g.id)));
        }
        if (!s || !s.wsOpen) {
          lostSince ||= Date.now();
          if (lockOwner() === TAB || !lockOwner()) takeLock();
          note(`waiting for the game connection (${Math.round((Date.now() - lostSince) / 1000)} s)…`);
          await sleep(2000);
          continue;
        }
        if (lostSince) { lostSince = 0; note('connection back'); await sleep(2000); continue; }
        const owner = lockOwner();
        if (owner && owner !== TAB) { stopReason = 'another tab is running Autopilot'; note('stopping: ' + stopReason); break; }
        takeLock();
        if (!cfg.dryRun) {
          heartbeatLive();
          if (HAS_DOM && Date.now() - lastLiveCheck > 60000) {
            lastLiveCheck = Date.now();
            const why = liveBlocked(s);
            if (why) { cfg.dryRun = true; clearLive(); note('Live refused: ' + why); core.notify('AP', 'Autopilot switched to dry run', why); U.render(); continue; }
          }
        }
        state.observe(s);
        trackCash(s);
        handOver(s);
        const held = state.heldReason();
        if (held) { note('paused: ' + held); await sleep(cfg.intervalMs); continue; }
        sentTimes = sentTimes.filter((t) => Date.now() - t < 60000);
        if (sentTimes.length >= Math.max(2, Math.floor(cfg.maxActionsPerMin * rateScale))) { note('rate limit: waiting'); await sleep(5000); continue; }
        const a = D.decide(s);
        if (s.bookWanted) core.orderBook?.need(0);
        watchStall(s, !a.wait && !INCOME_ACTION.test(a.key ?? ''));
        if (a.wait) {
          note('wait — ' + a.wait);
          waitStreak++;
          pause = Math.min(Math.max(cfg.maxIdleMs, cfg.intervalMs), cfg.intervalMs * (1 + Math.floor(waitStreak / 5)));
          if (a.waits.some((w) => /^courier busy/.test(w))) {
            courierWaiting = true;
            const back = A.courierBackInMs(s);
            if (back > 0) pause = Math.min(pause, back + 250);
          }
        } else if (cfg.dryRun) note('DRY RUN would: ' + a.reason + '  ' + (a.callInfo ?? a.steps.map((x) => JSON.stringify(x.msg)).join(' ; ')));
        else {
          waitStreak = 0;
          if (courierWaiting && state.usesCourier(a)) note('courier back: retrying');
          courierWaiting = false;
          note(a.reason);
          const res = await execute(a);
          if (res === 'held') continue;
          if (res) {
            actions++; fails = 0;
            if (++okStreak >= 10 && rateScale < 1) { rateScale = Math.min(1, rateScale * 1.25); okStreak = 0; }
          } else {
            okStreak = 0;
            if (rateScale > 0.25) { rateScale = Math.max(0.25, rateScale / 2); note('slowing down to ' + Math.round(rateScale * 100) + '% pace'); }
            if (++fails >= 10) { stopReason = '10 actions in a row were not confirmed'; note('stopping: ' + stopReason); break; }
          }
          continue;
        }
        fails = 0;
      } catch (e) {
        if (e instanceof ConnError) { note(e.message); await sleep(2000); continue; }
        fails++;
        note(`error: ${e.message}`);
        if (fails >= 10) { stopReason = '10 errors in a row'; note('stopping after ' + stopReason); break; }
      }
      await core.sleepWake(pause);
    }
    state.running = false; state.active = false; state.save(); dropLock(); clearLive(); core.setBadge('AP', '');
    if (stopReason && stopReason !== 'stopped by you') core.notify('AP', 'Autopilot stopped', stopReason);
    U.render();
  }

  function start(opts = {}) {
    liveCountdownUntil = 0;
    if (state.running) return console.warn('[earlyGame] already running');
    if (state.active) return console.warn('[earlyGame] the previous run is still finishing its step; try again in a few seconds');
    const owner = lockOwner();
    if (owner && owner !== TAB) return console.warn('[earlyGame] already running in another tab of this browser');
    Object.assign(cfg, opts);
    if (!cfg.dryRun && HAS_DOM) {
      const why = liveBlocked(read(true));
      if (why) { cfg.dryRun = true; console.warn('[earlyGame] Live refused: ' + why + '. Starting as a dry run.'); core.toast('Live refused: the game data changed. Started as a dry run (see the console).'); core.ledger.add('AP', 'fail', 'Live refused: ' + why); }
    }
    takeLock();
    state.running = true; fails = 0; lastLine = ''; stopReason = ''; handedOver = false;
    stalled = ''; prog.at = 0; waitStreak = 0; rateScale = 1; okStreak = 0; lastLiveCheck = Date.now();
    core.setBadge('AP', '');
    if (cfg.dryRun) clearLive(); else heartbeatLive();
    state.save();
    console.log(`[earlyGame] start (${cfg.dryRun ? 'DRY RUN — start({ dryRun: false }) to send' : 'LIVE'})`);
    loop();
    U.render();
  }
  function stop() { liveCountdownUntil = 0; if (state.running) stopReason = 'stopped by you'; state.running = false; clearLive(); state.save(); dropLock(); console.log('[earlyGame] stopped'); U.render(); }

  const exportCfg = () => ({ cfg: state.persistable() });
  function importCfg(o) {
    if (state.running && !cfg.dryRun) throw new Error('stop the live run first');
    return applyCfg(o);
  }
  /** @param {Record<string, any>} [patch] */
  function tune(patch = {}) {
    const p = { ...patch };
    if (Array.isArray(p.neverSell)) p.neverSell = [...new Set([...cfg.neverSell, ...p.neverSell])];
    return applyCfg({ cfg: p });
  }
  function applyCfg(o) {
    const applied = [], skipped = [];
    for (const [k, v] of Object.entries(o?.cfg ?? {})) {
      const f = U.FIELDS[k];
      const ok = k in cfg && !SESSION_ONLY.includes(k) && typeof v === typeof cfg[k] && Array.isArray(v) === Array.isArray(cfg[k])
        && (typeof v !== 'number' || Number.isNaN(v) === false)
        && (k !== 'plan' || core.plans.has(v))
        && !(f && ((f.min != null && v < f.min) || (f.max != null && v > f.max)));
      if (ok) { cfg[k] = v; applied.push(k); } else skipped.push(k);
    }
    state.save(); U.render();
    return { applied, skipped };
  }
  function resetCfg() {
    if (state.running && !cfg.dryRun) throw new Error('stop the live run first');
    for (const k of Object.keys(DEFAULTS)) if (!SESSION_ONLY.includes(k)) cfg[k] = Array.isArray(DEFAULTS[k]) ? [...DEFAULTS[k]] : DEFAULTS[k];
    state.save(); U.render();
  }

  async function liveCountdown() {
    liveCountdownUntil = Date.now() + 60000;
    U.panel(true);
    core.notify('AP', 'Autopilot resumes LIVE in 60 s', U.ui.dryRunSwitch ? 'Open the Autopilot panel and press Cancel to resume as a dry run instead.' : 'Open the Autopilot panel and press Cancel to stay stopped.');
    while (liveCountdownUntil && Date.now() < liveCountdownUntil) {
      if (state.unloaded) return false;
      U.render();
      await sleep(500);
    }
    const go = liveCountdownUntil !== 0;
    liveCountdownUntil = 0;
    U.render();
    return go;
  }

  function keepPaused(id) { state.keptPaused.add(+id); state.billPaused.delete(+id); state.save(); console.log(`[earlyGame] group ${id} will never be auto-resumed`); }

  let rsvMemo = null;
  function reserve() {
    if (HAS_DOM && rsvMemo) {
      const { st } = core.walk();
      const now = Date.now();
      const cSig = `${cfg.plan}|${cfg.woodReserve}|${cfg.boosterKeepCash}|${cfg.billHours}`;
      if (st && st === rsvMemo.st && (st.items?.[0] ?? 0) === rsvMemo.money && (st.ssi?.last_user_mutation_tick ?? 0) === rsvMemo.mut && cSig === rsvMemo.cSig && now - rsvMemo.at < 250) {
        return rsvMemo.val;
      }
    }
    const s = read();
    if (!s) return null;
    const { WOOD } = getIds();
    const items = {};
    const add = (item, n) => { if (n > 0) items[item] = (items[item] ?? 0) + n; };
    for (const [item, n] of Object.entries(s.kitOwed)) add(item, n);
    for (const [item, perMin] of Object.entries(s.eatPerMin)) add(item, Math.ceil(perMin * 60));
    let next = null;
    const nt = D.nextTech(s);
    const tech = nt && s.catalog.techs.find((t) => t.building === nt.b);
    if (tech) {
      const proto = s.bld(nt.b).build_items ?? [];
      for (const p of proto) add(p.item, p.amount);
      const gate = nt.gate ? nt.gate(s) : true;
      const missing = proto.find((p) => s.has(p.item) < p.amount);
      const noteTxt = gate !== true ? gate : tech.requires != null && !s.unlocked(tech.requires) ? `${bname(s, tech.requires)} to be unlocked`
        : missing ? `the ${iname(s, missing.item)} prototype` : '';
      next = { b: nt.b, name: bname(s, nt.b), cd: tech.cost, prereqsMet: !noteTxt, note: noteTxt };
    }
    add(WOOD, cfg.woodReserve);
    for (const item of [WOOD, ...Object.keys(s.eatPerMin).map(Number)]) add(item, D.floorReserve(s, item));
    for (const t of D.criticalTargets(s).slice(0, 2)) for (const p of s.bld(t.b).build_items ?? []) add(p.item, p.amount);
    const val = { moneyFloor: Math.max(moneyFloor(s), cfg.boosterKeepCash * 100), items, nextTech: next, phase: D.phaseOf(s) };
    if (HAS_DOM) {
      rsvMemo = { st: s.st, money: s.st.items?.[0] ?? 0, mut: s.st.ssi?.last_user_mutation_tick ?? 0, cSig: `${cfg.plan}|${cfg.woodReserve}|${cfg.boosterKeepCash}|${cfg.billHours}`, at: Date.now(), val };
    }
    return val;
  }

  async function hold(who = 'you') {
    state.holds.add(String(who)); U.render();
    const t0 = Date.now();
    while (state.inStep && Date.now() - t0 < 60000) await sleep(100);
  }
  function release(who = 'you') { state.holds.delete(String(who)); U.render(); }

  function plan() {
    const s = read();
    if (!s) return console.error('[earlyGame] game state not found');
    const a = D.decide(s);
    console.log('[earlyGame] next: ' + (a.wait ? 'wait — ' + a.wait : a.reason), a.steps?.map((x) => x.msg) ?? '');
    return a;
  }

  function checklist(s) {
    const { PLANKS, WFRAME, IFRAME } = getIds();
    const mark = (ok) => (ok ? '✓' : '·');
    const row = (label, have, target) => [label, `${mark(have >= target)} ${have} / ${target === Infinity ? '∞' : target}`];
    const techState = (b) => (s.unlocked(b) ? '✓' : s.research?.building === b ? 'researching' : s.queue.some((q) => q.building === b) ? 'queued' : '·');
    return [
      ['Phase', String(D.phaseOf(s))],
      ['Money', `${usd(s.money)} (floor ${usd(moneyFloor(s))})`],
      ['CD', s.cd],
      ['Acres', `${s.acresUsed} / ${s.acresOwned} · next ${usd(acrePrice(s.landBought))}`],
      ['Power', powerText(s)],
      ['Lumber Camps / Farms', `${s.owned(B.CAMP)} / ${s.owned(B.FARM)}`],
      ...D.techPlan().map((t) => [`P${t.phase} unlock ${bname(s, t.b)}`, techState(t.b)]),
      ...PLAN().checklist.map((c) => row(c.label, c.have[0] === 'owned' ? s.owned(bId(c.have[1])) : s.running(bId(c.have[1]), rId(c.have[2])), D.recipeTarget(s, rId(c.target)))),
      ['Planks / Wooden / Iron Frames', `${Math.floor(s.has(PLANKS))} / ${Math.floor(s.has(WFRAME))} / ${Math.floor(s.has(IFRAME))}`],
      ['Unequipped (no kit)', s.groups.filter((g) => g.count > (g.equipped ?? 0)).map((g) => `${g.name} ${g.count - (g.equipped ?? 0)}`).join(', ') || '—'],
      ['Courier', s.courierFree ? 'free' : `busy, ${A.courierEta(s)}${Object.keys(s.standing).length ? ' (auto-ship running)' : ''}`],
      ['Floorplans', D.floorPlans(s).map((f) => `${f.task} x${f.cur.rate}${f.upgrade ? `→x${f.best.rate}` : ' ✓'}`).join(', ') || '—'],
      ['Starved', s.starved.map((g) => g.name).join(', ') || '—'],
      ['Paused', s.groups.filter((g) => g.paused).map((g) => `${g.name}${state.billPaused.has(g.id) && !state.keptPaused.has(g.id) ? ' (unpaid bill: auto-resume)' : ' (yours: left alone)'}`).join(', ') || '—'],
    ];
  }

  function status() {
    const s = read();
    if (!s) return console.error('[earlyGame] game state not found');
    const d = D.decide(s);
    const rows = [...checklist(s), ['Next', d.wait ? 'wait — ' + d.wait : d.reason], ['Mode', `${state.running ? 'running' : 'stopped'}${cfg.dryRun ? ' (dry run)' : ''}`]];
    console.table(Object.fromEntries(rows));
    return rows;
  }

  function floors() {
    const s = read();
    if (!s) return console.error('[earlyGame] game state not found');
    const rows = D.floorTable(s);
    console.log(`[earlyGame] floorplans — scorer: ${s.engine && !D.getScorerBroken() ? 'live (game engine)' : 'not found, using known rates'}`);
    console.table(rows);
    return rows;
  }

  function offline(hours = 8) {
    cfg.billHours = Math.max(1, hours); state.save();
    state.setLongUnlockUntil(state.nowMs() + 600000);
    const s = read();
    if (!s) return console.error('[earlyGame] game state not found');
    const need = moneyFloor(s);
    const nt = D.nextTech(s);
    console.log(`[earlyGame] offline for ${hours} h:` +
      `\n  • power ${s.powerHave} MW → keep ${usd(need)} for bills (have ${usd(s.money)})${s.money < need ? '  ⚠ NOT ENOUGH: powered groups will pause' : ' ✓'}` +
      '\n  • the script now never spends below that, until the page reloads (earlyGame.cfg.billHours = 1 to undo)' +
      "\n  • auto-ship and selling stop while you're offline; stock piles up (24 h cap on the free plan)" +
      `\n  • research: ${s.research ? `${bname(s, s.research.building)} running ✓` : nt ? `idle — ${state.running ? `Autopilot starts ${bname(s, nt.b)} (the longest ready unlock)` : `next is ${bname(s, nt.b)} (start a long unlock before leaving)`}` : 'idle'}`);
  }

  return {
    lockOwner, takeLock, dropLock, watchStall, coreOwns, checkGame, cashRate, start, stop,
    exportCfg, importCfg, tune, resetCfg, liveCountdown, keepPaused, reserve, hold, release,
    plan, checklist, status, floors, offline,
    get stalled() { return stalled; },
    get stopReason() { return stopReason; },
    get actionsCount() { return actions; },
    get rateScale() { return rateScale; },
    get log() { return log; },
    get liveCountdownUntil() { return liveCountdownUntil; },
    clearCountdown: () => { liveCountdownUntil = 0; },
    snoozeStall: () => { stalled = ''; core.setBadge('AP', ''); prog.at = state.nowMs(); prog.acts = 0; },
    resetWatch: () => { stalled = ''; prog.at = 0; lastPhase = null; },
  };
}
