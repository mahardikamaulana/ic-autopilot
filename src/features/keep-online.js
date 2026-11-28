// ---- KEEP ONLINE (window.keepOnline) ---------------------------------------
export function createKeepOnline(core) {
  const W = typeof window !== 'undefined' ? window : globalThis;
  if (!core) throw new Error('the shared core did not load');
  const HAS_DOM = typeof document !== 'undefined' && !!document.body;
  const saved = core.settings('idc.keepOnline');
  const TAG = 'KO';
  const GAP_LOG_MS = 30000;
  if (W.keepOnline?._unload) W.keepOnline._unload();

  const s0 = saved.load();
  let on = typeof s0?.on === 'boolean' ? s0.on : true;

  const watch = { count: -1, changedAt: Date.now(), longestGapMs: 0, ws: null, reconnects: 0, logged: false };
  function check() {
    const s = core.sock, now = Date.now();
    if (s.textMsgs !== watch.count) { watch.count = s.textMsgs; watch.changedAt = now; watch.logged = false; }
    else {
      const gap = now - watch.changedAt;
      if (gap > watch.longestGapMs) watch.longestGapMs = gap;
      if (gap > GAP_LOG_MS && !watch.logged) { watch.logged = true; core.ledger.add(TAG, 'info', 'no game frame for ' + Math.round(gap / 1000) + ' s'); }
    }
    if (s.ws !== watch.ws) { if (watch.ws) watch.reconnects++; watch.ws = s.ws; }
  }
  const stopWatch = core.every(5000, check);

  function applySpoof(enable) {
    if (!HAS_DOM) return;
    if (enable) {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    } else {
      delete (/** @type {any} */ (document)).hidden;
      delete (/** @type {any} */ (document)).visibilityState;
    }
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  }

  function set(v) {
    on = !!v;
    saved.save({ on });
    applySpoof(on);
    core.ledger.add(TAG, 'info', 'keep online ' + (on ? 'on: the game sees the tab as visible' : 'off: the tab reports its real visibility'));
    return on;
  }
  function status() {
    check();
    return { on, realHidden: core.realHidden(), link: core.link().state, longestGapMs: watch.longestGapMs, reconnects: watch.reconnects };
  }

  if (on) applySpoof(true);
  W.keepOnline = {
    set, status,
    get on() { return on; },
    exportCfg: () => ({ on }),
    importCfg(o) {
      if (typeof o?.on !== 'boolean') return { applied: [], skipped: ['on'] };
      set(o.on);
      return { applied: ['on'], skipped: [] };
    },
    _unload() {
      stopWatch();
      if (HAS_DOM) { delete (/** @type {any} */ (document)).hidden; delete (/** @type {any} */ (document)).visibilityState; }
    },
  };
  console.log('[keepOnline] ready: ' + (on ? 'on (the game sees the tab as visible)' : 'off') + '. keepOnline.set(true|false), keepOnline.status()');
  return W.keepOnline;
}
