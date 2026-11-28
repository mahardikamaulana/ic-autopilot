// ---- LAB RUNNER (window.labRunner) -----------------------------------------
import {
  DEFAULTS, MAX_FAILS, SESSION_ONLY, TIERS, VALID, clone,
  createLabDecider, fmtLeft, focusName, index, isNum, pick, pname, slotOf, successPct, take, tierLabel,
} from './decide.js';
import { createLabUi } from './ui.js';

export function createLabRunner(core) {
  const W = typeof window !== 'undefined' ? window : globalThis;
  if (!core) throw new Error('the shared core did not load');
  const HAS_DOM = typeof document !== 'undefined' && !!document.body;
  const store = (() => { try { return W.localStorage ?? null; } catch { return null; } })();
  const KEY = 'labRunner.v1';
  const TAG = 'LAB';
  if (W.labRunner) {
    if (W.labRunner._unload) W.labRunner._unload();
    else { W.labRunner.stop(); W.labRunner.panel(false); }
  }

  const { decide, checkGame } = createLabDecider(core);
  const fmt = core.ui.fmt;
  const cfg = clone(DEFAULTS);

  let saved = {};
  try { saved = JSON.parse(store?.getItem(KEY) || '{}') ?? {}; } catch { }
  for (const [k, v] of Object.entries(saved.cfg || {})) if (k in cfg && !SESSION_ONLY.includes(k) && VALID[k]?.(v)) cfg[k] = take(k, v);
  const mem = { counts: {}, next: 0 };
  for (const [k, v] of Object.entries(saved.mem?.counts || {})) if (Number.isInteger(+k) && isNum(v) && v > 0) mem.counts[k] = v;
  if (Number.isInteger(saved.mem?.next) && saved.mem.next >= 0) mem.next = saved.mem.next;

  const state = {
    unloaded: false,
    running: false,
    active: false,
    stopReason: '',
    stopFailed: false,
    fails: 0,
    lastNote: '',
    wouldSig: '',
    sess: { started: 0, claimed: 0 },
  };
  const cool = new Map();
  const cooling = (key) => (cool.get(key)?.until ?? 0) > Date.now();
  let ui = null;
  const render = () => ui?.render();

  function save() {
    if (state.unloaded) return;
    const persistable = clone(Object.fromEntries(Object.entries(cfg).filter(([k]) => !SESSION_ONLY.includes(k))));
    try { store?.setItem(KEY, JSON.stringify({ cfg: persistable, mem, live: state.running && !cfg.dryRun })); } catch { }
  }

  class ConnError extends Error { }
  function read(fresh = false) {
    const { ws, st, catalog } = core.walk(fresh);
    if (!st || !catalog) return null;
    return { st, catalog, mutTick: st.ssi?.last_user_mutation_tick ?? 0, wsOpen: ws?.readyState === 1, ws };
  }
  function mustRead(fresh = false) {
    const r = read(fresh);
    if (!r) throw new ConnError('game state not found');
    return r;
  }
  function liveBlocked() {
    if (!HAS_DOM || cfg.dryRun) return '';
    const r = read(true);
    if (!r) return 'the game state was not found';
    const bad = checkGame(r.st, r.catalog);
    return bad.length ? 'the game data no longer looks like what this script expects (' + bad.join('; ') + ')' : '';
  }

  const sleep = core.sleep;
  const jitter = () => {
    const lo = Math.max(0, cfg.jitterMinMs || 0), hi = Math.max(lo, cfg.jitterMaxMs || 0);
    return sleep(lo + Math.random() * (hi - lo));
  };
  let kick = null;
  const nap = (ms) => /** @type {Promise<void>} */ (new Promise((res) => {
    function done() { if (kick === done) kick = null; res(); }
    kick = done;
    sleep(ms).then(done);
  }));
  function send(msg) {
    const r = mustRead(true);
    if (!r.wsOpen) throw new ConnError('socket not open');
    const d = core.markSend(r.mutTick);
    r.ws.send(JSON.stringify(msg));
    return d;
  }
  const waitConfirm = (pred, d0) => core.waitConfirm({ read, pred, d0, timeoutMs: cfg.timeoutMs, closed: () => { throw new ConnError('socket closed while waiting'); } });
  const confirmed = (a) => (a.kind === 'claim'
    ? (r) => !(r.st.pending_results ?? []).some((p) => p.tick === a.tick)
    : (r) => slotOf(r.st, a.region) != null);

  const note = (line) => { if (line !== state.lastNote) { state.lastNote = line; console.log('[labRunner] ' + line); } };
  const doneText = (a) => (a.kind === 'claim' ? 'claimed ' + a.label + (a.reward ? ': ' + a.reward : '') : `started ${a.label} in ${a.regionName} (${a.pct}% success)`);

  function wouldSend(d) {
    const sig = d.actions.map((a) => JSON.stringify(a.msg)).join('|');
    if (sig === state.wouldSig) return;
    state.wouldSig = sig;
    for (const a of d.actions) {
      const line = 'would send ' + JSON.stringify(a.msg) + ' — ' + a.reason;
      console.log('[labRunner] ' + line);
      core.ledger.add(TAG, 'info', line);
    }
  }

  async function pass() {
    const r = mustRead();
    if (!r.wsOpen) throw new ConnError('socket not open');
    const d = decide(r.st, r.catalog, cfg, mem);
    if (cfg.dryRun) { wouldSend(d); return 'idle'; }
    if (!d.actions.some((x) => !cooling(x.key))) return 'idle';
    await jitter();
    if (!state.running) return 'idle';
    const r2 = mustRead(true);
    const a = /** @type {any} */ (decide(r2.st, r2.catalog, cfg, mem).actions.find((x) => !cooling(x.key)));
    if (!a) return 'idle';
    const d0 = send(a.msg);
    if (await waitConfirm(confirmed(a), d0)) {
      state.fails = 0;
      cool.delete(a.key);
      if (a.kind === 'claim') state.sess.claimed++;
      else {
        state.sess.started++;
        mem.counts[a.product] = (mem.counts[a.product] ?? 0) + 1;
        if (a.index != null) mem.next = (a.index + 1) % cfg.list.length;
      }
      save();
      console.log('[labRunner] ' + doneText(a));
      core.ledger.add(TAG, 'action', doneText(a));
      return 'sent';
    }
    const c = cool.get(a.key) ?? { n: 0 };
    c.n++; c.until = Date.now() + Math.min(600000, 30000 * 2 ** (c.n - 1));
    cool.set(a.key, c);
    core.ledger.add(TAG, 'fail', `not confirmed: ${a.reason}; trying again in ${Math.round((c.until - Date.now()) / 1000)} s`);
    if (core.link().state === 'open' && ++state.fails >= MAX_FAILS) { state.fails = 0; core.ledger.add(TAG, 'fail', `${MAX_FAILS} commands in a row were not confirmed: the run goes on, each command on its own backoff`); }
    return 'sent';
  }

  async function loop() {
    state.active = true;
    let errors = 0;
    while (state.running) {
      let pause = cfg.intervalMs;
      try {
        if ((await pass()) === 'sent') pause = cfg.delayMs;
        errors = 0;
      } catch (e) {
        if (e instanceof ConnError) { note(e.message + ': waiting for the game connection'); pause = 2000; }
        else {
          console.warn('[labRunner]', e);
          core.ledger.add(TAG, 'fail', 'error: ' + e.message);
          if (++errors >= MAX_FAILS) { errors = 0; pause = 600000; core.ledger.add(TAG, 'fail', `${MAX_FAILS} errors in a row: the run pauses 10 min, then goes on`); }
        }
      }
      if (state.running) await nap(pause);
    }
    state.running = false; state.active = false;
    if (state.unloaded) return;
    save();
    console.log(`[labRunner] stopped: ${state.stopReason}`);
    core.ledger.add(TAG, state.stopFailed ? 'fail' : 'info', `stopped: ${state.stopReason}`);
    if (state.stopFailed) core.notify(TAG, 'Lab runner stopped', state.stopReason);
    render();
  }

  function start(opts = {}) {
    if (state.running) return console.warn('[labRunner] already running');
    if (state.active) return console.warn('[labRunner] the previous run is still finishing its step; try again in a moment');
    for (const [k, v] of Object.entries(opts)) {
      const ok = k === 'dryRun' ? typeof v === 'boolean' : k in cfg && !!VALID[k]?.(v);
      if (ok) cfg[k] = take(k, v); else console.warn(`[labRunner] ignored ${k}: not a setting, or not a valid value for it`);
    }
    if (!cfg.dryRun) {
      const why = liveBlocked();
      if (why) {
        cfg.dryRun = true;
        console.warn('[labRunner] Live refused: ' + why + '. Starting as a dry run.');
        core.toast('Live refused: the game data changed. Started as a dry run (see the console).', 'error');
        core.ledger.add(TAG, 'fail', 'Live refused: ' + why);
      }
    }
    state.running = true; state.stopReason = ''; state.stopFailed = false; state.fails = 0; state.lastNote = ''; state.wouldSig = '';
    cool.clear(); state.sess.started = state.sess.claimed = 0;
    save();
    console.log(`[labRunner] start (${cfg.dryRun ? 'DRY RUN: start({ dryRun: false }) to send' : 'LIVE'})`);
    core.ledger.add(TAG, 'info', `started (${cfg.dryRun ? 'dry run' : 'live'}): ${cfg.mode === 'list' ? 'custom list' : cfg.mode === 'modules' ? 'module fabrication' : 'process study'}, ${cfg.tierMode === 'best' ? 'best value tier' : 'Tier ' + TIERS[cfg.tierMode - 1].name}, keeps ${fmt(cfg.mdReserve)} MD`);
    loop();
    render();
  }

  function stop() {
    if (state.running) { state.stopReason = 'stopped by you'; console.log('[labRunner] stopping'); }
    state.running = false;
    kick?.();
    render();
  }

  function exportCfg() {
    return { cfg: clone(Object.fromEntries(Object.entries(cfg).filter(([k]) => !SESSION_ONLY.includes(k)))) };
  }
  function importCfg(o) {
    if (state.running && !cfg.dryRun) throw new Error('stop the live run first');
    const applied = [], skipped = [];
    for (const [k, v] of Object.entries(o?.cfg ?? {})) {
      if (k in cfg && !SESSION_ONLY.includes(k) && VALID[k]?.(v)) { cfg[k] = take(k, v); applied.push(k); } else skipped.push(k);
    }
    save(); render();
    return { applied, skipped };
  }
  function resetCfg() {
    if (state.running && !cfg.dryRun) throw new Error('stop the live run first');
    for (const k of Object.keys(DEFAULTS)) if (!SESSION_ONLY.includes(k)) cfg[k] = clone(DEFAULTS[k]);
    save(); render();
  }

  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const slotLine = (ix, p) => `${pname(ix, p.product)} · ${focusName(p.context)} · ${tierLabel(p.tier)} · ` + (p.remaining != null ? fmtLeft(p.remaining) + ' left' : 'queued');

  function summary(r) {
    const d = decide(r.st, r.catalog, cfg, mem);
    const ix = index(r.catalog);
    const rows = d.regions.map((x) => ({ name: x.name, busy: !!x.slot, catalyst: x.catalyst, text: x.slot ? slotLine(ix, x.slot) : x.start ? 'ready: ' + x.start.label : x.wait }));
    return { d, ix, rows, busy: rows.filter((x) => x.busy).length, total: rows.length };
  }
  function successInfo(r, sum) {
    const d = sum.d;
    const p = cfg.mode === 'list' ? pick(r.st, sum.ix, cfg, mem.counts, mem.next) : null;
    const focus = p && !p.wait ? p.focus : cfg.mode === 'modules' ? 1 : 0;
    const setting = p && !p.wait && p.tier !== 'default' ? p.tier : cfg.tierMode;
    const pct = (t) => successPct(t, focus, d.bonus);
    const fixed = TIERS[setting - 1];
    return {
      text: fixed ? `${pct(setting - 1)}% (Tier ${fixed.name})` : 'Tier ' + TIERS.map((k, t) => `${k.name} ${pct(t)}%`).join(' · '),
      note: `${focusName(focus)}; bonus +${d.bonus}% (${d.labs} Lab${d.labs === 1 ? '' : 's'}${d.insight ? ` + ${d.insight}% Insightful` : ''}). Leaves out the Research Database megaproject bonus (+10).`,
    };
  }
  function tone() {
    if (state.running) return cfg.dryRun ? 'wait' : 'run';
    return state.stopFailed ? 'err' : '';
  }
  function stateText(sum) {
    if (state.running) {
      const d = sum?.d;
      const next = !d ? 'running' : d.actions.length ? 'next: ' + d.actions[0].reason : 'waiting: ' + d.wait;
      return (cfg.dryRun ? 'Dry run. ' : '') + cap(next);
    }
    return state.stopReason ? 'Stopped: ' + state.stopReason : 'Idle. Press Start.';
  }
  function status() {
    const r = read();
    if (!r) return console.error('[labRunner] game state not found');
    const sum = summary(r), info = successInfo(r, sum), t = {};
    if (sum.total) for (const x of sum.rows) t[x.name] = x.text; else t.Labs = 'none built yet';
    t['Results waiting'] = sum.d.pending + (cfg.autoClaim ? '' : ' (auto-claim off)');
    t.MD = `${fmt(sum.d.md)} (keeps ${fmt(cfg.mdReserve)})`;
    t.RD = fmt(sum.d.rd);
    t.Catalyst = sum.rows.map((x) => `${x.name} ${fmt(x.catalyst)}`).join(', ') || '-';
    t.Success = info.text + ' · ' + info.note;
    t.State = stateText(sum);
    console.table(t);
  }

  ui = createLabUi({
    core,
    hasDom: HAS_DOM,
    store,
    api: { cfg, mem, state, read, save, start, stop, exportCfg, importCfg, resetCfg, summary, successInfo, tone, stateText },
  });

  W.labRunner = {
    start, stop, status, panel: ui.panel, read, cfg, exportCfg, importCfg, resetCfg,
    get running() { return state.running; },
    get active() { return state.active; },
    get stopReason() { return state.stopReason; },
    get mem() { return mem; },
    _decide: (st, catalog, cfgIn = cfg, memIn = mem) => decide(st, catalog, cfgIn, memIn),
    _unload: () => { state.unloaded = true; state.running = false; kick?.(); if (HAS_DOM) ui.unmountUi(); },
  };

  if (HAS_DOM) (async () => {
    while (!document.querySelector('.primary-navigation') || !read()) {
      if (state.unloaded) return;
      await sleep(500);
    }
    if (state.unloaded) return;
    ui.mountUi();
    if (cfg.keepLive && saved.live === true && !state.running) start({ dryRun: false });
    console.log('[labRunner] ready (live by default). Open "Lab" in the sidebar, or labRunner.status() / labRunner.start() (live) / labRunner.start({ dryRun: true })');
  })();
  return W.labRunner;
}
