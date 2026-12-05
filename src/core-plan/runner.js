export function createRunner(core, cfg, { W, store, sstore, KEY, LIVE_KEY, LOCK_KEY, TAG, TAB, UNLOCKS, view, decide, directors, memOf }) {
  let pacer = core.pacer ? core.pacer({ cmdsPerMin: cfg.cmdsPerMin }) : null;
  const cash = [];
  const pauseSent = new Map();
  let lastEngine = null;
  let running = false, stepping = false, unloaded = false, loopTimer = null;
  let last = null, fails = 0, lastSig = '', lastWait = '', lastWouldAt = {}, stopReason = '';
  const holds = new Set();

  function read(fresh = false) {
    const { ws, st, catalog, deals, engine, contracts } = core.walk(fresh);
    lastEngine = engine ?? lastEngine;
    if (!st || !catalog) return null;
    core.seeTick(st.ssi?.last_user_mutation_tick);
    return { st, catalog, ws, deals: deals ?? [], contracts, wsOpen: ws?.readyState === 1, mutTick: st.ssi?.last_user_mutation_tick ?? 0, v: view(st, catalog, deals ?? []) };
  }

  function trackCash(v, t = Date.now()) {
    if (cash.length && t - cash[cash.length - 1].t > 300000) cash.length = 0;
    if (!cash.length || t - cash[cash.length - 1].t >= 30000) cash.push({ t, m: v.money });
    while (cash.length > 1 && t - cash[1].t >= 3600000) cash.shift();
  }
  function cashTrend60(t = Date.now()) {
    const base = [...cash].reverse().find((c) => t - c.t >= 3600000), lastSample = cash[cash.length - 1];
    return base && lastSample.t > base.t ? (lastSample.m - base.m) * 3600000 / (lastSample.t - base.t) : null;
  }
  function cashDelta10() {
    const t = Date.now(), base = [...cash].reverse().find((c) => t - c.t >= 600000);
    return base && cash.length ? cash[cash.length - 1].m - base.m : null;
  }

  function context(r) {
    const ap = W.earlyGame;
    const others = core.reserves.merged();
    let apRes = others?.by?.earlyGame ?? null;
    if (!apRes) { try { apRes = ap?.reserve?.() ?? null; } catch {} }
    let floor = 0;
    for (const [n, x] of Object.entries(others?.by ?? {})) if (n !== 'corePlan') floor = Math.max(floor, x.moneyFloor ?? 0);
    const stepMem = new Map();
    const mem = (name) => {
      let cached = stepMem.get(name);
      if (!cached) {
        const base = memOf(name);
        let has = false, val;
        cached = {
          get: () => { if (!has) { val = base.get(); has = true; } return val; },
          set: (patch) => { has = false; return base.set(patch); },
        };
        stepMem.set(name, cached);
      }
      return cached;
    };
    mem._root = memOf._root ?? memOf;
    return {
      planDone: apRes ? apRes.phase === 'done' : null,
      ap: ap?.cfg ? { neverSell: [...(ap.cfg.neverSell ?? [])], cdBooster: ap.cfg.cdBooster, running: !!ap.running } : null,
      apNextTech: apRes?.nextTech && ap?.busy ? apRes.nextTech : null,
      cashDelta10: cashDelta10(), floorCents: floor + cfg.cashReserve,
      netIncomeH: (() => { const c = cashTrend60(); if (c == null) return null; let s = 0; try { s = W.cdFarm?.rates?.()?.spendH ?? 0; } catch {} return c + s * 100; })(),
      retailOk: null,
      tick: Math.max(core.nowTick(), r?.st?.ssi?.last_user_mutation_tick ?? 0),
      reserveItems: (() => { const o = {}; for (const [n, x] of Object.entries(others?.by ?? {})) if (n !== 'corePlan') for (const [i, k] of Object.entries(x.items ?? {})) o[i] = (o[i] ?? 0) + k; return o; })(),
      now: Date.now(), premium: !!r?.st?.premium, deals: r?.deals ?? [], contracts: r?.contracts ?? null,
      retailBoard: (() => { try { const j = lastEngine?.retailJson?.(); return typeof j === 'string' ? JSON.parse(j) : j ?? null; } catch { return null; } })(),
      mem, live: running && !cfg.dryRun, dryRun: cfg.dryRun, pauseSent: Object.fromEntries(pauseSent),
      mods: { cdFarm: W.cdFarm ?? null, labRunner: W.labRunner ?? null, autoSell: W.autoSell ?? null, autoUtil: W.autoUtil ?? null, autoCourier: W.autoCourier ?? null, earlyGame: W.earlyGame ?? null },
    };
  }

  const ledgerNote = (kind, text) => core.ledger.add(TAG, kind, text);

  async function sendStep(st) {
    const r = read(true);
    if (!r || !r.wsOpen) return 'down';
    await pacer?.beforeCommand?.();
    const d0 = core.markSend(r.mutTick);
    r.ws.send(JSON.stringify(st.msg));
    const ok = await core.waitConfirm({ read, d0, timeoutMs: cfg.confirmMs, pred: (x) => st.until(x.v), closed: () => { throw new Error('socket closed while waiting'); } });
    pacer?.noteConfirm?.({ ok: !!ok, rtt: core.lastRtt() });
    return !!ok;
  }

  async function perform(a) {
    if (a.run) {
      const ok = await a.run();
      if (ok === true) ledgerNote('action', a.text);
      else if (ok === false) ledgerNote('fail', 'did not work: ' + a.text + ' (' + (fails + 1) + '/' + cfg.maxFails + ')');
      return ok;
    }
    if (a.patch) {
      if (!W.earlyGame?.tune) return false;
      const rep = W.earlyGame.tune(a.patch);
      ledgerNote('action', a.text + ' (' + rep.applied.join(', ') + (rep.skipped.length ? '; skipped ' + rep.skipped.join(', ') : '') + ')');
      return true;
    }
    if (a.hold) await core.reserves.holdAll('corePlan', 'corePlan');
    try {
      for (const st of a.steps) {
        if (st.msg?.type === 'SetPaused' && st.msg.paused) pauseSent.set(st.msg.group, Date.now());
        const ok = await sendStep(st);
        if (ok === 'down') return null;
        if (!ok) { ledgerNote('fail', 'not confirmed: ' + a.text + ' (' + (fails + 1) + '/' + cfg.maxFails + ')'); return false; }
      }
      ledgerNote('action', a.text);
      return true;
    } finally {
      if (a.hold) core.reserves.releaseAll('corePlan', 'corePlan');
    }
  }

  const sigOf = (d) => [d.stage, ...d.S.map((c) => c.ok), ...d.E.map((c) => c.ok)].join('|');
  function report(d) {
    const sig = sigOf(d);
    if (sig === lastSig) return;
    lastSig = sig;
    ledgerNote('info', 'stage ' + (d.stage ?? '-') + ' | ' + d.S.map((c) => c.id + (c.ok === null ? '?' : c.ok ? '+' : '-')).join(' ') + ' | ' + d.E.map((c) => c.id + (c.ok ? '+' : '-')).join(' '));
  }

  async function step() {
    if (stepping || unloaded) return;
    stepping = true;
    try {
      const now = Date.now();
      for (const [k, ts] of pauseSent) if (now - ts > 1800000) pauseSent.delete(k);
      for (const k of Object.keys(lastWouldAt)) if (now - lastWouldAt[k] > 300000) delete lastWouldAt[k];
      const r = read(true);
      if (!r) { last = { waits: ['waiting for the game'] }; return; }
      trackCash(r.v);
      const d = decide(r.v, context(r));
      last = d; report(d);
      if (running && !cfg.dryRun) heartbeat();
      if (holds.size || !running) return;
      const a = d.actions[0];
      if (!a) {
        const w = d.waits.join(' | '), key = w.replace(/[\d,.$]+/g, '#');
        if (key !== lastWait) { lastWait = key; ledgerNote('info', 'waiting: ' + w); }
        return;
      }
      if (cfg.dryRun) {
        const t = Date.now();
        if (!(lastWouldAt[a.id] > t - 60000)) { lastWouldAt[a.id] = t; ledgerNote('info', 'dry run, would: ' + a.text); }
        return;
      }
      const ok = await perform(a);
      if (ok === true) fails = 0;
      else if (ok === false && ++fails >= cfg.maxFails) {
        stopReason = 'the server did not apply ' + cfg.maxFails + ' actions in a row';
        ledgerNote('fail', 'stopped: ' + stopReason);
        core.notify('CP', 'Core plan stopped', stopReason);
        stop();
      }
    } catch (e) {
      ledgerNote('fail', 'error: ' + (e.message ?? e));
      if (/socket closed/.test(e.message ?? '')) return;
    } finally { stepping = false; }
  }

  const heartbeat = () => { try { sstore?.setItem(LIVE_KEY, JSON.stringify({ t: Date.now() })); } catch {} takeLock(); };
  const clearLive = () => { try { sstore?.removeItem(LIVE_KEY); } catch {} };
  const lockOwner = () => { try { const l = JSON.parse(store?.getItem(LOCK_KEY) || 'null'); return l && Date.now() - l.t < 15000 ? l.tab : null; } catch { return null; } };
  const takeLock = () => { try { store?.setItem(LOCK_KEY, JSON.stringify({ tab: TAB, t: Date.now() })); } catch {} };
  const dropLock = () => { try { if (lockOwner() === TAB) store?.removeItem(LOCK_KEY); } catch {} };
  if (typeof addEventListener === 'function') addEventListener('pagehide', dropLock);

  let resumeTimer = 0, resumeLeft = 0;
  function cancelResume() { if (resumeTimer) { clearInterval(resumeTimer); resumeTimer = 0; resumeLeft = 0; } }
  function scheduleResume() {
    resumeLeft = cfg.resumeSeconds;
    ledgerNote('info', 'resuming Live after the reload in ' + resumeLeft + ' s (corePlan.cancelResume() or Alt+Shift+X cancels' + (running && cfg.dryRun ? '; it then runs as a dry run' : '; it then stays stopped') + ')');
    if (!running) step();
    resumeTimer = setInterval(() => {
      if (unloaded) return cancelResume();
      if (!running && !last?.stage) step();
      if (--resumeLeft > 0) return;
      cancelResume();
      start({ dryRun: false });
    }, 1000);
  }

  function ensureLoop() { if (!loopTimer) loopTimer = core.every(cfg.intervalMs, () => { step(); }); }
  async function hold(who) { holds.add(who); while (stepping) await core.sleep(25); }
  function release(who) { holds.delete(who); }

  function start(o = {}) {
    cancelResume();
    if (running && !(o.dryRun === false && cfg.dryRun)) return status();
    const dry = o.dryRun !== undefined ? !!o.dryRun : cfg.dryRun;
    if (!dry) {
      const owner = lockOwner();
      if (owner && owner !== TAB) { ledgerNote('fail', 'Live refused: another tab is running Core plan'); return status(); }
      const r = read(true);
      if (r) {
        const miss = core.missingFields(r.st, ['groups', 'stock', 'ssi', 'items']);
        const bad = [];
        if (miss.length) bad.push('state is missing ' + miss.join(', '));
        for (const n of [...UNLOCKS, 'Farm']) if (r.v.idB(n) == null) bad.push('no building named ' + n);
        if (bad.length) {
          cfg.dryRun = true;
          ledgerNote('fail', 'Live refused: the game data no longer looks right (' + bad.join('; ') + ')');
          running = true; ensureLoop();
          return status();
        }
      }
    }
    if (!running) cash.length = 0;
    cfg.dryRun = dry; running = true; stopReason = ''; fails = 0; lastSig = ''; lastWait = '';
    ledgerNote('info', 'started' + (dry ? ' (dry run)' : ' LIVE'));
    if (!dry) heartbeat();
    ensureLoop(); step();
    return status();
  }

  function stop() {
    cancelResume();
    if (!running) return status();
    running = false; loopTimer?.(); loopTimer = null; clearLive(); dropLock();
    ledgerNote('info', 'stopped');
    return status();
  }

  function duties() {
    return [
      { duty: 'engine items kept off the shelf (neverSell, CD booster)', owner: 'Core plan', done: true },
      { duty: 'unlocks: Assembly Plant, Retail Store, Oil Rig', owner: 'Core plan', done: true },
      { duty: 'Stage A-B land and Cotton Farms', owner: 'Core plan', done: true },
      ...directors.flatMap((d) => { try { return d.duties?.() ?? []; } catch { return []; } }),
    ];
  }

  function status() {
    const d = last;
    return {
      running, live: running && !cfg.dryRun, dryRun: cfg.dryRun, stage: d?.stage ?? null,
      lategameStage: d?.lategameStage ?? null,
      lategame: d?.L?.map((c) => c.id + ' ' + (c.ok ? 'ok' : 'NO') + ': ' + c.why) ?? [],
      achievements: d?.achievements ?? null,
      stopReason,
      start: d?.S?.map((c) => c.id + ' ' + (c.ok === null ? '?' : c.ok ? 'ok' : 'NO') + ': ' + c.why) ?? [],
      end: d?.E?.map((c) => c.id + ' ' + (c.ok ? 'ok' : 'NO') + ': ' + c.why) ?? [],
      next: d?.actions?.[0]?.text ?? null, waits: d?.waits ?? [], readouts: d?.readouts ?? {},
      land: d?.rule ? { lastAcre: d.rule.lastAcre, acresToBuy: d.rule.acresToBuy, landCost: Math.round(d.rule.landCost), tWallHours: +d.rule.tWall.toFixed(1), tWallFrom: d.rule.tWallFrom, income: Math.round(d.rule.income) } : null,
      holds: [...holds],
      resumeIn: resumeLeft,
      handedOff: !!memOf('handoff').get().stopped,
    };
  }

  function unload() {
    unloaded = true;
    running = false;
    loopTimer?.();
    cancelResume();
    loopTimer = null;
    core.reserves?.unregister('corePlan');
    dropLock();
    if (typeof removeEventListener === 'function') removeEventListener('pagehide', dropLock);
  }

  return {
    get running() { return running; },
    get busy() { return running && !cfg.dryRun; },
    get active() { return stepping; },
    plan: () => last,
    start, stop, status, duties, hold, release, cancelResume, scheduleResume,
    step, trackCash, cashTrend60,
    setPacer: (p) => { pacer = p; },
    unload,
  };
}
