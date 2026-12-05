// ---- CD FARM (window.cdFarm) -----------------------------------------------
import { DEFAULTS, createCdFarmState, freshStats } from './state.js';
import { PACE, createCdFarmCycle } from './cycle.js';
import { createCdFarmUi } from './ui.js';

const STOPPED_EARLY = 'stopped before the first cycle';

export function createCdFarm(core) {
  const W = typeof window !== 'undefined' ? window : globalThis;
  if (!core) throw new Error('the shared core did not load');
  const HAS_DOM = typeof document !== 'undefined' && !!document.body;
  const KEY = 'cdFarm.v1';
  if (W.cdFarm) {
    if (W.cdFarm._unload) W.cdFarm._unload();
    else { W.cdFarm.stop(); W.cdFarm.panel(false); }
  }

  const ctx = createCdFarmState({ core, KEY });
  const { BUILDINGS, isBuilding, cfg, state, isAuto, farmId, bld, pickRegionNow, cheaperId, save, flushSave, load, read, mustRead, readPool, sample, rates, status } = ctx;
  const fmt = core.ui.fmt;
  const cyc = createCdFarmCycle({ core, W, ctx });
  let ui = null;
  let ctlTimer = null;
  const render = () => ui?.render();

  function setIdle(note) {
    if (note !== state.idleNote) { state.idleNote = note; render(); }
  }
  async function controllerTick() {
    if (state.unloaded || state.running || state.active || cfg.building !== 'auto' || !cfg.autoStart) {
      if (!state.running && !state.active) setIdle('');
      return;
    }
    if (Date.now() < cyc.bootAt) return;
    if (state.resumable) { if (ctx.runBuilding() === 'auto') resume(); return; }
    if (Date.now() < cyc.cooldownUntil) return;
    let ev;
    try { ev = cyc.evaluateAuto(); } catch (e) { setIdle('error: ' + e.message); return; }
    state.lastEval = ev;
    if (ev.idle) return setIdle(ev.reason);
    if ((ev.plan.wait || !ev.plan.units.length) && !(ev.land?.buy > 0)) return setIdle(ev.plan.wait?.reason ?? 'nothing to build right now');
    setIdle('');
    start({ by: 'Auto' });
  }

  /** @param {Record<string, any>} [opts] */
  async function start(opts = {}) {
    if (state.running) return console.warn('[cdFarm] already running');
    if (state.active) return console.warn('[cdFarm] previous run is still finishing its step; try again in a moment');
    const { resume: resumeFlag, runOnly, by, ...rest } = opts;
    const isResume = !!resumeFlag;
    let r = read();
    if (!r) return console.error('[cdFarm] game state not found');
    const miss = core.missingFields(core.walk(true).st, ['groups', 'items']);
    if (miss.length) return console.error('[cdFarm] the game state no longer has ' + miss.join(', ') + ': refusing to run (did the game update?)');
    if (rest.building != null && !isBuilding(rest.building)) {
      return console.error(`[cdFarm] building must be 'auto', 'cheapest' or one of: ${BUILDINGS.map((b) => `${b.id} (${b.name})`).join(', ')}`);
    }
    if (rest.region != null && rest.region !== 'auto' && ![0, 1, 2, 3].includes(rest.region)) return console.error("[cdFarm] region must be 'auto' or 0-3");
    if (runOnly && !state.restoreCfg) state.restoreCfg = { ...cfg };
    if (!isResume) { cfg.cycles = Infinity; cfg.maxSpend = Infinity; }
    Object.assign(cfg, rest);
    const scaleFloor = !('minMoney' in rest) && cfg.minMoney === DEFAULTS.minMoney;

    state.active = true;
    state.running = true; state.stopReason = '';
    state.phase = cyc.canHold() ? 'waiting for Autopilot to finish its step' : (isResume ? 'resuming' : 'running');
    let began = false;
    try {
      if (cyc.canHold()) { await cyc.holdOthers('CD Farm'); r = mustRead(); }
      if (!state.running) throw new Error(STOPPED_EARLY);
      state.phase = isResume ? 'resuming' : 'running';
      cyc.getPacer().resetBreaker(); cyc.getPacer().clearTrips();
      if (!isResume) {
        if (state.resumable) {
          await cyc.reconcile();
          r = mustRead();
        }
        const building = cfg.building === 'cheapest' ? cheaperId() : cfg.building, reg = pickRegionNow();
        state.stats = freshStats();
        state.stats.building = building; state.stats.region = reg; state.stats.scaleFloor = scaleFloor;
        r = mustRead();
        Object.assign(state.stats, { cdStart: r.cd, moneyStart: r.money, startedAt: Date.now(), baselinePool: r.unassignedCamps, by: by || '' });
        state.stats.baseline = { ...(readPool()?.pool ?? {}) };
        cyc.resetRunVars();
        sample();
      } else {
        cyc.resetRunVars();
      }
      state.resumable = false; began = true;
      save(true); render();

      if (isResume) {
        await cyc.reconcile();
        console.log(`[cdFarm] resumed after ${state.stats.cycles} cycles`);
      } else if (!isAuto() && r.unassignedCamps > 0) {
        if (cfg.existingPool === 'demolish') {
          const got = await cyc.demolish(r.unassignedCamps, { count: false });
          state.stats.baselinePool = 0;
          console.log(`[cdFarm] demolished ${r.unassignedCamps} existing unassigned ${bld().plural} (+$${fmt(got)})`);
        } else {
          console.log(`[cdFarm] keeping ${r.unassignedCamps} existing unassigned ${bld().plural} (start({ existingPool: 'demolish' }) to clear them)`);
        }
      }
      const r1 = mustRead();
      console.log(isAuto() ? `[cdFarm] start | Auto (${cfg.pace}) | CD ${fmt(r1.cd)} | $${fmt(r1.money)} | free acres ${r1.freeAcres}`
        : `[cdFarm] start | CD ${fmt(r1.cd)} | $${fmt(r1.money)} | floor $${fmt(r1.moneyFloor)} | free acres ${r1.freeAcres} | next batch ${r1.nextBatch}`);
      state.phase = 'running';
      await cyc.runLoop();
      if (!state.stopReason) state.stopReason = state.running ? `finished ${state.stats.cycles} cycles` : 'stopped by user';
      if (isAuto() && Object.values(state.stats.holding ?? {}).some((n) => n > 0)) await core.sleep(cyc.graceMs);
      if (/^error/.test(state.stopReason) || isAuto()) { try { await cyc.reconcile(); } catch (e2) { console.warn('[cdFarm] cleanup failed:', e2.message); } }
    } catch (e) {
      state.stopReason = e.message === STOPPED_EARLY ? 'stopped by user' : 'error: ' + e.message;
    } finally {
      const wasAuto = state.stats.building === 'auto';
      state.running = false;
      state.active = false;
      state.phase = 'idle';
      cyc.finishRun(began, wasAuto);
      if (state.restoreCfg) { Object.assign(cfg, state.restoreCfg); state.restoreCfg = null; }
      cyc.releaseOthers('CD Farm');
    }
    save(true);
    console.log(`[cdFarm] stopped: ${state.stopReason}`);
    core.ledger.add('CD', /^error/.test(state.stopReason) ? 'fail' : 'info', `stopped: ${state.stopReason} (${state.stats.cycles} cycles, +${state.stats.built} CD)${state.stats.by ? ' · ' + state.stats.by : ''}`);
    if (/^error/.test(state.stopReason) || (!state.stats.by && state.stopReason !== 'stopped by user')) core.notify('CD', 'CD Farm stopped', state.stopReason);
    status();
  }

  const resume = (opts = {}) => start({ ...opts, resume: true });

  function stop() {
    if (state.running) {
      console.log('[cdFarm] stopping after current step');
      if ((isAuto() || cfg.building === 'auto') && cfg.autoStart) { cfg.autoStart = false; core.ledger.add('CD', 'info', 'Auto switched off because you stopped it'); }
    }
    state.running = false;
    save(true);
  }

  function pauseAuto() {
    if (cfg.building !== 'auto' || !cfg.autoStart) return false;
    cfg.autoStart = false; save(true); render();
    core.ledger.add('CD', 'info', 'Auto switched off (stop all)');
    return true;
  }

  function reset() {
    if (state.running || state.active) return console.warn('[cdFarm] stop the run (and let it finish its step) before reset()');
    try { localStorage.removeItem(KEY); } catch { }
    state.stats = freshStats(); state.resumable = false; state.stopReason = ''; state.inFlight = null;
    if (state.restoreCfg) { Object.assign(cfg, state.restoreCfg); state.restoreCfg = null; }
    save(true); render();
  }

  const saved = load();
  if (saved) {
    Object.assign(cfg, saved.cfg || {});
    state.stats = { ...freshStats(), ...(saved.stats || {}) };
    state.stopReason = saved.stopReason || '';
    state.restoreCfg = saved.restoreCfg || null;
    if (saved.measure) core.measure.restore(saved.measure);
    Object.assign(state.quarantine, saved.quarantine || {});
    if (saved.cfg && !('pace' in saved.cfg)) {
      cfg.building = 'auto';
      if (typeof saved.cfg.minMoney === 'number' && saved.cfg.minMoney !== DEFAULTS.minMoney) cfg.autoFloor = saved.cfg.minMoney;
    }
    for (const k of ['delayMs', 'jitterMinMs', 'jitterMaxMs']) delete cfg[k];
    if (saved.running) { state.resumable = true; state.stopReason = 'interrupted (page reloaded)'; state.inFlight = saved.inFlight ?? null; }
  }

  const RUN_ONLY = ['cycles', 'maxSpend'];
  function exportCfg() { return { cfg: Object.fromEntries(Object.entries(cfg).filter(([k]) => !RUN_ONLY.includes(k))) }; }
  function importCfg(o) {
    if (state.running || state.active) throw new Error('stop the CD Farm run first');
    const applied = [], skipped = [];
    for (const [k, v] of Object.entries(o?.cfg ?? {})) {
      if (k in cfg && !RUN_ONLY.includes(k) && (k === 'building' ? isBuilding(v) : k === 'region' ? v === 'auto' || [0, 1, 2, 3].includes(v) : typeof v === typeof cfg[k] && !Number.isNaN(v)) && (k !== 'pace' || v in PACE) && (k !== 'land' || v === 'off' || v === 'plan') && (!['batch', 'maxTypes'].includes(k) || v >= 1)) { cfg[k] = v; applied.push(k); } else skipped.push(k);
    }
    save(true); render();
    return { applied, skipped };
  }
  function resetCfg() {
    if (state.running || state.active) throw new Error('stop the CD Farm run first');
    if (state.resumable) throw new Error('discard or resume the interrupted CD Farm run first');
    for (const k of Object.keys(DEFAULTS)) if (!RUN_ONLY.includes(k)) cfg[k] = DEFAULTS[k];
    save(true); render();
  }

  ui = createCdFarmUi({
    core, W, ctx,
    actions: { start, resume, stop, reset, exportCfg, importCfg, resetCfg },
  });

  const onPageHide = () => flushSave();
  if (HAS_DOM && typeof addEventListener === 'function') addEventListener('pagehide', onPageHide);
  W.cdFarm = {
    read, status, start, resume, stop, reset, panel: ui.panel, rates, cfg, exportCfg, importCfg, resetCfg, pauseAuto,
    get running() { return state.running; },
    get active() { return state.active; },
    get resumable() { return state.resumable; },
    get farmPool() { return Object.values(this.farmUnits).reduce((a, n) => a + n, 0); },
    get farmUnits() {
      if (!(state.running || state.active || state.resumable) || ctx.region() !== 0) return {};
      const p = readPool();
      if (!p) return {};
      const out = {};
      if (isAuto()) for (const b of state.stats.types ?? []) out[b] = Math.max(0, Math.min((p.pool[b] ?? 0) - (state.stats.baseline?.[b] ?? 0), cyc.owedCap(b)));
      else out[farmId()] = Math.max(0, (p.pool[farmId()] ?? 0) - state.stats.baselinePool);
      return out;
    },
    evaluate: () => cyc.evaluateAuto(true),
    measure: () => console.table(core.measure.snapshot()),
    _setPacer: (p) => cyc.setPacer(p),
    _hist: state.hist,
    _quarantine: state.quarantine,
    _waitMax: (ms) => cyc.setWaitMaxMs(ms),
    _graceMs: (ms) => cyc.setGraceMs(ms),
    _tick: () => controllerTick(),
    _skipWaits: () => cyc.skipWaits(),
    _sample: sample,
    _newRun: () => { state.stats = freshStats(); },
    get stats() { return state.stats; },
    get building() { return farmId(); },
    _debug: () => ({ ...core.sock, ws: undefined, attached: !!core.sock.ws, inFlight: state.inFlight, phase: state.phase, active: state.active }),
    _unload: () => { if (HAS_DOM && typeof removeEventListener === 'function') removeEventListener('pagehide', onPageHide); state.unloaded = true; state.running = false; ctlTimer?.(); ctlTimer = null; flushSave(); ui.unmountUi(); },
  };

  if (HAS_DOM) (async () => {
    while (!document.querySelector('.primary-navigation') || !read()) {
      if (state.unloaded) return;
      await core.sleep(500);
    }
    ui.mountUi();
    ctlTimer = core.every(2000, () => controllerTick().catch((e) => console.error('[cdFarm]', e)));
    console.log('[cdFarm] ready. Open "CD Farm" in the sidebar, or use cdFarm.start() / cdFarm.stop()' + (state.resumable ? ' / cdFarm.resume()' : ''));
    if (state.resumable && cfg.autoResume) {
      while (!read()?.wsOpen) { if (state.unloaded) return; await core.sleep(500); }
      await core.sleep(2000);
      resume();
    }
  })();
  return W.cdFarm;
}
