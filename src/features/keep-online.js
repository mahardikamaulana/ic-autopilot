// ---- KEEP ONLINE (window.keepOnline) ---------------------------------------
export function createKeepOnline(core) {
  const W = typeof window !== 'undefined' ? window : globalThis;
  if (!core) throw new Error('the shared core did not load');
  const HAS_DOM = typeof document !== 'undefined' && !!document.body;
  const TAG = 'KO';
  const GAP_LOG_MS = 30000;
  if (W.keepOnline?._unload) W.keepOnline._unload();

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

  function applySpoof() {
    if (!HAS_DOM) return;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  }

  function status() {
    check();
    return { on: true, realHidden: core.realHidden(), link: core.link().state, longestGapMs: watch.longestGapMs, reconnects: watch.reconnects };
  }

  applySpoof();
  W.keepOnline = {
    status,
    get on() { return true; },
    _unload() {
      stopWatch();
      if (HAS_DOM) { delete (/** @type {any} */ (document)).hidden; delete (/** @type {any} */ (document)).visibilityState; }
    },
  };
  console.log('[keepOnline] ready: always on (the game sees the tab as visible). keepOnline.status()');
  return W.keepOnline;
}
