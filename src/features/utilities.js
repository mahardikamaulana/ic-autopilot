// ---- AUTO UTILITIES (window.autoUtil) ------------------------------------
export function createAutoUtil(core) {
  const W = typeof window !== 'undefined' ? window : globalThis;
  if (!core) throw new Error('the shared core did not load');
  const HAS_DOM = typeof document !== 'undefined' && !!document.body;
  const KEY = 'autoUtil.v1';
  const TAG = 'AU';
  if (W.autoUtil?._unload) W.autoUtil._unload();
  let unloaded = false;
  const h = core.h;

  const UTILS = {
    power: { unit: 'MW', rate: 1000, max: 200, tile: 'Load', noun: 'grid service' },
    water: { unit: 'kL', rate: 400, max: 500, tile: 'Supply', noun: 'waterworks' },
  };
  const NAMES = Object.keys(UTILS);
  const RATES = { power: 1000, water: 400, bandwidth: 1500 };
  const BILL_TICKS = 1200;
  const PRE_EVENT_TICKS = 14400;
  const MAX_FAILS = 3;
  const cfg = { cycleMs: 2000, confirmMs: 10000, backoffMs: 5000, lowerWindowTicks: 120, raiseHoldTicks: 60 };
  const conf = { power: { on: false, spare: 0 }, water: { on: false, spare: 0 }, holdMin: 10, contractLeadMin: 30 };
  const { regionName } = core;
  const usd = (c) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const toInt = (v, lo, hi, dflt) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : dflt; };

  const persistable = () => ({ power: { ...conf.power }, water: { ...conf.water }, holdMin: conf.holdMin, contractLeadMin: conf.contractLeadMin });
  function apply(o) {
    const applied = [], skipped = [];
    if (!o || typeof o !== 'object') return { applied, skipped: ['not an object'] };
    for (const u of NAMES) {
      const x = o[u];
      if (x == null) continue;
      if (typeof x !== 'object') { skipped.push(u); continue; }
      if (typeof x.on === 'boolean') { if (conf[u].on !== x.on) { conf[u].on = x.on; resetUtil(u); } applied.push(u + '.on'); } else if ('on' in x) skipped.push(u + '.on');
      if ('spare' in x) { const n = toInt(x.spare, 0, UTILS[u].max, null); if (n == null) skipped.push(u + '.spare'); else { conf[u].spare = n; applied.push(u + '.spare'); } }
    }
    if ('holdMin' in o) { const n = toInt(o.holdMin, 1, 120, null); if (n == null) skipped.push('holdMin'); else { conf.holdMin = n; applied.push('holdMin'); } }
    if ('contractLeadMin' in o) { const n = toInt(o.contractLeadMin, 0, 1440, null); if (n == null) skipped.push('contractLeadMin'); else { conf.contractLeadMin = n; applied.push('contractLeadMin'); } }
    return { applied, skipped };
  }
  function save() { core.settings(KEY).save(persistable()); }
  function restore() { try { apply(core.settings(KEY).load()); } catch { } }

  function read(fresh = false) {
    const { ws, st, catalog, contracts, engine } = core.walk(fresh);
    if (!st || !catalog) return null;
    core.seeTick(st.ssi?.last_user_mutation_tick);
    const tick = core.nowTick();
    let flows = [];
    try { if ((st.lines ?? []).length && tick > 0 && typeof engine?.lineFlows === 'function') flows = JSON.parse(engine.lineFlows(BigInt(tick))) ?? []; } catch { flows = []; }
    return { st, catalog, contracts, flows, ws, wsOpen: ws?.readyState === 1, tick, mutTick: st.ssi?.last_user_mutation_tick ?? 0, priceMult: core.powerPriceMult?.() ?? 1, pev: core.powerEvent?.(engine, tick) ?? null };
  }

  function measure(util, region, st, catalog, tick, contracts, flows = [], ev = null) {
    const m = core.powerMeasure(util, region, st, catalog, tick, contracts, flows, ev, conf.contractLeadMin), a = asks.get(util + ':' + region);
    m.asked = a && tick < a.until ? a.mw : 0;
    m.need += m.asked;
    return m;
  }
  const asks = new Map();
  const powerHolds = new Map();
  function ask(util, region, mw, tick, ticks = 600) { if (mw > 0) asks.set(util + ':' + region, { mw, until: tick + ticks }); else asks.delete(util + ':' + region); }
  function holdPower(region, untilTick) { powerHolds.set(Number(region), Number(untilTick) || 0); }
  function clearHold(region) { powerHolds.delete(Number(region)); }

  function eventPlan(pev, tick) {
    if (!pev || !(tick > 0) || !(pev.end > tick) || pev.mult === 1) return null;
    const mult = pev.mult, end = pev.end;
    if (pev.start <= tick) return mult > 1 ? { mode: 'dear', end, mult } : end - tick > cfg.lowerWindowTicks ? { mode: 'cheap', end, mult } : null;
    if (mult > 1 && pev.start - tick <= PRE_EVENT_TICKS) return { mode: pev.start - tick <= cfg.lowerWindowTicks ? 'dear' : 'pre', end, mult };
    return null;
  }
  const ticksText = (t) => { const m = Math.max(1, Math.ceil(t / 120)); return m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '') : m + ' min'; };
  function eventLine(pev, tick) {
    if (!pev || !(tick > 0) || !(pev.end > tick)) return '';
    const x = 'NPC power x' + pev.mult + (pev.title ? ' (' + pev.title + ')' : '');
    return pev.start <= tick ? 'Event now: ' + x + ', ' + ticksText(pev.end - tick) + ' left' : 'Upcoming event: ' + x + ' in ' + ticksText(pev.start - tick);
  }

  function wantOf(m, spare = 0) {
    const u = UTILS[m.util];
    const raw = m.need > 0 ? Math.ceil(m.need - 1e-9) + spare : 0;
    return { want: Math.min(u.max, raw), over: raw > u.max ? raw : 0 };
  }

  function billsOf(st, mult = 1) {
    let t = (st.isp ?? 0) * RATES.bandwidth;
    for (const o of Object.values(st.subscriptions ?? {})) for (const [k, l] of Object.entries(o ?? {})) t += (l ?? 0) * (RATES[k] ?? 0) * (k === 'power' ? Math.max(1, mult) : 1);
    return t;
  }

  function decide({ util, have, want, peak, observedMs, holdMs, money, bills = 0, ticksToBill, canLower = true, lowerWindowTicks = cfg.lowerWindowTicks, urgent = null, mult = 1, raiseHoldTicks = cfg.raiseHoldTicks, keepWhy = null }) {
    const rate = UTILS[util].rate * (util === 'power' ? Math.max(1, mult) : 1);
    if (want > have && urgent != null && urgent <= have && ticksToBill != null && ticksToBill < raiseHoldTicks) return { kind: 'hold', why: 'raising for stalled groups after the bill' };
    if (want > have) {
      const afford = have + Math.floor(Math.max(0, money - bills) / (2 * rate));
      const level = Math.min(want, afford);
      if (level <= have) return { kind: 'broke', level: want };
      return { kind: 'raise', level, partial: level < want };
    }
    if (peak < have) {
      if (!canLower) return { kind: 'hold', why: 'contracts not readable' };
      if (keepWhy) return { kind: 'hold', why: keepWhy };
      if (observedMs < holdMs) return { kind: 'hold', why: 'watching the load first' };
      if (ticksToBill != null && ticksToBill > lowerWindowTicks) return { kind: 'hold', why: 'lowering just before the next bill', level: peak };
      return { kind: 'lower', level: peak };
    }
    return { kind: 'ok' };
  }

  function raiseRoom(util, region, st, now = Date.now()) {
    if (!conf[util]?.on) return 0;
    const c = ctl.get(util + ':' + region);
    if (c && now < c.retryAt) return 0;
    const mult = core.powerPriceMult?.() ?? 1, rate = UTILS[util].rate * (util === 'power' ? Math.max(1, mult) : 1);
    const have = st.subscriptions?.[String(region)]?.[util] ?? 0, money = st.items?.[0] ?? 0;
    return Math.max(0, Math.min(UTILS[util].max - have, Math.floor(Math.max(0, money - billsOf(st, mult)) / (2 * rate))));
  }

  const ctl = new Map();
  const info = { power: [], water: [] };
  let loopTimer = null, busy = false;
  const anyOn = () => NAMES.some((u) => conf[u].on);
  const unit = (u) => UTILS[u].unit;

  function resetUtil(util) { for (const k of [...ctl.keys()]) if (k.startsWith(util + ':')) ctl.delete(k); info[util] = []; }

  function regionsOf(util, st) {
    const s = new Set();
    for (const g of Object.values(st.groups ?? {})) s.add(g.region ?? 0);
    for (const [r, o] of Object.entries(st.subscriptions ?? {})) if ((o?.[util] ?? 0) > 0) s.add(Number(r));
    for (const k of asks.keys()) { const [u, r] = k.split(':'); if (u === util) s.add(Number(r)); }
    return [...s].sort((a, b) => a - b);
  }

  async function setLevel(util, region, level) {
    const r = read(true);
    if (!r || !r.wsOpen) return 'down';
    const d0 = core.markSend(r.mutTick);
    r.ws.send(JSON.stringify({ type: 'SetSubscription', region, utility: util, level }));
    const ok = await core.waitConfirm({
      read, d0, timeoutMs: cfg.confirmMs,
      pred: (x) => (x.st.subscriptions?.[String(region)]?.[util] ?? 0) === level,
      closed: () => { throw new Error('socket closed while waiting'); },
    });
    return !!ok;
  }

  async function step(now = Date.now()) {
    if (busy || unloaded) return;
    busy = true;
    try {
      let r = read(true);
      if (r?.tick > 0) {
        for (const [k, a] of asks) if (a.until <= r.tick) asks.delete(k);
        for (const [k, until] of powerHolds) if (until <= r.tick) powerHolds.delete(k);
      }
      for (const util of NAMES) {
        if (!conf[util].on) { info[util] = []; continue; }
        if (!r) { info[util] = [{ text: 'Waiting for the game', tone: 'muted' }]; continue; }
        const out = [];
        for (const region of regionsOf(util, r.st)) {
          if (unloaded || !conf[util].on) break;
          const row = await tend(util, region, r, now);
          out.push(row);
          if (row.sent) r = read(true) ?? r;
        }
        info[util] = conf[util].on ? out : [];
      }
      render();
    } catch (e) { console.error('[autoUtil]', e); }
    finally { busy = false; }
  }

  /** @returns {Promise<any>} */
  async function tend(util, region, r, now) {
    const key = util + ':' + region, u = UTILS[util];
    let c = ctl.get(key);
    if (!c) ctl.set(key, c = { samples: [], first: now, fails: 0, retryAt: 0 });
    const ev = util === 'power' ? eventPlan(r.pev, r.tick) : null;
    const m = measure(util, region, r.st, r.catalog, r.tick, r.contracts, r.flows, ev);
    if (c.mode !== m.mode) { c.mode = m.mode; c.samples = []; }
    const evNote = !m.mode ? '' : m.mode === 'pre' ? ' · keeping batteries for NPC power x' + ev.mult : m.mode === 'dear' ? ' · on batteries during NPC power x' + ev.mult : ' · filling batteries at NPC power x' + ev.mult;
    const { want, over } = wantOf(m, conf[util].spare);
    const urgent = wantOf({ ...m, need: m.need - m.waiting - m.ending }, conf[util].spare).want;
    const mult = util === 'power' ? Math.max(1, r.priceMult ?? 1) : 1;
    const holdMs = conf.holdMin * 60000;
    const boughtIn = m.imported ?? 0;
    c.samples.push({ t: now, gross: want + boughtIn });
    while (c.samples.length > 1 && c.samples[0].t < now - holdMs) c.samples.shift();
    const peak = Math.min(u.max, Math.max(0, Math.max(...c.samples.map((s) => s.gross)) - boughtIn));
    const money = r.st.items?.[0] ?? 0, bills = billsOf(r.st, r.priceMult ?? 1);
    const ticksToBill = r.tick > 0 ? BILL_TICKS - (r.tick % BILL_TICKS) : null;
    const d = decide({ util, have: m.have, want, peak, observedMs: now - c.first, holdMs, money, bills, ticksToBill, canLower: Array.isArray(r.contracts), urgent, mult, keepWhy: m.mode === 'pre' ? 'keeping spare for the batteries before NPC power x' + ev.mult : null });
    const where = regionName(region);
    const row = { region, util, have: m.have, need: m.need, want, kind: d.kind };
    if (util === 'power' && (powerHolds.get(region) ?? 0) > r.tick && d.kind === 'raise') {
      return { ...row, text: 'Held by endgame achievement pass', tone: 'muted' };
    }
    if (d.kind === 'raise' || d.kind === 'lower') {
      if (now < c.retryAt) return { ...row, text: 'Retrying in ' + Math.ceil((c.retryAt - now) / 1000) + ' s', tone: 'warn' };
      const was = m.have;
      const res = await setLevel(util, region, d.level);
      if (res === 'down') return { ...row, text: 'Waiting for the game connection', tone: 'muted' };
      if (res === true) {
        c.fails = 0; c.retryAt = 0;
        const why = d.kind === 'raise' ? 'need ' + Math.ceil(m.need) + (d.partial ? ', cash pays for ' + d.level + ' only' : '') : 'highest need in the last ' + conf.holdMin + ' min: ' + peak;
        core.ledger.add(TAG, 'action', where + ' ' + util + ' ' + u.noun + ' ' + was + ' → ' + d.level + ' ' + unit(util) + ' (' + why + ')');
        return { ...row, have: d.level, sent: true, text: (d.kind === 'raise' ? 'Raised to ' : 'Lowered to ') + d.level + ' ' + unit(util) + evNote, tone: 'good' };
      }
      if (core.link().state !== 'open') return { ...row, text: 'Waiting for the game connection', tone: 'muted' };
      c.fails++;
      c.retryAt = now + Math.min(60000, cfg.backoffMs * 2 ** c.fails);
      core.ledger.add(TAG, 'fail', 'not confirmed: ' + util + ' to ' + d.level + ' ' + unit(util) + ' (' + c.fails + '/' + MAX_FAILS + ')');
      if (c.fails >= MAX_FAILS) {
        c.fails = 0; c.retryAt = now + 600000;
        core.ledger.add(TAG, 'fail', 'Auto ' + util + ': the server did not apply ' + MAX_FAILS + ' changes in a row; it retries every 10 min');
        renderAll();
      }
      return { ...row, sent: true, text: 'Change not confirmed (' + c.fails + '/' + MAX_FAILS + ')', tone: 'warn' };
    }
    c.fails = 0; c.retryAt = 0;
    const lowNote = m.need < 0 ? ' (surplus ' + Math.round(-m.need) + ')' : '';
    const boughtNote = m.imported > 0 ? ' + ' + m.imported + ' ' + unit(util) + ' bought' : '';
    const skipped = [];
    if (m.unequipped > 0) skipped.push(Math.ceil(m.unequipped - 1e-9) + ' ' + unit(util) + ' unequipped');
    if (m.starved > 0) skipped.push(Math.ceil(m.starved - 1e-9) + ' ' + unit(util) + ' missing inputs');
    const skipNote = skipped.length ? ' · ignored ' + skipped.join(', ') : '';
    if (d.kind === 'broke') return { ...row, text: 'Needs ' + want + ' ' + unit(util) + ' but cash cannot cover the upfront ' + usd((want - m.have) * u.rate * mult) + ' and the next bill' + (mult > 1 ? ' (NPC power x' + mult + ')' : ''), tone: 'warn' };
    if (over) return { ...row, text: 'Needs ' + Math.ceil(over) + ' ' + unit(util) + ', the cap is ' + u.max, tone: 'warn' };
    if (d.kind === 'hold') return { ...row, text: 'Holding ' + m.have + ' ' + unit(util) + boughtNote + ': ' + d.why + skipNote, tone: 'muted' };
    return { ...row, text: 'Following the load: ' + m.have + ' ' + unit(util) + boughtNote + ' for ' + Math.max(0, Math.ceil(m.need + m.imported)) + ' needed' + lowNote + evNote + skipNote, tone: 'muted' };
  }

  function ensureLoop() {
    if (anyOn() && !loopTimer && !unloaded) { loopTimer = core.every(cfg.cycleMs, step); }
    else if (!anyOn() && loopTimer) { loopTimer(); loopTimer = null; }
  }

  function set(util, on) {
    if (!UTILS[util]) throw new Error('utility must be one of ' + NAMES.join(', '));
    on = !!on;
    if (conf[util].on === on) return on;
    conf[util].on = on; save();
    resetUtil(util);
    core.ledger.add(TAG, 'info', 'Auto ' + util + (on ? ' on' : ' off'));
    ensureLoop();
    renderAll();
    return on;
  }
  function stop() { for (const u of NAMES) set(u, false); }
  function status() { return NAMES.map((u) => u + ': ' + (conf[u].on ? (info[u].map((x) => (x.region != null ? regionName(x.region) + ' ' : '') + x.text).join('; ') || 'on') : 'off')).join(' | '); }

  const CSS = '.au-host{position:relative}' +
    '.au-sw{position:absolute;top:8px;right:10px;display:inline-flex;align-items:center;gap:6px;font-size:11px;color:var(--ink-2,#b6b6ba);cursor:pointer;user-select:none}' +
    '.au-sw input{position:absolute;opacity:0;width:0;height:0}' +
    '.au-track{width:26px;height:14px;border-radius:7px;background:var(--surface-3,#27272a);border:1px solid var(--border,rgba(255,255,255,.18));position:relative;transition:background .15s}' +
    '.au-track::after{content:"";position:absolute;top:1px;left:1px;width:10px;height:10px;border-radius:50%;background:var(--ink-2,#b6b6ba);transition:transform .15s}' +
    '.au-sw input:checked+.au-track{background:var(--status-good,#22b573);border-color:transparent}.au-sw input:checked+.au-track::after{transform:translateX(12px);background:#fff}' +
    '.au-sw input:focus-visible+.au-track{outline:2px solid var(--accent,#5b8def);outline-offset:2px}' +
    '.au-note{margin-top:6px;font-size:11px;line-height:1.4;color:var(--muted,#808086)}.au-note.warn{color:var(--status-warn,#f2a93b)}.au-note.good{color:var(--status-good,#22b573)}' +
    '@media (prefers-reduced-motion:reduce){.au-track,.au-track::after{transition:none}}';

  let styleEl = null, obs = null, tickTimer = null, passTimer = 0, mounted = false, hadInjected = false;

  function inject() {
    if (!HAS_DOM || unloaded || !mounted || core.ui.isHidden?.()) return;
    const tiles = document.querySelectorAll('.stat-grid > .tile');
    if (!tiles.length) {
      if (hadInjected) {
        document.querySelectorAll('[data-au],[data-au-note],[data-au-ev]').forEach((e) => e.remove());
        hadInjected = false;
      }
      return;
    }
    const tileMap = new Map();
    for (const t of tiles) {
      const label = t.querySelector(':scope > .label')?.textContent.trim();
      if (label) tileMap.set(label, t);
    }
    for (const util of NAMES) {
      const tile = tileMap.get(UTILS[util].tile) ?? null;
      if (hadInjected || !tile) {
        for (const el of document.querySelectorAll('[data-au="' + util + '"],[data-au-note="' + util + '"],[data-au-ev="' + util + '"]')) if (el.parentElement !== tile) el.remove();
      }
      if (!tile) continue;
      hadInjected = true;
      if (!tile.classList.contains('au-host')) tile.classList.add('au-host');
      let sw = tile.querySelector(':scope > [data-au="' + util + '"]'), note = /** @type {HTMLElement | null} */ (tile.querySelector(':scope > [data-au-note="' + util + '"]'));
      if (!sw) {
        const box = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Auto ' + UTILS[util].noun + ' (' + util + ')', onchange: (e) => set(util, e.target.checked) });
        sw = h('label', { class: 'au-sw', 'data-au': util, title: 'Keep the ' + UTILS[util].noun + ' subscription at what the groups need: up at once, down when the load has stayed low' },
          box, h('span', { class: 'au-track' }), h('span', {}, 'Auto'));
        tile.append(sw);
      }
      if (!note) { note = h('div', { class: 'au-note', 'data-au-note': util }); tile.append(note); }
      const box = sw.querySelector('input');
      if (box.checked !== conf[util].on) box.checked = conf[util].on;
      const rows = info[util];
      const text = !conf[util].on ? '' : (rows.length ? rows.map((x) => (rows.length > 1 && x.region != null ? regionName(x.region) + ': ' : '') + x.text).join(' · ') : 'Auto is on');
      const tone = rows.find((x) => x.tone === 'warn') ? 'warn' : rows.find((x) => x.tone === 'good') ? 'good' : '';
      if (note.textContent !== text) note.textContent = text;
      const cls = 'au-note' + (tone ? ' ' + tone : '');
      if (note.className !== cls) note.className = cls;
      if (note.hidden !== !text) note.hidden = !text;
      if (util !== 'power') continue;
      let evEl = /** @type {HTMLElement | null} */ (tile.querySelector(':scope > [data-au-ev="power"]'));
      if (!evEl) { evEl = h('div', { class: 'au-note', 'data-au-ev': 'power' }); tile.append(evEl); }
      const evText = eventLine(core.powerEvent?.(), core.nowTick());
      if (evEl.textContent !== evText) evEl.textContent = evText;
      if (evEl.hidden !== !evText) evEl.hidden = !evText;
    }
  }
  const hasTarget = () => !!document.querySelector('.stat-grid > .tile');
  const render = () => { if (mounted && !unloaded) inject(); };
  const flushPass = () => { if (mounted && !unloaded) { if (tickTimer?.trigger) tickTimer.trigger(); else inject(); } };
  const renderAll = () => { if (mounted && !unloaded) { clearTimeout(passTimer); passTimer = setTimeout(flushPass, 60); } };

  function mountUi() {
    mounted = true;
    styleEl = h('style', { id: 'au-style' }, CSS);
    document.head.append(styleEl);
    obs = core.ui.onDom(renderAll);
    tickTimer = core.ui.uiLoop ? core.ui.uiLoop(inject, { activeMs: 1200, idleMs: 0, isActive: hasTarget }) : { trigger: inject, stop() {} };
    tickTimer.trigger();
  }
  function unmountUi() {
    mounted = false;
    obs?.(); obs = null;
    tickTimer?.stop?.(); tickTimer = null;
    clearTimeout(passTimer);
    hadInjected = false;
    styleEl?.remove(); styleEl = null;
    document.querySelectorAll('[data-au],[data-au-note],[data-au-ev]').forEach((e) => e.remove());
    document.querySelectorAll('.au-host').forEach((e) => e.classList.remove('au-host'));
  }

  W.autoUtil = {
    set, stop, status, cfg, conf,
    get running() { return anyOn(); },
    exportCfg: () => ({ cfg: persistable() }),
    importCfg(o) { const r = apply(o?.cfg ?? o); save(); ensureLoop(); renderAll(); return r; },
    raiseRoom, ask, holdPower, clearHold, _measure: measure, _want: wantOf, _decide: decide, _regionsOf: regionsOf, _eventPlan: eventPlan, _eventLine: eventLine, _step: step, _info: info,
    _unload() { unloaded = true; loopTimer?.(); loopTimer = null; if (mounted) unmountUi(); },
  };

  restore();
  if (anyOn()) ensureLoop();
  if (HAS_DOM) (async () => {
    for (;;) {
      if (unloaded) return;
      if (document.querySelector('.primary-navigation') && read()) break;
      await core.sleep(500);
    }
    mountUi();
    if (anyOn()) core.ledger.add(TAG, 'info', 'resumed: Auto ' + NAMES.filter((u) => conf[u].on).join(' + ') + ' from the last session');
    console.log('[autoUtil] ready: "Auto" switch on the Load tile (power) and the Supply tile (water) of the Utilities pages, or autoUtil.set("power", true)');
  })();
  return W.autoUtil;
}
