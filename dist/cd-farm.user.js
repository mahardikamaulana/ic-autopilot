// ==UserScript==
// @name         IC Autopilot: CD Farm
// @namespace    idlecorp-toolkit
// @version      3.1.3
// @author       XPARAD0X
// @description  Construction Data by building and demolishing buildings; Auto picks the cheapest source itself.
// @homepageURL  https://github.com/mahardikamaulana/ic-autopilot
// @supportURL   https://github.com/mahardikamaulana/ic-autopilot/issues
// @updateURL    https://raw.githubusercontent.com/mahardikamaulana/ic-autopilot/main/dist/cd-farm.user.js
// @downloadURL  https://raw.githubusercontent.com/mahardikamaulana/ic-autopilot/main/dist/cd-farm.user.js
// @match        https://idlecorp.net/*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==
// Generated from src/entries/cd-farm.js by build.js. Shares window.idleCore with the other IC Autopilot scripts.

(() => {
  var __defProp = Object.defineProperty;
  var __returnValue = (v) => v;
  function __exportSetter(name, newValue) {
    this[name] = __returnValue.bind(null, newValue);
  }
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, {
        get: all[name],
        enumerable: true,
        configurable: true,
        set: __exportSetter.bind(all, name)
      });
  };

  // src/core/hq.js
  var exports_hq = {};
  __export(exports_hq, {
    HQ_BASE_ACRE_CAP: () => HQ_BASE_ACRE_CAP,
    HQ_MAX_BOUGHT: () => HQ_MAX_BOUGHT,
    HQ_TILES: () => HQ_TILES,
    HQ_XP: () => HQ_XP,
    acreCap: () => acreCap,
    batteryStorageMult: () => batteryStorageMult,
    bought: () => bought,
    calibratorQualityBonus: () => calibratorQualityBonus,
    canPick: () => canPick,
    courierCargoBonus: () => courierCargoBonus,
    courierTurnaroundCut: () => courierTurnaroundCut,
    cumulativeSpendCents: () => cumulativeSpendCents,
    effectTotal: () => effectTotal,
    fleetFuelBonus: () => fleetFuelBonus,
    fleetSpeedBonus: () => fleetSpeedBonus,
    isTileMaxed: () => isTileMaxed,
    level: () => level,
    maxShelves: () => maxShelves,
    nextLevelCostCents: () => nextLevelCostCents,
    nextNodeCost: () => nextNodeCost,
    nodeCount: () => nodeCount,
    pointsFree: () => pointsFree,
    pointsSpent: () => pointsSpent,
    productionSpeedBonus: () => productionSpeedBonus,
    researchQueueCap: () => researchQueueCap,
    respecCostCents: () => respecCostCents,
    retailDemandMult: () => retailDemandMult,
    tileById: () => tileById,
    tiles: () => tiles,
    xpCurve: () => xpCurve
  });

  // src/core/achievements.js
  var exports_achievements = {};
  __export(exports_achievements, {
    ACH_IDS: () => ACH_IDS,
    isUnlocked: () => isUnlocked,
    missingGoods: () => missingGoods,
    summary: () => summary,
    totalStock: () => totalStock,
    unlockedSet: () => unlockedSet
  });

  // src/core/timers.js
  function createTimers() {
    const due = new Set;
    let nextAt = Infinity;
    function after(ms, fn) {
      const at = Date.now() + ms;
      if (at < nextAt)
        nextAt = at;
      const d = { at, fn: () => {
        clearTimeout(t);
        due.delete(d);
        fn();
      } };
      const t = setTimeout(d.fn, ms);
      due.add(d);
      return () => {
        clearTimeout(t);
        due.delete(d);
      };
    }
    function runDue() {
      if (!due.size)
        return;
      const now = Date.now();
      if (now < nextAt)
        return;
      const ready = [];
      let minNext = Infinity;
      for (const d of due) {
        if (now >= d.at)
          ready.push(d);
        else if (d.at < minNext)
          minNext = d.at;
      }
      nextAt = minNext;
      for (const d of ready)
        if (due.has(d)) {
          try {
            d.fn();
          } catch (e) {
            console.error("[idleCore]", e);
          }
        }
    }
    const sleep = (ms) => new Promise((r) => after(ms, r));
    function every(ms, fn) {
      let stop = null;
      const run = () => {
        stop = after(ms, run);
        fn();
      };
      stop = after(ms, run);
      return () => stop();
    }
    return { after, runDue, sleep, every };
  }

  // src/core/fiber.js
  function createFiberWalk({ hasDom, onAttach }) {
    const WALK_TTL = 120;
    let walkOut = null, walkAt = 0;
    let lastContracts = null;
    let containerKey = null, hintFibers = [], lastFullAt = 0, lastPath = "", hadEngine = false;
    const reaches = (x, rootNode) => {
      let cur = x, hops = 0;
      while (cur && hops < 128) {
        if (cur === rootNode)
          return true;
        cur = cur.return;
        hops++;
      }
      return false;
    };
    const resolveHint = (f, rootNode) => reaches(f, rootNode) ? f : f?.alternate && reaches(f.alternate, rootNode) ? f.alternate : null;
    function scanFiber(f, out) {
      let hit = false;
      let h = f.memoizedState, n = 0, hasWs = false, map = null;
      while (h && n < 50) {
        const v = h.memoizedState;
        if (v && v.current instanceof WebSocket) {
          out.ws = v.current;
          hasWs = true;
          hit = true;
        }
        if (v && v.current instanceof Map)
          map = v.current;
        if (v && typeof v === "object" && v.groups && v.stock && v.ssi) {
          out.st = v;
          hit = true;
        }
        if (Array.isArray(v) && v[0] && v[0].side) {
          if (v[0].price !== undefined && v[0].poster === undefined) {
            out.deals = v;
            hit = true;
          } else if (v[0].unit_price !== undefined && v[0].poster !== undefined) {
            out.orders = v;
            hit = true;
          }
        }
        h = h.next;
        n++;
      }
      if (hasWs && map) {
        out.boardFilters = map;
        hit = true;
      }
      const p = f.memoizedProps;
      if (p && p.value?.setBoardFilter && p.value.deliveries && !out.board) {
        out.board = p.value;
        hit = true;
      }
      if (p && p.catalog?.techs && !out.catalog) {
        out.catalog = p.catalog;
        hit = true;
      }
      if (p && p.engine && typeof p.engine.evaluateLayout === "function" && !out.engine) {
        out.engine = p.engine;
        hit = true;
      }
      if (p && Array.isArray(p.contracts) && !out.contracts) {
        out.contracts = p.contracts;
        hit = true;
      }
      return hit;
    }
    return function walk(fresh = false) {
      const now = Date.now();
      if (!fresh && walkOut && now - walkAt < WALK_TTL)
        return walkOut;
      const out = { ws: null, st: null, catalog: null, deals: null, orders: null, engine: null, contracts: null, boardFilters: null, board: null };
      if (!hasDom)
        return out;
      const root = document.getElementById("root");
      if (!root)
        return out;
      if (!containerKey || !(containerKey in root))
        containerKey = Object.keys(root).find((k) => k.startsWith("__reactContainer")) || null;
      if (!containerKey)
        return out;
      const rawRoot = root[containerKey];
      const committedRoot = rawRoot?.stateNode?.current?.tag != null ? rawRoot.stateNode.current : rawRoot;
      const isRealReact = !!(committedRoot && rawRoot?.stateNode?.current === committedRoot);
      const curPath = typeof location !== "undefined" ? location.pathname ?? "" : "";
      if (isRealReact && hintFibers.length && curPath === lastPath) {
        const nextHints = [];
        for (let i = 0;i < hintFibers.length; i++) {
          const live = resolveHint(hintFibers[i], committedRoot);
          if (live && scanFiber(live, out))
            nextHints.push(live);
        }
        const all9 = out.ws && out.st && out.catalog && out.deals && out.orders && out.engine && out.contracts && out.boardFilters && out.board;
        if (out.ws && out.st && out.catalog && (!hadEngine || out.engine) && (now - lastFullAt < 5000 || all9)) {
          hintFibers = nextHints;
          if (out.contracts)
            lastContracts = out.contracts;
          else
            out.contracts = lastContracts;
          walkOut = out;
          walkAt = now;
          if (out.ws?.readyState === 1)
            onAttach(out.ws, out);
          return out;
        }
        for (const k of Object.keys(out))
          out[k] = null;
      }
      const seen = new Set, stack = [committedRoot], nextHints = [];
      while (stack.length) {
        const f = stack.pop();
        if (!f || seen.has(f))
          continue;
        seen.add(f);
        if (scanFiber(f, out))
          nextHints.push(f);
        if (out.ws && out.st && out.catalog && out.deals && out.orders && out.engine && out.contracts && out.boardFilters && out.board)
          break;
        if (f.child)
          stack.push(f.child);
        if (f.sibling)
          stack.push(f.sibling);
      }
      if (isRealReact) {
        hintFibers = nextHints;
        lastFullAt = now;
        lastPath = curPath;
        if (out.engine)
          hadEngine = true;
      }
      if (out.contracts)
        lastContracts = out.contracts;
      else
        out.contracts = lastContracts;
      walkOut = out;
      walkAt = now;
      if (out.ws?.readyState === 1)
        onAttach(out.ws, out);
      return out;
    };
  }

  // src/core/socket.js
  function createSocket({ timers, state, W }) {
    const { sleep, after, runDue } = timers;
    const sock = { ws: null, textMsgs: 0, diffs: 0, muts: 0, mutTick: 0, tick: 0, tickAt: 0, sendAt: 0, ackAt: 0, resyncing: false };
    const hrNow = () => globalThis.performance?.now?.() ?? Date.now();
    const wakers = new Set;
    const frameSubs = new Set;
    const onFrame = (fn, opts) => {
      const sub = { fn, kinds: opts?.kinds ? new Set(opts.kinds) : null };
      frameSubs.add(sub);
      return () => frameSubs.delete(sub);
    };
    function seeTick(t) {
      if (typeof t === "number" && t > sock.tick) {
        sock.tick = t;
        sock.tickAt = Date.now();
      }
    }
    function bumpMut(u) {
      if (typeof u === "number" && u > sock.mutTick) {
        sock.mutTick = u;
        sock.muts++;
        if (sock.sendAt && !sock.ackAt)
          sock.ackAt = hrNow();
        for (const w of [...wakers])
          w();
      }
    }
    function wantsDiff() {
      for (const s of frameSubs)
        if (!s.kinds || s.kinds.has("Diff"))
          return true;
      return false;
    }
    function onMessage(e) {
      runDue();
      const raw = e.data;
      if (typeof raw !== "string")
        return;
      sock.textMsgs++;
      if (raw.length >= 15 && !wantsDiff() && /^\s*\{\s*"kind"\s*:\s*"Diff"/.test(raw.slice(0, 64))) {
        const tm = /"tick"\s*:\s*(\d+)/.exec(raw.slice(0, 256));
        if (tm) {
          sock.diffs++;
          seeTick(Number(tm[1]));
          if (raw.includes('"last_user_mutation_tick"')) {
            const um = /"last_user_mutation_tick"\s*:\s*(\d+)/.exec(raw);
            if (um)
              bumpMut(Number(um[1]));
          }
          return;
        }
      }
      try {
        const m = JSON.parse(raw);
        seeTick(m.tick ?? m.diff?.tick);
        if (m.kind === "Diff")
          sock.diffs++;
        if (m.kind === "Snapshot")
          sock.resyncing = false;
        if (m.kind === "WorldEvents")
          sock.worldEvents = { raw, parsed: m, at: Date.now() };
        bumpMut(m.diff?.ssi?.last_user_mutation_tick);
        if (m.kind === "Orders")
          Object.assign(sock.book, { at: Date.now(), pending: Math.max(0, sock.book.pending - 1), truncated: !!m.truncated });
        for (const s of frameSubs) {
          if (s.kinds && !s.kinds.has(m.kind))
            continue;
          try {
            s.fn(m);
          } catch (err) {
            console.error("[idleCore]", err);
          }
        }
      } catch {}
    }
    const newBook = (g) => {
      const f = g?.boardFilters?.get("Orders") ?? null;
      return { filter: f, filterAt: 1, ours: false, pending: 0, at: f && g.board?.deliveries?.Orders > 0 ? 1 : 0, truncated: !!g?.board?.truncated?.Orders };
    };
    sock.book = newBook();
    let baseSend = null, sendingOurs = false;
    function hookSend(d) {
      if (typeof d === "string" && d.includes('"Resync"'))
        sock.resyncing = true;
      if (typeof d === "string" && d.includes('"SetBoardFilter"')) {
        try {
          const m = JSON.parse(d);
          if (m.board)
            sock.boards[m.board] = { filter: m.filter ?? null, ours: sendingOurs, at: Date.now() };
          if (m.board === "Orders")
            Object.assign(sock.book, { filter: m.filter ?? null, filterAt: Date.now(), ours: sendingOurs, pending: sock.book.pending + 1 });
        } catch {}
      }
      return baseSend.call(this, d);
    }
    const boardsOf = (g) => {
      const out = {};
      for (const [b, f] of g?.boardFilters ?? [])
        out[b] = { filter: f ?? null, ours: false, at: 1 };
      return out;
    };
    sock.boards = boardsOf();
    function sendBoardFilter(board, filter) {
      const ws = sock.ws;
      if (!ws || ws.readyState !== 1 || state.unloaded)
        return false;
      sendingOurs = true;
      try {
        ws.send(JSON.stringify({ type: "SetBoardFilter", board, filter }));
      } finally {
        sendingOurs = false;
      }
      return true;
    }
    function attach(ws, g) {
      if (ws === sock.ws)
        return;
      sock.ws?.removeEventListener("message", onMessage);
      if (sock.ws?.send === hookSend)
        sock.ws.send = baseSend;
      sock.ws = ws;
      sock.book = newBook(g);
      sock.boards = boardsOf(g);
      sock.resyncing = false;
      ws?.addEventListener("message", onMessage);
      if (ws && typeof ws.send === "function") {
        baseSend = ws.send;
        ws.send = hookSend;
      }
    }
    const BOOK_IDLE_MS = 60000;
    const BOOK_SETTLE_MS = 200;
    let bookTimer = 0;
    const onGoodsTab = () => /^\/market\/goods/.test(W.location?.pathname ?? "");
    const orderBook = {
      live(region) {
        const b = sock.book, f = b.filter;
        return !!f && b.at >= b.filterAt && Date.now() - b.at >= BOOK_SETTLE_MS && (!b.pending || Date.now() - b.filterAt > 30000) && !b.truncated && !f.items?.length && !f.sides?.length && !f.nums?.length && !f.quirks?.length && (!f.regions?.length || f.regions.includes(region));
      },
      need(region) {
        const ws = sock.ws;
        if (!ws || ws.readyState !== 1 || state.unloaded)
          return;
        if (!sock.book.filter && !onGoodsTab()) {
          sendBoardFilter("Orders", { items: [], sides: [], regions: [region], utilities: [], quirks: [], nums: [] });
        }
        clearTimeout(bookTimer);
        bookTimer = setTimeout(orderBook.release, BOOK_IDLE_MS);
      },
      release() {
        clearTimeout(bookTimer);
        const ws = sock.ws;
        if (sock.book.ours && sock.book.filter && ws?.readyState === 1 && !onGoodsTab())
          ws.send(JSON.stringify({ type: "SetBoardFilter", board: "Orders", filter: null }));
      }
    };
    const nowTick = () => sock.tick ? sock.tick + Math.floor((Date.now() - sock.tickAt) / 500) : 0;
    function markSend(stMutTick) {
      sock.mutTick = Math.max(sock.mutTick, stMutTick || 0);
      sock.sendAt = hrNow();
      sock.ackAt = 0;
      return sock.muts;
    }
    const lastRtt = () => sock.sendAt && sock.ackAt >= sock.sendAt ? sock.ackAt - sock.sendAt : null;
    const realHidden = () => {
      try {
        return Object.getOwnPropertyDescriptor(Document.prototype, "hidden").get.call(document);
      } catch {
        return !!document.hidden;
      }
    };
    const link = () => ({ state: !sock.ws || sock.ws.readyState !== 1 ? "closed" : sock.resyncing ? "resyncing" : "open" });
    function sleepWake(ms) {
      return new Promise((res) => {
        const done = () => {
          cancel();
          wakers.delete(done);
          res();
        };
        const cancel = after(ms, done);
        wakers.add(done);
      });
    }
    const tune = { steadyMs: 1500, pollMs: 100 };
    let warnedBlind = false;
    async function waitConfirm({ read, pred, d0, timeoutMs, closed }) {
      const t0 = Date.now();
      let okSince = 0;
      while (Date.now() - t0 < timeoutMs) {
        const r = read(true);
        if (!r || !r.wsOpen)
          closed();
        if (r && pred(r)) {
          if (sock.textMsgs > 0) {
            if (sock.muts > d0)
              return r;
          } else {
            okSince ||= Date.now();
            if (Date.now() - okSince >= tune.steadyMs) {
              if (!warnedBlind) {
                warnedBlind = true;
                console.warn("[idleCore] no text frames seen on the game socket: confirming from state alone (held for " + tune.steadyMs + " ms)");
              }
              return r;
            }
          }
        } else
          okSince = 0;
        const rem = timeoutMs - (Date.now() - t0);
        if (rem <= 0)
          break;
        if (sock.textMsgs > 0) {
          const prevMuts = sock.muts;
          const poll = tune.pollMs >= 100 ? 300 : tune.pollMs;
          await sleepWake(Math.min(poll, rem));
          if (sock.muts > prevMuts)
            await sleep(0);
        } else {
          await sleep(Math.min(tune.pollMs, rem));
        }
      }
      return null;
    }
    function cleanup() {
      orderBook.release();
      frameSubs.clear();
      sock.ws?.removeEventListener("message", onMessage);
      if (sock.ws?.send === hookSend)
        sock.ws.send = baseSend;
      sock.ws = null;
    }
    return { sock, onFrame, seeTick, attach, sendBoardFilter, orderBook, nowTick, markSend, lastRtt, realHidden, link, sleepWake, tune, waitConfirm, cleanup };
  }

  // src/core/ledger.js
  function createLedger({ store, getToast }) {
    const LEDGER_KEY = "idleCore.ledger.v1", LEDGER_MAX = 300;
    let ledger = [];
    try {
      const l = JSON.parse(store?.getItem(LEDGER_KEY) || "[]");
      if (Array.isArray(l))
        ledger = l.slice(-LEDGER_MAX);
    } catch {}
    let ledgerTimer = 0, ledgerRev = 0;
    const flushLedger = () => {
      ledgerTimer = 0;
      try {
        store?.setItem(LEDGER_KEY, JSON.stringify(ledger));
      } catch {}
    };
    const ledgerApi = {
      add(mod, kind, text, extra = {}) {
        ledgerRev++;
        ledger.push({ t: Date.now(), mod, kind, text: String(text).slice(0, 240), ...extra });
        if (ledger.length > LEDGER_MAX)
          ledger.splice(0, ledger.length - LEDGER_MAX);
        if (!ledgerTimer)
          ledgerTimer = setTimeout(flushLedger, 2000);
      },
      list: () => ledger.slice(),
      clear() {
        ledgerRev++;
        ledger = [];
        flushLedger();
      },
      restore(list) {
        ledgerRev++;
        ledger = list.concat(ledger).slice(-LEDGER_MAX);
        flushLedger();
      },
      rev: () => ledgerRev,
      text: () => ledger.map((e) => new Date(e.t).toISOString() + " " + e.mod + " " + e.kind + " " + e.text + (e.dMoney != null ? " (" + (e.dMoney >= 0 ? "+$" : "-$") + Math.abs(e.dMoney).toLocaleString("en-US") + ")" : "")).join(`
`),
      async copy() {
        const t = ledgerApi.text();
        const toast = getToast();
        try {
          await navigator.clipboard.writeText(t);
          toast("Copied " + ledger.length + " log lines", "success");
          return true;
        } catch {
          console.log(t);
          toast("Clipboard blocked: the log is in the console", "error");
          return false;
        }
      }
    };
    return { ledgerApi, flushLedger };
  }

  // src/core/alerts.js
  function createAlerts({ hasDom, state, ledgerApi, realHidden, getUiShell }) {
    const badges = new Map;
    const TITLE_RE = /^⚠ [^·]*· /;
    function applyTitle() {
      if (!hasDom || state.unloaded)
        return;
      const base = document.title.replace(TITLE_RE, "");
      const want = badges.size ? "⚠ " + [...badges.values()].join(", ") + " · " + base : base;
      if (document.title !== want)
        document.title = want;
    }
    let titleTimer = 0;
    function syncTitleTimer() {
      if (!hasDom || state.unloaded)
        return;
      if (badges.size > 0 && !titleTimer)
        titleTimer = setInterval(applyTitle, 2000);
      else if (badges.size === 0 && titleTimer) {
        clearInterval(titleTimer);
        titleTimer = 0;
      }
    }
    function setBadge(mod, text) {
      if (text)
        badges.set(mod, text);
      else
        badges.delete(mod);
      applyTitle();
      syncTitleTimer();
    }
    const notifyPerm = () => typeof Notification === "undefined" ? "unsupported" : Notification.permission;
    async function askNotify() {
      if (typeof Notification === "undefined")
        return "unsupported";
      try {
        return await Notification.requestPermission();
      } catch {
        return "denied";
      }
    }
    function notify(mod, title, body = "") {
      ledgerApi.add(mod, "alert", title + (body ? ": " + body : ""));
      if (hasDom && notifyPerm() === "granted" && realHidden()) {
        try {
          new Notification(title, { body, tag: "idlecorp-" + mod });
        } catch {}
      }
    }
    let toastBox = null;
    const toasts = [];
    function toast(text, opts) {
      const o = typeof opts === "string" ? { kind: opts } : opts || {};
      console.log("[idleCore] " + text);
      if (!hasDom || state.unloaded)
        return;
      const { h, ensureStyle } = getUiShell();
      ensureStyle();
      if (!toastBox || !toastBox.isConnected) {
        toastBox = h("div", { class: "idc-toasts", role: "status", "aria-live": "polite" });
        document.body.append(toastBox);
        toasts.length = 0;
      }
      const t = { el: null, timer: 0 };
      const dismiss = () => {
        clearTimeout(t.timer);
        t.el.remove();
        const i = toasts.indexOf(t);
        if (i >= 0)
          toasts.splice(i, 1);
      };
      const arm = (ms) => {
        clearTimeout(t.timer);
        t.timer = setTimeout(dismiss, ms);
      };
      const btn = o.undo ? ["Undo", o.undo] : o.action ? [o.action.label, o.action.run] : null;
      const act = btn ? [h("button", { type: "button", onclick: () => {
        dismiss();
        btn[1]();
      } }, btn[0])] : [];
      t.el = h("div", { class: "idc-toast k-" + (o.kind || "info") }, h("span", {}, text), ...act);
      for (const [on, off] of [["mouseenter", "mouseleave"], ["focusin", "focusout"]]) {
        t.el.addEventListener(on, () => clearTimeout(t.timer));
        t.el.addEventListener(off, () => arm(1500));
      }
      toastBox.append(t.el);
      toasts.push(t);
      while (toasts.length > 3) {
        const old = toasts[0];
        clearTimeout(old.timer);
        old.el.remove();
        toasts.shift();
      }
      arm(btn ? 7000 : 3500);
    }
    function cleanup() {
      clearInterval(titleTimer);
      titleTimer = 0;
      if (hasDom) {
        toastBox?.remove();
        toastBox = null;
      }
    }
    return { setBadge, notifyPerm, askNotify, notify, applyTitle, toast, cleanup };
  }

  // src/core/reserves.js
  function createReserves() {
    const reserveProviders = new Map;
    return {
      register(name, p) {
        reserveProviders.set(String(name), p);
        return () => {
          if (reserveProviders.get(String(name)) === p)
            reserveProviders.delete(String(name));
        };
      },
      unregister(name) {
        reserveProviders.delete(String(name));
      },
      names: () => [...reserveProviders.keys()],
      anyBusy() {
        for (const p of reserveProviders.values()) {
          try {
            if (p.busy?.())
              return true;
          } catch (e) {
            console.error(e);
          }
        }
        return false;
      },
      merged() {
        let any = false, moneyFloor = 0, nextTech = null, phase = null;
        const items = {}, by = {};
        for (const [name, p] of reserveProviders) {
          let r = null;
          try {
            r = p.reserve?.() ?? null;
          } catch (e) {
            console.error(e);
          }
          if (!r)
            continue;
          any = true;
          by[name] = r;
          moneyFloor = Math.max(moneyFloor, r.moneyFloor ?? 0);
          for (const [i, n] of Object.entries(r.items ?? {}))
            items[i] = (items[i] ?? 0) + n;
          nextTech ||= r.nextTech ?? null;
          if (phase == null && r.phase != null)
            phase = r.phase;
        }
        return any ? { moneyFloor, items, nextTech, phase, by } : null;
      },
      async holdAll(who, except) {
        await Promise.all([...reserveProviders].filter(([n]) => n !== except).map(async ([, p]) => {
          try {
            await p.hold?.(who);
          } catch (e) {
            console.error(e);
          }
        }));
      },
      releaseAll(who, except) {
        for (const [n, p] of reserveProviders) {
          if (n === except)
            continue;
          try {
            p.release?.(who);
          } catch (e) {
            console.error(e);
          }
        }
      }
    };
  }

  // src/core/modules.js
  var modId = (m) => m != null && typeof m === "object" ? m.id : m;
  var usedCells = (g) => Object.entries(g?.modules ?? {}).filter(([, m]) => modId(m) != null);
  function fleetCells(st) {
    const f = st?.fleet_modules;
    if (f == null)
      return [];
    const list = Array.isArray(f) ? f.map((m, i) => [String(i), m]) : Object.entries(f);
    return list.map(([slot, m]) => [String(slot), modId(m)]).filter(([, id]) => id != null && Number(id) >= 0 && Number(id) < 4294967295);
  }
  function freeModules(st) {
    const used = new Set(fleetCells(st).map(([, id]) => String(id)));
    for (const g of Object.values(st.groups ?? {}))
      for (const [, m] of usedCells(g))
        used.add(String(modId(m)));
    return Object.values(st.module_defs ?? {}).filter((d) => d?.id != null && !used.has(String(d.id))).sort((a, b) => a.id - b.id);
  }

  // src/core/achievements.js
  var ACH_IDS = Object.freeze({
    OPEN_FOR_BUSINESS: 1,
    PRODUCTION_LINE: 2,
    INDUSTRIAL_PARK: 3,
    CONGLOMERATE: 4,
    MEGACORP: 5,
    BRANCH_OFFICE: 6,
    COAST_TO_COAST: 7,
    FULL_THROTTLE: 8,
    HEAVY_COURIER: 9,
    TINKERER: 10,
    LAB_COAT: 11,
    REFINED_TASTE: 12,
    MASTER_REFINER: 13,
    LEGENDARY_ROLL: 14,
    MYTHIC: 15,
    TEN_FIGURES: 16,
    LUCKY_FIND: 17,
    STOCKPILE: 18,
    DEPARTMENT_STORE: 19,
    COLLECTOR: 20,
    SPECIALIST: 21,
    OFF_THE_GRID: 22,
    NIGHT_SHIFT: 23,
    ALL_POINTS: 24,
    AWAY_ON_BUSINESS: 25,
    VERTICAL_INTEGRATION: 26,
    QUALITY_CONTROL: 27,
    FULL_RETAIL: 28,
    COLOR_COORDINATED: 29
  });
  function unlockedSet(st) {
    const out = new Set;
    const raw = st?.achievements;
    if (!raw)
      return out;
    if (raw instanceof Set) {
      for (const id of raw) {
        const n = Number(id);
        if (Number.isFinite(n))
          out.add(n);
      }
      return out;
    }
    if (Array.isArray(raw)) {
      for (const x of raw) {
        const n = Number(typeof x === "object" && x ? x.id ?? x.achievement : x);
        if (Number.isFinite(n))
          out.add(n);
      }
      return out;
    }
    if (typeof raw === "object") {
      for (const [k, v] of Object.entries(raw)) {
        if (!v)
          continue;
        const n = Number(k);
        if (Number.isFinite(n))
          out.add(n);
      }
    }
    return out;
  }
  var isUnlocked = (st, id) => unlockedSet(st).has(Number(id));
  function totalStock(st, itemId) {
    let n = Number(st?.items?.[itemId]) || 0;
    for (const reg of Object.values(st?.stock ?? {}))
      n += Number(reg?.[itemId]) || 0;
    return n;
  }
  function missingGoods(st, catalog, setName = "all") {
    const ids = catalog?.goods?.[setName] ?? [];
    return ids.filter((id) => totalStock(st, id) < 1);
  }
  function summary(st, catalog) {
    const list = catalog?.achievements ?? [];
    const total = list.length || 29;
    const set = unlockedSet(st);
    const missing = list.length ? list.filter((a) => !set.has(a.id)).map((a) => a.id) : Array.from({ length: total }, (_, i) => i + 1).filter((id) => !set.has(id));
    const nextId = missing[0] ?? null;
    const nextObj = nextId != null ? list.find((a) => a.id === nextId) : null;
    return {
      unlocked: total - missing.length,
      total,
      missing,
      next: nextObj ? { id: nextObj.id, name: nextObj.name } : nextId != null ? { id: nextId, name: "#" + nextId } : null
    };
  }

  // src/core/hq.js
  var HQ_MAX_BOUGHT = 98;
  var HQ_BASE_ACRE_CAP = Object.freeze([360, 60, 150, 360]);
  var HQ_TILES = Object.freeze([
    { id: 1, name: "Land Rights I", branch: "Estate", effect: "LandRights", amount: 1, costs: Array(10).fill(1) },
    { id: 2, name: "Land Rights II", branch: "Estate", effect: "LandRights", amount: 1, costs: Array(10).fill(1), requires: 1 },
    { id: 3, name: "Land Rights III", branch: "Estate", effect: "LandRights", amount: 1, costs: Array(20).fill(1), requires: 2 },
    { id: 4, name: "Rapid Construction I", branch: "Estate", effect: "RapidConstruction", amount: 1, costs: Array(10).fill(1), requires: 1 },
    { id: 5, name: "Rapid Construction II", branch: "Estate", effect: "RapidConstruction", amount: 1, costs: Array(10).fill(2), requires: 4 },
    { id: 6, name: "Site Office I", branch: "Operations", effect: "SiteOffice", amount: 1, costs: Array(5).fill(1) },
    { id: 7, name: "Site Office II", branch: "Operations", effect: "SiteOffice", amount: 1, costs: Array(5).fill(1), requires: 6 },
    { id: 8, name: "Assembly Lines", branch: "Operations", effect: "ProductionSpeed", amount: 1, costs: Array(5).fill(4), requires: 7 },
    { id: 9, name: "Drafting Room", branch: "Operations", effect: "DraftingRoom", amount: 1, costs: Array(3).fill(3), requires: 6 },
    { id: 10, name: "Power Reserve", branch: "Operations", effect: "BankStorage", amount: 1, costs: Array(10).fill(1), requires: 6 },
    { id: 11, name: "Faster Research I", branch: "Research", effect: "FasterResearch", amount: 1, costs: Array(5).fill(1) },
    { id: 12, name: "Faster Research II", branch: "Research", effect: "FasterResearch", amount: 1, costs: Array(5).fill(1), requires: 11 },
    { id: 13, name: "Research Queue", branch: "Research", effect: "ResearchQueue", amount: 1, costs: Array(4).fill(2), requires: 11 },
    { id: 14, name: "Calibration", branch: "Research", effect: "CalibratorQuality", amount: 5, costs: Array(4).fill(2), requires: 13 },
    { id: 15, name: "Fleet Fuel I", branch: "Logistics", effect: "FleetFuel", amount: 1, costs: Array(5).fill(1) },
    { id: 16, name: "Fleet Fuel II", branch: "Logistics", effect: "FleetFuel", amount: 1, costs: Array(5).fill(1), requires: 15 },
    { id: 17, name: "Fleet Speed", branch: "Logistics", effect: "FleetSpeed", amount: 2, costs: Array(5).fill(2), requires: 16 },
    { id: 18, name: "Dispatch Desk", branch: "Logistics", effect: "DispatchDesk", amount: 1, costs: Array(2).fill(5), requires: 15 },
    { id: 19, name: "Auto-ship Load", branch: "Logistics", effect: "AutoShipLoad", amount: 1, costs: Array(10).fill(1), requires: 18 },
    { id: 20, name: "Courier Capacity", branch: "Logistics", effect: "CourierCargo", amount: 500, costs: Array(4).fill(2), requires: 15 },
    { id: 21, name: "Quick Turnaround", branch: "Logistics", effect: "CourierTurnaround", amount: 1, costs: Array(2).fill(4), requires: 20 },
    { id: 22, name: "Brand Office I", branch: "Commerce", effect: "RetailAppetite", amount: 1, costs: Array(5).fill(1) },
    { id: 23, name: "Brand Office II", branch: "Commerce", effect: "RetailAppetite", amount: 1, costs: Array(5).fill(1), requires: 22 },
    { id: 24, name: "Shelf Space", branch: "Commerce", effect: "ShelfSpace", amount: 1, costs: Array(2).fill(5), requires: 22 }
  ]);
  var HQ_XP = Object.freeze([
    0,
    83,
    174,
    276,
    388,
    512,
    650,
    801,
    969,
    1154,
    1358,
    1584,
    1833,
    2107,
    2411,
    2746,
    3115,
    3523,
    3973,
    4470,
    5018,
    5624,
    6291,
    7028,
    7842,
    8740,
    9730,
    10824,
    12031,
    13363,
    14833,
    16456,
    18247,
    20224,
    22406,
    24815,
    27473,
    30408,
    33648,
    37224,
    41171,
    45529,
    50339,
    55649,
    61512,
    67983,
    75127,
    83014,
    91721,
    101333,
    111945,
    123660,
    136594,
    150872,
    166636,
    184040,
    203254,
    224466,
    247886,
    273742,
    302288,
    333804,
    368599,
    407015,
    449428,
    496254,
    547953,
    605032,
    668051,
    737627,
    814445,
    899257,
    992895,
    1096278,
    1210421,
    1336443,
    1475581,
    1629200,
    1798808,
    1986068,
    2192818,
    2421087,
    2673114,
    2951373,
    3258594,
    3597792,
    3972294,
    4385776,
    4842295,
    5346332,
    5902831,
    6517253,
    7195629,
    7944614,
    8771558,
    9684577,
    10692629,
    11805606,
    13034431
  ]);
  var tiles = (catalog) => Array.isArray(catalog?.hq) && catalog.hq.length ? catalog.hq : HQ_TILES;
  var xpCurve = (catalog) => Array.isArray(catalog?.hq_xp) && catalog.hq_xp.length ? catalog.hq_xp : HQ_XP;
  var tileById = (catalog, id) => tiles(catalog).find((t) => t.id === Number(id)) ?? null;
  function bought(st) {
    return Math.max(0, Math.min(HQ_MAX_BOUGHT, Math.floor(Number(st?.hq?.bought) || 0)));
  }
  var level = (st) => bought(st) + 1;
  function nodeCount(st, chainId) {
    const nodes = st?.hq?.nodes;
    if (!nodes)
      return 0;
    return Math.max(0, Math.floor(Number(nodes[chainId] ?? nodes[String(chainId)]) || 0));
  }
  function pointsSpent(st, catalog) {
    let sum = 0;
    for (const t of tiles(catalog)) {
      const n = Math.min(nodeCount(st, t.id), t.costs?.length ?? 0);
      for (let i = 0;i < n; i++)
        sum += Number(t.costs[i]) || 0;
    }
    return sum;
  }
  var pointsFree = (st, catalog) => Math.max(0, bought(st) - pointsSpent(st, catalog));
  function nextLevelCostCents(st, catalog) {
    const b = bought(st), xp = xpCurve(catalog);
    if (b >= HQ_MAX_BOUGHT || b + 1 >= xp.length)
      return null;
    return Math.max(0, (xp[b + 1] - xp[b]) * 1e4);
  }
  function cumulativeSpendCents(st, catalog) {
    const b = bought(st), xp = xpCurve(catalog);
    return Math.max(0, (xp[Math.min(b, xp.length - 1)] ?? 0) * 1e4);
  }
  var respecCostCents = (st, catalog) => Math.floor(cumulativeSpendCents(st, catalog) * 0.1);
  function isTileMaxed(st, catalog, id) {
    const t = tileById(catalog, id);
    return !!t && nodeCount(st, t.id) >= (t.costs?.length ?? 0);
  }
  function nextNodeCost(st, catalog, id) {
    const t = tileById(catalog, id);
    if (!t)
      return null;
    if (t.requires != null && !isTileMaxed(st, catalog, t.requires))
      return null;
    const cur = nodeCount(st, t.id);
    return cur < (t.costs?.length ?? 0) ? Number(t.costs[cur]) || 0 : null;
  }
  function canPick(st, catalog, id) {
    const cost = nextNodeCost(st, catalog, id);
    return cost != null && pointsFree(st, catalog) >= cost;
  }
  function effectTotal(st, effectName, catalog) {
    let sum = 0;
    for (const t of tiles(catalog)) {
      if (t.effect !== effectName)
        continue;
      const n = Math.min(nodeCount(st, t.id), t.costs?.length ?? 0);
      sum += n * (Number(t.amount) || 0);
    }
    return sum;
  }
  function acreCap(st, charterLevel = 0, catalog) {
    const base = HQ_BASE_ACRE_CAP[charterLevel] ?? HQ_BASE_ACRE_CAP[0];
    return base + effectTotal(st, "LandRights", catalog);
  }
  function maxShelves(st, base = 4, catalog) {
    return base + effectTotal(st, "ShelfSpace", catalog);
  }
  function retailDemandMult(st, catalog) {
    const hqPct = effectTotal(st, "RetailAppetite", catalog);
    const achPct = isUnlocked(st, ACH_IDS.FULL_RETAIL) ? 5 : 0;
    return 1 + (hqPct + achPct) / 100;
  }
  function productionSpeedBonus(st, catalog) {
    return effectTotal(st, "ProductionSpeed", catalog);
  }
  function calibratorQualityBonus(st, catalog) {
    const hqPts = effectTotal(st, "CalibratorQuality", catalog);
    const achPts = isUnlocked(st, ACH_IDS.QUALITY_CONTROL) ? 10 : 0;
    return hqPts + achPts;
  }
  function batteryStorageMult(st, catalog) {
    const hqPct = effectTotal(st, "BankStorage", catalog);
    const achPct = isUnlocked(st, ACH_IDS.NIGHT_SHIFT) ? 1 : 0;
    return 1 + (hqPct + achPct) / 100;
  }
  function researchQueueCap(st, catalog) {
    const base = st?.premium ? 5 : 1;
    return base + effectTotal(st, "ResearchQueue", catalog);
  }
  function courierCargoBonus(st, catalog) {
    const hq = effectTotal(st, "CourierCargo", catalog);
    const ach = isUnlocked(st, ACH_IDS.BRANCH_OFFICE) ? 1000 : 0;
    return hq + ach;
  }
  function courierTurnaroundCut(st, catalog) {
    const hq = effectTotal(st, "CourierTurnaround", catalog);
    const ach = isUnlocked(st, ACH_IDS.HEAVY_COURIER) ? 2 : 0;
    return hq + ach;
  }
  function fleetFuelBonus(st, catalog) {
    const hq = effectTotal(st, "FleetFuel", catalog);
    const ach = isUnlocked(st, ACH_IDS.FULL_THROTTLE) ? 1 : 0;
    return hq + ach;
  }
  function fleetSpeedBonus(st, catalog) {
    return effectTotal(st, "FleetSpeed", catalog);
  }

  // src/core/power.js
  var floorDesigns = Object.freeze({
    workshopV1: "0,0:114:0 0,1:114:0 0,2:114:0 0,3:114:0 0,4:114:0 10,1:123:0 10,2:116:2 10,4:123:0 11,0:123:0 11,1:126:0 11,4:123:0 12,0:123:0 12,1:123:0 12,4:123:0 13,0:123:0 13,1:126:0 13,2:123:1 13,3:123:2 13,4:123:0 14,0:123:0 14,1:123:1 14,2:123:0 14,4:123:0 15,0:116:0 15,2:116:0 15,4:123:0 16,4:123:0 17,4:123:0 2,0:123:0 2,1:123:0 2,2:123:0 2,3:123:0 2,4:123:0 3,0:123:0 3,1:123:1 3,2:127:0 3,3:123:3 3,4:123:0 4,0:116:0 4,2:123:0 4,3:116:0 5,2:123:0 6,2:123:0 7,0:123:0 7,1:123:0 7,2:123:3 7,3:123:0 8,0:123:1 8,1:128:0 8,2:123:1 8,3:127:1 8,4:123:0 9,1:123:0 9,3:123:1 9,4:127:0",
    rivetX3: "0,0:123:0 0,1:123:1 0,2:123:1 0,3:123:1 0,4:123:0 1,0:123:0 1,4:123:0 10,1:123:0 10,2:123:0 10,4:123:0 11,1:123:0 11,2:123:0 11,4:123:0 12,1:123:0 12,2:116:0 12,4:123:0 13,1:123:0 13,4:123:0 14,1:123:0 14,4:123:0 15,0:116:0 15,2:123:0 15,3:116:0 16,2:123:0 17,2:123:0 2,0:126:0 2,1:123:1 2,2:126:1 2,3:123:0 2,4:123:0 3,0:123:0 3,2:123:0 3,3:114:0 3,4:123:0 4,0:114:0 4,2:114:0 4,4:123:0 5,3:123:0 5,4:123:0 6,0:123:0 6,2:123:0 6,3:127:0 6,4:123:3 7,0:123:1 7,1:123:1 7,2:127:0 7,3:123:3 8,2:123:0 9,1:123:0 9,2:126:0 9,3:123:1 9,4:123:0",
    mineX3: "0,0:121:0 0,1:121:0 1,0:123:0 1,1:123:0 2,0:127:0 2,1:123:3 3,0:123:0 4,0:123:0 4,1:121:0",
    sawX2: "0,0:123:1 0,1:123:0 1,0:123:0 1,1:126:0 2,0:123:0 2,1:123:0 3,0:114:0 3,1:114:0 5,0:123:0 5,1:123:0",
    smeltX3: "0,0:123:1 0,1:127:1 0,2:123:1 0,3:123:0 1,0:113:0 1,2:123:3 1,3:126:0 2,3:123:0 3,0:123:0 3,2:123:0 3,3:126:0 4,0:123:0 4,1:113:0 4,3:123:0 5,0:123:0 5,3:123:0 6,0:123:0 6,1:123:0 6,2:113:0 7,0:123:0 7,1:123:0 8,0:123:0 8,1:123:0 8,2:123:0 9,0:114:0 9,1:114:0 9,2:114:0",
    kilnX3: "0,0:123:1 0,1:127:1 0,2:123:1 0,3:123:0 1,0:113:0 1,2:123:3 1,3:126:0 2,3:123:0 3,0:123:0 3,2:123:0 3,3:126:0 4,0:123:0 4,1:113:0 4,3:123:0 5,0:123:0 5,3:123:0 6,0:123:0 6,1:123:0 6,2:113:0 7,0:123:0 7,1:123:0",
    powerX2: "0,0:113:0 0,2:113:0 2,0:123:0 2,2:123:0 3,0:123:0 3,2:123:0 4,0:123:0 4,2:123:0 5,0:123:0 5,2:123:0 6,0:123:0 6,2:123:0 7,0:120:0 7,2:120:0"
  });
  var POWER_EVENT_TICKS = 14400;
  var POWER_DAY = 28800;
  var POWER_DAYLIGHT = 21600;
  var POWER_NIGHT_PCT = 25;
  var POWER_BILL_TICKS = 1200;
  var INTANGIBLE_ITEMS = new Set([0, 24, 25, 26, 106, 107, 108, 109, 110, 111, 135]);
  var powerIdx = new WeakMap;
  function bought2(util, region, st, contracts, endBy = 0) {
    const corp = st?.ssi?.corp_id;
    let n = 0;
    for (const c of contracts ?? []) {
      if (c.utility !== util || c.region !== region || c.state !== "Active" || c.buyer !== corp)
        continue;
      if (endBy > 0 && c.started_at != null && c.duration != null && c.started_at + c.duration <= endBy)
        continue;
      n += (c.amount ?? 0) - Math.max(0, Math.min(Math.max(c.drawn ?? 0, 0), c.amount ?? 0) - Math.max(c.delivered ?? 0, 0));
    }
    return n;
  }
  var COURIER_MAX_LEVEL = 8;
  var FUEL_ITEM = 60;
  var FLEET_SLOTS = 2;
  var FLEET_REFINER_CAP = 50;
  function courierTurnaroundTicks(st, projectCut = 0) {
    const lv = Math.max(0, Number(st?.courier_levels?.turnaround) || 0);
    return Math.max(4, 20 - lv * 2 - courierTurnaroundCut(st)) - projectCut;
  }
  function courierUpgradeFuelCost(level) {
    let c = 150;
    for (let i = 0;i < Math.max(0, level); i++)
      c = Math.floor(c * 3 / 2);
    return c;
  }
  function fleetFuelCut(st) {
    const defs = st?.module_defs ?? {};
    let sum = fleetFuelBonus(st);
    for (const [, id] of fleetCells(st)) {
      const d = defs[id] ?? defs[String(id)];
      if (d && d.kind === 62)
        sum += Math.max(0, -(d.inputs_bonus ?? 0));
    }
    return Math.min(FLEET_REFINER_CAP, sum);
  }
  function fleetSpeed(st) {
    const defs = st?.module_defs ?? {};
    let s = Math.min(Math.max(0, Number(st?.fleet_speed) || 0), 4) * 25 + fleetSpeedBonus(st);
    for (const [, id] of fleetCells(st)) {
      const d = defs[id] ?? defs[String(id)];
      if (d && d.kind === 61)
        s += Math.max(0, 15 - (d.ticks_bonus ?? 0));
    }
    return s;
  }
  function createPowerHelpers({ walk, nowTick, W }) {
    const courierCU = (st = walk().st) => Math.min(50000, 1e4 + Math.max(0, Number(st?.courier_levels?.capacity) || 0) * 5000 + courierCargoBonus(st));
    const priceMultMemo = new WeakMap;
    function powerPriceMult(engine = walk().engine, tick = nowTick()) {
      if (!(tick > 0) || typeof engine?.worldEventAt !== "function")
        return 1;
      let tc = priceMultMemo.get(engine);
      if (tc?.has(tick))
        return tc.get(tick);
      try {
        const ev = JSON.parse(engine.worldEventAt(tick));
        const v = ev?.outage && Number.isFinite(ev.percent) ? Math.max(0, (100 + ev.percent) / 100) : 1;
        if (!tc)
          priceMultMemo.set(engine, tc = new Map);
        else if (tc.size >= 64)
          tc.clear();
        tc.set(tick, v);
        return v;
      } catch {
        return 1;
      }
    }
    let powerEventMemo = { key: -1 };
    function powerEvent(engine = walk().engine, tick = nowTick(), ahead = 86400) {
      if (!(tick > 0) || typeof engine?.worldEventAt !== "function")
        return null;
      const key = Math.floor(tick / 1200), mm = powerEventMemo;
      if (mm.key === key && mm.engine === engine && mm.ahead === ahead && !(mm.v && mm.v.end <= tick))
        return mm.v;
      let v = null;
      try {
        for (let t = tick;t <= tick + ahead && !v; t += 1200) {
          const ev = JSON.parse(engine.worldEventAt(t));
          if (!ev?.outage || !Number.isFinite(ev.percent))
            continue;
          const end = Number.isFinite(ev.ends_at) ? ev.ends_at : t + POWER_EVENT_TICKS;
          if (end > tick)
            v = { mult: Math.max(0, (100 + ev.percent) / 100), title: ev.title ?? null, start: end - POWER_EVENT_TICKS, end };
        }
      } catch {
        v = null;
      }
      powerEventMemo = { key, engine, ahead, v };
      return v;
    }
    function powerMeasure(util, region, st, catalog, tick, contracts, flows = [], ev = null, leadMin = 30) {
      const R = String(region);
      let ix = powerIdx.get(catalog);
      if (!ix) {
        const b = new Map(Object.values(catalog.buildings ?? {}).map((x) => [x.id, x]));
        const r = new Map(Object.values(catalog.recipes ?? {}).map((x) => [x.id, x]));
        const storageBlds = [];
        for (const x of b.values())
          if (x.storage)
            storageBlds.push(x);
        powerIdx.set(catalog, ix = { b, r, storageBlds });
      }
      const bOf = ix.b, rOf = ix.r;
      const have = st.subscriptions?.[R]?.[util] ?? 0;
      const groups = Object.values(st.groups ?? {}).filter((g) => (g.region ?? 0) === region);
      const noRows = !groups.some((g) => g.work != null);
      const stockOf = (item) => INTANGIBLE_ITEMS.has(item) ? st.items?.[item] ?? 0 : st.stock?.[R]?.[item] ?? 0;
      const diurnal = (p) => (tick % POWER_DAY + POWER_DAY) % POWER_DAY < POWER_DAYLIGHT ? p : Math.floor(p * POWER_NIGHT_PCT / 100);
      const hasWork = (g) => (g.work ?? []).some((w) => (w.runs ?? 1) > 0);
      let load = 0, gen = 0, base = 0;
      const groupCounts = {};
      const dp = (g) => (W.autoModules?.drawsPct?.(g) ?? 100) / 100;
      for (const g of groups) {
        groupCounts[g.building] = (groupCounts[g.building] ?? 0) + g.count;
        const work = g.work ?? [], bd = bOf.get(g.building), draw = (bd?.draws?.[util] ?? 0) * g.count * dp(g);
        if (bd?.baseload && !g.paused) {
          load += draw;
          base += draw;
        } else if (hasWork(g) || noRows && !g.paused)
          load += draw;
        for (const w of work) {
          const rc = rOf.get(w.recipe);
          if (!rc)
            continue;
          load += (rc.draws?.[util] ?? 0) * w.runs;
          const p = (rc.generates?.[util] ?? 0) * w.runs;
          gen += rc.diurnal ? diurnal(p) : p;
        }
      }
      const pool = st.building_pool?.[R] ?? {};
      let dischargeCap = 0, chargeCap = 0, storeMax = 0;
      for (const b of ix.storageBlds) {
        const s = b.storage[util], n = s ? (pool[b.id] ?? 0) + (groupCounts[b.id] ?? 0) : 0;
        if (n) {
          dischargeCap += (s.discharge_limit ?? 0) * n;
          chargeCap += (s.charge_limit ?? 0) * n;
          storeMax += (s.max ?? 0) * n;
        }
      }
      if (util === "power" && storeMax > 0)
        storeMax = Math.floor(storeMax * batteryStorageMult(st, catalog));
      const stored = st.stored?.[R]?.[util] ?? 0, toBill = tick > 0 ? POWER_BILL_TICKS - tick % POWER_BILL_TICKS : 0;
      const mode = util === "power" && dischargeCap + chargeCap > 0 ? ev?.mode ?? null : null;
      const toUse = mode === "dear" && ev.end > tick ? ev.end - tick : toBill;
      const discharge = mode === "pre" || mode === "cheap" ? 0 : Math.min(dischargeCap, stored, toUse ? stored / toUse : stored);
      const charge = mode === "cheap" ? Math.min(chargeCap, Math.max(0, storeMax - stored)) : 0;
      const lines = util === "power" && Array.isArray(flows) ? flows : [];
      const lineIn = lines.filter((f) => f.to === region).reduce((a, f) => a + (Number(f.delivered) || 0), 0);
      const lineOut = lines.filter((f) => f.from === region && f.delivered > 0).reduce((a, f) => a + (Number(f.sent) || 0), 0);
      const corp = st.ssi?.corp_id;
      const importedNow = bought2(util, region, st, contracts);
      const imported = tick > 0 ? bought2(util, region, st, contracts, tick + leadMin * 120) : importedNow;
      const sold = (contracts ?? []).filter((c) => c.utility === util && c.region === region && c.state === "Active" && c.seller === corp).reduce((a, c) => a + (c.amount ?? 0), 0);
      const free = Math.max(0, have + gen + discharge + imported + lineIn - load - sold - lineOut);
      let waiting = 0, unequipped = 0, starved = 0;
      for (const g of groups) {
        if (noRows || g.paused || hasWork(g) || bOf.get(g.building)?.baseload)
          continue;
        const rc = g.recipe != null && (st.recipes?.[String(g.recipe)] ?? rOf.get(g.recipe)) || null;
        if (!rc)
          continue;
        const draw = (bOf.get(g.building)?.draws?.[util] ?? 0) * g.count * dp(g) + (rc.draws?.[util] ?? 0) * g.count * (st.layouts?.[String(g.recipe)]?.fx?.rate ?? 1);
        if (!(draw > 0) || draw <= free)
          continue;
        if (g.equipped === 0) {
          unequipped += draw;
          continue;
        }
        if (!(rc.inputs ?? []).every((i) => stockOf(i.item) >= i.amount)) {
          starved += draw;
          continue;
        }
        waiting += draw;
      }
      const need = load + sold + lineOut + waiting + charge - gen - discharge - imported - lineIn;
      return { util, region, have, load, base, free, sold, gen, discharge, charge, mode, imported, ending: importedNow - imported, lineIn, lineOut, waiting, unequipped, starved, need };
    }
    return {
      courierCU,
      courierTurnaroundTicks,
      courierUpgradeFuelCost,
      fleetFuelCut,
      fleetSpeed,
      powerPriceMult,
      powerEvent,
      bought: bought2,
      powerMeasure
    };
  }

  // src/core/config.js
  function missingFields(obj, paths) {
    return paths.filter((p) => {
      let v = obj;
      for (const k of p.split(".")) {
        v = v?.[k];
        if (v === undefined || v === null)
          return true;
      }
      return false;
    });
  }
  function createConfig({ store, hasDom, W, ledgerApi, toast, h }) {
    function stopAll(why = "stop-all") {
      const live = [];
      try {
        if (W.earlyGame?.running) {
          W.earlyGame.stop();
          live.push("Autopilot");
        }
      } catch (e) {
        console.error(e);
      }
      try {
        if (W.cdFarm?.running) {
          W.cdFarm.stop();
          live.push("CD Farm");
        } else if (W.cdFarm?.pauseAuto?.())
          live.push("CD Farm Auto");
      } catch (e) {
        console.error(e);
      }
      try {
        if (W.corePlan?.running) {
          W.corePlan.stop();
          live.push("Core plan");
        }
      } catch (e) {
        console.error(e);
      }
      try {
        if (W.labRunner?.running) {
          W.labRunner.stop();
          live.push("Lab");
        }
      } catch (e) {
        console.error(e);
      }
      try {
        if (W.autoSell?.running) {
          W.autoSell.stop();
          live.push("Auto ship");
        }
      } catch (e) {
        console.error(e);
      }
      try {
        if (W.autoWithdraw?.running) {
          W.autoWithdraw.stop();
          live.push("Auto withdraw");
        }
      } catch (e) {
        console.error(e);
      }
      try {
        if (W.autoTransfer?.running) {
          W.autoTransfer.stop();
          live.push("Auto transfer");
        }
      } catch (e) {
        console.error(e);
      }
      try {
        if (W.autoUtil?.running) {
          W.autoUtil.stop();
          live.push("Auto utilities");
        }
      } catch (e) {
        console.error(e);
      }
      try {
        if (W.autoModules?.running) {
          W.autoModules.stop();
          live.push("Auto modules");
        }
      } catch (e) {
        console.error(e);
      }
      try {
        if (W.autoCourier?.running) {
          W.autoCourier.stop();
          live.push("Auto courier");
        }
      } catch (e) {
        console.error(e);
      }
      try {
        if (W.autoHq?.running) {
          W.autoHq.stop();
          live.push("Auto HQ");
        }
      } catch (e) {
        console.error(e);
      }
      ledgerApi.add("--", "info", "stop all (" + why + "): " + (live.join(" + ") || "nothing was running"));
      toast(live.length ? "Stopped " + live.join(" + ") + " (" + why + ")" : "Nothing was running");
      return live;
    }
    const onKey = (e) => {
      if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === "KeyX") {
        e.preventDefault();
        stopAll("Alt+Shift+X");
      }
    };
    if (hasDom)
      addEventListener("keydown", onKey, true);
    const rep = (_k, v) => v === Infinity ? "Infinity" : v;
    const rev = (_k, v) => v === "Infinity" ? Infinity : v;
    const MODS = ["earlyGame", "cdFarm", "labRunner", "autoUtil", "autoTransfer", "corePlan", "moduleWatch", "autoModules", "autoCourier", "autoHq"];
    function exportConfig() {
      const out = { app: "idlecorp-toolkit", format: 1, exportedAt: new Date().toISOString() };
      for (const m of MODS)
        out[m] = W[m]?.exportCfg?.() ?? null;
      return JSON.stringify(out, rep, 2);
    }
    function importConfig(text) {
      let o;
      try {
        o = JSON.parse(text, rev);
      } catch {
        throw new Error("not valid JSON");
      }
      if (!o || o.app !== "idlecorp-toolkit" || o.format !== 1)
        throw new Error("not an IdleCorp Toolkit export");
      const report = [];
      for (const m of MODS) {
        if (!o[m])
          continue;
        if (!W[m]?.importCfg) {
          report.push(m + ": module not loaded, skipped");
          continue;
        }
        const r = W[m].importCfg(o[m]);
        report.push(m + ": " + r.applied.length + " applied" + (r.skipped.length ? ", skipped " + r.skipped.join(", ") : ""));
      }
      return report.join(" · ");
    }
    function download(name, text) {
      const a = h("a", { href: URL.createObjectURL(new Blob([text], { type: "application/json" })), download: name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    function exportFile() {
      download("idlecorp-toolkit-" + new Date().toISOString().slice(0, 10) + ".json", exportConfig());
      toast("Exported settings", "success");
    }
    function importFile() {
      const input = h("input", { type: "file", accept: "application/json,.json", hidden: true });
      input.addEventListener("change", async () => {
        try {
          toast("Imported — " + importConfig(await input.files[0].text()), "success");
        } catch (e) {
          toast("Import failed: " + e.message, "error");
        }
        input.remove();
      });
      document.body.append(input);
      input.click();
    }
    const settings = (key) => ({
      load: () => {
        try {
          return JSON.parse(store?.getItem(key) || "null");
        } catch {
          return null;
        }
      },
      save: (v) => {
        try {
          store?.setItem(key, JSON.stringify(v));
        } catch {}
      }
    });
    function cleanup() {
      if (hasDom)
        removeEventListener("keydown", onKey, true);
    }
    return { stopAll, exportConfig, importConfig, exportFile, importFile, missingFields, settings, cleanup };
  }

  // src/core/plans.js
  var okText = (t, a) => t.replace(/\{([^}]+)\}/g, (_, n) => a.has(n));
  var COND = {
    all(c, a) {
      for (const x of c.of) {
        const [ok, why] = checkCond(x, a);
        if (!ok)
          return [false, why];
      }
      return [true, c.okWhy != null ? okText(c.okWhy, a) : "all hold"];
    },
    any(c, a) {
      const whys = [];
      for (const x of c.of) {
        const [ok, why] = checkCond(x, a);
        if (ok)
          return [true, why];
        whys.push(why);
      }
      return [false, whys.join("; ")];
    },
    not: (c, a) => {
      const [ok, why] = checkCond(c.of, a);
      return [!ok, why];
    },
    unlocked: (c, a) => {
      const miss = c.of.filter((b) => !a.unlocked(b));
      return [!miss.length, miss.length ? "not unlocked: " + miss.join(", ") : c.okWhy ?? "all unlocked"];
    },
    locked: (c, a) => a.unlocked(c.of) ? [false, c.noWhy ?? c.of + " is unlocked"] : [true, c.okWhy ?? "not unlocked yet"],
    owned: (c, a) => {
      const miss = c.of.filter((b) => !(a.owned(b) >= (c.min ?? 1)));
      return [!miss.length, miss.length ? "missing: " + miss.join(", ") : c.okWhy ?? "built"];
    },
    ownedSum: (c, a) => {
      const n = c.of.reduce((x, b) => x + a.owned(b), 0);
      return [n >= c.min, c.of.join(" + ") + " " + n + (n >= c.min ? " >= " : " < ") + c.min];
    },
    running: (c, a) => {
      const miss = c.of.filter(([b, r]) => !(a.running(b, r) >= (c.min ?? 1)));
      return [!miss.length, miss.length ? "not running: " + miss.map(([b, r]) => b + " on " + r).join(", ") : "running"];
    },
    runningEquipped: (c, a) => {
      const miss = c.of.filter(([b, r]) => !(a.runningEquipped(b, r) >= (c.min ?? 1)));
      return [!miss.length, miss.length ? "not running: " + miss.map(([b, r]) => b + " on " + r).join(", ") : "running"];
    },
    stock: (c, a) => {
      const n = a.has(c.of);
      return [n >= c.min, c.of + " stock " + n + (n >= c.min ? " >= " : " < ") + c.min];
    },
    acresUsed: (c, a) => [a.acresUsed >= c.min, a.acresUsed + " acres used, " + c.min + " needed"],
    researching: (c, a) => a.researching(c.of) ? [true, c.of + " researching"] : [false, c.of + " not researching"],
    ref: (c, a) => a.ref(c.of) ? [true, c.of] : [false, "not " + c.of],
    targetsMet: (c, a) => a.targetsMet(c.of) ? [true, "at target"] : [false, "not at target: " + c.of.join(", ")]
  };
  function checkCond(c, a) {
    const f = COND[c?.type] ?? a.types?.[c?.type];
    if (!f)
      throw new Error("plan condition: unknown type " + JSON.stringify(c?.type));
    return f(c, a);
  }
  var testCond = (c, a) => checkCond(c, a)[0];
  var XERAPHIRE_LATEGAME_NEVER = [
    "Bauxite",
    "Aluminum Sheet",
    "Light Frame",
    "Machine Frame",
    "Automated Frame",
    "Steel Sheet",
    "Crude Oil",
    "Fuel",
    "Rubber",
    "Plastic",
    "Lithium",
    "Lubricant",
    "Paint",
    "Bolt",
    "Gear",
    "Belt",
    "Chain",
    "Battery",
    "Tire",
    "Combustion Engine",
    "Truck",
    "Silicon",
    "Microchip",
    "Circuit Board",
    "Processor",
    "Display",
    "Server",
    "Manifest Seal",
    "Trade Secret",
    "Lockwire"
  ];
  var XERAPHIRE = {
    id: "xeraphire",
    label: "Xeraphire Plan",
    desc: "Early game (Phases 1-5), core game (Stages A-D), and achievement-focused lategame (Stages E-G): auto multi-region expansion, Drafting Bureau CD acceleration, Refinery & infrastructure, Car Vertical Integration, self-craft Collector, and module/power/logistics achievements.",
    courier: "balanced",
    transfers: {
      priority: "fuelFirst",
      routes: [
        { from: 0, to: "chartered", item: "Fuel", minDest: 100, targetDest: 300, reserve: 100 },
        { from: 0, to: "chartered", item: "Iron Frame", minDest: 10, targetDest: 30, reserve: 40 },
        { from: 0, to: "chartered", item: "Concrete", minDest: 40, targetDest: 120, reserve: 100 },
        { from: 0, to: "chartered", item: "Glass", minDest: 20, targetDest: 60, reserve: 50 }
      ]
    },
    early: {
      defaults: {
        sawmills: 6,
        workshops: 2,
        ironFrameWorkshops: 1,
        ironMines: 1,
        coalMines: 1,
        quarries: 1,
        smelters: 1,
        kilns: 1,
        labs: 1,
        goldMines: Infinity,
        dispatchOffice: true,
        workshopPlanks: 205,
        landPaybackHours: 2,
        maxAcrePrice: 500,
        maxAcrePriceEarly: 3000,
        maxAcrePriceCritical: 5000,
        landCashShare: 0.02,
        cdBooster: true,
        boosterBatch: 10,
        boosterFarmGapMs: 30000,
        boosterMinCash: 20000,
        boosterKeepCash: 1e4,
        boosterAcres: 5,
        woodReserve: 60,
        sellAll: true,
        sellKeepMinutes: 30,
        neverSell: [],
        smallLoadsUntil: 25,
        minSmallLoad: 20,
        autoShipCotton: true,
        buyKits: true,
        maxBuyPrice: 3,
        postBuyOrders: true,
        buyOrderMult: 1.5,
        orderHoldHours: 24,
        saveForCritical: true,
        maxUnequippedCamps: 3,
        resumePaused: true,
        floorUpgrades: true,
        floorBuyMult: 1.5
      },
      unlocks: [
        { b: "Sawmill", phase: 2 },
        { b: "Workshop", phase: 3, gate: { type: "stockOrMade", item: "Planks", need: "workshopPlanks", maker: "Sawmill" } },
        { b: "Mine", phase: 4 },
        { b: "Quarry", phase: 4 },
        { b: "Smelter", phase: 4 },
        { b: "Factory", phase: 5 },
        { b: "Kiln", phase: 5 },
        { b: "Paper Mill", phase: 5 },
        { b: "Manufacturing Lab", phase: 5 },
        { b: "Dispatch Office", phase: 5, optional: true, when: "dispatchOffice" }
      ],
      phases: [
        { phase: 1, until: { type: "ownedSum", of: ["Lumber Camp", "Farm"], min: 2 } },
        { phase: 2, until: { type: "all", of: [{ type: "unlocked", of: ["Sawmill"] }, { type: "owned", of: ["Sawmill"] }, { type: "acresUsed", min: 25 }] } },
        { phase: 3, until: { type: "unlocked", of: ["Workshop"] } },
        { phase: 4, until: { type: "ref", of: "smelting" } }
      ],
      done: { type: "all", of: [
        { type: "ref", of: "requiredUnlocks" },
        { type: "owned", of: ["Sawmill", "Workshop", "Mine", "Quarry", "Kiln", "Manufacturing Lab", "Smelter"] },
        { type: "running", of: [["Workshop", "Assemble Iron Frame"]] }
      ] },
      refs: { smelting: { type: "runningEquipped", of: [["Smelter", "Roll Iron Sheet"]] } },
      assign: [
        { b: "Lumber Camp", task: "Fell Wood" },
        { b: "Farm", task: "Grow Cotton" },
        { b: "Sawmill", task: "Saw Planks" },
        { b: "Quarry", task: "Quarry Limestone" },
        { b: "Smelter", task: "Roll Iron Sheet" },
        { b: "Mine", pick: ["Mine Iron Ore", "Mine Coal", "Mine Gold Ore"] },
        { b: "Workshop", pick: ["Assemble Wooden Frame", "Assemble Iron Frame"] },
        { b: "Kiln", capped: "Mix Concrete" }
      ],
      targets: [
        { b: "Sawmill", recipe: "Saw Planks", have: "owned", target: { type: "demand", cfg: "sawmills", item: "Planks", startedBy: "Workshop", early: { at: 50, n: 3, else: 1 }, per: ["workshops", 2], headroom: 1.25, stockMinutes: 60 } },
        { b: "Workshop", recipe: "Assemble Wooden Frame", have: "runningPool", target: { cfg: "workshops" } },
        { b: "Mine", recipe: "Mine Iron Ore", have: "running", target: { type: "feed", min: "ironMines", feeds: "Roll Iron Sheet", by: "Smelter", count: "smelters" } },
        { b: "Mine", recipe: "Mine Coal", have: "running", target: { type: "feed", min: "coalMines", feeds: "Roll Iron Sheet", by: "Smelter", count: "smelters" } },
        { b: "Quarry", recipe: "Quarry Limestone", have: "owned", target: { cfg: "quarries" } },
        { b: "Smelter", recipe: "Roll Iron Sheet", have: "owned", target: { cfg: "smelters" } },
        { b: "Kiln", recipe: "Mix Concrete", have: "owned", target: { cfg: "kilns" } },
        { b: "Manufacturing Lab", recipe: null, have: "owned", target: { cfg: "labs" } },
        { b: "Workshop", recipe: "Assemble Iron Frame", have: "runningPool", target: { cfg: "ironFrameWorkshops" }, when: { type: "ref", of: "smelting" }, assignWhen: { type: "ref", of: "smelting" } },
        {
          b: "Mine",
          recipe: "Mine Gold Ore",
          have: "running",
          target: { type: "gold", cfg: "goldMines", auto: 10 },
          openEnded: true,
          when: { type: "targetsMet", of: ["Mine Iron Ore", "Mine Coal", "Quarry Limestone"] }
        }
      ],
      rules: [
        { rule: "resumePaused", keep: true },
        { rule: "power", keep: true },
        { rule: "boosterCleanup", keep: true },
        { rule: "assignPool" },
        { rule: "idleGroups" },
        { rule: "buyKits" },
        { rule: "unlock", keep: true },
        { rule: "floors" },
        { rule: "sell", keep: true },
        { rule: "planBuildings" },
        { rule: "booster" },
        { rule: "fillers", of: ["Farm", "Lumber Camp"], wallAfter: "Workshop" }
      ],
      homeMade: ["Wood", "Planks", "Wooden Frame", "Iron Frame"],
      neverSell: ["Planks", "Wooden Frame", "Iron Frame", "Money", "Construction Data", "Manufacturing Data", "Research Data", "Logistics Data"],
      neverBuy: ["Logistics Data", "Construction Data"],
      sell: { autoShip: { item: "Cotton", cfg: "autoShipCotton" }, always: ["Wood", "Cotton"], smallLoads: { items: ["Wood", "Cotton"], until: ["Lumber Camp", "Farm"] }, reserve: { Wood: "woodReserve" } },
      booster: { building: "Lumber Camp", after: "Workshop" },
      groupNames: {
        "Fell Wood": "Fell Wood",
        "Grow Cotton": "Grow Cotton",
        "Saw Planks": "Planks",
        "Assemble Wooden Frame": "Frame Timber",
        "Assemble Iron Frame": "Iron Frames",
        "Mine Iron Ore": "Iron",
        "Mine Coal": "Coal",
        "Mine Gold Ore": "Gold",
        "Quarry Limestone": "Limestone",
        "Roll Iron Sheet": "Iron Sheet",
        "Mix Concrete": "Concrete"
      },
      checklist: [
        { label: "Sawmills", have: ["owned", "Sawmill"], target: "Saw Planks" },
        { label: "Workshops (Frame Timber)", have: ["running", "Workshop", "Assemble Wooden Frame"], target: "Assemble Wooden Frame" },
        { label: "Iron Mines", have: ["running", "Mine", "Mine Iron Ore"], target: "Mine Iron Ore" },
        { label: "Coal Mines", have: ["running", "Mine", "Mine Coal"], target: "Mine Coal" },
        { label: "Limestone Quarries", have: ["owned", "Quarry"], target: "Quarry Limestone" },
        { label: "Smelters", have: ["owned", "Smelter"], target: "Roll Iron Sheet" },
        { label: "Gold Mines", have: ["running", "Mine", "Mine Gold Ore"], target: "Mine Gold Ore" },
        { label: "Workshops (Iron Frames)", have: ["running", "Workshop", "Assemble Iron Frame"], target: "Assemble Iron Frame" }
      ]
    },
    core: {
      defaults: {
        landPaybackAB: 20,
        cottonFarmHourly: 790,
        landPaybackFraction: 1 / 3,
        cashReserve: 0,
        ifReserve: 44,
        bufferAcres: 2,
        cyclesPerHour: 600,
        handoff: true,
        handoffStopAutopilot: true,
        unlocks: true,
        land: true
      },
      unlocks: ["Assembly Plant", "Retail Store", "Oil Rig"],
      unlockGates: { "Oil Rig": "retailCheckpoint" },
      engineItems: [
        "Wood",
        "Planks",
        "Iron Sheet",
        "Concrete",
        "Glass",
        "Bookshelf",
        "Table",
        "Chair",
        "Bench",
        "Wooden Frame",
        "Iron Frame",
        "Iron Ore",
        "Coal",
        "Limestone",
        "Sand",
        "Copper Ore",
        "Copper Wire",
        "Wired Frame"
      ],
      start: [
        {
          id: "S1",
          type: "earlyDone",
          covers: ["S2", "S3", "S4"],
          keep: { S3: ["Workshop", "Assemble Iron Frame"] },
          doneWhy: "Autopilot: Plan done",
          okWhy: "S2-S4 hold",
          noWhy: "Autopilot has not finished the Early-Game Plan, and S2-S4 do not all hold"
        },
        { id: "S2", type: "unlocked", of: ["Mine", "Quarry", "Sawmill", "Smelter", "Workshop", "Kiln", "Manufacturing Lab"] },
        { id: "S3", type: "all", okWhy: "running, Iron Frames {Iron Frame}", of: [
          { type: "running", of: [["Smelter", "Roll Iron Sheet"], ["Workshop", "Assemble Iron Frame"], ["Workshop", "Assemble Wooden Frame"]] },
          { type: "stock", of: "Iron Frame", min: 16 }
        ] },
        { id: "S4", type: "owned", of: ["Manufacturing Lab", "Kiln", "Mine", "Quarry"] },
        { id: "S5", type: "locked", of: "Assembly Plant", noWhy: "Assembly Plant is already unlocked (join at stage B or later)" },
        { id: "S6", type: "cashRising" },
        { id: "S7", type: "cottonBid" }
      ],
      stages: [
        { id: "A", name: "start", when: { type: "startOk", ignore: ["S5"], strict: ["S7"], gate: "S1" } },
        { id: "B", name: "Assembly Plant unlock", when: { type: "researching", of: "Assembly Plant" } },
        { id: "C", name: "Retail Store unlock", when: { type: "unlocked", of: ["Assembly Plant"] } },
        { id: "D", name: "Retail Store built", when: { type: "owned", of: ["Retail Store"] } }
      ],
      end: [
        { id: "E1", name: "money engine runs", type: "retailSelling", hoursText: "6 h" },
        { id: "E2", name: "only endgame unlocks left", type: "unlocked", of: ["Assembly Plant", "Retail Store", "Oil Rig"], okWhy: "Assembly Plant, Retail Store and Oil Rig unlocked" },
        { id: "E3", name: "CD on the Farm cycle", type: "cdFarmCycle", building: "Farm", batchType: "farm", frames: "Wooden Frame", framesBelow: 20, failSlack: 20, batchWithin: 1 },
        { id: "E4", name: "land done", type: "landDone" },
        { id: "E5", name: "cash in hand", type: "cashInHand", hours: 3 }
      ],
      landRule: { wallCd: 505000, batchType: "farm", limitDivisor: 3, later: [["Retail Store", 3], ["Assembly Plant", 5]] },
      land: { stages: ["A", "B"], cdBlock: "A", buildoutBlock: "B" },
      maxShelves: 4,
      reserve: { stages: ["D", "END"], items: ["Wooden Frame", "Planks"] },
      lategame: {
        stages: [
          { id: "E", name: "Multi-region & Refinery prep" },
          { id: "F", name: "Refinery & infrastructure" },
          { id: "G", name: "Lategame achievements" }
        ],
        conditions: [
          { id: "L1", name: "multi-region chartered", type: "charteredRegions", min: 2 },
          { id: "L2", name: "Drafting Bureau active", type: "owned", of: ["Drafting Bureau"], min: 1 },
          { id: "L3", name: "Refinery & Chemical Plant unlocked", type: "unlocked", of: ["Refinery", "Chemical Plant"] },
          { id: "L4", name: "lategame infrastructure ready", type: "unlocked", of: ["Refinery", "Chemical Plant", "Power Plant", "Depot"] }
        ]
      },
      directors: {
        resume: { order: 10, defaults: { resumeGraceMin: 2 } },
        utilities: { order: 12 },
        buildout: {
          order: 40,
          defaults: {
            keepFrameTimber: 1,
            needFurnitureFloor: true,
            applyFurnitureFloor: true,
            floorRetryMin: 10,
            conversionWaves: 4,
            waveGapHours: 3,
            waveSlackAcres: 4,
            waveCashAhead: 3,
            woodRunsPerSawmill: 2,
            glassGate: 100,
            concreteGate: 400,
            ftKeepHours: 2,
            ftBlockedMin: 30,
            ftKeepMax: 19,
            rebalanceHours: 6,
            benchWorkshops: 1,
            moveGainPct: 3,
            stockBurnHours: 24,
            stepBackHours: 4,
            stockBand: 10,
            plankReserve: 1000,
            planHoldMin: 30,
            boardSmoothHours: 2,
            plankEmaHours: 2,
            convertPaybackH: 6,
            convertConfirmed: false,
            convertProtect: []
          },
          tables: {
            furniture: [["bookshelf", "Bookshelf", "Make Bookshelf"], ["table", "Table", "Make Table"], ["chair", "Chair", "Make Chair"]],
            recipes: {
              wood: "Fell Wood",
              planks: "Saw Planks",
              ft: "Assemble Wooden Frame",
              rivet: "Assemble Iron Frame",
              cotton: "Grow Cotton",
              glass: "Blow Glass",
              concrete: "Mix Concrete"
            },
            floors: { furniture: { design: "workshopV1", label: "Workshop v1 floor (x5)" }, bench: { design: "rivetX3", label: "Rivet x3 floor" } },
            mix: { bookshelf: 0.4, table: 0.3, chair: 0.3 },
            floor: { "Lumber Camp": 3, Sawmill: 2, Workshop: 5 },
            engine: ["Lumber Camp", "Sawmill", "Workshop"],
            bench: { recipe: "Make Bench", floor: 3, hours: 48 },
            block: { share: 1200, hourly: 1444 }
          }
        },
        retail: {
          order: 45,
          defaults: {
            stockHoursPerShelf: 1,
            retailSampleMin: 10,
            retailCheckHours: 2,
            retailMaxHours: 4,
            retailAppetiteTol: 15,
            capStockHours: 2,
            failTtlHours: 12,
            retailSamplePassPct: 70,
            retailRating: 9000,
            retailRatingMin: 90,
            retailE1Hours: 6,
            retailShelfDropMin: 60,
            retailGoneMin: 10,
            retailRunsPerWave: 5,
            rivalStockHours: 2
          },
          tables: {
            goods: { Bookshelf: "Make Bookshelf", Table: "Make Table", Chair: "Make Chair", Bench: "Make Bench" },
            store: "Retail Store",
            groupName: "Retail",
            ftRecipe: "Assemble Wooden Frame",
            ftGroup: "Frame Timber"
          }
        },
        expand: {
          order: 47,
          defaults: {
            expand: "ask",
            expandAfterGate: "auto",
            expandPaybackH: 24,
            expandLategamePaybackH: 48,
            expandBillHours: 3,
            expandMarginPct: 25,
            expandPlanksH: 1,
            expandEquipMin: 30,
            expandToastMin: 30,
            heartlandLandCap: false,
            expandFeed: true,
            expandFeedH: 6
          }
        },
        lab: {
          order: 55,
          defaults: {
            labPreset: true,
            labGroup: true,
            labTarget: 2,
            labTargetLategame: 4,
            mdRich: 1e6,
            labAdopt: true
          },
          tables: {
            furniture: ["Make Bookshelf", "Make Table", "Make Chair", "Make Bench"],
            preset: [["Bookshelf", 2], ["Planks", 0], ["Table", 2], ["Chair", 2]],
            lategamePreset: [["Bookshelf", 2], ["Table", 2], ["Chair", 2], ["Planks", 0], ["Wood", 0], ["Fuel", 0]],
            maxLabs: 4,
            tier2Rd: 5
          }
        },
        ladder: {
          order: 60,
          defaults: {
            ladderPace: "balanced",
            ladderPaceD: "fast",
            ladderSpareAcres: 0
          },
          tables: {
            bankFor: "Retail Store",
            after: ["Oil Rig", "Refinery", "Chemical Plant", "Power Plant", "Solar Farm", "Battery Bank", "Substation", "Depot", "Chip Fab", "Data Center", "Office"],
            batchType: "farm"
          }
        },
        slot: { order: 70, defaults: { dir_slot: true, slotLotMin: 150000, slotMinMinutes: 60, slotRearmMinutes: 15 } },
        sell: { order: 75, defaults: { dir_sell: true, sellKeepHours: 48, sellKitBuilds: 3, sellSaturatedHours: 24, sellCooldownMinutes: 60 } },
        cadence: {
          order: 80,
          defaults: { dir_cadence: true, shelfHours: 1, kitWaveBuilds: 3 },
          tables: {
            never: ["Wood", "Planks", "Iron Sheet", "Concrete", "Glass", "Bookshelf", "Table", "Chair", "Bench", "Wooden Frame", "Iron Frame", "Copper Wire", "Wired Frame"],
            lategameNever: [...XERAPHIRE_LATEGAME_NEVER],
            targets: [["Iron Frame", 80], ["Wired Frame", 12], ["Copper Wire", 200], ["Copper Ore", 2000]]
          }
        },
        endgame: {
          order: 90,
          on: true,
          defaults: {
            lategameGoal: "achievements",
            draftingOn: true,
            draftingMaxBureaus: 2,
            draftingMinMd: 500000,
            draftingWiredKeep: 12,
            ownPowerMinMw: 150,
            supplyChainRegion: 0,
            collectorOn: true,
            qualityControlOn: true,
            powerAchOn: true
          },
          tables: {
            minesPerSmelter: 5,
            smelters: 1,
            chain: [
              { b: "Assembly Plant", r: "Assemble Wired Frame", feeds: ["Wired Frame"] },
              { b: "Smelter", r: "Draw Copper Wire", feeds: ["Copper Wire", "Wired Frame"] },
              { b: "Mine", r: "Mine Copper Ore", feeds: ["Copper Ore", "Copper Wire", "Wired Frame"] }
            ],
            drafting: {
              building: "Drafting Bureau",
              tiers: [
                { recipe: "Draft Machine Plans", frame: "Machine Frame", keep: 4, mdCost: 8000 },
                { recipe: "Draft Light Plans", frame: "Light Frame", keep: 4, mdCost: 3600 },
                { recipe: "Draft Wired Plans", frame: "Wired Frame", keep: 12, mdCost: 1500 }
              ]
            },
            infraUnlocks: ["Drafting Bureau", "Refinery", "Chemical Plant", "Power Plant", "Solar Farm", "Battery Bank", "Substation", "Depot", "Chip Fab", "Data Center", "Office"],
            petrochem: [
              { b: "Oil Rig", r: "Pump Crude Oil", min: 2, floor: { key: "mineX3", label: "x3 merge floor", rate: 3 } },
              { b: "Refinery", r: "Refine Fuel", min: 1 },
              { b: "Refinery", r: "Crack Plastic", min: 1 },
              { b: "Refinery", r: "Refine Rubber", min: 1 }
            ],
            scale: {
              product: "Car",
              recipe: "Assemble Car",
              unlocks: ["Chemical Plant", "Refinery"],
              floors: {
                "Lumber Camp": { key: "mineX3", label: "x3 merge floor", rate: 3 },
                Mine: { key: "mineX3", label: "x3 merge floor", rate: 3 },
                Quarry: { key: "mineX3", label: "x3 merge floor", rate: 3 },
                "Oil Rig": { key: "mineX3", label: "x3 merge floor", rate: 3 },
                Sawmill: { key: "sawX2", label: "Saw x2 floor", rate: 2 },
                Smelter: { key: "smeltX3", label: "Smelt x3 floor", rate: 3 },
                Kiln: { key: "kilnX3", label: "Kiln x3 floor", rate: 3 },
                "Assemble Wooden Frame": { key: "workshopV1", label: "Frame Timber x5 floor", rate: 5 },
                "Assemble Iron Frame": { key: "rivetX3", label: "Rivet x3 floor", rate: 3 }
              },
              reclaimRecipes: ["Make Bench", "Make Chair", "Make Table", "Make Bookshelf", "Grow Cotton", "Mine Gold Ore"]
            }
          }
        }
      }
    }
  };
  var TRUCK_CHAIN_ITEMS = [
    "Wood",
    "Planks",
    "Wooden Frame",
    "Iron Ore",
    "Coal",
    "Iron Sheet",
    "Iron Frame",
    "Copper Ore",
    "Copper Wire",
    "Wired Frame",
    "Bauxite",
    "Aluminum Sheet",
    "Light Frame",
    "Steel Sheet",
    "Crude Oil",
    "Rubber",
    "Plastic",
    "Limestone",
    "Sand",
    "Glass",
    "Lithium",
    "Lubricant",
    "Paint",
    "Bolt",
    "Gear",
    "Belt",
    "Chain",
    "Battery",
    "Tire",
    "Combustion Engine",
    "Truck",
    "Concrete",
    "Bookshelf",
    "Table",
    "Chair",
    "Bench"
  ];
  var TRUCK_CHAIN = {
    id: "truck-chain",
    label: "Truck Chain",
    desc: "Ground up (0) to maximum self-sufficient Truck production: fast early bootstrap, furniture cash/CD engine to Refinery & Chemical Plant, then bottom-up floor-upgraded Truck chain scaling to full Heartland capacity.",
    courier: "transferFirst",
    transfers: {
      priority: "kitFirst",
      routes: [
        { from: 0, to: "chartered", item: "Fuel", minDest: 150, targetDest: 400, reserve: 100 },
        { from: 0, to: "chartered", item: "Iron Frame", minDest: 20, targetDest: 60, reserve: 40 },
        { from: 0, to: "chartered", item: "Concrete", minDest: 60, targetDest: 180, reserve: 100 },
        { from: 0, to: "chartered", item: "Glass", minDest: 30, targetDest: 90, reserve: 50 }
      ]
    },
    early: {
      ...XERAPHIRE.early,
      defaults: { ...XERAPHIRE.early.defaults, neverSell: [...XERAPHIRE.early.defaults.neverSell] },
      unlocks: XERAPHIRE.early.unlocks.filter((u) => u.b !== "Paper Mill").map((u) => ({ ...u })),
      phases: XERAPHIRE.early.phases.map((p) => ({ ...p })),
      assign: XERAPHIRE.early.assign.map((a) => ({ ...a })),
      targets: XERAPHIRE.early.targets.map((t) => ({ ...t })),
      rules: XERAPHIRE.early.rules.map((r) => ({ ...r })),
      homeMade: [...XERAPHIRE.early.homeMade],
      neverSell: [...XERAPHIRE.early.neverSell],
      neverBuy: [...XERAPHIRE.early.neverBuy],
      sell: {
        autoShip: { ...XERAPHIRE.early.sell.autoShip },
        always: [...XERAPHIRE.early.sell.always],
        smallLoads: { items: [...XERAPHIRE.early.sell.smallLoads.items], until: [...XERAPHIRE.early.sell.smallLoads.until] },
        reserve: { ...XERAPHIRE.early.sell.reserve }
      },
      booster: { ...XERAPHIRE.early.booster },
      groupNames: { ...XERAPHIRE.early.groupNames },
      checklist: XERAPHIRE.early.checklist.map((c) => ({ ...c }))
    },
    core: {
      ...XERAPHIRE.core,
      defaults: { ...XERAPHIRE.core.defaults },
      unlocks: ["Assembly Plant", "Retail Store", "Oil Rig", "Chemical Plant"],
      unlockGates: { "Oil Rig": "retailCheckpoint" },
      engineItems: [...TRUCK_CHAIN_ITEMS],
      start: XERAPHIRE.core.start.map((s) => ({ ...s })),
      stages: XERAPHIRE.core.stages.map((s) => ({ ...s })),
      end: XERAPHIRE.core.end.map((e) => e.id === "E2" ? { id: "E2", name: "only endgame unlocks left", type: "unlocked", of: ["Assembly Plant", "Retail Store", "Oil Rig", "Chemical Plant"], okWhy: "Assembly Plant, Retail Store, Oil Rig and Chemical Plant unlocked" } : { ...e }),
      landRule: { ...XERAPHIRE.core.landRule, later: XERAPHIRE.core.landRule.later.map((x) => [...x]) },
      land: { ...XERAPHIRE.core.land },
      reserve: { stages: [...XERAPHIRE.core.reserve.stages], items: [...XERAPHIRE.core.reserve.items] },
      lategame: null,
      directors: {
        ...XERAPHIRE.core.directors,
        expand: {
          ...XERAPHIRE.core.directors.expand,
          defaults: { ...XERAPHIRE.core.directors.expand.defaults, expandAfterGate: "off" }
        },
        lab: {
          ...XERAPHIRE.core.directors.lab,
          defaults: { ...XERAPHIRE.core.directors.lab.defaults, labTargetLategame: 2 },
          tables: { ...XERAPHIRE.core.directors.lab.tables, maxLabs: 2, lategamePreset: null }
        },
        ladder: {
          ...XERAPHIRE.core.directors.ladder,
          defaults: { ...XERAPHIRE.core.directors.ladder.defaults },
          tables: { bankFor: "Retail Store", after: ["Oil Rig", "Refinery"], batchType: "farm" }
        },
        cadence: {
          order: 80,
          defaults: { ...XERAPHIRE.core.directors.cadence.defaults },
          tables: {
            never: [...TRUCK_CHAIN_ITEMS],
            targets: XERAPHIRE.core.directors.cadence.tables.targets.map((x) => [...x])
          }
        },
        endgame: {
          order: 90,
          on: true,
          tables: {
            minesPerSmelter: 5,
            smelters: 1,
            chain: XERAPHIRE.core.directors.endgame.tables.chain.map((c) => ({ ...c, feeds: [...c.feeds] })),
            scale: {
              product: "Truck",
              recipe: "Assemble Truck",
              unlocks: ["Chemical Plant", "Refinery"],
              floors: {
                "Lumber Camp": { key: "mineX3", label: "x3 merge floor", rate: 3 },
                Mine: { key: "mineX3", label: "x3 merge floor", rate: 3 },
                Quarry: { key: "mineX3", label: "x3 merge floor", rate: 3 },
                "Oil Rig": { key: "mineX3", label: "x3 merge floor", rate: 3 },
                Sawmill: { key: "sawX2", label: "Saw x2 floor", rate: 2 },
                Smelter: { key: "smeltX3", label: "Smelt x3 floor", rate: 3 },
                Kiln: { key: "kilnX3", label: "Kiln x3 floor", rate: 3 },
                "Assemble Wooden Frame": { key: "workshopV1", label: "Frame Timber x5 floor", rate: 5 },
                "Assemble Iron Frame": { key: "rivetX3", label: "Rivet x3 floor", rate: 3 }
              },
              reclaimRecipes: ["Make Bench", "Make Chair", "Make Table", "Make Bookshelf", "Grow Cotton", "Mine Gold Ore"]
            }
          }
        }
      }
    }
  };
  var POWER_GRID_ITEMS = [
    "Wood",
    "Planks",
    "Wooden Frame",
    "Iron Ore",
    "Coal",
    "Iron Sheet",
    "Iron Frame",
    "Limestone",
    "Concrete",
    "Copper Ore",
    "Copper Wire",
    "Battery"
  ];
  var POWER_GRID = {
    id: "power-grid",
    label: "Power Grid",
    desc: "Ground up (0) to self-sufficient 24/7 power production (3:2 Coal Mines at x3 to Power Plants at x2), scaling to Heartland capacity and selling surplus power contracts.",
    courier: "balanced",
    transfers: {
      priority: [
        { type: "jobPriority" },
        { type: "tier", label: "Power fuel", match: { items: ["Coal", "Fuel"] }, tier: 100 },
        { type: "tier", label: "Kit parts", match: { items: ["Concrete", "Iron Frame", "Wooden Frame"] }, tier: 80 },
        { type: "deficitRatio" },
        { type: "roundRobin" }
      ],
      routes: [
        { from: 0, to: "chartered", item: "Coal", minDest: 200, targetDest: 600, reserve: 400 },
        { from: 0, to: "chartered", item: "Fuel", minDest: 100, targetDest: 300, reserve: 100 }
      ]
    },
    early: {
      ...XERAPHIRE.early,
      defaults: {
        ...XERAPHIRE.early.defaults,
        coalMines: 2,
        labs: 0,
        powerPlants: 1,
        neverSell: [...XERAPHIRE.early.defaults.neverSell]
      },
      unlocks: XERAPHIRE.early.unlocks.filter((u) => !["Paper Mill", "Factory", "Manufacturing Lab"].includes(u.b)).map((u) => ({ ...u })).concat([{ b: "Power Plant", phase: 5 }]).sort((a, z) => Number(a.b === "Dispatch Office") - Number(z.b === "Dispatch Office")),
      phases: XERAPHIRE.early.phases.map((p) => ({ ...p })),
      done: { type: "all", of: [
        { type: "ref", of: "requiredUnlocks" },
        { type: "owned", of: ["Sawmill", "Workshop", "Mine", "Quarry", "Kiln", "Smelter", "Power Plant"] },
        { type: "running", of: [["Power Plant", "Burn Coal"]] }
      ] },
      assign: [
        ...XERAPHIRE.early.assign.map((a) => ({ ...a })),
        { b: "Power Plant", task: "Burn Coal" }
      ],
      targets: [
        ...XERAPHIRE.early.targets.filter((t) => t.b !== "Manufacturing Lab").map((t) => ({ ...t })),
        { b: "Power Plant", recipe: "Burn Coal", have: "owned", target: { cfg: "powerPlants" } }
      ],
      rules: XERAPHIRE.early.rules.map((r) => ({ ...r })),
      homeMade: [...XERAPHIRE.early.homeMade],
      neverSell: [...XERAPHIRE.early.neverSell, "Coal", "Concrete"],
      neverBuy: [...XERAPHIRE.early.neverBuy],
      sell: {
        autoShip: { ...XERAPHIRE.early.sell.autoShip },
        always: [...XERAPHIRE.early.sell.always],
        smallLoads: { items: [...XERAPHIRE.early.sell.smallLoads.items], until: [...XERAPHIRE.early.sell.smallLoads.until] },
        reserve: { ...XERAPHIRE.early.sell.reserve }
      },
      booster: { ...XERAPHIRE.early.booster },
      groupNames: { ...XERAPHIRE.early.groupNames, "Burn Coal": "Power Plant" },
      checklist: [
        ...XERAPHIRE.early.checklist.map((c) => ({ ...c })),
        { label: "Power Plants", have: ["running", "Power Plant", "Burn Coal"], target: "Burn Coal" }
      ]
    },
    core: {
      ...XERAPHIRE.core,
      defaults: {
        ...XERAPHIRE.core.defaults,
        land: false,
        powerSellAuto: true,
        powerOfferRate: 850,
        powerOfferDuration: 172800,
        powerOfferGraceTicks: 120,
        powerMinChunkMw: 25,
        powerReserveMw: 5,
        powerCoalBufferMin: 30
      },
      unlocks: ["Battery Bank", "Substation"],
      unlockGates: {},
      engineItems: [...POWER_GRID_ITEMS],
      start: [
        {
          id: "S1",
          type: "earlyDone",
          covers: ["S2", "S3"],
          keep: { S3: ["Power Plant", "Burn Coal"] },
          doneWhy: "Autopilot: Plan done",
          okWhy: "S2-S3 hold",
          noWhy: "Autopilot has not finished the Early-Game Plan, and S2-S3 do not all hold"
        },
        { id: "S2", type: "unlocked", of: ["Mine", "Quarry", "Sawmill", "Smelter", "Workshop", "Kiln", "Power Plant"] },
        { id: "S3", type: "owned", of: ["Power Plant"] }
      ],
      stages: [
        { id: "A", name: "start", when: { type: "startOk", ignore: [], strict: [], gate: "S1" } },
        { id: "D", name: "Power Grid active", when: { type: "owned", of: ["Power Plant"] } }
      ],
      end: [
        { id: "E1", name: "power plant built", type: "owned", of: ["Power Plant"], min: 1, okWhy: "Power Plant built" }
      ],
      landRule: { ...XERAPHIRE.core.landRule, later: [] },
      land: { stages: [], cdBlock: null, buildoutBlock: null },
      reserve: { stages: ["D", "END"], items: ["Wooden Frame", "Planks", "Coal", "Concrete"] },
      lategame: null,
      directors: {
        ...XERAPHIRE.core.directors,
        buildout: { ...XERAPHIRE.core.directors.buildout, on: false },
        retail: { ...XERAPHIRE.core.directors.retail, on: false },
        expand: { ...XERAPHIRE.core.directors.expand, on: false },
        lab: { ...XERAPHIRE.core.directors.lab, on: false },
        ladder: { ...XERAPHIRE.core.directors.ladder, on: false },
        cadence: {
          order: 80,
          defaults: { ...XERAPHIRE.core.directors.cadence.defaults },
          tables: {
            never: [...POWER_GRID_ITEMS],
            targets: [["Coal", 400], ["Concrete", 100], ["Wooden Frame", 40], ["Iron Frame", 20]]
          }
        },
        endgame: {
          order: 90,
          on: true,
          tables: {
            minesPerSmelter: 0,
            smelters: 0,
            chain: [],
            powerGrid: {
              plantBuilding: "Power Plant",
              plantRecipe: "Burn Coal",
              plantFloor: { key: "powerX2", label: "Power x2 floor", rate: 2 },
              fuelBuilding: "Mine",
              fuelRecipe: "Mine Coal",
              fuelFloor: { key: "mineX3", label: "x3 merge floor", rate: 3 },
              support: [
                { b: "Lumber Camp", r: "Fell Wood", min: 1, floor: { key: "mineX3", label: "x3 merge floor", rate: 3 } },
                { b: "Sawmill", r: "Saw Planks", min: 1, floor: { key: "sawX2", label: "Saw x2 floor", rate: 2 } },
                { b: "Workshop", r: "Assemble Wooden Frame", min: 1, floor: { key: "workshopV1", label: "Frame Timber x5 floor", rate: 5 } },
                { b: "Mine", r: "Mine Iron Ore", min: 1, floor: { key: "mineX3", label: "x3 merge floor", rate: 3 } },
                { b: "Quarry", r: "Quarry Limestone", min: 1, floor: { key: "mineX3", label: "x3 merge floor", rate: 3 } },
                { b: "Smelter", r: "Roll Iron Sheet", min: 1, floor: { key: "smeltX3", label: "Smelt x3 floor", rate: 3 } },
                { b: "Kiln", r: "Mix Concrete", min: 1, floor: { key: "kilnX3", label: "Kiln x3 floor", rate: 3 } }
              ],
              reclaimRecipes: ["Grow Cotton", "Mine Gold Ore", "Assemble Iron Frame", "Make Bench", "Make Chair", "Make Table", "Make Bookshelf"],
              offer: { rate: 850, duration: 172800, graceTicks: 120, minChunkMw: 25, reserveMw: 5, coalBufferMin: 30 }
            }
          }
        }
      }
    }
  };
  var PLAN_LIST = [XERAPHIRE, TRUCK_CHAIN, POWER_GRID];
  function createPlans(W) {
    let savedRaw = null, savedId = undefined;
    const savedPlan = () => {
      try {
        const raw = W.localStorage?.getItem("earlyGame.v2") || "{}";
        if (raw !== savedRaw) {
          savedRaw = raw;
          savedId = JSON.parse(raw).cfg?.plan;
        }
        return savedId;
      } catch {
        return;
      }
    };
    const plans = {
      list: () => PLAN_LIST.map((p) => ({ id: p.id, label: p.label, desc: p.desc })),
      has: (id) => PLAN_LIST.some((p) => p.id === id),
      get: (id) => PLAN_LIST.find((p) => p.id === id) ?? PLAN_LIST[0],
      current: () => plans.get(W.earlyGame?.cfg?.plan ?? savedPlan()),
      test: testCond,
      check: checkCond,
      copy: (o) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, Array.isArray(v) ? [...v] : v]))
    };
    return plans;
  }

  // src/core/courier.js
  var COURIER_POLICIES = {
    balanced: {
      id: "balanced",
      label: "Balanced",
      order: ["autoTransfer", "autoWithdraw", "autoSell"],
      maxConsecutive: 3
    },
    transferFirst: {
      id: "transferFirst",
      label: "Transfers first",
      order: ["autoTransfer", "autoWithdraw", "autoSell"],
      maxConsecutive: 5
    },
    sellFirst: {
      id: "sellFirst",
      label: "Auto ship first",
      order: ["autoSell", "autoWithdraw", "autoTransfer"],
      maxConsecutive: 3
    }
  };
  var PRIORITY_PRESETS = {
    balanced: [
      { type: "jobPriority" },
      { type: "deficitRatio" },
      { type: "roundRobin" }
    ],
    fuelFirst: [
      { type: "jobPriority" },
      { type: "tier", label: "Fuel", match: { items: ["Fuel"] }, tier: 100 },
      { type: "tier", label: "Kit parts", match: { items: ["Iron Frame", "Concrete", "Glass", "Wooden Frame"] }, tier: 80 },
      { type: "deficitRatio" },
      { type: "roundRobin" }
    ],
    kitFirst: [
      { type: "jobPriority" },
      { type: "tier", label: "Kit parts", match: { items: ["Iron Frame", "Concrete", "Glass", "Wooden Frame"] }, tier: 100 },
      { type: "tier", label: "Fuel", match: { items: ["Fuel"] }, tier: 80 },
      { type: "deficitRatio" },
      { type: "roundRobin" }
    ],
    starvationFirst: [
      { type: "deficitRatio" },
      { type: "roundRobin" }
    ]
  };
  function resolvePolicy(spec) {
    if (typeof spec === "string") {
      const p = COURIER_POLICIES[spec] ?? COURIER_POLICIES.balanced;
      return { id: p.id, label: p.label, order: [...p.order], maxConsecutive: p.maxConsecutive };
    }
    if (spec && Array.isArray(spec.order) && spec.order.length) {
      return {
        id: spec.id ?? "custom",
        label: spec.label ?? "Custom",
        order: [...spec.order],
        maxConsecutive: Math.max(1, Math.floor(Number(spec.maxConsecutive) || 3))
      };
    }
    const d = COURIER_POLICIES.balanced;
    return { id: d.id, label: d.label, order: [...d.order], maxConsecutive: d.maxConsecutive };
  }
  function resolveRules(spec) {
    if (typeof spec === "string") {
      return (PRIORITY_PRESETS[spec] ?? PRIORITY_PRESETS.balanced).map((r) => ({ ...r }));
    }
    if (Array.isArray(spec) && spec.length) {
      return spec.map((r) => ({ ...r }));
    }
    if (spec && typeof spec === "object") {
      const out = [];
      if (Array.isArray(spec.rules))
        out.push(...spec.rules.map((r) => ({ ...r })));
      if (typeof spec.preset === "string")
        out.push(...(PRIORITY_PRESETS[spec.preset] ?? []).map((r) => ({ ...r })));
      if (out.length)
        return out;
    }
    return PRIORITY_PRESETS.balanced.map((r) => ({ ...r }));
  }
  var catIdxCache = new WeakMap;
  function buildCatalogIndex(catalog) {
    if (catalog && catIdxCache.has(catalog))
      return catIdxCache.get(catalog);
    const byName = new Map;
    const byId = new Map;
    for (const it of catalog?.items ?? []) {
      if (!it)
        continue;
      byId.set(it.id, it);
      if (typeof it.name === "string")
        byName.set(it.name.toLowerCase(), it.id);
    }
    const res = { byName, byId };
    if (catalog)
      catIdxCache.set(catalog, res);
    return res;
  }
  function asEntry(x) {
    if (x && typeof x === "object" && "job" in x)
      return x;
    return { job: x, decision: null, destStock: 0, inFlight: 0, destEff: 0, load: 0 };
  }
  function listMatch(val, allowed) {
    if (allowed == null)
      return true;
    const arr = Array.isArray(allowed) ? allowed : [allowed];
    return arr.includes(val);
  }
  function matchTier(entry, match, catIdx) {
    if (!match)
      return true;
    const job = entry.job ?? {};
    if (match.items != null) {
      const arr = Array.isArray(match.items) ? match.items : [match.items];
      const hit = arr.some((x) => {
        if (typeof x === "number")
          return x === job.item;
        if (typeof x === "string") {
          const id = catIdx.byName.get(x.toLowerCase());
          return id != null && id === job.item;
        }
        return false;
      });
      if (!hit)
        return false;
    }
    if (!listMatch(job.from, match.from))
      return false;
    if (!listMatch(job.to, match.to))
      return false;
    if (match.regions != null) {
      const regs = Array.isArray(match.regions) ? match.regions : [match.regions];
      if (!regs.includes(job.from) && !regs.includes(job.to))
        return false;
    }
    if (match.tags != null) {
      const req = Array.isArray(match.tags) ? match.tags : [match.tags];
      const have = Array.isArray(job.tags) ? job.tags : [];
      if (!req.some((t) => have.includes(t)))
        return false;
    }
    return true;
  }
  function compileSteps(rules) {
    const steps = [];
    for (let i = 0;i < rules.length; i++) {
      const r = rules[i];
      if (!r || !r.type)
        continue;
      if (r.type === "tier") {
        const tiers = [r];
        while (i + 1 < rules.length && rules[i + 1]?.type === "tier")
          tiers.push(rules[++i]);
        steps.push({ type: "tierGroup", tiers });
      } else {
        steps.push(r);
      }
    }
    return steps;
  }
  function evalStep(step, entry, catIdx) {
    const job = entry.job ?? {};
    switch (step.type) {
      case "jobPriority": {
        const p = Number.isFinite(Number(job.priority)) && job.priority !== null && job.priority !== "" ? Number(job.priority) : 0;
        return { dir: -1, val: p, reason: p !== 0 ? "Priority " + p : "" };
      }
      case "tierGroup": {
        let bestTier = 0, label = "";
        for (const t of step.tiers) {
          if (!matchTier(entry, t.match, catIdx))
            continue;
          const score = Number(t.tier ?? 50);
          if (score > bestTier) {
            bestTier = score;
            label = t.label || "Tier " + score;
          }
        }
        return { dir: -1, val: bestTier, reason: label };
      }
      case "deficitRatio": {
        const minDest = Math.max(1, Number(job.minDest) || 1);
        const destEff = Number.isFinite(entry.destEff) ? entry.destEff : (Number(entry.destStock) || 0) + (Number(entry.inFlight) || 0);
        const ratio = destEff / minDest;
        return { dir: 1, val: ratio, reason: "Starved " + Math.round(ratio * 100) + "%" };
      }
      case "fullLoad": {
        const load = Number(entry.load) || 0;
        const n = Number(entry.decision?.n) || 0;
        const full = load > 0 && n >= load ? 1 : 0;
        return { dir: -1, val: full, reason: full ? "Full load" : "" };
      }
      case "roundRobin": {
        const last = Number(job.last) || 0;
        return { dir: 1, val: last, reason: "Round-robin" };
      }
      default:
        return { dir: 0, val: 0, reason: "" };
    }
  }
  function rankJobs(entries, rulesSpec, ctx = {}) {
    const list = Array.isArray(entries) ? entries.slice() : [];
    if (list.length <= 1)
      return list;
    const rules = resolveRules(rulesSpec);
    const steps = compileSteps(rules);
    const catIdx = buildCatalogIndex(ctx.catalog);
    const scored = list.map((raw, idx) => {
      const entry = asEntry(raw);
      const vals = steps.map((s) => evalStep(s, entry, catIdx));
      return { raw, idx, vals };
    });
    scored.sort((a, b) => {
      for (let i = 0;i < steps.length; i++) {
        const va = a.vals[i].val, vb = b.vals[i].val;
        if (va === vb)
          continue;
        const dir = steps[i].type === "deficitRatio" || steps[i].type === "roundRobin" ? 1 : -1;
        return (va - vb) * dir;
      }
      return a.idx - b.idx;
    });
    return scored.map((s) => s.raw);
  }
  function explainJob(raw, rulesSpec, ctx = {}) {
    const entry = asEntry(raw);
    const rules = resolveRules(rulesSpec);
    const steps = compileSteps(rules);
    const catIdx = buildCatalogIndex(ctx.catalog);
    for (const s of steps) {
      const res = evalStep(s, entry, catIdx);
      if (res.reason && (s.type === "jobPriority" && res.val !== 0 || s.type === "tierGroup" && res.val > 0 || s.type === "fullLoad" && res.val > 0)) {
        return res.reason;
      }
    }
    const def = steps.find((s) => s.type === "deficitRatio");
    if (def)
      return evalStep(def, entry, catIdx).reason;
    return "Default";
  }
  var LOCK_TTL_MS = 15000;
  var WAITER_TTL_MS = 5000;
  function createCourier({ getPlanPolicy, now = () => Date.now() } = {}) {
    let holder = null;
    let heldSince = 0;
    let streakOwner = null;
    let streakCount = 0;
    let policyOverride = null;
    const waiters = new Map;
    const lastUsed = new Map;
    function prune() {
      const t = now();
      if (holder && t - heldSince > LOCK_TTL_MS) {
        holder = null;
        heldSince = 0;
      }
      for (const [k, exp] of waiters)
        if (t >= exp)
          waiters.delete(k);
    }
    function effectivePolicy() {
      return resolvePolicy(policyOverride ?? getPlanPolicy?.() ?? COURIER_POLICIES.balanced);
    }
    function setPolicy(spec) {
      policyOverride = spec == null || spec === "plan" ? null : spec;
      return effectivePolicy();
    }
    function noteWaiting(owner) {
      if (!owner)
        return;
      waiters.set(owner, now() + WAITER_TTL_MS);
    }
    function clearWaiting(owner) {
      if (!owner)
        return;
      waiters.delete(owner);
    }
    function busyBy() {
      prune();
      return holder;
    }
    function canGo(owner) {
      prune();
      if (holder && holder !== owner) {
        return { ok: false, why: "courier busy (" + holder + ")" };
      }
      const pol = effectivePolicy();
      const otherWaiters = [...waiters.keys()].filter((w) => w !== owner);
      if (otherWaiters.length && streakOwner === owner && streakCount >= pol.maxConsecutive) {
        return { ok: false, why: "yielding courier turn" };
      }
      const myRank = pol.order.indexOf(owner);
      if (myRank !== 0 && otherWaiters.length) {
        const rankOf = (o) => {
          const idx = pol.order.indexOf(o);
          return idx < 0 ? pol.order.length : idx;
        };
        const myR = rankOf(owner);
        const higher = otherWaiters.find((w) => rankOf(w) < myR && !(streakOwner === w && streakCount >= pol.maxConsecutive));
        if (higher)
          return { ok: false, why: "yielding courier to " + higher };
      }
      return { ok: true };
    }
    function tryAcquire(owner) {
      const v = canGo(owner);
      if (!v.ok) {
        noteWaiting(owner);
        return null;
      }
      holder = owner;
      heldSince = now();
      waiters.delete(owner);
      let released = false;
      return function release(sent = false) {
        if (released)
          return;
        released = true;
        if (holder === owner) {
          holder = null;
          heldSince = 0;
        }
        if (sent) {
          streakCount = streakOwner === owner ? streakCount + 1 : 1;
          streakOwner = owner;
          lastUsed.set(owner, now());
        }
      };
    }
    return {
      COURIER_POLICIES,
      PRIORITY_PRESETS,
      resolvePolicy,
      resolveRules,
      rankJobs,
      explainJob,
      effectivePolicy,
      setPolicy,
      busyBy,
      noteWaiting,
      clearWaiting,
      canGo,
      tryAcquire,
      _state: () => ({ holder, streakOwner, streakCount, waiters: [...waiters.keys()], lastUsed: Object.fromEntries(lastUsed) })
    };
  }

  // src/core/ui.css
  var ui_default = `.idc-panel,.idc-toasts{--idc-muted:var(--muted,#808086);--idc-focus:var(--accent,#5b8def)}
.idc-panel{--kind:var(--accent,#5b8def)}.cdf-panel{--kind:#d9a637}.lab-panel{--kind:#8e6fd8}.cp-panel{--kind:#4fbf6a}
.idc-panel{position:fixed;z-index:9999;display:flex;flex-direction:column;width:var(--idc-w,340px);max-width:calc(100vw - 32px);max-height:calc(100vh - 40px);overflow:auto;background:var(--surface,#151517);border:1px solid var(--border,rgba(255,255,255,.09));border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.5);color:var(--ink,#ededee);font:inherit;font-variant-numeric:tabular-nums}
.idc-panel.idc-docked{inset:0 0 0 auto;width:var(--idc-dock,360px);max-width:100vw;max-height:none;z-index:40;border-width:0 0 0 1px;border-radius:0;box-shadow:none;background:var(--page,#0d0d0f)}
.idc-docked .idc-head{cursor:default}
body.idc-has-dock .shell{padding-right:var(--idc-dock,360px)}
@media (max-width:700px){
.idc-panel.idc-docked{inset:auto 0 var(--chrome-h,120px) 0;width:auto;max-height:calc(100dvh - var(--chrome-h,120px) - 3rem);z-index:41;border-width:1px 0 0;border-radius:12px 12px 0 0}
body.idc-has-dock .shell{padding-right:0}
body.idc-has-shell>.idc-panel{--idc-bottom:calc(var(--chrome-h,120px) + 8px)}
}
.idc-panel:focus{outline:none}
.idc-panel :focus-visible,.idc-chip:focus-visible,.idc-tab:focus-visible,.idc-toasts :focus-visible{outline:2px solid var(--idc-focus);outline-offset:1px}
.idc-panel [hidden],.idc-pill[hidden],.idc-toasts [hidden]{display:none!important}
.idc-head{flex:none;display:flex;align-items:center;gap:8px;min-height:40px;padding:4px 4px 4px 1rem;box-sizing:border-box;border-bottom:1px solid var(--border,rgba(255,255,255,.09));cursor:move;user-select:none}
.idc-panel.min .idc-head{border-bottom-color:transparent}
.idc-title{flex:1;font-size:15px;font-weight:600;letter-spacing:-.01em;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.idc-panel button.idc-ib{flex:none;display:grid;place-items:center;width:26px;height:26px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--idc-muted)}
.idc-panel button.idc-ib:hover{background:rgba(255,255,255,.1);color:var(--ink,#ededee)}
.idc-badge{padding:0 7px;border-radius:999px;font-size:11px;line-height:18px;background:var(--surface-2,#1d1d20);color:var(--ink-2,#b6b6ba)}
.idc-badge.live{background:rgba(34,181,115,.14);color:var(--status-good,#22b573)}
.idc-dot{position:relative;width:8px;height:8px;border-radius:50%;flex:none;background:var(--muted,#808086)}
.idc-dot.run{background:var(--status-good,#22b573)}
.idc-dot.run::after{content:"";position:absolute;inset:-3px;border-radius:50%;background:rgba(34,181,115,.22);pointer-events:none;transform:scale(1);opacity:.85}
.idc-dot.wait{background:var(--status-warn,#f2a93b)}
.idc-dot.err{background:var(--status-crit,#ef5b45)}
@media (prefers-reduced-motion:no-preference){.idc-dot.run::after{animation:idc-pulse 2.4s ease-in-out infinite}}
html.idc-hidden .idc-dot.run::after{animation-play-state:paused}
@keyframes idc-pulse{0%,100%{transform:scale(1);opacity:.85}50%{transform:scale(1.25);opacity:.3}}
.idc-tabs{flex:none;display:flex;gap:0;padding:0 6px;border-bottom:1px solid var(--border,rgba(255,255,255,.09))}
.idc-panel.min .idc-tabs,.idc-panel.min .idc-scroll,.idc-panel.min .idc-foot{display:none}
.idc-panel button.idc-tabbtn{position:relative;display:inline-flex;align-items:center;gap:.4rem;height:auto;padding:.55rem .9rem;line-height:1.4;border:0;border-bottom:2px solid transparent;border-radius:0;background:transparent;color:var(--ink-2,#b6b6ba);font:inherit}
.idc-panel button.idc-tabbtn:hover{color:var(--ink,#ededee);background:transparent;border-bottom-color:var(--border,rgba(255,255,255,.09))}
.idc-panel button.idc-tabbtn[aria-selected="true"]{color:var(--ink,#ededee);font-weight:600;border-bottom-color:var(--accent,#5b8def)}
.idc-tl{display:inline-flex;flex-direction:column;align-items:center}
.idc-tl::after{content:attr(data-label);font-weight:600;height:0;overflow:hidden;visibility:hidden}
.idc-tabdot{min-width:6px;height:6px;border-radius:999px;background:var(--accent,#5b8def)}
.idc-tabdot.warn{background:var(--status-warn,#f2a93b)}
.idc-scroll{flex:1 1 auto;min-height:96px;overflow:auto;overscroll-behavior:contain}
.idc-pane{display:grid;gap:14px;align-content:start;padding:12px 16px 16px}
.idc-label{color:var(--idc-muted);font-size:13px}
.idc-hero{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.idc-big{font-size:24px;font-weight:500;letter-spacing:-.02em;line-height:1.2}
.idc-bar{height:6px;border-radius:999px;background:var(--ring-off,rgba(255,255,255,.16));overflow:hidden;margin:10px 0 0}
.idc-bar>i{display:block;height:100%;width:0;border-radius:999px;background:var(--kind);transition:width .4s}
.idc-rows{display:grid}
.idc-row{display:flex;justify-content:space-between;gap:12px;padding:5px 0;border-bottom:1px solid var(--border,rgba(255,255,255,.09))}
.idc-row:last-child{border-bottom:0}
.idc-row>span:first-child{color:var(--idc-muted);flex:none}
.idc-row>span:last-child{text-align:right;min-width:0;overflow-wrap:anywhere}
.idc-state{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border-radius:8px;background:var(--surface-2,#1d1d20);color:var(--ink-2,#b6b6ba);font-size:12.5px;line-height:1.45}
.idc-state .idc-dot{margin-top:5px}
.idc-note{display:grid;gap:8px;padding:8px 10px;border-radius:8px;border:1px solid rgba(242,169,59,.35);font-size:12.5px;line-height:1.45;color:var(--ink,#ededee)}
.idc-note button{justify-self:start}
.idc-recent{display:grid;gap:2px;font-size:12px;line-height:1.4;color:var(--idc-muted)}
.idc-recent>div{overflow-wrap:anywhere}
.idc-group{display:grid;gap:10px;min-width:0}
.idc-group+.idc-group{padding-top:14px;border-top:1px solid var(--border,rgba(255,255,255,.09))}
.idc-gh{margin:0;font-size:10.5px;font-weight:600;letter-spacing:.07em;text-transform:uppercase;color:var(--idc-muted)}
.idc-sec>summary{cursor:pointer;color:var(--ink-2,#b6b6ba);font-size:12.5px;list-style:none;display:flex;justify-content:space-between}
.idc-sec>summary::-webkit-details-marker{display:none}
.idc-sec>summary::after{content:"›";display:inline-block;transition:transform .15s}
.idc-sec[open]>summary::after{transform:rotate(90deg)}
.idc-sec[open]>summary{margin-bottom:12px}
.idc-sec>.idc-group{gap:12px}
fieldset.idc-form{border:0;margin:0;padding:0;min-width:0;display:grid;gap:14px}
fieldset.idc-form:disabled .idc-field,fieldset.idc-form:disabled .idc-check,fieldset.idc-form:disabled .idc-sec{opacity:.6}
.idc-lock{display:flex;gap:8px;align-items:center;padding:8px 10px;border-radius:8px;background:var(--surface-2,#1d1d20);font-size:12px;color:var(--ink-2,#b6b6ba)}
.idc-field{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;min-width:0}
.idc-fl{display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:18px}
.idc-flabel{font-size:12px;color:var(--idc-muted)}
.idc-panel button.idc-rst{display:grid;place-items:center;width:18px;height:18px;padding:0;border:0;border-radius:4px;background:transparent;color:var(--idc-muted)}
.idc-panel button.idc-rst:hover{background:var(--surface-2,#1d1d20);color:var(--ink,#ededee)}
.idc-desc{font-size:12px;line-height:1.45;color:var(--idc-muted)}
.idc-seg{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:2px;padding:2px;border-radius:8px;background:var(--surface-2,#1d1d20)}
.idc-panel .idc-seg button{height:28px;padding:0 4px;border:0;border-radius:6px;background:transparent;color:var(--ink-2,#b6b6ba);font-size:12.5px;white-space:nowrap}
.idc-panel .idc-seg button:hover{background:var(--surface-3,#27272a);color:var(--ink,#ededee)}
.idc-panel .idc-seg button[aria-checked="true"]{background:var(--accent-wash,rgba(91,141,239,.14));color:var(--accent,#5b8def);font-weight:500}
.idc-panel .idc-seg button:disabled{opacity:.5;cursor:default}
.idc-inp{display:flex;align-items:center;gap:4px;height:30px;padding:0 9px;border-radius:6px;background:var(--surface-2,#1d1d20);border:1px solid var(--border,rgba(255,255,255,.09));box-sizing:border-box}
.idc-inp:focus-within{border-color:var(--accent,#5b8def);outline:1px solid var(--accent,#5b8def)}
.idc-inp.bad{border-color:var(--status-crit,#ef5b45)}
.idc-inp>span{color:var(--idc-muted)}
.idc-inp input{flex:1;min-width:0;width:0;height:100%;padding:0;border:0;outline:none;background:transparent;color:var(--ink,#ededee);font:inherit;font-size:13px;font-variant-numeric:tabular-nums}
.idc-inp input::placeholder{color:var(--idc-muted)}
.idc-msg{font-size:12px;line-height:1.4}
.idc-msg.error{color:var(--status-crit,#ef5b45)}
.idc-msg.warn{color:var(--status-warn,#f2a93b)}
.idc-two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px}
.idc-check{display:flex;align-items:flex-start;gap:8px;font-size:12.5px;color:var(--ink,#ededee);cursor:pointer}
.idc-check input{flex:none;margin:2px 0 0;accent-color:var(--accent,#5b8def)}
.idc-check.mod>span::after{content:"";display:inline-block;width:6px;height:6px;margin-left:6px;border-radius:50%;background:var(--accent,#5b8def);vertical-align:middle}
.idc-check small{display:block;margin-top:1px;font-size:12px;color:var(--idc-muted)}
.idc-inline{display:flex;gap:8px;align-items:center}
.idc-inline .idc-inp{flex:1}
.idc-quicks{display:flex;flex-wrap:wrap;gap:4px}
.idc-panel .idc-quicks button{height:22px;padding:0 9px;border-radius:999px;border:1px solid transparent;background:var(--surface-2,#1d1d20);color:var(--ink-2,#b6b6ba);font-size:11.5px;font-variant-numeric:tabular-nums}
.idc-panel .idc-quicks button:hover{border-color:var(--border,rgba(255,255,255,.09));color:var(--ink,#ededee)}
.idc-panel .idc-quicks button.on,.idc-panel .idc-quicks button[aria-pressed="true"]{background:var(--accent-wash,rgba(91,141,239,.14));color:var(--accent,#5b8def)}
.idc-sel{min-width:0;height:28px;padding:0 6px;border-radius:6px;border:1px solid var(--border,rgba(255,255,255,.09));background:var(--surface-2,#1d1d20);color:var(--ink,#ededee);font:inherit;font-size:12.5px;box-sizing:border-box}
.idc-field>.idc-sel{width:100%;height:30px}
.idc-lrow{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;padding:8px;border-radius:8px;border:1px solid var(--border,rgba(255,255,255,.09))}
.idc-lrow.skip{border-style:dashed;opacity:.75}
.idc-lrow .idc-two{gap:6px}
.idc-lrow .idc-two .idc-sel{width:100%}
.idc-lctl{display:flex;align-items:center;gap:4px;min-width:0}
.idc-lctl .idc-sel{flex:1 1 0}
.idc-tools{display:flex;flex-wrap:wrap;gap:6px}
.idc-panel button.danger{color:var(--status-crit,#ef5b45);border-color:rgba(208,59,59,.6)}
.idc-panel button.danger:hover:not(:disabled){background:rgba(239,91,69,.12)}
.idc-panel button.danger.armed{background:var(--status-crit,#ef5b45);border-color:transparent;color:#fff}
.idc-foot{flex:none;display:grid;gap:10px;padding:12px 14px 14px;border-top:1px solid var(--border,rgba(255,255,255,.09));background:inherit}
.idc-plan{padding:0 2px;border-radius:8px;border:1px solid transparent;font-size:12.5px;line-height:1.45;color:var(--idc-muted)}
.idc-plan.hot,.idc-plan.bad{padding:9px 10px}
.idc-plan.hot{border-color:var(--accent,#5b8def);background:var(--accent-wash,rgba(91,141,239,.14));color:var(--ink,#ededee)}
.idc-plan.bad{border-color:rgba(239,91,69,.4);color:var(--status-crit,#ef5b45)}
.idc-btns{display:flex;gap:8px}
.idc-btns button{flex:1}
.idc-pill{margin-left:auto;padding:0 .4rem;border:1px solid var(--accent,#5b8def);border-radius:999px;font-size:11px;font-weight:400;line-height:16px;color:var(--accent,#5b8def);font-variant-numeric:tabular-nums}
.idc-pill.wait{border-color:var(--status-warn,#f2a93b);color:var(--status-warn,#f2a93b)}
.primary-navigation .idc-tab[aria-expanded="true"]{background:var(--surface,#151517);color:var(--ink,#ededee)}
.primary-navigation .idc-tab[aria-expanded="true"] .nav-icon{color:var(--accent,#5b8def)}
.idc-chip{display:inline-flex;align-items:center;gap:.35rem;height:24px;padding:0 .6rem;border-radius:999px;border:1px solid transparent;background:var(--surface-2,#1d1d20);color:var(--ink-2,#b6b6ba);font:inherit;font-size:12.5px;line-height:22px;white-space:nowrap;font-variant-numeric:tabular-nums;cursor:pointer}
.idc-chip:hover{color:var(--ink,#ededee);background:var(--surface-2,#1d1d20)}
.idc-chip[aria-expanded="true"]{color:var(--ink,#ededee);border-color:var(--border,rgba(255,255,255,.09))}
.idc-led{display:grid;gap:1px;font-size:12px;line-height:1.4;color:var(--idc-muted)}
.idc-ll{display:grid;grid-template-columns:auto auto minmax(0,1fr);gap:6px;align-items:baseline;padding:3px 6px;border-radius:5px;border-left:2px solid transparent;overflow-wrap:anywhere}
.idc-ll.k-action{color:var(--ink-2,#b6b6ba)}
.idc-ll.k-fail{border-left-color:var(--status-crit,#ef5b45);background:rgba(239,91,69,.08);color:var(--ink,#ededee)}
.idc-ll.k-alert{border-left-color:var(--status-warn,#f2a93b);background:rgba(242,169,59,.08);color:var(--ink,#ededee)}
.idc-ll time{font-size:11px;white-space:nowrap}
.idc-tag{padding:0 5px;border-radius:4px;background:var(--surface-2,#1d1d20);font-size:10.5px;letter-spacing:.07em;color:var(--ink-2,#b6b6ba)}
.idc-empty{padding:14px 6px;text-align:center;color:var(--idc-muted);font-size:12px}
.idc-toasts{position:fixed;top:calc(var(--chrome-h,56px) + 12px);right:24px;z-index:2147483000;display:grid;gap:8px;justify-items:end;width:max-content;max-width:min(380px,calc(100vw - 32px));pointer-events:none}
body.idc-has-dock .idc-toasts{right:calc(var(--idc-dock,360px) + 24px)}
.idc-toast{display:flex;align-items:center;gap:.6rem;pointer-events:auto;padding:.5rem .5rem .5rem .75rem;border-radius:8px;background:var(--surface-2,#1d1d20);color:var(--ink,#ededee);border:1px solid var(--border,rgba(255,255,255,.09));font-size:13px;line-height:1.4;box-shadow:0 12px 32px rgba(0,0,0,.5)}
.idc-toast::before{content:"";flex:none;width:8px;height:8px;border-radius:50%;background:var(--accent,#5b8def)}
.idc-toast.k-success::before{background:var(--status-good,#22b573)}
.idc-toast.k-error::before{background:var(--status-crit,#ef5b45)}
@media (max-width:700px){.idc-toasts,body.idc-has-dock .idc-toasts{top:auto;bottom:calc(var(--chrome-h,120px) + 12px);left:16px;right:16px;width:auto;max-width:none;justify-items:center}}
.idc-toast button{height:24px;padding:0 8px;font-size:12px}
@media (prefers-reduced-motion:no-preference){.idc-toast{animation:idc-in .18s ease-out}@keyframes idc-in{from{opacity:0;transform:translateY(-6px)}}}
@keyframes idc-panel-in{from{opacity:0;transform:translateY(10px) scale(.97)}}
@keyframes idc-panel-out{to{opacity:0;transform:translateY(6px) scale(.97)}}
@keyframes idc-dock-in{from{opacity:0;transform:translateX(16px)}}
@keyframes idc-pane-in{from{opacity:0;transform:translateY(4px)}}
@media (prefers-reduced-motion:no-preference){
.idc-panel{animation:idc-panel-in .24s cubic-bezier(.2,.8,.2,1);transform-origin:50% 100%}
.idc-panel.idc-docked:not(.idc-ghost){animation-name:idc-dock-in}
.idc-panel.idc-ghost{animation:idc-panel-out .16s ease-in forwards;pointer-events:none}
.idc-pane{animation:idc-pane-in .22s cubic-bezier(.2,.8,.2,1)}
.idc-chip,.idc-tab{transition:background-color .15s,border-color .15s,color .15s}
.idc-panel button.idc-tabbtn{transition:color .15s,border-color .2s}
.idc-dot{transition:background-color .25s}
.idc-pill{transition:background-color .2s,color .2s}
}
`;

  // src/core/ui-shell.js
  function createUiShell({ hasDom, state, ledgerApi, realHidden }) {
    const isHidden = () => hasDom ? !!(realHidden ? realHidden() : document.hidden) : false;
    const visSubs = new Set;
    let domDirty = false;
    const h = (tag, props = {}, ...kids) => {
      const el = document.createElement(tag);
      for (const [k, v] of Object.entries(props)) {
        if (k === "class")
          el.className = v;
        else if (k.startsWith("on"))
          el.addEventListener(k.slice(2), v);
        else if (k in el)
          el[k] = v;
        else
          el.setAttribute(k, v);
      }
      el.append(...kids);
      return el;
    };
    function makeDraggable(handle, getPanel, ui, place, saveUi, fixedHeight) {
      handle.addEventListener("pointerdown", (e) => {
        if (e.target.closest("button") || getPanel().classList.contains("idc-docked"))
          return;
        const r = getPanel().getBoundingClientRect();
        const dx = e.clientX - r.left, dy = e.clientY - r.top;
        const cachedFixed = fixedHeight?.();
        let raf = 0;
        handle.setPointerCapture(e.pointerId);
        const move = (ev) => {
          ui.x = ev.clientX - dx;
          ui.y = ev.clientY - dy;
          if (!raf)
            raf = requestAnimationFrame(() => {
              raf = 0;
              place(cachedFixed);
            });
        };
        const up = () => {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", up);
          if (raf) {
            cancelAnimationFrame(raf);
            raf = 0;
          }
          place(cachedFixed);
          saveUi();
        };
        handle.addEventListener("pointermove", move);
        handle.addEventListener("pointerup", up);
      });
    }
    let uiStyleEl = null;
    function ensureStyle() {
      if (!hasDom || state.unloaded)
        return;
      if (!uiStyleEl || !uiStyleEl.isConnected) {
        uiStyleEl = h("style", { id: "idc-style" }, ui_default);
        document.head.append(uiStyleEl);
      }
    }
    const svg = (d) => '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + d + "</svg>";
    const ICONS = {
      close: svg('<path d="M4 4l8 8M12 4l-8 8"/>'),
      reset: svg('<path d="M3 8a5 5 0 1 0 1.8-3.8M3 3v3h3"/>'),
      lock: svg('<rect x="3.5" y="7" width="9" height="6" rx="1.5"/><path d="M5.5 7V5.5a2.5 2.5 0 0 1 5 0V7"/>')
    };
    const iconBtn = (icon, label, onclick) => {
      const b = h("button", { type: "button", class: "idc-ib", title: label, "aria-label": label, onclick });
      b.innerHTML = ICONS[icon];
      return b;
    };
    const isTyping = (t) => /^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName || "");
    const row = (k, v) => h("div", { class: "idc-row" }, h("span", {}, k), h("span", {}, v));
    const group = (title, ...kids) => h("div", { class: "idc-group" }, ...title ? [h("h4", { class: "idc-gh" }, title)] : [], ...kids);
    function field(label, ...kids) {
      const rst = h("button", { type: "button", class: "idc-rst", hidden: true, "aria-label": "Reset " + label + " to its default" });
      rst.innerHTML = ICONS.reset;
      const el = h("div", { class: "idc-field" }, h("div", { class: "idc-fl" }, h("span", { class: "idc-flabel" }, label), rst), ...kids);
      el._rst = rst;
      return el;
    }
    function setModified(el, modified, hint, onReset) {
      if (!el?._rst)
        return;
      if (el._rst.hidden !== !modified)
        el._rst.hidden = !modified;
      if (modified) {
        if (el._rst.title !== hint)
          el._rst.title = hint;
        el._rst.onclick = () => {
          onReset();
          (el.querySelector("input, select") || el.querySelector('.idc-seg button[aria-checked="true"]'))?.focus();
        };
      }
    }
    function inputBox({ label, prefix, suffix, placeholder = "" }) {
      const input = h("input", { type: "text", inputMode: "decimal", autocomplete: "off", spellcheck: false, placeholder, "aria-label": label });
      const box = h("div", { class: "idc-inp" }, ...prefix ? [h("span", {}, prefix)] : [], input, ...suffix ? [h("span", {}, suffix)] : []);
      return { input, box };
    }
    function seg(opts, cur, onPick, label = "") {
      const btns = opts.map((o) => h("button", { type: "button", role: "radio", onclick: () => onPick(o.id), ...o.full ? { title: o.full, "aria-label": o.full } : {} }, o.label));
      const el = h("div", { class: "idc-seg", role: "radiogroup", "aria-label": label }, ...btns);
      el.addEventListener("keydown", (e) => {
        const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        const i = btns.indexOf(document.activeElement);
        if (!d || i < 0)
          return;
        for (let n = 1;n <= btns.length; n++) {
          const b = btns[(i + d * n + btns.length * n) % btns.length];
          if (!b.disabled) {
            e.preventDefault();
            b.focus();
            b.click();
            return;
          }
        }
      });
      return {
        el,
        btns,
        sync() {
          opts.forEach((o, i) => {
            const on = cur() === o.id, v = String(on), ti = on ? 0 : -1, b = btns[i];
            if (b.getAttribute("aria-checked") !== v)
              b.setAttribute("aria-checked", v);
            if (b.tabIndex !== ti)
              b.tabIndex = ti;
          });
        }
      };
    }
    function confirmBtn(label, onConfirm, armed = "Click again to confirm") {
      let t = 0;
      const b = h("button", { type: "button", class: "danger" }, label);
      const disarm = () => {
        clearTimeout(t);
        t = 0;
        b.textContent = label;
        b.classList.remove("armed");
      };
      b.addEventListener("click", () => {
        if (t) {
          disarm();
          onConfirm();
        } else {
          b.textContent = armed;
          b.classList.add("armed");
          t = setTimeout(disarm, 4000);
        }
      });
      b.addEventListener("blur", disarm);
      return b;
    }
    function fadeOut(ghost) {
      ghost.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
      ghost.removeAttribute("id");
      ghost.inert = true;
      ghost.setAttribute("aria-hidden", "true");
      ghost.classList.add("idc-ghost");
      ghost.style.zIndex = 9997;
      document.body.append(ghost);
      ghost.addEventListener("animationend", () => ghost.remove(), { once: true });
      setTimeout(() => ghost.remove(), 500);
    }
    const livePanels = new Set;
    const domSubs = new Set;
    let domObs = null, domQueued = false;
    function flushDom() {
      domQueued = false;
      if (state.unloaded)
        return;
      if (isHidden()) {
        domDirty = true;
        return;
      }
      for (const f of [...domSubs]) {
        try {
          f();
        } catch (e) {
          console.error("[idleCore]", e);
        }
      }
    }
    function scheduleDom() {
      if (isHidden()) {
        domDirty = true;
        return;
      }
      if (domQueued)
        return;
      domQueued = true;
      requestAnimationFrame(flushDom);
    }
    function onDom(fn) {
      domSubs.add(fn);
      if (!domObs) {
        domObs = new MutationObserver(scheduleDom);
        domObs.observe(document.body, { childList: true, subtree: true });
      }
      return () => {
        domSubs.delete(fn);
        if (!domSubs.size) {
          domObs?.disconnect();
          domObs = null;
        }
      };
    }
    function onVis() {
      if (!hasDom || state.unloaded)
        return;
      const hidden = isHidden();
      document.documentElement?.classList?.toggle?.("idc-hidden", hidden);
      if (!hidden && domDirty && domSubs.size) {
        domDirty = false;
        scheduleDom();
      }
      for (const fn of [...visSubs]) {
        try {
          fn(hidden);
        } catch (e) {
          console.error("[idleCore]", e);
        }
      }
    }
    if (hasDom) {
      document.addEventListener?.("visibilitychange", onVis);
      document.documentElement?.classList?.toggle?.("idc-hidden", isHidden());
    }
    function onVisibility(fn) {
      visSubs.add(fn);
      return () => visSubs.delete(fn);
    }
    function uiLoop(fn, { activeMs = 1000, idleMs = 4000, isActive = () => false } = {}) {
      let t = 0, stopped = false;
      const sched = () => {
        clearTimeout(t);
        t = 0;
        if (stopped || state.unloaded || isHidden())
          return;
        const ms = isActive() ? activeMs : idleMs;
        if (ms > 0)
          t = setTimeout(tick, ms);
      };
      const tick = () => {
        t = 0;
        if (stopped || state.unloaded || isHidden())
          return;
        try {
          fn();
        } catch (e) {
          console.error("[idleCore]", e);
        }
        sched();
      };
      const unvis = hasDom ? onVisibility((hidden) => {
        if (hidden) {
          clearTimeout(t);
          t = 0;
        } else
          tick();
      }) : () => {};
      const trigger = () => {
        clearTimeout(t);
        t = 0;
        if (stopped || state.unloaded || isHidden())
          return;
        try {
          fn();
        } catch (e) {
          console.error("[idleCore]", e);
        }
        sched();
      };
      const stop = () => {
        stopped = true;
        clearTimeout(t);
        t = 0;
        unvis();
      };
      sched();
      return { trigger, stop };
    }
    function updateBodyClasses() {
      if (!hasDom || !document.body?.classList)
        return;
      const hasShell = !!document.querySelector(".shell");
      let hasDock = false;
      for (const p of livePanels)
        if (p.el.isConnected && p.el.classList.contains("idc-docked")) {
          hasDock = true;
          break;
        }
      if (document.body.classList.contains("idc-has-shell") !== hasShell)
        document.body.classList.toggle("idc-has-shell", hasShell);
      if (document.body.classList.contains("idc-has-dock") !== hasDock)
        document.body.classList.toggle("idc-has-dock", hasDock);
    }
    let dockOff = null;
    function watchDock() {
      dockOff ||= onDom(() => {
        const can = !!document.querySelector(".shell");
        for (const p of livePanels)
          if (!p.state.min && p.el.classList.contains("idc-docked") !== can)
            p.place();
        updateBodyClasses();
      });
    }
    const motionOK = () => hasDom && matchMedia("(prefers-reduced-motion: no-preference)").matches;
    const EASE = "cubic-bezier(.2,.8,.2,1)";
    function createPanel(o) {
      const st = o.state, save = o.save || (() => {});
      const dot = h("span", { class: "idc-dot" });
      const closeBtn = iconBtn("close", "Close", () => o.onClose());
      const head = h("div", { class: "idc-head" }, dot, h("span", { class: "idc-title" }, o.title), ...o.headExtra || [], closeBtn);
      head.addEventListener("dblclick", (e) => {
        if (!e.target.closest("button"))
          setMin(!st.min);
      });
      const tabBtns = {}, panes = {}, order = o.tabs.map((t) => t.id);
      const tablist = h("div", { class: "idc-tabs", role: "tablist", "aria-label": o.title + " sections" });
      const scroll = h("div", { class: "idc-scroll" });
      for (const t of o.tabs) {
        const badge = h("span", { class: "idc-tabdot", hidden: true });
        const b = h("button", { type: "button", class: "idc-tabbtn", role: "tab", id: "idc-" + o.id + "-t-" + t.id, "aria-controls": "idc-" + o.id + "-p-" + t.id, onclick: () => setTab(t.id) }, h("span", { class: "idc-tl", "data-label": t.label }, t.label), badge);
        b._badge = badge;
        tabBtns[t.id] = b;
        panes[t.id] = h("div", { class: "idc-pane", role: "tabpanel", id: "idc-" + o.id + "-p-" + t.id, "aria-labelledby": b.id, hidden: true }, ...t.content);
        tablist.append(b);
        scroll.append(panes[t.id]);
      }
      tablist.addEventListener("keydown", (e) => {
        const i = order.indexOf(order.find((id) => tabBtns[id] === document.activeElement));
        const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: order.length - 1 }[e.key];
        if (i < 0 || j == null)
          return;
        e.preventDefault();
        const id = order[(j + order.length) % order.length];
        setTab(id);
        tabBtns[id].focus();
      });
      const el = h("div", { class: "idc-panel " + (o.cls || ""), role: "dialog", "aria-label": o.label || o.title, tabindex: "-1" }, head, tablist, scroll, ...o.foot ? [o.foot] : []);
      if (o.width)
        el.style.setProperty("--idc-w", o.width + "px");
      el.addEventListener("pointerdown", () => raise(), true);
      el.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !e.defaultPrevented && !isTyping(e.target)) {
          e.preventDefault();
          o.onClose();
        }
      });
      const fixedHeight = () => head.offsetHeight + (st.min ? 0 : tablist.offsetHeight + (o.foot?.offsetHeight || 0) + 96);
      makeDraggable(head, () => el, st, place, save, fixedHeight);
      function raise() {
        for (const p of livePanels)
          if (p !== api) {
            const z = p.el.classList.contains("idc-docked") ? "" : "9998";
            if (p.el.style.zIndex !== z)
              p.el.style.zIndex = z;
          }
        const z = el.classList.contains("idc-docked") ? "" : "9999";
        if (el.style.zIndex !== z)
          el.style.zIndex = z;
      }
      function setTab(id) {
        if (!panes[id])
          id = order[0];
        st.tab = id;
        save();
        for (const k of order) {
          const on = k === id, v = String(on), ti = on ? 0 : -1;
          if (tabBtns[k].getAttribute("aria-selected") !== v)
            tabBtns[k].setAttribute("aria-selected", v);
          if (tabBtns[k].tabIndex !== ti)
            tabBtns[k].tabIndex = ti;
          if (panes[k].hidden !== !on)
            panes[k].hidden = !on;
        }
        o.onTab?.(id);
      }
      function setMin(v, instant) {
        const from = !instant && el.isConnected && motionOK() ? el.offsetHeight : 0;
        st.min = !!v;
        save();
        if (el.classList.contains("min") !== st.min)
          el.classList.toggle("min", st.min);
        place();
        if (from && el.offsetHeight !== from)
          el.animate({ height: [from + "px", el.offsetHeight + "px"], overflow: ["hidden", "hidden"] }, { duration: 220, easing: EASE });
        if (!st.min)
          o.onTab?.(st.tab);
        o.onMin?.(st.min);
      }
      function place(cachedFixed) {
        const dock = !st.min && !!document.querySelector(".shell");
        if (el.classList.contains("idc-docked") !== dock)
          el.classList.toggle("idc-docked", dock);
        if (dock) {
          Object.assign(el.style, { left: "", right: "", top: "", bottom: "", maxHeight: "", zIndex: "" });
          for (const p of livePanels)
            if (p !== api && p.el.classList.contains("idc-docked"))
              p.setMin(true);
          updateBodyClasses();
          return;
        }
        updateBodyClasses();
        if (st.x == null) {
          const d = o.defaultPlace?.() || { right: 20 };
          Object.assign(el.style, { left: d.left != null ? d.left + "px" : "auto", right: d.right != null ? d.right + "px" : "auto", top: "auto", bottom: "var(--idc-bottom,20px)", maxHeight: "calc(100vh - 40px)" });
          return;
        }
        const fixed = cachedFixed ?? fixedHeight();
        const x = Math.min(Math.max(8, st.x), innerWidth - 80);
        const y = Math.max(8, Math.min(st.y, innerHeight - Math.max(40, fixed) - 8));
        Object.assign(el.style, { left: x + "px", top: y + "px", right: "auto", bottom: "auto", maxHeight: Math.max(160, innerHeight - y - 8) + "px" });
      }
      function avoidOverlap() {
        if (st.x != null || st.min || el.classList.contains("idc-docked"))
          return;
        const a = el.getBoundingClientRect();
        for (const p of livePanels) {
          if (p === api || p.state.x != null || p.state.min)
            continue;
          const b = p.el.getBoundingClientRect();
          if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)
            p.setMin(true);
        }
      }
      const badgeCache = new Map;
      const api = {
        el,
        dot,
        state: st,
        setTab,
        setMin,
        place,
        reveal() {
          if (st.min)
            setMin(false);
          raise();
          el.focus({ preventScroll: true });
        },
        setTabBadge(id, text, warn = false) {
          const b = tabBtns[id]?._badge;
          if (!b)
            return;
          const key = (text || "") + "|" + !!warn;
          if (badgeCache.get(id) === key)
            return;
          badgeCache.set(id, key);
          b.hidden = !text;
          b.title = text || "";
          b.classList.toggle("warn", warn);
          const btn = tabBtns[id], label = o.tabs.find((t) => t.id === id).label;
          if (text)
            btn.setAttribute("aria-label", label + ", " + text);
          else
            btn.removeAttribute("aria-label");
        },
        mount({ focus = false } = {}) {
          ensureStyle();
          if (!el.isConnected)
            document.body.append(el);
          livePanels.add(api);
          watchDock();
          setTab(st.tab);
          setMin(st.min, true);
          raise();
          if (focus) {
            avoidOverlap();
            el.focus({ preventScroll: true });
          }
        },
        close() {
          o.onClose();
        },
        unmount() {
          const had = el.contains(document.activeElement);
          const ghost = motionOK() && el.isConnected ? el.cloneNode(true) : null;
          el.remove();
          livePanels.delete(api);
          updateBodyClasses();
          if (!livePanels.size) {
            dockOff?.();
            dockOff = null;
          }
          if (ghost)
            fadeOut(ghost);
          if (had)
            o.opener?.()?.focus?.();
        }
      };
      return api;
    }
    function closeOthers(except) {
      for (const p of [...livePanels])
        if (p !== except)
          p.close();
    }
    function togglePanel(p, st, show) {
      const live = !!p?.el.isConnected;
      if (live && st.min) {
        closeOthers(p);
        p.reveal();
        return;
      }
      if (!live)
        closeOthers(p);
      show(!live, { focus: true });
    }
    function createChrome(o) {
      let navEl = null, chipEl = null, pillEl = null, chipDot = null, chipText = null, observer = null, dead = false;
      const view = { pill: { text: "", tone: "", hidden: true }, chip: { text: o.label, tone: "", title: o.label }, open: false };
      const painted = { pillCls: "", pillHidden: null, pillText: null, dotCls: "", chipText: null, chipTitle: null, open: null };
      const setText = (el, t) => {
        if (el.textContent !== t)
          el.textContent = t;
      };
      function paint() {
        if (pillEl) {
          const cls = "idc-pill" + (view.pill.tone === "run" ? "" : " wait");
          if (painted.pillHidden !== view.pill.hidden) {
            pillEl.hidden = view.pill.hidden;
            painted.pillHidden = view.pill.hidden;
          }
          if (painted.pillCls !== cls) {
            pillEl.className = cls;
            painted.pillCls = cls;
          }
          if (painted.pillText !== view.pill.text) {
            setText(pillEl, view.pill.text);
            painted.pillText = view.pill.text;
          }
        }
        if (chipEl) {
          const dotCls = "idc-dot " + view.chip.tone;
          if (painted.dotCls !== dotCls) {
            chipDot.className = dotCls;
            painted.dotCls = dotCls;
          }
          if (painted.chipText !== view.chip.text) {
            setText(chipText, view.chip.text);
            painted.chipText = view.chip.text;
          }
          if (painted.chipTitle !== view.chip.title) {
            chipEl.title = view.chip.title;
            painted.chipTitle = view.chip.title;
          }
        }
        const openStr = String(view.open);
        if (painted.open !== openStr && (navEl || chipEl)) {
          navEl?.setAttribute("aria-expanded", openStr);
          chipEl?.setAttribute("aria-expanded", openStr);
          painted.open = openStr;
        }
      }
      function ensure() {
        if (state.unloaded || dead)
          return;
        if (navEl?.isConnected && chipEl?.isConnected)
          return;
        if (!navEl?.isConnected) {
          const nav = document.querySelector(".primary-navigation");
          if (nav) {
            pillEl = h("span", { class: "idc-pill", hidden: true });
            navEl = h("button", { class: "page-tab idc-tab " + o.navClass, title: o.navTitle, onclick: () => o.onToggle() });
            navEl.innerHTML = o.icon;
            navEl.append(h("span", { class: "nav-text" }, o.label), pillEl);
            (o.navInsert || ((n, e) => n.append(e)))(nav, navEl);
            painted.pillCls = "";
            painted.pillHidden = null;
            painted.pillText = null;
            painted.open = null;
            paint();
          }
        }
        if (!chipEl?.isConnected) {
          const tools = document.querySelector(".topbar-tools");
          if (tools) {
            chipDot = h("span", { class: "idc-dot" });
            chipText = h("span");
            chipEl = h("button", { class: "idc-chip " + o.chipClass, onclick: () => o.onToggle() }, chipDot, chipText);
            (o.chipInsert || ((t, e) => t.append(e)))(tools, chipEl);
            painted.dotCls = "";
            painted.chipText = null;
            painted.chipTitle = null;
            painted.open = null;
            paint();
          }
        }
      }
      return {
        get opener() {
          return chipEl?.isConnected ? chipEl : navEl;
        },
        mount() {
          dead = false;
          ensureStyle();
          ensure();
          observer?.();
          observer = onDom(ensure);
        },
        unmount() {
          dead = true;
          observer?.();
          observer = null;
          navEl?.remove();
          chipEl?.remove();
          navEl = chipEl = pillEl = chipDot = chipText = null;
        },
        setPill(text, tone, hidden) {
          view.pill = { text, tone, hidden };
          paint();
        },
        setChip(text, tone, title) {
          view.chip = { text, tone, title };
          paint();
        },
        setOpen(b) {
          view.open = !!b;
          paint();
        }
      };
    }
    function createLogView({ limit = 60, mod = null } = {}) {
      let filter = "all", seenAt = Date.now();
      let lastSig = "", unseenRev = -1, unseenSeenAt = -1, unseenCount = 0;
      const list = h("div", { class: "idc-led" });
      const FILTERS = [["all", "All"], ["actions", "Actions"], ["problems", "Problems"]];
      const chips = FILTERS.map(([id, label]) => h("button", { type: "button", "aria-pressed": String(id === filter), onclick: () => {
        filter = id;
        render();
      } }, label));
      const bar = h("div", { class: "idc-quicks", role: "group", "aria-label": "Filter log" }, ...chips);
      const bad = (e) => e.kind === "fail" || e.kind === "alert";
      const mine = (e) => !mod || e.mod === mod;
      const money = (e) => e.dMoney != null ? " (" + (e.dMoney < 0 ? "−" : "+") + "$" + Math.abs(e.dMoney).toLocaleString("en-US") + ")" : "";
      function render() {
        const sig = filter + "|" + ledgerApi.rev();
        if (sig === lastSig)
          return;
        lastSig = sig;
        chips.forEach((b, i) => {
          const v = String(FILTERS[i][0] === filter);
          if (b.getAttribute("aria-pressed") !== v)
            b.setAttribute("aria-pressed", v);
        });
        const all = ledgerApi.list().filter((e) => mine(e) && (filter === "all" || (filter === "actions" ? e.kind === "action" : bad(e))));
        const rows = all.slice(-limit).reverse().map((e) => h("div", { class: "idc-ll k-" + e.kind }, h("time", { title: new Date(e.t).toLocaleString() }, new Date(e.t).toLocaleTimeString()), h("span", { class: "idc-tag" }, e.mod), h("span", {}, e.text + money(e))));
        list.replaceChildren(...rows.length ? rows : [h("div", { class: "idc-empty" }, filter === "all" ? "Nothing logged yet." : "Nothing here.")]);
      }
      return {
        el: h("div", { class: "idc-group" }, bar, list),
        render,
        unseen() {
          const rev = ledgerApi.rev();
          if (rev === unseenRev && seenAt === unseenSeenAt)
            return unseenCount;
          unseenRev = rev;
          unseenSeenAt = seenAt;
          unseenCount = ledgerApi.list().filter((e) => mine(e) && e.t > seenAt && bad(e)).length;
          return unseenCount;
        },
        markSeen() {
          seenAt = Date.now();
          unseenSeenAt = -1;
        }
      };
    }
    function cleanup() {
      if (hasDom) {
        document.removeEventListener?.("visibilitychange", onVis);
        document.documentElement?.classList?.remove?.("idc-hidden");
        document.body?.classList?.remove?.("idc-has-shell", "idc-has-dock");
        uiStyleEl?.remove();
        uiStyleEl = null;
        domObs?.disconnect();
        domObs = null;
        domSubs.clear();
        visSubs.clear();
        dockOff = null;
      }
    }
    return { ensureStyle, h, makeDraggable, ICONS, group, field, row, inputBox, setModified, seg, confirmBtn, createPanel, togglePanel, createChrome, createLogView, onDom, isHidden, onVisibility, uiLoop, cleanup };
  }

  // src/core/ui-form.js
  var REGION_NAMES = ["Heartland", "Industrial Basin", "Coastal Cities", "Frontier"];
  var regionName = (r) => REGION_NAMES[r] ?? "Region " + r;
  var toInt = (v, min, max, dflt) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
  };
  var fmt = (x) => Number(x).toLocaleString("en-US", { maximumFractionDigits: 2 });
  var num = (n) => Math.round(n).toLocaleString("en-US");
  var short = (x) => x >= 1e6 ? `${+(x / 1e6).toFixed(2)}M` : x >= 1000 ? `${+(x / 1000).toFixed(1)}k` : String(Math.round(x));
  function parseAmount(s) {
    const m = String(s).trim().replace(/[$,\s_]/g, "").match(/^(\d*\.?\d+)([kmb])?$/i);
    if (!m)
      return null;
    return Math.round(Number(m[1]) * ({ k: 1000, m: 1e6, b: 1e9 }[m[2]?.toLowerCase()] || 1));
  }
  function createUiForm({ shell, ledgerApi, toast, state }) {
    const { h, ICONS, group, field, row, inputBox, setModified, seg, confirmBtn, ensureStyle, createPanel, createChrome, createLogView, togglePanel, onDom, isHidden, onVisibility, uiLoop } = shell;
    const setText = (el, t) => {
      if (el.textContent !== t)
        el.textContent = t;
    };
    const setClass = (el, c) => {
      if (el.className !== c)
        el.className = c;
    };
    const setHidden = (el, v) => {
      const b = !!v;
      if (el.hidden !== b)
        el.hidden = b;
    };
    const setOn = (b, on) => {
      const f = !!on;
      if (b.classList.contains("on") !== f) {
        b.classList.toggle("on", f);
        b.setAttribute("aria-pressed", String(f));
      }
    };
    function setMsg(el, m) {
      setHidden(el, !m);
      setClass(el, "idc-msg " + (m?.level || ""));
      setText(el, m?.text || "");
    }
    const setTone = (el, tone) => setClass(el, "idc-dot " + tone);
    function hero(label) {
      const big = h("span", { class: "idc-big" }), sub = h("span", { class: "idc-label" }), bar = h("i"), lab = h("div", { class: "idc-label" }, label);
      let lastW = "";
      return {
        el: h("div", {}, lab, h("div", { class: "idc-hero" }, big, sub), h("div", { class: "idc-bar" }, bar)),
        set(b, s, pct, l = label) {
          setText(lab, l);
          setText(big, b);
          setText(sub, s);
          const w = pct + "%";
          if (lastW !== w) {
            bar.style.width = w;
            lastW = w;
          }
        }
      };
    }
    function rowList() {
      const el = h("div", { class: "idc-rows" });
      const items = [];
      return {
        el,
        set(pairs) {
          if (pairs.some(([k, v]) => typeof k === "object" || typeof v === "object")) {
            items.length = 0;
            el.replaceChildren(...pairs.map(([k, v]) => row(k, v)));
            return;
          }
          const n = pairs.length;
          while (items.length > n)
            items.pop().el.remove();
          for (let i = 0;i < n; i++) {
            const ks = String(pairs[i][0]), vs = String(pairs[i][1]);
            if (i < items.length) {
              const it = items[i];
              if (it.k !== ks) {
                it.kEl.textContent = ks;
                it.k = ks;
              }
              if (it.v !== vs) {
                it.vEl.textContent = vs;
                it.v = vs;
              }
            } else {
              const kEl = h("span", {}, ks), vEl = h("span", {}, vs), rEl = h("div", { class: "idc-row" }, kEl, vEl);
              items.push({ el: rEl, kEl, vEl, k: ks, v: vs });
              el.append(rEl);
            }
          }
        }
      };
    }
    function stateLine() {
      const dot = h("span", { class: "idc-dot" }), text = h("span");
      return { el: h("div", { class: "idc-state" }, dot, text), set(tone, msg) {
        setTone(dot, tone);
        setText(text, msg);
      } };
    }
    function banner(onButton, label = "") {
      const text = h("span");
      const btn = h("button", { type: "button", onclick: () => onButton?.() }, label);
      const el = h("div", { class: "idc-note", hidden: true }, text, btn);
      return { el, set(msg, showBtn = !!onButton, btnLabel) {
        setHidden(el, !msg);
        setText(text, msg || "");
        setHidden(btn, !showBtn);
        if (btnLabel != null)
          setText(btn, btnLabel);
      } };
    }
    function disclosure(title, kids, opts = {}) {
      const { open = false, onToggle = null } = opts;
      const d = h("details", { class: "idc-sec", open }, h("summary", {}, title), ...kids);
      if (onToggle)
        d.addEventListener("toggle", () => onToggle(d.open));
      return d;
    }
    function amountField({ label, prefix = "", suffix, placeholder = "", extra = [], parse, format, get, set, def, redraw }) {
      const { input, box } = inputBox({ label, prefix, suffix, placeholder });
      const msg = h("div", { class: "idc-msg", hidden: true });
      const el = field(label, box, ...extra, msg);
      let typed = "";
      const revert = () => {
        typed = "";
        input.value = format(get());
      };
      input.addEventListener("input", () => {
        const p = parse(input.value);
        if (p.err) {
          typed = p.err;
          redraw();
        } else {
          typed = "";
          set(p.v);
        }
      });
      input.addEventListener("blur", () => {
        revert();
        redraw();
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter")
          input.blur();
        if (e.key === "Escape") {
          revert();
          input.blur();
        }
      });
      return {
        el,
        input,
        box,
        msg,
        get error() {
          return typed;
        },
        sync(issue) {
          const m = typed ? { level: "error", text: typed } : issue || null;
          setMsg(msg, m);
          const bad = m?.level === "error";
          if (box.classList.contains("bad") !== bad)
            box.classList.toggle("bad", bad);
          if (document.activeElement !== input) {
            const fv = format(get());
            if (input.value !== fv)
              input.value = fv;
          }
          const modified = !Object.is(get(), def);
          setModified(el, modified, "Reset to the default (" + (format(def) || placeholder || "none") + ")", () => {
            typed = "";
            set(def);
          });
          return modified;
        }
      };
    }
    function toggleField(text, hint, { get, set, def }) {
      const input = h("input", { type: "checkbox", onchange: () => set(input.checked) });
      const small = h("small", {}, hint || "");
      const el = h("label", { class: "idc-check" }, input, h("span", {}, text, ...hint ? [small] : []));
      return {
        el,
        input,
        small,
        sync() {
          const v = !!get(), m = v !== !!def;
          if (input.checked !== v)
            input.checked = v;
          if (el.classList.contains("mod") !== m) {
            el.classList.toggle("mod", m);
            el.title = m ? "Changed from the default" : "";
          }
          return m;
        }
      };
    }
    function segField(label, opts, o) {
      const { get, set, def, describe = (_id) => "" } = o;
      const sg = seg(opts, get, set, label);
      const desc = h("div", { class: "idc-desc" });
      const el = field(label, sg.el, desc);
      const defLabel = opts.find((o) => Object.is(o.id, def))?.label ?? "";
      return {
        el,
        seg: sg,
        desc,
        sync(text) {
          sg.sync();
          setText(desc, text ?? describe(get()) ?? "");
          const m = !Object.is(get(), def);
          setModified(el, m, "Reset to " + defLabel, () => set(def));
          return m;
        }
      };
    }
    function selectField(label, opts, o) {
      const { get, set, def, describe = (_id) => "" } = o;
      const select = h("select", {
        class: "idc-sel",
        "aria-label": label,
        onchange: () => {
          const pick = opts.find((opt) => String(opt.id) === select.value);
          set(pick ? pick.id : select.value);
        }
      }, ...opts.map((opt) => h("option", { value: String(opt.id) }, opt.label)));
      const desc = h("div", { class: "idc-desc" });
      const el = field(label, select, desc);
      const defLabel = opts.find((opt) => Object.is(opt.id, def))?.label ?? "";
      return {
        el,
        select,
        desc,
        sync(text) {
          const cur = String(get() ?? "");
          if (select.value !== cur)
            select.value = cur;
          setText(desc, text ?? describe(get()) ?? "");
          const m = !Object.is(get(), def);
          setModified(el, m, "Reset to " + defLabel, () => set(def));
          return m;
        }
      };
    }
    function quickPicks(onPick) {
      const el = h("div", { class: "idc-quicks" });
      let key = "", btns = [];
      return {
        el,
        sync(items, current) {
          const k = items.map(([v, label]) => v + "=" + label).join("|");
          if (k !== key) {
            key = k;
            btns = items.map(([v, label]) => h("button", { type: "button", onclick: () => onPick(v) }, label));
            el.replaceChildren(...btns);
          }
          items.forEach(([v], i) => setOn(btns[i], Object.is(current, v)));
        }
      };
    }
    const runModeSeg = (get, set) => seg([{ id: true, label: "Dry run" }, { id: false, label: "Live" }], get, set, "Run mode");
    function backupGroup({ onExport, onImport, onReset }) {
      const importBtn = h("button", { type: "button", onclick: () => onImport() }, "Import settings");
      const resetBtn = confirmBtn("Reset settings", onReset, "Click again to reset");
      return {
        el: group("Backup", h("div", { class: "idc-tools" }, h("button", { type: "button", onclick: () => onExport() }, "Export settings"), importBtn, resetBtn)),
        sync(locked) {
          importBtn.disabled = resetBtn.disabled = locked;
        }
      };
    }
    function settingsTab({ groups, advanced = null, tail = [], backup, lockText }) {
      const lockIcon = h("span", { "aria-hidden": "true" });
      lockIcon.innerHTML = ICONS.lock;
      const lock = h("div", { class: "idc-lock", hidden: true }, lockIcon, lockText);
      const fs = h("fieldset", { class: "idc-form" }, ...groups, ...advanced ? [advanced] : [], ...tail);
      const bk = backupGroup(backup);
      return {
        content: [lock, fs, bk.el],
        sync(locked) {
          setHidden(lock, !locked);
          if (fs.disabled !== locked)
            fs.disabled = locked;
          bk.sync(locked);
        }
      };
    }
    function planLine() {
      const el = h("div", { class: "idc-plan" });
      return {
        el,
        set(text, { hidden = false, hot = false, bad = false } = {}) {
          setHidden(el, hidden);
          if (el.classList.contains("hot") !== !!hot)
            el.classList.toggle("hot", hot);
          if (el.classList.contains("bad") !== !!bad)
            el.classList.toggle("bad", bad);
          setText(el, text);
        }
      };
    }
    function footer({ top = [], main, alt }) {
      const plan = planLine();
      return { el: h("div", { class: "idc-foot" }, ...top, plan.el, h("div", { class: "idc-btns" }, alt, main)), plan };
    }
    function logTab({ mod = null, extra = [], clearable = true }) {
      const logv = createLogView({ mod });
      const clear = h("button", {
        type: "button",
        class: "danger",
        onclick: () => {
          const snap = ledgerApi.list();
          ledgerApi.clear();
          logv.render();
          toast("Log cleared", { undo: () => {
            if (state.unloaded)
              return;
            ledgerApi.restore(snap);
            logv.render();
          } });
        }
      }, "Clear log");
      const note = (mod ? "Shows this panel's lines only; Copy log copies every module's lines. " : "") + "Alt+Shift+X stops Autopilot, CD Farm and the Lab runner from anywhere on the page.";
      const tools = [h("button", { type: "button", onclick: () => ledgerApi.copy() }, "Copy log"), ...clearable ? [clear] : [], ...extra];
      return {
        content: [logv.el, h("div", { class: "idc-tools" }, ...tools), h("div", { class: "idc-desc" }, note)],
        logv
      };
    }
    function syncLog(P, st, logv) {
      if (st.tab === "log" && !st.min) {
        logv.render();
        logv.markSeen();
      }
      const unseen = st.tab === "log" ? 0 : logv.unseen();
      P.setTabBadge("log", unseen ? unseen + " new problem" + (unseen > 1 ? "s" : "") : "", true);
    }
    function resetSettings(name, { snapshot, reset, restore }) {
      try {
        const snap = snapshot();
        reset();
        toast(name + " settings are back to their defaults", { undo: () => {
          if (state.unloaded)
            return;
          try {
            restore(snap);
          } catch (e) {
            toast(e.message, "error");
          }
        } });
      } catch (e) {
        toast(e.message, "error");
      }
    }
    return {
      ensureStyle,
      ICONS,
      group,
      field,
      inputBox,
      createPanel,
      createChrome,
      createLogView,
      togglePanel,
      onDom,
      isHidden,
      onVisibility,
      uiLoop,
      fmt,
      num,
      short,
      parseAmount,
      setText,
      setClass,
      setHidden,
      setOn,
      setMsg,
      setTone,
      hero,
      rowList,
      stateLine,
      banner,
      disclosure,
      amountField,
      toggleField,
      segField,
      selectField,
      quickPicks,
      runModeSeg,
      settingsTab,
      planLine,
      footer,
      logTab,
      syncLog,
      resetSettings
    };
  }

  // src/core/pacer.js
  var clock = () => globalThis.performance?.now?.() ?? Date.now();
  var clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  var swap = (arr, a, b) => {
    const tmp = arr[a];
    arr[a] = arr[b];
    arr[b] = tmp;
  };
  function quickselect(arr, k, left = 0, right = arr.length - 1) {
    while (right > left) {
      if (right - left > 600) {
        const n = right - left + 1, i = k - left + 1, z = Math.log(n);
        const s = 0.5 * Math.exp(2 * z / 3), sd = 0.5 * Math.sqrt(z * s * (n - s) / n) * (i - n / 2 < 0 ? -1 : 1);
        quickselect(arr, k, Math.max(left, Math.floor(k - i * s / n + sd)), Math.min(right, Math.floor(k + (n - i) * s / n + sd)));
      }
      const t = arr[k];
      let i = left, j = right;
      swap(arr, left, k);
      if (arr[right] > t)
        swap(arr, left, right);
      while (i < j) {
        swap(arr, i, j);
        i++;
        j--;
        while (arr[i] < t)
          i++;
        while (arr[j] > t)
          j--;
      }
      if (arr[left] === t)
        swap(arr, left, j);
      else {
        j++;
        swap(arr, j, right);
      }
      if (j <= k)
        left = j + 1;
      if (k <= j)
        right = j - 1;
    }
  }
  var medianFromSorted = (s) => {
    if (!s.length)
      return null;
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  var medianBuf = (buf, len) => {
    if (!len)
      return null;
    const m = len >> 1;
    quickselect(buf, m, 0, len - 1);
    const hi = buf[m];
    if (len % 2)
      return hi;
    let lo = buf[0];
    for (let i = 1;i < m; i++)
      if (buf[i] > lo)
        lo = buf[i];
    return (lo + hi) / 2;
  };
  var median = (a) => {
    if (!a.length)
      return null;
    const s = [...a].sort((x, y) => x - y);
    return medianFromSorted(s);
  };
  var MAX_SLOPE_POINTS = 60;
  var SLOPE_BUF = new Float64Array(MAX_SLOPE_POINTS * (MAX_SLOPE_POINTS - 1) >> 1);
  function slope(points) {
    if (!points || points.length < 3)
      return null;
    if (points.length > MAX_SLOPE_POINTS) {
      const step = (points.length - 1) / (MAX_SLOPE_POINTS - 1);
      points = Array.from({ length: MAX_SLOPE_POINTS }, (_, i) => points[Math.round(i * step)]);
    }
    const n = points.length;
    let minT = points[0].t, maxT = minT, allSame = true;
    const v0 = points[0].v;
    for (let i = 1;i < n; i++) {
      const pt = points[i];
      if (pt.t < minT)
        minT = pt.t;
      if (pt.t > maxT)
        maxT = pt.t;
      if (pt.v !== v0)
        allSame = false;
    }
    if (maxT - minT < 60000)
      return null;
    if (allSame)
      return 0;
    let k = 0;
    for (let i = 0;i < n; i++) {
      const pi = points[i];
      for (let j = i + 1;j < n; j++) {
        const dt = points[j].t - pi.t;
        if (dt !== 0)
          SLOPE_BUF[k++] = (points[j].v - pi.v) / dt * 3600000;
      }
    }
    return medianBuf(SLOPE_BUF, k);
  }
  function createMeasure() {
    const all = new Map;
    function series(name, { window: window2 = 40 } = {}) {
      if (all.has(name))
        return all.get(name);
      let vals = [], sortedCache = null;
      const sorted = () => sortedCache ||= [...vals].sort((a, b) => a - b);
      const s = {
        add(x) {
          if (Number.isFinite(x)) {
            vals.push(x);
            if (vals.length > window2)
              vals.shift();
            sortedCache = null;
          }
        },
        get n() {
          return vals.length;
        },
        get median() {
          return medianFromSorted(sorted());
        },
        get mad() {
          const m = medianFromSorted(sorted());
          return m === null ? null : median(vals.map((v) => Math.abs(v - m)));
        },
        get p90() {
          const sc = sorted();
          return sc.length ? sc[Math.ceil(0.9 * sc.length) - 1] : null;
        },
        get mean() {
          return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
        },
        get last() {
          return vals.length ? vals[vals.length - 1] : null;
        },
        values: () => [...vals],
        toJSON: () => ({ window: window2, values: [...vals] }),
        load(json) {
          vals = (json?.values ?? []).filter(Number.isFinite).slice(-window2);
          sortedCache = null;
        }
      };
      all.set(name, s);
      return s;
    }
    function estimate(name, prior, minN = 8) {
      const s = series(name);
      return s.n >= minN ? { value: s.median, n: s.n, source: "measured" } : { value: prior, n: s.n, source: "prior" };
    }
    const rttStart = (tag) => ({ tag, t: clock() });
    function rttEnd(token, ok = true) {
      const rtt = clock() - token.t;
      if (ok) {
        series("rtt").add(rtt);
        if (token.tag)
          series("rtt:" + token.tag).add(rtt);
      }
      return rtt;
    }
    return {
      series,
      get: (name) => series(name),
      slope,
      estimate,
      rttStart,
      rttEnd,
      snapshot: () => Object.fromEntries([...all].map(([k, s]) => [k, { n: s.n, median: s.median, p90: s.p90, mad: s.mad, last: s.last }])),
      save: () => Object.fromEntries([...all].map(([k, s]) => [k, s.toJSON()])),
      restore(obj) {
        for (const [k, json] of Object.entries(obj ?? {}))
          series(k, { window: json?.window ?? 40 }).load(json);
      }
    };
  }
  var DRIFT_STEP = 0.02;
  var POLL_SIGMA = 0.25;
  var THINK_P = 1 / 22;
  var WINDOW_MS = 60000;
  var SHORT_MS = 0.25;
  function createPacerFactory(measure) {
    function createPacer(opts = {}) {
      const now = opts.now ?? clock;
      const sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
      const rng = opts.rng ?? Math.random;
      const cmdsPerMin = opts.cmdsPerMin ?? 20;
      const medianMs = { before: 500, step: 400, cycle: 600, poll: 3000, reconnect: 1000, ...opts.medianMs };
      const sigma = opts.sigma ?? 0.55, minMs = opts.minMs ?? 120, maxMs = opts.maxMs ?? 12000, thinkP = opts.thinkP ?? THINK_P;
      let drift = 1, debt = 0, factor = 1, okRun = 0, trips = 0;
      const cmds = [];
      let fails = 0, recent = [], tripped = null;
      const gauss = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
      function draw(kind) {
        const base = medianMs[kind];
        if (!(base > 0))
          throw new Error("unknown pacer kind: " + kind);
        drift = clamp(drift + (rng() * 2 - 1) * DRIFT_STEP, 0.75, 1.25);
        const sig = kind === "poll" ? POLL_SIGMA : sigma;
        const centre = base * drift * factor * (kind === "poll" ? Math.exp(-sig * sig / 2) : 1);
        const hi = maxMs * factor;
        let v;
        for (let i = 0;i < 16; i++) {
          v = centre * Math.exp(sig * gauss());
          if (v >= minMs && v <= hi)
            break;
        }
        v = clamp(v, minMs, hi);
        if (kind === "cycle" && rng() < thinkP)
          v += 4000 + rng() * 16000;
        return v;
      }
      async function wait(kind) {
        const drawn = draw(kind);
        const target = Math.max(0, drawn - debt);
        const t0 = now();
        await sleep(Math.floor(target));
        let actual = now() - t0;
        if (target - actual > SHORT_MS) {
          await sleep(target - actual);
          actual = now() - t0;
        }
        debt = clamp(actual - drawn, -5, 5);
        measure.get("own-wait").add(actual);
        return { drawn, actual };
      }
      function prune(t) {
        while (cmds.length && t - cmds[0] >= WINDOW_MS)
          cmds.shift();
      }
      async function beforeCommand() {
        const start = now();
        for (;; ) {
          const t = now();
          prune(t);
          if (cmds.length < cmdsPerMin) {
            cmds.push(t);
            return t - start;
          }
          await sleep(cmds[0] + WINDOW_MS - t + 1);
        }
      }
      function noteResult(ok) {
        if (!ok) {
          factor = Math.min(8, factor * 1.5);
          okRun = 0;
          return;
        }
        if (++okRun >= 20) {
          factor = Math.max(1, factor / 1.5);
          okRun = 0;
        }
      }
      function noteConfirm({ ok, rtt }) {
        if (ok) {
          fails = 0;
          if (Number.isFinite(rtt)) {
            recent.push(rtt);
            if (recent.length > 40)
              recent.shift();
          }
        } else
          fails++;
        if (tripped)
          return;
        if (fails >= 3)
          tripped = fails + " unconfirmed commands in a row";
        else if (recent.length >= 8) {
          const lastFive = median(recent.slice(-5)), base = median(recent.slice(0, -5));
          if (lastFive > 5 * base)
            tripped = "rtt median " + Math.round(lastFive) + " ms is over 5x its baseline " + Math.round(base) + " ms";
        }
        if (tripped)
          trips++;
      }
      function resetBreaker() {
        fails = 0;
        recent = [];
        tripped = null;
      }
      function clearTrips() {
        trips = 0;
      }
      function load(s) {
        factor = clamp(Number(s?.factor) || 1, 1, 8);
        drift = clamp(Number(s?.drift) || 1, 0.75, 1.25);
        debt = clamp(Number(s?.debt) || 0, -5, 5);
        trips = Number(s?.trips) | 0;
      }
      return {
        draw,
        wait,
        beforeCommand,
        noteResult,
        noteConfirm,
        resetBreaker,
        clearTrips,
        load,
        cmdsInLastMinute() {
          prune(now());
          return cmds.length;
        },
        breaker: () => ({ open: !!tripped, reason: tripped }),
        state: () => ({ factor, drift, debt, trips }),
        get factor() {
          return factor;
        },
        get tripCount() {
          return trips;
        }
      };
    }
    return Object.assign(createPacer, { default: createPacer() });
  }

  // src/core/planner.js
  var FRAME_CD = { "Wooden Frame": 2, "Iron Frame": 4, "Wired Frame": 8, "Light Frame": 16, "Machine Frame": 32, "Automated Frame": 64, "Smart Frame": 128 };
  var STARTERS = { "Lumber Camp": 0, Farm: 10 };
  var STARTER_ACRES = [25, 0, 0, 0];
  var FIRST_ACRE = [5000, 3500, 4500, 1500];
  var starterAcres = (r) => STARTER_ACRES[r] ?? 0;
  var firstAcre = (r) => FIRST_ACRE[r] ?? FIRST_ACRE[0];
  var dollars = (c) => "$" + (c / 100).toFixed(2);
  var normCache = new WeakMap;
  function normalize(raw) {
    if (raw.byId)
      return raw;
    if (normCache.has(raw))
      return normCache.get(raw);
    const key = (arr) => Object.fromEntries((arr ?? []).map((x) => [x.id, x]));
    const c = { byId: true, items: key(raw.items), buildings: key(raw.buildings), recipes: key(raw.recipes) };
    normCache.set(raw, c);
    return c;
  }
  function cdOf(catalog, b) {
    const C = normalize(catalog);
    const bld = typeof b === "object" ? b : C.buildings[b];
    let cd = 0;
    for (const { item, amount } of bld?.build_items ?? [])
      cd += amount * (FRAME_CD[C.items[item]?.name] ?? 0);
    return Math.max(1, cd);
  }
  var TICK_WEIGHT = { "Wooden Frame": 2, "Iron Frame": 4, "Wired Frame": 8, "Light Frame": 16, "Machine Frame": 30, "Automated Frame": 60, "Smart Frame": 120 };
  function secsOf(catalog, b) {
    const C = normalize(catalog);
    const bld = typeof b === "object" ? b : C.buildings[b];
    let B = 0;
    for (const { item, amount } of bld?.build_items ?? [])
      B += amount * (TICK_WEIGHT[C.items[item]?.name] ?? 0);
    return { build: (2 + B) / 2, demolish: (20 + B) / 2 };
  }
  function queued({ st, catalog, region = 0 }) {
    const C = normalize(catalog);
    const out = { owned: {}, acres: 0, demolishAcres: 0, build: 0, demolish: 0 };
    for (const x of st.construction?.builds ?? []) {
      out.owned[x.building] = (out.owned[x.building] ?? 0) + x.count;
      out.build += secsOf(C, x.building).build * x.count;
      if ((x.region ?? region) === region)
        out.acres += C.buildings[x.building].acres * x.count;
    }
    for (const x of st.construction?.demolitions ?? []) {
      out.owned[x.building] = (out.owned[x.building] ?? 0) + x.count;
      out.demolish += secsOf(C, x.building).demolish * x.count;
      if ((x.region ?? region) === region) {
        out.acres += C.buildings[x.building].acres * x.count;
        out.demolishAcres += C.buildings[x.building].acres * x.count;
      }
    }
    out.build = Math.max(0, out.build - (st.construction?.build_progress ?? 0) / 2);
    out.demolish = Math.max(0, out.demolish - (st.construction?.demolish_progress ?? 0) / 2);
    return out;
  }
  function ownedAll({ st, catalog }) {
    const out = { ...queued({ st, catalog }).owned };
    const add = (b, n) => {
      out[b] = (out[b] ?? 0) + n;
    };
    for (const g of Object.values(st.groups ?? {}))
      add(g.building, g.count);
    for (const pool of Object.values(st.building_pool ?? {}))
      for (const [b, n] of Object.entries(pool ?? {}))
        add(b, n);
    return out;
  }
  function regionAcres({ st, catalog, region = 0 }) {
    const C = normalize(catalog);
    const ac = (b) => C.buildings[b]?.acres ?? 1;
    let used = queued({ st, catalog: C, region }).acres;
    for (const g of Object.values(st.groups ?? {}))
      if ((g.region ?? 0) === region)
        used += ac(g.building) * g.count;
    for (const [b, n] of Object.entries(st.building_pool?.[region] ?? {}))
      used += ac(b) * n;
    const owned = starterAcres(region) + (st.land_bought?.[region] ?? 0);
    return { owned, used, free: Math.max(0, owned - used) };
  }
  function pickRegion({ st, catalog, choice = "auto", acreHolds = null }) {
    if (choice !== "auto")
      return Number(choice) || 0;
    const held = new Set([0]);
    for (const [r, n] of Object.entries(st.land_bought ?? {}))
      if (n > 0)
        held.add(Number(r));
    for (const g of Object.values(st.groups ?? {}))
      held.add(g.region ?? 0);
    for (const [r, pool] of Object.entries(st.building_pool ?? {}))
      if (Object.values(pool ?? {}).some((n) => n > 0))
        held.add(Number(r));
    let best = 0, bestFree = regionAcres({ st, catalog, region: 0 }).free;
    for (const r of [...held].sort((a, b) => a - b)) {
      if (r !== 0 && acreHolds?.[r] > 0)
        continue;
      const f = regionAcres({ st, catalog, region: r }).free;
      if (f > bestFree) {
        best = r;
        bestFree = f;
      }
    }
    return best;
  }
  var manualFloor = ({ minMoney, isDefault, moneyStart }) => isDefault ? Math.min(minMoney, Math.max(0, moneyStart) / 2) : minMoney;
  function nextLockedTech({ catalog, unlocked = [], research = null, queue = [] }) {
    const C = normalize(catalog);
    const have = new Set([...unlocked].map(Number));
    const busy = new Set([research?.building, ...queue.map((q) => q.building)].filter((b) => b != null).map(Number));
    const open = (catalog.techs ?? C.techs ?? []).filter((t) => !have.has(t.building) && !busy.has(t.building) && (t.requires == null || have.has(t.requires)));
    const t = open.sort((a, b) => a.cost - b.cost || a.building - b.building)[0];
    return t ? { b: t.building, name: C.buildings[t.building]?.name ?? "building " + t.building, cd: t.cost, prereqsMet: true, note: "" } : null;
  }
  var RUN_MAX_MS = 900000;
  var RUN_MIN_MS = 300000;
  var HOLD_REF_CENTS_H = 1e7;
  function runMaxMs({ incomeCentsPerHour = null, held = true } = {}) {
    if (!held || !(incomeCentsPerHour > HOLD_REF_CENTS_H))
      return RUN_MAX_MS;
    return Math.max(RUN_MIN_MS, Math.round(RUN_MAX_MS * Math.sqrt(HOLD_REF_CENTS_H / incomeCentsPerHour)));
  }
  var price = (baseCents, owned, i) => Math.floor(baseCents * (20 + owned + i) / 20);
  function batchCost(baseCents, owned, n) {
    let s = 0;
    for (let i = 0;i < n; i++)
      s += price(baseCents, owned, i);
    return s;
  }
  function acrePrice(first, n) {
    let p = first;
    for (let i = 0;i < n; i++)
      p = Math.floor(p * 41 / 40);
    return p;
  }
  function landCost(first, landBought, k) {
    let s = 0;
    for (let j = 0;j < k; j++)
      s += acrePrice(first, landBought + j);
    return s;
  }
  function itemValues({ catalog, bids = {}, runningInputs = [], stock = {} }) {
    const C = normalize(catalog);
    const inUse = new Set([...runningInputs].map(Number));
    const atDepth = (b, have) => {
      if (!Array.isArray(b))
        return b ?? 0;
      let left = Math.max(0, have);
      for (const l of [...b].sort((x, y) => y.price - x.price)) {
        if (left < l.amount)
          return l.price;
        left -= l.amount;
      }
      return 0;
    };
    const out = {};
    for (const it of Object.values(C.items))
      out[it.id] = Math.max(atDepth(bids[it.id], stock[it.id] ?? 0), inUse.has(it.id) ? it.base_value : 0);
    return out;
  }
  function surplus({ stock = {}, reserve = {} }) {
    const out = {};
    for (const [item, n] of Object.entries(stock))
      out[item] = Math.max(0, n - (reserve[item] ?? 0));
    return out;
  }
  function itemOk({ need, stock = 0, reserve = 0, netSupply, burn = 0 }) {
    const sur = Math.max(0, stock - reserve);
    if (sur < need)
      return { ok: false, reason: "short" };
    if (netSupply !== undefined && netSupply < 0 && sur - need < 2 * burn)
      return { ok: false, reason: "draining" };
    return { ok: true, reason: null };
  }
  var itemCheck = (input, item, need) => itemOk({
    need,
    stock: input.stock?.[item] ?? 0,
    reserve: input.reserve?.[item] ?? 0,
    netSupply: input.netSupply?.[item],
    burn: input.burn?.[item] ?? 0
  });
  function candidates(input) {
    const C = normalize(input.catalog);
    const starters = Object.entries(STARTERS).map(([name, fb]) => Object.values(C.buildings).find((b) => b.name === name)?.id ?? fb);
    const unlocked = new Set([...input.unlocked ?? [], ...starters].map(Number));
    const usable = input.usableAcres ?? 0;
    return Object.values(C.buildings).sort((a, b) => a.id - b.id).map((bld) => {
      const items = (bld.build_items ?? []).map(({ item, amount }) => ({ item, amount }));
      const matCents = items.reduce((a, { item, amount }) => a + amount * (input.itemValue?.[item] ?? 0), 0);
      let dropped = null;
      if (!unlocked.has(bld.id))
        dropped = "locked";
      else if (input.quarantine?.[bld.id])
        dropped = "quarantined";
      else if (bld.acres > usable)
        dropped = "no-acres";
      else
        for (const { item, amount } of items) {
          const r = itemCheck(input, item, amount);
          if (!r.ok) {
            dropped = "item:" + item + ":" + r.reason;
            break;
          }
        }
      const cd = cdOf(C, bld), sec = secsOf(C, bld);
      return { b: bld.id, name: bld.name, cd, acres: bld.acres, base: bld.cost, items, matCents, dropped, build: sec.build, demo: sec.demolish, rush: Math.ceil(cd / 2) };
    });
  }
  function plan(input) {
    const C = normalize(input.catalog);
    const { money = 0, floor = 0, R = Infinity, T = 0, TperType = 0, I = 0, minUnits = 1, maxBatch = 100, maxTypes = 2 } = input;
    const queueNow = input.queue ?? {};
    const cdHave = input.cdHave ?? 0;
    const backlog0 = queueNow.demolish ?? 0;
    const cands = candidates(input);
    const live = cands.filter((c) => !c.dropped);
    const owned = (b) => input.owned?.[b] ?? 0;
    const n = {}, rushN = {}, order = [], barred = new Set;
    let acresLeft = input.usableAcres ?? 0, gross = 0, cdGross = 0, rushCd = 0, units = 0, binding = null, blocked = null;
    let buildSec = queueNow.build ?? 0, demoSec = queueNow.demolish ?? 0;
    const Reff = Math.min(R, 1e9);
    const notes = [];
    const period = (types, bSec, dSec) => Math.max(T + TperType * Math.max(0, types - 1) + bSec, dSec);
    while (true) {
      if (cdGross - rushCd >= R) {
        binding = "target";
        break;
      }
      if (units >= maxBatch) {
        binding = "batch";
        break;
      }
      const P0 = period(order.length, buildSec, demoSec - backlog0);
      let best = null, firstBlocked = null;
      for (let ci = 0;ci < live.length; ci++) {
        const c = live[ci];
        const k = n[c.b] ?? 0;
        const types = order.length + (k ? 0 : 1);
        const unitGross = price(c.base, owned(c.b), k);
        const bSec = buildSec + c.build;
        const unitCost = unitGross - Math.floor(c.base / 2) + c.matCents;
        const Pq = period(types, bSec, 0);
        const batchNext = demoSec - backlog0 + c.demo;
        const fitsQueue = backlog0 <= Pq && batchNext <= Math.max(Pq, c.demo);
        let route = "queue", block = null, P1 = period(types, bSec, batchNext);
        if (!fitsQueue) {
          const P1rush = period(types, bSec, demoSec - backlog0);
          const affordable = 2 * c.rush <= c.cd && cdHave - rushCd >= c.rush;
          if (affordable && I / 3600 * (P1 - P1rush) >= c.rush * unitCost / c.cd) {
            route = "rush";
            P1 = P1rush;
          } else
            block = "queue";
        }
        const rushNow = route === "rush" ? c.rush : 0;
        if (c.acres > acresLeft)
          block = "acres";
        else if (money - (gross + unitGross) < floor)
          block = "money";
        else if (c.items.some(({ item, amount }) => !itemCheck(input, item, (k + 1) * amount).ok))
          block = "items";
        else if (!k && order.length >= maxTypes)
          block = "types";
        else if (!k && barred.has(c.b))
          block = "time";
        const netCd = c.cd - rushNow, perCd = unitCost / netCd, score = perCd + I / 3600 * P1 / netCd;
        const step = { c, k, types, route, rushNow, unitGross, unitCost, netCd, P1, perCd, score, block };
        if (!firstBlocked || score < firstBlocked.score || score === firstBlocked.score && c.b < firstBlocked.c.b)
          firstBlocked = step;
        if (!block && (!best || score < best.score || score === best.score && c.b < best.c.b))
          best = step;
      }
      if (!best) {
        blocked = firstBlocked;
        binding = blocked?.block ?? null;
        break;
      }
      const N = cdGross - rushCd;
      const worth = N === 0 || units < minUnits || best.unitCost <= I / 3600 * Reff * (P0 / N - best.P1 / (N + best.netCd));
      if (!worth) {
        if (!best.k) {
          barred.add(best.c.b);
          continue;
        }
        binding = "time";
        break;
      }
      if (!best.k)
        order.push(best.c);
      n[best.c.b] = best.k + 1;
      if (best.route === "rush") {
        rushN[best.c.b] = (rushN[best.c.b] ?? 0) + 1;
        rushCd += best.rushNow;
      } else
        demoSec += best.c.demo;
      buildSec += best.c.build;
      gross += best.unitGross;
      cdGross += best.c.cd;
      acresLeft -= best.c.acres;
      units++;
    }
    const Pb = period(order.length, buildSec, 0);
    for (const c of order) {
      while ((rushN[c.b] ?? 0) > 0 && backlog0 <= Pb && demoSec - backlog0 + c.demo <= Math.max(Pb, c.demo)) {
        rushN[c.b] -= 1;
        rushCd -= c.rush;
        demoSec += c.demo;
      }
    }
    if (!live.length)
      binding = cands.some((c) => c.dropped === "no-acres") ? "acres" : cands.some((c) => c.dropped?.startsWith("item:")) ? "items" : null;
    const out = order.map((c) => {
      const g = batchCost(c.base, owned(c.b), n[c.b]);
      return {
        b: c.b,
        name: c.name,
        n: n[c.b],
        rush: rushN[c.b] ?? 0,
        rushEach: c.rush,
        cd: c.cd,
        build: c.build,
        demolish: c.demo,
        grossCents: g,
        netCents: g - n[c.b] * Math.floor(c.base / 2),
        matCents: n[c.b] * c.matCents
      };
    });
    const netCents = out.reduce((a, u) => a + u.netCents, 0);
    const matCents = out.reduce((a, u) => a + u.matCents, 0);
    const cdTotal = cdGross - rushCd;
    let wait = null;
    if (!units) {
      if (binding === "money") {
        const shortfallCents = floor + blocked.unitGross - money;
        wait = { gate: "G5", reason: "need " + dollars(shortfallCents) + " more above the floor", shortfallCents };
      } else if (binding === "acres")
        wait = { gate: "G5", reason: "no free acres above the spare" };
      else if (binding === "queue")
        wait = { gate: "G5", reason: "demolish queue " + Math.round(queueNow.demolish ?? 0) + " s deep; waiting for it to drain" };
      else if (binding === "items") {
        const why = cands.filter((c) => c.dropped?.startsWith("item:")).map((c) => {
          const [, item, reason] = c.dropped.split(":");
          return c.name + " needs " + (C.items[item]?.name ?? "item " + item) + " (" + reason + ")";
        });
        wait = { gate: "G5", reason: "no candidate has its build items: " + why.join(", ") };
      }
    }
    for (const c of cands)
      if (c.dropped && c.dropped !== "locked")
        notes.push(c.name + " skipped: " + c.dropped);
    if (binding)
      notes.push("bound by " + binding);
    return {
      units: out,
      cdTotal,
      cdGross,
      rushCd,
      grossCents: gross,
      netCents,
      perCdCents: cdTotal ? Math.round((netCents + matCents) / cdTotal) : 0,
      wait,
      binding,
      candidates: cands,
      notes
    };
  }
  function gates({ need, cd = 0, prereqsMet = true, prereqNote = "", organicCdPerHour = null, maxHours = 6 }) {
    if (!Number.isFinite(need) || need - cd <= 0)
      return { run: false, gate: "G2", reason: "no CD needed" };
    if (!prereqsMet)
      return { run: false, gate: "G3", reason: "waiting on " + prereqNote + ", cash is better spent there" };
    if (organicCdPerHour > 0) {
      const h = (need - cd) / organicCdPerHour;
      if (h <= maxHours)
        return { run: false, gate: "G4", reason: "organic CD will cover it in " + h.toFixed(1) + " h" };
    }
    return { run: true };
  }
  function land(input) {
    const {
      allow = "off",
      landBought = 0,
      firstAcre: fa,
      wall = Infinity,
      hoursUntilBought = () => Infinity,
      paybackHours = 1,
      plan: p,
      unitNeed,
      R = Infinity,
      T = 0,
      I = 0,
      money = 0,
      floor = 0
    } = input;
    const N = p?.cdTotal ?? 0;
    const none = (note) => ({ buy: 0, priceCents: 0, realCostCents: 0, savingCents: 0, note });
    if (!N || !unitNeed)
      return none("no farm plan yet");
    const acresBind = p.binding === "acres";
    const Reff = Math.min(R, 1e9), cdPerAcre = unitNeed.cd / unitNeed.acres;
    const opts = [1, 2, 3, 4].map((k) => {
      const priceCents = landCost(fa, landBought, k);
      const unitPrice = acrePrice(fa, landBought + k - 1);
      const h = hoursUntilBought(k);
      const realCostCents = Number.isFinite(h) ? Math.round(priceCents * Math.min(1, h / paybackHours)) : priceCents;
      const hoursSaved = T / 3600 * Reff * (1 / N - 1 / (N + k * cdPerAcre));
      const savingCents = Math.round(I * hoursSaved);
      const allowed = acresBind && allow !== "off" && unitPrice <= wall && (allow === "plan" ? Number.isFinite(h) : unitPrice <= allow) && money - priceCents >= floor + p.grossCents;
      return { k, priceCents, realCostCents, savingCents, hoursSaved, value: savingCents - realCostCents, allowed };
    });
    const pick = opts.filter((o) => o.allowed && o.value > 0).sort((a, b) => b.value - a.value || a.k - b.k)[0];
    const best = pick ?? [...opts].sort((a, b) => b.value - a.value || a.k - b.k)[0];
    const line = best.k + " more acre" + (best.k > 1 ? "s" : "") + " would save " + best.hoursSaved.toFixed(1) + " h for " + dollars(best.priceCents);
    const { priceCents, realCostCents, savingCents } = best;
    return { buy: pick ? pick.k : 0, priceCents, realCostCents, savingCents, note: pick ? "buying: " + line : acresBind ? line : line + " (acres are not the cap)" };
  }
  function signature({ unlocked = [], running = [], retail = false, bids = [], phase = null }) {
    const sorted = (a) => [...a].map(Number).sort((x, y) => x - y);
    const s = JSON.stringify([sorted(unlocked), sorted(running), !!retail, sorted(bids), phase]);
    let h = 2166136261;
    for (let i = 0;i < s.length; i++)
      h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return (h >>> 0).toString(36);
  }
  function createPlanner(getAcreHolds = () => null) {
    return {
      normalize,
      cdOf,
      secsOf,
      queued,
      ownedAll,
      regionAcres,
      pickRegion: (opts) => pickRegion({ acreHolds: getAcreHolds(), ...opts }),
      starterAcres,
      firstAcre,
      manualFloor,
      nextLockedTech,
      runMaxMs,
      price,
      batchCost,
      acrePrice,
      landCost,
      itemValues,
      surplus,
      itemOk,
      candidates,
      plan,
      gates,
      land,
      signature,
      FRAME_CD
    };
  }

  // src/core/retail-alloc.js
  function simplex(c, A, b) {
    const m = A.length, n = c.length, N = n + m;
    const T = A.map((row, i) => [...row, ...Array.from({ length: m }, (_, k) => +(k === i)), b[i]]);
    const z = [...c.map((v) => -v), ...new Array(m + 1).fill(0)];
    const basis = Array.from({ length: m }, (_, i) => n + i);
    for (let it = 0;it < 1000; it++) {
      const e = z.findIndex((v, j) => j < N && v < -0.000000000001);
      if (e < 0)
        break;
      let r = -1, best = Infinity;
      for (let i = 0;i < m; i++) {
        if (T[i][e] <= 0.000000000001)
          continue;
        const q = T[i][N] / T[i][e];
        if (q < best - 0.000000000001 || q <= best + 0.000000000001 && basis[i] < basis[r]) {
          best = q;
          r = i;
        }
      }
      if (r < 0)
        break;
      const p = T[r][e];
      const pr = T[r];
      for (let j = 0;j <= N; j++)
        pr[j] /= p;
      for (let i = 0;i < m; i++) {
        if (i === r)
          continue;
        const row = T[i], f = row[e];
        if (f)
          for (let j = 0;j <= N; j++)
            row[j] -= f * pr[j];
      }
      const fz = z[e];
      if (fz)
        for (let j = 0;j <= N; j++)
          z[j] -= fz * pr[j];
      basis[r] = e;
    }
    const x = new Array(n).fill(0);
    basis.forEach((v, i) => {
      if (v < n)
        x[v] = Math.max(0, T[i][N]);
    });
    return x;
  }
  function retailAlloc(input) {
    const cfg = { stockBurnHours: 24, moveGainPct: 3, maxShelves: 4, ...input.cfg ?? {} };
    const supply = input.supply ?? {}, stock = input.stock ?? {}, reserve = input.reserve ?? {}, stores = input.stores ?? {};
    const storeCap = input.storeCapPerHour ?? 50 * 7200;
    const owned = input.workshops?.owned ?? 0, buildable = input.workshops?.buildable ?? 0, Wmax = owned + buildable;
    const defRegion = Object.keys(stores)[0] ?? "default";
    const goods = input.goods.map((g, k) => {
      const uph = g.unitsPerWorkshopHour > 0 ? g.unitsPerWorkshopHour : 0, dem = g.demandPerHour > 0 ? g.demandPerHour : 0;
      return {
        ...g,
        _k: k,
        region: g.region ?? defRegion,
        uph,
        dem,
        cents: g.unitCents > 0 ? g.unitCents : 0,
        inputs: g.inputs ?? (g.planksPerUnit ? { Planks: g.planksPerUnit } : {}),
        c: (g.unitCents > 0 ? g.unitCents : 0) * uph,
        cap: uph && dem ? Math.min(dem / uph, Wmax) : 0
      };
    });
    const items = [...new Set(goods.flatMap((g) => Object.keys(g.inputs)))];
    const budget = Object.fromEntries(items.map((i) => [i, (supply[i] ?? 0) + Math.max(0, (stock[i] ?? 0) - (reserve[i] ?? 0)) / cfg.stockBurnHours]));
    const use = (g, i) => (g.inputs[i] ?? 0) * g.uph;
    const eligible = goods.filter((g) => g.floorOk && g.c > 0);
    const eligibleSet = new Set(eligible);
    const rowsFor = (gs) => [
      { kind: "workshops", a: gs.map(() => 1), b: Wmax },
      ...items.map((i) => ({ kind: i === "Planks" ? "planks" : "inputs", item: i, a: gs.map((g) => use(g, i)), b: budget[i] })),
      ...gs.map((g, k) => ({ kind: "demand", good: g, a: gs.map((_, j) => +(j === k)), b: g.cap }))
    ];
    const allRows = rowsFor(goods);
    for (const r of allRows)
      r.tol = 0.000000001 * Math.max(1, Math.abs(r.b));
    const maxC = Math.max(1, ...eligible.map((g) => g.c));
    function solve(gs) {
      if (!gs.length)
        return { gs, x: [], obj: 0 };
      const rows = rowsFor(gs);
      const sc = rows.map((r) => Math.max(...r.a.map(Math.abs)) || 1);
      const x = simplex(gs.map((g) => g.c / maxC - 0.0000001), rows.map((r, k) => r.a.map((v) => v / sc[k])), rows.map((r, k) => Math.max(0, r.b) / sc[k]));
      return { gs, x, obj: gs.reduce((s, g, k) => s + g.c * x[k], 0) };
    }
    let lp = solve(eligible);
    if (lp.x.filter((v) => v > 0.000000001).length > cfg.maxShelves) {
      const acc = [];
      const pick = (from, k, start = 0) => {
        if (acc.length === k) {
          const s = solve(acc);
          if (s.obj > lp.obj || lp.x.filter((v) => v > 0.000000001).length > k)
            lp = s;
          return;
        }
        for (let i = start;i < from.length; i++) {
          acc.push(from[i]);
          pick(from, k, i + 1);
          acc.pop();
        }
      };
      pick(eligible, cfg.maxShelves);
    }
    const fits = (x, slack = null) => {
      for (let ri = 0;ri < allRows.length; ri++) {
        const r = allRows[ri], a = r.a;
        let lhs = 0;
        for (let k = 0;k < a.length; k++)
          lhs += a[k] * x[k];
        if (lhs > r.b + r.tol + (slack && r.item && slack[r.item] || 0))
          return false;
      }
      return true;
    };
    const plan = new Array(goods.length).fill(0);
    for (let i = 0;i < lp.gs.length; i++)
      plan[lp.gs[i]._k] = Math.floor(lp.x[i] + 0.000000001);
    let used = 0;
    for (let k = 0;k < plan.length; k++)
      if (plan[k] > 0)
        used++;
    for (;; ) {
      let best = -1;
      for (let k = 0;k < goods.length; k++) {
        const g = goods[k];
        if (!eligibleSet.has(g) || plan[k] === 0 && used >= cfg.maxShelves || best >= 0 && g.c <= goods[best].c)
          continue;
        plan[k]++;
        if (fits(plan))
          best = k;
        plan[k]--;
      }
      if (best < 0)
        break;
      if (plan[best] === 0)
        used++;
      plan[best]++;
    }
    const value = (x) => goods.reduce((s, g, k) => s + g.cents * Math.min(x[k] * g.uph, g.dem), 0);
    const cur = goods.map((g) => g.current ?? 0);
    const curOk = fits(cur, cfg.curSlack) && goods.every((g, k) => !cur[k] || eligibleSet.has(g)) && cur.filter((v) => v > 0).length <= cfg.maxShelves;
    const keep = curOk && value(plan) <= value(cur) * (1 + cfg.moveGainPct / 100);
    const x = keep ? cur : plan;
    const alloc = Object.fromEntries(goods.map((g, k) => [g.id, x[k]]));
    const moves = [];
    if (!keep) {
      const out = [], inn = [];
      goods.forEach((g, k) => {
        const d = x[k] - cur[k];
        if (d < 0)
          out.push([g.id, -d]);
        else if (d > 0)
          inn.push([g.id, d]);
      });
      for (const t of inn) {
        while (t[1] > 0 && out.length) {
          const n = Math.min(t[1], out[0][1]);
          moves.push({ from: out[0][0], to: t[0], n });
          t[1] -= n;
          out[0][1] -= n;
          if (!out[0][1])
            out.shift();
        }
        if (t[1] > 0)
          moves.push({ from: "pool", to: t[0], n: t[1] });
      }
      for (const [id, n] of out)
        moves.push({ from: id, to: "pool", n });
    }
    const byPrice = (a, b) => b.cents - a.cents;
    const shelfGoods = [...goods.filter((g, k) => x[k] > 0).sort(byPrice), ...goods.filter((g, k) => !x[k] && g.stock > 0).sort(byPrice)].slice(0, cfg.maxShelves).sort(byPrice);
    const storesNeeded = {};
    for (const g of shelfGoods) {
      const k = goods.indexOf(g);
      storesNeeded[g.region] = (storesNeeded[g.region] ?? 0) + Math.min(x[k] * g.uph, g.dem);
    }
    for (const r in storesNeeded)
      storesNeeded[r] = Math.max(1, Math.ceil(storesNeeded[r] / storeCap - 0.000000001));
    const tight = [];
    for (const r in storesNeeded)
      if (storesNeeded[r] > (stores[r] ?? 0))
        tight.push({ kind: "stores", text: "stores: need " + storesNeeded[r] + " in " + r + ", have " + (stores[r] ?? 0) });
    const lpSet = new Set(lp.gs);
    const lpX = new Array(goods.length).fill(0);
    for (let i = 0;i < lp.gs.length; i++)
      lpX[lp.gs[i]._k] = lp.x[i];
    for (const r of allRows) {
      const lhs = r.a.reduce((s, a, k) => s + a * lpX[k], 0);
      if (r.kind === "demand" ? !lpSet.has(r.good) : !eligible.length)
        continue;
      if (r.kind === "demand" && r.good.dem / r.good.uph >= Wmax)
        continue;
      if (lhs < r.b - 0.0000001 * Math.max(1, r.b))
        continue;
      if (r.kind === "workshops")
        tight.push(buildable > 0 ? { kind: "workshops", text: "Workshops " + Wmax + " (owned " + owned + " + buildable " + buildable + ")" } : { kind: "money", text: "Workshops " + owned + ", buildable=0 (no cash or acres for another)" });
      else if (r.kind === "demand")
        tight.push({ kind: "demand", text: r.good.name + " demand " + Math.round(r.good.dem) + "/h" });
      else
        tight.push({ kind: r.kind, text: r.item + " " + Math.round(r.b) + "/h fully used" });
    }
    const order = ["stores", "money", "workshops", "planks", "inputs", "demand"];
    tight.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
    const spareWorkshops = Math.max(0, owned - x.reduce((s, v) => s + v, 0));
    return {
      alloc,
      shelves: shelfGoods.map((g) => g.id),
      storesNeeded,
      binding: tight[0]?.kind ?? "none",
      bindings: [...new Set(tight.map((t) => t.kind))],
      detail: tight.length ? tight.map((t) => t.text).join("; ") + (spareWorkshops ? "; " + spareWorkshops + " Workshops spare" : "") : eligible.length ? "nothing binds" : "no good has a floor",
      dollarsPerHour: value(x) / 100,
      lpDollarsPerHour: lp.obj / 100,
      moves,
      spareWorkshops,
      budget
    };
  }

  // src/core/math.js
  var M = { camp: 3, sawmill: 2, workshop: 5 };
  var MIX = [0.4, 0.3, 0.3];
  var RETAIL = 1.52;
  var WALL_CD = 505000;
  var BLD_ACRE = 1200;
  var FIXED_EXTRA = 3 + 5;
  var FURNITURE = ["Make Bookshelf", "Make Table", "Make Chair"];
  var TYPES = { farm: { base: 41, cd: 1, items: 0 }, camp: { base: 41, cd: 1, items: 0 }, dock: { base: 150, cd: 1, items: 20 * 1 }, pasture: { base: 250, cd: 1, items: 30 * 1 } };
  var batchCost2 = (type, owned, k) => {
    const t = TYPES[type];
    let c = 0;
    for (let i = 0;i < k; i++)
      c += Math.floor(t.base * 100 * (20 + owned + i) / 20) / 100 - t.base / 2 + t.items;
    return c;
  };
  function bestBatch(type, owned, income, cycles) {
    const t = TYPES[type], cd = t.cd, cap = 360 * cd, halfBase = t.base / 2;
    let best = null, c = 0;
    for (let k = 1;k <= 200; k++) {
      c += Math.floor(t.base * 100 * (20 + owned + k - 1) / 20) / 100 - halfBase + t.items;
      const batchesH = Math.min(cycles, cap / (k * cd));
      const spendH = batchesH * c;
      if (spendH > income)
        break;
      const cdH = batchesH * k * cd, perCd = c / (k * cd);
      if (!best || cdH > best.cdH + 0.000000001 || Math.abs(cdH - best.cdH) < 0.000000001 && perCd < best.perCd)
        best = { k, perCd, cdH, spendH };
    }
    return best ?? { k: 1, perCd: batchCost2(type, owned, 1), cdH: 0, spendH: 0 };
  }
  function acrePrice2(first, n) {
    let p = first;
    for (let i = 0;i < n; i++)
      p = Math.floor(p * 100 * 41 / 40) / 100;
    return p;
  }
  var list = (x) => Array.isArray(x) ? x : Object.values(x ?? {});
  var modelCache = new WeakMap;
  function engineModel(catalog) {
    if (modelCache.has(catalog))
      return modelCache.get(catalog);
    const items = Object.fromEntries(list(catalog.items).map((i) => [i.id, i]));
    const recipes = list(catalog.recipes);
    const R = (n) => {
      const r = recipes.find((x) => x.name === n);
      if (!r)
        throw new Error("recipe not in catalog: " + n);
      return r;
    };
    const wood = R("Fell Wood"), saw = R("Saw Planks");
    const campWoodH = wood.outputs[0].amount * M.camp * 3600 / (wood.ticks / 2);
    const smPlanksH = saw.outputs[0].amount * M.sawmill * 3600 / (saw.ticks / 2);
    const woodPerPlank = saw.inputs[0].amount / saw.outputs[0].amount;
    const furn = FURNITURE.map((n) => {
      const r = R(n), o = r.outputs[0];
      const unitsH = M.workshop * o.amount * 3600 / (r.ticks / 2);
      return { name: n.replace("Make ", ""), planksH: unitsH * r.inputs[0].amount, unitsH, rev: unitsH * items[o.item].base_value / 100 * RETAIL };
    });
    const perPlank = furn[0].rev / furn[0].planksH;
    const wsPerPlank = MIX.reduce((a, s, i) => a + s / furn[i].planksH, 0);
    const acresOf = (p) => p * woodPerPlank / campWoodH + p / smPlanksH + 2 * (p * wsPerPlank + 2);
    const planksFor = (E) => {
      let lo = 0, hi = 1e6;
      for (let i = 0;i < 60; i++) {
        const mid = (lo + hi) / 2;
        if (acresOf(mid) > E)
          hi = mid;
        else
          lo = mid;
      }
      return lo;
    };
    const m = { campWoodH, smPlanksH, woodPerPlank, furn, perPlank, wsPerPlank, acresOf, planksFor };
    modelCache.set(catalog, m);
    return m;
  }
  var costTo = (base, have, want) => {
    let c = 0;
    for (let n = have;n < want; n++)
      c += Math.floor(base * 100 * (20 + n) / 20) / 100;
    return c;
  };
  function chainFor(planksH, catalog, rates = {}) {
    const m = engineModel(catalog), p = Math.max(0, planksH || 0);
    const campWoodH = rates.campWoodH > 0 ? rates.campWoodH : m.campWoodH, smPlanksH = rates.smPlanksH > 0 ? rates.smPlanksH : m.smPlanksH;
    return { camps: Math.max(0, Math.ceil(p * m.woodPerPlank / campWoodH - 0.000000001)), sawmills: Math.max(0, Math.ceil(p / smPlanksH - 0.000000001)) };
  }
  function landRule(state, catalog, opts = {}) {
    const wallCd = opts.wallCd ?? WALL_CD, batchType = opts.batchType ?? "farm", div = opts.limitDivisor ?? 3, cap = opts.acreCap ?? 360;
    const m = engineModel(catalog);
    const st = state;
    const cycles = opts.cyclesPerHour ?? st.cyclesPerHour ?? 600;
    const fixed = (st.fixedAcres ?? 0) + (st.fixedExtra ?? FIXED_EXTRA), buffer = st.cdBufferAcres ?? 2;
    const Ecap = opts.planksCap != null ? m.acresOf(Math.max(0, opts.planksCap)) : Infinity;
    let E = Math.min(150, Ecap), rule = null;
    for (let it = 0;it < 40; it++) {
      const planks = m.planksFor(E), income = planks * m.perPlank;
      const b = bestBatch(batchType, 0, income, cycles), tWall = wallCd / (opts.cdPerHour > 0 ? opts.cdPerHour : b.cdH);
      let { acrePrice: price, acres: last } = st;
      const rev = planks * m.perPlank / (E - 4);
      for (let a = st.acres;a < cap; a++) {
        if ((price + BLD_ACRE) / rev <= tWall / div)
          last = a + 1;
        else
          break;
        price = Math.floor(price * 100 * 41 / 40) / 100;
      }
      rule = { planks, income, b, tWall, last };
      const Enew = Math.min(Ecap, Math.max(0, Math.max(last, st.acres) - fixed - buffer));
      if (Math.abs(Enew - E) < 0.5) {
        E = Enew;
        break;
      }
      E = (E + Enew) / 2;
    }
    if (Ecap < Infinity)
      rule.last = Math.min(rule.last, Math.max(st.acres, Math.ceil(Ecap + fixed + buffer)));
    const acreN = Math.max(rule.last, st.acres);
    const planks = m.planksFor(E);
    const { camps, sawmills: saws } = chainFor(planks, catalog);
    const ws = MIX.map((s, i) => Math.ceil(planks * s / m.furn[i].planksH));
    const wsTotal = ws.reduce((a, b) => a + b) + 2;
    const buildingCost = costTo(41, st.camps, Math.max(st.camps, camps)) + costTo(400, st.sawmills, Math.max(st.sawmills, saws)) + costTo(5000, st.workshops, Math.max(st.workshops, wsTotal));
    let landCost = 0, pr = st.acrePrice;
    for (let a = st.acres;a < acreN; a++) {
      landCost += pr;
      pr = Math.floor(pr * 100 * 41 / 40) / 100;
    }
    return {
      fixedAcres: fixed,
      bufferAcres: buffer,
      income: rule.income,
      batch: rule.b.k,
      perCd: rule.b.perCd,
      cdPerHour: rule.b.cdH,
      tWall: rule.tWall,
      limitHours: rule.tWall / div,
      tWallFrom: opts.cdPerHour > 0 ? "measured" : "model",
      lastAcre: rule.last,
      acresToBuy: Math.max(0, rule.last - st.acres),
      landCost,
      targetAcres: acreN,
      engineAcres: E,
      planksH: planks,
      camps,
      sawmills: saws,
      workshops: { bookshelf: ws[0], table: ws[1], chair: ws[2], frameTimber: 1, rivet: 1, total: wsTotal },
      revenueH: planks * m.perPlank,
      buildingCost,
      need: { camps: Math.max(0, camps - st.camps), sawmills: Math.max(0, saws - st.sawmills), workshops: Math.max(0, wsTotal - st.workshops) }
    };
  }

  // src/core/index.js
  function createCore() {
    const W = typeof window !== "undefined" ? window : globalThis;
    const HAS_DOM = typeof document !== "undefined" && !!document.body;
    if (W.idleCore?._unload)
      W.idleCore._unload();
    const store = (() => {
      try {
        return W.localStorage ?? null;
      } catch {
        return null;
      }
    })();
    const state = { unloaded: false };
    const timers = createTimers();
    const socket = createSocket({ timers, state, W });
    const walk = createFiberWalk({ hasDom: HAS_DOM, onAttach: socket.attach });
    let uiShell = null;
    let alerts = null;
    const ledger = createLedger({ store, getToast: () => alerts.toast });
    uiShell = createUiShell({ hasDom: HAS_DOM, state, ledgerApi: ledger.ledgerApi, realHidden: socket.realHidden });
    alerts = createAlerts({
      hasDom: HAS_DOM,
      state,
      ledgerApi: ledger.ledgerApi,
      realHidden: socket.realHidden,
      getUiShell: () => uiShell
    });
    const ui = createUiForm({ shell: uiShell, ledgerApi: ledger.ledgerApi, toast: alerts.toast, state });
    const reserves = createReserves();
    const power = createPowerHelpers({ walk, nowTick: socket.nowTick, W });
    const config = createConfig({ store, hasDom: HAS_DOM, W, ledgerApi: ledger.ledgerApi, toast: alerts.toast, h: uiShell.h });
    const plans = createPlans(W);
    const courier = createCourier({ getPlanPolicy: () => plans.current()?.courier ?? plans.current()?.core?.courier ?? null });
    const measure = createMeasure();
    const pacer = createPacerFactory(measure);
    if (typeof addEventListener === "function")
      addEventListener("pagehide", ledger.flushLedger);
    const core = {
      version: 1,
      get unloaded() {
        return state.unloaded;
      },
      walk,
      sleep: timers.sleep,
      every: timers.every,
      sleepWake: socket.sleepWake,
      waitConfirm: socket.waitConfirm,
      tune: socket.tune,
      markSend: socket.markSend,
      lastRtt: socket.lastRtt,
      nowTick: socket.nowTick,
      seeTick: socket.seeTick,
      sock: socket.sock,
      orderBook: socket.orderBook,
      sendBoardFilter: socket.sendBoardFilter,
      onFrame: socket.onFrame,
      link: socket.link,
      realHidden: socket.realHidden,
      h: uiShell.h,
      makeDraggable: uiShell.makeDraggable,
      toast: alerts.toast,
      ledger: ledger.ledgerApi,
      ui,
      setBadge: alerts.setBadge,
      notify: alerts.notify,
      askNotify: alerts.askNotify,
      notifyPerm: alerts.notifyPerm,
      stopAll: config.stopAll,
      reserves,
      floorDesigns,
      COURIER_MAX_LEVEL,
      FUEL_ITEM,
      FLEET_SLOTS,
      FLEET_REFINER_CAP,
      courierCU: power.courierCU,
      courierTurnaroundTicks: power.courierTurnaroundTicks,
      courierUpgradeFuelCost: power.courierUpgradeFuelCost,
      fleetFuelCut: power.fleetFuelCut,
      fleetSpeed: power.fleetSpeed,
      powerPriceMult: power.powerPriceMult,
      powerEvent: power.powerEvent,
      bought: power.bought,
      powerMeasure: power.powerMeasure,
      exportConfig: config.exportConfig,
      importConfig: config.importConfig,
      exportFile: config.exportFile,
      importFile: config.importFile,
      missingFields: config.missingFields,
      modules: { modId, usedCells, fleetCells, freeModules },
      plans,
      achievements: exports_achievements,
      hq: exports_hq,
      courier,
      REGION_NAMES,
      regionName,
      toInt,
      settings: config.settings,
      measure,
      pacer,
      planner: createPlanner(() => core.acreHolds),
      retailAlloc,
      coreMath: {
        TYPES,
        batchCost: batchCost2,
        bestBatch,
        acrePrice: acrePrice2,
        engineModel,
        landRule,
        chainFor
      },
      _unload() {
        state.unloaded = true;
        socket.cleanup();
        config.cleanup();
        alerts.cleanup();
        ledger.flushLedger();
        if (typeof removeEventListener === "function")
          removeEventListener("pagehide", ledger.flushLedger);
        uiShell.cleanup();
      }
    };
    W.idleCore = core;
    return core;
  }
  var coreError = null;
  function getCore() {
    const W = typeof window !== "undefined" ? window : globalThis;
    if (W.idleCore && !W.idleCore.unloaded)
      return W.idleCore;
    if (coreError)
      throw coreError;
    try {
      return createCore();
    } catch (e) {
      coreError = e;
      throw e;
    }
  }

  // src/entries/boot.js
  var V = "3.1.3";
  function boot(label, fn) {
    try {
      const core = getCore();
      core.build ??= V;
      if (V && core.build !== V)
        console.warn(`[IdleCorp] ${label} ${V} runs on a core from ${core.build}: update all IC scripts`);
      return fn(core);
    } catch (e) {
      console.error(`[IdleCorp] ${label} failed to load:`, e);
      return null;
    }
  }

  // src/features/cd-farm/state.js
  var MONEY = 0;
  var CD = 24;
  var RATE_WINDOW_MS = 15 * 60 * 1000;
  var MIN_RATE_CYCLES = 3;
  var DEFAULTS = {
    building: "auto",
    region: "auto",
    batch: 10,
    fullBatch: false,
    cycles: Infinity,
    reserveAcres: 0,
    minMoney: 30000,
    budget: "reserve",
    maxSpendPerMin: Infinity,
    maxSpend: Infinity,
    targetCd: Infinity,
    existingPool: "keep",
    autoResume: true,
    pace: "balanced",
    land: "plan",
    autoStart: true,
    solo: true,
    autoFloor: 0,
    maxTypes: 2,
    cmdsPerMin: 20,
    dryRun: false,
    timeoutMs: 8000,
    reconnectMs: 60000,
    maxReconnects: 3
  };
  var freshStats = () => ({
    cycles: 0,
    built: 0,
    spent: 0,
    refunded: 0,
    cdStart: 0,
    moneyStart: 0,
    startedAt: 0,
    baselinePool: 0,
    rushCd: 0,
    samples: [],
    spends: [],
    last: "",
    by: "",
    building: null,
    baseline: {},
    types: [],
    byType: {},
    land: 0,
    acresBought: 0,
    holding: {}
  });

  class ConnError extends Error {
  }
  var fmtRate = (fmt, x) => x == null ? "-" : fmt(Math.round(x));
  var fmtH = (h) => {
    if (h == null)
      return "-";
    if (h === 0)
      return "done";
    const m = Math.round(h * 60);
    return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
  };
  var cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  function createCdFarmState({ core, KEY = "cdFarm.v1" }) {
    const fmt = core.ui.fmt;
    const PL = () => core.planner;
    const BUILDINGS = [
      { id: 0, name: "Lumber Camp", plural: "camps", base: 41 },
      { id: 10, name: "Farm", plural: "farms", base: 41 }
    ];
    const isBuilding = (v) => v === "auto" || v === "cheapest" || BUILDINGS.some((b) => b.id === v);
    let retailId = 38;
    const cfg = { ...DEFAULTS };
    const state = {
      running: false,
      active: false,
      unloaded: false,
      resumable: false,
      stopReason: "",
      phase: "idle",
      inFlight: null,
      stats: freshStats(),
      restoreCfg: null,
      lastEval: null,
      idleNote: "",
      spendLog: [],
      quarantine: {},
      hist: { at: 0, money: [], cd: [], stock: {}, use: {}, slopes: {}, cum: { net: 0, farmCd: 0, items: {} } }
    };
    const runBuilding = () => (state.running || state.active || state.resumable) && state.stats.building != null ? state.stats.building : cfg.building;
    const isAuto = () => runBuilding() === "auto";
    const farmId = () => {
      const b = runBuilding();
      return typeof b === "number" ? b : b === "cheapest" ? cheaperId() : BUILDINGS[0].id;
    };
    const bld = () => BUILDINGS.find((b) => b.id === farmId()) ?? BUILDINGS[0];
    const unitRefund = () => bld().base / 2;
    const netSpend = () => state.stats.spent - state.stats.refunded;
    const perCd = () => {
      const netCd = state.stats.built - (state.stats.rushCd ?? 0);
      return netCd > 0 ? (netSpend() / netCd).toFixed(2) : "-";
    };
    function cheaperId() {
      const { st, catalog } = core.walk();
      if (!st || !catalog)
        return BUILDINGS[0].id;
      const own = PL().ownedAll({ st, catalog });
      return [...BUILDINGS].sort((a, b) => a.base * (20 + (own[a.id] ?? 0)) - b.base * (20 + (own[b.id] ?? 0)))[0].id;
    }
    function region(st, catalog) {
      if (state.running || state.active || state.resumable)
        return state.stats.region ?? 0;
      if (!st)
        ({ st, catalog } = core.walk());
      return st && catalog ? PL().pickRegion({ st, catalog, choice: cfg.region }) : 0;
    }
    const pickRegionNow = () => {
      const { st, catalog } = core.walk(true);
      return st && catalog ? PL().pickRegion({ st, catalog, choice: cfg.region }) : 0;
    };
    const synced = new WeakSet;
    function syncIds(catalog) {
      if (synced.has(catalog))
        return;
      synced.add(catalog);
      const byName = (n) => (catalog.buildings ?? []).find((b) => b.name === n);
      for (const b of BUILDINGS) {
        const x = byName(b.name);
        if (x) {
          b.id = x.id;
          b.base = x.cost / 100;
        }
      }
      retailId = byName("Retail Store")?.id ?? retailId;
    }
    const replacer = (_k, v) => v === Infinity ? "Infinity" : v;
    const reviver = (_k, v) => v === "Infinity" ? Infinity : v;
    let saveTimer = 0;
    function flushSave() {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = 0;
      }
      if (state.unloaded)
        return;
      const now = Date.now();
      for (const [b, t] of Object.entries(state.quarantine))
        if (!(t > now))
          delete state.quarantine[b];
      try {
        localStorage.setItem(KEY, JSON.stringify({ cfg, stats: state.stats, running: state.running, inFlight: state.inFlight, stopReason: state.stopReason, restoreCfg: state.restoreCfg, quarantine: state.quarantine, measure: core.measure?.save() }, replacer));
      } catch {}
    }
    function save(immediate = false) {
      if (state.unloaded)
        return;
      if (immediate)
        return flushSave();
      if (!saveTimer)
        saveTimer = setTimeout(flushSave, 1500);
    }
    function load() {
      try {
        const s = localStorage.getItem(KEY);
        return s ? JSON.parse(s, reviver) : null;
      } catch {
        return null;
      }
    }
    function campCost(owned, n) {
      let c = 0;
      const base = bld().base;
      for (let i = 0;i < n; i++)
        c += base * (20 + owned + i) / 20;
      return c;
    }
    const baseFloor = (scale, moneyStart) => PL().manualFloor({ minMoney: cfg.minMoney, isDefault: scale, moneyStart });
    const moneyFloor = () => {
      const f = baseFloor(!!state.stats.scaleFloor, state.stats.moneyStart);
      return cfg.budget === "income" ? Math.max(f, state.stats.moneyStart) : f;
    };
    function read(fresh = false) {
      const { ws, st, catalog } = core.walk(fresh);
      if (!st || !catalog)
        return null;
      syncIds(catalog);
      const R = region(st, catalog);
      const id = farmId();
      const unassignedCamps = st.building_pool?.[R]?.[id] ?? 0;
      const q = PL().queued({ st, catalog, region: R });
      const ra = PL().regionAcres({ st, catalog, region: R });
      let campsInGroups = 0;
      for (const g of Object.values(st.groups))
        if (g.building === id)
          campsInGroups += g.count;
      const { owned: acresOwned, used: acresUsed, free: freeAcres } = ra;
      const money = (st.items?.[MONEY] ?? 0) / 100;
      const ownedCamps = PL().ownedAll({ st, catalog })[id] ?? 0;
      const usableAcres = Math.max(0, freeAcres - cfg.reserveAcres);
      const f0 = baseFloor(cfg.minMoney === DEFAULTS.minMoney, money);
      const floor = !(state.running || state.active || state.resumable) ? cfg.budget === "income" ? Math.max(f0, money) : f0 : moneyFloor();
      let affordable = 0;
      while (affordable < cfg.batch && money - campCost(ownedCamps, affordable + 1) >= floor)
        affordable++;
      const nextBatch = Math.min(cfg.batch, usableAcres, affordable);
      const sec = PL().secsOf(catalog, id);
      return {
        money,
        cd: st.items?.[CD] ?? 0,
        region: R,
        unassignedCamps,
        campsInGroups,
        ownedCamps,
        acresOwned,
        acresUsed,
        freeAcres,
        usableAcres,
        moneyFloor: floor,
        nextBatch,
        nextBatchCost: campCost(ownedCamps, nextBatch),
        buildSec: sec.build,
        demolishSec: sec.demolish,
        queue: { build: q.build, demolish: q.demolish },
        acresComing: q.demolishAcres,
        mutTick: st.ssi?.last_user_mutation_tick ?? 0,
        wsOpen: ws?.readyState === 1,
        ws
      };
    }
    function mustRead(fresh = false) {
      const r = read(fresh);
      if (!r)
        throw new ConnError("game state not found");
      return r;
    }
    function readPool(fresh = false) {
      const { ws, st, catalog } = core.walk(fresh);
      if (!st)
        return null;
      const R = region(st, catalog);
      return {
        ws,
        wsOpen: ws?.readyState === 1,
        pool: { ...st.building_pool?.[R] ?? {} },
        money: st.items?.[MONEY] ?? 0,
        cd: st.items?.[CD] ?? 0,
        landBought: st.land_bought?.[R] ?? 0,
        mutTick: st.ssi?.last_user_mutation_tick ?? 0
      };
    }
    function readAuto(fresh = false) {
      const { ws, st, catalog, deals } = core.walk(fresh);
      if (!st || !catalog || !PL())
        return null;
      syncIds(catalog);
      const R = region(st, catalog);
      const cat = PL().normalize(catalog);
      const pool = { ...st.building_pool?.[R] ?? {} };
      const owned = PL().ownedAll({ st, catalog: cat }), activeInputs = new Set, recipes = [];
      for (const g of Object.values(st.groups ?? {})) {
        if ((g.region ?? 0) !== R || g.paused)
          continue;
        recipes.push(g.recipe);
        for (const i of cat.recipes[g.recipe]?.inputs ?? [])
          activeInputs.add(i.item);
      }
      const q = PL().queued({ st, catalog: cat, region: R });
      const ra = PL().regionAcres({ st, catalog: cat, region: R });
      const bids = {};
      for (const d of deals ?? [])
        if (d.region === R && d.side === "Sell" && d.amount > 0)
          (bids[d.item] ||= []).push({ price: d.price / d.amount, amount: d.amount });
      const unlocked = st.unlocked_buildings ?? [];
      const landBought = st.land_bought?.[R] ?? 0;
      return {
        ws,
        wsOpen: ws?.readyState === 1,
        cat,
        region: R,
        pool,
        owned,
        running: activeInputs,
        recipes,
        bids,
        unlocked,
        landBought,
        acresOwned: ra.owned,
        acresUsed: ra.used,
        queue: { build: q.build, demolish: q.demolish },
        freeAcres: ra.free,
        stock: st.stock?.[R] ?? {},
        money: st.items?.[MONEY] ?? 0,
        cd: st.items?.[CD] ?? 0,
        retail: unlocked.includes(retailId) || (owned[retailId] ?? 0) > 0,
        nextTech: cfg.solo ? PL().nextLockedTech({ catalog, unlocked, research: st.research, queue: st.research_queue ?? [] }) : null,
        mutTick: st.ssi?.last_user_mutation_tick ?? 0
      };
    }
    function sample(now = Date.now()) {
      const net = netSpend(), prev = state.stats.netLogged ?? 0;
      if (net !== prev)
        state.spendLog.push({ t: now, amount: net - prev });
      state.stats.netLogged = net;
      state.spendLog = state.spendLog.filter((s) => now - s.t <= 3600000);
      state.stats.samples.push({ t: now, cycles: state.stats.cycles, built: state.stats.built, net });
      state.stats.samples = state.stats.samples.filter((s) => now - s.t <= RATE_WINDOW_MS);
    }
    function rates(r = read(), now = Date.now()) {
      const s = state.stats.samples.filter((x) => now - x.t <= RATE_WINDOW_MS);
      let cdh15 = null, spendh15 = null, cyclesh15 = null;
      if (s.length >= 2) {
        const a = s[0], b = s[s.length - 1];
        const h = (b.t - a.t) / 3600000;
        if (h > 0 && b.cycles - a.cycles >= MIN_RATE_CYCLES) {
          cdh15 = (b.built - a.built) / h;
          spendh15 = (b.net - a.net) / h;
          cyclesh15 = (b.cycles - a.cycles) / h;
        }
      }
      const hAll = state.stats.startedAt ? (now - state.stats.startedAt) / 3600000 : 0;
      const cdhAll = hAll > 0 && state.stats.cycles >= MIN_RATE_CYCLES ? state.stats.built / hAll : null;
      const target = Number.isFinite(cfg.targetCd) ? cfg.targetCd : 20000;
      const rate = cdh15 ?? cdhAll;
      let reachableCd = null, capped = false;
      if (r && !isAuto()) {
        const per = (campCost(r.ownedCamps, cfg.batch) - cfg.batch * unitRefund()) / cfg.batch;
        reachableCd = r.cd + Math.max(0, Math.floor((r.money - r.moneyFloor) / per));
        capped = cfg.budget === "reserve" && reachableCd < target;
      }
      const goal = capped ? reachableCd : target;
      const etaH = r && rate > 0 ? Math.max(0, goal - r.cd) / rate : null;
      const spendH = state.spendLog.filter((x) => now - x.t <= 3600000).reduce((a, x) => a + x.amount, 0);
      return { cdh15, spendh15, cyclesh15, spendH, cdhAll, target, etaH, reachableCd, capped };
    }
    function etaText(rt) {
      if (rt.capped)
        return `cash runs out at ~${fmt(rt.reachableCd)} CD${rt.etaH != null ? ` (${fmtH(rt.etaH)})` : ""}`;
      return rt.etaH == null ? "after 3 cycles" : fmtH(rt.etaH);
    }
    function status() {
      const r = read();
      if (!r)
        return console.error("[cdFarm] game state not found");
      const rt = rates(r);
      console.table({
        Money: `$${fmt(r.money)} (floor $${fmt(r.moneyFloor)}, ${cfg.budget})`,
        CD: `${fmt(r.cd)}${state.stats.built ? ` (+${state.stats.built} farmed)` : ""}`,
        [`Unassigned ${bld().plural}`]: `${r.unassignedCamps} (baseline ${state.stats.baselinePool})`,
        [`${cap(bld().plural)} in groups`]: r.campsInGroups,
        Acres: `${r.acresUsed} / ${r.acresOwned} (${r.freeAcres} free)`,
        "Next batch": `${r.nextBatch} ${bld().plural}, $${fmt(r.nextBatchCost)}`,
        Cycles: state.stats.cycles,
        "Net $/CD": perCd(),
        "CD/h (15m / run)": `${fmtRate(fmt, rt.cdh15)} / ${fmtRate(fmt, rt.cdhAll)}`,
        "Spend/h (15m)": rt.spendh15 == null ? "-" : `$${fmt(Math.round(rt.spendh15))}`,
        [`ETA to ${fmt(rt.target)} CD`]: etaText(rt),
        State: state.running ? state.phase : state.resumable ? "interrupted (resume available)" : state.stopReason || "idle"
      });
    }
    return {
      BUILDINGS,
      isBuilding,
      cfg,
      state,
      runBuilding,
      isAuto,
      farmId,
      bld,
      unitRefund,
      netSpend,
      perCd,
      cheaperId,
      region,
      pickRegionNow,
      save,
      flushSave,
      load,
      campCost,
      read,
      mustRead,
      readPool,
      readAuto,
      sample,
      rates,
      etaText,
      status
    };
  }

  // src/features/cd-farm/cycle.js
  var PACE = {
    thrifty: { mult: 0, minUnits: 4, maxHours: 24 },
    balanced: { mult: 0.25, minUnits: 1, maxHours: 6 },
    fast: { mult: 1, minUnits: 1, maxHours: 1 }
  };
  var MIN_FLOOR_C = 1e4;
  var ERR_COOLDOWN_MS = 300000;
  var HIST_MS = 30 * 60 * 1000;
  var SAMPLE_MS = 5000;
  var BOOT_DELAY_MS = 15000;
  var IDLE_COOLDOWN_MS = 60000;
  var QUARANTINE_MS = 30 * 60 * 1000;
  var BREAKER_WAIT_MS = 5 * 60 * 1000;
  var WAIT_MEAN = Math.exp(0.55 * 0.55 / 2);
  var unitsText = (units) => units.map((u) => u.n + " " + u.name).join(" + ");
  function createCdFarmCycle({ core, W, ctx }) {
    const { cfg, state, isAuto, farmId, bld, unitRefund, netSpend, perCd, region, save, campCost, read, mustRead, readPool, readAuto, sample, rates, etaText } = ctx;
    const fmt = core.ui.fmt;
    const PL = () => core.planner;
    const sleep = core.sleep;
    const hr = () => globalThis.performance?.now?.() ?? Date.now();
    let pacer = null;
    const getPacer = () => pacer ||= core.pacer({ cmdsPerMin: cfg.cmdsPerMin });
    const acc = { wait: 0 };
    async function pause(kind) {
      const w = await getPacer().wait(kind);
      acc.wait += w.actual;
      return w;
    }
    async function jitter() {
      await getPacer().beforeCommand();
      await pause("before");
    }
    function send(msg) {
      const r = mustRead(true);
      if (!r.wsOpen)
        throw new ConnError("socket not open");
      const d = core.markSend(r.mutTick);
      r.ws.send(JSON.stringify(msg));
      return d;
    }
    async function waitConfirm(pred, d0, rd = read, timeoutMs = cfg.timeoutMs) {
      const r = await core.waitConfirm({ read: rd, pred, d0, timeoutMs, closed: () => {
        throw new ConnError("socket closed while waiting");
      } });
      const rtt = r ? core.lastRtt() : null;
      const p = getPacer();
      p.noteConfirm({ ok: !!r, rtt });
      p.noteResult(!!r);
      if (rtt != null)
        core.measure.get("rtt").add(rtt);
      return r;
    }
    async function demolish(n, { count = true } = {}) {
      await jitter();
      const r0 = mustRead(true);
      state.inFlight = { action: "demolish", amount: n, at: Date.now() };
      save(true);
      const d = send({ type: "DemolishBuilding", building: farmId(), amount: n, region: region() });
      const r1 = await waitConfirm((r) => r.unassignedCamps <= r0.unassignedCamps - n, d);
      if (!r1)
        throw new Error(`demolish of ${n} not confirmed`);
      if (count)
        state.stats.refunded += n * unitRefund();
      state.inFlight = null;
      save(true);
      return r1.money - r0.money;
    }
    async function waitForSocket() {
      const t0 = Date.now();
      while (state.running && Date.now() - t0 < cfg.reconnectMs) {
        const r = read();
        if (r?.wsOpen) {
          await sleep(2000);
          return true;
        }
        await sleep(1000);
      }
      return false;
    }
    let graceMs = 2000;
    let waitMaxMs = 600000;
    let segStart = 0;
    let regimeKey = null, lastDrop = "", cooldownUntil = 0, bootAt = Date.now() + BOOT_DELAY_MS;
    let strikes = 0, recovering = 0, lastDry = "", lastLandLog = 0, dryCycles = 0, waitSince = 0, errStreak = 0;
    const mismatch = {};
    const holding = (b, d) => {
      const h = state.stats.holding ||= {};
      h[b] = Math.max(0, (h[b] ?? 0) + d);
    };
    const owedCap = (b, pending = state.inFlight) => (state.stats.holding?.[b] ?? 0) + (pending?.action === "build" ? pending.units?.find((u) => u.b === b)?.n ?? 0 : 0);
    const activeQuarantine = () => Object.fromEntries(Object.entries(state.quarantine).filter(([, t]) => t > Date.now()).map(([b]) => [b, true]));
    async function reconcileAuto(pending) {
      const rp = readPool();
      const c = readAuto();
      if (!rp || !c)
        return;
      const types = new Set([...state.stats.types ?? [], ...(pending?.units ?? []).map((u) => u.b)]);
      for (const b of types) {
        if ((state.stats.holding?.[b] ?? 0) > 0 && (rp.pool[b] ?? 0) - (state.stats.baseline?.[b] ?? 0) <= 0 && Date.now() - (state.stats.holdAt?.[b] ?? 0) > 120000) {
          state.stats.holding[b] = 0;
          if (state.stats.late)
            state.stats.late[b] = 0;
        }
        const extra = Math.min((rp.pool[b] ?? 0) - (state.stats.baseline?.[b] ?? 0), owedCap(b, pending));
        if (extra <= 0)
          continue;
        const base = c.cat.buildings[b];
        const unaccounted = pending?.action === "build" ? pending.units.find((u) => u.b === b)?.n ?? 0 : 0;
        if (unaccounted) {
          const n = Math.min(extra, unaccounted);
          const row = state.stats.byType[b] ||= { built: 0, spent: 0, refunded: 0 };
          const gross = PL().batchCost(base.cost, (c.owned[b] ?? 0) - n, n);
          row.built += n;
          row.spent += gross / 100;
          state.stats.spent += gross / 100;
          state.stats.built += n * PL().cdOf(c.cat, b);
          state.hist.cum.net += gross;
        }
        const late = Math.min(extra - unaccounted, state.stats.late?.[b] ?? 0);
        if (late > 0) {
          const row = state.stats.byType[b] ||= { built: 0, spent: 0, refunded: 0 };
          const gross = PL().batchCost(base.cost, (c.owned[b] ?? 0) - late, late);
          row.built += late;
          row.spent += gross / 100;
          state.stats.spent += gross / 100;
          state.stats.built += late * PL().cdOf(c.cat, b);
          state.hist.cum.net += gross;
          state.stats.late[b] -= late;
        }
        console.log(`[cdFarm] cleanup: demolishing ${extra} leftover ${base.name}`);
        await jitter();
        const d = send({ type: "DemolishBuilding", building: b, amount: extra, region: region() });
        const r1 = await waitConfirm((r) => (r.pool[b] ?? 0) <= (rp.pool[b] ?? 0) - extra, d, readPool);
        if (!r1)
          throw new Error(`cleanup demolish of ${extra} ${base.name} not confirmed`);
        const refund = Math.floor(base.cost / 2) * extra;
        state.stats.refunded += refund / 100;
        state.hist.cum.net -= refund;
        if (state.stats.byType[b])
          state.stats.byType[b].refunded += refund / 100;
        holding(b, -extra);
      }
      save();
    }
    async function reconcile() {
      const pending = state.inFlight;
      state.inFlight = null;
      if (isAuto())
        return reconcileAuto(pending);
      const r = read();
      if (!r)
        return;
      const extra = r.unassignedCamps - state.stats.baselinePool;
      if (extra > 0) {
        if (pending?.action === "build") {
          const n = Math.min(extra, pending.amount);
          state.stats.built += n;
          state.stats.spent += campCost(r.ownedCamps - n, n);
        }
        console.log(`[cdFarm] cleanup: demolishing ${extra} leftover farm ${bld().plural}`);
        await demolish(extra);
      }
      save();
    }
    const stopWith = (reason) => {
      state.stopReason = reason;
      return "stop";
    };
    async function cycle() {
      const r0 = read();
      if (!r0)
        throw new ConnError("game state not found");
      if (r0.cd >= cfg.targetCd)
        return stopWith(`reached target CD ${fmt(cfg.targetCd)}`);
      if (netSpend() >= cfg.maxSpend)
        return stopWith(`reached max spend $${fmt(cfg.maxSpend)}`);
      const short = r0.usableAcres === 0 || cfg.fullBatch && r0.usableAcres < cfg.batch;
      if (short && r0.acresComing > 0) {
        state.phase = "waiting: queued demolitions free acres";
        return "wait";
      }
      if (r0.usableAcres === 0)
        return stopWith(`no free acres above the ${cfg.reserveAcres}-acre reserve (${r0.freeAcres} free)`);
      if (cfg.fullBatch && r0.usableAcres < cfg.batch)
        return stopWith(`need ${cfg.batch} free acres above the ${cfg.reserveAcres}-acre reserve for a full batch, have ${r0.usableAcres}`);
      if (cfg.fullBatch ? r0.nextBatch < cfg.batch : r0.nextBatch === 0) {
        const want = cfg.fullBatch ? cfg.batch : 1;
        const need = campCost(r0.ownedCamps, want) + r0.moneyFloor - r0.money;
        if (cfg.budget === "income" || cfg.budget === "floor") {
          state.phase = `waiting for income: $${fmt(need)} more`;
          return "wait";
        }
        return stopWith(`below cash reserve ($${fmt(r0.money)}, floor $${fmt(r0.moneyFloor)})`);
      }
      const now = Date.now();
      const campsToTarget = Number.isFinite(cfg.targetCd) ? Math.max(1, Math.ceil(cfg.targetCd - r0.cd)) : Infinity;
      const n = cfg.fullBatch ? r0.nextBatch : Math.min(r0.nextBatch, campsToTarget);
      const cost = n === r0.nextBatch ? r0.nextBatchCost : campCost(r0.ownedCamps, n);
      const netCost = cost - n * unitRefund();
      state.stats.spends = state.stats.spends.filter((s) => now - s.t < 60000);
      const lastMin = state.stats.spends.reduce((a, s) => a + s.amount, 0);
      if (lastMin > 0 && lastMin + netCost > cfg.maxSpendPerMin) {
        state.phase = "waiting: spend limit";
        return "wait";
      }
      state.phase = "building";
      await jitter();
      if (!state.running)
        return "stop";
      const rb = mustRead(true);
      if (rb.nextBatch < n) {
        state.phase = "waiting: money or land changed";
        return "wait";
      }
      state.inFlight = { action: "build", amount: n, at: Date.now() };
      save(true);
      const d = send({ type: "BuyBuilding", building: farmId(), amount: n, region: region() });
      const r1 = await waitConfirm((r) => r.unassignedCamps >= rb.unassignedCamps + n, d, read, cfg.timeoutMs + Math.ceil((n * rb.buildSec + rb.queue.build) * 1500));
      if (!r1) {
        const r = mustRead();
        const got = r.unassignedCamps - rb.unassignedCamps;
        if (got > 0)
          await reconcile();
        throw new Error(`build not confirmed: ${got}/${n} built, CD +${r.cd - rb.cd}`);
      }
      if (r1.cd < rb.cd + n)
        console.warn(`[cdFarm] CD +${r1.cd - rb.cd} after building ${n} (research spending?)`);
      const paid = rb.money - r1.money;
      state.stats.spent += cost;
      state.stats.built += n;
      state.stats.spends.push({ t: Date.now(), amount: netCost });
      state.inFlight = null;
      if (Math.abs(paid - cost) > Math.max(5, cost * 0.05))
        console.warn(`[cdFarm] money fell $${fmt(paid)}, expected ~$${fmt(cost)}`);
      save(true);
      await pause("step");
      state.phase = "demolishing";
      await demolish(n);
      state.stats.cycles++;
      sample();
      const r2 = mustRead();
      const rt = rates(r2);
      state.stats.last = `#${state.stats.cycles} | built ${n} | CD ${fmt(r2.cd)} (+${state.stats.built}) | $${fmt(r2.money)} | pool ${r2.unassignedCamps} | $/CD ${perCd()}`;
      console.log("[cdFarm] " + state.stats.last + (state.stats.cycles % 10 === 0 ? ` | ${fmtRate(fmt, rt.cdh15 ?? rt.cdhAll)} CD/h | ETA ${etaText(rt)}` : ""));
      save();
      if (state.stats.cycles === 1 || state.stats.cycles % 10 === 0)
        core.ledger.add("CD", "action", state.stats.last);
      state.phase = "running";
      await pause("cycle");
      return "ok";
    }
    const watchItemsCache = new WeakMap;
    function watchItems(c) {
      const cached = watchItemsCache.get(c.cat);
      if (cached)
        return cached;
      const out = new Set;
      for (const b of Object.values(c.cat.buildings))
        for (const i of b.build_items ?? [])
          out.add(i.item);
      const list = [...out];
      watchItemsCache.set(c.cat, list);
      return list;
    }
    function sampleHist(c) {
      const t = Date.now();
      if (t - state.hist.at < SAMPLE_MS)
        return;
      state.hist.at = t;
      const push = (arr, v) => {
        arr.push({ t, v });
        while (arr.length && t - arr[0].t > HIST_MS)
          arr.shift();
      };
      push(state.hist.money, c.money + state.hist.cum.net);
      push(state.hist.cd, c.cd - state.hist.cum.farmCd);
      for (const it of watchItems(c)) {
        push(state.hist.stock[it] ||= [], (c.stock[it] ?? 0) + (state.hist.cum.items[it] ?? 0));
        push(state.hist.use[it] ||= [], state.hist.cum.items[it] ?? 0);
      }
      const s = core.measure.slope;
      state.hist.slopes = { money: s(state.hist.money), cd: s(state.hist.cd) };
      for (const it of Object.keys(state.hist.stock)) {
        state.hist.slopes["s" + it] = s(state.hist.stock[it]);
        state.hist.slopes["u" + it] = s(state.hist.use[it]);
      }
    }
    function expectedCycle() {
      const rtt = core.measure.estimate("rtt", 350).value, over = core.measure.estimate("overhead", 250).value;
      const f = getPacer().factor;
      const pair = 2 * (500 * WAIT_MEAN * f + rtt) + over / 2;
      const fixed = (400 + 600) * WAIT_MEAN * f + over / 2 + (4000 + 8000) / 22;
      return { T: (pair + fixed) / 1000, perType: pair / 1000, rtt, over };
    }
    function detectRegime(c, ap) {
      const sig = PL().signature({ unlocked: c.unlocked, running: c.recipes, retail: c.retail, bids: Object.keys(c.bids), phase: ap?.phase });
      const key = JSON.stringify([[...c.unlocked].sort((a, b) => a - b), c.retail]);
      if (sig === state.lastEval?.sig)
        return sig;
      if (regimeKey != null && key !== regimeKey) {
        state.hist.money.length = 0;
        state.hist.cd.length = 0;
        state.hist.slopes = {};
      }
      regimeKey = key;
      return sig;
    }
    function reportDrops(plan) {
      const drops = plan.candidates.filter((x) => x.dropped && !["locked", "no-acres"].includes(x.dropped)).map((x) => x.name + " (" + (x.dropped === "quarantined" ? "quarantined" : x.dropped.split(":").slice(2).join("")) + ")").sort().join(", ");
      if (drops === lastDrop)
        return;
      if (lastDrop !== "" || drops !== "")
        core.ledger.add("CD", "info", drops ? "Auto: not using " + drops : "Auto: every unlocked type is usable again");
      lastDrop = drops;
    }
    const lastValues = {};
    function reportValues(c, values) {
      for (const it of watchItems(c)) {
        const v = values[it] ?? 0, was = lastValues[it];
        lastValues[it] = v;
        if (was === undefined || v === was)
          continue;
        if (was === 0 !== (v === 0) || v > 2 * was || was > 2 * v) {
          core.ledger.add("CD", "info", `Auto: ${c.cat.items[it]?.name ?? "item " + it} is now worth $${fmt(v / 100)} each (was $${fmt(was / 100)})${c.retail ? ", Retail is open" : ""}`);
        }
      }
    }
    const rsv = () => core.reserves;
    const hasProviders = () => (rsv()?.names().length ?? 0) > 0;
    const othersBusy = () => hasProviders() ? rsv().anyBusy() : !!W.earlyGame?.busy;
    const canHold = () => hasProviders() || !!W.earlyGame?.hold;
    const holdOthers = async (who) => {
      if (hasProviders())
        await rsv().holdAll(who);
      else if (W.earlyGame?.hold)
        await W.earlyGame.hold(who);
    };
    const releaseOthers = (who) => {
      if (hasProviders())
        rsv().releaseAll(who);
      else
        W.earlyGame?.release?.(who);
    };
    const autopilotInfo = () => {
      try {
        return (hasProviders() ? rsv().merged() : W.earlyGame?.reserve?.()) ?? null;
      } catch {
        return null;
      }
    };
    function evaluateAuto(fresh = false) {
      const c = readAuto(fresh);
      if (!c)
        return { idle: true, gate: "G0", reason: "game state or catalog not found" };
      if (!c.wsOpen)
        return { c, idle: true, gate: "G0", reason: "socket not open" };
      sampleHist(c);
      const ap = autopilotInfo();
      const sig = detectRegime(c, ap);
      const pace = PACE[cfg.pace] ?? PACE.balanced;
      const userTarget = Number.isFinite(cfg.targetCd) ? cfg.targetCd : null;
      const live = othersBusy(), solo = userTarget == null && !live && cfg.solo;
      const next = userTarget != null ? null : solo ? c.nextTech : ap?.nextTech;
      const need = userTarget ?? next?.cd ?? null;
      const base = { c, ap, sig, need, next, pace };
      if (userTarget == null && !live && !solo)
        return { ...base, idle: true, gate: "G0", reason: "waiting for Autopilot or Core plan to run live (or set a Target CD, or switch on Run without Autopilot)" };
      if (solo && !next)
        return { ...base, idle: true, gate: "G0", reason: "no tech can start next" };
      const g = PL().gates({ need: need ?? 0, cd: c.cd, prereqsMet: next ? next.prereqsMet !== false : true, prereqNote: next?.note || "its prerequisites", organicCdPerHour: state.hist.slopes.cd ?? null, maxHours: pace.maxHours });
      if (!g.run)
        return { ...base, idle: true, gate: g.gate, reason: g.reason };
      const floorC = Math.max(MIN_FLOOR_C, ap?.moneyFloor ?? 0) + Math.round(cfg.autoFloor * 100);
      const income = state.hist.slopes.money ?? null;
      const I = pace.mult * Math.max(0, income ?? 0);
      const t = expectedCycle();
      const netSupply = {}, burn = {};
      for (const it of watchItems(c)) {
        const s = state.hist.slopes["s" + it];
        if (s != null)
          netSupply[it] = s;
        burn[it] = Math.max(0, state.hist.slopes["u" + it] ?? 0);
      }
      const input = {
        catalog: c.cat,
        unlocked: c.unlocked,
        owned: c.owned,
        usableAcres: Math.max(0, c.freeAcres - cfg.reserveAcres),
        money: c.money,
        floor: floorC,
        stock: c.stock,
        reserve: ap?.items ?? {},
        netSupply,
        burn,
        itemValue: PL().itemValues({ catalog: c.cat, bids: c.bids, runningInputs: [...c.running], stock: c.stock }),
        quarantine: activeQuarantine(),
        R: need - c.cd,
        T: t.T,
        TperType: t.perType,
        I,
        queue: c.queue,
        cdHave: c.cd,
        minUnits: recovering ? 1 : pace.minUnits,
        maxBatch: recovering ? 1 : cfg.batch,
        maxTypes: recovering ? 1 : cfg.maxTypes
      };
      reportValues(c, input.itemValue);
      const plan = PL().plan(input);
      reportDrops(plan);
      let landR = { buy: 0, note: "" };
      if (c.region === 0 && (plan.binding === "acres" || plan.wait?.reason === "no free acres above the spare")) {
        const p2 = plan.units.length ? plan : PL().plan({ ...input, usableAcres: 1 });
        const u = p2.units[0];
        if (u) {
          const apWall = W.earlyGame?.cfg?.maxAcrePrice;
          const wallC = cfg.land === "plan" && apWall != null ? apWall * 100 : Infinity;
          const share = W.earlyGame?.cfg?.landCashShare ?? 0.02;
          const first = PL().firstAcre(c.region);
          landR = PL().land({
            allow: cfg.land === "plan" || cfg.land === "off" ? cfg.land : cfg.land * 100,
            landBought: c.landBought,
            firstAcre: first,
            wall: wallC,
            paybackHours: 20,
            hoursUntilBought: (k) => income > 0 ? PL().landCost(first, c.landBought, k) / (income * share) : Infinity,
            plan: p2,
            unitNeed: { cd: u.cd, acres: c.cat.buildings[u.b].acres },
            R: need - c.cd,
            T: t.T,
            I,
            money: c.money,
            floor: floorC
          });
        }
      }
      if (landR.note && !landR.buy && Date.now() - lastLandLog > 3600000) {
        lastLandLog = Date.now();
        core.ledger.add("CD", "info", "Auto: " + landR.note);
      }
      return { ...base, plan, land: landR, floorC, I, income, t };
    }
    const shuffle = (a) => {
      const o = [...a];
      for (let i = o.length - 1;i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [o[i], o[j]] = [o[j], o[i]];
      }
      return o;
    };
    function recheck(rb, u, ev) {
      const base = rb.cat.buildings[u.b];
      if ((rb.owned[u.b] ?? 0) !== (ev.c.owned[u.b] ?? 0))
        return u.name + " count changed since the plan";
      if (rb.freeAcres - cfg.reserveAcres < base.acres * u.n)
        return u.name + " has no free acres left";
      if (rb.money - PL().batchCost(base.cost, rb.owned[u.b] ?? 0, u.n) < ev.floorC)
        return "money would fall below the floor";
      for (const { item, amount } of base.build_items ?? []) {
        if (!PL().itemOk({ need: u.n * amount, stock: rb.stock[item] ?? 0, reserve: ev.ap?.items?.[item] ?? 0 }).ok)
          return (rb.cat.items[item]?.name ?? "an item") + " surplus is gone";
      }
      return "";
    }
    function strike(b, name, why) {
      state.quarantine[b] = Date.now() + QUARANTINE_MS;
      strikes++;
      core.ledger.add("CD", "fail", `Auto: ${name}: ${why}; skipping it for 30 min`);
      if (strikes >= 2)
        throw new Error("prices or CD did not match the catalog twice (" + why + "): the game may have changed");
    }
    function accountBuild(u, n, owned, base) {
      const gross = PL().batchCost(base.cost, owned, n);
      const row = state.stats.byType[u.b] ||= { built: 0, spent: 0, refunded: 0 };
      row.built += n;
      row.spent += gross / 100;
      state.stats.spent += gross / 100;
      state.stats.built += n * u.cd;
      state.hist.cum.net += gross;
      state.hist.cum.farmCd += n * u.cd;
      for (const { item, amount } of base.build_items ?? [])
        state.hist.cum.items[item] = (state.hist.cum.items[item] ?? 0) + n * amount;
      state.stats.spends.push({ t: Date.now(), amount: (gross - n * Math.floor(base.cost / 2)) / 100 });
      return gross;
    }
    async function buyLand(ev) {
      const k = ev.land.buy;
      await jitter();
      if (!state.running)
        return;
      const rb = readAuto(true);
      if (!rb)
        throw new ConnError("game state not found");
      if (rb.region !== ev.c.region || rb.landBought !== ev.c.landBought || rb.money - ev.land.priceCents < ev.floorC)
        return;
      state.inFlight = { action: "land", amount: k, at: Date.now() };
      save();
      const d = send({ type: "BuyLand", amount: k, region: rb.region });
      const r1 = await waitConfirm((r) => r.landBought >= rb.landBought + k, d, readPool);
      state.inFlight = null;
      if (!r1)
        throw new Error(`land purchase of ${k} acre(s) not confirmed`);
      state.stats.land += ev.land.priceCents / 100;
      state.stats.acresBought += k;
      state.hist.cum.net += ev.land.priceCents;
      core.ledger.add("CD", "action", `Auto: bought ${k} acre(s) for $${fmt(ev.land.priceCents / 100)} (real cost $${fmt(ev.land.realCostCents / 100)}): ${ev.land.note}`);
      save();
      await pause("cycle");
    }
    async function demolishUnits(b, want, type) {
      for (let attempt = 0;attempt < 2; attempt++) {
        if (attempt)
          await sleep(Math.max(graceMs, 4 * (core.measure.get("rtt").p90 ?? 0)));
        await jitter();
        const r0 = readPool(true);
        if (!r0)
          throw new ConnError("game state not found");
        const amt = Math.min(want, (r0.pool[b] ?? 0) - (state.stats.baseline?.[b] ?? 0));
        if (amt <= 0)
          return { ok: true, rtt: 0 };
        const d = send({ type, building: b, amount: amt, region: region() });
        if (await waitConfirm((r) => (r.pool[b] ?? 0) <= (r0.pool[b] ?? 0) - amt, d, readPool))
          return { ok: true, rtt: core.lastRtt() ?? 0 };
      }
      return { ok: false, rtt: 0 };
    }
    async function breakerRecover(br) {
      if (getPacer().tripCount >= 2) {
        state.stopReason = "error: commands keep failing (" + br.reason + ")";
        return "stop";
      }
      state.phase = "breaker open, waiting 5 min: " + br.reason;
      core.ledger.add("CD", "fail", `Auto: ${br.reason}; cleaning up and pausing 5 min`);
      try {
        await reconcile();
      } catch (e) {
        console.warn("[cdFarm] cleanup failed:", e.message);
      }
      for (let t = 0;t < BREAKER_WAIT_MS && state.running; t += 250)
        await sleep(250);
      getPacer().resetBreaker();
      recovering = 3;
      return state.running ? "ok" : "stop";
    }
    async function autoCycle() {
      const pace = getPacer();
      const br = pace.breaker();
      if (br.open)
        return breakerRecover(br);
      if (Object.values(state.stats.holding ?? {}).some((n) => n > 0))
        await reconcileAuto(null);
      const ev = evaluateAuto(true);
      state.lastEval = ev;
      if (ev.idle)
        return stopWith(ev.reason);
      if (netSpend() >= cfg.maxSpend)
        return stopWith(`reached max spend $${fmt(cfg.maxSpend)}`);
      if (Date.now() - segStart > PL().runMaxMs({ incomeCentsPerHour: ev.income, held: othersBusy() }))
        return stopWith("giving Autopilot its turn");
      if (cfg.dryRun) {
        const u = ev.plan.units;
        const line = (ev.land.buy > 0 ? ev.land.buy + " acre(s), then " : "") + (u.length ? `${unitsText(u)} (${fmt(ev.plan.cdTotal)} CD, $${fmt(ev.plan.netCents / 100)} net)` : "nothing yet (" + (ev.plan.wait?.reason ?? "no plan") + ")");
        if (line !== lastDry) {
          lastDry = line;
          console.log("[cdFarm] dry run, would build " + line);
          core.ledger.add("CD", "info", "dry run: would build " + line);
        }
        if (++dryCycles >= 3) {
          cfg.autoStart = false;
          save();
          return stopWith("dry run: plan logged (Auto is off until you switch it on)");
        }
        await pause("cycle");
        await pause("poll");
        return "ok";
      }
      if (ev.land.buy > 0) {
        waitSince = 0;
        await buyLand(ev);
        return "ok";
      }
      const units = ev.plan.units;
      if (ev.plan.wait || !units.length) {
        const why = ev.plan.wait?.reason ?? "nothing to build right now";
        waitSince ||= Date.now();
        if (Date.now() - waitSince > waitMaxMs) {
          waitSince = 0;
          return stopWith(why);
        }
        state.phase = "waiting: " + why;
        await pause("poll");
        return "ok";
      }
      waitSince = 0;
      const net = ev.plan.netCents / 100;
      const now = Date.now();
      state.stats.spends = state.stats.spends.filter((s) => now - s.t < 60000);
      if (state.stats.spends.reduce((a, s) => a + s.amount, 0) + net > cfg.maxSpendPerMin && state.stats.spends.length) {
        state.phase = "waiting: spend limit";
        await pause("poll");
        return "ok";
      }
      const t0 = hr();
      acc.wait = 0;
      let rttSum = 0, buildWait = 0;
      state.phase = "building";
      for (const u of units)
        if (!state.stats.types.includes(u.b))
          state.stats.types.push(u.b);
      state.inFlight = { action: "build", units: [], at: Date.now() };
      save(true);
      const built = [];
      let halted = "";
      for (const u of shuffle(units)) {
        if (!state.running) {
          halted = "stopped";
          break;
        }
        await jitter();
        const rb = readAuto(true);
        if (!rb)
          throw new ConnError("game state not found");
        halted = recheck(rb, u, ev);
        if (halted)
          break;
        const base = rb.cat.buildings[u.b], owned = rb.owned[u.b] ?? 0;
        state.inFlight.units.push({ b: u.b, n: u.n });
        save(true);
        const d = send({ type: "BuyBuilding", building: u.b, amount: u.n, region: region() });
        const bw0 = hr();
        let rAck = null, step = 0, last = rb.money;
        const rdAck = (f) => {
          const r = readPool(f);
          if (!r)
            return r;
          if (!rAck && r.mutTick > rb.mutTick)
            rAck = r;
          step = Math.max(step, last - r.money);
          last = r.money;
          return r;
        };
        const r1 = await waitConfirm((r) => (r.pool[u.b] ?? 0) >= (rb.pool[u.b] ?? 0) + u.n, d, rdAck, cfg.timeoutMs + Math.ceil((u.n * u.build + rb.queue.build) * 1500));
        buildWait += hr() - bw0;
        if (!r1) {
          const got = Math.max(0, (readPool(true)?.pool[u.b] ?? 0) - (rb.pool[u.b] ?? 0));
          if (got > 0) {
            accountBuild(u, got, owned, base);
            built.push({ u, got, base });
          }
          holding(u.b, u.n);
          (state.stats.late ||= {})[u.b] = (state.stats.late[u.b] ?? 0) + (u.n - got);
          (state.stats.holdAt ||= {})[u.b] = Date.now();
          state.inFlight.units = state.inFlight.units.filter((x) => x.b !== u.b);
          save(true);
          halted = `build of ${u.n} ${u.name} not confirmed (${got} appeared)`;
          break;
        }
        const rtt = core.lastRtt();
        const gross = accountBuild(u, u.n, owned, base);
        built.push({ u, got: u.n, base });
        holding(u.b, u.n);
        state.inFlight.units = state.inFlight.units.filter((x) => x.b !== u.b);
        save();
        const rEnd = rdAck(true);
        const atAck = rAck ? rb.money - rAck.money : 0, allow = Math.max(500, gross * 0.05, Math.max(0, state.hist.slopes.money ?? 0) * ((rtt ?? 500) + 2000) / 3600000);
        const paid = Math.abs(atAck - gross) <= allow ? atAck : step, charged = atAck > 0 || step > 0;
        if (!charged)
          console.warn(`[cdFarm] ${u.name}: the charge did not show in the cash; price check skipped`);
        const cdGot = Math.max(r1.cd, rEnd?.cd ?? 0) - rb.cd;
        const bad = charged && Math.abs(paid - gross) > allow ? `paid $${fmt(paid / 100)}, catalog says $${fmt(gross / 100)}` : cdGot <= 0 ? "no Construction Data came with the build" : "";
        if (!bad)
          mismatch[u.b] = 0;
        else if ((mismatch[u.b] = (mismatch[u.b] ?? 0) + 1) >= 2) {
          mismatch[u.b] = 0;
          strike(u.b, u.name, bad);
        } else
          core.ledger.add("CD", "info", `Auto: ${u.name}: ${bad}; checking once more`);
      }
      state.inFlight = { action: "demolish", units: [], at: Date.now() };
      save(true);
      if (built.length) {
        state.phase = "demolishing";
        await pause("step");
      }
      for (const x of shuffle(built)) {
        const cdNow = readPool(true)?.cd ?? 0;
        const rushN = Math.min(x.u.rush ?? 0, x.got, Math.floor(cdNow / Math.max(1, x.u.rushEach)));
        const q = x.got > rushN ? await demolishUnits(x.u.b, x.got - rushN, "DemolishBuilding") : { ok: true, rtt: 0 };
        const r = rushN ? await demolishUnits(x.u.b, rushN, "DemolishNow") : { ok: true, rtt: 0 };
        if (!q.ok || !r.ok)
          throw new Error(`demolish of ${x.got} ${x.u.name} not confirmed`);
        rttSum += q.rtt + r.rtt;
        holding(x.u.b, -x.got);
        save();
        const refund = Math.floor(x.base.cost / 2) * x.got;
        state.stats.refunded += refund / 100;
        state.stats.byType[x.u.b].refunded += refund / 100;
        state.hist.cum.net -= refund;
        if (rushN) {
          const spent = rushN * x.u.rushEach;
          state.stats.rushCd = (state.stats.rushCd ?? 0) + spent;
          state.hist.cum.farmCd -= spent;
        }
      }
      state.inFlight = null;
      if (halted && halted !== "stopped") {
        state.phase = "waiting: " + halted;
        core.ledger.add("CD", "info", "Auto: " + halted);
      }
      if (halted) {
        await pause("poll");
        await reconcileAuto(null);
      }
      if (!built.length)
        await pause("poll");
      if (built.length) {
        state.stats.cycles++;
        sample();
        const wall = hr() - t0;
        core.measure.get("cycle").add(wall);
        core.measure.get("overhead").add(Math.max(0, wall - acc.wait - rttSum - buildWait));
        const r2 = readPool();
        state.stats.last = `#${state.stats.cycles} | ${built.map((x) => x.got + " " + x.u.name).join(" + ")} | CD ${fmt(r2?.cd ?? 0)} (+${fmt(state.stats.built)}) | $${fmt((r2?.money ?? 0) / 100)} | $/CD ${perCd()}`;
        console.log("[cdFarm] " + state.stats.last);
        if (state.stats.cycles === 1 || state.stats.cycles % 10 === 0)
          core.ledger.add("CD", "action", state.stats.last);
        if (recovering)
          recovering--;
      }
      save();
      state.phase = "running";
      await pause("cycle");
      return "ok";
    }
    async function runLoop() {
      let reconnects = 0;
      while (state.running && state.stats.cycles < cfg.cycles) {
        try {
          const res = isAuto() ? await autoCycle() : await cycle();
          if (res === "stop")
            break;
          if (res === "wait") {
            save();
            await pause("poll");
            continue;
          }
          reconnects = 0;
        } catch (e) {
          if (e instanceof ConnError && reconnects < cfg.maxReconnects) {
            reconnects++;
            state.phase = `reconnecting (${reconnects}/${cfg.maxReconnects})`;
            console.warn(`[cdFarm] ${e.message}; ${state.phase}`);
            save();
            if (await waitForSocket()) {
              try {
                await reconcile();
              } catch (e2) {
                console.warn("[cdFarm] cleanup failed:", e2.message);
              }
            }
            continue;
          }
          state.stopReason = "error: " + e.message;
          break;
        }
      }
    }
    return {
      getPacer,
      setPacer: (p) => {
        pacer = p;
      },
      pause,
      demolish,
      reconcile,
      reconcileAuto,
      evaluateAuto,
      runLoop,
      owedCap,
      canHold,
      holdOthers,
      releaseOthers,
      resetRunVars() {
        strikes = 0;
        recovering = 0;
        dryCycles = 0;
        waitSince = 0;
        for (const k of Object.keys(mismatch))
          delete mismatch[k];
        segStart = Date.now();
      },
      finishRun(began, wasAuto) {
        cooldownUntil = Date.now() + IDLE_COOLDOWN_MS;
        if (began && !wasAuto) {
          state.hist.cum.net += Math.round(netSpend() * 100);
          state.hist.cum.farmCd += state.stats.built;
        }
        if (wasAuto) {
          if (/^error/.test(state.stopReason)) {
            errStreak++;
            cooldownUntil = Date.now() + Math.min(1800000, ERR_COOLDOWN_MS * 2 ** (errStreak - 1));
            if (errStreak >= 3)
              core.ledger.add("CD", "fail", "Auto: 3 errors in a row; it retries after the cooldown");
          } else if (state.stats.cycles > 0)
            errStreak = 0;
        }
      },
      get graceMs() {
        return graceMs;
      },
      setGraceMs: (ms) => {
        graceMs = ms;
      },
      setWaitMaxMs: (ms) => {
        waitMaxMs = ms;
      },
      get bootAt() {
        return bootAt;
      },
      get cooldownUntil() {
        return cooldownUntil;
      },
      skipWaits: () => {
        bootAt = 0;
        cooldownUntil = 0;
      }
    };
  }

  // src/features/cd-farm/ui.js
  function createCdFarmUi({ core, W, ctx, actions }) {
    const { BUILDINGS, cfg, state, isAuto, bld, unitRefund, perCd, save, campCost, read, rates, etaText } = ctx;
    const { start, resume, stop, reset, exportCfg, importCfg, resetCfg } = actions;
    const UI_KEY = "cdFarm.ui";
    const ui = (() => {
      try {
        return { open: false, x: null, y: null, ...JSON.parse(localStorage.getItem(UI_KEY) || "{}") };
      } catch {
        return { open: false, x: null, y: null };
      }
    })();
    const saveUi = () => {
      try {
        localStorage.setItem(UI_KEY, JSON.stringify(ui));
      } catch {}
    };
    const ICON = '<svg class="nav-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="6" height="6" rx="1" fill="currentColor"></rect><rect x="11" y="11" width="6" height="6" rx="1"></rect><rect x="7" y="3" width="6" height="6" rx="1" style="stroke:var(--nav-accent)"></rect></svg>';
    const h = core.h;
    const K = core.ui;
    const fmt = K.fmt;
    const short = K.short;
    let P = null, chrome = null, timer = null, discardUntil = 0, settingsDirty = true, resizeRaf = 0;
    const setText = K.setText ?? ((el, t) => {
      if (el.textContent !== t)
        el.textContent = t;
    });
    const setClass = K.setClass ?? ((el, c) => {
      if (el.className !== c)
        el.className = c;
    });
    const setHidden = K.setHidden ?? ((el, v) => {
      const b = !!v;
      if (el.hidden !== b)
        el.hidden = b;
    });
    const setProp = (el, k, v) => {
      if (el[k] !== v)
        el[k] = v;
    };
    const refs = {};
    function tone() {
      if (state.running)
        return /waiting|reconnect/.test(state.phase) ? "wait" : "run";
      if (state.resumable || /^error/.test(state.stopReason))
        return "err";
      return "";
    }
    const stateText = () => state.running ? state.phase + (state.stats.by ? ` · ${state.stats.by}` : "") : state.resumable ? "Interrupted — resume available" : isAuto() && cfg.autoStart && state.idleNote ? "Auto: " + state.idleNote : state.stopReason || "Idle";
    const MODES = [
      { id: "floor", label: "Keep a floor", desc: "Spends money above the floor. At the floor it waits for income, then keeps going." },
      { id: "income", label: "Income only", desc: "Spends only money earned after you press Start. What you have at Start (or the floor, if higher) is kept." },
      { id: "reserve", label: "Spend down", desc: "Spends money above the floor once, then stops." }
    ];
    const FIELDS = {
      minMoney: { kind: "money", label: "Money floor" },
      autoFloor: { kind: "money", label: "Extra money floor", min: 0 },
      targetCd: { kind: "count", label: "Target CD", optional: true, empty: "No target" },
      batch: { kind: "count", label: "Buildings per cycle", min: 1, max: 100 },
      reserveAcres: { kind: "count", label: "Spare acres", min: 0 },
      maxSpendPerMin: { kind: "money", label: "Max spend per minute", optional: true, empty: "No limit" }
    };
    const FLOOR_CHIPS = [50000, 1e5, 250000, 1e6];
    const TARGET_STEPS = [1000, 2000, 5000, 1e4, 20000, 50000, 1e5, 200000, 500000, 1e6];
    const PACE_DESC = { thrifty: "Cheapest CD, small batches, slow.", balanced: "Bigger batches while the time saved is worth the cash.", fast: "As fast as cash and free acres allow." };
    const LAND_OFF = "Never buys acres. Logs what more land would save.";
    const LAND_PLAN = "Buys an acre only while acres limit the batch, the CD it saves is worth more than the acre, the price is under Autopilot's land price limit, and the cash floor holds.";
    const AUTO_BLD = "Picks the cheapest CD source every cycle from what is unlocked, in surplus and affordable. Never buys materials.";
    const AMOUNTS = ["minMoney", "autoFloor", "targetCd", "batch", "reserveAcres", "maxSpendPerMin"];
    const FLOOR_ITEMS = FLOOR_CHIPS.map((v) => [v, "$" + short(v)]);
    const targetItems = (r) => [...TARGET_STEPS.filter((v) => v > r.cd).slice(0, 5).map((v) => [v, short(v)]), [Infinity, "None"]];
    let confirmUntil = 0;
    function parseField(key, text) {
      const f = FIELDS[key];
      const s = text.trim();
      if (s === "")
        return f.optional ? { v: Infinity } : { err: "Required." };
      const v = K.parseAmount(s);
      if (v == null)
        return { err: f.kind === "money" ? "Use an amount like 100k, 1.5m or 100,000." : "Use a number like 20k or 20,000." };
      if (f.min != null && v < f.min)
        return { err: `Must be at least ${fmt(f.min)}.` };
      if (f.max != null && v > f.max)
        return { err: `Must be at most ${fmt(f.max)}.` };
      return { v };
    }
    function setCfg(key, v) {
      cfg[key] = v;
      confirmUntil = 0;
      settingsDirty = true;
      save();
      render();
    }
    function amountOf(key, extra = []) {
      const f = FIELDS[key];
      return K.amountField({
        label: f.label,
        prefix: f.kind === "money" ? "$" : "",
        placeholder: f.empty || "",
        extra,
        parse: (t) => {
          const p = parseField(key, t);
          if (p.err)
            confirmUntil = 0;
          return p;
        },
        format: (v) => Number.isFinite(v) ? fmt(v) : "",
        get: () => cfg[key],
        set: (v) => setCfg(key, v),
        def: DEFAULTS[key],
        redraw: render
      });
    }
    const plannedFloor = (r) => r.moneyFloor;
    const netPerCd = (r) => (campCost(r.ownedCamps, cfg.batch) - cfg.batch * unitRefund()) / cfg.batch;
    function checkPlan(r) {
      const out = [];
      const floor = plannedFloor(r);
      if (Number.isFinite(cfg.targetCd) && cfg.targetCd <= r.cd) {
        out.push({ field: "targetCd", level: "error", text: `You already have ${fmt(r.cd)} CD. Pick a higher target.` });
      }
      const usable = Math.max(0, r.freeAcres - cfg.reserveAcres);
      const want = cfg.fullBatch ? cfg.batch : 1;
      if (usable < want) {
        out.push({ field: "land", level: "error", text: usable === 0 ? `No free acres beyond the ${cfg.reserveAcres} spare (${r.freeAcres} free). Buy land or lower Spare acres in Advanced.` : `A full batch needs ${cfg.batch} free acres beyond the ${cfg.reserveAcres} spare; you have ${usable}. Buy ${cfg.batch - usable} acres, lower Spare acres, or turn off Full batches.` });
      }
      const batchCost = campCost(r.ownedCamps, want);
      const room = r.money - floor;
      if (cfg.budget === "reserve" && room < batchCost) {
        out.push({ field: "minMoney", level: "error", text: `Only $${fmt(Math.max(0, room))} above the floor, and a batch costs $${fmt(batchCost)}. Spend down would stop right away.` });
      } else if (cfg.budget === "floor" && room < batchCost) {
        out.push({ field: "minMoney", level: "warn", text: `It will wait until you earn $${fmt(batchCost - room)} more before the first batch.` });
      } else if (cfg.budget === "income" && floor > r.money) {
        out.push({ field: "minMoney", level: "warn", text: `Money is below this floor; it will wait until money passes $${fmt(floor)}.` });
      }
      if (cfg.budget !== "income" && floor < r.money * 0.1) {
        out.push({ field: "minMoney", level: "warn", text: `Low floor: up to $${fmt(r.money - floor)} of your $${fmt(r.money)} can be spent.` });
      }
      if (floor < cfg.minMoney)
        out.push({ field: "minMoney", level: "warn", text: `The default floor is capped at half your cash: $${fmt(floor)}. Set a floor to use your own.` });
      return out;
    }
    function planText(r) {
      const floor = plannedFloor(r);
      const per = netPerCd(r);
      const camps = `${cfg.fullBatch ? "exactly" : "up to"} ${cfg.batch} ${bld().plural}`;
      const parts = [cfg.budget === "income" ? `Builds ${camps} at a time from new income only, keeping $${fmt(floor)}.` : `Builds ${camps} at a time while money is above $${fmt(floor)}.`];
      if (cfg.budget === "reserve")
        parts.push(`Stops at the floor, about ${fmt(Math.max(0, Math.floor((r.money - floor) / per)))} CD from current cash.`);
      else
        parts.push("At the floor it waits for income.");
      if (Number.isFinite(cfg.targetCd) && cfg.targetCd > r.cd) {
        const left = cfg.targetCd - r.cd;
        parts.push(`Stops at ${fmt(cfg.targetCd)} CD: ${fmt(left)} more, about $${short(left * per)} net.`);
      } else if (!Number.isFinite(cfg.targetCd))
        parts.push("No target: runs until you stop it.");
      return parts.join(" ");
    }
    const REGIONS = [{ id: "auto", label: "Auto" }, ...core.REGION_NAMES.map((label, id) => ({ id, label }))];
    function autoRows() {
      const ev = state.lastEval, c = ev?.c, m = core.measure.snapshot();
      const rows = [["Mode", `Auto · ${cap(cfg.pace)}${cfg.autoStart ? "" : " · off"}`]];
      rows.push(["Why", cap(state.running ? state.phase : state.idleNote || (ev?.idle ? ev.reason : "") || state.stopReason || "idle")]);
      if (ev?.need != null && c)
        rows.push(["Need", `${fmt(c.cd)} of ${fmt(ev.need)} CD${ev.next ? " (" + ev.next.name + ")" : ""}`]);
      if (ev?.plan?.units?.length)
        rows.push(["Next cycle", `${unitsText(ev.plan.units)} · ${fmt(ev.plan.cdTotal)} CD · $${fmt(ev.plan.netCents / 100)} net`]);
      if (c)
        rows.push(["Free acres", `${c.freeAcres} of ${c.acresOwned} (${cfg.reserveAcres} spare)${c.region ? " · " + REGIONS[c.region + 1].label : ""}`]);
      if (ev?.floorC != null)
        rows.push(["Floor", `$${fmt(ev.floorC / 100)}`]);
      rows.push(["Cycles", `${fmt(state.stats.cycles)}${state.stats.built ? ` · +${fmt(state.stats.built)} CD` : ""}`], ["Net cost", state.stats.built ? `$${perCd()} / CD` : "—"]);
      const rtt = m.rtt;
      rows.push(["Measured", rtt?.n ? `round trip ${Math.round(rtt.median)} ms (n=${rtt.n}) · cycle ${ev?.t ? ev.t.T.toFixed(1) : "—"} s · income $${fmt(Math.round((ev?.income ?? 0) / 100))}/h` : "collecting samples…"]);
      if (ev?.land?.note)
        rows.push(["Land", ev.land.note]);
      return rows;
    }
    function autoPlanText() {
      const ev = state.lastEval;
      const head = `Auto (${cap(cfg.pace)}): picks the cheapest CD source each cycle from what is unlocked, in surplus and affordable.`;
      if (!ev)
        return head;
      if (ev.idle)
        return `${head} Waiting: ${ev.reason}.`;
      if (ev.plan?.units.length)
        return `${head} Next: ${unitsText(ev.plan.units)} for $${fmt(ev.plan.netCents / 100)} net.`;
      return `${head} Waiting: ${ev.plan?.wait?.reason ?? "nothing to build"}.`;
    }
    function onMain() {
      if (state.running)
        return stop();
      const arm = () => {
        if (cfg.building === "auto" && !cfg.autoStart) {
          cfg.autoStart = true;
          save();
        }
      };
      if (state.resumable) {
        arm();
        return resume();
      }
      if (Date.now() < confirmUntil) {
        confirmUntil = 0;
        arm();
        return start();
      }
      confirmUntil = Date.now() + 6000;
      render();
      setTimeout(render, 6100);
    }
    function onAlt() {
      if (Date.now() < confirmUntil) {
        confirmUntil = 0;
        return render();
      }
      if (state.running || state.active)
        return;
      if (Date.now() < discardUntil) {
        discardUntil = 0;
        reset();
        refs.main?.focus();
        return;
      }
      discardUntil = Date.now() + 4000;
      render();
      setTimeout(render, 4100);
    }
    function buildPanel() {
      refs.badge = h("span", { class: "idc-badge" });
      refs.hero = K.hero("Construction Data");
      refs.rows = K.rowList();
      refs.state = K.stateLine();
      const status = [refs.hero.el, refs.rows.el, refs.state.el];
      refs.budget = K.segField("Budget", MODES, { get: () => cfg.budget, set: (id) => setCfg("budget", id), def: DEFAULTS.budget, describe: (v) => MODES.find((m) => m.id === v)?.desc || "" });
      refs.building = K.segField("Building", [{ id: "auto", label: "Auto" }, { id: "cheapest", label: "Cheaper" }, ...BUILDINGS.map((b) => ({ id: b.id, label: b.name }))], { get: () => cfg.building, set: (id) => setCfg("building", id), def: DEFAULTS.building });
      refs.region = K.segField("Region", REGIONS, { get: () => cfg.region, set: (id) => setCfg("region", id), def: DEFAULTS.region, describe: (v) => v === "auto" ? "The region you hold with the most free acres; Heartland on a tie. Auto buys land only in Heartland." : "" });
      refs.solo = K.toggleField("Run without Autopilot", "With Autopilot and Core plan off and no Target CD, farms CD for the cheapest tech you can research next.", { get: () => cfg.solo, set: (v) => {
        cfg.solo = v;
        save();
        render();
      }, def: DEFAULTS.solo });
      refs.pace = K.segField("Pace", [{ id: "thrifty", label: "Thrifty" }, { id: "balanced", label: "Balanced" }, { id: "fast", label: "Fast" }], { get: () => cfg.pace, set: (id) => setCfg("pace", id), def: DEFAULTS.pace, describe: (v) => PACE_DESC[v] || "" });
      refs.land = K.segField("Buy land", [{ id: "off", label: "Off" }, { id: "plan", label: "Within the plan" }], { get: () => cfg.land === "off" ? "off" : "plan", set: (id) => setCfg("land", id), def: DEFAULTS.land, describe: (v) => v === "off" ? LAND_OFF : LAND_PLAN });
      refs.floorPicks = K.quickPicks((v) => setCfg("minMoney", v));
      refs.targetPicks = K.quickPicks((v) => setCfg("targetCd", v));
      refs.autoFloor = amountOf("autoFloor");
      refs.minMoney = amountOf("minMoney", [refs.floorPicks.el]);
      refs.targetCd = amountOf("targetCd", [refs.targetPicks.el]);
      refs.batch = amountOf("batch");
      refs.reserveAcres = amountOf("reserveAcres");
      refs.maxSpendPerMin = amountOf("maxSpendPerMin");
      refs.autoOn = K.toggleField("Run by itself", "Starts whenever Autopilot needs CD. Pressing Stop turns it off.", { get: () => cfg.autoStart, set: (v) => {
        cfg.autoStart = v;
        save();
        render();
      }, def: DEFAULTS.autoStart });
      refs.auto = K.toggleField("Resume after reload", "Continues an interrupted run when the page loads again.", { get: () => cfg.autoResume, set: (v) => {
        cfg.autoResume = v;
        save();
        render();
      }, def: DEFAULTS.autoResume });
      refs.full = K.toggleField("Full batches only", "", { get: () => cfg.fullBatch, set: (v) => setCfg("fullBatch", v), def: DEFAULTS.fullBatch });
      refs.landMsg = h("div", { class: "idc-msg", hidden: true });
      refs.dryRunSwitch = K.toggleField("Dry run", "Auto works out what it would build and writes it to the log, but sends nothing. Off: runs Live.", { get: () => !!ui.dryRunSwitch, set: (v) => {
        ui.dryRunSwitch = v;
        saveUi();
        if (!state.running && !state.active) {
          cfg.dryRun = v;
          save();
        }
        render();
      }, def: false });
      refs.grpAuto = K.group("Auto", refs.autoOn.el, refs.solo.el, refs.pace.el, refs.land.el, refs.autoFloor.el);
      refs.grpBudget = K.group("Budget", refs.budget.el, refs.minMoney.el);
      refs.grpBatches = K.group("Batches", refs.full.el, refs.landMsg);
      const settings = K.settingsTab({
        lockText: "Stop the farm to change settings.",
        tail: [K.group("Experimental", refs.dryRunSwitch.el)],
        groups: [K.group("Building", refs.building.el), refs.grpAuto, refs.grpBudget, K.group("Goal", refs.targetCd.el), refs.grpBatches],
        advanced: K.disclosure("Advanced", [K.group(null, refs.region.el, h("div", { class: "idc-two" }, refs.batch.el, refs.reserveAcres.el), refs.maxSpendPerMin.el, refs.auto.el)], { open: !!ui.advOpen, onToggle: (o) => {
          ui.advOpen = o;
          saveUi();
        } }),
        backup: { onExport: () => core.exportFile(), onImport: () => core.importFile(), onReset: () => K.resetSettings("CD Farm", { snapshot: exportCfg, reset: resetCfg, restore: importCfg }) }
      });
      refs.settings = settings;
      const logt = K.logTab({});
      refs.logv = logt.logv;
      refs.pilot = K.banner(null);
      refs.main = h("button", { class: "primary", onclick: onMain });
      refs.alt = h("button", { onclick: onAlt });
      const foot = K.footer({ top: [refs.pilot.el], main: refs.main, alt: refs.alt });
      refs.plan = foot.plan;
      P = K.createPanel({
        id: "cd",
        title: "CD Farm",
        cls: "cdf-panel",
        state: ui,
        save: saveUi,
        headExtra: [refs.badge],
        foot: foot.el,
        tabs: [{ id: "status", label: "Status", content: status }, { id: "settings", label: "Settings", content: settings.content }, { id: "log", label: "Log", content: logt.content }],
        onClose: () => panel(false),
        onTab: () => timer?.trigger ? timer.trigger() : render(),
        onMin: () => timer?.trigger?.(),
        opener: () => chrome?.opener,
        defaultPlace: () => ({ right: 20 })
      });
      settingsDirty = true;
    }
    function countChangedCfg() {
      let n = 0;
      for (const k of ["building", "budget", "pace", "land", "fullBatch", "autoResume", "autoStart", "solo", "region", ...AMOUNTS]) {
        if (!Object.is(cfg[k], DEFAULTS[k]))
          n++;
      }
      return n;
    }
    function renderForm(r) {
      const busy = state.running || state.active;
      const auto = isAuto();
      const tab = ui.tab || "status";
      const issues = r && !busy && !auto ? checkPlan(r) : [];
      if (tab === "settings" || settingsDirty) {
        settingsDirty = false;
        refs.settings.sync(busy);
        setProp(refs.dryRunSwitch.input, "disabled", busy);
        setHidden(refs.grpAuto, !auto);
        setHidden(refs.grpBudget, auto);
        setHidden(refs.grpBatches, auto);
        setHidden(refs.maxSpendPerMin.el, auto);
        const bldText = auto ? AUTO_BLD : r ? `${bld().name}: $${fmt(bld().base)} base, 1 CD and 1 acre each. You own ${r.ownedCamps}, so the next one costs $${fmt(campCost(r.ownedCamps, 1))} and each one you own adds $${fmt(bld().base / 20)}. Pick the one you own fewer of.` : undefined;
        let changed = 0;
        const count = (m) => {
          if (m)
            changed++;
        };
        count(refs.building.sync(bldText));
        count(refs.budget.sync());
        count(refs.pace.sync());
        count(refs.land.sync());
        count(refs.full.sync());
        count(refs.auto.sync());
        count(refs.autoOn.sync());
        count(refs.solo.sync());
        count(refs.region.sync());
        refs.floorPicks.sync(FLOOR_ITEMS, cfg.minMoney);
        if (r)
          refs.targetPicks.sync(targetItems(r), cfg.targetCd);
        const issueFor = (key) => issues.find((i) => i.field === key);
        for (const key of AMOUNTS)
          count(refs[key].sync(issueFor(key)));
        K.setMsg(refs.landMsg, issueFor("land"));
        setText(refs.full.small, cfg.fullBatch ? `Always ${cfg.batch} ${bld().plural} per cycle; waits instead of building fewer.` : `Builds fewer than ${cfg.batch} when money or land is short.`);
        P.setTabBadge("settings", changed ? changed + " setting" + (changed > 1 ? "s" : "") + " changed from the defaults" : "");
      } else {
        const changed = countChangedCfg();
        P.setTabBadge("settings", changed ? changed + " setting" + (changed > 1 ? "s" : "") + " changed from the defaults" : "");
      }
      const blocking = AMOUNTS.some((k) => refs[k].error) || issues.some((i) => i.level === "error");
      const confirming = !busy && !state.resumable && !blocking && Date.now() < confirmUntil;
      const pilot = W.earlyGame;
      refs.pilot.set(!busy && pilot?.busy ? "Autopilot is running live. Starting pauses it after its current step; it goes on when the farm stops." : "");
      refs.plan.set(blocking ? "Fix the settings marked in red to start." : auto ? autoPlanText() : r ? planText(r) : "", { hidden: busy || state.resumable || !r, hot: confirming, bad: blocking });
      setText(refs.main, state.running ? "Stop" : state.resumable ? "Resume" : confirming ? "Confirm start" : "Start");
      setProp(refs.main, "disabled", !state.running && (state.active || !r || !state.resumable && blocking));
      setHidden(refs.alt, !confirming && (state.running || !(state.resumable || state.stats.cycles)));
      const arming = !confirming && Date.now() < discardUntil;
      setText(refs.alt, confirming ? "Cancel" : arming ? "Click again to confirm" : state.resumable ? "Discard run" : "Clear stats");
      if (refs.alt.classList.contains("danger") !== (!confirming && (state.resumable || arming)))
        refs.alt.classList.toggle("danger", !confirming && (state.resumable || arming));
      if (refs.alt.classList.contains("armed") !== arming)
        refs.alt.classList.toggle("armed", arming);
    }
    const onResize = () => {
      if (!resizeRaf && P?.el.isConnected)
        resizeRaf = requestAnimationFrame(() => {
          resizeRaf = 0;
          P?.place();
        });
    };
    function renderPanel(r, rt) {
      const t = tone();
      setText(refs.badge, isAuto() ? "Auto" : bld().name);
      setClass(refs.badge, "idc-badge" + (state.running ? " live" : ""));
      if ((ui.tab || "status") === "status") {
        if (!r) {
          refs.hero.set("—", "", 0);
          refs.rows.set([]);
          refs.state.set(t, "Waiting for the game to load…");
        } else {
          const hasTarget = Number.isFinite(cfg.targetCd);
          refs.hero.set(fmt(r.cd), hasTarget ? `of ${fmt(cfg.targetCd)}` : state.stats.built ? `+${fmt(state.stats.built)} farmed` : "no target", hasTarget ? Math.min(100, r.cd / cfg.targetCd * 100) : 0);
          refs.rows.set(isAuto() ? autoRows() : [
            ["Money", `$${fmt(r.money)}`],
            ["Floor", `$${fmt(r.moneyFloor)}`],
            ["Next batch", r.nextBatch ? `${r.nextBatch} ${bld().plural} · $${fmt(r.nextBatchCost)}` : "none affordable"],
            ["Free acres", `${r.freeAcres} of ${r.acresOwned} (${cfg.reserveAcres} spare)`],
            ["Cycles", `${fmt(state.stats.cycles)}${state.stats.built ? ` · +${fmt(state.stats.built)} CD` : ""}`],
            ["Net cost", state.stats.built ? `$${perCd()} / CD` : "—"],
            ["Rate", rt.cdh15 ?? rt.cdhAll ? `${fmtRate(fmt, rt.cdh15 ?? rt.cdhAll)} CD/h` : "—"],
            [`ETA ${fmt(rt.target)}`, etaText(rt)]
          ]);
          refs.state.set(t, cap(stateText()));
        }
      }
      renderForm(r);
      K.syncLog(P, ui, refs.logv);
    }
    function render() {
      const open = !!P?.el.isConnected, expanded = open && !ui.min;
      const r = read();
      const rt = expanded || state.running ? rates(r) : null;
      const t = tone();
      chrome?.setPill(!state.running ? "Paused" : t === "wait" ? "Waiting" : rt?.etaH != null && !rt.capped ? fmtH(rt.etaH) : "On", t, !state.running && !state.resumable);
      chrome?.setChip(r ? `${fmt(r.cd)} CD` : "CD Farm", t, `CD Farm · ${cap(stateText())}`);
      chrome?.setOpen(open);
      if (open)
        K.setTone(P.dot, t);
      if (expanded)
        renderPanel(r, rt);
    }
    function panel(show = true, opts = {}) {
      if (show) {
        if (!P)
          buildPanel();
        P.mount(opts);
      } else
        P?.unmount();
      ui.open = !!show;
      saveUi();
      if (timer?.trigger)
        timer.trigger();
      else
        render();
    }
    function mountUi() {
      chrome = K.createChrome({
        label: "CD Farm",
        navTitle: "Build and demolish Lumber Camps or Farms for Construction Data",
        icon: ICON,
        navClass: "cdf-tab",
        chipClass: "cdf-chip",
        onToggle: () => K.togglePanel(P, ui, panel),
        chipInsert: (tools, el) => tools.insertBefore(el, tools.querySelector(".tip-anchor") || null)
      });
      if (!ui.dryRunSwitch && !state.running && !state.active)
        cfg.dryRun = false;
      chrome.mount();
      timer = K.uiLoop ? K.uiLoop(render, { activeMs: 1000, idleMs: 4000, isActive: () => !!P?.el.isConnected && !ui.min }) : { t: setInterval(render, 1000), stop() {
        clearInterval(this.t);
      } };
      if (ui.open)
        panel(true);
      else
        render();
      addEventListener("resize", onResize);
    }
    function unmountUi() {
      timer?.stop?.();
      timer = null;
      if (resizeRaf) {
        cancelAnimationFrame(resizeRaf);
        resizeRaf = 0;
      }
      P?.unmount();
      chrome?.unmount();
      P = chrome = null;
      removeEventListener("resize", onResize);
    }
    return { render, panel, mountUi, unmountUi };
  }

  // src/features/cd-farm/index.js
  var STOPPED_EARLY = "stopped before the first cycle";
  function createCdFarm(core) {
    const W = typeof window !== "undefined" ? window : globalThis;
    if (!core)
      throw new Error("the shared core did not load");
    const HAS_DOM = typeof document !== "undefined" && !!document.body;
    const KEY = "cdFarm.v1";
    if (W.cdFarm) {
      if (W.cdFarm._unload)
        W.cdFarm._unload();
      else {
        W.cdFarm.stop();
        W.cdFarm.panel(false);
      }
    }
    const ctx = createCdFarmState({ core, KEY });
    const { BUILDINGS, isBuilding, cfg, state, isAuto, farmId, bld, pickRegionNow, cheaperId, save, flushSave, load, read, mustRead, readPool, sample, rates, status } = ctx;
    const fmt = core.ui.fmt;
    const cyc = createCdFarmCycle({ core, W, ctx });
    let ui = null;
    let ctlTimer = null;
    const render = () => ui?.render();
    function setIdle(note) {
      if (note !== state.idleNote) {
        state.idleNote = note;
        render();
      }
    }
    async function controllerTick() {
      if (state.unloaded || state.running || state.active || cfg.building !== "auto" || !cfg.autoStart) {
        if (!state.running && !state.active)
          setIdle("");
        return;
      }
      if (Date.now() < cyc.bootAt)
        return;
      if (state.resumable) {
        if (ctx.runBuilding() === "auto")
          resume();
        return;
      }
      if (Date.now() < cyc.cooldownUntil)
        return;
      let ev;
      try {
        ev = cyc.evaluateAuto();
      } catch (e) {
        setIdle("error: " + e.message);
        return;
      }
      state.lastEval = ev;
      if (ev.idle)
        return setIdle(ev.reason);
      if ((ev.plan.wait || !ev.plan.units.length) && !(ev.land?.buy > 0))
        return setIdle(ev.plan.wait?.reason ?? "nothing to build right now");
      setIdle("");
      start({ by: "Auto" });
    }
    async function start(opts = {}) {
      if (state.running)
        return console.warn("[cdFarm] already running");
      if (state.active)
        return console.warn("[cdFarm] previous run is still finishing its step; try again in a moment");
      const { resume: resumeFlag, runOnly, by, ...rest } = opts;
      const isResume = !!resumeFlag;
      let r = read();
      if (!r)
        return console.error("[cdFarm] game state not found");
      const miss = core.missingFields(core.walk(true).st, ["groups", "items"]);
      if (miss.length)
        return console.error("[cdFarm] the game state no longer has " + miss.join(", ") + ": refusing to run (did the game update?)");
      if (rest.building != null && !isBuilding(rest.building)) {
        return console.error(`[cdFarm] building must be 'auto', 'cheapest' or one of: ${BUILDINGS.map((b) => `${b.id} (${b.name})`).join(", ")}`);
      }
      if (rest.region != null && rest.region !== "auto" && ![0, 1, 2, 3].includes(rest.region))
        return console.error("[cdFarm] region must be 'auto' or 0-3");
      if (runOnly && !state.restoreCfg)
        state.restoreCfg = { ...cfg };
      if (!isResume) {
        cfg.cycles = Infinity;
        cfg.maxSpend = Infinity;
      }
      Object.assign(cfg, rest);
      const scaleFloor = !("minMoney" in rest) && cfg.minMoney === DEFAULTS.minMoney;
      state.active = true;
      state.running = true;
      state.stopReason = "";
      state.phase = cyc.canHold() ? "waiting for Autopilot to finish its step" : isResume ? "resuming" : "running";
      let began = false;
      try {
        if (cyc.canHold()) {
          await cyc.holdOthers("CD Farm");
          r = mustRead();
        }
        if (!state.running)
          throw new Error(STOPPED_EARLY);
        state.phase = isResume ? "resuming" : "running";
        cyc.getPacer().resetBreaker();
        cyc.getPacer().clearTrips();
        if (!isResume) {
          if (state.resumable) {
            await cyc.reconcile();
            r = mustRead();
          }
          const building = cfg.building === "cheapest" ? cheaperId() : cfg.building, reg = pickRegionNow();
          state.stats = freshStats();
          state.stats.building = building;
          state.stats.region = reg;
          state.stats.scaleFloor = scaleFloor;
          r = mustRead();
          Object.assign(state.stats, { cdStart: r.cd, moneyStart: r.money, startedAt: Date.now(), baselinePool: r.unassignedCamps, by: by || "" });
          state.stats.baseline = { ...readPool()?.pool ?? {} };
          cyc.resetRunVars();
          sample();
        } else {
          cyc.resetRunVars();
        }
        state.resumable = false;
        began = true;
        save(true);
        render();
        if (isResume) {
          await cyc.reconcile();
          console.log(`[cdFarm] resumed after ${state.stats.cycles} cycles`);
        } else if (!isAuto() && r.unassignedCamps > 0) {
          if (cfg.existingPool === "demolish") {
            const got = await cyc.demolish(r.unassignedCamps, { count: false });
            state.stats.baselinePool = 0;
            console.log(`[cdFarm] demolished ${r.unassignedCamps} existing unassigned ${bld().plural} (+$${fmt(got)})`);
          } else {
            console.log(`[cdFarm] keeping ${r.unassignedCamps} existing unassigned ${bld().plural} (start({ existingPool: 'demolish' }) to clear them)`);
          }
        }
        const r1 = mustRead();
        console.log(isAuto() ? `[cdFarm] start | Auto (${cfg.pace}) | CD ${fmt(r1.cd)} | $${fmt(r1.money)} | free acres ${r1.freeAcres}` : `[cdFarm] start | CD ${fmt(r1.cd)} | $${fmt(r1.money)} | floor $${fmt(r1.moneyFloor)} | free acres ${r1.freeAcres} | next batch ${r1.nextBatch}`);
        state.phase = "running";
        await cyc.runLoop();
        if (!state.stopReason)
          state.stopReason = state.running ? `finished ${state.stats.cycles} cycles` : "stopped by user";
        if (isAuto() && Object.values(state.stats.holding ?? {}).some((n) => n > 0))
          await core.sleep(cyc.graceMs);
        if (/^error/.test(state.stopReason) || isAuto()) {
          try {
            await cyc.reconcile();
          } catch (e2) {
            console.warn("[cdFarm] cleanup failed:", e2.message);
          }
        }
      } catch (e) {
        state.stopReason = e.message === STOPPED_EARLY ? "stopped by user" : "error: " + e.message;
      } finally {
        const wasAuto = state.stats.building === "auto";
        state.running = false;
        state.active = false;
        state.phase = "idle";
        cyc.finishRun(began, wasAuto);
        if (state.restoreCfg) {
          Object.assign(cfg, state.restoreCfg);
          state.restoreCfg = null;
        }
        cyc.releaseOthers("CD Farm");
      }
      save(true);
      console.log(`[cdFarm] stopped: ${state.stopReason}`);
      core.ledger.add("CD", /^error/.test(state.stopReason) ? "fail" : "info", `stopped: ${state.stopReason} (${state.stats.cycles} cycles, +${state.stats.built} CD)${state.stats.by ? " · " + state.stats.by : ""}`);
      if (/^error/.test(state.stopReason) || !state.stats.by && state.stopReason !== "stopped by user")
        core.notify("CD", "CD Farm stopped", state.stopReason);
      status();
    }
    const resume = (opts = {}) => start({ ...opts, resume: true });
    function stop() {
      if (state.running) {
        console.log("[cdFarm] stopping after current step");
        if ((isAuto() || cfg.building === "auto") && cfg.autoStart) {
          cfg.autoStart = false;
          core.ledger.add("CD", "info", "Auto switched off because you stopped it");
        }
      }
      state.running = false;
      save(true);
    }
    function pauseAuto() {
      if (cfg.building !== "auto" || !cfg.autoStart)
        return false;
      cfg.autoStart = false;
      save(true);
      render();
      core.ledger.add("CD", "info", "Auto switched off (stop all)");
      return true;
    }
    function reset() {
      if (state.running || state.active)
        return console.warn("[cdFarm] stop the run (and let it finish its step) before reset()");
      try {
        localStorage.removeItem(KEY);
      } catch {}
      state.stats = freshStats();
      state.resumable = false;
      state.stopReason = "";
      state.inFlight = null;
      if (state.restoreCfg) {
        Object.assign(cfg, state.restoreCfg);
        state.restoreCfg = null;
      }
      save(true);
      render();
    }
    const saved = load();
    if (saved) {
      Object.assign(cfg, saved.cfg || {});
      state.stats = { ...freshStats(), ...saved.stats || {} };
      state.stopReason = saved.stopReason || "";
      state.restoreCfg = saved.restoreCfg || null;
      if (saved.measure)
        core.measure.restore(saved.measure);
      Object.assign(state.quarantine, saved.quarantine || {});
      if (saved.cfg && !("pace" in saved.cfg)) {
        cfg.building = "auto";
        if (typeof saved.cfg.minMoney === "number" && saved.cfg.minMoney !== DEFAULTS.minMoney)
          cfg.autoFloor = saved.cfg.minMoney;
      }
      for (const k of ["delayMs", "jitterMinMs", "jitterMaxMs"])
        delete cfg[k];
      if (saved.running) {
        state.resumable = true;
        state.stopReason = "interrupted (page reloaded)";
        state.inFlight = saved.inFlight ?? null;
      }
    }
    const RUN_ONLY = ["cycles", "maxSpend"];
    function exportCfg() {
      return { cfg: Object.fromEntries(Object.entries(cfg).filter(([k]) => !RUN_ONLY.includes(k))) };
    }
    function importCfg(o) {
      if (state.running || state.active)
        throw new Error("stop the CD Farm run first");
      const applied = [], skipped = [];
      for (const [k, v] of Object.entries(o?.cfg ?? {})) {
        if (k in cfg && !RUN_ONLY.includes(k) && (k === "building" ? isBuilding(v) : k === "region" ? v === "auto" || [0, 1, 2, 3].includes(v) : typeof v === typeof cfg[k] && !Number.isNaN(v)) && (k !== "pace" || (v in PACE)) && (k !== "land" || v === "off" || v === "plan") && (!["batch", "maxTypes"].includes(k) || v >= 1)) {
          cfg[k] = v;
          applied.push(k);
        } else
          skipped.push(k);
      }
      save(true);
      render();
      return { applied, skipped };
    }
    function resetCfg() {
      if (state.running || state.active)
        throw new Error("stop the CD Farm run first");
      if (state.resumable)
        throw new Error("discard or resume the interrupted CD Farm run first");
      for (const k of Object.keys(DEFAULTS))
        if (!RUN_ONLY.includes(k))
          cfg[k] = DEFAULTS[k];
      save(true);
      render();
    }
    ui = createCdFarmUi({
      core,
      W,
      ctx,
      actions: { start, resume, stop, reset, exportCfg, importCfg, resetCfg }
    });
    const onPageHide = () => flushSave();
    if (HAS_DOM && typeof addEventListener === "function")
      addEventListener("pagehide", onPageHide);
    W.cdFarm = {
      read,
      status,
      start,
      resume,
      stop,
      reset,
      panel: ui.panel,
      rates,
      cfg,
      exportCfg,
      importCfg,
      resetCfg,
      pauseAuto,
      get running() {
        return state.running;
      },
      get active() {
        return state.active;
      },
      get resumable() {
        return state.resumable;
      },
      get farmPool() {
        return Object.values(this.farmUnits).reduce((a, n) => a + n, 0);
      },
      get farmUnits() {
        if (!(state.running || state.active || state.resumable) || ctx.region() !== 0)
          return {};
        const p = readPool();
        if (!p)
          return {};
        const out = {};
        if (isAuto())
          for (const b of state.stats.types ?? [])
            out[b] = Math.max(0, Math.min((p.pool[b] ?? 0) - (state.stats.baseline?.[b] ?? 0), cyc.owedCap(b)));
        else
          out[farmId()] = Math.max(0, (p.pool[farmId()] ?? 0) - state.stats.baselinePool);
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
      _newRun: () => {
        state.stats = freshStats();
      },
      get stats() {
        return state.stats;
      },
      get building() {
        return farmId();
      },
      _debug: () => ({ ...core.sock, ws: undefined, attached: !!core.sock.ws, inFlight: state.inFlight, phase: state.phase, active: state.active }),
      _unload: () => {
        if (HAS_DOM && typeof removeEventListener === "function")
          removeEventListener("pagehide", onPageHide);
        state.unloaded = true;
        state.running = false;
        ctlTimer?.();
        ctlTimer = null;
        flushSave();
        ui.unmountUi();
      }
    };
    if (HAS_DOM)
      (async () => {
        while (!document.querySelector(".primary-navigation") || !read()) {
          if (state.unloaded)
            return;
          await core.sleep(500);
        }
        ui.mountUi();
        ctlTimer = core.every(2000, () => controllerTick().catch((e) => console.error("[cdFarm]", e)));
        console.log('[cdFarm] ready. Open "CD Farm" in the sidebar, or use cdFarm.start() / cdFarm.stop()' + (state.resumable ? " / cdFarm.resume()" : ""));
        if (state.resumable && cfg.autoResume) {
          while (!read()?.wsOpen) {
            if (state.unloaded)
              return;
            await core.sleep(500);
          }
          await core.sleep(2000);
          resume();
        }
      })();
    return W.cdFarm;
  }

  // src/entries/cd-farm.js
  boot("CD Farm", createCdFarm);
})();
