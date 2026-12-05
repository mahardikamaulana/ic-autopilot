// ---- socket listener, confirm-waiting, and player order book --------------------------
export function createSocket({ timers, state, W }) {
  const { sleep, after, runDue } = timers;
  const sock = { ws: null, textMsgs: 0, diffs: 0, muts: 0, mutTick: 0, tick: 0, tickAt: 0, sendAt: 0, ackAt: 0, resyncing: false };
  const hrNow = () => globalThis.performance?.now?.() ?? Date.now();
  const wakers = new Set();
  // Modules that read board frames (Module watch) get each parsed text frame here: idleCore.onFrame(fn) returns its unsubscribe.
  const frameSubs = new Set();
  const onFrame = (fn, opts) => {
    const sub = { fn, kinds: opts?.kinds ? new Set(opts.kinds) : null };
    frameSubs.add(sub);
    return () => frameSubs.delete(sub);
  };
  function seeTick(t) { if (typeof t === 'number' && t > sock.tick) { sock.tick = t; sock.tickAt = Date.now(); } }
  function bumpMut(u) {
    if (typeof u === 'number' && u > sock.mutTick) {
      sock.mutTick = u; sock.muts++;
      if (sock.sendAt && !sock.ackAt) sock.ackAt = hrNow();
      for (const w of [...wakers]) w();
    }
  }
  function wantsDiff() {
    for (const s of frameSubs) if (!s.kinds || s.kinds.has('Diff')) return true;
    return false;
  }
  function onMessage(e) {
    runDue();
    const raw = e.data;
    if (typeof raw !== 'string') return;
    sock.textMsgs++;
    if (raw.length >= 15 && !wantsDiff() && /^\s*\{\s*"kind"\s*:\s*"Diff"/.test(raw.slice(0, 64))) {
      const tm = /"tick"\s*:\s*(\d+)/.exec(raw.slice(0, 256));
      if (tm) {
        sock.diffs++;
        seeTick(Number(tm[1]));
        if (raw.includes('"last_user_mutation_tick"')) {
          const um = /"last_user_mutation_tick"\s*:\s*(\d+)/.exec(raw);
          if (um) bumpMut(Number(um[1]));
        }
        return;
      }
    }
    try {
      const m = JSON.parse(raw);
      seeTick(m.tick ?? m.diff?.tick);
      if (m.kind === 'Diff') sock.diffs++;
      if (m.kind === 'Snapshot') sock.resyncing = false;
      if (m.kind === 'WorldEvents') sock.worldEvents = { raw, parsed: m, at: Date.now() };   // plan D5: kept for a readout; Auto utilities plans power events from engine.worldEventAt (core.powerEvent)
      bumpMut(m.diff?.ssi?.last_user_mutation_tick);
      if (m.kind === 'Orders') Object.assign(sock.book, { at: Date.now(), pending: Math.max(0, sock.book.pending - 1), truncated: !!m.truncated });
      for (const s of frameSubs) {
        if (s.kinds && !s.kinds.has(m.kind)) continue;
        try { s.fn(m); } catch (err) { console.error('[idleCore]', err); }
      }
    } catch { }
  }

  const newBook = (g) => {
    const f = g?.boardFilters?.get('Orders') ?? null;
    return { filter: f, filterAt: 1, ours: false, pending: 0, at: f && g.board?.deliveries?.Orders > 0 ? 1 : 0, truncated: !!g?.board?.truncated?.Orders };
  };
  sock.book = newBook();
  let baseSend = null, sendingOurs = false;
  function hookSend(d) {
    if (typeof d === 'string' && d.includes('"Resync"')) sock.resyncing = true;
    if (typeof d === 'string' && d.includes('"SetBoardFilter"')) {
      try {
        const m = JSON.parse(d);
        if (m.board) sock.boards[m.board] = { filter: m.filter ?? null, ours: sendingOurs, at: Date.now() };
        if (m.board === 'Orders') Object.assign(sock.book, { filter: m.filter ?? null, filterAt: Date.now(), ours: sendingOurs, pending: sock.book.pending + 1 });
      } catch { }
    }
    return baseSend.call(this, d);
  }
  const boardsOf = (g) => {
    const out = {};
    for (const [b, f] of g?.boardFilters ?? []) out[b] = { filter: f ?? null, ours: false, at: 1 };
    return out;
  };
  sock.boards = boardsOf();

  function sendBoardFilter(board, filter) {
    const ws = sock.ws;
    if (!ws || ws.readyState !== 1 || state.unloaded) return false;
    sendingOurs = true;
    try { ws.send(JSON.stringify({ type: 'SetBoardFilter', board, filter })); } finally { sendingOurs = false; }
    return true;
  }
  function attach(ws, g) {
    if (ws === sock.ws) return;
    sock.ws?.removeEventListener('message', onMessage);
    if (sock.ws?.send === hookSend) sock.ws.send = baseSend;
    sock.ws = ws; sock.book = newBook(g); sock.boards = boardsOf(g);
    sock.resyncing = false;
    ws?.addEventListener('message', onMessage);
    if (ws && typeof ws.send === 'function') { baseSend = ws.send; ws.send = hookSend; }
  }

  const BOOK_IDLE_MS = 60000;
  const BOOK_SETTLE_MS = 200;
  let bookTimer = 0;
  const onGoodsTab = () => /^\/market\/goods/.test(W.location?.pathname ?? '');
  const orderBook = {
    live(region) {
      const b = sock.book, f = b.filter;
      return !!f && b.at >= b.filterAt && Date.now() - b.at >= BOOK_SETTLE_MS && (!b.pending || Date.now() - b.filterAt > 30000) && !b.truncated && !f.items?.length && !f.sides?.length && !f.nums?.length && !f.quirks?.length
        && (!f.regions?.length || f.regions.includes(region));
    },
    need(region) {
      const ws = sock.ws;
      if (!ws || ws.readyState !== 1 || state.unloaded) return;
      if (!sock.book.filter && !onGoodsTab()) {
        sendBoardFilter('Orders', { items: [], sides: [], regions: [region], utilities: [], quirks: [], nums: [] });
      }
      clearTimeout(bookTimer); bookTimer = setTimeout(orderBook.release, BOOK_IDLE_MS);
    },
    release() {
      clearTimeout(bookTimer);
      const ws = sock.ws;
      if (sock.book.ours && sock.book.filter && ws?.readyState === 1 && !onGoodsTab()) ws.send(JSON.stringify({ type: 'SetBoardFilter', board: 'Orders', filter: null }));
    },
  };

  const nowTick = () => (sock.tick ? sock.tick + Math.floor((Date.now() - sock.tickAt) / 500) : 0);
  function markSend(stMutTick) { sock.mutTick = Math.max(sock.mutTick, stMutTick || 0); sock.sendAt = hrNow(); sock.ackAt = 0; return sock.muts; }
  const lastRtt = () => (sock.sendAt && sock.ackAt >= sock.sendAt ? sock.ackAt - sock.sendAt : null);
  const realHidden = () => { try { return Object.getOwnPropertyDescriptor(Document.prototype, 'hidden').get.call(document); } catch { return !!document.hidden; } };
  const link = () => ({ state: !sock.ws || sock.ws.readyState !== 1 ? 'closed' : sock.resyncing ? 'resyncing' : 'open' });
  function sleepWake(ms) {
    return /** @type {Promise<void>} */ (new Promise((res) => {
      const done = () => { cancel(); wakers.delete(done); res(); };
      const cancel = after(ms, done);
      wakers.add(done);
    }));
  }

  const tune = { steadyMs: 1500, pollMs: 100 };
  let warnedBlind = false;
  async function waitConfirm({ read, pred, d0, timeoutMs, closed }) {
    const t0 = Date.now();
    let okSince = 0;
    while (Date.now() - t0 < timeoutMs) {
      const r = read(true);
      if (!r || !r.wsOpen) closed();
      if (r && pred(r)) {
        if (sock.textMsgs > 0) { if (sock.muts > d0) return r; }
        else {
          okSince ||= Date.now();
          if (Date.now() - okSince >= tune.steadyMs) {
            if (!warnedBlind) { warnedBlind = true; console.warn('[idleCore] no text frames seen on the game socket: confirming from state alone (held for ' + tune.steadyMs + ' ms)'); }
            return r;
          }
        }
      } else okSince = 0;
      const rem = timeoutMs - (Date.now() - t0);
      if (rem <= 0) break;
      if (sock.textMsgs > 0) {
        const prevMuts = sock.muts;
        const poll = tune.pollMs >= 100 ? 300 : tune.pollMs;
        await sleepWake(Math.min(poll, rem));
        if (sock.muts > prevMuts) await sleep(0);
      } else {
        await sleep(Math.min(tune.pollMs, rem));
      }
    }
    return null;
  }

  function cleanup() {
    orderBook.release();
    frameSubs.clear();
    sock.ws?.removeEventListener('message', onMessage);
    if (sock.ws?.send === hookSend) sock.ws.send = baseSend;
    sock.ws = null;
  }

  return { sock, onFrame, seeTick, attach, sendBoardFilter, orderBook, nowTick, markSend, lastRtt, realHidden, link, sleepWake, tune, waitConfirm, cleanup };
}
