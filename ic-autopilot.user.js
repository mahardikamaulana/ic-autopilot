// ==UserScript==
// @name         IC Autopilot
// @namespace    idlecorp-toolkit
// @version      3.1.2
// @author       XPARAD0X
// @description  Early-game Autopilot, CD Farm (Construction Data by building and demolishing buildings; Auto picks the cheapest source itself), Lab runner (keeps the Manufacturing Labs researching), Auto ship (an "Auto ship" button on every distributor bid), Auto utilities (an "Auto" switch that keeps the power and water subscriptions at what the groups need), Core plan, Keep online (keeps the socket alive while the tab is hidden), Module watch (alerts when a listed module matches a saved filter; never buys) and Auto modules (arranges the modules over the group sockets for the most value) for IdleCorp, each with a panel, menu or switch in the game UI. Everything runs live by default.
// @homepageURL  https://github.com/mahardikamaulana/ic-autopilot
// @supportURL   https://github.com/mahardikamaulana/ic-autopilot/issues
// @updateURL    https://raw.githubusercontent.com/mahardikamaulana/ic-autopilot/main/ic-autopilot.user.js
// @downloadURL  https://raw.githubusercontent.com/mahardikamaulana/ic-autopilot/main/ic-autopilot.user.js
// @match        https://idlecorp.net/*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==
//
// Generated from src/*.js by build.js: edit those, then run
//   bun build.js            (bun build.js --bump  raises @version first: Tampermonkey only updates when it goes up)
//
// Parts in one file; Core plan (window.corePlan) follows the core game plan: Autopilot starts it at Plan done and shows it in the Autopilot panel.
// CD Farm and Autopilot talk through window.cdFarm and window.earlyGame,
// all of them use the shared core, and each part is wrapped separately.
//   0. Core      (window.idleCore)  one cached read of the game state, one socket listener, confirm
//                                   waiting, activity log, alerts, Alt+Shift+X stops everything,
//                                   settings export / import, UI kit (idleCore.ui: panel shell with
//                                   tabs, sidebar tab + chip, log view, toasts, one stylesheet)
//   1. CD Farm   (window.cdFarm)    sidebar tab "CD Farm"
//   2. Autopilot (window.earlyGame) sidebar tab "Autopilot"
//   3. Lab       (window.labRunner) sidebar tab "Lab": StartResearch whenever a Manufacturing Lab's
//                                   slot is free, ClaimResearch for finished results (live by default)
//   4. Auto ship (window.autoSell)  "Auto ship" button left of Sell on every distributor bid in the Market table:
//                                   a menu like the game's auto-ship menu, selling by FillDeal over the socket
//                                   (no slot limit), plus an "Auto ship" jobs table on the Market page
//   5. Auto utilities (window.autoUtil) an "Auto" switch on the Load tile (power) and the Supply tile (water) of the
//                                   Utilities pages: the grid service / waterworks subscription follows the load
//   6. Module watch (window.moduleWatch) a "Watch" button on the Module Exchange page: alerts, never buys, when a listed module matches a saved filter
// File order is core, CD Farm, Lab, Auto ship, Auto utilities, Autopilot: Autopilot stays last (the simulator evals it to the end of the file).
// This replaces the separate cd-farm.user.js and early-game.user.js: uninstall those two first, or both copies run side by side.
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
    function after(ms, fn) {
      const d = { at: Date.now() + ms, fn: () => {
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
      const now = Date.now();
      for (const d of [...due])
        if (due.has(d) && now >= d.at) {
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
    return function walk(fresh = false) {
      const now = Date.now();
      if (!fresh && walkOut && now - walkAt < WALK_TTL)
        return walkOut;
      const out = { ws: null, st: null, catalog: null, deals: null, orders: null, engine: null, contracts: null, boardFilters: null, board: null };
      if (!hasDom)
        return out;
      const root = document.getElementById("root");
      const key = root && Object.keys(root).find((k) => k.startsWith("__reactContainer"));
      if (!key)
        return out;
      const seen = new Set, stack = [root[key]];
      while (stack.length) {
        const f = stack.pop();
        if (!f || seen.has(f))
          continue;
        seen.add(f);
        let h = f.memoizedState, n = 0, hasWs = false, map = null;
        while (h && n < 50) {
          const v = h.memoizedState;
          if (v && v.current instanceof WebSocket) {
            out.ws = v.current;
            hasWs = true;
          }
          if (v && v.current instanceof Map)
            map = v.current;
          if (v && typeof v === "object" && v.groups && v.stock && v.ssi)
            out.st = v;
          if (Array.isArray(v) && v[0] && v[0].side) {
            if (v[0].price !== undefined && v[0].poster === undefined)
              out.deals = v;
            else if (v[0].unit_price !== undefined && v[0].poster !== undefined)
              out.orders = v;
          }
          h = h.next;
          n++;
        }
        if (hasWs && map)
          out.boardFilters = map;
        const p = f.memoizedProps;
        if (p && p.value?.setBoardFilter && p.value.deliveries && !out.board)
          out.board = p.value;
        if (p && p.catalog?.techs && !out.catalog)
          out.catalog = p.catalog;
        if (p && p.engine && typeof p.engine.evaluateLayout === "function" && !out.engine)
          out.engine = p.engine;
        if (p && Array.isArray(p.contracts) && !out.contracts)
          out.contracts = p.contracts;
        if (f.child)
          stack.push(f.child);
        if (f.sibling)
          stack.push(f.sibling);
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
    const onFrame = (fn) => {
      frameSubs.add(fn);
      return () => frameSubs.delete(fn);
    };
    function seeTick(t) {
      if (typeof t === "number" && t > sock.tick) {
        sock.tick = t;
        sock.tickAt = Date.now();
      }
    }
    function onMessage(e) {
      runDue();
      if (typeof e.data !== "string")
        return;
      sock.textMsgs++;
      try {
        const m = JSON.parse(e.data);
        seeTick(m.tick ?? m.diff?.tick);
        if (m.kind === "Diff")
          sock.diffs++;
        if (m.kind === "Snapshot")
          sock.resyncing = false;
        if (m.kind === "WorldEvents")
          sock.worldEvents = { raw: e.data, at: Date.now() };
        const u = m.diff?.ssi?.last_user_mutation_tick;
        if (typeof u === "number" && u > sock.mutTick) {
          sock.mutTick = u;
          sock.muts++;
          if (sock.sendAt && !sock.ackAt)
            sock.ackAt = hrNow();
          for (const w of [...wakers])
            w();
        }
        if (m.kind === "Orders")
          Object.assign(sock.book, { at: Date.now(), pending: Math.max(0, sock.book.pending - 1), truncated: !!m.truncated });
        for (const f of frameSubs) {
          try {
            f(m);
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
        await sleep(tune.pollMs);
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
    function setBadge(mod, text) {
      if (text)
        badges.set(mod, text);
      else
        badges.delete(mod);
      applyTitle();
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
    const titleTimer = hasDom ? setInterval(applyTitle, 2000) : 0;
    function cleanup() {
      clearInterval(titleTimer);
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
    function powerPriceMult(engine = walk().engine, tick = nowTick()) {
      try {
        const ev = tick > 0 && typeof engine?.worldEventAt === "function" ? JSON.parse(engine.worldEventAt(tick)) : null;
        return ev?.outage && Number.isFinite(ev.percent) ? Math.max(0, (100 + ev.percent) / 100) : 1;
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
      if (!ix)
        powerIdx.set(catalog, ix = { b: new Map(Object.values(catalog.buildings ?? {}).map((b) => [b.id, b])), r: new Map(Object.values(catalog.recipes ?? {}).map((r) => [r.id, r])) });
      const bOf = ix.b, rOf = ix.r;
      const have = st.subscriptions?.[R]?.[util] ?? 0;
      const groups = Object.values(st.groups ?? {}).filter((g) => (g.region ?? 0) === region);
      const noRows = !groups.some((g) => g.work != null);
      const stockOf = (item) => INTANGIBLE_ITEMS.has(item) ? st.items?.[item] ?? 0 : st.stock?.[R]?.[item] ?? 0;
      const diurnal = (p) => (tick % POWER_DAY + POWER_DAY) % POWER_DAY < POWER_DAYLIGHT ? p : Math.floor(p * POWER_NIGHT_PCT / 100);
      const hasWork = (g) => (g.work ?? []).some((w) => (w.runs ?? 1) > 0);
      let load = 0, gen = 0, base = 0;
      const dp = (g) => (W.autoModules?.drawsPct?.(g) ?? 100) / 100;
      for (const g of groups) {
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
      const owned = (id) => (st.building_pool?.[R]?.[id] ?? 0) + groups.filter((g) => g.building === id).reduce((a, g) => a + g.count, 0);
      let dischargeCap = 0, chargeCap = 0, storeMax = 0;
      for (const b of bOf.values()) {
        const s = b.storage?.[util], n = s ? owned(b.id) : 0;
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
    const savedPlan = () => {
      try {
        return JSON.parse(W.localStorage?.getItem("earlyGame.v2") || "{}").cfg?.plan;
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
  function buildCatalogIndex(catalog) {
    const byName = new Map;
    const byId = new Map;
    for (const it of catalog?.items ?? []) {
      if (!it)
        continue;
      byId.set(it.id, it);
      if (typeof it.name === "string")
        byName.set(it.name.toLowerCase(), it.id);
    }
    return { byName, byId };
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
body:has(>.idc-docked:not(.idc-ghost)) .shell{padding-right:var(--idc-dock,360px)}
@media (max-width:700px){
.idc-panel.idc-docked{inset:auto 0 var(--chrome-h,120px) 0;width:auto;max-height:calc(100dvh - var(--chrome-h,120px) - 3rem);z-index:41;border-width:1px 0 0;border-radius:12px 12px 0 0}
body:has(>.idc-docked:not(.idc-ghost)) .shell{padding-right:0}
body:has(.shell)>.idc-panel{--idc-bottom:calc(var(--chrome-h,120px) + 8px)}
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
.idc-dot{width:8px;height:8px;border-radius:50%;flex:none;background:var(--muted,#808086)}
.idc-dot.run{background:var(--status-good,#22b573);box-shadow:0 0 0 3px rgba(34,181,115,.18)}
.idc-dot.wait{background:var(--status-warn,#f2a93b)}
.idc-dot.err{background:var(--status-crit,#ef5b45)}
@media (prefers-reduced-motion:no-preference){.idc-dot.run{animation:idc-pulse 2.4s ease-in-out infinite}}
@keyframes idc-pulse{50%{box-shadow:0 0 0 5px rgba(34,181,115,.06)}}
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
body:has(>.idc-docked:not(.idc-ghost)) .idc-toasts{right:calc(var(--idc-dock,360px) + 24px)}
.idc-toast{display:flex;align-items:center;gap:.6rem;pointer-events:auto;padding:.5rem .5rem .5rem .75rem;border-radius:8px;background:var(--surface-2,#1d1d20);color:var(--ink,#ededee);border:1px solid var(--border,rgba(255,255,255,.09));font-size:13px;line-height:1.4;box-shadow:0 12px 32px rgba(0,0,0,.5)}
.idc-toast::before{content:"";flex:none;width:8px;height:8px;border-radius:50%;background:var(--accent,#5b8def)}
.idc-toast.k-success::before{background:var(--status-good,#22b573)}
.idc-toast.k-error::before{background:var(--status-crit,#ef5b45)}
@media (max-width:700px){.idc-toasts,body:has(>.idc-docked:not(.idc-ghost)) .idc-toasts{top:auto;bottom:calc(var(--chrome-h,120px) + 12px);left:16px;right:16px;width:auto;max-width:none;justify-items:center}}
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
.idc-dot{transition:background-color .25s,box-shadow .25s}
.idc-pill{transition:background-color .2s,color .2s}
}
`;

  // src/core/ui-shell.js
  function createUiShell({ hasDom, state, ledgerApi }) {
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
    function makeDraggable(handle, getPanel, ui, place, saveUi) {
      handle.addEventListener("pointerdown", (e) => {
        if (e.target.closest("button") || getPanel().classList.contains("idc-docked"))
          return;
        const r = getPanel().getBoundingClientRect();
        const dx = e.clientX - r.left, dy = e.clientY - r.top;
        handle.setPointerCapture(e.pointerId);
        const move = (ev) => {
          ui.x = ev.clientX - dx;
          ui.y = ev.clientY - dy;
          place();
        };
        const up = () => {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", up);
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
      el._rst.hidden = !modified;
      if (modified) {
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
      return { el, btns, sync() {
        opts.forEach((o, i) => {
          const on = cur() === o.id;
          btns[i].setAttribute("aria-checked", String(on));
          btns[i].tabIndex = on ? 0 : -1;
        });
      } };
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
    function onDom(fn) {
      domSubs.add(fn);
      if (!domObs) {
        domObs = new MutationObserver(() => {
          if (domQueued)
            return;
          domQueued = true;
          requestAnimationFrame(() => {
            domQueued = false;
            for (const f of [...domSubs]) {
              try {
                f();
              } catch (e) {
                console.error("[idleCore]", e);
              }
            }
          });
        });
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
    let dockOff = null;
    function watchDock() {
      dockOff ||= onDom(() => {
        const can = !!document.querySelector(".shell");
        for (const p of livePanels)
          if (!p.state.min && p.el.classList.contains("idc-docked") !== can)
            p.place();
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
      makeDraggable(head, () => el, st, place, save);
      function raise() {
        for (const p of livePanels)
          if (p !== api)
            p.el.style.zIndex = p.el.classList.contains("idc-docked") ? "" : 9998;
        el.style.zIndex = el.classList.contains("idc-docked") ? "" : 9999;
      }
      function setTab(id) {
        if (!panes[id])
          id = order[0];
        st.tab = id;
        save();
        for (const k of order) {
          const on = k === id;
          tabBtns[k].setAttribute("aria-selected", String(on));
          tabBtns[k].tabIndex = on ? 0 : -1;
          panes[k].hidden = !on;
        }
        o.onTab?.(id);
      }
      function setMin(v, instant) {
        const from = !instant && el.isConnected && motionOK() ? el.offsetHeight : 0;
        st.min = !!v;
        save();
        el.classList.toggle("min", st.min);
        place();
        if (from && el.offsetHeight !== from)
          el.animate({ height: [from + "px", el.offsetHeight + "px"], overflow: ["hidden", "hidden"] }, { duration: 220, easing: EASE });
        if (!st.min)
          o.onTab?.(st.tab);
      }
      function place() {
        const dock = !st.min && !!document.querySelector(".shell");
        el.classList.toggle("idc-docked", dock);
        if (dock) {
          Object.assign(el.style, { left: "", right: "", top: "", bottom: "", maxHeight: "", zIndex: "" });
          for (const p of livePanels)
            if (p !== api && p.el.classList.contains("idc-docked"))
              p.setMin(true);
          return;
        }
        if (st.x == null) {
          const d = o.defaultPlace?.() || { right: 20 };
          Object.assign(el.style, { left: d.left != null ? d.left + "px" : "auto", right: d.right != null ? d.right + "px" : "auto", top: "auto", bottom: "var(--idc-bottom,20px)", maxHeight: "calc(100vh - 40px)" });
          return;
        }
        const fixed = head.offsetHeight + (st.min ? 0 : tablist.offsetHeight + (o.foot?.offsetHeight || 0) + 96);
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
      const setText = (el, t) => {
        if (el.textContent !== t)
          el.textContent = t;
      };
      function paint() {
        if (pillEl) {
          pillEl.hidden = view.pill.hidden;
          pillEl.className = "idc-pill" + (view.pill.tone === "run" ? "" : " wait");
          setText(pillEl, view.pill.text);
        }
        if (chipEl) {
          chipDot.className = "idc-dot " + view.chip.tone;
          setText(chipText, view.chip.text);
          chipEl.title = view.chip.title;
        }
        navEl?.setAttribute("aria-expanded", String(view.open));
        chipEl?.setAttribute("aria-expanded", String(view.open));
      }
      function ensure() {
        if (state.unloaded || dead)
          return;
        const nav = document.querySelector(".primary-navigation");
        if (nav && (!navEl || !nav.contains(navEl))) {
          pillEl = h("span", { class: "idc-pill", hidden: true });
          navEl = h("button", { class: "page-tab idc-tab " + o.navClass, title: o.navTitle, onclick: () => o.onToggle() });
          navEl.innerHTML = o.icon;
          navEl.append(h("span", { class: "nav-text" }, o.label), pillEl);
          (o.navInsert || ((n, e) => n.append(e)))(nav, navEl);
          paint();
        }
        const tools = document.querySelector(".topbar-tools");
        if (tools && (!chipEl || !tools.contains(chipEl))) {
          chipDot = h("span", { class: "idc-dot" });
          chipText = h("span");
          chipEl = h("button", { class: "idc-chip " + o.chipClass, onclick: () => o.onToggle() }, chipDot, chipText);
          (o.chipInsert || ((t, e) => t.append(e)))(tools, chipEl);
          paint();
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
      let lastSig = "";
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
        chips.forEach((b, i) => b.setAttribute("aria-pressed", String(FILTERS[i][0] === filter)));
        const all = ledgerApi.list().filter((e) => mine(e) && (filter === "all" || (filter === "actions" ? e.kind === "action" : bad(e))));
        const rows = all.slice(-limit).reverse().map((e) => h("div", { class: "idc-ll k-" + e.kind }, h("time", { title: new Date(e.t).toLocaleString() }, new Date(e.t).toLocaleTimeString()), h("span", { class: "idc-tag" }, e.mod), h("span", {}, e.text + money(e))));
        list.replaceChildren(...rows.length ? rows : [h("div", { class: "idc-empty" }, filter === "all" ? "Nothing logged yet." : "Nothing here.")]);
      }
      return {
        el: h("div", { class: "idc-group" }, bar, list),
        render,
        unseen: () => ledgerApi.list().filter((e) => mine(e) && e.t > seenAt && bad(e)).length,
        markSeen() {
          seenAt = Date.now();
        }
      };
    }
    function cleanup() {
      if (hasDom) {
        uiStyleEl?.remove();
        uiStyleEl = null;
        domObs?.disconnect();
        domObs = null;
        domSubs.clear();
        dockOff = null;
      }
    }
    return { ensureStyle, h, makeDraggable, ICONS, group, field, row, inputBox, setModified, seg, confirmBtn, createPanel, togglePanel, createChrome, createLogView, onDom, cleanup };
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
    const { h, ICONS, group, field, row, inputBox, setModified, seg, confirmBtn, ensureStyle, createPanel, createChrome, createLogView, togglePanel, onDom } = shell;
    const setText = (el, t) => {
      if (el.textContent !== t)
        el.textContent = t;
    };
    const setOn = (b, on) => {
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    };
    function setMsg(el, m) {
      el.hidden = !m;
      el.className = "idc-msg " + (m?.level || "");
      el.textContent = m?.text || "";
    }
    const setTone = (el, tone) => {
      el.className = "idc-dot " + tone;
    };
    function hero(label) {
      const big = h("span", { class: "idc-big" }), sub = h("span", { class: "idc-label" }), bar = h("i"), lab = h("div", { class: "idc-label" }, label);
      return {
        el: h("div", {}, lab, h("div", { class: "idc-hero" }, big, sub), h("div", { class: "idc-bar" }, bar)),
        set(b, s, pct, l = label) {
          setText(lab, l);
          setText(big, b);
          setText(sub, s);
          bar.style.width = pct + "%";
        }
      };
    }
    function rowList() {
      const el = h("div", { class: "idc-rows" });
      return { el, set(pairs) {
        el.replaceChildren(...pairs.map(([k, v]) => row(k, v)));
      } };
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
        el.hidden = !msg;
        setText(text, msg || "");
        btn.hidden = !showBtn;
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
          box.classList.toggle("bad", m?.level === "error");
          if (document.activeElement !== input)
            input.value = format(get());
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
          input.checked = !!get();
          const m = !!get() !== !!def;
          el.classList.toggle("mod", m);
          el.title = m ? "Changed from the default" : "";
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
          lock.hidden = !locked;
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
          el.hidden = hidden;
          el.classList.toggle("hot", hot);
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
      fmt,
      num,
      short,
      parseAmount,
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
  var median = (a) => {
    if (!a.length)
      return null;
    const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  var MAX_SLOPE_POINTS = 60;
  function slope(points) {
    if (!points || points.length < 3)
      return null;
    if (points.length > MAX_SLOPE_POINTS) {
      const step = (points.length - 1) / (MAX_SLOPE_POINTS - 1);
      points = Array.from({ length: MAX_SLOPE_POINTS }, (_, i) => points[Math.round(i * step)]);
    }
    const ts = points.map((p) => p.t);
    if (Math.max(...ts) - Math.min(...ts) < 60000)
      return null;
    const out = [];
    for (let i = 0;i < points.length; i++) {
      for (let j = i + 1;j < points.length; j++) {
        const dt = points[j].t - points[i].t;
        if (dt !== 0)
          out.push((points[j].v - points[i].v) / dt * 3600000);
      }
    }
    return median(out);
  }
  function createMeasure() {
    const all = new Map;
    function series(name, { window: window2 = 40 } = {}) {
      if (all.has(name))
        return all.get(name);
      let vals = [];
      const s = {
        add(x) {
          if (Number.isFinite(x)) {
            vals.push(x);
            if (vals.length > window2)
              vals.shift();
          }
        },
        get n() {
          return vals.length;
        },
        get median() {
          return median(vals);
        },
        get mad() {
          const m = median(vals);
          return m === null ? null : median(vals.map((v) => Math.abs(v - m)));
        },
        get p90() {
          if (!vals.length)
            return null;
          return [...vals].sort((a, b) => a - b)[Math.ceil(0.9 * vals.length) - 1];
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
      const steps = live.map((c) => {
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
        const netCd = c.cd - rushNow, perCd = unitCost / netCd;
        return { c, k, types, route, rushNow, unitGross, unitCost, netCd, P1, perCd, score: perCd + I / 3600 * P1 / netCd, block };
      }).sort((a, b) => a.score - b.score || a.c.b - b.c.b);
      const best = steps.find((s) => !s.block);
      if (!best) {
        blocked = steps[0] ?? null;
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
      for (let j = 0;j <= N; j++)
        T[r][j] /= p;
      for (const row of [...T.filter((_, i) => i !== r), z]) {
        const f = row[e];
        if (f)
          for (let j = 0;j <= N; j++)
            row[j] -= f * T[r][j];
      }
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
    const goods = input.goods.map((g) => {
      const uph = g.unitsPerWorkshopHour > 0 ? g.unitsPerWorkshopHour : 0, dem = g.demandPerHour > 0 ? g.demandPerHour : 0;
      return {
        ...g,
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
    const rowsFor = (gs) => [
      { kind: "workshops", a: gs.map(() => 1), b: Wmax },
      ...items.map((i) => ({ kind: i === "Planks" ? "planks" : "inputs", item: i, a: gs.map((g) => use(g, i)), b: budget[i] })),
      ...gs.map((g, k) => ({ kind: "demand", good: g, a: gs.map((_, j) => +(j === k)), b: g.cap }))
    ];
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
      const pick = (from, k, start = 0, acc = []) => {
        if (acc.length === k) {
          const s = solve(acc);
          if (s.obj > lp.obj || lp.x.filter((v) => v > 0.000000001).length > k)
            lp = s;
          return;
        }
        for (let i = start;i < from.length; i++)
          pick(from, k, i + 1, [...acc, from[i]]);
      };
      pick(eligible, cfg.maxShelves);
    }
    const tol = (b) => 0.000000001 * Math.max(1, Math.abs(b));
    const fits = (x, slack = {}) => rowsFor(goods).every((r) => r.a.reduce((s, a, k) => s + a * x[k], 0) <= r.b + tol(r.b) + (r.item && slack[r.item] || 0));
    const plan = goods.map((g) => {
      const k = lp.gs.indexOf(g);
      return k < 0 ? 0 : Math.floor(lp.x[k] + 0.000000001);
    });
    for (;; ) {
      const used = plan.filter((v) => v > 0).length;
      let best = -1;
      goods.forEach((g, k) => {
        if (!eligible.includes(g) || plan[k] === 0 && used >= cfg.maxShelves || best >= 0 && g.c <= goods[best].c)
          return;
        plan[k]++;
        if (fits(plan))
          best = k;
        plan[k]--;
      });
      if (best < 0)
        break;
      plan[best]++;
    }
    const value = (x) => goods.reduce((s, g, k) => s + g.cents * Math.min(x[k] * g.uph, g.dem), 0);
    const cur = goods.map((g) => g.current ?? 0);
    const curOk = fits(cur, cfg.curSlack) && goods.every((g, k) => !cur[k] || eligible.includes(g)) && cur.filter((v) => v > 0).length <= cfg.maxShelves;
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
    const lpX = goods.map((g) => {
      const k = lp.gs.indexOf(g);
      return k < 0 ? 0 : lp.x[k];
    });
    for (const r of rowsFor(goods)) {
      const lhs = r.a.reduce((s, a, k) => s + a * lpX[k], 0);
      if (r.kind === "demand" ? !lp.gs.includes(r.good) : !eligible.length)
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
    const cap = 360 * TYPES[type].cd;
    let best = null;
    for (let k = 1;k <= 200; k++) {
      const c = batchCost2(type, owned, k);
      const batchesH = Math.min(cycles, cap / (k * TYPES[type].cd));
      const spendH = batchesH * c;
      if (spendH > income)
        break;
      const cdH = batchesH * k * TYPES[type].cd, perCd = c / (k * TYPES[type].cd);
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
    uiShell = createUiShell({ hasDom: HAS_DOM, state, ledgerApi: ledger.ledgerApi });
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
  var V = "3.1.2";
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
    function save() {
      if (state.unloaded)
        return;
      try {
        localStorage.setItem(KEY, JSON.stringify({ cfg, stats: state.stats, running: state.running, inFlight: state.inFlight, stopReason: state.stopReason, restoreCfg: state.restoreCfg, quarantine: state.quarantine, measure: core.measure?.save() }, replacer));
      } catch {}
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
      save();
      const d = send({ type: "DemolishBuilding", building: farmId(), amount: n, region: region() });
      const r1 = await waitConfirm((r) => r.unassignedCamps <= r0.unassignedCamps - n, d);
      if (!r1)
        throw new Error(`demolish of ${n} not confirmed`);
      if (count)
        state.stats.refunded += n * unitRefund();
      state.inFlight = null;
      save();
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
      save();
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
      save();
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
    function watchItems(c) {
      const out = new Set;
      for (const b of Object.values(c.cat.buildings))
        for (const i of b.build_items ?? [])
          out.add(i.item);
      return [...out];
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
      save();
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
        save();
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
          save();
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
      save();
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
    let P = null, chrome = null, timer = null, discardUntil = 0;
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
        onTab: () => render(),
        opener: () => chrome?.opener,
        defaultPlace: () => ({ right: 20 })
      });
    }
    function renderForm(r) {
      const busy = state.running || state.active;
      const auto = isAuto();
      refs.settings.sync(busy);
      refs.dryRunSwitch.input.disabled = busy;
      refs.grpAuto.hidden = !auto;
      refs.grpBudget.hidden = auto;
      refs.grpBatches.hidden = auto;
      refs.maxSpendPerMin.el.hidden = auto;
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
      const issues = r && !busy && !auto ? checkPlan(r) : [];
      const issueFor = (key) => issues.find((i) => i.field === key);
      for (const key of AMOUNTS)
        count(refs[key].sync(issueFor(key)));
      K.setMsg(refs.landMsg, issueFor("land"));
      refs.full.small.textContent = cfg.fullBatch ? `Always ${cfg.batch} ${bld().plural} per cycle; waits instead of building fewer.` : `Builds fewer than ${cfg.batch} when money or land is short.`;
      P.setTabBadge("settings", changed ? changed + " setting" + (changed > 1 ? "s" : "") + " changed from the defaults" : "");
      const blocking = AMOUNTS.some((k) => refs[k].error) || issues.some((i) => i.level === "error");
      const confirming = !busy && !state.resumable && !blocking && Date.now() < confirmUntil;
      const pilot = W.earlyGame;
      refs.pilot.set(!busy && pilot?.busy ? "Autopilot is running live. Starting pauses it after its current step; it goes on when the farm stops." : "");
      refs.plan.set(blocking ? "Fix the settings marked in red to start." : auto ? autoPlanText() : r ? planText(r) : "", { hidden: busy || state.resumable || !r, hot: confirming, bad: blocking });
      refs.main.textContent = state.running ? "Stop" : state.resumable ? "Resume" : confirming ? "Confirm start" : "Start";
      refs.main.disabled = !state.running && (state.active || !r || !state.resumable && blocking);
      refs.alt.hidden = !confirming && (state.running || !(state.resumable || state.stats.cycles));
      const arming = !confirming && Date.now() < discardUntil;
      refs.alt.textContent = confirming ? "Cancel" : arming ? "Click again to confirm" : state.resumable ? "Discard run" : "Clear stats";
      refs.alt.classList.toggle("danger", !confirming && (state.resumable || arming));
      refs.alt.classList.toggle("armed", arming);
    }
    const onResize = () => P?.place();
    function renderPanel(r, rt) {
      const t = tone();
      K.setTone(P.dot, t);
      refs.badge.textContent = isAuto() ? "Auto" : bld().name;
      refs.badge.className = "idc-badge" + (state.running ? " live" : "");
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
      renderForm(r);
      K.syncLog(P, ui, refs.logv);
    }
    function render() {
      const r = read();
      const rt = rates(r);
      const t = tone();
      chrome?.setPill(!state.running ? "Paused" : t === "wait" ? "Waiting" : rt.etaH != null && !rt.capped ? fmtH(rt.etaH) : "On", t, !state.running && !state.resumable);
      chrome?.setChip(r ? `${fmt(r.cd)} CD` : "CD Farm", t, `CD Farm · ${cap(stateText())}`);
      const open = !!P?.el.isConnected;
      chrome?.setOpen(open);
      if (open)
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
      timer = setInterval(render, 1000);
      if (ui.open)
        panel(true);
      else
        render();
      addEventListener("resize", onResize);
    }
    function unmountUi() {
      clearInterval(timer);
      timer = null;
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
    const { BUILDINGS, isBuilding, cfg, state, isAuto, farmId, bld, pickRegionNow, cheaperId, save, load, read, mustRead, readPool, sample, rates, status } = ctx;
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
        save();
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
      save();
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
      save();
    }
    function pauseAuto() {
      if (cfg.building !== "auto" || !cfg.autoStart)
        return false;
      cfg.autoStart = false;
      save();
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
      save();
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
      save();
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
      save();
      render();
    }
    ui = createCdFarmUi({
      core,
      W,
      ctx,
      actions: { start, resume, stop, reset, exportCfg, importCfg, resetCfg }
    });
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
        state.unloaded = true;
        state.running = false;
        ctlTimer?.();
        ctlTimer = null;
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

  // src/features/lab/decide.js
  var LAB = 14;
  var MD = 25;
  var RD = 26;
  var CATALYST = 63;
  var TIERS = [
    { name: "I", base: 90, md: 1000, rd: 0, cat: 0 },
    { name: "II", base: 70, md: 1e4, rd: 5, cat: 0 },
    { name: "III", base: 50, md: 1e5, rd: 0, cat: 1 }
  ];
  var FOCUS = ["Process study", "Module fabrication", "Quality engineering"];
  var LIST_MAX = 50;
  var MAX_FAILS = 5;
  var MODE_IDS = ["process", "modules", "list"];
  var SESSION_ONLY = ["dryRun"];
  var DEFAULTS2 = {
    mode: "process",
    tierMode: "best",
    mdReserve: 5000,
    autoClaim: true,
    keepLive: true,
    dryRun: false,
    list: [],
    intervalMs: 1e4,
    delayMs: 500,
    jitterMinMs: 150,
    jitterMaxMs: 900,
    timeoutMs: 8000
  };
  var clone = (v) => JSON.parse(JSON.stringify(v));
  var isNum = (v) => typeof v === "number" && Number.isFinite(v);
  var validEntry = (e) => !!e && typeof e === "object" && Number.isInteger(e.product) && e.product >= 0 && [0, 1, 2].includes(e.focus) && (e.tier === "default" || [1, 2, 3].includes(e.tier));
  var VALID = {
    mode: (v) => MODE_IDS.includes(v),
    tierMode: (v) => v === "best" || v === 1 || v === 2 || v === 3,
    mdReserve: (v) => isNum(v) && v >= 0,
    autoClaim: (v) => typeof v === "boolean",
    keepLive: (v) => typeof v === "boolean",
    list: (v) => Array.isArray(v) && v.length <= LIST_MAX && v.every(validEntry),
    intervalMs: (v) => isNum(v) && v >= 500 && v <= 600000,
    delayMs: (v) => isNum(v) && v >= 0 && v <= 60000,
    jitterMinMs: (v) => isNum(v) && v >= 0 && v <= 60000,
    jitterMaxMs: (v) => isNum(v) && v >= 0 && v <= 60000,
    timeoutMs: (v) => isNum(v) && v >= 500 && v <= 120000
  };
  var entryOf = (e) => ({ product: e.product, focus: e.focus, tier: e.tier });
  var take = (k, v) => k === "list" ? v.map(entryOf) : clone(v);
  var asMap = (x) => Array.isArray(x) ? new Map(x.map((o) => [o.id, o])) : new Map(Object.entries(x ?? {}).map(([k, o]) => [+k, o]));
  var ixCache = new WeakMap;
  function index(catalog) {
    let ix = ixCache.get(catalog);
    if (ix)
      return ix;
    const items = asMap(catalog.items), recipes = asMap(catalog.recipes), buildings = asMap(catalog.buildings);
    const fromInputs = new Set;
    for (const r of recipes.values())
      if (r.inputs?.length > 0)
        for (const o of r.outputs ?? [])
          fromInputs.add(o.item);
    const products = new Map;
    for (const [id, it] of items)
      if (it.base_value > 0 && !it.floor_piece && fromInputs.has(id))
        products.set(id, it);
    const byName = [...products.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    ix = { items, recipes, buildings, products, byName };
    ixCache.set(catalog, ix);
    return ix;
  }
  var pname = (ix, id) => ix.items.get(id)?.name ?? "item " + id;
  var focusName = (c) => FOCUS[c] ?? "focus " + c;
  var tierLabel = (t) => "Tier " + (TIERS[t]?.name ?? t);
  function fmtLeft(ticks) {
    const m = Math.ceil(ticks / 120);
    if (!(m >= 1))
      return "<1m";
    return m >= 60 ? Math.floor(m / 60) + "h" + (m % 60 ? " " + m % 60 + "m" : "") : m + "m";
  }
  function rewardText(rw) {
    if (rw == null || rw === "")
      return "";
    let s = "";
    try {
      s = typeof rw === "string" ? rw : JSON.stringify(rw);
    } catch {
      return "";
    }
    return s.length > 80 ? s.slice(0, 79) + "…" : s;
  }
  function regionIds(st) {
    const ids = new Set(Object.keys(st.building_pool ?? {}).map(Number));
    for (const g of Object.values(st.groups ?? {}))
      ids.add(g.region ?? 0);
    return [...ids].filter(Number.isInteger).sort((a, b) => a - b);
  }
  function labsIn(st, region) {
    let n = st.building_pool?.[region]?.[LAB] ?? 0;
    for (const g of Object.values(st.groups ?? {}))
      if (g.building === LAB && (g.region ?? 0) === region)
        n += g.count ?? 0;
    return n;
  }
  function slotOf(st, region) {
    const m = st.mfg_research?.[String(region)];
    if (m != null)
      return m;
    if (region === 0 && st.research?.product != null)
      return st.research;
    return (st.research_queue ?? []).find((q) => q?.product != null && q.region === region) ?? null;
  }
  function insightful(st) {
    let pct = 0;
    for (const g of Object.values(st.groups ?? {})) {
      if (g.building !== LAB)
        continue;
      for (const m of Object.values(g.modules ?? {})) {
        const def = st.module_defs?.[m && typeof m === "object" ? m.id : m];
        for (const q of def?.quirks ?? [])
          if (q?.kind === "Insightful")
            pct += Number(q.pct) || 0;
      }
    }
    return pct;
  }
  var successPct = (tier, focus, bonus) => Math.min(95, Math.floor((TIERS[tier].base - 5 * focus) * (100 + bonus) / 100));
  function produced(st, ix) {
    const out = new Map;
    for (const g of Object.values(st.groups ?? {})) {
      if (g.recipe == null || !(g.count > 0) || g.paused)
        continue;
      const rc = ix.recipes.get(g.recipe);
      for (const o of rc?.outputs ?? []) {
        if (ix.products.has(o.item))
          out.set(o.item, (out.get(o.item) ?? 0) + (ix.products.get(o.item).base_value || 0) * (o.amount || 0) * g.count / Math.max(1, rc.ticks || 1));
      }
    }
    return out;
  }
  function projectHours(ix, id) {
    let t = Infinity;
    for (const r of ix.recipes.values())
      if (r.inputs?.length && (r.outputs ?? []).some((o) => o.item === id) && r.ticks > 0)
        t = Math.min(t, r.ticks);
    return Math.min(12, Math.max(1, Number.isFinite(t) ? 4 * t / 7200 : 1));
  }
  function pick(st, ix, c, counts, next) {
    if (c.mode === "list") {
      const n = c.list.length;
      if (!n)
        return { wait: "the custom list is empty" };
      const from = Number.isInteger(next) && next >= 0 ? next % n : 0;
      for (let k = 0;k < n; k++) {
        const i = (from + k) % n, e = c.list[i];
        if (e && ix.products.has(e.product) && FOCUS[e.focus] && (e.tier === "default" || TIERS[e.tier - 1]))
          return { product: e.product, focus: e.focus, tier: e.tier, index: i };
      }
      return { wait: "no list entry is a qualifying product" };
    }
    const focus = c.mode === "modules" ? 1 : 0;
    const made = produced(st, ix), pool = [...made.keys()];
    if (!pool.length) {
      const top = focus === 1 ? [...ix.products.values()].sort((a, b) => b.base_value - a.base_value || a.id - b.id)[0] : null;
      return top ? { product: top.id, focus, tier: "default" } : { wait: "no produced product qualifies" };
    }
    const score = (id) => (made.get(id) || 0) / projectHours(ix, id) / (1 + (counts[id] ?? 0));
    pool.sort((a, b) => score(b) - score(a) || a - b);
    return { product: pool[0], focus, tier: "default" };
  }
  var RICH = 10;
  function createLabDecider(core) {
    const { regionName } = core;
    const fmt = core.ui.fmt;
    function shortfall(t, have, region, reserve) {
      const k = TIERS[t];
      if (k.cat && have.cat < k.cat)
        return `Tier ${k.name} needs a Catalyst in ${regionName(region)}`;
      if (k.rd && have.rd < k.rd)
        return `Tier ${k.name} needs ${k.rd} Research Data (have ${fmt(have.rd)})`;
      if (have.md - k.md < reserve)
        return `MD ${fmt(have.md)} < ${fmt(k.md)} + reserve ${fmt(reserve)}`;
      return "";
    }
    const richOk = (t, have, region, reserve) => t === 0 || !shortfall(t, have, region, reserve) && have.md - TIERS[t].md >= reserve + RICH * TIERS[t].md;
    function decide(st, catalog, cfgIn, memIn) {
      const c = { ...clone(DEFAULTS2), ...cfgIn };
      if (!Array.isArray(c.list))
        c.list = [];
      const ix = index(catalog);
      const ids = regionIds(st);
      const labs = {};
      let owned = 0;
      for (const r of ids) {
        labs[r] = labsIn(st, r);
        owned += labs[r];
      }
      const insight = insightful(st);
      const bonus = owned + insight;
      const md = st.items?.[MD] ?? 0, rd = st.items?.[RD] ?? 0;
      const left = { md, rd, cat: {} };
      const counts = { ...memIn?.counts ?? {} };
      let next = memIn?.next ?? 0;
      const pending = (st.pending_results ?? []).filter((p) => Number.isFinite(p?.tick)).sort((a, b) => a.tick - b.tick);
      const actions = [], regions = [];
      if (c.autoClaim && pending.length) {
        const p = pending[0];
        const label = `${pname(ix, p.product)} · ${focusName(p.context)} · ${tierLabel(p.tier)}`, reward = rewardText(p.reward);
        actions.push({
          kind: "claim",
          key: "claim:" + p.tick,
          tick: p.tick,
          label,
          reward,
          msg: { type: "ClaimResearch", tick: p.tick },
          reason: "claim " + label + (reward ? " (" + reward + ")" : "")
        });
      }
      for (const r of ids) {
        if (!labs[r])
          continue;
        const slot = slotOf(st, r);
        const row = { region: r, name: regionName(r), labs: labs[r], slot, wait: "", start: null, catalyst: st.stock?.[r]?.[CATALYST] ?? 0 };
        regions.push(row);
        if (slot) {
          row.wait = `slot busy: ${pname(ix, slot.product)} ${focusName(slot.context)}, ` + (slot.remaining != null ? fmtLeft(slot.remaining) + " left" : "queued");
          continue;
        }
        const p = pick(st, ix, c, counts, next);
        if (p.wait) {
          row.wait = p.wait;
          continue;
        }
        const have = { md: left.md, rd: left.rd, cat: left.cat[r] ?? row.catalyst };
        const setting = p.tier === "default" ? c.tierMode : p.tier;
        const best = setting === "best" || !TIERS[setting - 1];
        const ladder = best ? [2, 1, 0] : [setting - 1];
        let tier = ladder.find((t) => !shortfall(t, have, r, c.mdReserve) && (!best || richOk(t, have, r, c.mdReserve)));
        const k0 = TIERS[ladder[0]];
        if (tier === undefined && !best && p.index != null && ladder[0] > 0 && (k0.rd && have.rd < k0.rd || k0.cat && have.cat < k0.cat) && !shortfall(0, have, r, c.mdReserve))
          tier = 0;
        if (tier === undefined) {
          row.wait = shortfall(ladder[ladder.length - 1], have, r, c.mdReserve);
          continue;
        }
        const k = TIERS[tier], pct = successPct(tier, p.focus, bonus);
        const label = `${pname(ix, p.product)} · ${focusName(p.focus)} · Tier ${k.name}`;
        const a = {
          kind: "start",
          key: "start:" + r,
          region: r,
          regionName: row.name,
          product: p.product,
          focus: p.focus,
          tier,
          index: p.index,
          pct,
          label,
          msg: { type: "StartResearch", product: p.product, context: p.focus, tier, region: r },
          reason: `start ${label} in ${row.name} (${pct}% success)`
        };
        row.start = a;
        actions.push(a);
        left.md -= k.md;
        left.rd -= k.rd;
        left.cat[r] = have.cat - k.cat;
        counts[p.product] = (counts[p.product] ?? 0) + 1;
        if (p.index != null)
          next = (p.index + 1) % c.list.length;
      }
      const info = { actions, regions, pending: pending.length, md, rd, labs: owned, insight, bonus };
      if (actions.length)
        return { ...actions[0], ...info };
      const wait = regions.length ? regions.map((x) => (regions.length > 1 ? x.name + ": " : "") + x.wait).join(" | ") : "no Manufacturing Lab built yet";
      return { wait, ...info };
    }
    function checkGame(st, catalog) {
      const bad = [];
      const miss = core.missingFields(st, ["groups", "stock", "ssi", "items"]);
      if (miss.length)
        bad.push("state is missing " + miss.join(", "));
      const ix = index(catalog);
      if (!ix.items.size)
        bad.push("catalog.items is empty");
      if (!ix.recipes.size)
        bad.push("catalog.recipes is empty");
      if (!/lab/i.test(ix.buildings.get(LAB)?.name ?? ""))
        bad.push(`building ${LAB} is not the Manufacturing Lab`);
      const checks = [[MD, "Manufacturing Data"], [RD, "Research Data"], [CATALYST, "Catalyst"]];
      for (const [id, word] of checks) {
        if (!String(ix.items.get(id)?.name ?? "").includes(word))
          bad.push(`item ${id} is not ${word}`);
      }
      if (!ix.products.size)
        bad.push("no product qualifies for research");
      return bad;
    }
    return { decide, checkGame };
  }

  // src/features/lab/ui.js
  function createLabUi({ core, hasDom, store, api }) {
    const { cfg, mem, state, read, save, start, stop, exportCfg, importCfg, resetCfg, summary, successInfo, tone, stateText } = api;
    const UI_KEY = "labRunner.ui";
    const ui = (() => {
      try {
        return { open: false, x: null, y: null, ...JSON.parse(store?.getItem(UI_KEY) || "{}") };
      } catch {
        return { open: false, x: null, y: null };
      }
    })();
    const saveUi = () => {
      try {
        store?.setItem(UI_KEY, JSON.stringify(ui));
      } catch {}
    };
    const ICON = '<svg class="nav-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3h4"></path><path d="M9 3v5.2L4.7 15.3a1.5 1.5 0 0 0 1.3 2.2h8a1.5 1.5 0 0 0 1.3-2.2L11 8.2V3"></path><path d="M6.6 13h6.8" style="stroke:var(--nav-accent)"></path></svg>';
    const svg16 = (d) => '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + d + "</svg>";
    const ARROWS = { up: svg16('<path d="M4 10l4-4 4 4"/>'), down: svg16('<path d="M4 6l4 4 4-4"/>') };
    const h = core.h;
    const K = core.ui;
    const fmt = K.fmt;
    let P = null, chrome = null, timer = null;
    const refs = {};
    let confirmUntil = 0;
    const MODES = [
      { id: "process", label: "Process study", desc: "Process study on products your groups make: the one studied least so far, the pricier one on a tie." },
      { id: "modules", label: "Modules", desc: "Module fabrication (5 points less likely to succeed). Products picked the same way; if none of yours qualifies, the most valuable one." },
      { id: "list", label: "Custom list", desc: "Your own list, in order, round and round. Entries that are not Lab products are skipped." }
    ];
    const MODE_OPTS = MODES.map((m) => m.id === "modules" ? { ...m, full: "Module fabrication" } : m);
    const TIER_OPTS = [{ id: "best", label: "Best", full: "Best value" }, { id: 1, label: "I", full: "Tier I" }, { id: 2, label: "II", full: "Tier II" }, { id: 3, label: "III", full: "Tier III" }];
    const TIER_DESC = {
      best: "Best value: Tier I (1,000 MD), which gives the most results per MD. Tier II (10,000 MD + 5 RD) or III (100,000 MD + a Catalyst in that region) only when the MD left above the reserve after paying is at least 10 times its cost. The reserve stays untouched.",
      1: "Tier I only (1,000 MD). Waits when it can't pay; never moves to another tier.",
      2: "Tier II only (10,000 MD + 5 RD). Waits when it can't pay; never moves to another tier.",
      3: "Tier III only (100,000 MD + a Catalyst in that region). Waits when it can't pay; never moves to another tier."
    };
    const RESERVE_CHIPS = [0, 1000, 5000, 20000, 1e5];
    const RESERVE_ITEMS = RESERVE_CHIPS.map((v) => [v, K.short(v)]);
    const FIELDS = { mdReserve: { label: "MD reserve", min: 0, max: 1e9 } };
    function parseField(key, text) {
      const f = FIELDS[key], s = text.trim();
      if (s === "")
        return { err: "Required." };
      const v = K.parseAmount(s);
      if (v == null)
        return { err: "Use a number like 5000, 5k or 50,000." };
      if (v < f.min)
        return { err: `Must be at least ${fmt(f.min)}.` };
      if (v > f.max)
        return { err: `Must be at most ${fmt(f.max)}.` };
      return { v };
    }
    function setCfg(key, v) {
      cfg[key] = v;
      confirmUntil = 0;
      save();
      render();
    }
    const listSig = (r) => (r ? index(r.catalog).products.size : 0) + "|" + JSON.stringify(cfg.list);
    function setList(list, rebuild = true) {
      cfg.list = list;
      confirmUntil = 0;
      save();
      if (!rebuild)
        refs.listSig = listSig(read());
      render();
    }
    function editEntry(i, patch) {
      if (!cfg.list[i])
        return;
      setList(cfg.list.map((e, j) => j === i ? { ...e, ...patch } : e), false);
    }
    function moveEntry(i, d) {
      const j = i + d;
      if (j < 0 || j >= cfg.list.length)
        return;
      const l = cfg.list.slice();
      [l[i], l[j]] = [l[j], l[i]];
      refs.focusRow = [j, d < 0 ? "up" : "down"];
      setList(l);
    }
    function removeEntry(i) {
      refs.focusRow = [Math.min(i, cfg.list.length - 2), "del"];
      setList(cfg.list.filter((_, j) => j !== i));
    }
    function addEntry() {
      const r = read();
      if (!r || cfg.list.length >= LIST_MAX)
        return;
      const ix = index(r.catalog);
      const made = [...produced(r.st, ix).keys()].map((id) => ix.products.get(id));
      const best = (made.length ? made : [...ix.products.values()]).sort((a, b) => b.base_value - a.base_value || a.id - b.id)[0];
      if (!best)
        return;
      refs.focusRow = [cfg.list.length, "del"];
      setList([...cfg.list, { product: best.id, focus: 0, tier: "default" }]);
    }
    function rowBtn(icon, label, act, onclick, disabled) {
      const b = h("button", { type: "button", class: "idc-ib", title: label, "aria-label": label, onclick, disabled });
      b.setAttribute("data-act", act);
      b.innerHTML = icon;
      return b;
    }
    function listRow(ix, e, i, n) {
      const known = ix.products.has(e.product);
      const prod = h("select", { class: "idc-sel", "aria-label": `Product, entry ${i + 1}`, onchange: () => editEntry(i, { product: +prod.value }) }, ...known ? [] : [h("option", { value: String(e.product) }, `Not a Lab product (#${e.product})`)], ...ix.byName.map((it) => h("option", { value: String(it.id) }, it.name)));
      prod.value = String(e.product);
      const foc = h("select", { class: "idc-sel", "aria-label": `Focus, entry ${i + 1}`, onchange: () => editEntry(i, { focus: +foc.value }) }, ...FOCUS.map((f, k) => h("option", { value: String(k) }, f)));
      foc.value = String(e.focus);
      const tier = h("select", { class: "idc-sel", "aria-label": `Tier, entry ${i + 1}`, onchange: () => editEntry(i, { tier: tier.value === "default" ? "default" : +tier.value }) }, h("option", { value: "default" }, "Default tier"), ...TIERS.map((k, t) => h("option", { value: String(t + 1) }, "Tier " + k.name)));
      tier.value = String(e.tier);
      return h("div", { class: "idc-lrow" + (known ? "" : " skip"), title: known ? "" : "Skipped: not a product the Lab accepts" }, h("div", { class: "idc-lctl" }, prod, rowBtn(ARROWS.up, "Move up", "up", () => moveEntry(i, -1), i === 0), rowBtn(ARROWS.down, "Move down", "down", () => moveEntry(i, 1), i === n - 1), rowBtn(K.ICONS.close, "Remove entry", "del", () => removeEntry(i))), h("div", { class: "idc-two" }, foc, tier));
    }
    function renderList(r) {
      const sig = listSig(r);
      if (sig !== refs.listSig) {
        refs.listSig = sig;
        const ix = r ? index(r.catalog) : null;
        refs.list.replaceChildren(...ix ? cfg.list.map((e, i) => listRow(ix, e, i, cfg.list.length)) : []);
        if (refs.focusRow) {
          const [j, act] = refs.focusRow;
          const row = refs.list.children[j];
          (row?.querySelector(`[data-act="${act}"]:not(:disabled)`) ?? row?.querySelector("select") ?? refs.addBtn).focus();
        }
      }
      refs.focusRow = null;
      const n = cfg.list.length;
      refs.addBtn.disabled = !r || n >= LIST_MAX;
      refs.listNote.textContent = !n ? "The list is empty: nothing starts until you add an entry." : `Cycles in order. Next up: #${(Number.isInteger(mem.next) ? mem.next % n : 0) + 1}.`;
    }
    const viewDry = () => !!cfg.dryRun;
    function onMain() {
      if (state.running)
        return stop();
      if (viewDry())
        return start();
      if (Date.now() < confirmUntil) {
        confirmUntil = 0;
        return start({ dryRun: false });
      }
      confirmUntil = Date.now() + 6000;
      render();
      setTimeout(render, 6100);
    }
    function buildPanel() {
      refs.badge = h("span", { class: "idc-badge" });
      refs.hero = K.hero("Lab slots busy");
      refs.rows = K.rowList();
      refs.successNote = h("div", { class: "idc-desc" });
      refs.state = K.stateLine();
      const status = [refs.hero.el, refs.rows.el, refs.successNote, refs.state.el];
      refs.mode = K.segField("Research focus", MODE_OPTS, { get: () => cfg.mode, set: (id) => setCfg("mode", id), def: DEFAULTS2.mode, describe: (v) => MODES.find((m) => m.id === v)?.desc || "" });
      refs.tier = K.segField("Tier", TIER_OPTS, { get: () => cfg.tierMode, set: (id) => setCfg("tierMode", id), def: DEFAULTS2.tierMode, describe: (v) => TIER_DESC[v] || "" });
      refs.reserveChips = K.quickPicks((v) => setCfg("mdReserve", v));
      refs.reserve = K.amountField({
        label: FIELDS.mdReserve.label,
        suffix: "MD",
        extra: [refs.reserveChips.el],
        parse: (t) => parseField("mdReserve", t),
        format: (v) => fmt(v),
        get: () => cfg.mdReserve,
        set: (v) => setCfg("mdReserve", v),
        def: DEFAULTS2.mdReserve,
        redraw: render
      });
      refs.autoClaim = K.toggleField("Claim finished results", "Claims the oldest waiting result first, one per check.", { get: () => cfg.autoClaim, set: (v) => setCfg("autoClaim", v), def: DEFAULTS2.autoClaim });
      refs.keepLive = K.toggleField("Stay Live after a reload", "A Live run that is still going when the page reloads starts Live again (the same checks as Start live). Off: it stays stopped.", { get: () => cfg.keepLive, set: (v) => setCfg("keepLive", v), def: DEFAULTS2.keepLive });
      refs.list = h("div", { class: "idc-group" });
      refs.addBtn = h("button", { type: "button", onclick: addEntry }, "Add entry");
      refs.listNote = h("div", { class: "idc-desc" });
      refs.listBox = K.group("Custom list", refs.list, h("div", { class: "idc-tools" }, refs.addBtn), refs.listNote);
      refs.dryRunSwitch = K.toggleField("Dry run switch", "Shows the Dry run / Live switch in the footer. Dry run works out every step and sends nothing.", { get: () => !!ui.dryRunSwitch, set: (v) => {
        ui.dryRunSwitch = v;
        saveUi();
        if (!state.running && !state.active)
          cfg.dryRun = v;
        render();
      }, def: false });
      const settings = K.settingsTab({
        lockText: "Stop the live run to change settings.",
        tail: [K.group("Experimental", refs.dryRunSwitch.el)],
        groups: [K.group("Research", refs.mode.el, refs.tier.el), refs.listBox, K.group("Spending", refs.reserve.el), K.group("Automation", refs.autoClaim.el, refs.keepLive.el)],
        backup: { onExport: () => core.exportFile(), onImport: () => core.importFile(), onReset: () => K.resetSettings("Lab", { snapshot: exportCfg, reset: resetCfg, restore: importCfg }) }
      });
      refs.settings = settings;
      const logt = K.logTab({ mod: "LAB", clearable: false });
      refs.logv = logt.logv;
      refs.run = K.runModeSeg(() => !!cfg.dryRun, (id) => {
        cfg.dryRun = id;
        confirmUntil = 0;
        render();
      });
      refs.alt = h("button", { onclick: () => {
        confirmUntil = 0;
        render();
      } }, "Cancel");
      refs.main = h("button", { class: "primary", onclick: onMain });
      const foot = K.footer({ top: [refs.run.el], main: refs.main, alt: refs.alt });
      refs.plan = foot.plan;
      P = K.createPanel({
        id: "lab",
        title: "Lab",
        cls: "lab-panel",
        state: ui,
        save: saveUi,
        headExtra: [refs.badge],
        foot: foot.el,
        tabs: [{ id: "status", label: "Status", content: status }, { id: "settings", label: "Settings", content: settings.content }, { id: "log", label: "Log", content: logt.content }],
        onClose: () => panel(false),
        onTab: () => render(),
        opener: () => chrome?.opener,
        defaultPlace: () => ({ right: 20 })
      });
    }
    function renderForm(r) {
      const locked = state.running && !cfg.dryRun;
      refs.settings.sync(locked);
      refs.run.el.hidden = !ui.dryRunSwitch;
      refs.dryRunSwitch.input.disabled = state.running || state.active;
      refs.run.sync();
      refs.run.btns.forEach((b) => {
        b.disabled = state.running || state.active;
      });
      refs.listBox.hidden = cfg.mode !== "list";
      refs.reserveChips.sync(RESERVE_ITEMS, cfg.mdReserve);
      if (cfg.mode === "list")
        renderList(r);
      let changed = 0;
      for (const m of [refs.mode.sync(), refs.tier.sync(), refs.reserve.sync(), refs.autoClaim.sync(), refs.keepLive.sync()])
        if (m)
          changed++;
      P.setTabBadge("settings", changed ? changed + " setting" + (changed > 1 ? "s" : "") + " changed from the defaults" : "");
      const confirming = !state.running && !viewDry() && Date.now() < confirmUntil;
      refs.plan.set(viewDry() ? 'Dry run: works out every step and writes "would send …" to the log, but sends nothing.' : `Live: starts research and claims results for you, one confirmed step at a time, keeping ${fmt(cfg.mdReserve)} MD.${confirming ? " Click Confirm start to go." : ""}`, { hidden: state.running, hot: confirming });
      refs.main.textContent = state.running ? "Stop" : state.active ? "Stopping…" : viewDry() ? "Start dry run" : confirming ? "Confirm start" : "Start live";
      refs.main.disabled = !state.running && (state.active || !r);
      refs.alt.hidden = !confirming;
    }
    const onResize = () => P?.place();
    function renderPanel(r, sum) {
      const t = tone();
      K.setTone(P.dot, t);
      refs.badge.textContent = viewDry() ? "Dry run" : "Live";
      refs.badge.className = "idc-badge" + (viewDry() ? "" : " live");
      if (!sum) {
        refs.hero.set("—", "", 0);
        refs.rows.set([]);
        refs.successNote.textContent = "";
        refs.state.set(t, "Waiting for the game to load…");
      } else {
        const info = successInfo(r, sum), d = sum.d;
        refs.hero.set(sum.total ? `${sum.busy} of ${sum.total}` : "—", sum.total ? sum.total === 1 ? "Lab" : "Labs" : "no Lab built yet", sum.total ? sum.busy / sum.total * 100 : 0);
        refs.rows.set([
          ...sum.total ? sum.rows.map((x) => [x.name, x.text]) : [["Labs", "none built yet"]],
          ["Results waiting", d.pending + (cfg.autoClaim ? "" : " (auto-claim off)")],
          ["MD", `${fmt(d.md)} · keeps ${fmt(cfg.mdReserve)}`],
          ["RD", fmt(d.rd)],
          ["Catalyst", sum.total ? sum.rows.map((x) => `${x.name} ${fmt(x.catalyst)}`).join(" · ") : "—"],
          ["Success", info.text],
          ["This run", `${state.sess.started} started · ${state.sess.claimed} claimed`]
        ]);
        refs.successNote.textContent = info.note;
        refs.state.set(t, stateText(sum));
      }
      renderForm(r);
      K.syncLog(P, ui, refs.logv);
    }
    function render() {
      if (!hasDom || state.unloaded)
        return;
      const r = read();
      const sum = r ? summary(r) : null;
      const t = tone();
      chrome?.setPill(viewDry() ? "Dry run" : "Live", t, !state.running);
      chrome?.setChip(sum?.total ? `Lab ${sum.busy}/${sum.total}` : "Lab", t, `Lab · ${stateText(sum)}`);
      const open = !!P?.el.isConnected;
      chrome?.setOpen(open);
      if (open)
        renderPanel(r, sum);
    }
    function panel(show = true, opts = {}) {
      if (!hasDom || state.unloaded)
        return;
      if (show) {
        if (!P)
          buildPanel();
        P.mount(opts);
      } else
        P?.unmount();
      ui.open = !!show;
      saveUi();
      render();
    }
    function mountUi() {
      chrome = K.createChrome({
        label: "Lab",
        navTitle: "Keep the Manufacturing Lab researching",
        icon: ICON,
        navClass: "lab-tab",
        chipClass: "lab-chip",
        onToggle: () => K.togglePanel(P, ui, panel),
        navInsert: (nav, el) => nav.insertBefore(el, nav.querySelector(".cdf-tab")?.nextSibling ?? null),
        chipInsert: (tools, el) => tools.insertBefore(el, tools.querySelector(".tip-anchor") || null)
      });
      if (!ui.dryRunSwitch && !state.running && !state.active)
        cfg.dryRun = false;
      chrome.mount();
      timer = setInterval(render, 1000);
      if (ui.open)
        panel(true);
      else
        render();
      addEventListener("resize", onResize);
    }
    function unmountUi() {
      clearInterval(timer);
      timer = null;
      P?.unmount();
      chrome?.unmount();
      P = chrome = null;
      removeEventListener("resize", onResize);
    }
    return { render, panel, mountUi, unmountUi };
  }

  // src/features/lab/index.js
  function createLabRunner(core) {
    const W = typeof window !== "undefined" ? window : globalThis;
    if (!core)
      throw new Error("the shared core did not load");
    const HAS_DOM = typeof document !== "undefined" && !!document.body;
    const store = (() => {
      try {
        return W.localStorage ?? null;
      } catch {
        return null;
      }
    })();
    const KEY = "labRunner.v1";
    const TAG = "LAB";
    if (W.labRunner) {
      if (W.labRunner._unload)
        W.labRunner._unload();
      else {
        W.labRunner.stop();
        W.labRunner.panel(false);
      }
    }
    const { decide, checkGame } = createLabDecider(core);
    const fmt = core.ui.fmt;
    const cfg = clone(DEFAULTS2);
    let saved = {};
    try {
      saved = JSON.parse(store?.getItem(KEY) || "{}") ?? {};
    } catch {}
    for (const [k, v] of Object.entries(saved.cfg || {}))
      if (k in cfg && !SESSION_ONLY.includes(k) && VALID[k]?.(v))
        cfg[k] = take(k, v);
    const mem = { counts: {}, next: 0 };
    for (const [k, v] of Object.entries(saved.mem?.counts || {}))
      if (Number.isInteger(+k) && isNum(v) && v > 0)
        mem.counts[k] = v;
    if (Number.isInteger(saved.mem?.next) && saved.mem.next >= 0)
      mem.next = saved.mem.next;
    const state = {
      unloaded: false,
      running: false,
      active: false,
      stopReason: "",
      stopFailed: false,
      fails: 0,
      lastNote: "",
      wouldSig: "",
      sess: { started: 0, claimed: 0 }
    };
    const cool = new Map;
    const cooling = (key) => (cool.get(key)?.until ?? 0) > Date.now();
    let ui = null;
    const render = () => ui?.render();
    function save() {
      if (state.unloaded)
        return;
      const persistable = clone(Object.fromEntries(Object.entries(cfg).filter(([k]) => !SESSION_ONLY.includes(k))));
      try {
        store?.setItem(KEY, JSON.stringify({ cfg: persistable, mem, live: state.running && !cfg.dryRun }));
      } catch {}
    }

    class ConnError extends Error {
    }
    function read(fresh = false) {
      const { ws, st, catalog } = core.walk(fresh);
      if (!st || !catalog)
        return null;
      return { st, catalog, mutTick: st.ssi?.last_user_mutation_tick ?? 0, wsOpen: ws?.readyState === 1, ws };
    }
    function mustRead(fresh = false) {
      const r = read(fresh);
      if (!r)
        throw new ConnError("game state not found");
      return r;
    }
    function liveBlocked() {
      if (!HAS_DOM || cfg.dryRun)
        return "";
      const r = read(true);
      if (!r)
        return "the game state was not found";
      const bad = checkGame(r.st, r.catalog);
      return bad.length ? "the game data no longer looks like what this script expects (" + bad.join("; ") + ")" : "";
    }
    const sleep = core.sleep;
    const jitter = () => {
      const lo = Math.max(0, cfg.jitterMinMs || 0), hi = Math.max(lo, cfg.jitterMaxMs || 0);
      return sleep(lo + Math.random() * (hi - lo));
    };
    let kick = null;
    const nap = (ms) => new Promise((res) => {
      function done() {
        if (kick === done)
          kick = null;
        res();
      }
      kick = done;
      sleep(ms).then(done);
    });
    function send(msg) {
      const r = mustRead(true);
      if (!r.wsOpen)
        throw new ConnError("socket not open");
      const d = core.markSend(r.mutTick);
      r.ws.send(JSON.stringify(msg));
      return d;
    }
    const waitConfirm = (pred, d0) => core.waitConfirm({ read, pred, d0, timeoutMs: cfg.timeoutMs, closed: () => {
      throw new ConnError("socket closed while waiting");
    } });
    const confirmed = (a) => a.kind === "claim" ? (r) => !(r.st.pending_results ?? []).some((p) => p.tick === a.tick) : (r) => slotOf(r.st, a.region) != null;
    const note = (line) => {
      if (line !== state.lastNote) {
        state.lastNote = line;
        console.log("[labRunner] " + line);
      }
    };
    const doneText = (a) => a.kind === "claim" ? "claimed " + a.label + (a.reward ? ": " + a.reward : "") : `started ${a.label} in ${a.regionName} (${a.pct}% success)`;
    function wouldSend(d) {
      const sig = d.actions.map((a) => JSON.stringify(a.msg)).join("|");
      if (sig === state.wouldSig)
        return;
      state.wouldSig = sig;
      for (const a of d.actions) {
        const line = "would send " + JSON.stringify(a.msg) + " — " + a.reason;
        console.log("[labRunner] " + line);
        core.ledger.add(TAG, "info", line);
      }
    }
    async function pass() {
      const r = mustRead();
      if (!r.wsOpen)
        throw new ConnError("socket not open");
      const d = decide(r.st, r.catalog, cfg, mem);
      if (cfg.dryRun) {
        wouldSend(d);
        return "idle";
      }
      if (!d.actions.some((x) => !cooling(x.key)))
        return "idle";
      await jitter();
      if (!state.running)
        return "idle";
      const r2 = mustRead(true);
      const a = decide(r2.st, r2.catalog, cfg, mem).actions.find((x) => !cooling(x.key));
      if (!a)
        return "idle";
      const d0 = send(a.msg);
      if (await waitConfirm(confirmed(a), d0)) {
        state.fails = 0;
        cool.delete(a.key);
        if (a.kind === "claim")
          state.sess.claimed++;
        else {
          state.sess.started++;
          mem.counts[a.product] = (mem.counts[a.product] ?? 0) + 1;
          if (a.index != null)
            mem.next = (a.index + 1) % cfg.list.length;
        }
        save();
        console.log("[labRunner] " + doneText(a));
        core.ledger.add(TAG, "action", doneText(a));
        return "sent";
      }
      const c = cool.get(a.key) ?? { n: 0 };
      c.n++;
      c.until = Date.now() + Math.min(600000, 30000 * 2 ** (c.n - 1));
      cool.set(a.key, c);
      core.ledger.add(TAG, "fail", `not confirmed: ${a.reason}; trying again in ${Math.round((c.until - Date.now()) / 1000)} s`);
      if (core.link().state === "open" && ++state.fails >= MAX_FAILS) {
        state.fails = 0;
        core.ledger.add(TAG, "fail", `${MAX_FAILS} commands in a row were not confirmed: the run goes on, each command on its own backoff`);
      }
      return "sent";
    }
    async function loop() {
      state.active = true;
      let errors = 0;
      while (state.running) {
        let pause = cfg.intervalMs;
        try {
          if (await pass() === "sent")
            pause = cfg.delayMs;
          errors = 0;
        } catch (e) {
          if (e instanceof ConnError) {
            note(e.message + ": waiting for the game connection");
            pause = 2000;
          } else {
            console.warn("[labRunner]", e);
            core.ledger.add(TAG, "fail", "error: " + e.message);
            if (++errors >= MAX_FAILS) {
              errors = 0;
              pause = 600000;
              core.ledger.add(TAG, "fail", `${MAX_FAILS} errors in a row: the run pauses 10 min, then goes on`);
            }
          }
        }
        if (state.running)
          await nap(pause);
      }
      state.running = false;
      state.active = false;
      if (state.unloaded)
        return;
      save();
      console.log(`[labRunner] stopped: ${state.stopReason}`);
      core.ledger.add(TAG, state.stopFailed ? "fail" : "info", `stopped: ${state.stopReason}`);
      if (state.stopFailed)
        core.notify(TAG, "Lab runner stopped", state.stopReason);
      render();
    }
    function start(opts = {}) {
      if (state.running)
        return console.warn("[labRunner] already running");
      if (state.active)
        return console.warn("[labRunner] the previous run is still finishing its step; try again in a moment");
      for (const [k, v] of Object.entries(opts)) {
        const ok = k === "dryRun" ? typeof v === "boolean" : (k in cfg) && !!VALID[k]?.(v);
        if (ok)
          cfg[k] = take(k, v);
        else
          console.warn(`[labRunner] ignored ${k}: not a setting, or not a valid value for it`);
      }
      if (!cfg.dryRun) {
        const why = liveBlocked();
        if (why) {
          cfg.dryRun = true;
          console.warn("[labRunner] Live refused: " + why + ". Starting as a dry run.");
          core.toast("Live refused: the game data changed. Started as a dry run (see the console).", "error");
          core.ledger.add(TAG, "fail", "Live refused: " + why);
        }
      }
      state.running = true;
      state.stopReason = "";
      state.stopFailed = false;
      state.fails = 0;
      state.lastNote = "";
      state.wouldSig = "";
      cool.clear();
      state.sess.started = state.sess.claimed = 0;
      save();
      console.log(`[labRunner] start (${cfg.dryRun ? "DRY RUN: start({ dryRun: false }) to send" : "LIVE"})`);
      core.ledger.add(TAG, "info", `started (${cfg.dryRun ? "dry run" : "live"}): ${cfg.mode === "list" ? "custom list" : cfg.mode === "modules" ? "module fabrication" : "process study"}, ${cfg.tierMode === "best" ? "best value tier" : "Tier " + TIERS[cfg.tierMode - 1].name}, keeps ${fmt(cfg.mdReserve)} MD`);
      loop();
      render();
    }
    function stop() {
      if (state.running) {
        state.stopReason = "stopped by you";
        console.log("[labRunner] stopping");
      }
      state.running = false;
      kick?.();
      render();
    }
    function exportCfg() {
      return { cfg: clone(Object.fromEntries(Object.entries(cfg).filter(([k]) => !SESSION_ONLY.includes(k)))) };
    }
    function importCfg(o) {
      if (state.running && !cfg.dryRun)
        throw new Error("stop the live run first");
      const applied = [], skipped = [];
      for (const [k, v] of Object.entries(o?.cfg ?? {})) {
        if (k in cfg && !SESSION_ONLY.includes(k) && VALID[k]?.(v)) {
          cfg[k] = take(k, v);
          applied.push(k);
        } else
          skipped.push(k);
      }
      save();
      render();
      return { applied, skipped };
    }
    function resetCfg() {
      if (state.running && !cfg.dryRun)
        throw new Error("stop the live run first");
      for (const k of Object.keys(DEFAULTS2))
        if (!SESSION_ONLY.includes(k))
          cfg[k] = clone(DEFAULTS2[k]);
      save();
      render();
    }
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    const slotLine = (ix, p) => `${pname(ix, p.product)} · ${focusName(p.context)} · ${tierLabel(p.tier)} · ` + (p.remaining != null ? fmtLeft(p.remaining) + " left" : "queued");
    function summary(r) {
      const d = decide(r.st, r.catalog, cfg, mem);
      const ix = index(r.catalog);
      const rows = d.regions.map((x) => ({ name: x.name, busy: !!x.slot, catalyst: x.catalyst, text: x.slot ? slotLine(ix, x.slot) : x.start ? "ready: " + x.start.label : x.wait }));
      return { d, ix, rows, busy: rows.filter((x) => x.busy).length, total: rows.length };
    }
    function successInfo(r, sum) {
      const d = sum.d;
      const p = cfg.mode === "list" ? pick(r.st, sum.ix, cfg, mem.counts, mem.next) : null;
      const focus = p && !p.wait ? p.focus : cfg.mode === "modules" ? 1 : 0;
      const setting = p && !p.wait && p.tier !== "default" ? p.tier : cfg.tierMode;
      const pct = (t) => successPct(t, focus, d.bonus);
      const fixed = TIERS[setting - 1];
      return {
        text: fixed ? `${pct(setting - 1)}% (Tier ${fixed.name})` : "Tier " + TIERS.map((k, t) => `${k.name} ${pct(t)}%`).join(" · "),
        note: `${focusName(focus)}; bonus +${d.bonus}% (${d.labs} Lab${d.labs === 1 ? "" : "s"}${d.insight ? ` + ${d.insight}% Insightful` : ""}). Leaves out the Research Database megaproject bonus (+10).`
      };
    }
    function tone() {
      if (state.running)
        return cfg.dryRun ? "wait" : "run";
      return state.stopFailed ? "err" : "";
    }
    function stateText(sum) {
      if (state.running) {
        const d = sum?.d;
        const next = !d ? "running" : d.actions.length ? "next: " + d.actions[0].reason : "waiting: " + d.wait;
        return (cfg.dryRun ? "Dry run. " : "") + cap(next);
      }
      return state.stopReason ? "Stopped: " + state.stopReason : "Idle. Press Start.";
    }
    function status() {
      const r = read();
      if (!r)
        return console.error("[labRunner] game state not found");
      const sum = summary(r), info = successInfo(r, sum), t = {};
      if (sum.total)
        for (const x of sum.rows)
          t[x.name] = x.text;
      else
        t.Labs = "none built yet";
      t["Results waiting"] = sum.d.pending + (cfg.autoClaim ? "" : " (auto-claim off)");
      t.MD = `${fmt(sum.d.md)} (keeps ${fmt(cfg.mdReserve)})`;
      t.RD = fmt(sum.d.rd);
      t.Catalyst = sum.rows.map((x) => `${x.name} ${fmt(x.catalyst)}`).join(", ") || "-";
      t.Success = info.text + " · " + info.note;
      t.State = stateText(sum);
      console.table(t);
    }
    ui = createLabUi({
      core,
      hasDom: HAS_DOM,
      store,
      api: { cfg, mem, state, read, save, start, stop, exportCfg, importCfg, resetCfg, summary, successInfo, tone, stateText }
    });
    W.labRunner = {
      start,
      stop,
      status,
      panel: ui.panel,
      read,
      cfg,
      exportCfg,
      importCfg,
      resetCfg,
      get running() {
        return state.running;
      },
      get active() {
        return state.active;
      },
      get stopReason() {
        return state.stopReason;
      },
      get mem() {
        return mem;
      },
      _decide: (st, catalog, cfgIn = cfg, memIn = mem) => decide(st, catalog, cfgIn, memIn),
      _unload: () => {
        state.unloaded = true;
        state.running = false;
        kick?.();
        if (HAS_DOM)
          ui.unmountUi();
      }
    };
    if (HAS_DOM)
      (async () => {
        while (!document.querySelector(".primary-navigation") || !read()) {
          if (state.unloaded)
            return;
          await sleep(500);
        }
        if (state.unloaded)
          return;
        ui.mountUi();
        if (cfg.keepLive && saved.live === true && !state.running)
          start({ dryRun: false });
        console.log('[labRunner] ready (live by default). Open "Lab" in the sidebar, or labRunner.status() / labRunner.start() (live) / labRunner.start({ dryRun: true })');
      })();
    return W.labRunner;
  }

  // src/entries/lab.js
  boot("Lab runner", createLabRunner);

  // src/features/autosell/jobs.js
  var MAX_FAILS2 = 5;
  function createAutoSellJobs({ core, store, getRenderAll, onMoveJob }) {
    const { regionName } = core;
    const cfg = { cycleMs: 1000, confirmMs: 1e4, jitterMs: 450, backoffMs: 5000, bidWaitMs: 24 * 3600 * 1000, switchFloorPct: 90 };
    const usd = (c) => "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const num = core.ui.num;
    const profitTxt = (c) => (c < 0 ? "−" : "") + usd(Math.abs(c));
    const toInt = core.toInt;
    const KEY = "autoSell.v1";
    const TAG = "AS";
    const sleep = core.sleep;
    let catRef = null, itemMap = null;
    function itemOf(catalog, id) {
      if (catalog !== catRef) {
        catRef = catalog;
        itemMap = new Map((catalog?.items ?? []).map((i) => [i.id, i]));
      }
      return itemMap.get(id);
    }
    const loadOf = (it, st) => Math.floor((core.courierCU?.(st) ?? 1e4) / Math.max(1, it?.cargo_weight || 1));
    const runValue = (d, job, r) => d.price / d.amount * Math.min(loadOf(itemOf(r.catalog, d.item), r.st), d.amount, job.left ?? Infinity);
    let recRef = null, costMap = null;
    function unitCost(catalog, id) {
      catalog = catalog ?? recRef;
      if (!catalog)
        return 0;
      if (catalog !== recRef) {
        recRef = catalog;
        costMap = new Map;
      }
      if (costMap.has(id))
        return costMap.get(id);
      const base = (i) => itemOf(catalog, i)?.base_value ?? 0;
      let best = null;
      for (const rc of catalog.recipes ?? []) {
        const out = (rc.outputs ?? []).find((o) => o.item === id);
        if (!out || !(out.amount > 0))
          continue;
        const inCost = (rc.inputs ?? []).reduce((s, x) => s + x.amount * base(x.item), 0);
        const outValue = (rc.outputs ?? []).reduce((s, o) => s + o.amount * base(o.item), 0);
        const c = outValue > 0 ? inCost * base(id) / outValue : inCost / out.amount;
        if (best == null || c < best)
          best = c;
      }
      costMap.set(id, best ?? 0);
      return best ?? 0;
    }
    const jobs = new Map;
    const state = { unloaded: false };
    let loopOn = false, wake = null;

    class ConnError extends Error {
    }
    const nameOf = (r, id) => itemOf(r?.catalog, id)?.name ?? "item " + id;
    function clean(j) {
      if (!j || !Number.isFinite(+j.deal) || !Number.isFinite(+j.item))
        return null;
      return {
        deal: +j.deal,
        item: +j.item,
        region: toInt(j.region, 0, 99, 0),
        unit: Math.max(0, Number(j.unit) || 0),
        unit0: Math.max(0, Number(j.unit0 ?? j.unit) || 0),
        left: j.left == null ? null : toInt(j.left, 1, 1e9, null),
        sold: toInt(j.sold, 0, 1000000000000, 0),
        keep: toInt(j.keep, 0, 1000000000000, 0),
        fullLoads: !!j.fullLoads,
        expiresAt: Number.isFinite(+j.expiresAt) ? +j.expiresAt : 0,
        revenue: toInt(j.revenue, 0, 1000000000000000, 0),
        cogs: toInt(j.cogs, 0, 1000000000000000, 0),
        lot: toInt(j.lot, 0, 1000000000000, 0),
        from: Number.isFinite(j.from) ? j.from : null,
        waitSince: toInt(j.waitSince, 0, 1000000000000000, 0),
        fails: 0,
        retryAt: 0,
        status: "Starting",
        tone: "",
        last: 0
      };
    }
    function save() {
      try {
        store?.setItem(KEY, JSON.stringify({ jobs: [...jobs.values()].map(({ deal, item, region, unit, unit0, left, sold, revenue, cogs, lot, keep, fullLoads, expiresAt, from, waitSince }) => ({ deal, item, region, unit, unit0, left, sold, revenue, cogs, lot, keep, fullLoads, expiresAt, from, waitSince })) }));
      } catch {}
    }
    function restore() {
      try {
        const o = JSON.parse(store?.getItem(KEY) || "null");
        for (const j of Array.isArray(o?.jobs) ? o.jobs : []) {
          const c = clean(j);
          if (c && jobs.size < 50)
            jobs.set(c.deal, c);
        }
      } catch {}
    }
    function read(fresh = false) {
      const { ws, st, catalog, deals } = core.walk(fresh);
      if (!st || !catalog)
        return null;
      core.seeTick(st.ssi?.last_user_mutation_tick);
      return { st, catalog, deals, ws, wsOpen: ws?.readyState === 1, tick: core.nowTick(), shipId: st.next_shipment_id ?? 0, mutTick: st.ssi?.last_user_mutation_tick ?? 0 };
    }
    const profitOf = (job) => job.revenue - job.cogs;
    function estProfitOf(job, r) {
      const togo = Math.min(job.left ?? Infinity, job.lot || (job.left ?? 0));
      return Math.round(profitOf(job) + (job.unit - unitCost(r?.catalog, job.item)) * togo);
    }
    function decide(job, r) {
      if (job.left != null && job.left < 1)
        return { kind: "end", why: "target reached" };
      const tick = r.tick || 0;
      const floor = Math.max(unitCost(r.catalog, job.item), (job.unit0 ?? job.unit ?? 0) * cfg.switchFloorPct / 100), name = nameOf(r, job.item);
      const noBid = (why) => job.waitSince && r.now != null && r.now - job.waitSince >= cfg.bidWaitMs ? { kind: "end", why: "no " + name + " bid at ≥ " + usd(floor) + " for 24 h" } : { kind: "wait", why, tone: "muted", noBid: true };
      if (!Array.isArray(r.deals)) {
        if (tick && job.expiresAt && tick > job.expiresAt + 4)
          return noBid("bid expired: open the Market page so it can pick another bid");
        return { kind: "wait", why: "Market board not loaded (open the Market page once)" };
      }
      const deal = r.deals.find((d) => d.id === job.deal);
      if (!deal || deal.side !== "Sell") {
        let best = null;
        for (const d of r.deals) {
          if (d.side !== "Sell" || d.item !== job.item || d.region !== job.region || r.taken?.has(d.id) || r.st.standing_fills?.[d.id])
            continue;
          if (!(d.amount > 0) || tick && d.expires_at && d.expires_at <= tick || d.price / d.amount < floor)
            continue;
          const v = runValue(d, job, r), bv = best && runValue(best, job, r);
          if (!best || v > bv || v === bv && d.price / d.amount > best.price / best.amount)
            best = d;
        }
        return best ? { kind: "switch", deal: best } : noBid("waiting for a " + name + " bid at ≥ " + usd(floor) + " in " + regionName(job.region));
      }
      if (r.st.standing_fills?.[job.deal])
        return { kind: "wait", why: "the game's own auto-ship is running on this bid" };
      const it = itemOf(r.catalog, deal.item);
      const load = loadOf(it, r.st);
      const stock = r.st.stock?.[deal.region]?.[deal.item] ?? 0;
      const keep = Math.max(job.keep, deal.region === 0 ? Number(r.reserved?.[deal.item]) || 0 : 0);
      const spare = Math.floor(stock - keep);
      const want = Math.min(load, job.left ?? Infinity, deal.amount);
      const n = Math.min(want, spare);
      if (n < 1)
        return { kind: "wait", why: "waiting for " + (it?.name ?? "stock") + (keep ? " above " + num(keep) + (keep > job.keep ? " (reserved)" : "") : "") + " in stock", tone: "muted" };
      if (job.fullLoads && n < want)
        return { kind: "wait", why: "waiting for a full load (" + num(n) + " of " + num(want) + ")", tone: "muted" };
      const ready = r.st.courier_ready_at ?? 0;
      if (tick && tick < ready)
        return { kind: "wait", why: "courier ready in " + Math.max(1, Math.ceil((ready - tick) / 2)) + " s", tone: "good" };
      if (r.now != null && r.now < job.retryAt)
        return { kind: "wait", why: "retrying in " + Math.ceil((job.retryAt - r.now) / 1000) + " s", tone: "warn" };
      return { kind: "send", n, deal };
    }
    function endJob(job, why, kind = "info") {
      if (!jobs.delete(job.deal))
        return;
      save();
      const name = nameOf(read(), job.item);
      core.ledger.add(TAG, kind, "auto ship " + name + " ended: " + why + " (" + num(job.sold) + " sold)" + (job.sold ? ", profit " + profitTxt(profitOf(job)) : ""));
      core.toast("Auto ship " + name + " ended: " + why, kind === "fail" ? "error" : "info");
      getRenderAll()();
    }
    function moveJob(job, d, r) {
      const { deal: old, unit: oldUnit } = job, name = nameOf(r, job.item);
      jobs.delete(old);
      Object.assign(job, { from: old, deal: d.id, unit: d.price / d.amount, lot: d.amount, expiresAt: d.expires_at, region: d.region, fails: 0, retryAt: 0, waitSince: 0 });
      jobs.set(d.id, job);
      save();
      core.ledger.add(TAG, "info", "auto ship " + name + " moved: bid #" + old + " @ " + usd(oldUnit) + " → #" + d.id + " @ " + usd(job.unit));
      core.toast("Auto ship " + name + ": moved to a bid at " + usd(job.unit), "info");
      onMoveJob(old, d.id);
      getRenderAll()();
    }
    async function send(job, d, n) {
      const r = read(true);
      if (!r)
        throw new ConnError("game state not found");
      if (!r.wsOpen)
        throw new ConnError("socket not open");
      const id0 = r.shipId;
      const d0 = core.markSend(r.mutTick);
      const unit = d.price / d.amount;
      r.ws.send(JSON.stringify({ type: "FillDeal", deal: d.id, amount: n >= d.amount ? null : n, hire: null, region: d.region, courier: true }));
      const ok = await core.waitConfirm({
        read,
        d0,
        timeoutMs: cfg.confirmMs,
        pred: (x) => x.shipId > id0,
        closed: () => {
          throw new ConnError("socket closed while waiting");
        }
      });
      if (!ok) {
        const after = read();
        if (after && after.st.courier_ready_at > after.tick) {
          job.status = "courier was taken: waiting";
          job.tone = "muted";
          return false;
        }
        if (core.link().state !== "open") {
          job.status = "waiting for the game connection";
          job.tone = "muted";
          return false;
        }
        job.fails++;
        job.retryAt = Date.now() + Math.min(60000, cfg.backoffMs * 2 ** job.fails);
        core.ledger.add(TAG, "fail", "not confirmed: sell " + num(n) + " " + nameOf(r, job.item) + " (" + job.fails + "/" + MAX_FAILS2 + ")");
        if (job.fails >= MAX_FAILS2) {
          job.fails = 0;
          job.retryAt = Date.now() + 600000;
          core.ledger.add(TAG, "fail", "the server did not apply " + MAX_FAILS2 + " sends in a row: this job retries every 10 min");
        }
        return false;
      }
      job.fails = 0;
      job.retryAt = 0;
      job.last = Date.now();
      job.sold += n;
      if (job.left != null)
        job.left -= n;
      job.lot = Math.max(0, job.lot - n);
      const cost = unitCost(r.catalog, job.item) * n;
      job.revenue += Math.round(unit * n);
      job.cogs += Math.round(cost);
      save();
      core.ledger.add(TAG, "action", "auto ship " + num(n) + " " + nameOf(r, job.item) + " @ " + usd(unit) + " = " + usd(unit * n) + (cost ? ", profit " + profitTxt(unit * n - cost) : ""), { dMoney: Math.round(unit * n / 100) });
      return true;
    }
    function jobOrder(runs) {
      const top = Math.max(0, ...runs.map(([, v]) => v)), band = (v) => top > 0 && v >= top * 0.9;
      return runs.sort((a, z) => Number(band(z[1])) - Number(band(a[1])) || (band(a[1]) ? a[0].last - z[0].last : z[1] - a[1]) || a[0].last - z[0].last).map(([j]) => j);
    }
    async function cycle() {
      const r = read();
      if (!r) {
        for (const j of jobs.values()) {
          j.status = "Waiting for the game";
          j.tone = "muted";
        }
        return;
      }
      r.now = Date.now();
      r.reserved = core.reserves?.merged?.()?.items ?? {};
      const runOf = (j) => {
        const d = Array.isArray(r.deals) ? r.deals.find((x) => x.id === j.deal) : null;
        return d?.side === "Sell" && d.amount > 0 ? runValue(d, j, r) : 0;
      };
      const order = jobOrder([...jobs.values()].map((j) => [j, runOf(j)]));
      let sent = false, wantedCourier = false;
      for (const job of order) {
        if (state.unloaded || !jobs.has(job.deal))
          continue;
        const live = Array.isArray(r.deals) ? r.deals.find((d) => d.id === job.deal) : null;
        if (live?.side === "Sell")
          job.lot = live.amount;
        r.taken = new Set([...jobs.keys()].filter((id) => id !== job.deal));
        const v = decide(job, r);
        const was = job.waitSince;
        job.waitSince = v.noBid ? job.waitSince || r.now : 0;
        if (!was !== !job.waitSince)
          save();
        if (v.kind === "switch") {
          moveJob(job, v.deal, r);
          continue;
        }
        if (v.kind === "end") {
          endJob(job, v.why);
          continue;
        }
        if (v.kind === "wait") {
          job.status = v.why.charAt(0).toUpperCase() + v.why.slice(1);
          job.tone = v.tone || "muted";
          continue;
        }
        wantedCourier = true;
        if (sent) {
          job.status = "Waiting for the courier";
          job.tone = "good";
          continue;
        }
        const release = core.courier?.tryAcquire ? core.courier.tryAcquire("autoSell") : () => {};
        if (!release) {
          job.status = "Waiting for the courier";
          job.tone = "good";
          continue;
        }
        let ok = false;
        try {
          if (cfg.jitterMs)
            await sleep(150 + Math.random() * cfg.jitterMs);
          if (state.unloaded || !jobs.has(job.deal))
            continue;
          job.status = "Shipping";
          job.tone = "good";
          getRenderAll()();
          ok = await send(job, v.deal, v.n);
        } finally {
          release(!!ok);
        }
        sent = true;
        const x = read(true);
        if (x) {
          r.st = x.st;
          r.tick = x.tick;
          r.deals = x.deals ?? r.deals;
        }
      }
      if (!wantedCourier)
        core.courier?.clearWaiting?.("autoSell");
    }
    async function loop() {
      if (loopOn)
        return;
      loopOn = true;
      try {
        while (!state.unloaded && jobs.size) {
          try {
            await cycle();
          } catch (e) {
            if (!(e instanceof ConnError))
              console.error("[autoSell]", e);
            for (const j of jobs.values()) {
              j.status = "Connection lost: " + (e.message || e);
              j.tone = "warn";
            }
            getRenderAll()();
            await sleep(5000);
          }
          getRenderAll()();
          await new Promise((res) => {
            wake = res;
            core.sleepWake(cfg.cycleMs).then(res);
          });
          wake = null;
        }
      } finally {
        loopOn = false;
        getRenderAll()();
      }
    }
    function start({ deal, total = null, keep = 0, fullLoads = false } = {}) {
      const r = read();
      const d = Array.isArray(r?.deals) ? r.deals.find((x) => x.id === +deal) : null;
      const prev = jobs.get(+deal);
      if (!d && !prev)
        throw new Error("bid " + deal + " not found (open the Market page)");
      const base = prev ?? clean({ deal: d.id, item: d.item, region: d.region, unit: d.price / d.amount, expiresAt: d.expires_at });
      if (!base)
        throw new Error("bad bid");
      if (d && d.side !== "Sell")
        throw new Error("bid " + deal + " is an ask: auto ship sells into bids only");
      if (d)
        base.lot = d.amount;
      base.left = total == null ? null : toInt(total, 1, 1e9, null);
      base.keep = toInt(keep, 0, 1000000000000, 0);
      base.fullLoads = !!fullLoads;
      base.fails = 0;
      base.retryAt = 0;
      jobs.set(base.deal, base);
      save();
      core.ledger.add(TAG, "info", (prev ? "updated" : "started") + " auto ship " + nameOf(r, base.item) + " @ " + usd(base.unit) + (base.left == null ? ", until stopped" : ", " + num(base.left) + " to sell") + (base.keep ? ", keeping " + num(base.keep) : ""));
      loop();
      getRenderAll()();
      return base.deal;
    }
    function stop(deal) {
      const list = deal == null ? [...jobs.values()] : [jobs.get(+deal)].filter(Boolean);
      for (const j of list)
        endJob(j, "stopped");
      return list.length;
    }
    const publicJob = (j, r) => ({
      deal: j.deal,
      from: j.from ?? null,
      item: j.item,
      region: j.region,
      unit: j.unit,
      unit0: j.unit0,
      left: j.left,
      sold: j.sold,
      keep: j.keep,
      fullLoads: j.fullLoads,
      status: j.status,
      revenue: j.revenue,
      cost: j.cogs,
      profit: profitOf(j),
      estProfit: estProfitOf(j, r)
    });
    const listJobs = () => {
      const r = read();
      return [...jobs.values()].map((j) => publicJob(j, r));
    };
    const status = () => listJobs().map((j) => nameOf(read(), j.item) + " #" + j.deal + ": " + num(j.sold) + " sold, " + (j.left == null ? "until stopped" : num(j.left) + " left") + ", profit " + profitTxt(j.profit) + " (est. " + profitTxt(j.estProfit) + ") - " + j.status).join(`
`) || "no jobs";
    const items = () => [...new Set([...jobs.values()].map((j) => j.item))];
    return {
      cfg,
      jobs,
      state,
      usd,
      num,
      profitTxt,
      itemOf,
      nameOf,
      loadOf,
      unitCost,
      profitOf,
      estProfitOf,
      read,
      decide,
      jobOrder,
      start,
      stop,
      listJobs,
      status,
      items,
      restore,
      loop,
      wakeUp: () => wake?.()
    };
  }

  // src/features/autosell/ui.js
  function createAutoSellUi({ core, hasDom, jobsApi }) {
    const { h, regionName, toInt } = core;
    const { jobs, state, usd, num, profitTxt, itemOf, nameOf, loadOf, unitCost, profitOf, estProfitOf, read, start, stop } = jobsApi;
    const fiberKey = (el) => {
      const k = Object.keys(el).find((x) => x.startsWith("__reactFiber$"));
      return k ? el[k]?.key : null;
    };
    let styleEl = null, modal = null, panelEl = null, panelSig = "", obs = null, passTimer = 0, tickTimer = 0, mounted = false;
    const CSS = '.as-btn{margin-right:6px}.as-btn.on::before{content:"";display:inline-block;width:6px;height:6px;border-radius:50%;background:#3fb950;margin-right:6px;vertical-align:middle}' + ".as-modal .as-note{margin-top:6px}.as-modal input[type=number]:disabled{opacity:.5}.as-neg{color:#f85149}.as-panel tfoot td{font-weight:600}";
    function dealRow(tr) {
      const id = +fiberKey(tr);
      return Number.isFinite(id) && tr.querySelector(".side-pill.bid") ? id : null;
    }
    function inject() {
      if (!hasDom || state.unloaded)
        return;
      for (const tr of document.querySelectorAll(".market-table tbody tr")) {
        const id = dealRow(tr);
        let btn = tr.querySelector(".as-btn");
        if (id == null) {
          btn?.remove();
          continue;
        }
        const td = tr.lastElementChild;
        if (!td)
          continue;
        if (!btn) {
          btn = h("button", { type: "button", class: "as-btn" }, "Auto ship");
          btn.addEventListener("click", (e) => {
            e.stopPropagation();
            openMenu(+btn.dataset.deal, btn);
          });
          td.insertBefore(btn, td.firstChild);
        }
        btn.dataset.deal = String(id);
        const on = jobs.has(id);
        btn.classList.toggle("on", on);
        const t = on ? "Auto ship is running on this bid: click to edit or stop" : "Sell this bid automatically: ships again every time the courier is free";
        if (btn.title !== t)
          btn.title = t;
      }
      injectPanel();
    }
    let panelRefs = new Map;
    function injectPanel() {
      const marketSection = document.querySelector(".market-table")?.closest("section.panel");
      if (!marketSection || !jobs.size) {
        panelEl?.remove();
        panelEl = null;
        panelSig = "";
        panelRefs.clear();
        return;
      }
      const r = read();
      const sig = [...jobs.keys()].join(",");
      if (!panelEl?.isConnected || sig !== panelSig) {
        panelSig = sig;
        panelRefs = new Map;
        const tr = [...jobs.values()].map((j) => {
          const ref = { sold: h("td", { class: "num" }), left: h("td", { class: "num" }), est: h("td", { class: "num" }), act: h("td", { class: "num" }), badge: h("span", { class: "badge" }) };
          panelRefs.set(j.deal, ref);
          return h("tr", {}, h("td", {}, nameOf(r, j.item)), h("td", { class: "muted" }, regionName(j.region)), h("td", { class: "num muted" }, usd(j.unit)), ref.sold, ref.left, ref.est, ref.act, h("td", { class: "nowrap" }, ref.badge), h("td", { class: "num" }, h("span", { class: "row-actions" }, h("button", { type: "button", onclick: () => openMenu(j.deal) }, "Edit"), h("button", { type: "button", onclick: () => stop(j.deal) }, "Stop"))));
        });
        const tot = { est: h("td", { class: "num" }), act: h("td", { class: "num" }) };
        if (jobs.size > 1)
          panelRefs.set("tot", tot);
        panelEl?.remove();
        panelEl = h("section", { class: "panel as-panel" }, h("div", { class: "panel-head" }, h("h2", {}, "Auto ship (IC Autopilot)"), h("span", { class: "spacer" }), h("span", { class: "muted as-count" })), h("div", { class: "panel-body" }, h("div", { class: "table-bleed" }, h("table", { class: "data-table steady autoship-table" }, h("thead", {}, h("tr", {}, ...["Item", "Route", "Unit", "Sold", "Left", "Est. profit", "Actual profit", "Status", ""].map((t, i) => h("th", { class: i >= 2 && i <= 6 ? "num" : "", ...i === 5 ? { title: "What the job makes in the end: the actual profit so far plus the margin on what it still has to ship (the target, or the part of the bid that is still open)" } : i === 6 ? { title: "What the units shipped so far earned, minus what they cost to make. Booked when a shipment is sent; the money lands with the shipment" } : {} }, t)))), h("tbody", {}, ...tr), ...jobs.size > 1 ? [h("tfoot", {}, h("tr", {}, h("td", {}, "Total"), h("td", {}), h("td", {}), h("td", {}), h("td", {}), tot.est, tot.act, h("td", {}), h("td", {})))] : [])), h("p", { class: "panel-note" }, "Ships from here, so it only works while this tab is open and online. The game's own auto-ship slot is not used. Cost of a unit is its recipe's inputs at base value (raw materials are free), so profit is an estimate.")));
      }
      if (panelEl.nextElementSibling !== marketSection)
        marketSection.parentNode.insertBefore(panelEl, marketSection);
      const set = (el, t) => {
        if (el.textContent !== t)
          el.textContent = t;
      };
      set(panelEl.querySelector(".as-count"), jobs.size + " running · no slot limit");
      const money = (el, c) => {
        set(el, profitTxt(c));
        const cls = c < 0 ? "num as-neg" : "num";
        if (el.className !== cls)
          el.className = cls;
      };
      let totEst = 0, totAct = 0;
      for (const j of jobs.values()) {
        const ref = panelRefs.get(j.deal);
        if (!ref)
          continue;
        set(ref.sold, num(j.sold));
        set(ref.left, j.left == null ? "Until stopped" : num(j.left));
        const est = estProfitOf(j, r), act = profitOf(j);
        totEst += est;
        totAct += act;
        money(ref.est, est);
        money(ref.act, act);
        set(ref.badge, j.status);
        const cls = "badge " + (j.tone === "good" ? "good" : "");
        if (ref.badge.className !== cls)
          ref.badge.className = cls;
      }
      const tot = panelRefs.get("tot");
      if (tot) {
        money(tot.est, totEst);
        money(tot.act, totAct);
      }
    }
    function closeMenu(restore = true) {
      if (!modal)
        return;
      const { el, from, onKey } = modal;
      removeEventListener("keydown", onKey, true);
      el.remove();
      modal = null;
      if (restore && from?.isConnected)
        from.focus();
    }
    function openMenu(dealId, from = null) {
      if (!hasDom || state.unloaded)
        return;
      closeMenu(false);
      const r = read();
      const live = Array.isArray(r?.deals) ? r.deals.find((d) => d.id === dealId) : null;
      const job = jobs.get(dealId);
      if (!live && !job) {
        core.toast("That bid is gone", "error");
        return;
      }
      const item = job?.item ?? live.item, region = job?.region ?? live.region;
      const lot = live?.amount ?? Math.max(job?.left ?? 1, 1);
      const unit = live ? live.price / live.amount : job.unit;
      const it = itemOf(r?.catalog, item);
      const name = it?.name ?? "item " + item;
      const load = loadOf(it, r?.st);
      const cpu = unitCost(r?.catalog, item);
      const total = h("input", { type: "number", inputMode: "numeric", min: "1", max: String(lot), value: String(job?.left ?? lot), "aria-label": "Total to sell" });
      const keep = h("input", { type: "number", inputMode: "numeric", min: "0", value: String(job?.keep ?? 0), "aria-label": "Keep in stock" });
      const untilStopped = h("input", { type: "checkbox", checked: job ? job.left == null : true });
      const full = h("input", { type: "checkbox", checked: !!job?.fullLoads });
      const clamp = (el, lo, hi) => {
        el.value = String(toInt(el.value, lo, hi, lo));
      };
      const step = (el, d, lo, hi) => h("button", { type: "button", onclick: () => {
        el.value = String(toInt(Number(el.value || 0) + d, lo, hi, lo));
        sync();
      } }, (d > 0 ? "+" : "−") + (Math.abs(d) >= 1000 ? Math.abs(d) / 1000 + "k" : Math.abs(d)));
      const bulk = (el, lo, hi, maxLabel, maxVal) => h("div", { class: "stepper-bulk" }, ...[-1e4, -1000, -100, 100, 1000, 1e4].map((d) => step(el, d, lo, hi)), h("span", { class: "stepper-scale" }, h("button", { type: "button", title: maxLabel, onclick: () => {
        el.value = String(maxVal);
        sync();
      } }, "Max")));
      const recv = h("td", { class: "num" }), estCell = h("td", { class: "num" }), stockCell = h("td", { class: "num" });
      const totalRow = h("div", { class: "field" }, h("label", {}, "Total to sell (lot of " + num(lot) + ")"), total, bulk(total, 1, lot, "Fill quantity to the lot", lot));
      function sync() {
        total.disabled = untilStopped.checked;
        totalRow.style.opacity = untilStopped.checked ? ".5" : "";
        const n = untilStopped.checked ? lot : toInt(total.value, 1, lot, lot);
        recv.textContent = (untilStopped.checked ? "Up to " : "") + usd(unit * n);
        estCell.textContent = (untilStopped.checked ? "Up to " : "") + profitTxt(Math.round((unit - cpu) * n));
        const x = read();
        stockCell.textContent = num(x?.st.stock?.[region]?.[item] ?? 0);
      }
      total.addEventListener("input", sync);
      untilStopped.addEventListener("change", sync);
      total.addEventListener("blur", () => {
        clamp(total, 1, lot);
        sync();
      });
      keep.addEventListener("blur", () => {
        clamp(keep, 0, 1000000000000);
      });
      const confirm = h("button", { type: "button", class: "primary", "data-modal-confirm": "true", onclick: () => {
        try {
          start({ deal: dealId, total: untilStopped.checked ? null : toInt(total.value, 1, lot, lot), keep: toInt(keep.value, 0, 1000000000000, 0), fullLoads: full.checked });
          closeMenu();
        } catch (e) {
          core.toast(String(e.message || e), "error");
        }
      } }, job ? "Update auto ship" : "Start auto ship");
      const strip = job ? h("div", { class: "autoship-strip" }, h("span", { class: "badge good" }, "Auto-shipping"), h("span", { class: "muted" }, num(job.sold) + " sold · " + profitTxt(profitOf(job)) + " profit"), h("button", { type: "button", onclick: () => {
        stop(dealId);
        closeMenu();
      } }, "Stop auto ship")) : null;
      const el = h("div", { class: "modal-backdrop as-modal" }, h("div", { class: "modal", role: "dialog", "aria-label": "Auto ship " + name }, h("div", { class: "modal-head" }, h("button", { type: "button", class: "modal-x", title: "Close", "aria-label": "Close", onclick: () => closeMenu() }, "×"), h("h3", {}, "Auto ship " + name)), h("div", { class: "modal-body" }, ...strip ? [strip] : [], totalRow, h("div", { class: "field check-row" }, h("label", { class: "inline-check" }, untilStopped, h("span", {}, "Until stopped")), h("span", { class: "hint" }, "Ships again each time the courier is free. Waits for more when you run out of " + name + ". Moves to the best bid for the same item in this region when this one is gone, and stops after 24 h with no bid.")), h("div", { class: "field" }, h("label", {}, "Keep in stock"), keep, h("div", { class: "hint as-note" }, "Never ships the last units of " + name + ": they stay in stock.")), h("div", { class: "field check-row" }, h("label", { class: "inline-check" }, full, h("span", {}, "Full courier loads only")), h("span", { class: "hint" }, "Waits for " + num(load) + " " + name + " (one free courier run) instead of shipping what is there.")), h("table", { class: "data-table stats" }, h("tbody", {}, h("tr", {}, h("td", { class: "muted" }, "Unit price"), h("td", { class: "num" }, usd(unit))), h("tr", {}, h("td", { class: "muted" }, "You receive in total"), recv), h("tr", {}, h("td", { class: "muted", title: "The inputs of the recipe that makes it, at base value. Raw materials cost nothing to extract." }, "Est. cost per unit"), h("td", { class: "num" }, usd(cpu))), h("tr", {}, h("td", { class: "muted" }, job ? "Est. profit on the rest" : "Est. profit in total"), estCell), ...job ? [h("tr", {}, h("td", { class: "muted" }, "Actual profit so far"), h("td", { class: "num" }, profitTxt(profitOf(job))))] : [], h("tr", {}, h("td", { class: "muted" }, "In stock"), stockCell), h("tr", {}, h("td", { class: "muted" }, "Region"), h("td", { class: "num" }, regionName(region))), h("tr", {}, h("td", { class: "muted" }, "Cargo each"), h("td", { class: "num" }, (it?.cargo_weight ?? "?") + " CU")))), h("div", { class: "hint" }, "Goods leave in courier shipments. You are paid as each shipment is complete. The game's own auto-ship slot is not used.")), h("div", { class: "modal-actions" }, h("button", { type: "button", onclick: () => closeMenu() }, "Cancel"), confirm)));
      el.addEventListener("mousedown", (e) => {
        if (e.target === el)
          closeMenu();
      });
      const onKey = (e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          e.preventDefault();
          closeMenu();
        }
      };
      addEventListener("keydown", onKey, true);
      modal = { el, from, onKey, deal: dealId };
      document.body.append(el);
      sync();
      (untilStopped.checked ? keep : total).focus();
    }
    const renderAll = () => {
      if (mounted && !state.unloaded) {
        clearTimeout(passTimer);
        passTimer = setTimeout(inject, 60);
      }
    };
    function mountUi() {
      mounted = true;
      styleEl = h("style", { id: "as-style" }, CSS);
      document.head.append(styleEl);
      obs = core.ui.onDom(renderAll);
      tickTimer = setInterval(inject, 1000);
      inject();
    }
    function unmountUi() {
      mounted = false;
      obs?.();
      obs = null;
      clearInterval(tickTimer);
      clearTimeout(passTimer);
      closeMenu(false);
      styleEl?.remove();
      panelEl?.remove();
      styleEl = panelEl = null;
      if (typeof document !== "undefined" && document.querySelectorAll)
        document.querySelectorAll(".as-btn").forEach((b) => b.remove());
    }
    return { renderAll, mountUi, unmountUi, openMenu, onBidGone: (old, next) => {
      if (modal && (modal.deal === old || modal.deal === next))
        closeMenu(false);
    } };
  }

  // src/features/autosell/index.js
  function createAutoSell(core) {
    const W = typeof window !== "undefined" ? window : globalThis;
    if (!core)
      throw new Error("the shared core did not load");
    const HAS_DOM = typeof document !== "undefined" && !!document.body;
    const store = (() => {
      try {
        return W.localStorage ?? null;
      } catch {
        return null;
      }
    })();
    if (W.autoSell?._unload)
      W.autoSell._unload();
    let ui = null;
    const jobsApi = createAutoSellJobs({
      core,
      store,
      getRenderAll: () => ui?.renderAll ?? (() => {}),
      onMoveJob: (old, next) => ui?.onBidGone(old, next)
    });
    ui = createAutoSellUi({ core, hasDom: HAS_DOM, jobsApi });
    W.autoSell = {
      start: jobsApi.start,
      stop: jobsApi.stop,
      jobs: jobsApi.listJobs,
      status: jobsApi.status,
      items: jobsApi.items,
      open: ui.openMenu,
      cfg: jobsApi.cfg,
      get running() {
        return jobsApi.jobs.size > 0;
      },
      _decide: jobsApi.decide,
      _unitCost: jobsApi.unitCost,
      _order: jobsApi.jobOrder,
      _unload() {
        jobsApi.state.unloaded = true;
        jobsApi.jobs.clear();
        jobsApi.wakeUp();
        ui.unmountUi();
      }
    };
    jobsApi.restore();
    if (HAS_DOM)
      (async () => {
        while (!document.querySelector(".primary-navigation") || !jobsApi.read()) {
          if (jobsApi.state.unloaded)
            return;
          await core.sleep(500);
        }
        if (jobsApi.state.unloaded)
          return;
        ui.mountUi();
        if (jobsApi.jobs.size) {
          core.ledger.add("AS", "info", "resumed " + jobsApi.jobs.size + " auto ship job" + (jobsApi.jobs.size > 1 ? "s" : "") + " from the last session");
          jobsApi.loop();
        }
        console.log('[autoSell] ready: "Auto ship" button on every bid in the Market table, or autoSell.start({ deal, total, keep })');
      })();
    return W.autoSell;
  }

  // src/entries/auto-ship.js
  boot("Auto ship", createAutoSell);

  // src/features/autowithdraw.js
  function createAutoWithdraw(core) {
    const W = typeof window !== "undefined" ? window : globalThis;
    if (!core)
      throw new Error("the shared core did not load");
    const HAS_DOM = typeof document !== "undefined" && !!document.body;
    const store = (() => {
      try {
        return W.localStorage ?? null;
      } catch {
        return null;
      }
    })();
    const KEY = "autoWithdraw.v1";
    const TAG = "AW";
    if (W.autoWithdraw?._unload)
      W.autoWithdraw._unload();
    let unloaded = false;
    const sleep = core.sleep;
    const { regionName } = core;
    const MAX_FAILS = 5;
    const cfg = { cycleMs: 1000, confirmMs: 1e4, jitterMs: 450, backoffMs: 5000 };
    const num = core.ui.num;
    const keyOf = (region, item) => region + ":" + item;
    const toInt = core.toInt;
    const itemOf = (catalog, id) => (catalog?.items ?? []).find((i) => i.id === id);
    const nameOf = (r, id) => itemOf(r?.catalog, id)?.name ?? "item " + id;
    const loadOf = (it, st) => Math.floor((core.courierCU?.(st) ?? 1e4) / Math.max(1, it?.cargo_weight || 1));
    const atExchange = (st, region, item) => st?.exchange?.[String(region)]?.[String(item)]?.units ?? 0;
    const dueOf = (st, region, item) => (st?.deliveries_due ?? []).find((d) => d.region === region && d.item === item)?.amount ?? 0;
    const jobs = new Map;
    function clean(j) {
      if (!j || !Number.isFinite(+j.item))
        return null;
      return { region: toInt(j.region, 0, 3, 0), item: +j.item, keep: toInt(j.keep, 0, 1000000000000, 0), moved: toInt(j.moved, 0, 1000000000000000, 0), fails: 0, retryAt: 0, status: "Starting", tone: "" };
    }
    function save() {
      core.settings(KEY).save({ jobs: [...jobs.values()].map(({ region, item, keep, moved }) => ({ region, item, keep, moved })) });
    }
    function restore() {
      const o = core.settings(KEY).load();
      for (const j of Array.isArray(o?.jobs) ? o.jobs : []) {
        const c = clean(j);
        if (c && jobs.size < 100)
          jobs.set(keyOf(c.region, c.item), c);
      }
    }
    function read(fresh = false) {
      const { ws, st, catalog } = core.walk(fresh);
      if (!st || !catalog)
        return null;
      core.seeTick(st.ssi?.last_user_mutation_tick);
      return { st, catalog, ws, wsOpen: ws?.readyState === 1, tick: core.nowTick(), shipId: st.next_shipment_id ?? 0, mutTick: st.ssi?.last_user_mutation_tick ?? 0 };
    }
    function decide(job, r) {
      const it = itemOf(r.catalog, job.item);
      const free = Math.floor(atExchange(r.st, job.region, job.item) - dueOf(r.st, job.region, job.item) - job.keep);
      const n = Math.min(free, loadOf(it, r.st));
      if (n < 1)
        return { kind: "wait", why: "nothing to withdraw at the " + regionName(job.region) + " Exchange" + (job.keep ? " above " + num(job.keep) : ""), tone: "muted" };
      const ready = r.st.courier_ready_at ?? 0;
      if (r.tick && r.tick < ready)
        return { kind: "wait", why: "courier ready in " + Math.max(1, Math.ceil((ready - r.tick) / 2)) + " s", tone: "good" };
      if (r.now != null && r.now < job.retryAt)
        return { kind: "wait", why: "retrying in " + Math.ceil((job.retryAt - r.now) / 1000) + " s", tone: "warn" };
      return { kind: "send", n };
    }
    let loopOn = false, wake = null;

    class ConnError extends Error {
    }
    async function send(job, n) {
      const r = read(true);
      if (!r)
        throw new ConnError("game state not found");
      if (!r.wsOpen)
        throw new ConnError("socket not open");
      const id0 = r.shipId, u0 = atExchange(r.st, job.region, job.item);
      const d0 = core.markSend(r.mutTick);
      r.ws.send(JSON.stringify({ type: "TransferStock", from: job.region, to: job.region, item: job.item, amount: n, courier: true, from_exchange: true, to_exchange: false, list_price: null }));
      const ok = await core.waitConfirm({
        read,
        d0,
        timeoutMs: cfg.confirmMs,
        pred: (x) => x.shipId > id0 || atExchange(x.st, job.region, job.item) < u0,
        closed: () => {
          throw new ConnError("socket closed while waiting");
        }
      });
      if (!ok) {
        const after = read();
        if (after && after.st.courier_ready_at > after.tick) {
          job.status = "Courier was taken: waiting";
          job.tone = "muted";
          return false;
        }
        if (core.link().state !== "open") {
          job.status = "Waiting for the game connection";
          job.tone = "muted";
          return false;
        }
        job.fails++;
        job.retryAt = Date.now() + Math.min(60000, cfg.backoffMs * 2 ** job.fails);
        core.ledger.add(TAG, "fail", "not confirmed: withdraw " + num(n) + " " + nameOf(r, job.item) + " (" + job.fails + "/" + MAX_FAILS + ")");
        if (job.fails >= MAX_FAILS) {
          job.fails = 0;
          job.retryAt = Date.now() + 600000;
          core.ledger.add(TAG, "fail", "the server did not apply " + MAX_FAILS + " withdrawals in a row: this job retries every 10 min");
        }
        return false;
      }
      job.fails = 0;
      job.retryAt = 0;
      job.moved += n;
      save();
      core.ledger.add(TAG, "action", "auto withdraw " + num(n) + " " + nameOf(r, job.item) + " from the " + regionName(job.region) + " Exchange");
      return true;
    }
    async function cycle() {
      const r = read();
      if (!r) {
        for (const j of jobs.values()) {
          j.status = "Waiting for the game";
          j.tone = "muted";
        }
        return;
      }
      r.now = Date.now();
      let sent = false, wantedCourier = false;
      for (const [key, job] of jobs) {
        if (unloaded || !jobs.has(key))
          continue;
        const v = decide(job, r);
        if (v.kind === "wait") {
          job.status = v.why.charAt(0).toUpperCase() + v.why.slice(1);
          job.tone = v.tone;
          continue;
        }
        wantedCourier = true;
        if (sent) {
          job.status = "Waiting for the courier";
          job.tone = "good";
          continue;
        }
        const release = core.courier?.tryAcquire ? core.courier.tryAcquire("autoWithdraw") : () => {};
        if (!release) {
          job.status = "Waiting for the courier";
          job.tone = "good";
          continue;
        }
        let ok = false;
        try {
          if (cfg.jitterMs)
            await sleep(150 + Math.random() * cfg.jitterMs);
          if (unloaded || !jobs.has(key))
            continue;
          job.status = "Withdrawing " + num(v.n);
          job.tone = "good";
          renderAll();
          ok = await send(job, v.n);
        } finally {
          release(!!ok);
        }
        sent = true;
        const x = read(true);
        if (x) {
          r.st = x.st;
          r.tick = x.tick;
        }
      }
      if (!wantedCourier)
        core.courier?.clearWaiting?.("autoWithdraw");
    }
    async function loop() {
      if (loopOn)
        return;
      loopOn = true;
      try {
        while (!unloaded && jobs.size) {
          try {
            await cycle();
          } catch (e) {
            if (!(e instanceof ConnError))
              console.error("[autoWithdraw]", e);
            for (const j of jobs.values()) {
              j.status = "Connection lost: " + (e.message || e);
              j.tone = "warn";
            }
            renderAll();
            await sleep(5000);
          }
          renderAll();
          await new Promise((res) => {
            wake = res;
            core.sleepWake(cfg.cycleMs).then(res);
          });
          wake = null;
        }
      } finally {
        loopOn = false;
        renderAll();
      }
    }
    function start({ region = 0, item, keep = 0 } = {}) {
      const c = clean({ region, item, keep });
      if (!c)
        throw new Error("bad item");
      const key = keyOf(c.region, c.item), prev = jobs.get(key);
      if (prev)
        prev.keep = c.keep;
      else
        jobs.set(key, c);
      save();
      core.ledger.add(TAG, "info", (prev ? "updated" : "started") + " auto withdraw " + nameOf(read(), c.item) + " at the " + regionName(c.region) + " Exchange" + (c.keep ? ", keep " + num(c.keep) : ""));
      loop();
      wake?.();
      renderAll();
      return key;
    }
    function stop(key) {
      const list = key == null ? [...jobs.keys()] : [String(key)].filter((k) => jobs.has(k));
      for (const k of list) {
        const j = jobs.get(k);
        jobs.delete(k);
        core.ledger.add(TAG, "info", "auto withdraw " + nameOf(read(), j.item) + " stopped (" + num(j.moved) + " withdrawn)");
      }
      if (list.length)
        save();
      renderAll();
      return list.length;
    }
    const listJobs = () => [...jobs.entries()].map(([key, j]) => ({ key, region: j.region, item: j.item, keep: j.keep, moved: j.moved, status: j.status }));
    const status = () => listJobs().map((j) => nameOf(read(), j.item) + " @ " + regionName(j.region) + ": " + num(j.moved) + " withdrawn, " + j.status);
    const h = core.h;
    let styleEl = null, obs = null, passTimer = 0, tickTimer = 0, mounted = false;
    const CSS = '.aw-btn{margin-right:6px}.aw-btn.on::before{content:"";display:inline-block;width:6px;height:6px;border-radius:50%;background:#3fb950;margin-right:6px;vertical-align:middle}.aw-jobs{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;margin-top:.4rem;font-size:.85rem}.aw-job{display:inline-flex;align-items:center;gap:.35rem}';
    const ctxRegion = (el) => {
      const k = Object.keys(el).find((x) => x.startsWith("__reactFiber$"));
      for (let f = k && el[k];f; f = f.return) {
        const v = f.memoizedProps?.value;
        if (v && typeof v.setRegion === "function" && Number.isInteger(v.region))
          return v.region;
      }
      return null;
    };
    const uiRegion = (el) => {
      const c = el && ctxRegion(el);
      if (c != null)
        return c;
      const n = Number(store?.getItem("idlecorp.region"));
      return Number.isInteger(n) && n >= 0 && n < 4 ? n : 0;
    };
    let stripSig = "";
    function injectStrip() {
      const head = document.querySelector(".exchange-head");
      let strip = head?.querySelector(":scope > .aw-jobs");
      if (!head || !jobs.size) {
        strip?.remove();
        stripSig = "";
        return;
      }
      const sig = [...jobs.keys()].join(",");
      if (!strip || sig !== stripSig) {
        strip?.remove();
        stripSig = sig;
        const r = read();
        strip = h("div", { class: "aw-jobs" }, h("span", { class: "muted" }, "Auto withdraw:"), ...[...jobs.entries()].map(([k, j]) => h("span", { class: "aw-job", "data-key": k }, nameOf(r, j.item) + " @ " + regionName(j.region) + " ", h("span", { class: "badge aw-status" }), h("button", { type: "button", class: "mini", onclick: () => stop(k) }, "Stop"))));
        head.append(strip);
      }
      for (const el of strip.querySelectorAll(".aw-job")) {
        const j = jobs.get(el.dataset.key), s = el.querySelector(".aw-status");
        if (!j || !s)
          continue;
        const t = num(j.moved) + " withdrawn · " + j.status;
        if (s.textContent !== t)
          s.textContent = t;
        const cls = "badge aw-status" + (j.tone === "good" ? " good" : "");
        if (s.className !== cls)
          s.className = cls;
      }
    }
    function inject() {
      if (!HAS_DOM || unloaded)
        return;
      injectStrip();
      let region = null;
      for (const td of document.querySelectorAll("td.lift-wide")) {
        region ??= uiRegion(td);
        const itemEl = td.closest("tr")?.querySelector("button.item-link[data-item]");
        const item = Number(itemEl?.dataset.item);
        const withdraw = td.querySelector("button:not(.aw-btn)");
        let btn = td.querySelector(":scope > .aw-btn");
        if (!Number.isFinite(item) || !withdraw) {
          btn?.remove();
          continue;
        }
        if (!btn) {
          btn = h("button", { type: "button", class: "mini aw-btn" }, "Auto");
          btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const k = keyOf(+btn.dataset.region, +btn.dataset.item);
            if (jobs.has(k))
              stop(k);
            else
              start({ region: +btn.dataset.region, item: +btn.dataset.item });
          });
          td.insertBefore(btn, withdraw);
        }
        btn.dataset.region = String(region);
        btn.dataset.item = String(item);
        const job = jobs.get(keyOf(region, item));
        btn.classList.toggle("on", !!job);
        btn.setAttribute("aria-pressed", String(!!job));
        const t = job ? "Auto withdraw is on: " + job.status + " (" + num(job.moved) + " withdrawn). Click to stop." : "Withdraw this item automatically: every time the courier is free, until you stop it";
        if (btn.title !== t)
          btn.title = t;
      }
    }
    const renderAll = () => {
      if (mounted && !unloaded) {
        clearTimeout(passTimer);
        passTimer = setTimeout(inject, 60);
      }
    };
    function mountUi() {
      mounted = true;
      styleEl = h("style", { id: "aw-style" }, CSS);
      document.head.append(styleEl);
      obs = core.ui.onDom(renderAll);
      tickTimer = setInterval(inject, 1000);
      inject();
    }
    function unmountUi() {
      mounted = false;
      obs?.();
      obs = null;
      clearInterval(tickTimer);
      clearTimeout(passTimer);
      styleEl?.remove();
      styleEl = null;
      document.querySelectorAll(".aw-btn, .aw-jobs").forEach((b) => b.remove());
    }
    W.autoWithdraw = {
      start,
      stop,
      jobs: listJobs,
      status,
      cfg,
      get running() {
        return jobs.size > 0;
      },
      _decide: decide,
      _unload() {
        unloaded = true;
        jobs.clear();
        wake?.();
        if (mounted)
          unmountUi();
      }
    };
    restore();
    if (HAS_DOM)
      (async () => {
        while (!document.querySelector(".primary-navigation") || !read()) {
          if (unloaded)
            return;
          await sleep(500);
        }
        if (unloaded)
          return;
        mountUi();
        if (jobs.size) {
          core.ledger.add(TAG, "info", "resumed " + jobs.size + " auto withdraw job" + (jobs.size > 1 ? "s" : ""));
          loop();
        }
      })();
    return W.autoWithdraw;
  }

  // src/entries/auto-withdraw.js
  boot("Auto withdraw", createAutoWithdraw);

  // src/features/autotransfer/jobs.js
  var MAX_FAILS3 = 5;
  function createAutoTransferJobs({ core, getRenderAll }) {
    const { regionName, toInt } = core;
    const num = core.ui.num;
    const sleep = core.sleep;
    const KEY = "autoTransfer.v1";
    const TAG = "AT";
    const cfg = { cycleMs: 1000, confirmMs: 1e4, jitterMs: 450, backoffMs: 5000 };
    const conf = { priorityMode: "plan" };
    const state = { unloaded: false };
    let catRef = null, itemMap = null;
    function itemOf(catalog, id) {
      if (catalog !== catRef) {
        catRef = catalog;
        itemMap = new Map((catalog?.items ?? []).map((i) => [i.id, i]));
      }
      return itemMap.get(id);
    }
    const nameOf = (r, id) => itemOf(r?.catalog, id)?.name ?? "item " + id;
    const loadOf = (it, st) => Math.floor((core.courierCU?.(st) ?? 1e4) / Math.max(1, it?.cargo_weight || 1));
    const stockOf = (st, region, item) => Number(st?.stock?.[region]?.[item] ?? st?.stock?.[String(region)]?.[String(item)] ?? 0);
    const regionOpen = (st, region) => region === 0 || Number(st?.charters?.[region] ?? st?.charters?.[String(region)] ?? 0) > 0;
    const inFlightTo = (st, region, item) => {
      let total = 0;
      for (const s of st?.shipments ?? []) {
        if ((s.corp_region ?? s.region) === region && s.item === item && !s.returning && !s.to_exchange && s.amount > 0) {
          total += Number(s.amount) || 0;
        }
      }
      return total;
    };
    const keyOf = (from, to, item) => `${from}:${to}:${item}`;
    const jobs = new Map;
    let loopOn = false, wake = null;

    class ConnError extends Error {
    }
    function clean(j) {
      if (!j || !Number.isFinite(+j.item))
        return null;
      const from = toInt(j.from, 0, 3, -1);
      const to = toInt(j.to, 0, 3, -1);
      const item = toInt(j.item, 0, 1e9, -1);
      if (from < 0 || to < 0 || item < 0 || from === to)
        return null;
      const minDest = toInt(j.minDest, 1, 1000000000000, 1);
      const targetDest = Math.max(minDest, toInt(j.targetDest ?? minDest, 1, 1000000000000, minDest));
      const reserve = toInt(j.reserve, 0, 1000000000000, 0);
      const priority = j.priority == null || j.priority === "" ? null : toInt(j.priority, -1e6, 1e6, null);
      const paused = !!j.paused;
      return {
        from,
        to,
        item,
        minDest,
        targetDest,
        reserve,
        fullLoads: !!j.fullLoads,
        priority,
        paused,
        moved: toInt(j.moved, 0, 1000000000000000, 0),
        last: toInt(j.last, 0, 1000000000000000, 0),
        fails: 0,
        retryAt: 0,
        status: paused ? "Paused" : "Starting",
        tone: paused ? "muted" : ""
      };
    }
    const serializable = (j) => ({
      from: j.from,
      to: j.to,
      item: j.item,
      minDest: j.minDest,
      targetDest: j.targetDest,
      reserve: j.reserve,
      fullLoads: j.fullLoads,
      priority: j.priority,
      paused: j.paused,
      moved: j.moved,
      last: j.last
    });
    function save() {
      core.settings(KEY).save({
        priorityMode: conf.priorityMode,
        jobs: [...jobs.values()].map(serializable)
      });
    }
    function validPriorityMode(mode) {
      if (mode === "plan")
        return "plan";
      const presets = core.courier?.PRIORITY_PRESETS ?? {};
      return mode && presets[mode] ? mode : "plan";
    }
    function restore() {
      const o = core.settings(KEY).load();
      if (!o)
        return;
      conf.priorityMode = validPriorityMode(o.priorityMode);
      for (const j of Array.isArray(o.jobs) ? o.jobs : []) {
        const c = clean(j);
        if (c && jobs.size < 100)
          jobs.set(keyOf(c.from, c.to, c.item), c);
      }
    }
    function read(fresh = false) {
      const { ws, st, catalog } = core.walk(fresh);
      if (!st || !catalog)
        return null;
      core.seeTick(st.ssi?.last_user_mutation_tick);
      return {
        st,
        catalog,
        ws,
        wsOpen: ws?.readyState === 1,
        tick: core.nowTick(),
        shipId: st.next_shipment_id ?? 0,
        mutTick: st.ssi?.last_user_mutation_tick ?? 0
      };
    }
    function activeRules(override) {
      const spec = override !== undefined ? override : conf.priorityMode === "plan" ? core.plans?.current?.()?.transfers?.priority : conf.priorityMode;
      return core.courier?.resolveRules ? core.courier.resolveRules(spec) : [];
    }
    function decide(job, r) {
      if (job.paused)
        return { kind: "wait", why: "paused", tone: "muted" };
      if (job.from === job.to)
        return { kind: "wait", why: "source and destination are the same region", tone: "warn" };
      if (!regionOpen(r.st, job.from))
        return { kind: "wait", why: regionName(job.from) + " charter not unlocked", tone: "muted" };
      if (!regionOpen(r.st, job.to))
        return { kind: "wait", why: regionName(job.to) + " charter not unlocked", tone: "muted" };
      const destStock = stockOf(r.st, job.to, job.item);
      const inFlight = inFlightTo(r.st, job.to, job.item);
      const destEff = destStock + inFlight;
      if (destEff >= job.minDest) {
        return {
          kind: "wait",
          why: regionName(job.to) + " at " + num(destStock) + (inFlight ? " (+" + num(inFlight) + " in transit)" : "") + " ≥ " + num(job.minDest),
          tone: "muted",
          destStock,
          inFlight,
          destEff
        };
      }
      const target = Math.max(job.targetDest || job.minDest, job.minDest);
      const need = Math.max(1, Math.ceil(target - destEff));
      const srcStock = stockOf(r.st, job.from, job.item);
      const resKeep = job.from === 0 ? Number(r.reserved?.[job.item]) || 0 : 0;
      const keep = Math.max(job.reserve, resKeep);
      const spare = Math.floor(srcStock - keep);
      const it = itemOf(r.catalog, job.item);
      const load = loadOf(it, r.st);
      const want = Math.min(load, need);
      const n = Math.min(want, spare);
      if (n < 1) {
        return {
          kind: "wait",
          why: "waiting for " + nameOf(r, job.item) + " in " + regionName(job.from) + (keep ? " above " + num(keep) + (keep > job.reserve ? " (reserved)" : "") : ""),
          tone: "muted",
          destStock,
          inFlight,
          destEff,
          load
        };
      }
      if (job.fullLoads && n < want) {
        return {
          kind: "wait",
          why: "waiting for a full load (" + num(n) + " of " + num(want) + ")",
          tone: "muted",
          destStock,
          inFlight,
          destEff,
          load
        };
      }
      const ready = r.st.courier_ready_at ?? 0;
      if (r.tick && r.tick < ready) {
        return {
          kind: "wait",
          why: "courier ready in " + Math.max(1, Math.ceil((ready - r.tick) / 2)) + " s",
          tone: "good",
          destStock,
          inFlight,
          destEff,
          load
        };
      }
      if (r.now != null && r.now < job.retryAt) {
        return {
          kind: "wait",
          why: "retrying in " + Math.ceil((job.retryAt - r.now) / 1000) + " s",
          tone: "warn",
          destStock,
          inFlight,
          destEff,
          load
        };
      }
      return { kind: "send", n, destStock, inFlight, destEff, need, load };
    }
    function rankCandidates(entries, catalog, rulesOverride) {
      const rules = activeRules(rulesOverride);
      return core.courier?.rankJobs ? core.courier.rankJobs(entries, rules, { catalog }) : entries;
    }
    async function send(job, n) {
      const r = read(true);
      if (!r)
        throw new ConnError("game state not found");
      if (!r.wsOpen)
        throw new ConnError("socket not open");
      const id0 = r.shipId, src0 = stockOf(r.st, job.from, job.item);
      const d0 = core.markSend(r.mutTick);
      r.ws.send(JSON.stringify({ type: "TransferStock", from: job.from, to: job.to, item: job.item, amount: n, courier: true }));
      const ok = await core.waitConfirm({
        read,
        d0,
        timeoutMs: cfg.confirmMs,
        pred: (x) => x.shipId > id0 || stockOf(x.st, job.from, job.item) < src0,
        closed: () => {
          throw new ConnError("socket closed while waiting");
        }
      });
      if (!ok) {
        const after = read();
        if (after && after.st.courier_ready_at > after.tick) {
          job.status = "Courier was taken: waiting";
          job.tone = "muted";
          return false;
        }
        if (core.link().state !== "open") {
          job.status = "Waiting for the game connection";
          job.tone = "muted";
          return false;
        }
        job.fails++;
        job.retryAt = Date.now() + Math.min(60000, cfg.backoffMs * 2 ** job.fails);
        core.ledger.add(TAG, "fail", "not confirmed: transfer " + num(n) + " " + nameOf(r, job.item) + " (" + job.fails + "/" + MAX_FAILS3 + ")");
        if (job.fails >= MAX_FAILS3) {
          job.fails = 0;
          job.retryAt = Date.now() + 600000;
          core.ledger.add(TAG, "fail", "the server did not apply " + MAX_FAILS3 + " transfers in a row: this route retries every 10 min");
        }
        return false;
      }
      job.fails = 0;
      job.retryAt = 0;
      job.last = Date.now();
      job.moved += n;
      save();
      core.ledger.add(TAG, "action", "transferred " + num(n) + " " + nameOf(r, job.item) + ": " + regionName(job.from) + " → " + regionName(job.to));
      return true;
    }
    async function cycle() {
      const r = read();
      if (!r) {
        for (const j of jobs.values()) {
          j.status = "Waiting for the game";
          j.tone = "muted";
        }
        return;
      }
      r.now = Date.now();
      r.reserved = core.reserves?.merged?.()?.items ?? {};
      const ready = [];
      for (const [key, job] of jobs) {
        if (state.unloaded || !jobs.has(key))
          continue;
        const v = decide(job, r);
        if (v.kind === "wait") {
          job.status = v.why.charAt(0).toUpperCase() + v.why.slice(1);
          job.tone = v.tone || "muted";
        } else {
          ready.push({ key, job, decision: v, destStock: v.destStock, inFlight: v.inFlight, destEff: v.destEff, load: v.load });
        }
      }
      if (!ready.length) {
        core.courier?.clearWaiting?.("autoTransfer");
        return;
      }
      const ordered = rankCandidates(ready, r.catalog);
      let sent = false;
      for (const entry of ordered) {
        const { key, job, decision } = entry;
        if (state.unloaded || !jobs.has(key))
          continue;
        if (sent) {
          job.status = "Waiting for the courier";
          job.tone = "good";
          continue;
        }
        const release = core.courier?.tryAcquire ? core.courier.tryAcquire("autoTransfer") : () => {};
        if (!release) {
          job.status = "Waiting for the courier";
          job.tone = "good";
          continue;
        }
        let ok = false;
        try {
          if (cfg.jitterMs)
            await sleep(150 + Math.random() * cfg.jitterMs);
          if (state.unloaded || !jobs.has(key))
            continue;
          job.status = "Transferring " + num(decision.n);
          job.tone = "good";
          getRenderAll()();
          ok = await send(job, decision.n);
        } finally {
          release(!!ok);
        }
        sent = true;
      }
    }
    const activeCount = () => [...jobs.values()].filter((j) => !j.paused).length;
    async function loop() {
      if (loopOn)
        return;
      loopOn = true;
      try {
        while (!state.unloaded && activeCount() > 0) {
          try {
            await cycle();
          } catch (e) {
            if (!(e instanceof ConnError))
              console.error("[autoTransfer]", e);
            for (const j of jobs.values()) {
              if (!j.paused) {
                j.status = "Connection lost: " + (e.message || e);
                j.tone = "warn";
              }
            }
            getRenderAll()();
            await sleep(5000);
          }
          getRenderAll()();
          await new Promise((res) => {
            wake = res;
            core.sleepWake(cfg.cycleMs).then(res);
          });
          wake = null;
        }
        if (!activeCount())
          core.courier?.clearWaiting?.("autoTransfer");
      } finally {
        loopOn = false;
        getRenderAll()();
      }
    }
    function start(opts = {}) {
      const c = clean(opts);
      if (!c)
        throw new Error("invalid transfer route (check from, to, item)");
      const key = keyOf(c.from, c.to, c.item);
      const prev = jobs.get(key);
      if (prev) {
        Object.assign(prev, {
          minDest: c.minDest,
          targetDest: c.targetDest,
          reserve: c.reserve,
          fullLoads: c.fullLoads,
          priority: c.priority,
          paused: c.paused,
          fails: 0,
          retryAt: 0,
          status: c.paused ? "Paused" : "Starting",
          tone: c.paused ? "muted" : ""
        });
      } else {
        jobs.set(key, c);
      }
      save();
      core.ledger.add(TAG, "info", (prev ? "updated" : "started") + " transfer " + nameOf(read(), c.item) + ": " + regionName(c.from) + " → " + regionName(c.to) + " (min " + num(c.minDest) + ", target " + num(c.targetDest) + ")");
      if (activeCount() > 0)
        loop();
      wake?.();
      getRenderAll()();
      return key;
    }
    function stop(key) {
      const list = key == null ? [...jobs.keys()] : [String(key)].filter((k) => jobs.has(k));
      for (const k of list) {
        const j = jobs.get(k);
        jobs.delete(k);
        core.ledger.add(TAG, "info", "transfer " + nameOf(read(), j.item) + " (" + regionName(j.from) + " → " + regionName(j.to) + ") stopped (" + num(j.moved) + " transferred)");
      }
      if (list.length)
        save();
      if (!activeCount())
        core.courier?.clearWaiting?.("autoTransfer");
      wake?.();
      getRenderAll()();
      return list.length;
    }
    function pause(key, paused) {
      const j = jobs.get(String(key));
      if (!j)
        return false;
      j.paused = paused === undefined ? !j.paused : !!paused;
      j.status = j.paused ? "Paused" : "Starting";
      j.tone = "muted";
      save();
      if (!j.paused)
        loop();
      else if (!activeCount())
        core.courier?.clearWaiting?.("autoTransfer");
      wake?.();
      getRenderAll()();
      return j.paused;
    }
    function setPriorityPreset(mode) {
      conf.priorityMode = validPriorityMode(mode);
      save();
      getRenderAll()();
      return conf.priorityMode;
    }
    function applyPlanRoutes(planId, opts = {}) {
      const r = read();
      const catalog = opts.catalog ?? r?.catalog;
      const st = opts.st ?? r?.st;
      if (!catalog)
        throw new Error("catalog not loaded");
      const plan = planId ? core.plans?.get?.(planId) : core.plans?.current?.();
      const templates = plan?.transfers?.routes ?? [];
      const byName = new Map((catalog.items ?? []).map((it) => [String(it.name).toLowerCase(), it]));
      let count = 0;
      for (const tpl of templates) {
        const it = typeof tpl.item === "number" ? itemOf(catalog, tpl.item) : byName.get(String(tpl.item).toLowerCase());
        if (!it)
          continue;
        const fromList = tpl.from === "chartered" ? [1, 2, 3].filter((reg) => regionOpen(st, reg)) : [toInt(tpl.from, 0, 3, 0)];
        const toList = tpl.to === "chartered" ? [1, 2, 3].filter((reg) => regionOpen(st, reg)) : [toInt(tpl.to, 0, 3, 0)];
        for (const from of fromList) {
          for (const to of toList) {
            if (from === to || !regionOpen(st, from) || !regionOpen(st, to))
              continue;
            start({
              from,
              to,
              item: it.id,
              minDest: tpl.minDest,
              targetDest: tpl.targetDest,
              reserve: tpl.reserve ?? 0,
              fullLoads: !!tpl.fullLoads,
              priority: tpl.priority ?? null
            });
            count++;
          }
        }
      }
      return { count, planId: plan?.id ?? null };
    }
    const listJobs = () => [...jobs.entries()].map(([key, j]) => ({ key, ...serializable(j), status: j.status, tone: j.tone }));
    const status = () => listJobs().map((j) => nameOf(read(), j.item) + " (" + regionName(j.from) + " → " + regionName(j.to) + "): " + num(j.moved) + " transferred, " + j.status).join(`
`) || "no routes";
    function exportCfg() {
      return { priorityMode: conf.priorityMode, jobs: [...jobs.values()].map(serializable) };
    }
    function importCfg(o) {
      const applied = [], skipped = [];
      if (!o || typeof o !== "object")
        return { applied, skipped: ["not an object"] };
      if ("priorityMode" in o) {
        const m = validPriorityMode(o.priorityMode);
        if (o.priorityMode === "plan" || core.courier?.PRIORITY_PRESETS?.[o.priorityMode]) {
          conf.priorityMode = m;
          applied.push("priorityMode");
        } else {
          skipped.push("priorityMode");
        }
      }
      if (Array.isArray(o.jobs)) {
        jobs.clear();
        for (const j of o.jobs) {
          const c = clean(j);
          if (c && jobs.size < 100)
            jobs.set(keyOf(c.from, c.to, c.item), c);
        }
        applied.push("jobs");
      } else if ("jobs" in o) {
        skipped.push("jobs");
      }
      save();
      if (activeCount() > 0)
        loop();
      wake?.();
      getRenderAll()();
      return { applied, skipped };
    }
    return {
      cfg,
      conf,
      jobs,
      state,
      num,
      itemOf,
      nameOf,
      loadOf,
      stockOf,
      regionOpen,
      inFlightTo,
      keyOf,
      read,
      activeRules,
      decide,
      rankCandidates,
      start,
      stop,
      pause,
      setPriorityPreset,
      applyPlanRoutes,
      listJobs,
      status,
      activeCount,
      exportCfg,
      importCfg,
      restore,
      loop,
      wakeUp: () => wake?.()
    };
  }

  // src/features/autotransfer/ui.js
  function createAutoTransferUi({ core, hasDom, store, jobsApi, onOpenState }) {
    const { h, REGION_NAMES, regionName, toInt } = core;
    const K = core.ui;
    const { jobs, conf, state, num, itemOf, nameOf, loadOf, stockOf, regionOpen, inFlightTo, read, activeRules, start, stop, pause, setPriorityPreset, applyPlanRoutes, activeCount } = jobsApi;
    const UI_KEY = "autoTransfer.ui";
    const ui = (() => {
      try {
        return { open: false, x: null, y: null, tab: "routes", ...JSON.parse(store?.getItem(UI_KEY) || "{}") };
      } catch {
        return { open: false, x: null, y: null, tab: "routes" };
      }
    })();
    const saveUi = () => {
      try {
        store?.setItem(UI_KEY, JSON.stringify(ui));
      } catch {}
    };
    const ICON = '<svg class="nav-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h11M12 4l3 3-3 3"/><path d="M16 13H5M8 10l-3 3 3 3" style="stroke:var(--nav-accent)"/></svg>';
    const CSS = ".at-panel{--kind:#3bb5a3}.at-card{display:grid;gap:6px;padding:8px 10px;border-radius:8px;border:1px solid var(--border,rgba(255,255,255,.09));background:var(--surface-2,#1d1d20)}" + ".at-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.at-title{font-weight:600;font-size:13px}" + ".at-meta{font-size:12px;color:var(--ink-2,#b6b6ba);font-variant-numeric:tabular-nums}.at-status{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px}" + ".at-pill{padding:1px 7px;border-radius:999px;font-size:11px;background:var(--surface-3,#27272a);color:var(--ink-2,#b6b6ba)}" + ".at-pill.good{background:rgba(34,181,115,.14);color:var(--status-good,#22b573)}.at-pill.warn{background:rgba(242,169,59,.14);color:var(--status-warn,#f2a93b)}";
    const QUICK_ITEMS = ["Fuel", "Iron Frame", "Concrete", "Glass"];
    let P = null, chrome = null, styleEl = null, timer = null, editingKey = null;
    const refs = {};
    function resolveItemId(catalog, val) {
      const s = String(val ?? "").trim();
      if (!s)
        return null;
      if (/^\d+$/.test(s)) {
        const it = itemOf(catalog, +s);
        return it ? it.id : null;
      }
      const low = s.toLowerCase();
      const hit = (catalog?.items ?? []).find((it) => String(it.name).toLowerCase() === low);
      return hit ? hit.id : null;
    }
    function populateRegions(sel, st, selected) {
      const cur = String(selected ?? sel.value ?? 0);
      const sig = REGION_NAMES.map((n, i) => i + ":" + (regionOpen(st, i) ? 1 : 0)).join(",");
      if (sel.dataset.sig !== sig) {
        sel.dataset.sig = sig;
        sel.replaceChildren(...REGION_NAMES.map((name, i) => h("option", { value: String(i) }, name + (regionOpen(st, i) ? "" : " (locked)"))));
      }
      if (sel.value !== cur)
        sel.value = cur;
    }
    function populateItems(catalog) {
      const items = (catalog?.items ?? []).filter((it) => it.id > 0).slice().sort((a, b) => a.name.localeCompare(b.name));
      const sig = String(items.length);
      if (refs.datalist.dataset.sig === sig)
        return;
      refs.datalist.dataset.sig = sig;
      refs.datalist.replaceChildren(...items.map((it) => h("option", { value: it.name })));
    }
    function loadEditor(j) {
      const r = read();
      editingKey = j ? jobsApi.keyOf(j.from, j.to, j.item) : null;
      refs.from.value = String(j?.from ?? 0);
      refs.to.value = String(j?.to ?? 1);
      refs.itemIn.value = j ? nameOf(r, j.item) : "Fuel";
      refs.minIn.value = String(j?.minDest ?? 100);
      refs.targetIn.value = String(j?.targetDest ?? 300);
      refs.reserveIn.value = String(j?.reserve ?? 100);
      refs.prioIn.value = j?.priority == null ? "" : String(j.priority);
      refs.fullIn.checked = !!j?.fullLoads;
      refs.saveBtn.textContent = editingKey ? "Update route" : "Add route";
      refs.cancelBtn.hidden = !editingKey;
      renderPreview();
    }
    function renderPreview() {
      const r = read();
      if (!r) {
        refs.preview.textContent = "Waiting for game state…";
        return;
      }
      const from = toInt(refs.from.value, 0, 3, 0);
      const to = toInt(refs.to.value, 0, 3, 1);
      const itemId = resolveItemId(r.catalog, refs.itemIn.value);
      if (itemId == null) {
        refs.preview.textContent = "Pick a valid item name or ID.";
        return;
      }
      if (from === to) {
        refs.preview.textContent = "Source and destination regions must differ.";
        return;
      }
      const it = itemOf(r.catalog, itemId);
      const src = stockOf(r.st, from, itemId);
      const dst = stockOf(r.st, to, itemId);
      const fly = inFlightTo(r.st, to, itemId);
      const load = loadOf(it, r.st);
      refs.preview.textContent = `${regionName(from)}: ${num(src)} · ${regionName(to)}: ${num(dst)}${fly ? " (+" + num(fly) + " in transit)" : ""} · Load: ${num(load)}/trip`;
    }
    function onSaveRoute(e) {
      e?.preventDefault();
      const r = read();
      if (!r) {
        core.toast("Game state not loaded yet", "error");
        return;
      }
      const from = toInt(refs.from.value, 0, 3, 0);
      const to = toInt(refs.to.value, 0, 3, 1);
      const item = resolveItemId(r.catalog, refs.itemIn.value);
      if (item == null) {
        core.toast("Unknown item: " + refs.itemIn.value, "error");
        return;
      }
      if (from === to) {
        core.toast("Source and destination must be different regions", "error");
        return;
      }
      const minDest = toInt(refs.minIn.value, 1, 1000000000000, 100);
      const targetDest = Math.max(minDest, toInt(refs.targetIn.value || minDest, 1, 1000000000000, minDest));
      const reserve = toInt(refs.reserveIn.value, 0, 1000000000000, 0);
      const rawPrio = refs.prioIn.value.trim();
      const priority = rawPrio === "" ? null : toInt(rawPrio, -1e6, 1e6, null);
      const fullLoads = !!refs.fullIn.checked;
      const nextKey = jobsApi.keyOf(from, to, item);
      if (editingKey && editingKey !== nextKey)
        stop(editingKey);
      start({ from, to, item, minDest, targetDest, reserve, fullLoads, priority });
      loadEditor(null);
      render();
    }
    function buildPanel() {
      refs.badge = h("span", { class: "idc-badge" });
      const planLabel = () => core.plans?.current?.()?.label ?? "Active plan";
      const prioOpts = [
        { id: "plan", label: "Follow active plan (" + planLabel() + ")" },
        { id: "balanced", label: "Balanced" },
        { id: "fuelFirst", label: "Fuel first" },
        { id: "kitFirst", label: "Kit parts first" },
        { id: "starvationFirst", label: "Starvation first" }
      ];
      refs.prioSel = h("select", { class: "idc-sel", "aria-label": "Priority rules", onchange: () => setPriorityPreset(refs.prioSel.value) }, ...prioOpts.map((o) => h("option", { value: o.id }, o.label)));
      refs.applyPlanBtn = h("button", {
        type: "button",
        onclick: () => {
          try {
            const res = applyPlanRoutes();
            core.toast(res.count ? `Applied ${res.count} route${res.count > 1 ? "s" : ""} from plan` : "No unlocked charter routes to apply", res.count ? "success" : "info");
            render();
          } catch (err) {
            core.toast(err.message, "error");
          }
        }
      }, "Apply plan routes");
      refs.policyDesc = h("div", { class: "idc-desc" });
      const prioGroup = K.group("Priority & plan", K.field("Priority rules", refs.prioSel, refs.policyDesc), h("div", { class: "idc-tools" }, refs.applyPlanBtn));
      refs.from = h("select", { class: "idc-sel", "aria-label": "From region", onchange: renderPreview });
      refs.to = h("select", { class: "idc-sel", "aria-label": "To region", onchange: renderPreview });
      refs.datalist = h("datalist", { id: "at-items-list" });
      refs.itemIn = h("input", { type: "text", list: "at-items-list", placeholder: "Item name or ID", "aria-label": "Item", oninput: renderPreview });
      refs.quickBar = h("div", { class: "idc-quicks" }, ...QUICK_ITEMS.map((name) => h("button", {
        type: "button",
        onclick: () => {
          refs.itemIn.value = name;
          renderPreview();
        }
      }, name)));
      refs.minIn = h("input", { type: "number", min: "1", value: "100", "aria-label": "Min destination stock" });
      refs.targetIn = h("input", { type: "number", min: "1", value: "300", "aria-label": "Target destination stock" });
      refs.reserveIn = h("input", { type: "number", min: "0", value: "100", "aria-label": "Source reserve" });
      refs.prioIn = h("input", { type: "number", placeholder: "Auto", "aria-label": "Route priority override" });
      refs.fullIn = h("input", { type: "checkbox" });
      refs.preview = h("div", { class: "idc-desc" });
      refs.saveBtn = h("button", { type: "submit", class: "primary" }, "Add route");
      refs.cancelBtn = h("button", { type: "button", hidden: true, onclick: () => loadEditor(null) }, "Cancel");
      const form = h("form", { onsubmit: onSaveRoute, class: "idc-group" }, refs.datalist, h("div", { class: "idc-two" }, K.field("From", refs.from), K.field("To", refs.to)), K.field("Item", h("div", { class: "idc-inp" }, refs.itemIn), refs.quickBar), h("div", { class: "idc-two" }, K.field("Min dest", h("div", { class: "idc-inp" }, refs.minIn)), K.field("Target dest", h("div", { class: "idc-inp" }, refs.targetIn))), h("div", { class: "idc-two" }, K.field("Source reserve", h("div", { class: "idc-inp" }, refs.reserveIn)), K.field("Priority (opt.)", h("div", { class: "idc-inp" }, refs.prioIn))), h("label", { class: "idc-check" }, refs.fullIn, h("span", {}, "Full courier loads only", h("small", {}, "Wait until a full load (or full deficit) is ready in source stock"))), refs.preview, h("div", { class: "idc-tools" }, refs.saveBtn, refs.cancelBtn));
      refs.routesList = h("div", { class: "idc-group" });
      const routesPane = [prioGroup, K.group("Add / edit route", form), K.group("Active routes", refs.routesList)];
      const logt = K.logTab({ mod: "AT", clearable: false });
      refs.logv = logt.logv;
      P = K.createPanel({
        id: "at",
        title: "Auto transfer",
        cls: "at-panel",
        state: ui,
        save: saveUi,
        headExtra: [refs.badge],
        tabs: [{ id: "routes", label: "Routes", content: routesPane }, { id: "log", label: "Log", content: logt.content }],
        onClose: () => panel(false),
        onTab: () => render(),
        opener: () => chrome?.opener,
        defaultPlace: () => ({ right: 20 })
      });
      loadEditor(null);
    }
    function renderRoutes(r) {
      const active = activeCount();
      refs.badge.textContent = active ? `${active} active` : "Idle";
      refs.badge.className = "idc-badge" + (active ? " live" : "");
      const plan = core.plans?.current?.();
      const planOpt = refs.prioSel.querySelector('option[value="plan"]');
      if (planOpt)
        planOpt.textContent = "Follow active plan (" + (plan?.label ?? "default") + ")";
      if (refs.prioSel.value !== conf.priorityMode)
        refs.prioSel.value = conf.priorityMode;
      const pol = core.courier?.effectivePolicy?.();
      refs.policyDesc.textContent = pol ? `Courier queue: ${pol.order.join(" → ")} (max ${pol.maxConsecutive} in a row)` : "";
      refs.applyPlanBtn.disabled = !r || !plan?.transfers?.routes?.length;
      if (r) {
        populateRegions(refs.from, r.st, refs.from.value || "0");
        populateRegions(refs.to, r.st, refs.to.value || "1");
        populateItems(r.catalog);
      }
      renderPreview();
      if (!jobs.size) {
        refs.routesList.replaceChildren(h("div", { class: "idc-desc" }, "No cross-region routes yet. Add one above or apply routes from the active plan."));
        return;
      }
      const rules = activeRules();
      const cards = [...jobs.entries()].map(([key, j]) => {
        const src = r ? stockOf(r.st, j.from, j.item) : 0;
        const dst = r ? stockOf(r.st, j.to, j.item) : 0;
        const fly = r ? inFlightTo(r.st, j.to, j.item) : 0;
        const reason = core.courier?.explainJob ? core.courier.explainJob({ job: j, destStock: dst, inFlight: fly, destEff: dst + fly }, rules, { catalog: r?.catalog }) : "";
        const pillCls = "at-pill" + (j.tone === "good" ? " good" : j.tone === "warn" ? " warn" : "");
        return h("div", { class: "at-card", "data-route": key }, h("div", { class: "at-head" }, h("span", { class: "at-title" }, `${nameOf(r, j.item)} · ${regionName(j.from)} → ${regionName(j.to)}`), h("span", { class: pillCls }, j.status || "Idle")), h("div", { class: "at-meta" }, `${num(src)} → ${num(dst)}${fly ? " (+" + num(fly) + " in transit)" : ""} · min ${num(j.minDest)} / target ${num(j.targetDest)} · keep ${num(j.reserve)}`), h("div", { class: "at-status" }, h("span", { class: "idc-desc" }, `${reason ? reason + " · " : ""}${num(j.moved)} moved`), h("div", { class: "idc-tools" }, h("button", { type: "button", onclick: () => pause(key) }, j.paused ? "Resume" : "Pause"), h("button", { type: "button", onclick: () => loadEditor(j) }, "Edit"), h("button", { type: "button", onclick: () => stop(key) }, "Stop"))));
      });
      refs.routesList.replaceChildren(...cards);
    }
    function render() {
      if (!hasDom || state.unloaded)
        return;
      const r = read();
      const active = activeCount();
      const tone = active ? "run" : "";
      chrome?.setPill(active ? String(active) : "", tone, !active);
      chrome?.setChip(active ? `Transfers ${active}` : "Transfers", tone, active ? `${active} active transfer route${active > 1 ? "s" : ""}` : "Inter-region transfers");
      const open = !!P?.el.isConnected;
      chrome?.setOpen(open);
      if (open) {
        K.setTone(P.dot, tone);
        renderRoutes(r);
        K.syncLog(P, ui, refs.logv);
      }
    }
    function panel(show = true, opts = {}) {
      if (!hasDom || state.unloaded)
        return;
      if (show) {
        if (!P)
          buildPanel();
        P.mount(opts);
      } else
        P?.unmount();
      ui.open = !!show;
      saveUi();
      onOpenState?.(ui.open);
      render();
    }
    const onResize = () => P?.place();
    function mountUi() {
      if (!styleEl) {
        styleEl = h("style", { id: "at-style" }, CSS);
        document.head.append(styleEl);
      }
      chrome = K.createChrome({
        label: "Transfers",
        navTitle: "Inter-region stock balancer (Auto transfer)",
        icon: ICON,
        navClass: "at-tab",
        chipClass: "at-chip",
        onToggle: () => K.togglePanel(P, ui, panel),
        navInsert: (nav, el) => nav.insertBefore(el, nav.querySelector(".lab-tab")?.nextSibling ?? null),
        chipInsert: (tools, el) => tools.insertBefore(el, tools.querySelector(".tip-anchor") || null)
      });
      chrome.mount();
      timer = setInterval(render, 1000);
      if (ui.open)
        panel(true);
      else
        render();
      addEventListener("resize", onResize);
    }
    function unmountUi() {
      clearInterval(timer);
      timer = null;
      P?.unmount();
      chrome?.unmount();
      styleEl?.remove();
      styleEl = null;
      P = chrome = null;
      removeEventListener("resize", onResize);
    }
    return { render, panel, mountUi, unmountUi };
  }

  // src/features/autotransfer/index.js
  function createAutoTransfer(core) {
    const W = typeof window !== "undefined" ? window : globalThis;
    if (!core)
      throw new Error("the shared core did not load");
    const HAS_DOM = typeof document !== "undefined" && !!document.body;
    const store = (() => {
      try {
        return W.localStorage ?? null;
      } catch {
        return null;
      }
    })();
    if (W.autoTransfer?._unload)
      W.autoTransfer._unload();
    let ui = null;
    const jobsApi = createAutoTransferJobs({
      core,
      getRenderAll: () => ui?.render ?? (() => {})
    });
    ui = createAutoTransferUi({ core, hasDom: HAS_DOM, store, jobsApi });
    W.autoTransfer = {
      start: jobsApi.start,
      stop: jobsApi.stop,
      pause: jobsApi.pause,
      applyPlanRoutes: jobsApi.applyPlanRoutes,
      setPriorityPreset: jobsApi.setPriorityPreset,
      jobs: jobsApi.listJobs,
      status: jobsApi.status,
      open: (show = true, opts) => ui.panel(show, opts),
      cfg: jobsApi.cfg,
      conf: jobsApi.conf,
      exportCfg: jobsApi.exportCfg,
      importCfg: jobsApi.importCfg,
      get running() {
        return jobsApi.activeCount() > 0;
      },
      _decide: jobsApi.decide,
      _rank: jobsApi.rankCandidates,
      _activeRules: jobsApi.activeRules,
      _unload() {
        jobsApi.state.unloaded = true;
        jobsApi.jobs.clear();
        jobsApi.wakeUp();
        core.courier?.clearWaiting?.("autoTransfer");
        ui.unmountUi();
      }
    };
    jobsApi.restore();
    if (HAS_DOM)
      (async () => {
        while (!document.querySelector(".primary-navigation") || !jobsApi.read()) {
          if (jobsApi.state.unloaded)
            return;
          await core.sleep(500);
        }
        if (jobsApi.state.unloaded)
          return;
        ui.mountUi();
        if (jobsApi.activeCount() > 0) {
          core.ledger.add("AT", "info", "resumed " + jobsApi.activeCount() + " auto transfer route" + (jobsApi.activeCount() > 1 ? "s" : ""));
          jobsApi.loop();
        }
      })();
    return W.autoTransfer;
  }

  // src/entries/auto-transfer.js
  boot("Auto transfer", createAutoTransfer);

  // src/features/utilities.js
  function createAutoUtil(core) {
    const W = typeof window !== "undefined" ? window : globalThis;
    if (!core)
      throw new Error("the shared core did not load");
    const HAS_DOM = typeof document !== "undefined" && !!document.body;
    const KEY = "autoUtil.v1";
    const TAG = "AU";
    if (W.autoUtil?._unload)
      W.autoUtil._unload();
    let unloaded = false;
    const h = core.h;
    const UTILS = {
      power: { unit: "MW", rate: 1000, max: 200, tile: "Load", noun: "grid service" },
      water: { unit: "kL", rate: 400, max: 500, tile: "Supply", noun: "waterworks" }
    };
    const NAMES = Object.keys(UTILS);
    const RATES = { power: 1000, water: 400, bandwidth: 1500 };
    const BILL_TICKS = 1200;
    const PRE_EVENT_TICKS = 14400;
    const MAX_FAILS = 3;
    const cfg = { cycleMs: 2000, confirmMs: 1e4, backoffMs: 5000, lowerWindowTicks: 120, raiseHoldTicks: 60 };
    const conf = { power: { on: false, spare: 0 }, water: { on: false, spare: 0 }, holdMin: 10, contractLeadMin: 30 };
    const { regionName } = core;
    const usd = (c) => "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const toInt = (v, lo, hi, dflt) => {
      const n = Math.round(Number(v));
      return Number.isFinite(n) && n >= lo && n <= hi ? n : dflt;
    };
    const persistable = () => ({ power: { ...conf.power }, water: { ...conf.water }, holdMin: conf.holdMin, contractLeadMin: conf.contractLeadMin });
    function apply(o) {
      const applied = [], skipped = [];
      if (!o || typeof o !== "object")
        return { applied, skipped: ["not an object"] };
      for (const u of NAMES) {
        const x = o[u];
        if (x == null)
          continue;
        if (typeof x !== "object") {
          skipped.push(u);
          continue;
        }
        if (typeof x.on === "boolean") {
          if (conf[u].on !== x.on) {
            conf[u].on = x.on;
            resetUtil(u);
          }
          applied.push(u + ".on");
        } else if ("on" in x)
          skipped.push(u + ".on");
        if ("spare" in x) {
          const n = toInt(x.spare, 0, UTILS[u].max, null);
          if (n == null)
            skipped.push(u + ".spare");
          else {
            conf[u].spare = n;
            applied.push(u + ".spare");
          }
        }
      }
      if ("holdMin" in o) {
        const n = toInt(o.holdMin, 1, 120, null);
        if (n == null)
          skipped.push("holdMin");
        else {
          conf.holdMin = n;
          applied.push("holdMin");
        }
      }
      if ("contractLeadMin" in o) {
        const n = toInt(o.contractLeadMin, 0, 1440, null);
        if (n == null)
          skipped.push("contractLeadMin");
        else {
          conf.contractLeadMin = n;
          applied.push("contractLeadMin");
        }
      }
      return { applied, skipped };
    }
    function save() {
      core.settings(KEY).save(persistable());
    }
    function restore() {
      try {
        apply(core.settings(KEY).load());
      } catch {}
    }
    function read(fresh = false) {
      const { ws, st, catalog, contracts, engine } = core.walk(fresh);
      if (!st || !catalog)
        return null;
      core.seeTick(st.ssi?.last_user_mutation_tick);
      const tick = core.nowTick();
      let flows = [];
      try {
        if ((st.lines ?? []).length && tick > 0 && typeof engine?.lineFlows === "function")
          flows = JSON.parse(engine.lineFlows(BigInt(tick))) ?? [];
      } catch {
        flows = [];
      }
      return { st, catalog, contracts, flows, ws, wsOpen: ws?.readyState === 1, tick, mutTick: st.ssi?.last_user_mutation_tick ?? 0, priceMult: core.powerPriceMult?.() ?? 1, pev: core.powerEvent?.(engine, tick) ?? null };
    }
    function measure(util, region, st, catalog, tick, contracts, flows = [], ev = null) {
      const m = core.powerMeasure(util, region, st, catalog, tick, contracts, flows, ev, conf.contractLeadMin), a = asks.get(util + ":" + region);
      m.asked = a && tick < a.until ? a.mw : 0;
      m.need += m.asked;
      return m;
    }
    const asks = new Map;
    const powerHolds = new Map;
    function ask(util, region, mw, tick, ticks = 600) {
      if (mw > 0)
        asks.set(util + ":" + region, { mw, until: tick + ticks });
      else
        asks.delete(util + ":" + region);
    }
    function holdPower(region, untilTick) {
      powerHolds.set(Number(region), Number(untilTick) || 0);
    }
    function clearHold(region) {
      powerHolds.delete(Number(region));
    }
    function eventPlan(pev, tick) {
      if (!pev || !(tick > 0) || !(pev.end > tick) || pev.mult === 1)
        return null;
      const { mult, end } = pev;
      if (pev.start <= tick)
        return mult > 1 ? { mode: "dear", end, mult } : end - tick > cfg.lowerWindowTicks ? { mode: "cheap", end, mult } : null;
      if (mult > 1 && pev.start - tick <= PRE_EVENT_TICKS)
        return { mode: pev.start - tick <= cfg.lowerWindowTicks ? "dear" : "pre", end, mult };
      return null;
    }
    const ticksText = (t) => {
      const m = Math.max(1, Math.ceil(t / 120));
      return m >= 60 ? Math.floor(m / 60) + " h" + (m % 60 ? " " + m % 60 + " min" : "") : m + " min";
    };
    function eventLine(pev, tick) {
      if (!pev || !(tick > 0) || !(pev.end > tick))
        return "";
      const x = "NPC power x" + pev.mult + (pev.title ? " (" + pev.title + ")" : "");
      return pev.start <= tick ? "Event now: " + x + ", " + ticksText(pev.end - tick) + " left" : "Upcoming event: " + x + " in " + ticksText(pev.start - tick);
    }
    function wantOf(m, spare = 0) {
      const u = UTILS[m.util];
      const raw = m.need > 0 ? Math.ceil(m.need - 0.000000001) + spare : 0;
      return { want: Math.min(u.max, raw), over: raw > u.max ? raw : 0 };
    }
    function billsOf(st, mult = 1) {
      let t = (st.isp ?? 0) * RATES.bandwidth;
      for (const o of Object.values(st.subscriptions ?? {}))
        for (const [k, l] of Object.entries(o ?? {}))
          t += (l ?? 0) * (RATES[k] ?? 0) * (k === "power" ? Math.max(1, mult) : 1);
      return t;
    }
    function decide({ util, have, want, peak, observedMs, holdMs, money, bills = 0, ticksToBill, canLower = true, lowerWindowTicks = cfg.lowerWindowTicks, urgent = null, mult = 1, raiseHoldTicks = cfg.raiseHoldTicks, keepWhy = null }) {
      const rate = UTILS[util].rate * (util === "power" ? Math.max(1, mult) : 1);
      if (want > have && urgent != null && urgent <= have && ticksToBill != null && ticksToBill < raiseHoldTicks)
        return { kind: "hold", why: "raising for stalled groups after the bill" };
      if (want > have) {
        const afford = have + Math.floor(Math.max(0, money - bills) / (2 * rate));
        const level = Math.min(want, afford);
        if (level <= have)
          return { kind: "broke", level: want };
        return { kind: "raise", level, partial: level < want };
      }
      if (peak < have) {
        if (!canLower)
          return { kind: "hold", why: "contracts not readable" };
        if (keepWhy)
          return { kind: "hold", why: keepWhy };
        if (observedMs < holdMs)
          return { kind: "hold", why: "watching the load first" };
        if (ticksToBill != null && ticksToBill > lowerWindowTicks)
          return { kind: "hold", why: "lowering just before the next bill", level: peak };
        return { kind: "lower", level: peak };
      }
      return { kind: "ok" };
    }
    function raiseRoom(util, region, st, now = Date.now()) {
      if (!conf[util]?.on)
        return 0;
      const c = ctl.get(util + ":" + region);
      if (c && now < c.retryAt)
        return 0;
      const mult = core.powerPriceMult?.() ?? 1, rate = UTILS[util].rate * (util === "power" ? Math.max(1, mult) : 1);
      const have = st.subscriptions?.[String(region)]?.[util] ?? 0, money = st.items?.[0] ?? 0;
      return Math.max(0, Math.min(UTILS[util].max - have, Math.floor(Math.max(0, money - billsOf(st, mult)) / (2 * rate))));
    }
    const ctl = new Map;
    const info = { power: [], water: [] };
    let loopTimer = null, busy = false;
    const anyOn = () => NAMES.some((u) => conf[u].on);
    const unit = (u) => UTILS[u].unit;
    function resetUtil(util) {
      for (const k of [...ctl.keys()])
        if (k.startsWith(util + ":"))
          ctl.delete(k);
      info[util] = [];
    }
    function regionsOf(util, st) {
      const s = new Set;
      for (const g of Object.values(st.groups ?? {}))
        s.add(g.region ?? 0);
      for (const [r, o] of Object.entries(st.subscriptions ?? {}))
        if ((o?.[util] ?? 0) > 0)
          s.add(Number(r));
      for (const k of asks.keys()) {
        const [u, r] = k.split(":");
        if (u === util)
          s.add(Number(r));
      }
      return [...s].sort((a, b) => a - b);
    }
    async function setLevel(util, region, level) {
      const r = read(true);
      if (!r || !r.wsOpen)
        return "down";
      const d0 = core.markSend(r.mutTick);
      r.ws.send(JSON.stringify({ type: "SetSubscription", region, utility: util, level }));
      const ok = await core.waitConfirm({
        read,
        d0,
        timeoutMs: cfg.confirmMs,
        pred: (x) => (x.st.subscriptions?.[String(region)]?.[util] ?? 0) === level,
        closed: () => {
          throw new Error("socket closed while waiting");
        }
      });
      return !!ok;
    }
    async function step(now = Date.now()) {
      if (busy || unloaded)
        return;
      busy = true;
      try {
        let r = read(true);
        for (const util of NAMES) {
          if (!conf[util].on) {
            info[util] = [];
            continue;
          }
          if (!r) {
            info[util] = [{ text: "Waiting for the game", tone: "muted" }];
            continue;
          }
          const out = [];
          for (const region of regionsOf(util, r.st)) {
            if (unloaded || !conf[util].on)
              break;
            const row = await tend(util, region, r, now);
            out.push(row);
            if (row.sent)
              r = read(true) ?? r;
          }
          info[util] = conf[util].on ? out : [];
        }
        render();
      } catch (e) {
        console.error("[autoUtil]", e);
      } finally {
        busy = false;
      }
    }
    async function tend(util, region, r, now) {
      const key = util + ":" + region, u = UTILS[util];
      let c = ctl.get(key);
      if (!c)
        ctl.set(key, c = { samples: [], first: now, fails: 0, retryAt: 0 });
      const ev = util === "power" ? eventPlan(r.pev, r.tick) : null;
      const m = measure(util, region, r.st, r.catalog, r.tick, r.contracts, r.flows, ev);
      if (c.mode !== m.mode) {
        c.mode = m.mode;
        c.samples = [];
      }
      const evNote = !m.mode ? "" : m.mode === "pre" ? " · keeping batteries for NPC power x" + ev.mult : m.mode === "dear" ? " · on batteries during NPC power x" + ev.mult : " · filling batteries at NPC power x" + ev.mult;
      const { want, over } = wantOf(m, conf[util].spare);
      const urgent = wantOf({ ...m, need: m.need - m.waiting - m.ending }, conf[util].spare).want;
      const mult = util === "power" ? Math.max(1, r.priceMult ?? 1) : 1;
      const holdMs = conf.holdMin * 60000;
      const boughtIn = m.imported ?? 0;
      c.samples.push({ t: now, gross: want + boughtIn });
      while (c.samples.length > 1 && c.samples[0].t < now - holdMs)
        c.samples.shift();
      const peak = Math.min(u.max, Math.max(0, Math.max(...c.samples.map((s) => s.gross)) - boughtIn));
      const money = r.st.items?.[0] ?? 0, bills = billsOf(r.st, r.priceMult ?? 1);
      const ticksToBill = r.tick > 0 ? BILL_TICKS - r.tick % BILL_TICKS : null;
      const d = decide({ util, have: m.have, want, peak, observedMs: now - c.first, holdMs, money, bills, ticksToBill, canLower: Array.isArray(r.contracts), urgent, mult, keepWhy: m.mode === "pre" ? "keeping spare for the batteries before NPC power x" + ev.mult : null });
      const where = regionName(region);
      const row = { region, util, have: m.have, need: m.need, want, kind: d.kind };
      if (util === "power" && (powerHolds.get(region) ?? 0) > r.tick && d.kind === "raise") {
        return { ...row, text: "Held by endgame achievement pass", tone: "muted" };
      }
      if (d.kind === "raise" || d.kind === "lower") {
        if (now < c.retryAt)
          return { ...row, text: "Retrying in " + Math.ceil((c.retryAt - now) / 1000) + " s", tone: "warn" };
        const was = m.have;
        const res = await setLevel(util, region, d.level);
        if (res === "down")
          return { ...row, text: "Waiting for the game connection", tone: "muted" };
        if (res === true) {
          c.fails = 0;
          c.retryAt = 0;
          const why = d.kind === "raise" ? "need " + Math.ceil(m.need) + (d.partial ? ", cash pays for " + d.level + " only" : "") : "highest need in the last " + conf.holdMin + " min: " + peak;
          core.ledger.add(TAG, "action", where + " " + util + " " + u.noun + " " + was + " → " + d.level + " " + unit(util) + " (" + why + ")");
          return { ...row, have: d.level, sent: true, text: (d.kind === "raise" ? "Raised to " : "Lowered to ") + d.level + " " + unit(util) + evNote, tone: "good" };
        }
        if (core.link().state !== "open")
          return { ...row, text: "Waiting for the game connection", tone: "muted" };
        c.fails++;
        c.retryAt = now + Math.min(60000, cfg.backoffMs * 2 ** c.fails);
        core.ledger.add(TAG, "fail", "not confirmed: " + util + " to " + d.level + " " + unit(util) + " (" + c.fails + "/" + MAX_FAILS + ")");
        if (c.fails >= MAX_FAILS) {
          c.fails = 0;
          c.retryAt = now + 600000;
          core.ledger.add(TAG, "fail", "Auto " + util + ": the server did not apply " + MAX_FAILS + " changes in a row; it retries every 10 min");
          renderAll();
        }
        return { ...row, sent: true, text: "Change not confirmed (" + c.fails + "/" + MAX_FAILS + ")", tone: "warn" };
      }
      c.fails = 0;
      c.retryAt = 0;
      const lowNote = m.need < 0 ? " (surplus " + Math.round(-m.need) + ")" : "";
      const boughtNote = m.imported > 0 ? " + " + m.imported + " " + unit(util) + " bought" : "";
      const skipped = [];
      if (m.unequipped > 0)
        skipped.push(Math.ceil(m.unequipped - 0.000000001) + " " + unit(util) + " unequipped");
      if (m.starved > 0)
        skipped.push(Math.ceil(m.starved - 0.000000001) + " " + unit(util) + " missing inputs");
      const skipNote = skipped.length ? " · ignored " + skipped.join(", ") : "";
      if (d.kind === "broke")
        return { ...row, text: "Needs " + want + " " + unit(util) + " but cash cannot cover the upfront " + usd((want - m.have) * u.rate * mult) + " and the next bill" + (mult > 1 ? " (NPC power x" + mult + ")" : ""), tone: "warn" };
      if (over)
        return { ...row, text: "Needs " + Math.ceil(over) + " " + unit(util) + ", the cap is " + u.max, tone: "warn" };
      if (d.kind === "hold")
        return { ...row, text: "Holding " + m.have + " " + unit(util) + boughtNote + ": " + d.why + skipNote, tone: "muted" };
      return { ...row, text: "Following the load: " + m.have + " " + unit(util) + boughtNote + " for " + Math.max(0, Math.ceil(m.need + m.imported)) + " needed" + lowNote + evNote + skipNote, tone: "muted" };
    }
    function ensureLoop() {
      if (anyOn() && !loopTimer && !unloaded) {
        loopTimer = core.every(cfg.cycleMs, step);
      } else if (!anyOn() && loopTimer) {
        loopTimer();
        loopTimer = null;
      }
    }
    function set(util, on) {
      if (!UTILS[util])
        throw new Error("utility must be one of " + NAMES.join(", "));
      on = !!on;
      if (conf[util].on === on)
        return on;
      conf[util].on = on;
      save();
      resetUtil(util);
      core.ledger.add(TAG, "info", "Auto " + util + (on ? " on" : " off"));
      ensureLoop();
      renderAll();
      return on;
    }
    function stop() {
      for (const u of NAMES)
        set(u, false);
    }
    function status() {
      return NAMES.map((u) => u + ": " + (conf[u].on ? info[u].map((x) => (x.region != null ? regionName(x.region) + " " : "") + x.text).join("; ") || "on" : "off")).join(" | ");
    }
    const CSS = ".au-host{position:relative}" + ".au-sw{position:absolute;top:8px;right:10px;display:inline-flex;align-items:center;gap:6px;font-size:11px;color:var(--ink-2,#b6b6ba);cursor:pointer;user-select:none}" + ".au-sw input{position:absolute;opacity:0;width:0;height:0}" + ".au-track{width:26px;height:14px;border-radius:7px;background:var(--surface-3,#27272a);border:1px solid var(--border,rgba(255,255,255,.18));position:relative;transition:background .15s}" + '.au-track::after{content:"";position:absolute;top:1px;left:1px;width:10px;height:10px;border-radius:50%;background:var(--ink-2,#b6b6ba);transition:transform .15s}' + ".au-sw input:checked+.au-track{background:var(--status-good,#22b573);border-color:transparent}.au-sw input:checked+.au-track::after{transform:translateX(12px);background:#fff}" + ".au-sw input:focus-visible+.au-track{outline:2px solid var(--accent,#5b8def);outline-offset:2px}" + ".au-note{margin-top:6px;font-size:11px;line-height:1.4;color:var(--muted,#808086)}.au-note.warn{color:var(--status-warn,#f2a93b)}.au-note.good{color:var(--status-good,#22b573)}" + "@media (prefers-reduced-motion:reduce){.au-track,.au-track::after{transition:none}}";
    let styleEl = null, obs = null, tickTimer = 0, passTimer = 0, mounted = false;
    const tileOf = (util) => [...document.querySelectorAll(".stat-grid > .tile")].find((t) => t.querySelector(":scope > .label")?.textContent.trim() === UTILS[util].tile);
    function inject() {
      if (!HAS_DOM || unloaded || !mounted)
        return;
      for (const util of NAMES) {
        const tile = tileOf(util);
        for (const el of document.querySelectorAll('[data-au="' + util + '"],[data-au-note="' + util + '"],[data-au-ev="' + util + '"]'))
          if (el.parentElement !== tile)
            el.remove();
        if (!tile)
          continue;
        tile.classList.add("au-host");
        let sw = tile.querySelector(':scope > [data-au="' + util + '"]'), note = tile.querySelector(':scope > [data-au-note="' + util + '"]');
        if (!sw) {
          const box = h("input", { type: "checkbox", role: "switch", "aria-label": "Auto " + UTILS[util].noun + " (" + util + ")", onchange: (e) => set(util, e.target.checked) });
          sw = h("label", { class: "au-sw", "data-au": util, title: "Keep the " + UTILS[util].noun + " subscription at what the groups need: up at once, down when the load has stayed low" }, box, h("span", { class: "au-track" }), h("span", {}, "Auto"));
          tile.append(sw);
        }
        if (!note) {
          note = h("div", { class: "au-note", "data-au-note": util });
          tile.append(note);
        }
        const box = sw.querySelector("input");
        if (box.checked !== conf[util].on)
          box.checked = conf[util].on;
        const rows = info[util];
        const text = !conf[util].on ? "" : rows.length ? rows.map((x) => (rows.length > 1 && x.region != null ? regionName(x.region) + ": " : "") + x.text).join(" · ") : "Auto is on";
        const tone = rows.find((x) => x.tone === "warn") ? "warn" : rows.find((x) => x.tone === "good") ? "good" : "";
        if (note.textContent !== text)
          note.textContent = text;
        note.className = "au-note" + (tone ? " " + tone : "");
        note.hidden = !text;
        if (util !== "power")
          continue;
        let evEl = tile.querySelector(':scope > [data-au-ev="power"]');
        if (!evEl) {
          evEl = h("div", { class: "au-note", "data-au-ev": "power" });
          tile.append(evEl);
        }
        const evText = eventLine(core.powerEvent?.(), core.nowTick());
        if (evEl.textContent !== evText)
          evEl.textContent = evText;
        evEl.hidden = !evText;
      }
    }
    const render = () => {
      if (mounted && !unloaded)
        inject();
    };
    const renderAll = () => {
      if (mounted && !unloaded) {
        clearTimeout(passTimer);
        passTimer = setTimeout(inject, 60);
      }
    };
    function mountUi() {
      mounted = true;
      styleEl = h("style", { id: "au-style" }, CSS);
      document.head.append(styleEl);
      obs = core.ui.onDom(renderAll);
      tickTimer = setInterval(inject, 1000);
      inject();
    }
    function unmountUi() {
      mounted = false;
      obs?.();
      obs = null;
      clearInterval(tickTimer);
      clearTimeout(passTimer);
      styleEl?.remove();
      styleEl = null;
      document.querySelectorAll("[data-au],[data-au-note],[data-au-ev]").forEach((e) => e.remove());
      document.querySelectorAll(".au-host").forEach((e) => e.classList.remove("au-host"));
    }
    W.autoUtil = {
      set,
      stop,
      status,
      cfg,
      conf,
      get running() {
        return anyOn();
      },
      exportCfg: () => ({ cfg: persistable() }),
      importCfg(o) {
        const r = apply(o?.cfg ?? o);
        save();
        ensureLoop();
        renderAll();
        return r;
      },
      raiseRoom,
      ask,
      holdPower,
      clearHold,
      _measure: measure,
      _want: wantOf,
      _decide: decide,
      _regionsOf: regionsOf,
      _eventPlan: eventPlan,
      _eventLine: eventLine,
      _step: step,
      _info: info,
      _unload() {
        unloaded = true;
        loopTimer?.();
        loopTimer = null;
        if (mounted)
          unmountUi();
      }
    };
    restore();
    if (anyOn())
      ensureLoop();
    if (HAS_DOM)
      (async () => {
        for (;; ) {
          if (unloaded)
            return;
          if (document.querySelector(".primary-navigation") && read())
            break;
          await core.sleep(500);
        }
        mountUi();
        if (anyOn())
          core.ledger.add(TAG, "info", "resumed: Auto " + NAMES.filter((u) => conf[u].on).join(" + ") + " from the last session");
        console.log('[autoUtil] ready: "Auto" switch on the Load tile (power) and the Supply tile (water) of the Utilities pages, or autoUtil.set("power", true)');
      })();
    return W.autoUtil;
  }

  // src/entries/auto-utilities.js
  boot("Auto utilities", createAutoUtil);

  // src/features/keep-online.js
  function createKeepOnline(core) {
    const W = typeof window !== "undefined" ? window : globalThis;
    if (!core)
      throw new Error("the shared core did not load");
    const HAS_DOM = typeof document !== "undefined" && !!document.body;
    const TAG = "KO";
    const GAP_LOG_MS = 30000;
    if (W.keepOnline?._unload)
      W.keepOnline._unload();
    const watch = { count: -1, changedAt: Date.now(), longestGapMs: 0, ws: null, reconnects: 0, logged: false };
    function check() {
      const s = core.sock, now = Date.now();
      if (s.textMsgs !== watch.count) {
        watch.count = s.textMsgs;
        watch.changedAt = now;
        watch.logged = false;
      } else {
        const gap = now - watch.changedAt;
        if (gap > watch.longestGapMs)
          watch.longestGapMs = gap;
        if (gap > GAP_LOG_MS && !watch.logged) {
          watch.logged = true;
          core.ledger.add(TAG, "info", "no game frame for " + Math.round(gap / 1000) + " s");
        }
      }
      if (s.ws !== watch.ws) {
        if (watch.ws)
          watch.reconnects++;
        watch.ws = s.ws;
      }
    }
    const stopWatch = core.every(5000, check);
    function applySpoof() {
      if (!HAS_DOM)
        return;
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    }
    function status() {
      check();
      return { on: true, realHidden: core.realHidden(), link: core.link().state, longestGapMs: watch.longestGapMs, reconnects: watch.reconnects };
    }
    applySpoof();
    W.keepOnline = {
      status,
      get on() {
        return true;
      },
      _unload() {
        stopWatch();
        if (HAS_DOM) {
          delete document.hidden;
          delete document.visibilityState;
        }
      }
    };
    console.log("[keepOnline] ready: always on (the game sees the tab as visible). keepOnline.status()");
    return W.keepOnline;
  }

  // src/entries/keep-online.js
  boot("keep-online", createKeepOnline);

  // src/features/module-watch.js
  var own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
  var KINDS = { overclock: 61, refiner: 62, efficiency: 131, calibrator: 132, amplifier: 133, blank: 134 };
  var KIND_NAME = { 61: "Overclock", 62: "Refiner", 131: "Efficiency", 132: "Calibrator", 133: "Amplifier", 134: "Blank" };
  var RARITY = ["", "", "Fine", "Superior", "Exceptional", "Legendary", "Mythic"];
  var QUIRKS = { loner: "Loner", twinned: "Twinned", discordant: "Discordant", cornertuned: "CornerTuned", "corner-tuned": "CornerTuned", instrumented: "Instrumented", bulktuned: "BulkTuned", "bulk-tuned": "BulkTuned", specialist: "Specialist", insightful: "Insightful" };
  var OPS = { ">=": "Ge", "<=": "Le", ">": "Gt", "<": "Lt", "=": "Eq" };
  var TOKEN = /([a-z-]+)\s*(>=|<=|=|>|<)\s*(\d+(?:\.\d+)?)|([a-z-]+)|(\S+)/g;
  function parse(q) {
    const f = { kinds: [], nums: [], quirks: [] }, bad = [];
    for (const m of String(q ?? "").toLowerCase().replace(/,/g, " ").matchAll(TOKEN)) {
      const [all, word, op, val, bare, junk] = m;
      if (junk) {
        bad.push(junk);
        continue;
      }
      if (word) {
        if (word === "price" || word === "quirks")
          f.nums.push({ field: word, op, value: Number(val) });
        else if (own(QUIRKS, word))
          f.quirks.push({ quirk: QUIRKS[word], op, value: Number(val) });
        else
          bad.push(all);
        continue;
      }
      const rarity = RARITY.findIndex((r) => r.toLowerCase() === bare);
      if (own(KINDS, bare) != null)
        f.kinds.push(KINDS[bare]);
      else if (rarity > 1)
        f.nums.push({ field: "quirks", op: "=", value: rarity });
      else if (own(QUIRKS, bare))
        f.quirks.push({ quirk: QUIRKS[bare], op: null, value: null });
      else
        bad.push(bare);
    }
    return { f, bad, empty: !f.kinds.length && !f.nums.length && !f.quirks.length };
  }
  var serverFilter = (f) => ({
    items: f.kinds.slice(),
    sides: [],
    regions: [],
    utilities: [],
    quirks: f.quirks.map((q) => ({ quirk: q.quirk, op: q.op != null ? OPS[q.op] : null, value: q.op != null ? q.value : null })),
    nums: f.nums.map((n) => ({ field: n.field === "price" ? "Price" : "QuirkCount", op: OPS[n.op], value: Math.round(n.value * 100) }))
  });
  var cmp = (a, op, b) => op === ">=" ? a >= b : op === "<=" ? a <= b : op === ">" ? a > b : op === "<" ? a < b : a === b;
  function quirkValue(q) {
    switch (q.kind) {
      case "Loner":
      case "Twinned":
      case "Discordant":
      case "Insightful":
        return q.pct;
      case "CornerTuned":
        return q.elsewhere_pct;
      case "BulkTuned":
        return q.outputs_pct;
      default:
        return null;
    }
  }
  function matches(f, l) {
    const m = l?.module;
    if (!m)
      return false;
    if (f.kinds.length && !f.kinds.includes(m.kind))
      return false;
    const quirks = m.quirks ?? [];
    for (const n of f.nums)
      if (!cmp(n.field === "price" ? l.asking_price / 100 : quirks.length, n.op, n.value))
        return false;
    for (const q of f.quirks) {
      const hits = quirks.filter((x) => x.kind === q.quirk);
      if (!hits.length)
        return false;
      if (q.op != null && !hits.some((x) => {
        const v = quirkValue(x);
        return v != null && cmp(v, q.op, q.value);
      }))
        return false;
    }
    return true;
  }
  function moduleName(m) {
    const rarity = RARITY[Math.min(m.quirks?.length ?? 0, RARITY.length - 1)];
    const mk = /Mk(\d+)$/.exec(m.name ?? "")?.[1] ?? (Number.isFinite(m.id) ? m.id + 1 : null);
    return [rarity, (KIND_NAME[m.kind] ?? "Unknown") + " Module", mk != null ? "Mk" + mk : ""].filter(Boolean).join(" ");
  }
  var usd = (cents) => "$" + (cents / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
  function createModuleWatch(core) {
    const W = typeof window !== "undefined" ? window : globalThis;
    if (!core)
      throw new Error("the shared core did not load");
    const HAS_DOM = typeof document !== "undefined" && !!document.body;
    const KEY = "idc.moduleWatch", TAG = "MW", BOARD = "ModuleListings";
    const ROTATE_MS = 20000, TICK_MS = 2000, MAX_WATCHES = 8, SEEN_MAX = 1000;
    if (W.moduleWatch?._unload)
      W.moduleWatch._unload();
    const h = core.h;
    let watches = [], nextId = 1, seen = [], seenSet = new Set;
    function restore() {
      const o = core.settings(KEY).load();
      watches = [];
      for (const w of Array.isArray(o?.watches) ? o.watches : []) {
        const p = parse(w?.q);
        if (!p.bad.length && !p.empty && watches.length < MAX_WATCHES)
          watches.push({ id: Number(w.id) || 0, q: String(w.q).trim(), on: w.on !== false, p });
      }
      nextId = Math.max(1, Number(o?.nextId) || 1, ...watches.map((w) => w.id + 1));
      for (const w of watches)
        if (!w.id)
          w.id = nextId++;
      seen = Array.isArray(o?.seen) ? o.seen.filter((s) => typeof s === "string").slice(-SEEN_MAX) : [];
      seenSet = new Set(seen);
    }
    function save() {
      core.settings(KEY).save({ watches: watches.map(({ id, q, on }) => ({ id, q, on })), nextId, seen });
    }
    function markSeen(key) {
      seen.push(key);
      seenSet.add(key);
      if (seen.length > SEEN_MAX)
        for (const k of seen.splice(0, seen.length - SEEN_MAX))
          seenSet.delete(k);
    }
    function add(q) {
      const text = String(q ?? "").trim(), p = parse(text);
      if (p.bad.length)
        throw new Error("not a filter word: " + p.bad.join(", "));
      if (p.empty)
        throw new Error('a watch needs at least one word, e.g. "overclock mythic price <= 500"');
      if (watches.length >= MAX_WATCHES)
        throw new Error("at most " + MAX_WATCHES + " watches");
      if (watches.some((w) => w.q.toLowerCase() === text.toLowerCase()))
        throw new Error("already watched: " + text);
      const w = { id: nextId++, q: text, on: true, p };
      watches.push(w);
      save();
      core.ledger.add(TAG, "info", "watch added: " + text);
      changed();
      return { id: w.id, q: w.q, on: w.on };
    }
    function find(id) {
      const w = watches.find((x) => x.id === Number(id));
      if (!w)
        throw new Error("no watch " + id);
      return w;
    }
    function toggle(id, on) {
      const w = find(id);
      w.on = on === undefined ? !w.on : !!on;
      save();
      core.ledger.add(TAG, "info", "watch " + (w.on ? "on" : "off") + ": " + w.q);
      changed();
      return w.on;
    }
    function remove(id) {
      const w = find(id);
      watches = watches.filter((x) => x !== w);
      save();
      core.ledger.add(TAG, "info", "watch removed: " + w.q);
      changed();
    }
    const list = () => watches.map(({ id, q, on }) => ({ id, q, on, ...stats.get(id) ?? {} }));
    const onExchangePage = () => /^\/market\/exchange/.test(W.location?.pathname ?? "");
    let cur = null;
    let owner = "none";
    const stats = new Map;
    let pending = 0;
    function tick() {
      if (onExchangePage() && pending) {
        pending = 0;
        core.setBadge(TAG, null);
      }
      core.walk();
      const s = core.sock, ws = s.ws;
      if (!ws || ws.readyState !== 1 || core.link().state !== "open") {
        owner = "none";
        cur = null;
        return;
      }
      const rec = s.boards?.[BOARD];
      const active = watches.filter((w) => w.on);
      if (onExchangePage() || rec && !rec.ours && rec.filter) {
        owner = "page";
        cur = null;
        return;
      }
      if (!active.length) {
        if (rec?.ours && rec.filter)
          core.sendBoardFilter(BOARD, null);
        owner = "none";
        cur = null;
        return;
      }
      owner = "watch";
      const at = cur ? active.findIndex((w) => w.id === cur.id) : -1;
      const due = !rec?.ours || !rec.filter || at < 0 || active.length > 1 && Date.now() - cur.at >= ROTATE_MS;
      if (!due)
        return;
      const next = active[(at + 1) % active.length];
      if (core.sendBoardFilter(BOARD, serverFilter(next.p.f)))
        cur = { id: next.id, at: Date.now() };
    }
    function onFrame(m) {
      if (m.kind === "Listings")
        see(m.listings, m);
      else if (m.kind === "ListingUpdate")
        see(m.changed, null);
    }
    function see(rows, board) {
      const me = core.walk().st?.ssi?.corp_id;
      if (me == null || !Array.isArray(rows))
        return;
      const now = core.nowTick();
      if (board && owner === "watch" && cur)
        stats.set(cur.id, { ...stats.get(cur.id) ?? {}, lastAt: Date.now(), rows: rows.length, truncated: !!board.truncated });
      const hits = new Map;
      for (const l of rows) {
        if (!l || l.id == null || l.seller === me || now && l.expires_at && l.expires_at <= now)
          continue;
        for (const w of watches) {
          if (!w.on)
            continue;
          const key = w.id + ":" + l.id;
          if (seenSet.has(key) || !matches(w.p.f, l))
            continue;
          markSeen(key);
          if (!hits.has(w))
            hits.set(w, []);
          hits.get(w).push(l);
        }
      }
      if (!hits.size)
        return;
      save();
      for (const [w, ls] of hits)
        alert(w, ls.sort((a, b) => a.asking_price - b.asking_price));
      changed();
    }
    function alert(w, ls) {
      const best = ls[0];
      const title = ls.length === 1 ? "Module Exchange: " + moduleName(best.module) + " for " + usd(best.asking_price) : "Module Exchange: " + ls.length + ' new listings match "' + w.q + '"';
      const body = ls.length === 1 ? 'matches "' + w.q + '"' : "cheapest: " + moduleName(best.module) + " for " + usd(best.asking_price);
      core.notify(TAG, title, body);
      if (!core.realHidden())
        core.toast(title + " (" + body + ")", "success");
      const st = stats.get(w.id) ?? {};
      stats.set(w.id, { ...st, alerts: (st.alerts ?? 0) + ls.length });
      if (!onExchangePage()) {
        pending += ls.length;
        core.setBadge(TAG, pending + " module listing" + (pending === 1 ? "" : "s"));
      }
    }
    function status() {
      const c = cur && watches.find((w) => w.id === cur.id);
      const on = watches.filter((w) => w.on).length;
      return {
        owner,
        watching: c ? c.q : null,
        on,
        watches: list(),
        pending,
        alerts: core.notifyPerm(),
        note: owner === "page" ? "The Module Exchange page is open: matching what it shows" : owner === "watch" ? "Checking " + (on > 1 ? "one watch at a time, " + ROTATE_MS / 1000 + " s each" : "the watch") : on ? "Waiting for the game connection" : "No watch is on"
      };
    }
    const CSS = ".mw-btn{display:inline-flex;align-items:center;gap:6px}.mw-btn svg{flex:none}" + ".mw-btn .mw-count{font-size:11px;min-width:16px;padding:0 4px;border-radius:8px;background:var(--surface-3,#27272a);color:var(--ink-2,#b6b6ba);text-align:center}" + ".mw-box{margin:0 0 12px;padding:10px 12px;border:1px solid var(--border,rgba(255,255,255,.12));border-radius:8px;background:var(--surface-2,rgba(255,255,255,.03));font-size:12px}" + ".mw-row{display:flex;align-items:center;gap:8px;padding:4px 0}.mw-row code{flex:1;font:inherit;color:var(--ink,#e4e4e7);overflow-wrap:anywhere}" + ".mw-row .mw-meta{color:var(--muted,#808086);white-space:nowrap}.mw-row.off code{color:var(--muted,#808086)}" + ".mw-add{display:flex;gap:8px;margin-top:8px}.mw-add input{flex:1;min-width:0}" + ".mw-hint{margin-top:6px;color:var(--muted,#808086);line-height:1.4}.mw-hint.warn{color:var(--status-warn,#f2a93b)}";
    const BELL = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11V7a4 4 0 0 1 8 0v4l1 1.5H3L4 11zM6.5 14a1.5 1.5 0 0 0 3 0"/></svg>';
    let styleEl = null, domOff = null, open = false, mounted = false, unloaded = false, lastSig = "", msg = { text: "", warn: false };
    let btn = null, box = null, listEl = null, input = null, hintEl = null, permEl = null;
    function exchangePanel() {
      for (const hd of document.querySelectorAll("section.panel > .panel-head"))
        if (hd.querySelector(":scope > h2")?.textContent.trim() === "Module Exchange")
          return hd.parentElement;
      return null;
    }
    function build() {
      btn = h("button", { type: "button", class: "mw-btn", "data-mw": "btn", title: "Alert me when a module matching a saved filter is listed", "aria-expanded": "false", onclick: () => {
        open = !open;
        lastSig = "";
        inject();
        if (open)
          input.focus();
      } });
      btn.innerHTML = BELL;
      btn.append(h("span", {}, "Watch"), h("span", { class: "mw-count" }, "0"));
      input = h("input", { type: "text", autocomplete: "off", spellcheck: false, placeholder: "e.g. overclock mythic price <= 500", "aria-label": "New watch filter", onkeydown: (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          addFromInput();
        }
      } });
      listEl = h("div", { role: "list", "aria-label": "Watches" });
      hintEl = h("div", { class: "mw-hint", "aria-live": "polite" });
      permEl = h("div", { class: "mw-hint" });
      box = h("div", { class: "mw-box", "data-mw": "box" }, listEl, h("div", { class: "mw-add" }, input, h("button", { type: "button", onclick: addFromInput }, "Add watch")), hintEl, permEl);
    }
    function addFromInput() {
      try {
        add(input.value);
        input.value = "";
        msg = { text: "", warn: false };
      } catch (e) {
        msg = { text: e.message, warn: true };
      }
      lastSig = "";
      inject();
    }
    function renderBox() {
      const sig = JSON.stringify([list(), status().note, msg, core.notifyPerm()]);
      if (sig === lastSig)
        return;
      lastSig = sig;
      const rows = watches.map((w) => {
        const st = stats.get(w.id) ?? {};
        const cb = h("input", { type: "checkbox", checked: w.on, "aria-label": "Watch on: " + w.q, onchange: (e) => toggle(w.id, e.target.checked) });
        const meta = (st.alerts ? st.alerts + " alerted" : "") + (st.truncated ? (st.alerts ? " · " : "") + "server sent part of the matches: narrow it" : "");
        return h("div", { class: "mw-row" + (w.on ? "" : " off"), role: "listitem" }, cb, h("code", {}, w.q), h("span", { class: "mw-meta" }, meta), h("button", { type: "button", "aria-label": "Remove watch " + w.q, title: "Remove", onclick: () => remove(w.id) }, "×"));
      });
      listEl.replaceChildren(...rows.length ? rows : [h("div", { class: "mw-hint" }, "No watches yet. Words: overclock, refiner, fine … mythic, twinned >= 10, quirks >= 3, price <= 500.")]);
      hintEl.textContent = msg.text || status().note;
      hintEl.className = "mw-hint" + (msg.warn ? " warn" : "");
      const perm = core.notifyPerm();
      permEl.replaceChildren(...perm === "default" ? ["Alerts show here while the tab is visible. ", h("button", { type: "button", onclick: async () => {
        await core.askNotify();
        lastSig = "";
        inject();
      } }, "Allow desktop alerts"), " for when it is hidden."] : [perm === "granted" ? "Desktop alerts are on while the tab is hidden." : perm === "denied" ? "Desktop alerts are blocked in this browser: alerts show only while the tab is visible." : ""]);
    }
    function inject() {
      if (!HAS_DOM || unloaded || !mounted)
        return;
      const panel = onExchangePage() ? exchangePanel() : null;
      if (!panel) {
        btn?.remove();
        box?.remove();
        return;
      }
      if (!btn)
        build();
      const head = panel.querySelector(":scope > .panel-head"), spacer = head.querySelector(":scope > .spacer");
      if (btn.parentElement !== head)
        (spacer ?? head.lastElementChild).after(btn);
      const count = String(watches.filter((w) => w.on).length);
      if (btn.lastChild.textContent !== count)
        btn.lastChild.textContent = count;
      btn.setAttribute("aria-expanded", String(open));
      if (!open) {
        box.remove();
        return;
      }
      if (box.previousElementSibling !== head)
        head.after(box);
      renderBox();
    }
    const changed = () => {
      lastSig = "";
      if (mounted)
        inject();
    };
    function mountUi() {
      mounted = true;
      styleEl = h("style", { id: "mw-style" }, CSS);
      document.head.append(styleEl);
      domOff = core.ui.onDom(inject);
      inject();
    }
    restore();
    const frameOff = core.onFrame(onFrame);
    const stopTick = core.every(TICK_MS, tick);
    W.moduleWatch = {
      add,
      remove,
      toggle,
      list,
      status,
      exportCfg: () => ({ watches: watches.map(({ q, on }) => ({ q, on })) }),
      importCfg(o) {
        const applied = [], skipped = [];
        if (!Array.isArray(o?.watches))
          return { applied, skipped: ["watches"] };
        for (const w of o.watches) {
          const have = watches.find((x) => x.q.toLowerCase() === String(w?.q ?? "").trim().toLowerCase());
          try {
            if (have)
              toggle(have.id, w.on !== false);
            else {
              const n = add(w.q);
              if (w.on === false)
                toggle(n.id, false);
            }
            applied.push(String(w.q));
          } catch {
            skipped.push(String(w?.q));
          }
        }
        return { applied, skipped };
      },
      kinds: KINDS,
      name: moduleName,
      _parse: parse,
      _matches: matches,
      _serverFilter: serverFilter,
      _tick: tick,
      _name: moduleName,
      _unload() {
        unloaded = true;
        stopTick();
        frameOff();
        const rec = core.sock?.boards?.[BOARD];
        if (rec?.ours && rec.filter)
          core.sendBoardFilter(BOARD, null);
        core.setBadge(TAG, null);
        domOff?.();
        styleEl?.remove();
        btn?.remove();
        box?.remove();
      }
    };
    if (HAS_DOM)
      (async () => {
        while (!document.querySelector(".primary-navigation")) {
          if (unloaded)
            return;
          await core.sleep(500);
        }
        if (unloaded)
          return;
        mountUi();
      })();
    console.log("[moduleWatch] ready: " + watches.filter((w) => w.on).length + ' watch(es) on. "Watch" button on the Module Exchange page, or moduleWatch.add("overclock mythic price <= 500")');
    return W.moduleWatch;
  }

  // src/entries/module-watch.js
  boot("module watch", createModuleWatch);

  // src/features/auto-modules.js
  function createAutoModules(core, mwArg) {
    const W = typeof window !== "undefined" ? window : globalThis;
    if (!core)
      throw new Error("the shared core did not load");
    const mw = mwArg ?? W.moduleWatch ?? { kinds: KINDS, name: moduleName };
    if (!mw?.kinds)
      throw new Error("module watch did not load");
    const HAS_DOM = typeof document !== "undefined" && !!document.body;
    const KEY = "autoModules.v1", TAG = "AM";
    if (W.autoModules?._unload)
      W.autoModules._unload();
    const { modId, usedCells, fleetCells, freeModules } = core.modules;
    const h = core.h;
    const CELLS = ["0,-1", "1,-1", "1,0", "0,1", "-1,1", "-1,0"];
    const HEX_EDGES = [
      ["0,-1", 0, "1,-1", 3],
      ["1,-1", 5, "1,0", 2],
      ["1,0", 4, "0,1", 1],
      ["0,1", 3, "-1,1", 0],
      ["-1,1", 2, "-1,0", 5],
      ["-1,0", 1, "0,-1", 4]
    ];
    const FLEET_CELLS = ["0", "1"];
    const FLEET_KINDS = new Set([61, 62]);
    const CELL_NAME = { "0,-1": "upper left", "1,-1": "upper right", "-1,0": "left", "1,0": "right", "-1,1": "lower left", "0,1": "lower right" };
    const COORDS = [[0, 0], [1, 0], [-2, 1], [1, 2]];
    const hopsOf = (a = 0, b = 0) => {
      const p = COORDS[a] ?? [0, 0], q = COORDS[b] ?? [0, 0];
      const dq = p[0] - q[0], dr = p[1] - q[1];
      return 1 + (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
    };
    const KNOWN = new Set(Object.values(mw.kinds));
    const TIE = 0.0001;
    const POWER_CPH = 1000 * 6, WATER_CPH = 400 * 6;
    const MD_PER_QUIRK_H = 7200 / 240;
    const COST = [1000, 1e4, 1e5];
    const FUEL_ITEM = core.FUEL_ITEM ?? 60;
    const INSPIRATION_ITEM = 135, MANIFEST_SEAL_ITEM = 138, TUNE_INSP_COST = 1500, TUNE_SEAL_COST = 1;
    const COLORS = ["b", "r", "g", "y"];
    const COLOR_NAME = { b: "Blue", r: "Red", g: "Green", y: "Yellow" };
    const sealStock = (st) => core.achievements?.totalStock?.(st, MANIFEST_SEAL_ITEM) ?? (Number(st?.items?.[MANIFEST_SEAL_ITEM]) || 0) + Object.values(st?.stock ?? {}).reduce((a, r) => a + (Number(r?.[MANIFEST_SEAL_ITEM]) || 0), 0);
    const qf = (q) => 0.95 + 0.19 * q / (q + 10);
    const succ = (tier, focus, bonus) => Math.min(95, Math.floor(([90, 70, 50][tier] - 5 * focus) * (100 + bonus) / 100));
    const layoutKey = (b, mods) => b + JSON.stringify(mods);
    const curMods = (g) => Object.fromEntries(usedCells(g).map(([c, m]) => [c, modId(m)]));
    let drawsMemo = new Map;
    const drawsPct = (g) => usedCells(g).length ? drawsMemo.get(layoutKey(g.building, curMods(g))) ?? 100 : 100;
    const MAX_FAILS = 3;
    const cfg = { cycleMs: 5000, confirmMs: 1e4, backoffMs: 5000, margin: 0.02, replanMs: 60000 };
    const conf = { on: true, fleet: true, achievements: true, tuneResonator: false };
    const usd = (c) => (c < 0 ? "−$" : "$") + Math.abs(c / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
    const same = (a, b) => a != null && b != null && String(a) === String(b);
    const movable = (d) => KNOWN.has(d.kind);
    const pctOf = (d, k) => (d?.quirks ?? []).filter((q) => q?.kind === k).reduce((a, q) => a + (k === "Insightful" ? q.pct ?? 0 : 1), 0);
    function achievementLayout(st, groups, pool, def) {
      const unlocked = core.achievements?.unlockedSet?.(st) ?? new Set;
      if (!unlocked.has(21)) {
        const isSpec = (id, b) => (def(id)?.quirks ?? []).some((q) => q?.kind === "Specialist" && Number(q.building) === Number(b));
        for (const g of groups) {
          if (g.fleet || g.lab || !g.open.length)
            continue;
          if (Object.values(g.fixed).some((id) => !isSpec(id, g.building)))
            continue;
          const cands = pool.filter((id) => isSpec(id, g.building));
          if (cands.length >= g.open.length) {
            return { achId: 21, group: g, cells: Object.fromEntries(g.open.map((c, i) => [c, cands[i]])) };
          }
        }
      }
      if (!unlocked.has(29)) {
        const sidesOf = (id) => {
          const s = def(id)?.sides;
          return typeof s === "string" && s.length === 6 ? s : null;
        };
        const sideCands = pool.filter((id) => sidesOf(id) != null);
        if (sideCands.length >= 6) {
          const edgesOk = (placed) => HEX_EDGES.every(([a, sa, b, sb]) => !((a in placed) && (b in placed)) || sidesOf(placed[a])[sa] === sidesOf(placed[b])[sb]);
          const triedFixed = new Set;
          for (const g of groups) {
            if (g.fleet || g.lab || g.open.length + Object.keys(g.fixed).length !== 6)
              continue;
            if (Object.values(g.fixed).some((id) => !sidesOf(id)) || !edgesOk(g.fixed))
              continue;
            const fKey = Object.entries(g.fixed).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([c, id]) => c + ":" + sidesOf(id)).join("|");
            if (triedFixed.has(fKey))
              continue;
            triedFixed.add(fKey);
            const placed = { ...g.fixed }, used = new Set(Object.values(g.fixed));
            let visits = 0, solved = null;
            const dfs = (idx) => {
              if (solved || ++visits > 5000)
                return;
              if (idx === g.open.length) {
                solved = Object.fromEntries(g.open.map((c) => [c, placed[c]]));
                return;
              }
              const cell = g.open[idx];
              for (const id of sideCands) {
                if (used.has(id))
                  continue;
                placed[cell] = id;
                if (edgesOk(placed)) {
                  used.add(id);
                  dfs(idx + 1);
                  used.delete(id);
                  if (solved)
                    return;
                }
                delete placed[cell];
              }
            };
            dfs(0);
            if (solved)
              return { achId: 29, group: g, cells: solved };
          }
        }
      }
      return null;
    }
    function* planGen(st, catalog, engine, { margin = cfg.margin, fleet = conf.fleet, achievements = conf.achievements, tuneResonator = conf.tuneResonator, budgetMs = 200 } = {}) {
      const clock = () => globalThis.performance?.now?.() ?? Date.now();
      const tStart = clock();
      const items = new Map((catalog.items ?? []).map((i) => [i.id, i.base_value ?? 0]));
      const recipes = new Map((catalog.recipes ?? []).map((r) => [r.id, r]));
      const bName = new Map((catalog.buildings ?? []).map((b) => [b.id, b.name]));
      const defs = st.module_defs ?? {};
      const def = (id) => defs[id] ?? defs[String(id)] ?? null;
      const memo = new Map;
      const report = (b, layout) => {
        let k = String(b);
        for (let i = 0;i < 6; i++) {
          const id = layout[CELLS[i]];
          if (id != null)
            k += "|" + i + ":" + id;
        }
        let r = memo.get(k);
        if (!r) {
          r = JSON.parse(engine.moduleReport(b, JSON.stringify(layout)));
          memo.set(k, r);
        }
        return r;
      };
      const bOf = new Map((catalog.buildings ?? []).map((b) => [b.id, b]));
      const isLab = (g) => bName.get(g.building) === "Manufacturing Lab";
      const retail = new Set(Object.values(st.groups ?? {}).filter((g) => !g.paused && Array.isArray(g.assortment)).flatMap((g) => g.assortment));
      const worth = (list, mult = (_id) => 1) => (list ?? []).reduce((a, x) => a + x.amount * (items.get(x.item) ?? 0) * mult(x.item), 0);
      const sumQ = (layout, k) => Object.values(layout).reduce((a, id) => a + pctOf(def(id), k), 0);
      const projects = Object.values(st.mfg_research ?? {}).filter((x) => x && COST[x.tier] != null);
      const projTicks = (product) => {
        const ts = (catalog.recipes ?? []).filter((r) => r.inputs?.length && r.outputs?.some((o) => o.item === product)).map((r) => r.ticks);
        return Math.min(86400, Math.max(7200, (ts.length ? Math.min(...ts) : 240) * 4));
      };
      const labsOwned = Object.values(st.groups ?? {}).filter(isLab).reduce((a, g) => a + g.count, 0) + Object.values(st.building_pool ?? {}).reduce((a, p) => a + Object.entries(p ?? {}).filter(([b]) => bName.get(Number(b)) === "Manufacturing Lab").reduce((s, [, n]) => s + n, 0), 0);
      const mdSaved = (bonus0, bonus1) => projects.reduce((a, p) => {
        const f = p.context ?? 0, s0 = succ(p.tier, f, bonus0), s1 = succ(p.tier, f, bonus1);
        return s1 > 0 ? a + 7200 / projTicks(p.product) * COST[p.tier] * (1 - s0 / s1) : a;
      }, 0);
      const hqSpeed = core.hq?.productionSpeedBonus?.(st, catalog) ?? 0;
      const calBonus = core.hq?.calibratorQualityBonus?.(st, catalog) ?? 0;
      const fleetFuelBase = core.hq?.fleetFuelBonus?.(st, catalog) ?? 0;
      const fleetSpdBonus = core.hq?.fleetSpeedBonus?.(st, catalog) ?? 0;
      const fuelBase = items.get(FUEL_ITEM) ?? 0;
      const baseFleetSpd = Math.min(Math.max(0, Number(st.fleet_speed) || 0), 4) * 25 + fleetSpdBonus;
      const truckShips = (st.shipments ?? []).filter((s) => (s.trucks ?? 0) > 0).map((s) => {
        const hops = hopsOf(s.from_region ?? s.region ?? 0, s.corp_region ?? 0);
        const transit = Math.max(1, s.transit || s.remaining || Math.floor(240 * hops * 100 / (100 + baseFleetSpd)));
        const tripsH = s.trucks * 7200 / (2 * transit);
        const cargoVal = s.money > 0 ? s.money : (s.amount ?? 0) * (items.get(s.item) ?? 0);
        return { hops, tripsH, trucks: s.trucks, cargoVal };
      });
      const fleetValue = (layout) => {
        let cut = fleetFuelBase, spdBonus = 0;
        for (const id of Object.values(layout)) {
          const d = def(id);
          if (!d || !FLEET_KINDS.has(d.kind))
            return { u: -Infinity, m: 0, v: -Infinity };
          if (d.kind === 62)
            cut += Math.max(0, -(d.inputs_bonus ?? 0));
          if (d.kind === 61)
            spdBonus += Math.max(0, 15 - (d.ticks_bonus ?? 0));
        }
        const baseCut = Math.min(50, fleetFuelBase);
        cut = Math.min(50, cut);
        let u = 0;
        for (const s of truckShips) {
          if (cut > baseCut)
            u += s.tripsH * (Math.floor(5 * s.hops * (100 - baseCut) / 100) - Math.floor(5 * s.hops * (100 - cut) / 100)) * fuelBase;
          if (spdBonus > 0) {
            const perTruckVal = s.cargoVal > 0 ? s.cargoVal / Math.max(1, s.trucks) * 0.02 : 100;
            u += s.tripsH * ((100 + baseFleetSpd + spdBonus) / (100 + baseFleetSpd) - 1) * perTruckVal;
          }
        }
        return { u, m: 0, v: u };
      };
      const value = (g, layout) => {
        if (g.fleet)
          return fleetValue(layout);
        let u = 0, m = 0;
        if (g.lab)
          m = mdSaved(g.bonus, g.bonus + sumQ(layout, "Insightful"));
        else {
          const r = report(g.building, layout), rc = g.rc, bd = bOf.get(g.building);
          const t = Math.max(1, Math.floor(rc.ticks * 100 / (100 + r.speed + hqSpeed)));
          const q0 = rc.quality ?? 0, calCount = calBonus ? Object.values(layout).filter((id) => def(id)?.kind === 132).length : 0;
          const qm = (item) => retail.has(item) ? qf(q0 + (r.quality + calCount * calBonus) / 100) / qf(0) : 1;
          u = g.count * g.rate * 7200 / t * (worth(rc.outputs, qm) * r.outputs_pct / 100 - worth(rc.inputs) * r.inputs_pct / 100) - g.count * ((bd?.draws?.power ?? 0) * POWER_CPH + (bd?.draws?.water ?? 0) * WATER_CPH) * r.draws_pct / 100;
          m = MD_PER_QUIRK_H * sumQ(layout, "Instrumented");
        }
        return { u, m, v: u + TIE * m };
      };
      const cornerCell = new Map, hasDirSides = new Map, hasAdj = new Map;
      const noteTrait = (id, d) => {
        if (id == null || hasAdj.has(id))
          return;
        const ct = (d?.quirks ?? []).find((q) => q?.kind === "CornerTuned");
        if (ct?.cell)
          cornerCell.set(id, ct.cell);
        const ds = typeof d?.sides === "string" && d.sides.length === 6 && !/^(.)\1{5}$/.test(d.sides);
        hasDirSides.set(id, ds);
        const adj = !!ct || ds || (d?.neighbor_pct ?? 0) !== 0 || d?.kind === 133 || typeof d?.sides === "string" && d.sides.length === 6 || (d?.quirks ?? []).some((q) => q?.kind === "Twinned" || q?.kind === "Discordant" || q?.kind === "Loner");
        hasAdj.set(id, adj);
      };
      for (const d of Object.values(defs))
        if (d?.id != null)
          noteTrait(d.id, d);
      const groups = [];
      for (const [id, g] of Object.entries(st.groups ?? {})) {
        const rc = g.recipe != null ? st.recipes?.[String(g.recipe)] ?? recipes.get(g.recipe) : null;
        if (!(g.count > 0) || g.paused || !rc && !isLab(g))
          continue;
        const fixed = {}, cur = {};
        for (const [cell, m] of usedCells(g)) {
          const mid = modId(m), d = def(mid);
          noteTrait(mid, d);
          (d && movable(d) ? cur : fixed)[cell] = mid;
        }
        const x = { id: Number(id), name: g.name || bName.get(g.building) || "group", building: g.building, count: g.count, rc, lab: !rc, rate: st.layouts?.[String(g.recipe)]?.fx?.rate ?? 1, fixed, cur, open: CELLS.filter((c) => !(c in fixed)) };
        if (x.lab)
          x.bonus = labsOwned + Object.entries(st.groups ?? {}).filter(([k, o]) => k !== id && isLab(o)).reduce((a, [, o]) => a + sumQ(curMods(o), "Insightful"), 0);
        x.base = value(x, fixed);
        groups.push(x);
      }
      const dispatchId = (catalog.buildings ?? []).find((b) => b.name === "Dispatch Office")?.id;
      const hasDispatch = fleetCells(st).length > 0 || dispatchId != null && (Object.values(st.groups ?? {}).some((g) => g.building === dispatchId && g.count > 0) || Object.values(st.building_pool ?? {}).some((p) => (p?.[dispatchId] ?? 0) > 0));
      if (fleet && hasDispatch) {
        const fixed = {}, cur = {};
        for (const [slot, id] of fleetCells(st)) {
          const d = def(id);
          noteTrait(id, d);
          (d && movable(d) && FLEET_KINDS.has(d.kind) ? cur : fixed)[slot] = id;
        }
        const fg = { id: "fleet", fleet: true, name: "Fleet", fixed, cur, open: FLEET_CELLS.filter((c) => !(c in fixed)) };
        fg.base = value(fg, fixed);
        groups.push(fg);
      }
      const drawsOut = new Map(groups.filter((g) => !g.lab && !g.fleet && usedCells(st.groups[g.id]).length).map((g) => {
        const mods = curMods(st.groups[g.id]);
        return [layoutKey(g.building, mods), report(g.building, mods).draws_pct];
      }));
      const pool = [...freeModules(st).filter(movable).map((d) => d.id), ...groups.flatMap((g) => Object.values(g.cur))];
      const val = (g, layout) => value(g, layout).v - g.base.v;
      const parts = (g, layout) => {
        const x = value(g, layout);
        return { u: x.u - g.base.u, m: x.m - g.base.m };
      };
      const trait = (map, id) => map.get(id) ?? map.get(Number(id)) ?? false;
      const cornerOf = (id) => cornerCell.get(id) ?? cornerCell.get(Number(id)) ?? null;
      const anyAdj = (g, ids) => ids.some((m) => trait(hasAdj, m)) || Object.values(g.fixed).some((m) => trait(hasAdj, m));
      const anyPos = (g, ids) => Object.keys(g.fixed).length > 0 || ids.some((m) => cornerOf(m) != null || trait(hasDirSides, m));
      function placeSimple(g, ids) {
        if (ids.length > g.open.length)
          return { v: -Infinity, cells: {} };
        if (g.fleet && ids.some((m) => !FLEET_KINDS.has(def(m)?.kind)))
          return { v: -Infinity, cells: {} };
        const cells = {}, keep = new Set;
        for (const [c, m] of Object.entries(g.cur))
          if (ids.includes(m)) {
            cells[c] = m;
            keep.add(m);
          }
        let idx = 0;
        for (const m of ids)
          if (!keep.has(m)) {
            while (idx < g.open.length && g.open[idx] in cells)
              idx++;
            if (idx < g.open.length)
              cells[g.open[idx++]] = m;
          }
        return { v: val(g, { ...g.fixed, ...cells }), cells };
      }
      const soloMemo = new Map;
      function evalSolo(g, m) {
        const k = g.id + ":" + m;
        if (soloMemo.has(k))
          return soloMemo.get(k);
        let r;
        if (g.fleet || g.lab)
          r = placeSimple(g, [m]);
        else if (!g.open.length)
          r = { v: -Infinity, cells: {} };
        else if (Object.keys(g.fixed).length === 0) {
          const ct = cornerOf(m);
          const cands = ct && g.open.includes(ct) ? [ct, g.open.find((c) => c !== ct)].filter(Boolean) : [g.open[0]];
          let best = null;
          for (const c of cands) {
            const cells = { [c]: m }, v = val(g, cells);
            if (!best || v > best.v + 0.000000001)
              best = { v, cells };
          }
          r = best ?? { v: -Infinity, cells: {} };
        } else {
          let best = null;
          for (const c of g.open) {
            const cells = { [c]: m }, v = val(g, { ...g.fixed, ...cells });
            if (!best || v > best.v + 0.000000001)
              best = { v, cells };
          }
          r = best ?? { v: -Infinity, cells: {} };
        }
        soloMemo.set(k, r);
        return r;
      }
      function evalAdd(g, baseCells, m) {
        const ks = Object.keys(baseCells);
        if (ks.length >= g.open.length)
          return { v: -Infinity, cells: {} };
        if (g.fleet || g.lab)
          return placeSimple(g, [...Object.values(baseCells), m]);
        if (!ks.length)
          return evalSolo(g, m);
        if (!anyAdj(g, [...Object.values(baseCells), m])) {
          const c = g.open.find((x) => !(x in baseCells));
          const cells = { ...baseCells, [c]: m };
          return { v: val(g, { ...g.fixed, ...cells }), cells };
        }
        let best = null;
        const empties = g.open.filter((c) => !(c in baseCells));
        for (const c of empties) {
          const cells = { ...baseCells, [c]: m }, v = val(g, { ...g.fixed, ...cells });
          if (!best || v > best.v + 0.000000001)
            best = { v, cells };
        }
        const ct = cornerOf(m);
        if (ct && ct in baseCells && empties.length) {
          const old = baseCells[ct];
          for (const e of empties) {
            const cells = { ...baseCells, [ct]: m, [e]: old }, v = val(g, { ...g.fixed, ...cells });
            if (!best || v > best.v + 0.000000001)
              best = { v, cells };
          }
        }
        if (best && ks.length >= 2) {
          const baseB = best.cells;
          const mc = Object.keys(baseB).find((c) => baseB[c] === m);
          for (const c of Object.keys(baseB)) {
            if (c === mc)
              continue;
            const cells = { ...baseB, [mc]: baseB[c], [c]: m }, v = val(g, { ...g.fixed, ...cells });
            if (v > best.v + 0.000000001)
              best = { v, cells };
          }
        }
        return best ?? { v: -Infinity, cells: {} };
      }
      function evalRemove(g, baseCells, m) {
        if (g.fleet || g.lab) {
          const ids = Object.values(baseCells).filter((x) => x !== m);
          return ids.length ? placeSimple(g, ids) : { v: 0, cells: {} };
        }
        const cells = { ...baseCells };
        for (const c of Object.keys(cells))
          if (cells[c] === m) {
            delete cells[c];
            break;
          }
        return Object.keys(cells).length ? { v: val(g, { ...g.fixed, ...cells }), cells } : { v: 0, cells: {} };
      }
      function evalReplace(g, baseCells, outM, inM) {
        if (g.fleet || g.lab)
          return placeSimple(g, Object.values(baseCells).map((x) => x === outM ? inM : x));
        const base = { ...baseCells };
        let slot = null;
        for (const c of Object.keys(base))
          if (base[c] === outM) {
            slot = c;
            break;
          }
        if (!slot)
          return { v: -Infinity, cells: {} };
        base[slot] = inM;
        let best = { v: val(g, { ...g.fixed, ...base }), cells: base };
        if (!anyAdj(g, Object.values(base)))
          return best;
        for (const c of g.open) {
          if (c === slot)
            continue;
          const cells = { ...base };
          if (c in cells) {
            cells[slot] = cells[c];
            cells[c] = inM;
          } else {
            delete cells[slot];
            cells[c] = inM;
          }
          const v = val(g, { ...g.fixed, ...cells });
          if (v > best.v + 0.000000001)
            best = { v, cells };
        }
        return best;
      }
      function polish2opt(g, cur) {
        const ids = Object.values(cur.cells);
        if (ids.length < 2 || g.fleet || g.lab || !anyAdj(g, ids))
          return cur;
        for (let pass = 0;pass < 3; pass++) {
          let improved = false;
          for (let i = 0;i < g.open.length; i++) {
            for (let j = i + 1;j < g.open.length; j++) {
              const ci = g.open[i], cj = g.open[j];
              if (!(ci in cur.cells) && !(cj in cur.cells))
                continue;
              const cells = { ...cur.cells }, ti = cells[ci], tj = cells[cj];
              if (tj == null)
                delete cells[ci];
              else
                cells[ci] = tj;
              if (ti == null)
                delete cells[cj];
              else
                cells[cj] = ti;
              const v = val(g, { ...g.fixed, ...cells });
              if (v > cur.v + 0.000000001) {
                cur = { v, cells };
                improved = true;
              }
            }
          }
          if (!improved)
            break;
        }
        return cur;
      }
      function bestExact(g, ids, start, overBudget) {
        if (!ids.length)
          return { v: 0, cells: {} };
        let top = start ?? null;
        const curCells = Object.fromEntries(Object.entries(g.cur).filter(([, m]) => ids.includes(m)));
        if (Object.keys(curCells).length === ids.length) {
          const cv = val(g, { ...g.fixed, ...curCells });
          if (!top || cv >= top.v - 0.000000001)
            top = { v: cv, cells: curCells };
        }
        if (g.fleet || g.lab || !anyAdj(g, ids)) {
          const sim = placeSimple(g, ids);
          return top && top.v >= sim.v - 0.000000001 ? top : sim;
        }
        if (ids.length === 1) {
          const sol = evalSolo(g, ids[0]);
          return top && top.v >= sol.v - 0.000000001 ? top : sol;
        }
        if (overBudget)
          return polish2opt(g, top ?? placeSimple(g, ids));
        const sym = g.open.length === 6 && !anyPos(g, ids);
        const cells = {}, used = new Uint8Array(g.open.length);
        const pick = (i) => {
          if (i === ids.length) {
            const v = val(g, { ...g.fixed, ...cells });
            if (!top || v > top.v + 0.000000001)
              top = { v, cells: { ...cells } };
            return;
          }
          if (sym && i === 0) {
            used[0] = 1;
            cells[g.open[0]] = ids[0];
            pick(1);
            delete cells[g.open[0]];
            used[0] = 0;
            return;
          }
          const maxJ = sym && i === 1 ? 4 : g.open.length;
          for (let j = 0;j < maxJ; j++) {
            if (used[j])
              continue;
            used[j] = 1;
            cells[g.open[j]] = ids[i];
            pick(i + 1);
            delete cells[g.open[j]];
            used[j] = 0;
          }
        };
        if (ids.length <= g.open.length)
          pick(0);
        return top ?? { v: -Infinity, cells: {} };
      }
      const on = new Map(pool.map((m) => [m, -1]));
      const lays = groups.map(() => ({})), gv = groups.map(() => 0), gc = groups.map(() => 0);
      const setG = (gi, r) => {
        const p = polish2opt(groups[gi], r);
        lays[gi] = p.cells;
        gv[gi] = p.v;
        gc[gi] = Object.keys(p.cells).length;
      };
      const soloScore = new Map(pool.map((m) => [m, Math.max(0, ...groups.map((g) => evalSolo(g, m).v))]));
      const orderedPool = [...pool].sort((a, b) => soloScore.get(b) - soloScore.get(a) || a - b);
      for (const m of orderedPool) {
        yield;
        let bi = -1, bd = 0.000000001, br = null;
        for (let gi = 0;gi < groups.length; gi++) {
          if (gc[gi] >= groups[gi].open.length)
            continue;
          const r = evalAdd(groups[gi], lays[gi], m), d = r.v - gv[gi];
          if (d > bd) {
            bd = d;
            bi = gi;
            br = r;
          }
        }
        if (bi >= 0) {
          on.set(m, bi);
          setG(bi, br);
        }
      }
      let dirty = new Set([...groups.keys(), -1]);
      for (let pass = 0;pass < 30; pass++) {
        const nextDirty = new Set;
        for (const m of orderedPool) {
          if (clock() - tStart > budgetMs)
            break;
          yield;
          const a = on.get(m);
          const remA = a >= 0 ? evalRemove(groups[a], lays[a], m) : null;
          const da = a >= 0 ? remA.v - gv[a] : 0;
          let bestD = 0.000001, act = null;
          if (a >= 0 && dirty.has(a) && da > bestD) {
            bestD = da;
            act = { k: "r", a, remA };
          }
          for (let b = 0;b < groups.length; b++) {
            if (b === a)
              continue;
            if (!dirty.has(a) && !dirty.has(b))
              continue;
            if (gc[b] < groups[b].open.length) {
              const addB = evalAdd(groups[b], lays[b], m), d = da + addB.v - gv[b];
              if (d > bestD) {
                bestD = d;
                act = { k: "m", a, b, remA, addB };
              }
            }
            for (const n of Object.values(lays[b])) {
              const repB = evalReplace(groups[b], lays[b], n, m), dB = repB.v - gv[b];
              if (a < 0) {
                if (dB > bestD) {
                  bestD = dB;
                  act = { k: "sf", b, m, n, repB };
                }
              } else {
                const repA = evalReplace(groups[a], lays[a], m, n), d = repA.v - gv[a] + dB;
                if (d > bestD) {
                  bestD = d;
                  act = { k: "s", a, b, m, n, repA, repB };
                }
              }
            }
          }
          if (act) {
            nextDirty.add(a);
            if (act.k === "r") {
              on.set(m, -1);
              setG(a, act.remA);
              nextDirty.add(-1);
            } else if (act.k === "m") {
              if (a >= 0)
                setG(a, act.remA);
              on.set(m, act.b);
              setG(act.b, act.addB);
              nextDirty.add(act.b);
            } else if (act.k === "sf") {
              on.set(m, act.b);
              on.set(act.n, -1);
              setG(act.b, act.repB);
              nextDirty.add(act.b);
              nextDirty.add(-1);
            } else {
              on.set(m, act.b);
              on.set(act.n, a);
              setG(a, act.repA);
              setG(act.b, act.repB);
              nextDirty.add(act.b);
            }
          }
        }
        dirty = nextDirty;
        if (!dirty.size || clock() - tStart > budgetMs)
          break;
      }
      const bestCells = {}, rows = [];
      let cur = 0, top = 0, curM = 0, topM = 0;
      for (let gi = 0;gi < groups.length; gi++) {
        yield;
        const g = groups[gi], s = Object.values(lays[gi]);
        const b = bestExact(g, s, { v: gv[gi], cells: lays[gi] }, clock() - tStart > budgetMs);
        const nowL = { ...g.fixed, ...g.cur }, nowV = val(g, nowL);
        const sameSet = s.length === Object.keys(g.cur).length && s.every((m) => Object.values(g.cur).includes(m));
        const cells = sameSet && b.v - nowV < margin * Math.abs(nowV) ? g.cur : b.cells;
        const pn = parts(g, nowL), pb = cells === g.cur ? pn : parts(g, { ...g.fixed, ...cells });
        bestCells[g.id] = cells;
        rows.push({ group: g.id, name: g.name, now: pn.u, best: pb.u, nowM: pn.m, bestM: pb.m });
        cur += pn.u;
        top += pb.u;
        curM += pn.m;
        topM += pb.m;
      }
      const achPlan = achievements && st.achievements != null ? achievementLayout(st, groups, pool, def) : null;
      const adopt = !!achPlan || top - cur > 0.000001 && top - cur >= margin * Math.abs(cur) || top - cur > -0.000001 && topM - curM > 0.000001;
      const target = Object.fromEntries(groups.map((g) => [g.id, { ...g.fixed, ...achPlan ? g.id === achPlan.group.id ? achPlan.cells : g.cur : adopt ? bestCells[g.id] : g.cur }]));
      const where = new Map;
      for (const g of groups)
        for (const [cell, m] of Object.entries(g.cur))
          where.set(m, { group: g.id, cell });
      const to = new Map;
      if (adopt) {
        for (const g of groups)
          for (const [cell, m] of Object.entries(target[g.id]))
            if (!(cell in g.fixed))
              to.set(m, { group: g.id, cell });
      }
      const gname = (id) => id === "fleet" ? "Fleet" : "group " + id + " (" + (groups.find((g) => g.id === id)?.name ?? bName.get(st.groups[id]?.building) ?? "?") + ")";
      const locName = (loc) => loc.group === "fleet" ? "Fleet slot " + (Number(loc.cell) + 1) : gname(loc.group) + " " + CELL_NAME[loc.cell];
      const gain = (id) => {
        const r = rows.find((x) => x.group === id);
        if (!r)
          return "";
        const du = r.best - r.now, dm = r.bestM - r.nowM;
        return (du >= 0 ? "+" : "") + usd(du) + "/h" + (Math.abs(dm) > 0.05 ? " · " + (dm > 0 ? "+" : "") + dm.toFixed(1) + " MD/h" : "");
      };
      const moves = [];
      if (adopt)
        for (const m of pool) {
          const a = where.get(m) ?? null, b = to.get(m) ?? null;
          if (a && b && a.group === b.group && a.cell === b.cell)
            continue;
          if (!a && !b)
            continue;
          const name = mw.name(def(m));
          const text = name + ": " + (a ? locName(a) : "free") + " → " + (b ? locName(b) : "free");
          const why = b ? gname(b.group) + " " + gain(b.group) : "it costs " + gname(a.group) + " " + usd(-evalSolo(groups.find((g) => g.id === a.group), m).v) + "/h";
          moves.push({ module: m, from: a, to: b, text, why });
        }
      const steps = [
        ...moves.filter((x) => x.from).map((x) => x.from.group === "fleet" ? { msg: { type: "RemoveFleetModule", slot: Number(x.from.cell) }, module: x.module, text: "remove " + x.text } : { msg: { type: "RemoveModule", group: x.from.group, cell: x.from.cell }, module: x.module, text: "remove " + x.text }),
        ...moves.filter((x) => x.to).map((x) => x.to.group === "fleet" ? { msg: { type: "InstallFleetModule", slot: Number(x.to.cell), module: x.module }, module: x.module, text: "install " + x.text } : { msg: { type: "InstallModule", group: x.to.group, cell: x.to.cell, module: x.module }, module: x.module, text: "install " + x.text })
      ];
      if (tuneResonator && !steps.length && (st.items?.[INSPIRATION_ITEM] ?? 0) >= TUNE_INSP_COST && sealStock(st) >= TUNE_SEAL_COST) {
        const countCouplings = (layout, cell, color) => {
          let hits = 0;
          for (const [a, , b, sb] of HEX_EDGES) {
            if (a !== cell)
              continue;
            const nbId = layout[b];
            if (nbId != null && def(nbId)?.sides?.[sb] === color)
              hits++;
          }
          return hits;
        };
        for (const g of groups) {
          if (g.fleet || g.lab)
            continue;
          const lay = target[g.id] ?? {};
          for (const [cell, m] of Object.entries(lay)) {
            const d = def(m);
            if (!d?.tunable)
              continue;
            const curColor = d.sides?.[0] ?? null;
            const curMatches = curColor ? countCouplings(lay, cell, curColor) : 0;
            let bestColor = null, bestMatches = curMatches;
            for (const c of COLORS) {
              if (c === curColor)
                continue;
              const mc = countCouplings(lay, cell, c);
              if (mc > bestMatches) {
                bestMatches = mc;
                bestColor = c;
              }
            }
            if (bestColor) {
              const name = d.name || mw.name(d);
              moves.push({
                module: m,
                from: { group: g.id, cell },
                to: { group: g.id, cell },
                text: name + ": tune " + (COLOR_NAME[curColor] ?? curColor ?? "?") + " → " + COLOR_NAME[bestColor],
                why: gname(g.id) + " " + curMatches + " → " + bestMatches + " couplings (1,500 Insp + 1 Seal)"
              });
              steps.push({ msg: { type: "TuneModule", module: m, color: bestColor }, module: m, text: "tune " + name + " to " + COLOR_NAME[bestColor] });
              break;
            }
          }
          if (steps.length)
            break;
        }
      }
      return { target, moves, steps, cur, best: adopt ? top : cur, top, curM, topM, rows, adopt, drawsPct: drawsOut };
    }
    function plan(st, catalog, engine, opts = {}) {
      const gen = planGen(st, catalog, engine, { ...opts, budgetMs: opts.budgetMs ?? 200 });
      for (;; ) {
        const res = gen.next();
        if (res.done)
          return res.value;
      }
    }
    async function planAsync(st, catalog, engine, opts = {}) {
      const clock = () => globalThis.performance?.now?.() ?? Date.now();
      const gen = planGen(st, catalog, engine, { ...opts, budgetMs: opts.budgetMs ?? 400 });
      let sliceAt = clock();
      for (;; ) {
        const res = gen.next();
        if (res.done)
          return res.value;
        if (clock() - sliceAt >= 16) {
          await new Promise((r) => setTimeout(r, 0));
          if (unloaded)
            return null;
          sliceAt = clock();
        }
      }
    }
    const isFleetStep = (s) => s.msg.type === "RemoveFleetModule" || s.msg.type === "InstallFleetModule";
    const isRemoveStep = (s) => s.msg.type === "RemoveModule" || s.msg.type === "RemoveFleetModule";
    const isTuneStep = (s) => s.msg.type === "TuneModule";
    const cellOf = (st, s) => isFleetStep(s) ? fleetCells(st).find(([slot]) => Number(slot) === Number(s.msg.slot))?.[1] ?? null : modId(st.groups?.[s.msg.group]?.modules?.[s.msg.cell]);
    const defOf = (st, id) => st?.module_defs?.[id] ?? st?.module_defs?.[String(id)] ?? null;
    const done = (st, s) => isTuneStep(s) ? defOf(st, s.module)?.sides === s.msg.color.repeat(6) : isRemoveStep(s) ? !same(cellOf(st, s), s.module) : same(cellOf(st, s), s.module);
    const valid = (st, s) => isTuneStep(s) ? !!defOf(st, s.module)?.tunable && (st?.items?.[INSPIRATION_ITEM] ?? 0) >= TUNE_INSP_COST && sealStock(st) >= TUNE_SEAL_COST && defOf(st, s.module)?.sides !== s.msg.color.repeat(6) : isRemoveStep(s) ? same(cellOf(st, s), s.module) : cellOf(st, s) == null && freeModules(st).some((d) => same(d.id, s.module));
    let unloaded = false, busy = false, loopTimer = null, job = null, fails = 0, retryAt = 0, lastSig = "", lastAt = 0;
    const info = { note: "Starting", cur: null, best: null, moves: [] };
    const log = [];
    const note = (kind, text) => {
      core.ledger.add(TAG, kind, text);
      log.push(new Date().toLocaleTimeString() + " " + text);
      if (log.length > 12)
        log.shift();
    };
    function read(fresh = false) {
      const { ws, st, catalog, engine } = core.walk(fresh);
      if (!st || !catalog)
        return null;
      return { ws, st, catalog, engine, wsOpen: ws?.readyState === 1, mutTick: st.ssi?.last_user_mutation_tick ?? 0 };
    }
    const midMove = () => !!job && job.steps.some((s) => (s.msg.type === "InstallModule" || s.msg.type === "InstallFleetModule") && job.removed.has(s.module));
    const sigOf = (st) => JSON.stringify([
      Object.entries(st.groups ?? {}).map(([id, g]) => [id, g.count, g.recipe, g.paused, g.modules]),
      Object.entries(st.module_defs ?? {}).map(([id, d]) => [id, d?.sides]),
      st.fleet_modules,
      st.fleet_speed,
      st.hq?.nodes,
      st.achievements,
      (st.items?.[INSPIRATION_ITEM] ?? 0) >= TUNE_INSP_COST,
      sealStock(st) >= TUNE_SEAL_COST,
      (st.shipments ?? []).filter((s) => (s.trucks ?? 0) > 0).map((s) => [s.from_region ?? s.region ?? 0, s.corp_region ?? 0, s.trucks, s.transit])
    ]);
    async function step(now = Date.now()) {
      if (busy || unloaded)
        return;
      busy = true;
      try {
        let r = read(true);
        if (!r) {
          info.note = "Waiting for the game";
          return;
        }
        if (typeof r.engine?.moduleReport !== "function") {
          info.note = "The game engine is not readable: nothing to score modules with";
          return;
        }
        if (job && !conf.on && !midMove())
          job = null;
        if (!job) {
          if (!conf.on) {
            info.note = "Off";
            info.moves = [];
            return;
          }
          const sig = sigOf(r.st);
          if (sig === lastSig && now - lastAt < cfg.replanMs)
            return;
          if (HAS_DOM) {
            await new Promise((res) => setTimeout(res, 0));
            if (unloaded)
              return;
            r = read(true);
            if (!r) {
              info.note = "Waiting for the game";
              return;
            }
            if (typeof r.engine?.moduleReport !== "function") {
              info.note = "The game engine is not readable: nothing to score modules with";
              return;
            }
          }
          const p = await planAsync(r.st, r.catalog, r.engine);
          if (unloaded || !p)
            return;
          lastSig = sigOf(r.st);
          lastAt = Date.now();
          drawsMemo = p.drawsPct;
          Object.assign(info, { cur: p.cur, best: p.top, curM: p.curM, bestM: p.topM, moves: p.moves, note: p.moves.length ? "" : p.top > p.cur + 0.000001 ? "Best layout adds under " + cfg.margin * 100 + "%: left as it is" : "Every module is where it adds the most" });
          if (!p.steps.length)
            return;
          job = { steps: p.steps, removed: new Set };
          note("info", "new layout: " + usd(p.cur) + "/h → " + usd(p.top) + "/h from modules, " + p.moves.length + " move" + (p.moves.length > 1 ? "s" : ""));
          r = read(true);
          if (!r || unloaded)
            return;
        }
        if (now < retryAt) {
          info.note = "Retrying in " + Math.ceil((retryAt - now) / 1000) + " s";
          return;
        }
        const s = job.steps[0];
        if (done(r.st, s)) {
          job.steps.shift();
          if (s.msg.type === "RemoveModule")
            job.removed.add(s.module);
        } else if (!valid(r.st, s)) {
          note("info", "the sockets changed under the plan (" + s.text + "): planning again");
          job = null;
          lastSig = "";
        } else {
          if (!r.wsOpen) {
            info.note = "Waiting for the game connection";
            return;
          }
          const d0 = core.markSend(r.mutTick);
          r.ws.send(JSON.stringify(s.msg));
          let ok = null;
          try {
            ok = await core.waitConfirm({ read, d0, timeoutMs: cfg.confirmMs, pred: (x) => done(x.st, s), closed: () => {
              throw new Error("socket closed");
            } });
          } catch {
            ok = null;
          }
          if (ok) {
            fails = 0;
            retryAt = 0;
            job.steps.shift();
            if (s.msg.type === "RemoveModule")
              job.removed.add(s.module);
            note("action", s.text);
          } else if (core.link().state === "open") {
            fails++;
            retryAt = now + Math.min(60000, cfg.backoffMs * 2 ** fails);
            note("fail", "not confirmed: " + s.text + " (" + fails + "/" + MAX_FAILS + ")");
            if (fails >= MAX_FAILS) {
              fails = 0;
              retryAt = now + 600000;
              note("fail", "the server did not apply " + MAX_FAILS + " changes in a row; trying again in 10 min");
            }
          }
        }
        if (job && !job.steps.length) {
          job = null;
          lastSig = "";
        }
        info.moves = job ? info.moves : [];
        info.note = job ? conf.on ? "" : "Finishing the move in progress, then off" : info.note;
      } catch (e) {
        console.error("[autoModules]", e);
      } finally {
        busy = false;
        render();
        ensureLoop();
      }
    }
    function ensureLoop() {
      const want = (conf.on || midMove()) && !unloaded;
      if (want && !loopTimer)
        loopTimer = core.every(cfg.cycleMs, step);
      else if (!want && loopTimer) {
        loopTimer();
        loopTimer = null;
      }
    }
    function save() {
      core.settings(KEY).save(conf);
    }
    function set(on) {
      on = !!on;
      if (conf.on === on)
        return on;
      conf.on = on;
      save();
      lastSig = "";
      note("info", "Auto modules " + (on ? "on" : midMove() ? "off after the move in progress" : "off"));
      ensureLoop();
      render();
      return on;
    }
    function setFleet(on) {
      on = !!on;
      if (conf.fleet === on)
        return on;
      conf.fleet = on;
      save();
      lastSig = "";
      note("info", "Include fleet " + (on ? "on" : "off"));
      ensureLoop();
      render();
      return on;
    }
    function setTuneResonator(on) {
      on = !!on;
      if (conf.tuneResonator === on)
        return on;
      conf.tuneResonator = on;
      save();
      lastSig = "";
      note("info", "Tune Resonator " + (on ? "on" : "off"));
      ensureLoop();
      render();
      return on;
    }
    const status = () => (conf.on ? "on" : "off") + ": " + (info.cur != null ? usd(info.cur) + "/h from modules, best " + usd(info.best) + "/h" : "") + (info.moves.length ? "; " + info.moves.length + " move(s) pending" : "") + (info.note ? "; " + info.note : "");
    const CSS = ".am-box{margin:0 0 12px;padding:10px 12px;border:1px solid var(--border,rgba(255,255,255,.12));border-radius:8px;background:var(--surface-2,rgba(255,255,255,.03));font-size:12px;line-height:1.45}" + ".am-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.am-val{color:var(--ink-2,#b6b6ba);font-variant-numeric:tabular-nums}" + ".am-sw{display:inline-flex;align-items:center;gap:6px;cursor:pointer;user-select:none;font-weight:600}.am-sw input{position:absolute;opacity:0;width:0;height:0}" + ".am-opt{display:inline-flex;align-items:center;gap:5px;cursor:pointer;user-select:none;color:var(--ink-2,#b6b6ba)}" + ".am-track{width:26px;height:14px;border-radius:7px;background:var(--surface-3,#27272a);border:1px solid var(--border,rgba(255,255,255,.18));position:relative;transition:background .15s}" + '.am-track::after{content:"";position:absolute;top:1px;left:1px;width:10px;height:10px;border-radius:50%;background:var(--ink-2,#b6b6ba);transition:transform .15s}' + ".am-sw input:checked+.am-track{background:var(--status-good,#22b573);border-color:transparent}.am-sw input:checked+.am-track::after{transform:translateX(12px);background:#fff}" + ".am-sw input:focus-visible+.am-track{outline:2px solid var(--accent,#5b8def);outline-offset:2px}" + ".am-list{margin:6px 0 0;padding-left:18px}.am-muted{color:var(--muted,#808086)}" + "@media (prefers-reduced-motion:reduce){.am-track,.am-track::after{transition:none}}";
    let styleEl = null, domOff = null, box = null, mounted = false, uiSig = "";
    function modulesPanel() {
      for (const hd of document.querySelectorAll("section.panel > .panel-head"))
        if (hd.querySelector(":scope > h2")?.textContent.trim() === "Modules")
          return hd.parentElement;
      return null;
    }
    function inject() {
      if (!HAS_DOM || unloaded || !mounted)
        return;
      const panel = modulesPanel();
      if (!panel) {
        box?.remove();
        return;
      }
      const head = panel.querySelector(":scope > .panel-head");
      if (!box) {
        const input = h("input", { type: "checkbox", role: "switch", "aria-label": "Auto modules", onchange: (e) => set(e.target.checked) });
        const fleetIn = h("input", { type: "checkbox", "aria-label": "Include fleet", "data-am": "fleet", onchange: (e) => setFleet(e.target.checked) });
        const tuneIn = h("input", { type: "checkbox", "aria-label": "Tune Resonator", "data-am": "tune", onchange: (e) => setTuneResonator(e.target.checked) });
        box = h("div", { class: "am-box", "data-am": "box" }, h("div", { class: "am-head" }, h("label", { class: "am-sw", title: "Arrange the modules over the group sockets for the most value per hour" }, input, h("span", { class: "am-track" }), h("span", {}, "Auto modules")), h("label", { class: "am-opt", title: "Include the 2 Fleet sockets on Logistics (Overclock and Refiner modules)" }, fleetIn, h("span", {}, "Include fleet")), h("label", { class: "am-opt", title: "Automatically tune a tunable Harmonic Resonator (1,500 Inspiration + 1 Manifest Seal) when another color gives more couplings" }, tuneIn, h("span", {}, "Tune Resonator")), h("span", { class: "am-val", "data-am": "val" })), h("div", { class: "am-muted", "data-am": "note", "aria-live": "polite" }), h("ul", { class: "am-list", "data-am": "moves" }), h("ul", { class: "am-list am-muted", "data-am": "log" }));
        uiSig = "";
      }
      if (box.previousElementSibling !== head)
        head.after(box);
      const sig = JSON.stringify([conf.on, conf.fleet, conf.tuneResonator, info, log]);
      if (sig === uiSig)
        return;
      uiSig = sig;
      box.querySelector('input[role="switch"]').checked = conf.on;
      box.querySelector('[data-am="fleet"]').checked = conf.fleet;
      box.querySelector('[data-am="tune"]').checked = conf.tuneResonator;
      box.querySelector('[data-am="val"]').textContent = info.cur != null ? "Modules add " + usd(info.cur) + "/h now · best " + usd(info.best) + "/h" + (info.bestM ? " (MD " + info.curM.toFixed(0) + " → " + info.bestM.toFixed(0) + "/h, tie-break only)" : "") : "";
      const nt = box.querySelector('[data-am="note"]');
      nt.textContent = info.note || "";
      nt.hidden = !info.note;
      box.querySelector('[data-am="moves"]').replaceChildren(...info.moves.map((m) => h("li", {}, m.text + " · " + m.why)));
      box.querySelector('[data-am="log"]').replaceChildren(...log.slice(-6).map((l) => h("li", {}, l)));
    }
    const render = () => {
      if (mounted && !unloaded)
        inject();
    };
    function mountUi() {
      mounted = true;
      styleEl = h("style", { id: "am-style" }, CSS);
      document.head.append(styleEl);
      domOff = core.ui.onDom(inject);
      inject();
    }
    {
      const o = core.settings(KEY).load();
      if (typeof o?.on === "boolean")
        conf.on = o.on;
      if (typeof o?.fleet === "boolean")
        conf.fleet = o.fleet;
      if (typeof o?.tuneResonator === "boolean")
        conf.tuneResonator = o.tuneResonator;
    }
    W.autoModules = {
      set,
      setFleet,
      setTuneResonator,
      stop: () => set(false),
      status,
      cfg,
      conf,
      drawsPct,
      get running() {
        return conf.on || midMove();
      },
      plan: () => {
        const r = read(true);
        return r?.engine?.moduleReport ? plan(r.st, r.catalog, r.engine) : null;
      },
      exportCfg: () => ({ on: conf.on, fleet: conf.fleet, tuneResonator: conf.tuneResonator }),
      importCfg(o) {
        const applied = [], skipped = [];
        if (typeof o?.on === "boolean") {
          set(o.on);
          applied.push("on");
        } else
          skipped.push("on");
        if (typeof o?.fleet === "boolean") {
          setFleet(o.fleet);
          applied.push("fleet");
        }
        if (typeof o?.tuneResonator === "boolean") {
          setTuneResonator(o.tuneResonator);
          applied.push("tuneResonator");
        }
        return { applied, skipped };
      },
      _plan: plan,
      _step: step,
      _info: info,
      _achievementLayout: (st, catalog) => {
        const defs = st.module_defs ?? {};
        const def = (id) => defs[id] ?? defs[String(id)] ?? null;
        const groups = Object.entries(st.groups ?? {}).filter(([, g]) => g.count > 0 && !g.paused && g.recipe != null).map(([id, g]) => {
          const fixed = {}, cur = {};
          for (const [cell, m] of usedCells(g)) {
            const d = def(modId(m));
            (d && movable(d) ? cur : fixed)[cell] = modId(m);
          }
          return { id: Number(id), building: g.building, fixed, cur, open: CELLS.filter((c) => !(c in fixed)) };
        });
        const pool = [...freeModules(st).filter(movable).map((d) => d.id), ...groups.flatMap((g) => Object.values(g.cur))];
        return achievementLayout(st, groups, pool, def);
      },
      _unload() {
        unloaded = true;
        loopTimer?.();
        loopTimer = null;
        domOff?.();
        styleEl?.remove();
        box?.remove();
        mounted = false;
      }
    };
    ensureLoop();
    if (HAS_DOM)
      (async () => {
        while (!document.querySelector(".primary-navigation")) {
          if (unloaded)
            return;
          await core.sleep(500);
        }
        if (unloaded)
          return;
        mountUi();
      })();
    return W.autoModules;
  }

  // src/entries/auto-modules.js
  boot("Auto modules", createAutoModules);

  // src/features/auto-courier.js
  function createAutoCourier(core) {
    const W = typeof window !== "undefined" ? window : globalThis;
    if (!core)
      throw new Error("the shared core did not load");
    const HAS_DOM = typeof document !== "undefined" && !!document.body;
    const KEY = "autoCourier.v1", TAG = "AC";
    if (W.autoCourier?._unload)
      W.autoCourier._unload();
    const h = core.h;
    const MAX_LV = core.COURIER_MAX_LEVEL ?? 8;
    const FUEL_ITEM = core.FUEL_ITEM ?? 60;
    const MAX_FAILS = 3;
    const cfg = { cycleMs: 1e4, confirmMs: 1e4, backoffMs: 5000 };
    const conf = { on: false, maxPaybackHours: 24, reserveFuel: 50 };
    const usd = (c) => (c < 0 ? "−$" : "$") + Math.abs(c / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
    const fmtPayback = (hrs) => !Number.isFinite(hrs) ? "—" : hrs < 1 ? Math.round(hrs * 60) + " min" : hrs.toFixed(1) + " h";
    let catRef = null, itemMap = null;
    function itemOf(catalog, id) {
      if (catalog !== catRef) {
        catRef = catalog;
        itemMap = new Map((catalog?.items ?? []).map((i) => [i.id, i]));
      }
      return itemMap.get(id);
    }
    function minUnitCost(catalog, id) {
      if (W.autoSell?._unitCost)
        return W.autoSell._unitCost(catalog, id);
      const base = (i) => itemOf(catalog, i)?.base_value ?? 0;
      let best = null;
      for (const rc of catalog?.recipes ?? []) {
        const out = (rc.outputs ?? []).find((o) => o.item === id);
        if (!out || !(out.amount > 0))
          continue;
        const inCost = (rc.inputs ?? []).reduce((s, x) => s + x.amount * base(x.item), 0);
        const outVal = (rc.outputs ?? []).reduce((s, o) => s + o.amount * base(o.item), 0);
        const c = outVal > 0 ? inCost * base(id) / outVal : inCost / out.amount;
        if (best == null || c < best)
          best = c;
      }
      return best ?? 0;
    }
    function hasDispatch(st, catalog) {
      const id = (catalog?.buildings ?? []).find((b) => b.name === "Dispatch Office")?.id ?? 36;
      return Object.values(st?.groups ?? {}).some((g) => g.building === id && g.count > 0) || Object.values(st?.building_pool ?? {}).some((p) => (p?.[id] ?? 0) > 0);
    }
    function plan(st, catalog, opts = {}) {
      if (!st || !catalog)
        return { action: null, note: "Waiting for the game", tracks: [], haveFuel: 0, reserveFuel: 0 };
      if (!hasDispatch(st, catalog))
        return { action: null, note: "Build a Dispatch Office to unlock courier upgrades", tracks: [], haveFuel: 0, reserveFuel: 0 };
      const reserves = opts.reserves !== undefined ? opts.reserves : core.reserves?.merged?.() ?? null;
      const reservesBusy = opts.reservesBusy !== undefined ? opts.reservesBusy : !!core.reserves?.anyBusy?.();
      const maxPayback = Number.isFinite(opts.maxPaybackHours) ? opts.maxPaybackHours : conf.maxPaybackHours;
      const reserveCfg = Number.isFinite(opts.reserveFuel) ? opts.reserveFuel : conf.reserveFuel;
      const reservedFuel = Number(reserves?.items?.[FUEL_ITEM]) || 0;
      const needKeep = Math.max(0, Math.max(reserveCfg, reservedFuel));
      const haveFuel = Number(st.stock?.["0"]?.[FUEL_ITEM] ?? st.stock?.[0]?.[FUEL_ITEM] ?? 0);
      const fuelBase = itemOf(catalog, FUEL_ITEM)?.base_value ?? 2200;
      const cu0 = core.courierCU(st);
      const cu1 = Math.min(50000, cu0 + 5000);
      const t0 = core.courierTurnaroundTicks(st, opts.projectCut ?? 0);
      const t1 = Math.max(4, t0 - 2);
      const rph0 = 7200 / Math.max(1, t0);
      const rph1 = 7200 / Math.max(1, t1);
      const sellJobs = opts.sellJobs ?? (W.autoSell?.jobs?.() ?? []);
      const withdrawJobs = opts.withdrawJobs ?? (W.autoWithdraw?.jobs?.() ?? []);
      const costOf = opts.unitCost ?? ((id) => minUnitCost(catalog, id));
      let totalProfitRun = 0, totalCapDeltaRun = 0, activeProfitJobs = 0;
      for (const j of sellJobs) {
        if (!j || j.item == null || !(j.unit > 0))
          continue;
        const it = itemOf(catalog, j.item);
        const w = Math.max(1, it?.cargo_weight || 1);
        const load0 = Math.floor(cu0 / w), load1 = Math.floor(cu1 / w);
        const unitProfit = Math.max(0, j.unit - costOf(j.item));
        if (!(unitProfit > 0) || load0 < 1)
          continue;
        const reg = j.region ?? 0;
        const stock = Number(st.stock?.[reg]?.[j.item] ?? st.stock?.[String(reg)]?.[j.item] ?? 0);
        const keep = Math.max(Number(j.keep) || 0, reg === 0 ? Number(reserves?.items?.[j.item]) || 0 : 0);
        const spare = Math.max(0, stock - keep);
        const loadCapped = spare >= load0;
        const maxShip = j.left == null ? Infinity : Number(j.left);
        const profitRun = Math.min(load0, maxShip) * unitProfit;
        const capDeltaRun = loadCapped ? Math.max(0, Math.min(load1, maxShip) - Math.min(load0, maxShip)) * unitProfit : 0;
        totalProfitRun += profitRun;
        totalCapDeltaRun += capDeltaRun;
        activeProfitJobs++;
      }
      const avgProfitRun = activeProfitJobs > 0 ? totalProfitRun / activeProfitJobs : 0;
      const avgCapDeltaRun = activeProfitJobs > 0 ? totalCapDeltaRun / activeProfitJobs : 0;
      const tracks = ["capacity", "turnaround"].map((track) => {
        const level = Math.max(0, Number(st.courier_levels?.[track]) || 0);
        const maxed = level >= MAX_LV || (track === "capacity" ? cu0 >= 50000 : t0 <= 4);
        const fuelCost = maxed ? 0 : core.courierUpgradeFuelCost(level);
        const costCents = fuelCost * fuelBase;
        const gainCph = maxed ? 0 : track === "capacity" ? rph0 * avgCapDeltaRun : (rph1 - rph0) * avgProfitRun;
        const paybackHours = maxed ? Infinity : gainCph > 0 ? costCents / gainCph : Infinity;
        return { track, level, maxed, fuelCost, costCents, gainCph, paybackHours };
      });
      if (tracks.every((t) => t.maxed)) {
        return { action: null, note: "Courier Capacity and Turnaround are maxed", tracks, haveFuel, reserveFuel: needKeep };
      }
      if (!activeProfitJobs) {
        const wNote = withdrawJobs.length ? " (Auto withdraw jobs have no direct $/run)" : "";
        return { action: null, note: "No active Auto ship jobs to score payback" + wNote, tracks, haveFuel, reserveFuel: needKeep };
      }
      const eligible = tracks.filter((t) => !t.maxed && Number.isFinite(t.paybackHours) && t.paybackHours <= maxPayback).sort((a, b) => a.paybackHours - b.paybackHours || a.fuelCost - b.fuelCost || (a.track === "capacity" ? -1 : 1));
      if (!eligible.length) {
        const minPb = Math.min(...tracks.filter((t) => !t.maxed).map((t) => t.paybackHours));
        const msg = Number.isFinite(minPb) ? "Best payback " + fmtPayback(minPb) + " exceeds " + maxPayback + " h cap" : "No profitable courier upgrade right now";
        return { action: null, note: msg, tracks, haveFuel, reserveFuel: needKeep };
      }
      const best = eligible[0];
      if (reservesBusy) {
        return { action: null, note: "Waiting: another module holds a reserve lock", tracks, haveFuel, reserveFuel: needKeep };
      }
      if (haveFuel < best.fuelCost + needKeep) {
        return {
          action: null,
          note: "Needs " + best.fuelCost + " Fuel (+ " + needKeep + " reserve) in Heartland; have " + haveFuel,
          tracks,
          haveFuel,
          reserveFuel: needKeep
        };
      }
      return {
        action: {
          track: best.track,
          level: best.level,
          fuelCost: best.fuelCost,
          gainCph: best.gainCph,
          paybackHours: best.paybackHours,
          msg: { type: "UpgradeCourier", track: best.track }
        },
        note: "Next: " + best.track + " lv " + best.level + " → " + (best.level + 1) + " (" + best.fuelCost + " Fuel, payback " + fmtPayback(best.paybackHours) + ")",
        tracks,
        haveFuel,
        reserveFuel: needKeep
      };
    }
    let unloaded = false, busy = false, loopTimer = null, fails = 0, retryAt = 0;
    const info = { note: "Off", tracks: [], haveFuel: 0, reserveFuel: conf.reserveFuel, next: null };
    const log = [];
    const note = (kind, text) => {
      core.ledger.add(TAG, kind, text);
      log.push(new Date().toLocaleTimeString() + " " + text);
      if (log.length > 12)
        log.shift();
    };
    function read(fresh = false) {
      const { ws, st, catalog } = core.walk(fresh);
      if (!st || !catalog)
        return null;
      return { ws, st, catalog, wsOpen: ws?.readyState === 1, mutTick: st.ssi?.last_user_mutation_tick ?? 0 };
    }
    async function step(now = Date.now()) {
      if (busy || unloaded)
        return;
      busy = true;
      try {
        const r = read(true);
        if (!r) {
          info.note = "Waiting for the game";
          return;
        }
        const p = plan(r.st, r.catalog);
        info.tracks = p.tracks;
        info.haveFuel = p.haveFuel;
        info.reserveFuel = p.reserveFuel;
        info.next = p.action;
        if (!conf.on) {
          info.note = p.note;
          return;
        }
        if (!p.action) {
          info.note = p.note;
          return;
        }
        if (now < retryAt) {
          info.note = "Retrying in " + Math.ceil((retryAt - now) / 1000) + " s";
          return;
        }
        if (!r.wsOpen) {
          info.note = "Waiting for the game connection";
          return;
        }
        const a = p.action;
        const d0 = core.markSend(r.mutTick);
        r.ws.send(JSON.stringify(a.msg));
        let ok = null;
        try {
          ok = await core.waitConfirm({
            read,
            d0,
            timeoutMs: cfg.confirmMs,
            pred: (x) => (Number(x.st?.courier_levels?.[a.track]) || 0) > a.level,
            closed: () => {
              throw new Error("socket closed");
            }
          });
        } catch {
          ok = null;
        }
        if (ok) {
          fails = 0;
          retryAt = 0;
          const msg = "upgraded courier " + a.track + " to lv " + (a.level + 1) + " (" + a.fuelCost + " Fuel, +" + usd(a.gainCph) + "/h, payback " + fmtPayback(a.paybackHours) + ")";
          note("action", msg);
          info.note = msg;
        } else if (core.link().state === "open") {
          fails++;
          retryAt = now + Math.min(60000, cfg.backoffMs * 2 ** fails);
          note("fail", "not confirmed: upgrade " + a.track + " (" + fails + "/" + MAX_FAILS + ")");
          if (fails >= MAX_FAILS) {
            fails = 0;
            retryAt = now + 600000;
            note("fail", "the server did not apply " + MAX_FAILS + " upgrades in a row; trying again in 10 min");
          }
          info.note = "Upgrade not confirmed (" + fails + "/" + MAX_FAILS + ")";
        }
      } catch (e) {
        console.error("[autoCourier]", e);
      } finally {
        busy = false;
        render();
        ensureLoop();
      }
    }
    function ensureLoop() {
      const want = conf.on && !unloaded;
      if (want && !loopTimer)
        loopTimer = core.every(cfg.cycleMs, step);
      else if (!want && loopTimer) {
        loopTimer();
        loopTimer = null;
      }
    }
    function save() {
      core.settings(KEY).save(conf);
    }
    function set(on) {
      on = !!on;
      if (conf.on === on)
        return on;
      conf.on = on;
      save();
      fails = 0;
      retryAt = 0;
      note("info", "Auto courier " + (on ? "on" : "off"));
      ensureLoop();
      if (on)
        step();
      else
        render();
      return on;
    }
    function setMaxPayback(hrs) {
      const v = Math.max(1, Math.min(720, Number(hrs) || 24));
      conf.maxPaybackHours = v;
      save();
      render();
      return v;
    }
    const status = () => (conf.on ? "on" : "off") + ": " + (info.note || "ready");
    const CSS = ".ac-box{margin:0 0 12px;padding:10px 12px;border:1px solid var(--border,rgba(255,255,255,.12));border-radius:8px;background:var(--surface-2,rgba(255,255,255,.03));font-size:12px;line-height:1.45}" + ".ac-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.ac-val{color:var(--ink-2,#b6b6ba);font-variant-numeric:tabular-nums}" + ".ac-sw{display:inline-flex;align-items:center;gap:6px;cursor:pointer;user-select:none;font-weight:600}.ac-sw input{position:absolute;opacity:0;width:0;height:0}" + ".ac-track{width:26px;height:14px;border-radius:7px;background:var(--surface-3,#27272a);border:1px solid var(--border,rgba(255,255,255,.18));position:relative;transition:background .15s}" + '.ac-track::after{content:"";position:absolute;top:1px;left:1px;width:10px;height:10px;border-radius:50%;background:var(--ink-2,#b6b6ba);transition:transform .15s}' + ".ac-sw input:checked+.ac-track{background:var(--status-good,#22b573);border-color:transparent}.ac-sw input:checked+.ac-track::after{transform:translateX(12px);background:#fff}" + ".ac-sw input:focus-visible+.ac-track{outline:2px solid var(--accent,#5b8def);outline-offset:2px}" + ".ac-cap{display:inline-flex;align-items:center;gap:4px;color:var(--ink-2,#b6b6ba)}" + ".ac-cap input{width:48px;padding:2px 5px;border-radius:4px;border:1px solid var(--border,rgba(255,255,255,.18));background:var(--surface-1,#18181b);color:inherit;font:inherit;font-variant-numeric:tabular-nums}" + ".ac-list{margin:6px 0 0;padding-left:18px}.ac-muted{color:var(--muted,#808086)}" + "@media (prefers-reduced-motion:reduce){.ac-track,.ac-track::after{transition:none}}";
    let styleEl = null, domOff = null, box = null, mounted = false, uiSig = "";
    function dispatchPanel() {
      for (const hd of document.querySelectorAll("section.panel > .panel-head")) {
        const title = hd.querySelector(":scope > h2")?.textContent.trim();
        if (title === "Upgrades" && hd.parentElement.querySelector(".upgrade-list") || title === "Dispatch Office")
          return hd.parentElement;
      }
      return null;
    }
    function inject() {
      if (!HAS_DOM || unloaded || !mounted)
        return;
      const panel = dispatchPanel();
      if (!panel) {
        box?.remove();
        return;
      }
      const head = panel.querySelector(":scope > .panel-head");
      if (!box) {
        const input = h("input", { type: "checkbox", role: "switch", "aria-label": "Auto courier", onchange: (e) => set(e.target.checked) });
        const maxIn = h("input", { type: "number", min: 1, max: 720, step: 1, "aria-label": "Max payback hours", "data-ac": "maxpb", onchange: (e) => setMaxPayback(e.target.value) });
        box = h("div", { class: "ac-box", "data-ac": "box" }, h("div", { class: "ac-head" }, h("label", { class: "ac-sw", title: "Automatically upgrade Courier capacity and turnaround when payback beats the threshold" }, input, h("span", { class: "ac-track" }), h("span", {}, "Auto courier")), h("label", { class: "ac-cap", title: "Maximum payback time (hours) before buying a Fuel courier upgrade" }, h("span", {}, "Max payback"), maxIn, h("span", {}, "h")), h("span", { class: "ac-val", "data-ac": "val" })), h("div", { class: "ac-muted", "data-ac": "note", "aria-live": "polite" }), h("ul", { class: "ac-list", "data-ac": "tracks" }), h("ul", { class: "ac-list am-muted ac-muted", "data-ac": "log" }));
        uiSig = "";
      }
      if (box.previousElementSibling !== head)
        head.after(box);
      const r = read();
      if (r && !conf.on) {
        const p = plan(r.st, r.catalog);
        info.tracks = p.tracks;
        info.haveFuel = p.haveFuel;
        info.reserveFuel = p.reserveFuel;
        info.next = p.action;
        info.note = p.note;
      }
      const sig = JSON.stringify([conf, info, log]);
      if (sig === uiSig)
        return;
      uiSig = sig;
      box.querySelector('input[role="switch"]').checked = conf.on;
      const pb = box.querySelector('[data-ac="maxpb"]');
      if (document.activeElement !== pb)
        pb.value = String(conf.maxPaybackHours);
      box.querySelector('[data-ac="val"]').textContent = "Fuel " + info.haveFuel.toLocaleString() + " (keep " + info.reserveFuel + ")";
      const nt = box.querySelector('[data-ac="note"]');
      nt.textContent = info.note || "";
      nt.hidden = !info.note;
      box.querySelector('[data-ac="tracks"]').replaceChildren(...info.tracks.map((t) => h("li", {}, t.track + " lv " + t.level + "/" + MAX_LV + (t.maxed ? " (maxed)" : " · next " + t.fuelCost + " Fuel · +" + usd(t.gainCph) + "/h · payback " + fmtPayback(t.paybackHours)))));
      box.querySelector('[data-ac="log"]').replaceChildren(...log.slice(-6).map((l) => h("li", {}, l)));
    }
    const render = () => {
      if (mounted && !unloaded)
        inject();
    };
    function mountUi() {
      mounted = true;
      styleEl = h("style", { id: "ac-style" }, CSS);
      document.head.append(styleEl);
      domOff = core.ui.onDom(inject);
      inject();
    }
    {
      const o = core.settings(KEY).load();
      if (typeof o?.on === "boolean")
        conf.on = o.on;
      if (Number.isFinite(o?.maxPaybackHours))
        conf.maxPaybackHours = Math.max(1, Math.min(720, o.maxPaybackHours));
      if (Number.isFinite(o?.reserveFuel))
        conf.reserveFuel = Math.max(0, o.reserveFuel);
    }
    W.autoCourier = {
      set,
      stop: () => set(false),
      setMaxPayback,
      status,
      cfg,
      conf,
      get running() {
        return conf.on;
      },
      plan: (opts) => {
        const r = read(true);
        return r ? plan(r.st, r.catalog, opts) : null;
      },
      exportCfg: () => ({ on: conf.on, maxPaybackHours: conf.maxPaybackHours, reserveFuel: conf.reserveFuel }),
      importCfg(o) {
        const applied = [], skipped = [];
        if (typeof o?.on === "boolean") {
          set(o.on);
          applied.push("on");
        } else
          skipped.push("on");
        if (Number.isFinite(o?.maxPaybackHours)) {
          setMaxPayback(o.maxPaybackHours);
          applied.push("maxPaybackHours");
        }
        if (Number.isFinite(o?.reserveFuel)) {
          conf.reserveFuel = Math.max(0, o.reserveFuel);
          save();
          applied.push("reserveFuel");
        }
        return { applied, skipped };
      },
      _plan: plan,
      _step: step,
      _info: info,
      _unload() {
        unloaded = true;
        loopTimer?.();
        loopTimer = null;
        domOff?.();
        styleEl?.remove();
        box?.remove();
        mounted = false;
      }
    };
    ensureLoop();
    if (HAS_DOM)
      (async () => {
        while (!document.querySelector(".primary-navigation")) {
          if (unloaded)
            return;
          await core.sleep(500);
        }
        if (unloaded)
          return;
        mountUi();
      })();
    return W.autoCourier;
  }

  // src/entries/auto-courier.js
  boot("Auto courier", createAutoCourier);

  // src/features/auto-hq.js
  var HQ_PRESETS = Object.freeze({
    autopilot: {
      id: "autopilot",
      label: "Autopilot",
      order: [11, 12, 22, 23, 1, 2, 3, 6, 7, 8, 24, 15]
    },
    manual: {
      id: "manual",
      label: "Manual",
      order: [11, 12, 13, 22, 24, 23, 15, 18, 14, 1, 2, 3]
    },
    pureRetail: {
      id: "pureRetail",
      label: "Pure Retail",
      order: [11, 12, 13, 22, 24, 23, 1, 2, 3, 14, 15]
    }
  });
  function createAutoHq(core) {
    const W = typeof window !== "undefined" ? window : globalThis;
    if (!core)
      throw new Error("the shared core did not load");
    if (!core.hq)
      throw new Error("core.hq did not load");
    const HAS_DOM = typeof document !== "undefined" && !!document.body;
    const KEY = "autoHq.v1", TAG = "HQ";
    if (W.autoHq?._unload)
      W.autoHq._unload();
    const { h, hq } = core;
    const MAX_FAILS = 3;
    const cfg = { cycleMs: 1e4, confirmMs: 1e4, backoffMs: 5000 };
    const conf = { on: false, preset: "autopilot", maxLevel: 91, reserveCash: 0 };
    const usd = (c) => (c < 0 ? "−$" : "$") + Math.abs(c / 100).toLocaleString("en-US", { maximumFractionDigits: 0 });
    function resolveTile(st, catalog, order) {
      for (const id of order) {
        if (hq.isTileMaxed(st, catalog, id))
          continue;
        let cur = hq.tileById(catalog, id);
        const seen = new Set;
        while (cur && cur.requires != null && !hq.isTileMaxed(st, catalog, cur.requires)) {
          if (seen.has(cur.id))
            break;
          seen.add(cur.id);
          cur = hq.tileById(catalog, cur.requires);
        }
        if (cur && !hq.isTileMaxed(st, catalog, cur.id))
          return cur;
      }
      return null;
    }
    function plan(st, catalog, opts = {}) {
      if (!st || !catalog) {
        return { action: null, note: "Waiting for the game", level: 1, bought: 0, pointsFree: 0, pointsSpent: 0, nextTile: null, nextCost: null, levelCost: null };
      }
      const presetId = typeof opts.preset === "string" && HQ_PRESETS[opts.preset] ? opts.preset : conf.preset;
      const preset = HQ_PRESETS[presetId] ?? HQ_PRESETS.autopilot;
      const maxLevel = Number.isFinite(opts.maxLevel) ? Math.max(1, Math.min(99, Math.floor(opts.maxLevel))) : conf.maxLevel;
      const reserveCash = Number.isFinite(opts.reserveCash) ? Math.max(0, opts.reserveCash) : conf.reserveCash;
      const reserves = opts.reserves !== undefined ? opts.reserves : core.reserves?.merged?.() ?? null;
      const reservesBusy = opts.reservesBusy !== undefined ? opts.reservesBusy : !!core.reserves?.anyBusy?.();
      const bought = hq.bought(st);
      const level = hq.level(st);
      const pointsSpent = hq.pointsSpent(st, catalog);
      const pointsFree = hq.pointsFree(st, catalog);
      const levelCost = hq.nextLevelCostCents(st, catalog);
      const nextTile = resolveTile(st, catalog, preset.order);
      if (!nextTile || pointsSpent >= 98) {
        return {
          action: null,
          note: "HQ " + preset.label + " plan complete (" + pointsSpent + "/98 pts)",
          level,
          bought,
          pointsFree,
          pointsSpent,
          nextTile: null,
          nextCost: null,
          levelCost
        };
      }
      const curNodes = hq.nodeCount(st, nextTile.id);
      const totalNodes = nextTile.costs?.length ?? 0;
      const nodeCost = hq.nextNodeCost(st, catalog, nextTile.id);
      if (nodeCost != null && pointsFree >= nodeCost) {
        return {
          action: {
            kind: "pick",
            chain: nextTile.id,
            name: nextTile.name,
            nodeCost,
            prevNodes: curNodes,
            msg: { type: "PickHqNode", chain: nextTile.id }
          },
          note: "Next: pick " + nextTile.name + " (" + (curNodes + 1) + "/" + totalNodes + ", " + nodeCost + " pt)",
          level,
          bought,
          pointsFree,
          pointsSpent,
          nextTile,
          nextCost: nodeCost,
          levelCost
        };
      }
      if (level >= maxLevel || levelCost == null) {
        const msg = level >= 99 ? "HQ is at max level 99" : "At max level cap (" + level + "/" + maxLevel + ")";
        return { action: null, note: msg, level, bought, pointsFree, pointsSpent, nextTile, nextCost: nodeCost, levelCost };
      }
      if (reservesBusy) {
        return { action: null, note: "Waiting: another module holds a reserve lock", level, bought, pointsFree, pointsSpent, nextTile, nextCost: nodeCost, levelCost };
      }
      const money = Number(st.items?.[0]) || 0;
      const floor = Math.max(reserveCash * 100, Number(reserves?.moneyFloor ?? reserves?.money) || 0);
      if (money < floor + levelCost) {
        return {
          action: null,
          note: "Needs " + usd(levelCost) + " for Lv " + (level + 1) + (floor > 0 ? " (+ " + usd(floor) + " floor)" : "") + "; have " + usd(money),
          level,
          bought,
          pointsFree,
          pointsSpent,
          nextTile,
          nextCost: nodeCost,
          levelCost
        };
      }
      return {
        action: {
          kind: "buy",
          level: level + 1,
          costCents: levelCost,
          prevBought: bought,
          msg: { type: "BuyHqLevel" }
        },
        note: "Next: buy HQ Lv " + (level + 1) + " (" + usd(levelCost) + ") for " + nextTile.name,
        level,
        bought,
        pointsFree,
        pointsSpent,
        nextTile,
        nextCost: nodeCost,
        levelCost
      };
    }
    let unloaded = false, busy = false, loopTimer = null, fails = 0, retryAt = 0;
    const info = { note: "Off", level: 1, pointsFree: 0, pointsSpent: 0, nextTile: null, nextCost: null, levelCost: null };
    const log = [];
    const note = (kind, text) => {
      core.ledger.add(TAG, kind, text);
      log.push(new Date().toLocaleTimeString() + " " + text);
      if (log.length > 12)
        log.shift();
    };
    function read(fresh = false) {
      const { ws, st, catalog } = core.walk(fresh);
      if (!st || !catalog)
        return null;
      return { ws, st, catalog, wsOpen: ws?.readyState === 1, mutTick: st.ssi?.last_user_mutation_tick ?? 0 };
    }
    async function step(now = Date.now()) {
      if (busy || unloaded)
        return;
      busy = true;
      try {
        const r = read(true);
        if (!r) {
          info.note = "Waiting for the game";
          return;
        }
        const p = plan(r.st, r.catalog);
        Object.assign(info, {
          level: p.level,
          pointsFree: p.pointsFree,
          pointsSpent: p.pointsSpent,
          nextTile: p.nextTile ? { id: p.nextTile.id, name: p.nextTile.name, have: hq.nodeCount(r.st, p.nextTile.id), total: p.nextTile.costs?.length ?? 0 } : null,
          nextCost: p.nextCost,
          levelCost: p.levelCost,
          note: conf.on ? p.note : "Off"
        });
        if (!conf.on || !p.action)
          return;
        if (now < retryAt) {
          info.note = "Retrying in " + Math.ceil((retryAt - now) / 1000) + " s";
          return;
        }
        if (!r.wsOpen) {
          info.note = "Waiting for the game connection";
          return;
        }
        const a = p.action;
        const d0 = core.markSend(r.mutTick);
        r.ws.send(JSON.stringify(a.msg));
        const pred = a.kind === "pick" ? (x) => hq.nodeCount(x.st, a.chain) > a.prevNodes : (x) => hq.bought(x.st) > a.prevBought;
        let ok = null;
        try {
          ok = await core.waitConfirm({ read, d0, timeoutMs: cfg.confirmMs, pred, closed: () => {
            throw new Error("socket closed");
          } });
        } catch {
          ok = null;
        }
        if (ok) {
          fails = 0;
          retryAt = 0;
          const msg = a.kind === "pick" ? "picked " + a.name + " (" + a.nodeCost + " pt)" : "bought HQ Lv " + a.level + " (" + usd(a.costCents) + ")";
          note("action", msg);
        } else if (core.link().state === "open") {
          fails++;
          retryAt = now + Math.min(60000, cfg.backoffMs * 2 ** fails);
          note("fail", "not confirmed: " + a.msg.type + " (" + fails + "/" + MAX_FAILS + ")");
          if (fails >= MAX_FAILS) {
            fails = 0;
            retryAt = now + 600000;
            note("fail", "the server did not apply " + MAX_FAILS + " HQ actions in a row; trying again in 10 min");
          }
        }
      } catch (e) {
        console.error("[autoHq]", e);
      } finally {
        busy = false;
        render();
        ensureLoop();
      }
    }
    function ensureLoop() {
      const want = conf.on && !unloaded;
      if (want && !loopTimer)
        loopTimer = core.every(cfg.cycleMs, step);
      else if (!want && loopTimer) {
        loopTimer();
        loopTimer = null;
      }
    }
    function save() {
      core.settings(KEY).save(conf);
    }
    function set(on) {
      on = !!on;
      if (conf.on === on)
        return on;
      conf.on = on;
      save();
      fails = 0;
      retryAt = 0;
      note("info", "Auto HQ " + (on ? "on" : "off"));
      ensureLoop();
      render();
      if (on)
        step();
      return on;
    }
    function setPreset(id) {
      if (!HQ_PRESETS[id] || conf.preset === id)
        return conf.preset;
      conf.preset = id;
      save();
      note("info", "HQ preset: " + HQ_PRESETS[id].label);
      render();
      return conf.preset;
    }
    function setMaxLevel(v) {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 1)
        return conf.maxLevel;
      conf.maxLevel = Math.max(1, Math.min(99, Math.floor(n)));
      save();
      render();
      return conf.maxLevel;
    }
    function setReserveCash(v) {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0)
        return conf.reserveCash;
      conf.reserveCash = Math.floor(n);
      save();
      render();
      return conf.reserveCash;
    }
    const status = () => (conf.on ? "on" : "off") + ": " + (info.note || "ready");
    const CSS = ".ahq-box{margin:0 0 12px;padding:10px 12px;border:1px solid var(--border,rgba(255,255,255,.12));border-radius:8px;background:var(--surface-2,rgba(255,255,255,.03));font-size:12px;line-height:1.45}" + ".ahq-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.ahq-val{color:var(--ink-2,#b6b6ba);font-variant-numeric:tabular-nums}" + ".ahq-sw{display:inline-flex;align-items:center;gap:6px;cursor:pointer;user-select:none;font-weight:600}.ahq-sw input{position:absolute;opacity:0;width:0;height:0}" + ".ahq-track{width:26px;height:14px;border-radius:7px;background:var(--surface-3,#27272a);border:1px solid var(--border,rgba(255,255,255,.18));position:relative;transition:background .15s}" + '.ahq-track::after{content:"";position:absolute;top:1px;left:1px;width:10px;height:10px;border-radius:50%;background:var(--ink-2,#b6b6ba);transition:transform .15s}' + ".ahq-sw input:checked+.ahq-track{background:var(--status-good,#22b573);border-color:transparent}.ahq-sw input:checked+.ahq-track::after{transform:translateX(12px);background:#fff}" + ".ahq-sw input:focus-visible+.ahq-track{outline:2px solid var(--accent,#5b8def);outline-offset:2px}" + ".ahq-ctl{display:inline-flex;align-items:center;gap:4px;color:var(--ink-2,#b6b6ba)}" + ".ahq-ctl select,.ahq-ctl input{padding:2px 5px;border-radius:4px;border:1px solid var(--border,rgba(255,255,255,.18));background:var(--surface-1,#18181b);color:inherit;font:inherit;font-variant-numeric:tabular-nums}" + ".ahq-ctl input{width:52px}" + ".ahq-list{margin:6px 0 0;padding-left:18px}.ahq-muted{color:var(--muted,#808086)}" + "@media (prefers-reduced-motion:reduce){.ahq-track,.ahq-track::after{transition:none}}";
    let styleEl = null, domOff = null, box = null, mounted = false, uiSig = "";
    function hqPanel() {
      return document.querySelector("section.panel > .panel-head.hq-head")?.parentElement ?? null;
    }
    function inject() {
      if (!HAS_DOM || unloaded || !mounted)
        return;
      const panel = hqPanel();
      if (!panel) {
        box?.remove();
        return;
      }
      const head = panel.querySelector(":scope > .panel-head");
      if (!box) {
        const input = h("input", { type: "checkbox", role: "switch", "aria-label": "Auto HQ", onchange: (e) => set(e.target.checked) });
        const presetSel = h("select", { "aria-label": "HQ preset", "data-ahq": "preset", onchange: (e) => setPreset(e.target.value) }, ...Object.values(HQ_PRESETS).map((p) => h("option", { value: p.id }, p.label)));
        const maxIn = h("input", { type: "number", min: 1, max: 99, step: 1, "aria-label": "Max HQ level", "data-ahq": "maxlv", onchange: (e) => setMaxLevel(e.target.value) });
        box = h("div", { class: "ahq-box", "data-ahq": "box" }, h("div", { class: "ahq-head" }, h("label", { class: "ahq-sw", title: "Automatically buy Headquarters levels and allocate points along the selected path (never resets)" }, input, h("span", { class: "ahq-track" }), h("span", {}, "Auto HQ")), h("label", { class: "ahq-ctl", title: "HQ unlock order preset" }, h("span", {}, "Path"), presetSel), h("label", { class: "ahq-ctl", title: "Stop buying HQ levels once this level is reached" }, h("span", {}, "Max Lv"), maxIn), h("span", { class: "ahq-val", "data-ahq": "val" })), h("div", { class: "ahq-muted", "data-ahq": "note", "aria-live": "polite" }), h("ul", { class: "ahq-list ahq-muted", "data-ahq": "log" }));
        uiSig = "";
      }
      if (box.previousElementSibling !== head)
        head.after(box);
      const r = read();
      if (r && !conf.on) {
        const p = plan(r.st, r.catalog);
        Object.assign(info, {
          level: p.level,
          pointsFree: p.pointsFree,
          pointsSpent: p.pointsSpent,
          nextTile: p.nextTile ? { id: p.nextTile.id, name: p.nextTile.name, have: hq.nodeCount(r.st, p.nextTile.id), total: p.nextTile.costs?.length ?? 0 } : null,
          nextCost: p.nextCost,
          levelCost: p.levelCost,
          note: p.note
        });
      }
      const sig = JSON.stringify([conf, info, log]);
      if (sig === uiSig)
        return;
      uiSig = sig;
      box.querySelector('input[role="switch"]').checked = conf.on;
      const ps = box.querySelector('[data-ahq="preset"]');
      if (document.activeElement !== ps)
        ps.value = conf.preset;
      const ml = box.querySelector('[data-ahq="maxlv"]');
      if (document.activeElement !== ml)
        ml.value = String(conf.maxLevel);
      box.querySelector('[data-ahq="val"]').textContent = "Lv " + info.level + "/99 · " + info.pointsFree + " free pt(s)" + (info.nextTile ? " · Next: " + info.nextTile.name + " (" + info.nextTile.have + "/" + info.nextTile.total + ")" : "");
      const nt = box.querySelector('[data-ahq="note"]');
      nt.textContent = info.note || "";
      nt.hidden = !info.note;
      box.querySelector('[data-ahq="log"]').replaceChildren(...log.slice(-6).map((l) => h("li", {}, l)));
    }
    const render = () => {
      if (mounted && !unloaded)
        inject();
    };
    function mountUi() {
      mounted = true;
      styleEl = h("style", { id: "ahq-style" }, CSS);
      document.head.append(styleEl);
      domOff = core.ui.onDom(inject);
      inject();
    }
    {
      const o = core.settings(KEY).load();
      if (typeof o?.on === "boolean")
        conf.on = o.on;
      if (typeof o?.preset === "string" && HQ_PRESETS[o.preset])
        conf.preset = o.preset;
      if (Number.isFinite(o?.maxLevel))
        conf.maxLevel = Math.max(1, Math.min(99, Math.floor(o.maxLevel)));
      if (Number.isFinite(o?.reserveCash))
        conf.reserveCash = Math.max(0, Math.floor(o.reserveCash));
    }
    W.autoHq = {
      set,
      stop: () => set(false),
      setPreset,
      setMaxLevel,
      setReserveCash,
      status,
      cfg,
      conf,
      get running() {
        return conf.on;
      },
      plan: (opts) => {
        const r = read(true);
        return r ? plan(r.st, r.catalog, opts) : null;
      },
      exportCfg: () => ({ on: conf.on, preset: conf.preset, maxLevel: conf.maxLevel, reserveCash: conf.reserveCash }),
      importCfg(o) {
        const applied = [], skipped = [];
        if (typeof o?.on === "boolean") {
          set(o.on);
          applied.push("on");
        } else
          skipped.push("on");
        if (typeof o?.preset === "string" && HQ_PRESETS[o.preset]) {
          setPreset(o.preset);
          applied.push("preset");
        }
        if (Number.isFinite(o?.maxLevel)) {
          setMaxLevel(o.maxLevel);
          applied.push("maxLevel");
        }
        if (Number.isFinite(o?.reserveCash)) {
          setReserveCash(o.reserveCash);
          applied.push("reserveCash");
        }
        return { applied, skipped };
      },
      _plan: plan,
      _step: step,
      _info: info,
      _unload() {
        unloaded = true;
        loopTimer?.();
        loopTimer = null;
        domOff?.();
        styleEl?.remove();
        box?.remove();
        mounted = false;
      }
    };
    ensureLoop();
    if (HAS_DOM)
      (async () => {
        while (!document.querySelector(".primary-navigation")) {
          if (unloaded)
            return;
          await core.sleep(500);
        }
        if (unloaded)
          return;
        mountUi();
      })();
    return W.autoHq;
  }

  // src/entries/auto-hq.js
  boot("Auto HQ", createAutoHq);

  // src/core-plan/names.js
  var REGION = 0;
  var MONEY2 = 0;
  var CD2 = 24;
  var STARTER_ACRES2 = 25;
  var FIRST_ACRE2 = 5000;
  var ACRE_CAP = 360;
  var REFINERY_CD = 500000;
  var acrePriceCents = (n) => {
    let p = FIRST_ACRE2;
    for (let i = 0;i < n; i++)
      p = Math.floor(p * 41 / 40);
    return p;
  };
  var usd2 = (c) => "$" + (c / 100).toLocaleString("en-US", { maximumFractionDigits: 0 });
  function createHelpers(core, cfg) {
    const P = core.planner;
    const idxRef = new WeakMap;
    function names(raw) {
      let x = idxRef.get(raw);
      if (!x) {
        const C = P.normalize(raw);
        const by = (m) => Object.fromEntries(Object.values(m ?? {}).map((e) => [e.name, e.id]));
        const pieces = Object.fromEntries([...raw.machines ?? [], ...raw.belts ?? []].map((p) => [p.item, p]));
        x = { C, techs: raw.techs ?? [], pieces, b: by(C.buildings), r: by(C.recipes), i: by(C.items) };
        idxRef.set(raw, x);
      }
      return x;
    }
    const billNeed = (v, newMW) => (newMW * 2000 + (v.st.subscriptions?.[REGION]?.power ?? 0) * 12000) * (core.powerPriceMult?.() ?? 1);
    function buySteps(v, b, acres, g, name, amount = 1) {
      const p0 = v.pool[b] ?? 0, l0 = v.landBought, steps = [];
      if (acres)
        steps.push({ msg: { type: "BuyLand", amount: acres, region: REGION }, until: (x) => x.landBought >= l0 + acres });
      steps.push({ msg: { type: "BuyBuilding", building: b, amount: 1, region: REGION }, until: (x) => (x.pool[b] ?? 0) >= p0 + 1 });
      if (g) {
        const c0 = g.count;
        steps.push({ msg: { type: "AssignBuildings", group: g.id, amount: 1 }, until: (x) => (x.groups.find((y) => y.id === g.id)?.count ?? 0) >= c0 + 1 });
      } else {
        const ids = new Set(v.groups.map((x) => x.id));
        steps.push({ msg: { type: "CreateGroup", building: b, amount, name, region: REGION }, until: (x) => x.groups.some((y) => !ids.has(y.id) && y.building === b) });
      }
      return steps;
    }
    const floorObj = (design) => {
      const cells = core?.floorDesigns?.[design];
      return cells ? Object.fromEntries(cells.split(" ").map((t) => {
        const [x, y, item, rot] = t.split(/[,:]/).map(Number);
        return [x + "," + y, { item, rot }];
      })) : null;
    };
    const floorFail = new Map;
    function floorAction(ctx, memName, key, r, obj, waitPre, act) {
      const mm = ctx.mem?.(memName), mk = memName + ":" + key, m = mm?.get?.() ?? {}, now = ctx.now ?? Date.now();
      const failAt = m.floorFail?.[key] ?? floorFail.get(mk) ?? null, retryMs = Math.max(0, cfg.floorRetryMin ?? 10) * 60000;
      if (failAt != null && now - failAt < retryMs)
        return { wait: waitPre + ": retry in " + Math.ceil((retryMs - (now - failAt)) / 60000) + " min" };
      let marked = false;
      const until = (x) => {
        const ok = !!x.st.layouts?.[r.id];
        if (ok || !marked) {
          const t = ok ? null : Date.now();
          floorFail.set(mk, t);
          if (mm)
            mm.set({ floorFail: { ...mm.get().floorFail, [key]: t } });
        }
        marked = true;
        return ok;
      };
      return { action: { ...act, steps: [{ msg: { type: "EditLayout", recipe: r.id, cells: obj }, until }] } };
    }
    function view(st, raw, deals = [], region = REGION) {
      const N = names(raw), C = N.C;
      const baseOf = (r) => Object.values(C.recipes).find((x) => x.building === r.building && x.inputs?.length && x.outputs?.[0]?.item === r.outputs?.[0]?.item);
      const groups = Object.entries(st.groups ?? {}).map(([id, g]) => {
        const pr = g.recipe != null && !C.recipes[g.recipe] ? st.recipes?.[g.recipe] : null, b = pr ? baseOf(pr) : null;
        return { id: +id, ...g, ...b ? { recipe: b.id, process: g.recipe } : {} };
      }).filter((g) => (g.region ?? 0) === region);
      const pool = st.building_pool?.[region] ?? {};
      const stock = st.stock?.[region] ?? {}, items = st.items ?? {};
      const bld = (b) => C.buildings[b] ?? { name: "building " + b, cost: 0, acres: 1, build_items: [] };
      const idB = (n) => N.b[n], idI = (n) => N.i[n], idR = (n) => N.r[n];
      const ownedId = (b) => groups.filter((g) => g.building === b).reduce((a, g) => a + g.count, 0) + (pool[b] ?? 0);
      const owned = (n) => N.b[n] == null ? 0 : ownedId(N.b[n]);
      const q = P.queued({ st, catalog: raw, region });
      const ownedAll = (n) => {
        const b = N.b[n];
        if (b == null)
          return 0;
        let c = q.owned[b] ?? 0;
        for (const g of Object.values(st.groups ?? {}))
          if (g.building === b)
            c += g.count ?? 0;
        for (const p of Object.values(st.building_pool ?? {}))
          c += p?.[b] ?? 0;
        return c;
      };
      const landBought = st.land_bought?.[region] ?? 0;
      let acresUsed = q.acres;
      for (const g of groups)
        acresUsed += bld(g.building).acres * g.count;
      for (const [b, n] of Object.entries(pool))
        acresUsed += bld(+b).acres * n;
      const acresOwned = STARTER_ACRES2 + landBought;
      const unlockedList = st.unlocked_buildings ?? [];
      const unlocked = (n) => N.b[n] != null && (n === "Lumber Camp" || n === "Farm" || unlockedList.includes(N.b[n]));
      const has = (n) => {
        const i = N.i[n];
        return i == null ? 0 : stock[i] ?? items[i] ?? 0;
      };
      const running = (bn, rn) => groups.filter((g) => g.building === N.b[bn] && g.recipe === N.r[rn] && !g.paused && g.count > 0).reduce((a, g) => a + g.count, 0);
      const cottonGroup = groups.find((g) => g.building === N.b.Farm && g.recipe === N.r["Grow Cotton"] && !g.paused);
      const engineAcres = ["Lumber Camp", "Farm", "Sawmill", "Workshop"].reduce((a, n) => a + owned(n) * (N.b[n] == null ? 0 : bld(N.b[n]).acres), 0);
      const cottonBids = deals.filter((d) => d.side === "Sell" && d.item === N.i.Cotton && (d.region ?? 0) === region && d.amount > 0);
      return {
        catalog: raw,
        region,
        N,
        C,
        st,
        groups,
        pool,
        bld,
        idB,
        idI,
        idR,
        owned,
        ownedAll,
        has,
        unlocked,
        running,
        cottonGroup,
        cottonBid: cottonBids.length > 0,
        dealsLoaded: deals.length > 0,
        cottonUnit: cottonBids.reduce((a, d) => Math.max(a, d.price / d.amount), 0) || null,
        money: items[MONEY2] ?? 0,
        cd: items[CD2] ?? 0,
        landBought,
        acresUsed,
        acresOwned,
        freeAcres: Math.max(0, acresOwned - acresUsed),
        fixedAcres: Math.max(0, acresUsed - engineAcres),
        nextAcreCents: acrePriceCents(landBought),
        research: st.research ?? null,
        researchIdle: !st.research && !(st.research_queue ?? []).length,
        mutTick: st.ssi?.last_user_mutation_tick ?? 0
      };
    }
    return { names, billNeed, buySteps, floorObj, floorAction, view };
  }

  // src/core-plan/conditions.js
  function createConditions(core, cfg, DEFAULTS, PLAN, { directors, getCorePlan, getEarlyGame, restore }) {
    const { planner: P, coreMath: M } = core;
    const ENGINE_ITEMS = PLAN.engineItems;
    const UNLOCKS = PLAN.unlocks;
    const cond = (id, ok, why) => ({ id, ok, why });
    function planView(v, ctx, rule = null, S = null) {
      return {
        unlocked: (n) => v.unlocked(n),
        owned: (n) => v.owned(n),
        running: (b, r) => v.running(b, r),
        has: (n) => v.has(n),
        researching: (n) => {
          const b = v.idB(n);
          return b != null && (v.research?.building === b || (v.st.research_queue ?? []).some((q) => q?.building === b));
        },
        get acresUsed() {
          return v.acresUsed;
        },
        types: CP_TYPES,
        v,
        ctx,
        rule,
        S
      };
    }
    const CP_TYPES = {
      cashRising: (c, { ctx }) => {
        const c10 = ctx.cashDelta10;
        return [c10 == null ? null : c10 > 0, c10 == null ? "not enough cash samples yet (needs 10 min)" : "money " + (c10 > 0 ? "rose " : "fell ") + usd2(Math.abs(c10)) + " over 10 min"];
      },
      cottonBid: (c, { v }) => !v.dealsLoaded ? [null, "market board not loaded (open the Market page once)"] : [v.cottonBid, v.cottonBid ? "Cotton bid in Heartland" : "no Cotton bid in Heartland"],
      startOk: (c, { S }) => {
        const ok = S.filter((x) => !c.ignore.includes(x.id)).every((x) => c.strict.includes(x.id) ? x.ok === true : x.ok !== false);
        return [ok && S.find((x) => x.id === c.gate).ok, ""];
      },
      retailSelling: (c, { v, ctx }) => {
        const retail = v.owned("Retail Store") >= 1;
        return [retail && ctx.retailE1 === true, !retail ? "Retail Store not built" : ctx.retailE1 === true ? "selling " + c.hoursText + " in a row with the checkpoint rows passing" : ctx.retailOk === true ? "checkpoint passed, not yet " + c.hoursText + " in a row" : ctx.retailOk === false ? "retail checkpoint failed" : "retail checkpoint not decided yet"];
      },
      cdFarmCycle: (c, { v, ctx }) => e3Of(v, ctx, c),
      landDone: (c, { v, rule }) => {
        if (!rule)
          return [false, "land rule unavailable"];
        const tw = " (T_wall " + rule.tWall.toFixed(1) + " h from the " + rule.tWallFrom + " CD rate)";
        return [v.acresOwned >= rule.lastAcre && v.freeAcres <= cfg.bufferAcres, (v.acresOwned < rule.lastAcre ? v.acresOwned + " acres, rule closes at #" + rule.lastAcre : v.freeAcres > cfg.bufferAcres ? v.freeAcres + " free acres, buffer " + cfg.bufferAcres : "rule closed, acres built") + tw];
      },
      cashInHand: (c, { v, ctx, rule }) => rule ? e5Of(v, rule, ctx, c) : [false, "land rule unavailable"],
      charteredRegions: (c, { v }) => {
        const n = 1 + [1, 2, 3].filter((r) => (v.st.charters?.[r] ?? 0) > 0).length;
        return [n >= c.min, n + " region(s) chartered (need " + c.min + ")"];
      }
    };
    function startConditions(v, ctx) {
      const a = planView(v, ctx);
      const S = PLAN.start.map((c) => c.covers ? null : cond(c.id, ...core.plans.check(c, a)));
      PLAN.start.forEach((c, i) => {
        if (!c.covers)
          return;
        const cov = S.filter((x) => x && c.covers.includes(x.id)), all = cov.every((x) => x.ok), done = ctx.planDone === true;
        S[i] = cond(c.id, done || all, done ? c.doneWhy : all ? c.okWhy : c.noWhy);
        if (done) {
          for (const x of cov)
            if (!x.ok && (!c.keep?.[x.id] || v.running(...c.keep[x.id]))) {
              x.ok = true;
              x.why = c.doneWhy + " (" + x.why + ")";
            }
        }
      });
      return S;
    }
    function stageOf(v, S, ctx) {
      const a = planView(v, ctx, null, S), st = PLAN.stages;
      for (let i = st.length - 1;i >= 0; i--)
        if (core.plans.check(st[i].when, a)[0])
          return st[i].id;
      return null;
    }
    function landInput(v, ctx) {
      const o = (n) => v.owned(n);
      return {
        acres: v.acresOwned,
        acrePrice: v.nextAcreCents / 100,
        camps: o("Lumber Camp"),
        farms: o("Farm"),
        sawmills: o("Sawmill"),
        workshops: o("Workshop"),
        docks: 0,
        pastures: 0,
        fixedAcres: v.fixedAcres,
        fixedExtra: PLAN.landRule.later.reduce((n, [b, a]) => n + (v.owned(b) ? 0 : a), 0),
        cyclesPerHour: ctx.cyclesPerHour ?? cfg.cyclesPerHour,
        cdBufferAcres: cfg.bufferAcres
      };
    }
    function ifNeed(v, except, item = "Iron Frame") {
      const ifId = v.idI(item);
      if (ifId == null)
        return 0;
      const queued = (v.st.research_queue ?? []).map((q) => q.building);
      let n = 0;
      for (const name of UNLOCKS) {
        const b = v.idB(name);
        if (b == null)
          continue;
        const per = (v.bld(b).build_items ?? []).find((i) => i.item === ifId)?.amount ?? 0;
        if (!v.unlocked(name) && v.research?.building !== b && !queued.includes(b))
          n += per;
        if (v.owned(name) === 0 && name !== except)
          n += per;
      }
      return n;
    }
    function e3Of(v, ctx, c) {
      const fail = !!ctx.retailFailPath, pre = fail ? "fail path: " : "";
      const no = (why) => [false, pre + why];
      const { building: B, frames: FR, framesBelow: below, failSlack: slack } = c;
      const lad = ctx.ladder ?? {}, fc = ctx.mods?.cdFarm?.cfg;
      const held = (n) => lad.held?.[v.idB(n)] ?? 0;
      const farms = v.owned(B) - held(B), wf = v.has(FR);
      if (!fail && farms > 0)
        return no(farms + " " + B + "s owned");
      if (!fail && wf >= below)
        return no(FR + " stock " + wf + " >= " + below);
      let keep = null;
      if (fail) {
        try {
          keep = getCorePlan()?._buildout?.wfKeep?.(v, ctx) ?? null;
        } catch {}
        if (keep == null)
          return no(FR + " keep line unknown (build-out director not loaded)");
        if (wf > keep + slack)
          return no(FR + " stock " + wf + " > keep line " + keep + " + " + slack);
      }
      if (!fc)
        return no("CD Farm is not loaded");
      if (fc.building !== "auto")
        return no("CD Farm Building is " + fc.building + ", not Auto");
      if (fail && !fc.autoStart)
        return no("CD Farm Auto is off");
      const units = lad.plan?.units ?? [];
      if (!units.length)
        return no("CD Farm plan not measured yet");
      if (!fail && !units.every((u) => u.b === v.idB(B)))
        return no("CD Farm plan is " + units.map((u) => u.n + " " + u.name).join(" + ") + ", not " + B + "-only");
      const income = lad.income > 0 ? lad.income / 100 : null, cycles = lad.rates?.cyclesh15 > 0 ? lad.rates.cyclesh15 : null;
      if (!income || !cycles)
        return no("batch not measured yet (no " + [!income && "income", !cycles && "cycles per hour"].filter(Boolean).join(" or ") + ")");
      const best = M.bestBatch(c.batchType, 0, income, cycles).k;
      if (!(Math.abs(fc.batch - best) <= c.batchWithin))
        return no("CD Farm batch " + fc.batch + ", measured best " + best + " (within " + c.batchWithin + ")");
      return [true, pre + (fail ? "Auto on, frames " + wf + " <= keep line " + keep + " + " + slack + ", " + units.map((u) => u.n + " " + u.name).join(" + ") + " plan" : "0 " + B + "s, frames " + wf + ", " + B + "-only plan") + ", batch " + fc.batch + " (measured best " + best + ")"];
    }
    function e5Of(v, rule, ctx, c) {
      const inc = ctx.netIncomeH, h = c.hours;
      if (inc == null)
        return [false, "income not measured yet (needs 60 min of cash samples)"];
      if (!(inc > 0))
        return [false, "net income " + usd2(inc) + "/h is not positive"];
      if (v.money < inc * h)
        return [false, "money " + usd2(v.money) + " < " + h + " h of net income " + usd2(inc * h)];
      const left = rule.acresToBuy ? [rule.acresToBuy + " acres"] : [];
      for (const [k, n] of [["camps", "Camps"], ["sawmills", "Sawmills"], ["workshops", "Workshops"]])
        if (rule.need[k])
          left.push(rule.need[k] + " " + n);
      for (const p of ctx.pendingInvest ?? [])
        if (!(p.paybackH > rule.limitHours))
          left.push(p.what);
      if (left.length)
        return [false, "still to buy: " + left.join(", ")];
      return [true, "money " + usd2(v.money) + " >= " + h + " h of net income " + usd2(inc * h) + ", nothing left to buy"];
    }
    function endConditions(v, rule, ctx) {
      const a = planView(v, ctx, rule);
      return PLAN.end.map((c) => cond(c.id, ...core.plans.check(c, a)));
    }
    function nextUnlock(v) {
      for (const n of UNLOCKS) {
        if (v.unlocked(n))
          continue;
        const b = v.idB(n), tech = v.N.techs.find((t) => t.building === b);
        const out = { b, name: n, cd: tech?.cost ?? 0, prereqsMet: true, note: "", tech };
        if (!tech) {
          out.prereqsMet = false;
          out.note = "not in the tech tree";
          return out;
        }
        if (tech.requires != null && !v.st.unlocked_buildings?.includes(tech.requires) && v.C.buildings[tech.requires]?.name !== "Lumber Camp") {
          out.prereqsMet = false;
          out.note = "needs " + (v.C.buildings[tech.requires]?.name ?? "building " + tech.requires) + " first";
        }
        return out;
      }
      return null;
    }
    function unlockAction(v, ctx, nx) {
      if (!nx)
        return { wait: "all three unlocks are in" };
      const why = "unlock " + nx.name;
      if (PLAN.unlockGates?.[nx.name] === "retailCheckpoint" && ctx.retailOk !== true)
        return { wait: why + ": waits for the retail checkpoint" + (ctx.retailOk === false ? ctx.retailFail ? " (failed: a new run measures the capped output)" : " (failed with no unsold stock, so no cap: a new run checks again)" : "") };
      if (ctx.apNextTech)
        return { wait: why + ': Autopilot still owns "' + ctx.apNextTech.name + '"' };
      if (!nx.prereqsMet)
        return { wait: why + ": " + nx.note };
      if (v.research)
        return { wait: why + ": research slot busy" };
      if (v.cd < nx.cd)
        return { wait: why + ": " + Math.floor(v.cd) + " / " + nx.cd + " CD" };
      const proto = v.bld(nx.b).build_items ?? [];
      const lack = proto.filter((i) => (v.st.stock?.[REGION]?.[i.item] ?? v.st.items?.[i.item] ?? 0) < i.amount);
      if (lack.length)
        return { wait: why + ": need " + lack.map((i) => Math.ceil(i.amount - (v.st.stock?.[REGION]?.[i.item] ?? v.st.items?.[i.item] ?? 0)) + " more " + (v.C.items[i.item]?.name ?? "item " + i.item)).join(", ") };
      return {
        action: {
          id: "tech:" + nx.b,
          text: why + " (" + nx.cd + " CD" + (proto.length ? " + " + proto.map((i) => i.amount + " " + (v.C.items[i.item]?.name ?? i.item)).join(", ") : "") + ")",
          steps: [{ msg: { type: "StartTech", building: nx.b, region: REGION }, until: (x) => x.research?.building === nx.b || x.unlocked(nx.name) }]
        }
      };
    }
    function cottonHourly(v) {
      const rc = v.C.recipes[v.idR("Grow Cotton")], w = v.cottonGroup?.work?.find((x) => x.recipe === rc?.id);
      if (!v.cottonUnit || !rc?.ticks || !(w?.buildings > 0 && w.runs > 0))
        return cfg.cottonFarmHourly;
      return v.cottonUnit * w.runs / w.buildings * (rc.outputs?.[0]?.amount ?? 1) * 7200 / rc.ticks / 100;
    }
    function landAction(v, stage, floorCents, block) {
      if (!PLAN.land.stages.includes(stage))
        return { wait: "land: stage " + stage + " land is bought by the buildout director with its blocks" };
      if (block)
        return { wait: "land: " + block };
      if (!v.cottonGroup)
        return { wait: "land: no running Cotton Farm group to add to" };
      const acreCap = core.hq?.acreCap?.(v.st, 0, v.catalog) ?? ACRE_CAP;
      if (v.acresOwned >= acreCap)
        return { wait: "land: Heartland cap (" + acreCap + " acres)" };
      const farm = v.idB("Farm"), farmCents = P.price(v.bld(farm).cost, v.ownedAll("Farm"), 0);
      const needAcre = v.freeAcres - cfg.bufferAcres < 1;
      const cost = farmCents + (needAcre ? v.nextAcreCents : 0);
      const payback = cost / 100 / cottonHourly(v);
      const line = (needAcre ? "acre #" + (v.acresOwned + 1) + " " + usd2(v.nextAcreCents) + " + " : "") + "Cotton Farm " + usd2(farmCents) + ", payback " + payback.toFixed(1) + " h";
      if (payback > cfg.landPaybackAB)
        return { wait: "land: " + line + " > " + cfg.landPaybackAB + " h, rule closed" };
      if (v.money - cost < floorCents)
        return { wait: "land: " + line + ": need " + usd2(floorCents + cost - v.money) + " more above the floor" };
      const g = v.cottonGroup, c0 = g.count, p0 = v.pool[farm] ?? 0, l0 = v.landBought;
      const steps = [];
      if (needAcre)
        steps.push({ msg: { type: "BuyLand", amount: 1, region: REGION }, until: (x) => x.landBought >= l0 + 1 });
      steps.push({ msg: { type: "BuyBuilding", building: farm, amount: 1, region: REGION }, until: (x) => (x.pool[farm] ?? 0) >= p0 + 1 });
      steps.push({ msg: { type: "AssignBuildings", group: g.id, amount: 1 }, until: (x) => (x.groups.find((y) => y.id === g.id)?.count ?? 0) >= c0 + 1 });
      return { action: { id: "land:" + (v.acresOwned + 1), text: "buy " + line, steps, hold: true } };
    }
    function handoffAction(v, ctx) {
      if (!cfg.handoff || !ctx.ap)
        return null;
      const ids = ENGINE_ITEMS.map((n) => v.idI(n)).filter((i) => i != null);
      const never = ctx.ap.neverSell ?? [];
      const lacking = ids.filter((i) => !never.includes(i));
      if (!lacking.length && ctx.ap.cdBooster === false) {
        const m = ctx.mem?.("handoff");
        if (!m || m.get().stopped || cfg.handoffStopAutopilot === false)
          return null;
        if (!directors.some((d) => d.name === "resume") || cfg.dir_resume === false)
          return null;
        if (ctx.mods?.autoUtil?.conf?.power?.on !== true)
          return { wait: "hand-off: Autopilot keeps running until Auto utilities power is on (it raises the power subscription)" };
        const t = ctx.now ?? Date.now();
        m.set({ chk: t });
        if (ctx.mem("handoff").get().chk !== t)
          return { wait: "hand-off: Autopilot keeps running: browser storage does not save, so its stop could not be kept to once" };
        const on = !!ctx.ap.running;
        const eg = getEarlyGame();
        return {
          id: "handoff:stop",
          text: on ? "hand-off: stop Autopilot (Core plan resumes bill-paused groups now)" : "hand-off: Autopilot is not running; recorded (a later start is left alone)",
          run: async () => {
            const egNow = getEarlyGame();
            if (on && !egNow?.stop)
              return false;
            m.set({ stopped: t });
            if (ctx.mem("handoff").get().stopped !== t)
              return false;
            if (on)
              (egNow || eg).stop();
            return true;
          }
        };
      }
      return {
        id: "handoff",
        text: "hand-off: " + (lacking.length ? lacking.length + " engine items to Autopilot neverSell" : "") + (ctx.ap.cdBooster !== false ? (lacking.length ? ", " : "") + "CD booster off" : ""),
        patch: { neverSell: ids, cdBooster: false }
      };
    }
    function addDirector(d) {
      if (!d?.name || typeof d.decide !== "function")
        throw new Error("addDirector: name and decide() are required");
      const i = directors.findIndex((x) => x.name === d.name);
      if (i >= 0)
        directors.splice(i, 1);
      const ord = (x) => PLAN.directors?.[x.name]?.order ?? x.order ?? 50;
      directors.push(d);
      directors.sort((a, b) => ord(a) - ord(b));
      for (const [k, val] of Object.entries({ ["dir_" + d.name]: PLAN.directors?.[d.name]?.on ?? true, ...d.defaults ?? {} })) {
        if (!(k in DEFAULTS)) {
          DEFAULTS[k] = val;
          cfg[k] = val;
        }
      }
      restore();
      return () => {
        const j = directors.indexOf(d);
        if (j >= 0)
          directors.splice(j, 1);
      };
    }
    function landCdRate(ctx) {
      const m = ctx.mem?.("landRate"), r = ctx.ladder?.rates?.cdh15, t = ctx.now;
      if (!m || t == null)
        return null;
      let { since = null, s = [] } = m.get();
      if (!(r > 0)) {
        if (since != null)
          m.set({ since: null, s: [] });
        return null;
      }
      if (!s.length || t - s[s.length - 1].t > 300000) {
        since = t;
        s = [];
      }
      if (!s.length || t - s[s.length - 1].t >= 30000) {
        s = [...s, { t, r }].filter((x) => t - x.t <= 1800000);
        m.set({ since, s });
      }
      return t - since >= 1800000 ? s.reduce((a, x) => a + x.r, 0) / s.length : null;
    }
    function decideDirectors(v, ctx, out, noStage) {
      for (const dir of directors) {
        if (noStage && !dir.always)
          continue;
        const off = cfg["dir_" + dir.name] === false;
        if (off) {
          out.waits.push(dir.name + ": off");
          if (!dir.whenOff)
            continue;
        }
        let r = null;
        try {
          r = (off ? dir.whenOff : dir.decide)(v, ctx, out);
        } catch (e) {
          console.error("[corePlan] " + dir.name, e);
          out.waits.push(dir.name + ": error " + (e.message ?? e));
          continue;
        }
        if (!r)
          continue;
        for (const a of [...r.actions ?? [], ...r.action ? [r.action] : []])
          out.actions.push({ ...a, director: dir.name });
        if (r.wait)
          out.waits.push(dir.name + ": " + r.wait);
        if (r.readout !== undefined)
          out.readouts[dir.name] = r.readout;
      }
      return out;
    }
    function decide(v, ctx = {}) {
      const S = startConditions(v, ctx);
      const stage = stageOf(v, S, ctx);
      for (const dir of directors) {
        try {
          dir.context?.(v, ctx, stage);
        } catch (e) {
          console.error("[corePlan] " + dir.name + ".context", e);
        }
      }
      let rule = null;
      try {
        const caps = [ctx.retail?.demandPlanksH > 0 ? ctx.retail.demandPlanksH : null, ctx.retailFail && typeof ctx.retailCap === "number" ? ctx.retailCap / M.engineModel(v.C).wsPerPlank : null].filter((x) => typeof x === "number");
        const planksCap = caps.length ? Math.min(...caps) : undefined;
        rule = M.landRule(landInput(v, ctx), v.C, { wallCd: PLAN.landRule.wallCd, batchType: PLAN.landRule.batchType, limitDivisor: PLAN.landRule.limitDivisor, cyclesPerHour: ctx.cyclesPerHour ?? cfg.cyclesPerHour, planksCap, cdPerHour: landCdRate(ctx) ?? undefined, acreCap: core.hq?.acreCap?.(v.st, 0, v.catalog) ?? ACRE_CAP });
      } catch (e) {
        console.error(e);
      }
      ctx.pendingInvest = [];
      for (const dir of directors) {
        if (!dir.pendingInvest || cfg["dir_" + dir.name] === false)
          continue;
        try {
          ctx.pendingInvest.push(...dir.pendingInvest(v, ctx, rule, stage) ?? []);
        } catch (e) {
          console.error("[corePlan] " + dir.name + ".pendingInvest", e);
        }
      }
      const E = endConditions(v, rule, ctx);
      const out = { stage, S, E, rule, actions: [], waits: [], nextUnlock: null, finished: stage === "D" && E.every((c) => c.ok), readouts: {} };
      if (out.finished) {
        out.stage = "END";
        if (PLAN.lategame) {
          const aLg = planView(v, ctx, rule);
          out.L = (PLAN.lategame.conditions ?? []).map((c) => cond(c.id, ...core.plans.check(c, aLg)));
          const l3 = out.L.find((c) => c.id === "L3")?.ok;
          out.lategameStage = l3 && (v.owned("Refinery") >= 1 || out.L.find((c) => c.id === "L4")?.ok) ? "G" : v.unlocked("Refinery") ? "F" : "E";
          out.achievements = core.achievements?.summary?.(v.st, v.catalog) ?? null;
        }
      }
      if (!stage) {
        out.waits.push("stage: start conditions do not hold (" + S.filter((c) => c.ok === false).map((c) => c.id + ": " + c.why).join("; ") + ")");
        return decideDirectors(v, ctx, out, true);
      }
      const cpNow = getCorePlan();
      out.nextUnlock = nextUnlock(v);
      out._ifId = v.idI("Iron Frame");
      out._ifNeed = ifNeed(v);
      out._wfId = v.idI("Wooden Frame");
      out._keepIds = PLAN.reserve.items.map((n) => v.idI(n));
      out._failPath = !!ctx.retailFailPath;
      try {
        out._wfKeep = cpNow?._buildout?.wfKeep?.(v, ctx) ?? null;
      } catch {
        out._wfKeep = null;
      }
      const ho = ctx.planDone === true ? handoffAction(v, ctx) : null;
      if (ho?.wait)
        out.waits.push(ho.wait);
      else if (ho)
        out.actions.push(ho);
      if (ctx.ap?.running && ctx.mem?.("handoff")?.get?.()?.stopped)
        out.readouts.handoff = { alert: "Autopilot was started again after the hand-off: left running (it also sells and resumes groups)" };
      const u = unlockAction(v, ctx, out.nextUnlock);
      if (cfg.unlocks) {
        if (u.action)
          out.actions.push(u.action);
        else
          out.waits.push(u.wait);
      }
      let block = null;
      if (stage === PLAN.land.cdBlock && !u.action && out.nextUnlock && unlockAction({ ...v, cd: Infinity }, ctx, out.nextUnlock).action)
        block = "CD is the bottleneck: cash goes to the CD farm";
      if (stage === PLAN.land.buildoutBlock && cfg.dir_buildout !== false && cpNow?._buildout?.nextBuildStep) {
        try {
          const nb = cpNow._buildout.nextBuildStep(v, ctx, rule, stage);
          if (nb?.pick)
            block = "build-out goes first (" + nb.why + ")";
          else if (nb?.saving)
            block = "build-out is saving for " + nb.saving;
        } catch (e) {
          console.error("[corePlan] buildout.nextBuildStep", e);
        }
      }
      if (cfg.land) {
        const l = landAction(v, stage, ctx.floorCents ?? 0, block);
        if (l.action)
          out.actions.push(l.action);
        else
          out.waits.push(l.wait);
      }
      return decideDirectors(v, ctx, out, false);
    }
    return { ifNeed, startConditions, endConditions, nextUnlock, addDirector, decide };
  }

  // src/core-plan/runner.js
  function createRunner(core, cfg, { W, store, sstore, KEY, LIVE_KEY, LOCK_KEY, TAG, TAB, UNLOCKS, view, decide, directors, memOf }) {
    let pacer = core.pacer ? core.pacer({ cmdsPerMin: cfg.cmdsPerMin }) : null;
    const cash = [];
    const pauseSent = new Map;
    let lastEngine = null;
    let running = false, stepping = false, unloaded = false, loopTimer = null;
    let last = null, fails = 0, lastSig = "", lastWait = "", lastWouldAt = {}, stopReason = "";
    const holds = new Set;
    function read(fresh = false) {
      const { ws, st, catalog, deals, engine, contracts } = core.walk(fresh);
      lastEngine = engine ?? lastEngine;
      if (!st || !catalog)
        return null;
      core.seeTick(st.ssi?.last_user_mutation_tick);
      return { st, catalog, ws, deals: deals ?? [], contracts, wsOpen: ws?.readyState === 1, mutTick: st.ssi?.last_user_mutation_tick ?? 0, v: view(st, catalog, deals ?? []) };
    }
    function trackCash(v, t = Date.now()) {
      if (cash.length && t - cash[cash.length - 1].t > 300000)
        cash.length = 0;
      if (!cash.length || t - cash[cash.length - 1].t >= 30000)
        cash.push({ t, m: v.money });
      while (cash.length > 1 && t - cash[1].t >= 3600000)
        cash.shift();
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
      let apRes = null;
      try {
        apRes = ap?.reserve?.() ?? null;
      } catch {}
      const others = core.reserves.merged();
      let floor = 0;
      for (const [n, x] of Object.entries(others?.by ?? {}))
        if (n !== "corePlan")
          floor = Math.max(floor, x.moneyFloor ?? 0);
      return {
        planDone: apRes ? apRes.phase === "done" : null,
        ap: ap?.cfg ? { neverSell: [...ap.cfg.neverSell ?? []], cdBooster: ap.cfg.cdBooster, running: !!ap.running } : null,
        apNextTech: apRes?.nextTech && ap?.busy ? apRes.nextTech : null,
        cashDelta10: cashDelta10(),
        floorCents: floor + cfg.cashReserve,
        netIncomeH: (() => {
          const c = cashTrend60();
          if (c == null)
            return null;
          let s = 0;
          try {
            s = W.cdFarm?.rates?.()?.spendH ?? 0;
          } catch {}
          return c + s * 100;
        })(),
        retailOk: null,
        tick: Math.max(core.nowTick(), r?.st?.ssi?.last_user_mutation_tick ?? 0),
        reserveItems: (() => {
          const o = {};
          for (const [n, x] of Object.entries(others?.by ?? {}))
            if (n !== "corePlan")
              for (const [i, k] of Object.entries(x.items ?? {}))
                o[i] = (o[i] ?? 0) + k;
          return o;
        })(),
        now: Date.now(),
        premium: !!r?.st?.premium,
        deals: r?.deals ?? [],
        contracts: r?.contracts ?? null,
        retailBoard: (() => {
          try {
            const j = lastEngine?.retailJson?.();
            return typeof j === "string" ? JSON.parse(j) : j ?? null;
          } catch {
            return null;
          }
        })(),
        mem: memOf,
        live: running && !cfg.dryRun,
        dryRun: cfg.dryRun,
        pauseSent: Object.fromEntries(pauseSent),
        mods: { cdFarm: W.cdFarm ?? null, labRunner: W.labRunner ?? null, autoSell: W.autoSell ?? null, autoUtil: W.autoUtil ?? null, autoCourier: W.autoCourier ?? null, earlyGame: W.earlyGame ?? null }
      };
    }
    const ledgerNote = (kind, text) => core.ledger.add(TAG, kind, text);
    async function sendStep(st) {
      const r = read(true);
      if (!r || !r.wsOpen)
        return "down";
      await pacer?.beforeCommand?.();
      const d0 = core.markSend(r.mutTick);
      r.ws.send(JSON.stringify(st.msg));
      const ok = await core.waitConfirm({ read, d0, timeoutMs: cfg.confirmMs, pred: (x) => st.until(x.v), closed: () => {
        throw new Error("socket closed while waiting");
      } });
      pacer?.noteConfirm?.({ ok: !!ok, rtt: core.lastRtt() });
      return !!ok;
    }
    async function perform(a) {
      if (a.run) {
        const ok = await a.run();
        if (ok === true)
          ledgerNote("action", a.text);
        else if (ok === false)
          ledgerNote("fail", "did not work: " + a.text + " (" + (fails + 1) + "/" + cfg.maxFails + ")");
        return ok;
      }
      if (a.patch) {
        if (!W.earlyGame?.tune)
          return false;
        const rep = W.earlyGame.tune(a.patch);
        ledgerNote("action", a.text + " (" + rep.applied.join(", ") + (rep.skipped.length ? "; skipped " + rep.skipped.join(", ") : "") + ")");
        return true;
      }
      if (a.hold)
        await core.reserves.holdAll("corePlan", "corePlan");
      try {
        for (const st of a.steps) {
          if (st.msg?.type === "SetPaused" && st.msg.paused)
            pauseSent.set(st.msg.group, Date.now());
          const ok = await sendStep(st);
          if (ok === "down")
            return null;
          if (!ok) {
            ledgerNote("fail", "not confirmed: " + a.text + " (" + (fails + 1) + "/" + cfg.maxFails + ")");
            return false;
          }
        }
        ledgerNote("action", a.text);
        return true;
      } finally {
        if (a.hold)
          core.reserves.releaseAll("corePlan", "corePlan");
      }
    }
    const sigOf = (d) => [d.stage, ...d.S.map((c) => c.ok), ...d.E.map((c) => c.ok)].join("|");
    function report(d) {
      const sig = sigOf(d);
      if (sig === lastSig)
        return;
      lastSig = sig;
      ledgerNote("info", "stage " + (d.stage ?? "-") + " | " + d.S.map((c) => c.id + (c.ok === null ? "?" : c.ok ? "+" : "-")).join(" ") + " | " + d.E.map((c) => c.id + (c.ok ? "+" : "-")).join(" "));
    }
    async function step() {
      if (stepping || unloaded)
        return;
      stepping = true;
      try {
        const r = read(true);
        if (!r) {
          last = { waits: ["waiting for the game"] };
          return;
        }
        trackCash(r.v);
        const d = decide(r.v, context(r));
        last = d;
        report(d);
        if (running && !cfg.dryRun)
          heartbeat();
        if (holds.size || !running)
          return;
        const a = d.actions[0];
        if (!a) {
          const w = d.waits.join(" | "), key = w.replace(/[\d,.$]+/g, "#");
          if (key !== lastWait) {
            lastWait = key;
            ledgerNote("info", "waiting: " + w);
          }
          return;
        }
        if (cfg.dryRun) {
          const t = Date.now();
          if (!(lastWouldAt[a.id] > t - 60000)) {
            lastWouldAt[a.id] = t;
            ledgerNote("info", "dry run, would: " + a.text);
          }
          return;
        }
        const ok = await perform(a);
        if (ok === true)
          fails = 0;
        else if (ok === false && ++fails >= cfg.maxFails) {
          stopReason = "the server did not apply " + cfg.maxFails + " actions in a row";
          ledgerNote("fail", "stopped: " + stopReason);
          core.notify("CP", "Core plan stopped", stopReason);
          stop();
        }
      } catch (e) {
        ledgerNote("fail", "error: " + (e.message ?? e));
        if (/socket closed/.test(e.message ?? ""))
          return;
      } finally {
        stepping = false;
      }
    }
    const heartbeat = () => {
      try {
        sstore?.setItem(LIVE_KEY, JSON.stringify({ t: Date.now() }));
      } catch {}
      takeLock();
    };
    const clearLive = () => {
      try {
        sstore?.removeItem(LIVE_KEY);
      } catch {}
    };
    const lockOwner = () => {
      try {
        const l = JSON.parse(store?.getItem(LOCK_KEY) || "null");
        return l && Date.now() - l.t < 15000 ? l.tab : null;
      } catch {
        return null;
      }
    };
    const takeLock = () => {
      try {
        store?.setItem(LOCK_KEY, JSON.stringify({ tab: TAB, t: Date.now() }));
      } catch {}
    };
    const dropLock = () => {
      try {
        if (lockOwner() === TAB)
          store?.removeItem(LOCK_KEY);
      } catch {}
    };
    if (typeof addEventListener === "function")
      addEventListener("pagehide", dropLock);
    let resumeTimer = 0, resumeLeft = 0;
    function cancelResume() {
      if (resumeTimer) {
        clearInterval(resumeTimer);
        resumeTimer = 0;
        resumeLeft = 0;
      }
    }
    function scheduleResume() {
      resumeLeft = cfg.resumeSeconds;
      ledgerNote("info", "resuming Live after the reload in " + resumeLeft + " s (corePlan.cancelResume() or Alt+Shift+X cancels" + (running && cfg.dryRun ? "; it then runs as a dry run" : "; it then stays stopped") + ")");
      if (!running)
        step();
      resumeTimer = setInterval(() => {
        if (unloaded)
          return cancelResume();
        if (!running && !last?.stage)
          step();
        if (--resumeLeft > 0)
          return;
        cancelResume();
        start({ dryRun: false });
      }, 1000);
    }
    function ensureLoop() {
      if (!loopTimer)
        loopTimer = core.every(cfg.intervalMs, () => {
          step();
        });
    }
    async function hold(who) {
      holds.add(who);
      while (stepping)
        await core.sleep(25);
    }
    function release(who) {
      holds.delete(who);
    }
    function start(o = {}) {
      cancelResume();
      if (running && !(o.dryRun === false && cfg.dryRun))
        return status();
      const dry = o.dryRun !== undefined ? !!o.dryRun : cfg.dryRun;
      if (!dry) {
        const owner = lockOwner();
        if (owner && owner !== TAB) {
          ledgerNote("fail", "Live refused: another tab is running Core plan");
          return status();
        }
        const r = read(true);
        if (r) {
          const miss = core.missingFields(r.st, ["groups", "stock", "ssi", "items"]);
          const bad = [];
          if (miss.length)
            bad.push("state is missing " + miss.join(", "));
          for (const n of [...UNLOCKS, "Farm"])
            if (r.v.idB(n) == null)
              bad.push("no building named " + n);
          if (bad.length) {
            cfg.dryRun = true;
            ledgerNote("fail", "Live refused: the game data no longer looks right (" + bad.join("; ") + ")");
            running = true;
            ensureLoop();
            return status();
          }
        }
      }
      if (!running)
        cash.length = 0;
      cfg.dryRun = dry;
      running = true;
      stopReason = "";
      fails = 0;
      lastSig = "";
      lastWait = "";
      ledgerNote("info", "started" + (dry ? " (dry run)" : " LIVE"));
      if (!dry)
        heartbeat();
      ensureLoop();
      step();
      return status();
    }
    function stop() {
      cancelResume();
      if (!running)
        return status();
      running = false;
      loopTimer?.();
      loopTimer = null;
      clearLive();
      dropLock();
      ledgerNote("info", "stopped");
      return status();
    }
    function duties() {
      return [
        { duty: "engine items kept off the shelf (neverSell, CD booster)", owner: "Core plan", done: true },
        { duty: "unlocks: Assembly Plant, Retail Store, Oil Rig", owner: "Core plan", done: true },
        { duty: "Stage A-B land and Cotton Farms", owner: "Core plan", done: true },
        ...directors.flatMap((d) => {
          try {
            return d.duties?.() ?? [];
          } catch {
            return [];
          }
        })
      ];
    }
    function status() {
      const d = last;
      return {
        running,
        live: running && !cfg.dryRun,
        dryRun: cfg.dryRun,
        stage: d?.stage ?? null,
        lategameStage: d?.lategameStage ?? null,
        lategame: d?.L?.map((c) => c.id + " " + (c.ok ? "ok" : "NO") + ": " + c.why) ?? [],
        achievements: d?.achievements ?? null,
        stopReason,
        start: d?.S?.map((c) => c.id + " " + (c.ok === null ? "?" : c.ok ? "ok" : "NO") + ": " + c.why) ?? [],
        end: d?.E?.map((c) => c.id + " " + (c.ok ? "ok" : "NO") + ": " + c.why) ?? [],
        next: d?.actions?.[0]?.text ?? null,
        waits: d?.waits ?? [],
        readouts: d?.readouts ?? {},
        land: d?.rule ? { lastAcre: d.rule.lastAcre, acresToBuy: d.rule.acresToBuy, landCost: Math.round(d.rule.landCost), tWallHours: +d.rule.tWall.toFixed(1), tWallFrom: d.rule.tWallFrom, income: Math.round(d.rule.income) } : null,
        holds: [...holds],
        resumeIn: resumeLeft,
        handedOff: !!memOf("handoff").get().stopped
      };
    }
    function unload() {
      unloaded = true;
      running = false;
      loopTimer?.();
      cancelResume();
      loopTimer = null;
      core.reserves?.unregister("corePlan");
      dropLock();
      if (typeof removeEventListener === "function")
        removeEventListener("pagehide", dropLock);
    }
    return {
      get running() {
        return running;
      },
      get busy() {
        return running && !cfg.dryRun;
      },
      get active() {
        return stepping;
      },
      plan: () => last,
      start,
      stop,
      status,
      duties,
      hold,
      release,
      cancelResume,
      scheduleResume,
      step,
      trackCash,
      cashTrend60,
      setPacer: (p) => {
        pacer = p;
      },
      unload
    };
  }

  // src/core-plan/index.js
  function createCorePlan(core = globalThis.idleCore) {
    const W = typeof window !== "undefined" ? window : globalThis;
    if (!core)
      throw new Error("the shared core did not load");
    if (!core.planner || !core.coreMath)
      throw new Error("planner / core-math did not load");
    if (W.corePlan?._unload)
      W.corePlan._unload();
    const store = (() => {
      try {
        return W.localStorage ?? null;
      } catch {
        return null;
      }
    })();
    const sstore = (() => {
      try {
        return W.sessionStorage ?? null;
      } catch {
        return null;
      }
    })();
    const KEY = "corePlan.v1", LIVE_KEY = KEY + ".live", LOCK_KEY = KEY + ".lock";
    const TAG = "CP";
    const TAB = Math.random().toString(36).slice(2, 8);
    const PLAN = core.plans.current().core;
    const DEFAULTS = {
      dryRun: false,
      intervalMs: 5000,
      confirmMs: 8000,
      maxFails: 3,
      cmdsPerMin: 20,
      ...core.plans.copy(PLAN.defaults),
      liveResume: true,
      resumeSeconds: 60
    };
    const SESSION_ONLY = ["dryRun"];
    const cfg = { ...DEFAULTS };
    const ENGINE_ITEMS = PLAN.engineItems;
    const UNLOCKS = PLAN.unlocks;
    const directors = [];
    const memOf = (name) => {
      const k = KEY + ".mem." + name;
      let o = {};
      try {
        o = JSON.parse(store?.getItem(k) || "{}") ?? {};
      } catch {}
      return {
        get: () => o,
        set: (patch) => {
          o = { ...o, ...patch };
          try {
            store?.setItem(k, JSON.stringify(o));
          } catch {}
          return o;
        }
      };
    };
    function apply(o) {
      const applied = [], skipped = [];
      for (const [k, v] of Object.entries(o ?? {})) {
        const ok = k in DEFAULTS && !SESSION_ONLY.includes(k) && typeof v === typeof DEFAULTS[k] && !(typeof v === "number" && !Number.isFinite(v)) && !(typeof v === "number" && v < 0);
        if (ok) {
          cfg[k] = v;
          applied.push(k);
        } else
          skipped.push(k);
      }
      return { applied, skipped };
    }
    const save = () => {
      try {
        store?.setItem(KEY, JSON.stringify({ cfg: Object.fromEntries(Object.entries(cfg).filter(([k]) => !SESSION_ONLY.includes(k))) }));
      } catch {}
    };
    function restore() {
      try {
        const o = JSON.parse(store?.getItem(KEY) || "null");
        if (o?.cfg)
          apply(o.cfg);
      } catch {}
    }
    const helpers = createHelpers(core, cfg);
    const cond = createConditions(core, cfg, DEFAULTS, PLAN, {
      directors,
      getCorePlan: () => W.corePlan,
      getEarlyGame: () => W.earlyGame,
      restore
    });
    const runner = createRunner(core, cfg, {
      W,
      store,
      sstore,
      KEY,
      LIVE_KEY,
      LOCK_KEY,
      TAG,
      TAB,
      UNLOCKS,
      view: helpers.view,
      decide: cond.decide,
      directors,
      memOf
    });
    core.reserves.register("corePlan", {
      reserve: () => {
        const last = runner.plan();
        if (!runner.running || !last?.stage)
          return null;
        const v = last.cdNeed === false ? null : last.cdNeed ?? last.nextUnlock, ifId = last._ifId;
        const items = {};
        if (PLAN.reserve.stages.includes(last.stage)) {
          if (last._failPath) {
            if (last._wfId != null)
              items[last._wfId] = last._wfKeep ?? Infinity;
          } else
            for (const id of last._keepIds ?? [])
              if (id != null)
                items[id] = Infinity;
        } else if (ifId != null) {
          const k = Math.min(cfg.ifReserve, last._ifNeed ?? Infinity);
          if (k > 0)
            items[ifId] = k;
        }
        return { moneyFloor: 0, items, nextTech: v ? { b: v.b, name: v.name, cd: v.cd, prereqsMet: v.prereqsMet, note: v.note } : null, phase: null };
      },
      busy: () => runner.busy,
      hold: (w) => runner.hold(w),
      release: (w) => runner.release(w)
    });
    const api = {
      cfg,
      DEFAULTS,
      get running() {
        return runner.running;
      },
      get busy() {
        return runner.busy;
      },
      get active() {
        return runner.active;
      },
      status: runner.status,
      plan: runner.plan,
      start: runner.start,
      stop: runner.stop,
      addDirector: cond.addDirector,
      ENGINE_ITEMS,
      directors: () => directors.map((d) => d.name),
      _usd: usd2,
      _acrePriceCents: acrePriceCents,
      _billNeed: helpers.billNeed,
      _refineryCd: REFINERY_CD,
      _buySteps: helpers.buySteps,
      _floorObj: helpers.floorObj,
      _floorAction: helpers.floorAction,
      hold: runner.hold,
      release: runner.release,
      duties: runner.duties,
      cancelResume: runner.cancelResume,
      importCfg(o) {
        const r = apply(o?.cfg ?? o);
        save();
        return r;
      },
      exportCfg() {
        return { cfg: Object.fromEntries(Object.entries(cfg).filter(([k]) => !SESSION_ONLY.includes(k))) };
      },
      resetCfg() {
        Object.assign(cfg, DEFAULTS);
        save();
      },
      _ifNeed: cond.ifNeed,
      _view: helpers.view,
      _decide: cond.decide,
      _step: runner.step,
      _names: helpers.names,
      _startConditions: cond.startConditions,
      _endConditions: cond.endConditions,
      _nextUnlock: cond.nextUnlock,
      _trackCash: runner.trackCash,
      _cashTrend60: runner.cashTrend60,
      _setPacer: runner.setPacer,
      _unload: runner.unload
    };
    W.corePlan = api;
    restore();
    try {
      const f = JSON.parse(sstore?.getItem(LIVE_KEY) || "null");
      if (cfg.liveResume && f && Date.now() - f.t < 10 * 60000) {
        runner.start({ dryRun: false });
      }
    } catch {}
    console.log("[corePlan] ready: corePlan.status() reads the stage and conditions; corePlan.start() goes live, corePlan.start({ dryRun: true }) is a dry run");
    return api;
  }

  // src/core-plan/directors/buildout/plan.js
  var REGION2 = 0;
  var ACRE_CAP2 = 360;
  var HOUR = 3600000;
  var runsH = (r, rate) => r ? rate * 3600 / (r.ticks / 2) : 0;
  var recipeOf = (C, name) => Object.values(C.recipes).find((r) => r.name === name) ?? null;
  var itemOf = (C, name) => Object.values(C.items).find((i) => i.name === name) ?? null;
  var amt = (list, item) => (list ?? []).filter((x) => x.item === item).reduce((a, x) => a + x.amount, 0);
  function allocate(frac, n) {
    const keys = Object.keys(frac), sum = keys.reduce((a, k) => a + frac[k], 0);
    const out = {};
    if (!(sum > 0) || n <= 0) {
      for (const k of keys)
        out[k] = 0;
      return out;
    }
    const raw = keys.map((k) => ({ k, x: frac[k] * n / sum }));
    for (const r of raw)
      out[r.k] = Math.floor(r.x);
    let left = n - raw.reduce((a, r) => a + out[r.k], 0);
    for (const r of [...raw].sort((a, b) => b.x - Math.floor(b.x) - (a.x - Math.floor(a.x)) || b.x - a.x)) {
      if (left <= 0)
        break;
      out[r.k]++;
      left--;
    }
    return out;
  }
  function createBuildoutPlan(cp, core, cfg) {
    const PC = core.plans.current().core;
    const PD = PC.directors.buildout, T = PD.tables;
    const FURN = T.furniture;
    const MIX = T.mix;
    const FLOOR = T.floor;
    const ENGINE = T.engine;
    const BENCH_FLOOR = T.bench.floor, BENCH_HOURS = T.bench.hours;
    const BLOCK_SHARE = T.block.share, BLOCK_HOURLY = T.block.hourly;
    const MAX_SHELVES = PC.maxShelves;
    const DEFAULTS = core.plans.copy(PD.defaults);
    const conversionStage = (v) => v.unlocked("Assembly Plant");
    const acreCapCents = (v) => cfg.heartlandLandCap && Object.values(v.st.charters ?? {}).some((x) => x > 0) ? cp._expand?.regionAcreCents?.(v) ?? Infinity : Infinity;
    const modCount = (g) => Object.values(g.modules ?? {}).filter((m) => (m != null && typeof m === "object" ? m.id : m) != null).length;
    function furnitureSplit(board, planksH, catalog) {
      const C = catalog?.byId ? catalog : cp._names(catalog).C;
      const shelf = board?.shelves?.[REGION2] ?? board?.shelves?.[String(REGION2)] ?? null;
      const rows = FURN.map(([k, item, rec]) => {
        const r = recipeOf(C, rec), it = itemOf(C, item);
        if (!r || !it)
          throw new Error("furnitureSplit: " + rec + " / " + item + " not in the catalog");
        const ppu = amt(r.inputs, itemOf(C, "Planks")?.id) / (r.outputs[0]?.amount || 1);
        const unitsH = (r.outputs[0]?.amount ?? 1) * runsH(r, FLOOR.Workshop);
        return { k, appetite: Math.max(0, +(shelf?.[it.id]?.appetite ?? 0) || 0), ppu, planksPerWs: unitsH * ppu };
      });
      const fromBoard = rows.some((r) => r.appetite > 0);
      const w = Object.fromEntries(rows.map((r) => [r.k, fromBoard ? r.appetite * r.ppu : MIX[r.k]]));
      const ws = Object.values(w).reduce((a, x) => a + x, 0);
      const shares = Object.fromEntries(rows.map((r) => [r.k, w[r.k] / ws]));
      const frac = Object.fromEntries(rows.map((r) => [r.k, Math.max(0, planksH || 0) * shares[r.k] / r.planksPerWs]));
      const total = Math.round(Object.values(frac).reduce((a, x) => a + x, 0));
      const counts = allocate(frac, total);
      const perWs = Object.fromEntries(rows.map((r) => [r.k, r.planksPerWs]));
      const unitFrac = Object.fromEntries(rows.map((r) => [r.k, shares[r.k] / r.planksPerWs]));
      return { source: fromBoard ? "board" : "default 40/30/30", shares, frac, ...counts, total, planksPerWs: perWs, alloc: (n) => allocate(unitFrac, n) };
    }
    function engine(v, ctx) {
      const { C, st } = v;
      const id = { camp: v.idB("Lumber Camp"), saw: v.idB("Sawmill"), ws: v.idB("Workshop"), farm: v.idB("Farm"), kiln: v.idB("Kiln") };
      const rec = (n) => recipeOf(C, n);
      const R = Object.fromEntries([...Object.entries(T.recipes), ...FURN.map(([k, , r]) => [k, r])].map(([k, n]) => [k, rec(n)]));
      const missing = [...Object.entries(id).filter(([, x]) => x == null).map(([k]) => "building " + k), ...Object.entries(R).filter(([, x]) => !x).map(([k]) => "recipe " + k)];
      if (missing.length)
        return { missing };
      const units = ctx.boFarmUnits ?? {};
      const ownPool = (b) => Math.max(0, (v.pool[b] ?? 0) - (units[b] ?? 0));
      const layout = (r) => st.layouts?.[r.id] ?? null;
      const rateNow = (r) => layout(r)?.fx?.rate ?? 1;
      const ratePlan = (r, b) => Math.max(rateNow(r), FLOOR[b] ?? 1);
      const planksId = v.idI("Planks"), woodId = v.idI("Wood");
      const groupsOf = (b, r) => v.groups.filter((g) => g.building === b && (r === undefined || g.recipe === (r?.id ?? r)));
      const sum = (gs) => gs.reduce((a, g) => a + g.count, 0);
      const furnKeys = FURN.map(([k]) => k);
      const wsGroups = groupsOf(id.ws);
      const furnNow = Object.fromEntries(furnKeys.map((k) => [k, sum(wsGroups.filter((g) => g.recipe === R[k].id))]));
      const furnRun = Object.fromEntries(furnKeys.map((k) => [k, sum(wsGroups.filter((g) => g.recipe === R[k].id && !g.paused))]));
      const ftNow = sum(wsGroups.filter((g) => g.recipe === R.ft.id));
      const planksPerSaw = (R.planks.outputs[0]?.amount ?? 1) * runsH(R.planks, rateNow(R.planks));
      const woodPerSaw = amt(R.planks.inputs, woodId) * runsH(R.planks, ratePlan(R.planks, "Sawmill"));
      const woodPerCamp = (R.wood.outputs[0]?.amount ?? 1) * runsH(R.wood, rateNow(R.wood));
      const wsPlanksH = (r) => amt(r.inputs, planksId) * runsH(r, ratePlan(r, "Workshop"));
      const live = (g) => !g.paused && g.count > 0;
      const ftHeld = new Set(ctx.mem?.("buildout")?.get?.()?.ftMine ?? []);
      const real = (g) => st.recipes?.[g.process] ?? C.recipes[g.recipe] ?? null;
      const perG = (gs, f) => gs.filter(live).reduce((a, g) => {
        const r = real(g);
        return a + (r ? g.count * f(r) : 0);
      }, 0);
      const planksSupply = perG(groupsOf(id.saw, R.planks), (r) => amt(r.outputs, planksId) * runsH(r, rateNow(r)));
      const runPlanksH = (r) => layout(r) ? amt(r.inputs, planksId) * runsH(r, rateNow(r)) : wsPlanksH(r);
      const planksDemand = wsGroups.filter((g) => live(g) || ftHeld.has(g.id) && g.count > 0).reduce((a, g) => a + g.count * (real(g) ? runPlanksH(real(g)) : 0), 0);
      const planksLive = wsGroups.filter(live).reduce((a, g) => a + g.count * (real(g) ? runPlanksH(real(g)) : 0), 0);
      const woodSupply = perG(groupsOf(id.camp, R.wood), (r) => amt(r.outputs, woodId) * runsH(r, rateNow(r)));
      const woodDemand = perG(groupsOf(id.saw, R.planks), (r) => amt(r.inputs, woodId) * runsH(r, ratePlan(r, "Sawmill")));
      const kitOf = (b, r) => [...v.bld(b).build_items ?? [], ...(r && layout(r)?.bom) ?? v.bld(b).default_kit ?? []];
      R.bench = rec(T.bench.recipe);
      const benchNow = R.bench ? sum(wsGroups.filter((g) => g.recipe === R.bench.id)) : 0;
      const benchRuns = R.bench ? runsH(R.bench, Math.max(rateNow(R.bench), BENCH_FLOOR)) : 0;
      const benchConcreteH = (n) => n * benchRuns * (R.bench ? amt(R.bench.inputs, v.idI("Concrete")) : 0);
      const benchPlanksH = R.bench ? benchRuns * amt(R.bench.inputs, planksId) : 0;
      return {
        id,
        R,
        ownPool,
        runPlanksH,
        benchNow,
        benchConcreteH,
        benchPlanksH,
        layout,
        rateNow,
        groupsOf,
        sum,
        furnNow,
        furnRun,
        ftNow,
        wsGroups,
        planksPerSaw,
        woodPerSaw,
        woodPerCamp,
        wsPlanksH,
        planksSupply,
        planksDemand,
        planksLive,
        woodSupply,
        woodDemand,
        kitOf,
        woodId,
        planksId,
        camps: v.owned("Lumber Camp"),
        saws: v.owned("Sawmill"),
        workshops: v.owned("Workshop"),
        farms: v.owned("Farm")
      };
    }
    const floorMissing = (e, r) => cfg.needFurnitureFloor && (FURN.some(([k]) => e.R[k].id === r.id) || r.id === e.R.bench?.id) && !e.layout(r);
    const chainRates = (e) => ({
      campWoodH: (e.R.wood.outputs[0]?.amount ?? 1) * runsH(e.R.wood, Math.max(e.rateNow(e.R.wood), FLOOR["Lumber Camp"])),
      smPlanksH: (e.R.planks.outputs[0]?.amount ?? 1) * runsH(e.R.planks, Math.max(e.rateNow(e.R.planks), FLOOR.Sawmill))
    });
    function furnValue(v, ctx, e) {
      const rows = ctx.retailBoard?.shelves?.[REGION2] ?? ctx.retailBoard?.shelves?.[String(REGION2)];
      if (!rows)
        return null;
      const val = {};
      for (const [k, n] of FURN) {
        const it = itemOf(v.C, n), r = e.R[k], row = it ? rows[it.id] : null;
        if (!(row?.price > 0) || !(it.base_value > 0))
          return null;
        val[k] = it.base_value * row.price / 1e4 * (r.outputs[0]?.amount ?? 1) * runsH(r, Math.max(e.rateNow(r), FLOOR.Workshop));
      }
      return val;
    }
    function movableFt(ctx, e) {
      const km = ctx.mem?.("buildout")?.get?.() ?? {}, mine = new Set(km.ftMine ?? []), user = new Set(km.ftUser ?? []);
      return e.groupsOf(e.id.ws, e.R.ft).filter((g) => g.count > 0 && (!g.paused || mine.has(g.id)) && !user.has(g.id)).sort((a, b) => b.count - a.count);
    }
    function wfKeep(v, ctx = {}, e = engine(v, ctx)) {
      if (e.missing)
        return null;
      const rivetH = e.sum(e.groupsOf(e.id.ws, e.R.rivet).filter((g) => !g.paused)) * runsH(e.R.rivet, e.rateNow(e.R.rivet)) * amt(e.R.rivet.inputs, v.idI("Wooden Frame"));
      return Math.min(cfg.ftKeepMax, Math.ceil(rivetH * cfg.ftKeepHours) + cp._ifNeed(v, null, "Wooden Frame"));
    }
    function valueMode(v, ctx, e) {
      const wk = wfKeep(v, ctx, e), mine = new Set(ctx.mem?.("buildout")?.get?.()?.ftMine ?? []);
      return wk > 0 && v.has("Wooden Frame") >= wk || v.groups.some((g) => mine.has(g.id) && g.paused && g.recipe === e.R.ft.id && g.count > 0);
    }
    function plankReserve(v, ctx, e) {
      const pl = e.planksId, other = ctx.reserveItems?.[pl];
      const builds = amt(e.kitOf(e.id.ws, null), pl) * (cfg.kitWaveBuilds ?? 3);
      const wfShort = Math.max(0, (wfKeep(v, ctx, e) ?? 0) - v.has("Wooden Frame")) * amt(e.R.ft.inputs, pl);
      return cfg.plankReserve + (Number.isFinite(other) ? other : 0) + builds + wfShort;
    }
    function buildableWs(v, ctx, e, rule) {
      const bd = v.bld(e.id.ws), addBill = cp._billNeed(v, bd.draws?.power ?? 0) - cp._billNeed(v, 0);
      const cap = conversionStage(v) && rule ? Math.min(rule.lastAcre, core.hq?.acreCap?.(v.st, 0, v.catalog) ?? ACRE_CAP2) : v.acresOwned;
      let cash = v.money - (ctx.floorCents ?? 0) - cp._billNeed(v, 0), free = Math.max(0, v.freeAcres - cfg.bufferAcres), bought = 0, n = 0;
      for (;n < 100; n++) {
        const lack = Math.max(0, bd.acres - free);
        if (v.acresOwned + bought + lack > cap)
          break;
        let c = core.planner.price(bd.cost, v.ownedAll("Workshop"), n) + addBill;
        for (let i = 0;i < lack; i++)
          c += cp._acrePriceCents(v.landBought + bought + i);
        if (lack && cp._acrePriceCents(v.landBought + bought + lack - 1) > acreCapCents(v))
          break;
        if (cash < c)
          break;
        cash -= c;
        free += lack - bd.acres;
        bought += lack;
      }
      return n;
    }
    function smoothBoard(m, mm, goods, now) {
      const o = mm.board && now >= mm.board.t && now - mm.board.t < 6 * HOUR ? mm.board : null;
      const dtH = o ? (now - o.t) / HOUR : 0, a = o ? dtH / (dtH + cfg.boardSmoothHours) : 1;
      const p = {}, ap = {};
      for (const g of goods) {
        const op = o?.p?.[g.id], oa = o?.a?.[g.id];
        p[g.id] = op > 0 ? op + a * (g.boardPrice - op) : g.boardPrice;
        ap[g.id] = oa >= 0 ? oa + a * (g.appetite - oa) : g.appetite;
      }
      if (m && (!o || now - o.t >= 600000))
        m.set({ board: { t: now, p, a: ap } });
      return { p, a: ap };
    }
    function plankCorr(m, mm, stock, model, now) {
      const p = mm.plk, dtH = p ? (now - p.t) / HOUR : -1;
      if (!m)
        return 0;
      if (!p || dtH < 0 || dtH > 1) {
        m.set({ plk: { t: now, s: stock, m: model, r: p?.r ?? 0, n: 0 } });
        return 0;
      }
      if (Math.abs(model - p.m) > 0.000001) {
        m.set({ plk: { ...p, t: now, s: stock, m: model } });
        return p.n >= 3 ? p.r : 0;
      }
      if (dtH < 1 / 6)
        return p.n >= 3 ? p.r : 0;
      const x = (stock - p.s) / dtH - p.m, r = p.r + dtH / (dtH + cfg.plankEmaHours) * (x - p.r);
      m.set({ plk: { t: now, s: stock, m: model, r, n: p.n + 1 } });
      return p.n + 1 >= 3 ? r : 0;
    }
    function holdFor(ctx, key, on) {
      const m = ctx.mem?.("buildout");
      if (!m)
        return on;
      const h = { ...m.get().hold ?? {} }, now = ctx.now ?? Date.now();
      if (!on) {
        if (h[key] != null) {
          delete h[key];
          m.set({ hold: h });
        }
        return false;
      }
      if (h[key] == null) {
        h[key] = now;
        m.set({ hold: h });
      }
      return now - h[key] >= cfg.planHoldMin * 60000;
    }
    function failKeep(ctx, want) {
      const by = ctx.retailFail ? ctx.retail?.capDecision?.capBy : null;
      return by ? Object.fromEntries(FURN.map(([k, n]) => [k, n in by ? Math.min(want[k], Math.ceil(by[n] - 0.000000001)) : want[k]])) : want;
    }
    function allocOf(v, ctx, e = engine(v, ctx), rule = null) {
      if (ctx._boAlloc?.v === v)
        return ctx._boAlloc.al;
      const f = ctx.retail, ra = core.retailAlloc;
      let al = null;
      if (!e.missing && ra && f?.goods && f.share != null && f.storeGroup) {
        const m = ctx.mem?.("buildout"), mm = m?.get?.() ?? {}, now = ctx.now ?? Date.now();
        const keyOf = Object.fromEntries(FURN.map(([k, n]) => [n, k]));
        const by = ctx.retailFail ? f.capDecision?.capBy ?? null : null;
        const sm = smoothBoard(m, mm, f.goods, now);
        const goods = f.goods.map((g) => {
          const k = keyOf[g.name], r = k ? e.R[k] : null;
          const uph = r ? (r.outputs[0]?.amount ?? 1) * runsH(r, Math.max(e.rateNow(r), FLOOR.Workshop)) : 0;
          const d = f.demandH({ ...g, appetite: sm.a[g.id] });
          const dem = by && g.name in by ? Math.min(d, Math.ceil(by[g.name] - 0.000000001) * uph) : d;
          return {
            id: g.id,
            name: g.name,
            unitCents: g.unit * sm.p[g.id] / g.boardPrice,
            planksPerUnit: g.ppu,
            unitsPerWorkshopHour: uph,
            demandPerHour: dem,
            current: k ? e.furnRun[k] : 0,
            floorOk: !!r && (cfg.applyFurnitureFloor || !floorMissing(e, r)),
            region: REGION2,
            stock: g.stock
          };
        });
        const fts = movableFt(ctx, e), ftRate = e.wsPlanksH(e.R.ft), keep = cfg.keepFrameTimber;
        const ftPaused = e.sum(fts.filter((g) => g.paused)), ftRun = e.sum(fts.filter((g) => !g.paused));
        const spare = Math.max(0, ftPaused + ftRun - keep), spareRun = Math.max(0, ftRun - Math.max(0, keep - ftPaused));
        const furnUse = FURN.reduce((a, [k]) => a + e.furnRun[k] * e.runPlanksH(e.R[k]), 0);
        const stock = v.has("Planks"), net = e.planksSupply - e.planksLive + plankCorr(m, mm, stock, e.planksSupply - e.planksLive, now);
        const supply = Math.max(0, net + furnUse + spareRun * ftRate);
        const reserve = plankReserve(v, ctx, e), line = reserve + Math.max(0, -net) * cfg.stepBackHours;
        const burn = mm.burn ? stock > line : stock >= line * (1 + cfg.stockBand / 100);
        const from = burn ? Math.max(stock, mm.burn ? mm.burnFrom ?? 0 : 0) : null;
        if (m && (burn !== !!mm.burn || from !== (mm.burnFrom ?? null)))
          m.set({ burn, burnFrom: from });
        const maxUse = Math.max(...FURN.map(([k]) => e.wsPlanksH(e.R[k])));
        const wsOwned = FURN.reduce((a, [k]) => a + e.furnRun[k], 0) + spare + e.ownPool(e.id.ws), stores = { [REGION2]: v.owned("Retail Store") };
        const maxShelves = core.hq?.maxShelves?.(v.st, MAX_SHELVES, v.catalog) ?? MAX_SHELVES;
        al = ra({
          goods,
          supply: { Planks: supply },
          stock: { Planks: burn ? from : 0 },
          reserve: { Planks: reserve },
          workshops: { owned: wsOwned, buildable: buildableWs(v, ctx, e, rule) },
          stores,
          cfg: { stockBurnHours: cfg.stockBurnHours, moveGainPct: cfg.moveGainPct, maxShelves, curSlack: burn ? { Planks: maxUse } : {} }
        });
        const free = ra({ goods, supply: { Planks: (wsOwned + 1) * maxUse * 10 }, workshops: { owned: wsOwned, buildable: 0 }, stores, cfg: { maxShelves, moveGainPct: cfg.moveGainPct } });
        const best = goods.filter((g) => g.floorOk && g.unitsPerWorkshopHour > 0).sort((a, b) => b.unitCents * b.unitsPerWorkshopHour - a.unitCents * a.unitsPerWorkshopHour)[0];
        Object.assign(al, {
          byKey: Object.fromEntries(FURN.map(([k, n]) => [k, al.alloc[v.idI(n)] ?? 0])),
          extra: (al.budget.Planks ?? 0) - supply,
          burn,
          reserve,
          net,
          planksWant: goods.reduce((a, g) => a + (free.alloc[g.id] ?? 0) * g.unitsPerWorkshopHour * g.planksPerUnit, 0),
          bestWs: best ? { name: best.name, cents: best.unitCents * best.unitsPerWorkshopHour, planksH: best.unitsPerWorkshopHour * best.planksPerUnit } : null,
          valueAt: (dPlanks) => ra({ goods: goods.map((g) => ({ ...g, current: 0 })), supply: { Planks: (al.budget.Planks ?? supply) + dPlanks }, workshops: { owned: wsOwned, buildable: 0 }, stores, cfg: { maxShelves, moveGainPct: 0 } }).lpDollarsPerHour
        });
      }
      ctx._boAlloc = { v, al };
      return al;
    }
    const planksRoom = (v, ctx, e) => {
      const al = allocOf(v, ctx, e);
      return al ? al.net + al.extra : e.planksSupply - e.planksDemand;
    };
    const benchWanted = (v, ctx, e) => !!e.R.bench && v.owned("Retail Store") >= 1 && ctx.retailOk === true && !ctx.retailFail && !ctx.retailFailPath;
    function benchHeld(v, e, tg) {
      const r = e.R.bench, need = cfg.concreteGate + Math.ceil(e.benchConcreteH(tg.bench) * BENCH_HOURS);
      if (floorMissing(e, r))
        return "waits for the Rivet x3 floor";
      if (v.has("Concrete") < need)
        return "Concrete " + Math.floor(v.has("Concrete")) + " < " + need + " (gate " + cfg.concreteGate + " + 48 h of Bench use)";
      if (e.planksSupply < e.planksDemand + e.benchPlanksH)
        return "planks " + Math.round(e.planksSupply) + "/h cannot feed " + Math.round(e.planksDemand + e.benchPlanksH) + "/h";
      return null;
    }
    function targets(v, ctx, rule, e) {
      const al = allocOf(v, ctx, e, rule);
      const split = al ? null : furnitureSplit(ctx.retailBoard, rule.planksH, v.C);
      const furn = al ? { ...al.byKey } : { bookshelf: split.bookshelf, table: split.table, chair: split.chair };
      let ft = cfg.keepFrameTimber + (al && ctx.retailFail ? al.spareWorkshops : 0);
      const kept = al ? furn : failKeep(ctx, furn);
      if (!al && (kept !== furn || typeof ctx.retailCap === "number" && split.total > ctx.retailCap)) {
        const capped = kept !== furn ? kept : split.alloc(Math.max(0, Math.floor(ctx.retailCap)));
        const extra = Object.keys(furn).reduce((a, k) => a + (furn[k] - capped[k]) * split.planksPerWs[k], 0);
        Object.assign(furn, capped);
        ft += Math.ceil(extra / e.wsPlanksH(e.R.ft) - 0.000000001);
      }
      const rivet = Math.max(1, e.sum(e.groupsOf(e.id.ws, e.R.rivet)));
      const bench = benchWanted(v, ctx, e) ? Math.max(0, cfg.benchWorkshops) : 0;
      let { camps, sawmills } = rule, chain = null;
      if (bench > 0) {
        const m = core.coreMath.engineModel(v.C), p = Math.max(0, rule.planksH || 0), q = p + bench * e.benchPlanksH;
        camps += Math.ceil(q * m.woodPerPlank / m.campWoodH) - Math.ceil(p * m.woodPerPlank / m.campWoodH);
        sawmills += Math.ceil(q / m.smPlanksH) - Math.ceil(p / m.smPlanksH);
      }
      if (al) {
        const ftRun = Math.min(ft, e.sum(e.groupsOf(e.id.ws, e.R.ft).filter((g) => !g.paused)));
        const planksH = Math.max(0, al.planksWant + ftRun * e.wsPlanksH(e.R.ft) + rivet * e.runPlanksH(e.R.rivet) + bench * e.benchPlanksH - (al.burn ? al.extra : 0));
        const c = core.coreMath.chainFor(planksH, v.C, chainRates(e));
        chain = { planksH, ...c, sawmillsNoStock: al.burn ? core.coreMath.chainFor(planksH + al.extra, v.C, chainRates(e)).sawmills : c.sawmills };
        camps = Math.max(camps, c.camps);
        sawmills = Math.max(sawmills, c.sawmills);
      }
      return { split, al, chain, source: al ? "allocator, " + al.binding : split.source, furn, ft, rivet, bench, camps, sawmills, workshops: furn.bookshelf + furn.table + furn.chair + ft + rivet + bench };
    }
    function nextWorkshopRecipe(e, tg) {
      let best = null;
      const cur = tg.al ? e.furnRun : e.furnNow;
      for (const [k] of FURN) {
        const gap = tg.furn[k] - cur[k];
        if (gap > 0 && (!best || gap > best.gap))
          best = { k, gap };
      }
      if (best)
        return { key: best.k, r: e.R[best.k] };
      if (e.ftNow < tg.ft)
        return { key: "ft", r: e.R.ft };
      return null;
    }
    function furnGaps(v, ctx, e) {
      const al = allocOf(v, ctx, e);
      if (al)
        return Object.fromEntries(FURN.map(([k]) => [k, al.byKey[k] - e.furnRun[k]]));
      const split = furnitureSplit(ctx.retailBoard, 0, v.C);
      if (split.source !== "board")
        return null;
      const want = split.alloc(FURN.reduce((a, [k]) => a + e.furnNow[k], 0));
      return Object.fromEntries(FURN.map(([k]) => [k, want[k] - e.furnNow[k]]));
    }
    function blockHourly(ctx, e) {
      const f = ctx.retail, gs = FURN.map(([, n]) => f?.goods?.find((g) => g.name === n));
      if (f?.share == null || gs.some((g) => !(g?.base > 0)))
        return BLOCK_HOURLY;
      if (f.demandPlanksH > 0 && e.planksSupply >= f.demandPlanksH)
        return 0;
      return BLOCK_HOURLY * gs.reduce((a, g, i) => a + MIX[FURN[i][0]] * g.unit / g.base, 0) / (1.6 * 0.952);
    }
    const cottonFarms = (v, e) => e.sum(e.groupsOf(e.id.farm, e.R.cotton));
    return {
      T,
      FURN,
      MIX,
      FLOOR,
      ENGINE,
      BENCH_FLOOR,
      BENCH_HOURS,
      BLOCK_SHARE,
      BLOCK_HOURLY,
      MAX_SHELVES,
      DEFAULTS,
      conversionStage,
      acreCapCents,
      modCount,
      furnitureSplit,
      furnValue,
      plankReserve,
      buildableWs,
      smoothBoard,
      plankCorr,
      holdFor,
      allocOf,
      planksRoom,
      engine,
      chainRates,
      failKeep,
      benchWanted,
      benchHeld,
      targets,
      nextWorkshopRecipe,
      floorMissing,
      movableFt,
      wfKeep,
      valueMode,
      furnGaps,
      blockHourly,
      cottonFarms
    };
  }

  // src/core-plan/directors/buildout/actions.js
  var GLOBAL_ITEMS = ["Inspiration", "Manufacturing Data", "Research Data", "Construction Data", "Data"];
  function createBuildoutActions(cp, core, cfg, P) {
    const usd = cp._usd;
    const { FURN, ENGINE, BENCH_HOURS, BLOCK_SHARE, T } = P;
    const {
      conversionStage,
      acreCapCents,
      modCount,
      furnitureSplit,
      furnValue,
      allocOf,
      planksRoom,
      engine,
      chainRates,
      failKeep,
      benchHeld,
      targets,
      nextWorkshopRecipe,
      floorMissing,
      movableFt,
      wfKeep,
      valueMode,
      furnGaps,
      blockHourly,
      cottonFarms,
      holdFor
    } = P;
    const short = (v, list, n = 1) => {
      const need = {};
      for (const x of list)
        need[x.item] = (need[x.item] ?? 0) + x.amount * n;
      const st = v.st.stock?.[REGION2] ?? {}, items = v.st.items ?? {};
      return Object.entries(need).filter(([i, a]) => (st[i] ?? items[i] ?? 0) < a).map(([i, a]) => Math.ceil(a - (st[i] ?? items[i] ?? 0)) + " " + (v.C.items[i]?.name ?? "item " + i));
    };
    const groupById = (x, id) => x.groups.find((g) => g.id === id);
    function assignAction(v, b, g, n, why) {
      const c0 = g.count;
      return {
        id: "bo:assign:" + g.id,
        text: why + ": assign " + n + " " + v.bld(b).name + " to group " + g.id + (g.name ? " (" + g.name + ")" : ""),
        steps: [{ msg: { type: "AssignBuildings", group: g.id, amount: n }, until: (x) => (groupById(x, g.id)?.count ?? 0) >= c0 + n }]
      };
    }
    function createAction(v, b, n, name, why) {
      const ids = new Set(v.groups.map((g) => g.id));
      return {
        id: "bo:create:" + b + ":" + name,
        text: why + ': new group "' + name + '" with ' + n + " " + v.bld(b).name,
        steps: [{ msg: { type: "CreateGroup", building: b, amount: n, name, region: REGION2 }, until: (x) => x.groups.some((g) => !ids.has(g.id) && g.building === b && g.count >= n) }]
      };
    }
    function recipeAction(v, g, r, why) {
      return {
        id: "bo:recipe:" + g.id + ":" + r.id,
        text: why + ": group " + g.id + " (" + g.count + " " + v.bld(g.building).name + ") to " + r.name,
        steps: [{ msg: { type: "SetRecipe", group: g.id, recipe: r.id }, until: (x) => groupById(x, g.id)?.recipe === r.id }]
      };
    }
    function pauseAction(v, g, paused, why) {
      return {
        id: "bo:pause:" + g.id + ":" + paused,
        text: why + ": " + (paused ? "pause" : "resume") + " group " + g.id + " (" + (v.C.recipes[g.recipe]?.name ?? "no recipe") + ")",
        steps: [{ msg: { type: "SetPaused", group: g.id, paused }, until: (x) => !!groupById(x, g.id)?.paused === paused }]
      };
    }
    const homeGroup = (e, b, r) => e.groupsOf(b, r).filter((g) => !g.paused || !FURN.some(([k]) => e.R[k].id === r.id)).sort((a, c) => c.count - a.count)[0] ?? e.groupsOf(b).filter((g) => g.recipe == null && g.name === r.name).sort((a, c) => c.count - a.count)[0] ?? null;
    function powerFor(v, ctx, mw) {
      const au = ctx.mods?.autoUtil;
      if (!au?._measure)
        return Infinity;
      const free = Math.max(0, au._measure("power", REGION2, v.st, v.catalog, ctx.tick ?? 0, ctx.contracts ?? []).free ?? 0);
      if (free + 0.000000001 < mw && ctx.live)
        au.ask?.("power", REGION2, mw, ctx.tick ?? 0);
      return free;
    }
    function poolWorkshopRecipe(v, ctx, e, tg, n) {
      if (tg && tg.bench > e.benchNow && !benchHeld(v, e, tg))
        return e.R.bench;
      const furnTotal = FURN.reduce((a, [k]) => a + e.furnNow[k], 0);
      const al = allocOf(v, ctx, e);
      const want = al ? al.byKey : failKeep(ctx, tg ? tg.furn : furnitureSplit(ctx.retailBoard, 0, v.C).alloc(furnTotal + n));
      const headroom = planksRoom(v, ctx, e);
      const cur = al ? e.furnRun : e.furnNow;
      const gaps = FURN.map(([k]) => ({ k, gap: want[k] - cur[k] })).filter((x) => x.gap > 0).sort((a, b) => b.gap - a.gap);
      const ok = gaps.find((x) => !floorMissing(e, e.R[x.k]) && headroom + 0.000000001 >= e.wsPlanksH(e.R[x.k]));
      if (al && ok)
        return holdFor(ctx, "pool", true) ? e.R[ok.k] : null;
      if (al)
        holdFor(ctx, "pool", false);
      return ok ? e.R[ok.k] : !al || e.ftNow < (tg?.ft ?? cfg.keepFrameTimber) ? e.R.ft : null;
    }
    function track(v, ctx, b, a) {
      const ids = new Set(v.groups.map((g) => g.id));
      for (const st of a.steps) {
        const t = st.msg?.type, n = st.msg?.amount ?? 1, u = st.until;
        const sign = t === "BuyBuilding" || t === "UnassignBuildings" ? 1 : t === "AssignBuildings" || t === "CreateGroup" ? -1 : 0;
        if (!sign)
          continue;
        let seen = false;
        st.until = (x) => {
          const ok = u(x), m = ctx.mem?.("buildout");
          if (ok && !seen && m) {
            seen = true;
            const pm = { ...m.get().poolMine ?? {} }, patch = { poolMine: pm };
            pm[b] = Math.max(0, (pm[b] ?? 0) + sign * n);
            if (t === "CreateGroup")
              patch.groupsMine = [...new Set([...m.get().groupsMine ?? [], ...x.groups.filter((g) => !ids.has(g.id) && g.building === b).map((g) => g.id)])];
            m.set(patch);
          }
          return ok;
        };
      }
      return a;
    }
    function planGroupOf(v, e, bn, mineG) {
      const b = v.idB(bn), pr = (bn === "Lumber Camp" ? [e.R.wood] : bn === "Sawmill" ? [e.R.planks] : [e.R.ft, e.R.rivet, e.R.bookshelf, e.R.table, e.R.chair, e.R.bench]).filter(Boolean);
      return (g) => mineG.has(g.id) || pr.some((r) => r.id === g.recipe || g.recipe == null && r.name === g.name && r.building === b);
    }
    function poolTake(v, ctx, e, bn) {
      const mm = ctx.mem?.("buildout")?.get?.() ?? {}, b = v.idB(bn), plan = planGroupOf(v, e, bn, new Set(mm.groupsMine ?? []));
      return v.groups.some((g) => g.building === b && g.count > 0 && !plan(g)) ? Math.min(e.ownPool(b), mm.poolMine?.[b] ?? 0) : e.ownPool(b);
    }
    function tidy(v, ctx, e, tg) {
      const mineG = new Set(ctx.mem?.("buildout")?.get?.()?.groupsMine ?? []);
      for (const bn of ENGINE) {
        const b = v.idB(bn);
        if (bn === "Lumber Camp" && ctx.boCdBusy)
          continue;
        const n = poolTake(v, ctx, e, bn);
        if (!n)
          continue;
        let r = bn === "Lumber Camp" ? e.R.wood : bn === "Sawmill" ? e.R.planks : null;
        if (bn === "Workshop") {
          r = poolWorkshopRecipe(v, ctx, e, tg, n);
          if (!r)
            continue;
        }
        const g = homeGroup(e, b, r);
        if (bn === "Workshop" && g?.work?.length && powerFor(v, ctx, v.bld(b).draws?.power ?? 0) < (v.bld(b).draws?.power ?? 0))
          continue;
        const k = bn === "Workshop" ? 1 : n;
        return track(v, ctx, b, g ? assignAction(v, b, g, k, "pool") : createAction(v, b, k, r.name, "pool"));
      }
      for (const bn of ENGINE) {
        const b = v.idB(bn), plan = planGroupOf(v, e, bn, mineG);
        const named = (g) => Object.values(v.C.recipes).find((r) => r.building === b && r.name === g.name);
        const g = v.groups.find((x) => x.building === b && x.count > 0 && (x.recipe == null || !v.C.recipes[x.recipe]) && (bn !== "Workshop" || plan(x)));
        if (!g)
          continue;
        const r = named(g) ?? (bn === "Lumber Camp" ? e.R.wood : bn === "Sawmill" ? e.R.planks : (tg ? nextWorkshopRecipe(e, tg)?.r : null) ?? e.R.ft);
        return recipeAction(v, g, r, "new group");
      }
      return null;
    }
    const confirmed = (a, fn) => {
      const u = a.steps[0].until;
      a.steps[0].until = (x) => {
        const ok = u(x);
        if (ok)
          fn();
        return ok;
      };
      return a;
    };
    function kilnStep(v, ctx, e) {
      const kilns = e.groupsOf(e.id.kiln).filter((g) => g.count > 0);
      if (!kilns.length)
        return { wait: "no Kiln group" };
      const km = ctx.mem?.("buildout")?.get?.() ?? {};
      const mine = new Set(km.kilnMine ?? []), user = new Set(km.kilnUser ?? []);
      const note = (gid, add) => () => {
        const m = ctx.mem?.("buildout");
        if (!m)
          return;
        const s = new Set(m.get().kilnMine ?? []);
        if (add)
          s.add(gid);
        else
          s.delete(gid);
        m.set({ kilnMine: [...s] });
      };
      const manual = [];
      const benchN = Math.max(e.benchNow, P.benchWanted(v, ctx, e) ? Math.max(0, cfg.benchWorkshops) : 0);
      const cGate = cfg.concreteGate + (benchN > 0 ? Math.ceil(e.benchConcreteH(benchN) * BENCH_HOURS) : 0);
      const want = { [e.R.glass.id]: v.has("Glass") < cfg.glassGate, [e.R.concrete.id]: v.has("Concrete") < cGate };
      const making = (rid) => kilns.some((g) => !g.paused && g.recipe === rid);
      for (const g of kilns) {
        if (user.has(g.id))
          continue;
        const low = want[g.recipe];
        if (g.paused && low) {
          if (!mine.has(g.id)) {
            manual.push("manual: Kiln group " + g.id + " is paused (not by Core plan): resume it for " + v.C.recipes[g.recipe].name);
            continue;
          }
          const mw = (v.bld(g.building).draws?.power ?? 0) * g.count, bill = cp._billNeed(v, mw), floor = ctx.floorCents ?? 0;
          if (v.money < floor + bill)
            return { wait: "Kiln gate: resume group " + g.id + " waits: cash " + usd(v.money) + " < " + usd(floor + bill) + " (money floor + " + mw + " MW bills)" };
          return { action: confirmed(pauseAction(v, g, false, "Kiln gate (" + v.C.recipes[g.recipe].name + " below its gate)"), note(g.id, false)) };
        }
        if (!g.paused && low === false) {
          const other = [e.R.glass, e.R.concrete].find((r) => r.id !== g.recipe && want[r.id] && !making(r.id));
          if (other)
            return { action: recipeAction(v, g, other, "Kiln gate (" + other.name + " below its gate)") };
          return { action: confirmed(pauseAction(v, g, true, "Kiln gate reached"), note(g.id, true)) };
        }
        if (g.paused && low === false && mine.has(g.id)) {
          const other = [e.R.glass, e.R.concrete].find((r) => want[r.id] && !making(r.id));
          if (other)
            return { action: recipeAction(v, g, other, "Kiln gate (" + other.name + " below its gate)") };
        }
      }
      return { wait: (manual.length ? manual.join("; ") + "; " : "") + "Glass " + Math.floor(v.has("Glass")) + "/" + cfg.glassGate + ", Concrete " + Math.floor(v.has("Concrete")) + "/" + cGate + (cGate > cfg.concreteGate ? " (gate " + cfg.concreteGate + " + 48 h of Bench use)" : "") };
    }
    function ftStep(v, ctx, e) {
      const keep = wfKeep(v, ctx, e), wf = v.has("Wooden Frame");
      const km = ctx.mem?.("buildout")?.get?.() ?? {};
      const mine = new Set(km.ftMine ?? []), user = new Set(km.ftUser ?? []);
      const note = (gid, add) => () => {
        const m = ctx.mem?.("buildout");
        if (!m)
          return;
        const s = new Set(m.get().ftMine ?? []);
        if (add)
          s.add(gid);
        else
          s.delete(gid);
        m.set({ ftMine: [...s] });
      };
      const line = "Wooden Frame " + Math.floor(wf) + ", keep line " + keep;
      const paused = v.groups.filter((g) => mine.has(g.id) && g.paused && g.count > 0);
      const back = paused.find((g) => g.recipe !== e.R.ft.id) ?? (wf < keep / 2 ? paused[0] : null);
      if (back) {
        const mw = (v.bld(back.building).draws?.power ?? 0) * back.count, bill = cp._billNeed(v, mw), floor = ctx.floorCents ?? 0;
        if (v.money < floor + bill)
          return { wait: "WF gate: resume group " + back.id + " waits: cash " + usd(v.money) + " < " + usd(floor + bill) + " (money floor + " + mw + " MW bills)" };
        return { action: confirmed(pauseAction(v, back, false, "Wooden Frame gate (" + line + ")"), note(back.id, false)) };
      }
      if (!(keep > 0) || wf < keep)
        return { wait: line };
      if (!ctx.boMemOk)
        return { wait: line + ": Frame Timber not paused, browser storage does not save (a pause it forgets would starve Rivet)" };
      const since = km.ftBlockedSince, blocked = since != null && (ctx.now ?? Date.now()) - since >= cfg.ftBlockedMin * 60000;
      const room = blocked ? Infinity : cfg.keepFrameTimber - e.sum(paused.filter((x) => x.recipe === e.R.ft.id));
      const run = e.groupsOf(e.id.ws, e.R.ft).filter((x) => !x.paused && x.count > 0 && !user.has(x.id));
      const g = run.find((x) => x.count <= room);
      if (!g)
        return { wait: line + (run.length ? " (Frame Timber above the " + cfg.keepFrameTimber + " kept goes to furniture, not paused)" : "") };
      return { action: confirmed(pauseAction(v, g, true, "Wooden Frame gate (" + line + ")" + (blocked && g.count > cfg.keepFrameTimber ? ": the switch has been blocked " + cfg.ftBlockedMin + " min" : "")), note(g.id, true)) };
    }
    const pieceBom = (v, cells) => {
      const pieces = v.N.pieces ?? {};
      if (!Object.keys(pieces).length)
        return null;
      const out = {};
      for (const c of Object.values(cells))
        for (const m of pieces[c.item]?.materials ?? [])
          out[m.item] = (out[m.item] ?? 0) + m.amount;
      return out;
    };
    function floorStep(v, ctx, e, tg) {
      if (!cfg.applyFurnitureFloor || !cfg.needFurnitureFloor)
        return null;
      const nx = tg ? nextWorkshopRecipe(e, tg) : null;
      const soon = (k) => e.furnNow[k] > 0 || e.ftNow > cfg.keepFrameTimber || nx?.r?.id === e.R[k].id;
      const want = FURN.filter(([k]) => floorMissing(e, e.R[k]) && soon(k)).map(([k]) => ({ r: e.R[k], n: e.furnNow[k], ...T.floors.furniture }));
      if (e.R.bench && tg?.bench > 0 && floorMissing(e, e.R.bench))
        want.push({ r: e.R.bench, n: e.benchNow, ...T.floors.bench });
      if (!want.length)
        return null;
      const ap = ctx.mods?.earlyGame, apFloors = !!(ap && ap.busy && ap.cfg?.floorUpgrades !== false);
      const waits = [];
      for (const { r, n, design, label } of want) {
        const obj = cp._floorObj(design);
        if (!obj) {
          waits.push("floors: no " + label + " design in the core");
          continue;
        }
        if (n > 0 && apFloors) {
          waits.push("floors: Autopilot applies the " + r.name + " floor upgrade while it runs live");
          continue;
        }
        if (n > 0) {
          const bom = pieceBom(v, obj);
          if (!bom) {
            waits.push("floors: " + r.name + ": the catalog has no floor pieces, parts for its " + n + " Workshop(s) cannot be checked");
            continue;
          }
          const cur = Object.fromEntries((v.bld(e.id.ws).default_kit ?? []).map((i) => [i.item, i.amount]));
          const st = v.st.stock?.[REGION2] ?? {}, items = v.st.items ?? {}, res = ctx.reserveItems ?? {};
          const lack = Object.entries(bom).map(([i, a]) => [i, Math.max(0, a - (cur[i] ?? 0)) * n - Math.max(0, (st[i] ?? items[i] ?? 0) - (res[i] ?? 0))]).filter(([, d]) => d > 0);
          if (lack.length) {
            waits.push("floors: " + r.name + " (" + n + " Workshops) waits for parts: " + lack.map(([i, d]) => Math.ceil(d) + " more " + (v.C.items[i]?.name ?? "item " + i)).join(", "));
            continue;
          }
        }
        const f = cp._floorAction(ctx, "buildout", "floors", r, obj, "floors: the server did not apply the last floor", { id: "floor:" + r.id, text: "apply the " + label + " to " + r.name + (n > 0 ? " (" + n + " Workshops pay the added parts)" : "") });
        if (f.action)
          return f;
        waits.push(f.wait);
      }
      return { wait: [...new Set(waits)].join("; ") };
    }
    function noteBlocked(v, ctx, e, sw) {
      const m = ctx.mem?.("buildout");
      if (!m)
        return;
      const blocked = !sw?.action && !!sw?.wait && valueMode(v, ctx, e), since = m.get().ftBlockedSince ?? null;
      if (blocked && since == null)
        m.set({ ftBlockedSince: ctx.now ?? Date.now() });
      else if (!blocked && since != null)
        m.set({ ftBlockedSince: null });
    }
    function filled(ctx, gid, a) {
      if (gid == null || !ctx.mem)
        return a;
      const st = a.steps[a.steps.length - 1], u = st.until;
      st.until = (x) => {
        const ok = u(x);
        if (ok) {
          const m = ctx.mem("buildout");
          m.set({ filled: [...(m.get().filled ?? []).filter((id) => id !== gid), gid].slice(-20) });
        }
        return ok;
      };
      return a;
    }
    function switchStep(v, ctx, e, tg) {
      const keep = cfg.keepFrameTimber;
      const fts = movableFt(ctx, e);
      const spare = e.sum(fts) - keep;
      if (spare <= 0)
        return null;
      const al = allocOf(v, ctx, e), split = al ? null : tg?.split ?? furnitureSplit(ctx.retailBoard, 0, v.C);
      const cur = al ? e.furnRun : e.furnNow, furnTotal = FURN.reduce((a, [k]) => a + cur[k], 0);
      const cap = typeof ctx.retailCap === "number" ? Math.max(0, Math.floor(ctx.retailCap)) : Infinity;
      const n = Math.min(furnTotal + spare, cap);
      if (n <= furnTotal)
        return { wait: "switch: furniture at the retail cap (" + cap + "), spare Frame Timber stays" };
      const val = !al && valueMode(v, ctx, e) ? furnValue(v, ctx, e) : null;
      const want = al ? al.byKey : failKeep(ctx, val ? Object.fromEntries(FURN.map(([k]) => [k, Infinity])) : split.alloc(n));
      const net = al ? FURN.reduce((a, [k]) => a + want[k] - cur[k], 0) : Infinity;
      const noFloorAll = FURN.filter(([k]) => floorMissing(e, e.R[k])).map(([k]) => e.R[k].name);
      const surplus = al && !ctx.retailFail && !noFloorAll.length ? spare - Math.max(0, net) : 0, pk = fts[0], park = Math.min(surplus, pk.count - (fts.length === 1 ? keep : 0));
      if (al && holdFor(ctx, "park", park > 0)) {
        const c0 = pk.count;
        return {
          action: track(v, ctx, e.id.ws, {
            id: "bo:park:" + pk.id + ":" + c0,
            text: "switch: park " + park + " spare Frame Timber Workshop(s) of group " + pk.id + " in the pool (the plan has no Planks for them: " + al.detail + ")",
            steps: [{ msg: { type: "UnassignBuildings", group: pk.id, amount: park }, until: (x) => (groupById(x, pk.id)?.count ?? 0) <= c0 - park }]
          })
        };
      }
      const gaps = FURN.map(([k]) => ({ k, gap: Math.min(want[k] - cur[k], n - furnTotal, net) })).filter((x) => x.gap > 0).sort((a, b) => (val ? val[b.k] - val[a.k] : 0) || b.gap - a.gap);
      if (!gaps.length)
        return al && noFloorAll.length && !cfg.applyFurnitureFloor ? { wait: "switch: manual: apply the v1 floor for " + noFloorAll.join(", ") + " (furniture Workshops wait for it)" } : null;
      const headroom = planksRoom(v, ctx, e), ftUse = al && fts[0].paused ? 0 : e.wsPlanksH(e.R.ft);
      const why = al ? "allocator: " + al.binding : val ? "best $ per Workshop-hour" : split.source;
      const fits = (k) => {
        const d = e.wsPlanksH(e.R[k]) - ftUse;
        return d <= 0 ? Infinity : Math.floor((headroom + 0.000000001) / d);
      };
      const noFloor = gaps.filter((x) => floorMissing(e, e.R[x.k]));
      const pickGap = gaps.find((x) => fits(x.k) > 0 && !floorMissing(e, e.R[x.k]));
      if (!pickGap && noFloor.length)
        return { wait: "switch: manual: apply the v1 floor for " + noFloor.map((x) => e.R[x.k].name).join(", ") + " (furniture Workshops wait for it)" };
      if (!pickGap)
        return { wait: "switch: planks " + Math.round(e.planksSupply) + "/h made, " + Math.round(e.planksDemand) + "/h used: more Sawmills before more furniture" };
      const { k } = pickGap, r = e.R[k], gap = Math.min(pickGap.gap, fits(k));
      const room = Math.min(gap, spare);
      const whole = fts.filter((g) => g.count <= room).sort((a, b) => b.count - a.count)[0];
      const kit = (cnt) => short(v, e.kitOf(e.id.ws, r).filter((x) => !(v.bld(e.id.ws).build_items ?? []).includes(x)), cnt);
      if (whole) {
        const lack = kit(whole.count);
        if (lack.length)
          return { wait: "switch: kit short for " + whole.count + " x " + r.name + ": " + lack.join(", ") };
        return { action: filled(ctx, whole.id, recipeAction(v, whole, r, "switch spare Frame Timber to furniture (" + why + ")")) };
      }
      const g = fts[0], home = homeGroup(e, e.id.ws, r);
      let take = Math.min(room, g.count - (fts.length === 1 ? keep : 0));
      if (take <= 0)
        return null;
      const perB = v.bld(e.id.ws).draws?.power ?? 0, adds = perB > 0 && home?.work?.length > 0 && !(g.work?.length > 0);
      if (adds) {
        const pw = powerFor(v, ctx, take * perB);
        take = Math.min(take, Math.floor(pw / perB + 0.000000001));
        if (take <= 0)
          return { wait: "switch: waits for power (" + Math.max(0, Math.floor(pw)) + " MW free for " + perB + " MW a Workshop; asked Auto utilities)" };
      }
      const lack = kit(take);
      if (lack.length)
        return { wait: "switch: kit short for " + take + " x " + r.name + ": " + lack.join(", ") };
      const c0 = g.count;
      const ids = new Set(v.groups.map((x) => x.id));
      const place = home ? { msg: { type: "AssignBuildings", group: home.id, amount: take }, until: ((h0) => (x) => (groupById(x, home.id)?.count ?? 0) >= h0 + take)(home.count) } : { msg: { type: "CreateGroup", building: e.id.ws, amount: take, name: r.name, region: REGION2 }, until: (x) => x.groups.some((y) => !ids.has(y.id) && y.building === e.id.ws && y.count >= take) };
      return {
        action: filled(ctx, home?.id, track(v, ctx, e.id.ws, {
          id: "bo:split:" + g.id,
          text: "switch spare Frame Timber to furniture (" + why + "): move " + take + " Workshop(s) from group " + g.id + " to " + r.name + (home ? " (group " + home.id + ")" : " (new group)"),
          steps: [{ msg: { type: "UnassignBuildings", group: g.id, amount: take }, until: (x) => (groupById(x, g.id)?.count ?? 0) <= c0 - take }, place]
        }))
      };
    }
    function rebalanceStep(v, ctx, e) {
      const al = allocOf(v, ctx, e), gaps = ctx.retailFail || !al && valueMode(v, ctx, e) ? null : furnGaps(v, ctx, e);
      if (!gaps)
        return null;
      const keys = FURN.map(([k]) => k).filter((k) => gaps[k]);
      if (!keys.some((k) => gaps[k] > 0) || !keys.some((k) => gaps[k] < 0))
        return null;
      const seen = ctx.mem?.("buildout")?.get?.()?.rebal ?? {}, now = ctx.now ?? Date.now(), holdMs = Math.max(0, cfg.rebalanceHours) * HOUR;
      const ready = (k) => seen[k]?.dir === (gaps[k] > 0 ? "under" : "over") && now - seen[k].at >= holdMs;
      const line = keys.map((k) => e.R[k].name + " " + (gaps[k] > 0 ? "+" : "") + gaps[k]).join(", ");
      const under = keys.filter((k) => gaps[k] > 0 && ready(k)).sort((a, b) => gaps[b] - gaps[a]);
      const over = keys.filter((k) => gaps[k] < 0 && ready(k)).sort((a, b) => gaps[a] - gaps[b]);
      if (!under.length || !over.length)
        return { wait: "rebalance: " + line + " (moves once held " + cfg.rebalanceHours + " h)" };
      const headroom = planksRoom(v, ctx, e), why = [];
      for (const to of under) {
        const r = e.R[to];
        if (floorMissing(e, r)) {
          why.push(r.name + " has no floor");
          continue;
        }
        const lack = short(v, e.kitOf(e.id.ws, r).filter((x) => !(v.bld(e.id.ws).build_items ?? []).includes(x)));
        if (lack.length) {
          why.push(r.name + " kit short: " + lack.join(", "));
          continue;
        }
        for (const from of over) {
          if (e.wsPlanksH(r) - e.wsPlanksH(e.R[from]) > headroom + 0.000000001) {
            why.push("planks cannot feed " + e.R[from].name + " -> " + r.name);
            continue;
          }
          const g = e.groupsOf(e.id.ws, e.R[from]).filter((x) => x.count > 0 && !x.paused).sort((a, b) => modCount(a) - modCount(b) || b.count - a.count)[0];
          if (!g)
            continue;
          const c0 = g.count, home = homeGroup(e, e.id.ws, r), ids = new Set(v.groups.map((x) => x.id));
          const place = home ? { msg: { type: "AssignBuildings", group: home.id, amount: 1 }, until: ((h0) => (x) => (groupById(x, home.id)?.count ?? 0) >= h0 + 1)(home.count) } : { msg: { type: "CreateGroup", building: e.id.ws, amount: 1, name: r.name, region: REGION2 }, until: (x) => x.groups.some((y) => !ids.has(y.id) && y.building === e.id.ws) };
          return {
            action: track(v, ctx, e.id.ws, {
              id: "bo:rebal:" + g.id,
              text: "rebalance furniture to the " + (al ? "allocator plan" : "board") + " (" + line + "): move 1 Workshop from group " + g.id + " (" + e.R[from].name + ") to " + r.name + (home ? " (group " + home.id + ")" : " (new group)"),
              steps: [{ msg: { type: "UnassignBuildings", group: g.id, amount: 1 }, until: (x) => (groupById(x, g.id)?.count ?? 0) <= c0 - 1 }, place]
            })
          };
        }
      }
      return { wait: "rebalance: " + line + " waits: " + why.join("; ") };
    }
    function noteRebal(v, ctx, e) {
      const m = ctx.mem?.("buildout"), gaps = m ? furnGaps(v, ctx, e) : null;
      if (!gaps)
        return;
      const old = m.get().rebal ?? {}, rebal = {};
      for (const [k, g] of Object.entries(gaps))
        if (g) {
          const dir = g > 0 ? "under" : "over";
          rebal[k] = old[k]?.dir === dir ? old[k] : { dir, at: ctx.now };
        }
      if (JSON.stringify(rebal) !== JSON.stringify(old))
        m.set({ rebal });
    }
    function stepBackStep(v, ctx, e) {
      const al = allocOf(v, ctx, e);
      if (!al || ctx.retailFail)
        return null;
      const gap = (k) => al.byKey[k] - e.furnRun[k];
      const excess = -FURN.reduce((a, [k]) => a + gap(k), 0);
      if (!holdFor(ctx, "stepback", excess > 0))
        return excess > 0 ? { wait: "step back: " + excess + " furniture Workshop(s) over the plan, moves once that holds " + cfg.planHoldMin + " min" } : null;
      const over = new Set(FURN.filter(([k]) => gap(k) < 0).map(([k]) => e.R[k].id));
      const src = v.groups.filter((g) => g.building === e.id.ws && g.count > 0 && !g.paused && over.has(g.recipe));
      const recent = [...ctx.mem?.("buildout")?.get?.()?.filled ?? []].reverse();
      const g = recent.map((id) => src.find((x) => x.id === id)).find(Boolean) ?? [...src].sort((a, b) => modCount(a) - modCount(b) || a.count - b.count)[0];
      const line = "step back: " + excess + " furniture Workshop(s) over the plan (" + al.detail + ")";
      if (!g)
        return { wait: line + ", all in paused groups (left alone)" };
      const c0 = g.count;
      return {
        action: track(v, ctx, e.id.ws, {
          id: "bo:stepback:" + g.id + ":" + c0,
          text: line + ": 1 Workshop from group " + g.id + " (" + v.C.recipes[g.recipe].name + ") to the pool, parked until the plan has a gap",
          steps: [{ msg: { type: "UnassignBuildings", group: g.id, amount: 1 }, until: (x) => (groupById(x, g.id)?.count ?? 0) <= c0 - 1 }]
        })
      };
    }
    function waveState(v, ctx, e) {
      const m = ctx.mem?.("buildout")?.get?.() ?? {};
      const base = m.base ?? cottonFarms(v, e), waves = Math.max(1, cfg.conversionWaves);
      const size = Math.ceil(base / waves);
      return { base, waves, size, wave: m.wave ?? 0, at: m.at ?? null, farms: cottonFarms(v, e), targetAfter: (k) => Math.max(0, base - (k + 1) * size) };
    }
    function blocksRunning(v, ctx, e) {
      const ftHeld = new Set(ctx.mem?.("buildout")?.get?.()?.ftMine ?? []);
      for (const bn of ENGINE) {
        const b = v.idB(bn);
        if (poolTake(v, ctx, e, bn) > 0 && !(bn === "Workshop" && allocOf(v, ctx, e)))
          return v.bld(b).name + " in the pool";
        const g = v.groups.find((x) => x.building === b && x.count > 0 && !ftHeld.has(x.id) && (x.paused || (x.equipped ?? x.count) < x.count));
        if (g)
          return "group " + g.id + " (" + (g.name ?? v.bld(b).name) + ") " + (g.paused ? "paused" : "equipped " + g.equipped + "/" + g.count);
      }
      return null;
    }
    function waveGate(v, ctx, e, rule, stage, n) {
      const freed = n * (v.bld(e.id.farm).acres || 1);
      const s = nextBuildStep({ ...v, freeAcres: v.freeAcres + freed }, { ...ctx, _boEngine: e, _boNoCash: true }, rule, stage);
      if (!s.pick)
        return { wait: "nothing can be built on the " + freed + " freed acres yet (" + s.wait + ")" };
      const bd = v.bld(s.b), blocks = Math.max(1, Math.floor(freed / (bd.acres || 1)));
      const ahead = Math.max(1, Math.min(blocks, cfg.waveCashAhead));
      const lack = short(v, e.kitOf(s.b, s.pick.r), ahead);
      if (lack.length)
        return { wait: "kit short for " + ahead + " x " + s.pick.label + ": " + lack.join(", ") };
      let cost = 0;
      for (let i = 0;i < ahead; i++)
        cost += core.planner.price(bd.cost, v.ownedAll(s.pick.bn), i);
      const bill = cp._billNeed(v, (bd.draws?.power ?? 0) * ahead), floor = ctx.floorCents ?? 0;
      if (v.money - cost < floor + bill)
        return { wait: "cash " + usd(v.money) + " < " + usd(cost + floor + bill) + " for " + ahead + " x " + s.pick.label + " + bill floor + money floor", need: cost + floor + bill };
      return { ok: true, need: cost + floor + bill };
    }
    function waveStep(v, ctx, e, tg, rule, stage) {
      const w = waveState(v, ctx, e);
      const status = "wave " + Math.min(w.wave, w.waves) + "/" + w.waves + ", " + w.farms + " cotton Farms";
      const ownFarms = e.ownPool(e.id.farm);
      if (ownFarms > 0 && !ctx.boCdBusy) {
        const p0 = v.pool[e.id.farm] ?? 0;
        return {
          status,
          action: {
            id: "bo:demolish",
            text: "Farm conversion: demolish " + ownFarms + " Farm(s) left in the pool",
            steps: [{ msg: { type: "DemolishBuilding", building: e.id.farm, amount: ownFarms, region: REGION2 }, until: (x) => (x.pool[e.id.farm] ?? 0) <= p0 - ownFarms }]
          }
        };
      }
      if (!w.farms)
        return { status: "conversion done (0 cotton Farms)" };
      if (w.wave >= w.waves)
        return { status, wait: "conversion: all " + w.waves + " waves done, " + w.farms + " Farms left" };
      if (ctx.retailOk === false)
        return { status, wait: "retail checkpoint failed: remaining Farms stay on Cotton" };
      const cot = v.idI("Cotton"), eater = v.groups.find((g) => g.count > 0 && (v.C.recipes[g.recipe]?.inputs ?? []).some((i) => i.item === cot));
      if (eater)
        return { status, wait: "conversion: group " + eater.id + " (" + (eater.name ?? v.C.recipes[eater.recipe].name) + ") eats Cotton: Farms stay" };
      if (ctx.boCdBusy)
        return { status, wait: "conversion: CD Farm is running" };
      if (!ctx.boMemOk || ctx.mem?.("buildout")?.get?.()?.base == null)
        return { status, wait: "conversion: wave memory not saved (browser storage), no wave" };
      if (w.wave > 0 && w.at != null && ctx.now - w.at < cfg.waveGapHours * HOUR)
        return { status, wait: "conversion: next wave in " + ((cfg.waveGapHours * HOUR - (ctx.now - w.at)) / 60000).toFixed(0) + " min" };
      if (w.wave > 0) {
        const busy = blocksRunning(v, ctx, e);
        if (busy)
          return { status, wait: "conversion: last wave not running yet: " + busy };
        const left = v.freeAcres - cfg.bufferAcres;
        const need = rule && (rule.need.camps || rule.need.sawmills || rule.need.workshops);
        if (need && left > cfg.waveSlackAcres)
          return { status, wait: "conversion: " + left + " acres of the last wave not built yet" };
      }
      const g = homeGroup(e, e.id.farm, e.R.cotton);
      const n = Math.min(g.count, w.farms - w.targetAfter(w.wave));
      if (n <= 0)
        return { status };
      const gate = waveGate(v, ctx, e, rule, stage, n);
      if (!gate.ok)
        return { status, wait: "conversion: wave " + (w.wave + 1) + " waits: " + gate.wait };
      const c0 = g.count, o0 = v.owned("Farm");
      return {
        status,
        action: {
          id: "bo:wave:" + w.wave,
          text: "Farm conversion wave " + (w.wave + 1) + "/" + w.waves + ": unassign and demolish " + n + " Farms",
          hold: true,
          steps: [
            { msg: { type: "UnassignBuildings", group: g.id, amount: n }, until: (x) => (groupById(x, g.id)?.count ?? 0) <= c0 - n },
            { msg: { type: "DemolishBuilding", building: e.id.farm, amount: n, region: REGION2 }, until: (x) => x.owned("Farm") <= o0 - n }
          ]
        }
      };
    }
    function convertStep(v, ctx, e, tg, rule, stage, start) {
      const m = ctx.mem?.("buildout"), mm = m?.get?.() ?? {}, cv = mm.conv ?? null;
      const mf = () => ctx.mem("buildout");
      const cb = e.id.camp, sb = e.id.saw, campA = v.bld(cb).acres || 1, sawA = v.bld(sb).acres || 1;
      const demolishing = (b) => (v.st.construction?.demolitions ?? []).filter((x) => x.building === b && (x.region ?? REGION2) === REGION2).reduce((a, x) => a + x.count, 0);
      if (cv) {
        const name = v.bld(cv.b).name, wantA = cv.camps * campA + cv.saws * sawA;
        if ((ctx.now ?? Date.now()) - (cv.at ?? 0) > HOUR) {
          m.set({ conv: null });
          return { status: "conversion dropped after 1 h (the build-out buys what is missing): " + cv.text };
        }
        const dq = demolishing(cv.b);
        if (dq > 0 && v.freeAcres < wantA)
          return { status: cv.text, wait: "conversion: " + dq + " " + name + " demolition(s) left before the chain is bought" };
        const pooled = Math.min(cv.n, Math.max(0, (v.pool[cv.b] ?? 0) - (cv.p0 ?? Infinity)));
        if (!cv.demolished && pooled > 0) {
          const p1 = v.pool[cv.b] ?? 0;
          return {
            status: cv.text,
            action: {
              id: "bo:convert:demolish:" + cv.b,
              text: "conversion: demolish the " + pooled + " " + name + " it left in the pool",
              hold: true,
              steps: [{ msg: { type: "DemolishBuilding", building: cv.b, amount: pooled, region: REGION2 }, until: (x) => {
                const ok = (x.pool[cv.b] ?? 0) <= p1 - pooled;
                if (ok) {
                  const h = mf();
                  h.set({ conv: { ...h.get().conv, demolished: true } });
                }
                return ok;
              } }]
            }
          };
        }
        const sent = cv.sent ?? {}, steps = [];
        const left = (sent[cb] ? 0 : cv.camps * campA) + (sent[sb] ? 0 : cv.saws * sawA), f = left > 0 ? Math.min(1, Math.max(0, v.freeAcres) / left) : 0;
        for (const [b, n, bn] of [[cb, cv.camps, "Lumber Camp"], [sb, cv.saws, "Sawmill"]]) {
          const k = Math.floor(n * f + 0.000000001);
          if (sent[b] || k <= 0)
            continue;
          const o0 = v.ownedAll(bn);
          let marked = false;
          steps.push({
            msg: { type: "BuyBuilding", building: b, amount: k, region: REGION2 },
            until: (x) => {
              const h = mf();
              if (!marked) {
                marked = true;
                const c = h.get().conv;
                if (c)
                  h.set({ conv: { ...c, sent: { ...c.sent ?? {}, [b]: true } } });
              }
              const ok = x.ownedAll(bn) >= o0 + k;
              if (ok) {
                const pm = { ...h.get().poolMine ?? {} };
                pm[b] = (pm[b] ?? 0) + k;
                h.set({ poolMine: pm });
              }
              return ok;
            }
          });
        }
        if (!steps.length) {
          m.set({ conv: null, convDone: (mm.convDone ?? 0) + 1 });
          return { status: "conversion done: " + cv.text };
        }
        return { status: cv.text, action: { id: "bo:convert:buy:" + cv.b, text: "conversion: buy " + steps.map((s) => s.msg.amount + " " + v.bld(s.msg.building).name).join(" + ") + " on the freed acres", hold: true, steps } };
      }
      const al = tg?.al;
      if (!start || !tg?.chain || !al?.bestWs || !al.valueAt || ctx.retailFail)
        return null;
      if (v.groups.some((g) => (g.building === cb || g.building === sb) && g.process != null))
        return { status: "no conversion: a Camp / Sawmill group runs a Lab process" };
      const cGap = Math.max(0, tg.chain.camps - e.camps), sGap = Math.max(0, tg.chain.sawmills - e.saws);
      const coming = core.planner.queued({ st: v.st, catalog: v.catalog, region: REGION2 }).demolishAcres;
      const free = Math.max(0, v.freeAcres + coming - cfg.bufferAcres), need = cGap * campA + sGap * sawA - free;
      if (!sGap || need <= 0)
        return al.burn && al.extra > 0 && tg.chain.sawmillsNoStock > e.saws ? { status: "no conversion while the Planks stock above the reserve feeds the Workshops (" + Math.round(v.has("Planks")) + " in stock, burned at +" + Math.round(al.extra) + "/h)" } : null;
      const acreCap = core.hq?.acreCap?.(v.st, 0, v.catalog) ?? ACRE_CAP2;
      if (v.acresOwned < Math.min(rule?.lastAcre ?? acreCap, acreCap))
        return null;
      if (!(ctx.deals ?? []).length)
        return { status: "no conversion: market rows not loaded (an output is only valued by its bid)" };
      const nb = nextBuildStep(v, { ...ctx, _boEngine: e, _boTargets: tg }, rule, stage);
      if (nb.pick || nb.saving)
        return null;
      const rt = chainRates(e), wpp = amt(e.R.planks.inputs, e.woodId) / (e.R.planks.outputs[0]?.amount || 1), bw = al.bestWs;
      const chainAcreH = bw.cents / ((v.bld(e.id.ws).acres || 2) + bw.planksH / rt.smPlanksH * sawA + bw.planksH * wpp / rt.campWoodH * campA);
      const used = new Set, C = v.C;
      for (const g of Object.values(v.st.groups ?? {}))
        if (g.count > 0)
          for (const i of (v.st.recipes?.[g.recipe] ?? C.recipes[g.recipe])?.inputs ?? [])
            used.add(i.item);
      for (const r of Object.values(e.R))
        for (const i of r?.inputs ?? [])
          used.add(i.item);
      for (const p of Object.values(v.N.pieces ?? {}))
        for (const x of p.materials ?? [])
          used.add(x.item);
      for (const bd of Object.values(C.buildings)) {
        for (const x of bd.build_items ?? [])
          used.add(x.item);
        if (v.unlocked(bd.name))
          for (const x of bd.default_kit ?? [])
            used.add(x.item);
      }
      for (const l of Object.values(v.st.layouts ?? {}))
        for (const x of l?.bom ?? [])
          used.add(x.item);
      for (const x of Object.values(v.st.mfg_research ?? {}))
        if (x?.product != null)
          used.add(x.product);
      for (const x of ctx.mods?.labRunner?.cfg?.list ?? [])
        used.add(x.product);
      for (const [n] of cp._cadence?.TARGETS ?? [])
        used.add(v.idI(n));
      for (const [i, k] of Object.entries(ctx.reserveItems ?? {}))
        if (k > 0)
          used.add(+i);
      const protect = new Set([].concat(cfg.convertProtect ?? []).map(String)), units = ctx.boFarmUnits ?? {};
      const skipB = new Set([cb, sb, e.id.ws, e.id.farm, v.idB("Retail Store"), v.idB("Manufacturing Lab")]);
      const lots = (item) => (ctx.deals ?? []).filter((d) => d.side === "Sell" && d.item === item && (d.region ?? REGION2) === REGION2 && d.amount > 0).map((d) => ({ price: d.price / d.amount, amount: d.amount }));
      const cands = [];
      for (const g of v.groups) {
        const r = v.st.recipes?.[g.process ?? g.recipe] ?? C.recipes[g.recipe], out = r?.outputs?.[0], it = C.items[out?.item];
        if (!(g.count > 0) || g.paused || !r || !out || !it || (r.inputs ?? []).length || skipB.has(g.building) || (units[g.building] ?? 0) > 0 || protect.has(String(g.id)) || g.name && protect.has(g.name))
          continue;
        if ((r.outputs ?? []).some((o) => used.has(o.item)) || it.intangible || GLOBAL_ITEMS.includes(it.name) || cp.ENGINE_ITEMS.includes(it.name) || demolishing(g.building) > 0)
          continue;
        const bid = core.planner.itemValues({ catalog: v.catalog, bids: { [out.item]: lots(out.item) }, stock: { [out.item]: v.st.stock?.[REGION2]?.[out.item] ?? 0 } })[out.item];
        if (!(bid > 0))
          continue;
        const perH = g.count * out.amount * P.runsH(r, v.st.layouts?.[g.process ?? g.recipe]?.fx?.rate ?? 1) * bid, acres = g.count * (v.bld(g.building).acres || 1);
        if (perH / acres < chainAcreH)
          cands.push({ g, r, item: it.name, perH, acreH: perH / acres });
      }
      cands.sort((a, b) => a.acreH - b.acreH);
      const why = [];
      const kitCents = (list) => list.reduce((a, x) => a + x.amount * (C.items[x.item]?.base_value ?? 0), 0);
      for (const c of cands) {
        const bA = v.bld(c.g.building).acres || 1, n = Math.min(c.g.count, Math.ceil(need / bA - 0.000000001)), A = n * bA + free;
        const s = Math.max(0, Math.min(sGap, Math.floor((e.woodSupply - e.woodDemand + A / campA * rt.campWoodH) / (e.woodPerSaw + sawA / campA * rt.campWoodH) + 0.000000001)));
        const k = Math.max(0, Math.min(Math.floor((A - s * sawA) / campA + 0.000000001), Math.ceil((e.woodDemand + s * e.woodPerSaw - e.woodSupply) / rt.campWoodH - 0.000000001)));
        if (!s)
          continue;
        let cost = k * kitCents(e.kitOf(cb, e.R.wood)) + s * kitCents(e.kitOf(sb, e.R.planks));
        for (let i = 0;i < k; i++)
          cost += core.planner.price(v.bld(cb).cost, v.ownedAll("Lumber Camp"), i);
        for (let i = 0;i < s; i++)
          cost += core.planner.price(v.bld(sb).cost, v.ownedAll("Sawmill"), i);
        const refund = n * Math.floor((v.bld(c.g.building).cost ?? 0) / 2), groupH = c.perH * n / c.g.count;
        const gain = (al.valueAt(s * rt.smPlanksH) - al.valueAt(0)) * 100 - groupH;
        const pb = gain > 0 ? (cost - refund) / gain : Infinity;
        const text = "Convert " + n + " " + v.bld(c.g.building).name + " (" + c.item + ", " + usd(groupH) + "/h) to " + k + " Lumber Camps + " + s + " Sawmills: +" + usd(Math.max(0, gain)) + "/h, payback " + (Number.isFinite(pb) ? pb.toFixed(1) : "never") + " h";
        if (pb > cfg.convertPaybackH) {
          why.push(text + " > " + cfg.convertPaybackH + " h");
          continue;
        }
        const lack = [...short(v, e.kitOf(cb, e.R.wood), k), ...short(v, [...e.kitOf(sb, e.R.planks), { item: e.woodId, amount: (e.saws + s) * cfg.woodRunsPerSawmill * amt(e.R.planks.inputs, e.woodId) / s }], s)];
        if (lack.length)
          return { status: text, wait: "conversion waits: kit / wood short: " + lack.join(", ") };
        const floor = ctx.floorCents ?? 0, bill = cp._billNeed(v, 0);
        if (v.money - cost < floor + bill)
          return { status: text, wait: "conversion waits: cash " + usd(v.money) + " < " + usd(cost + floor + bill) + " (chain + money floor + bills)" };
        if (!ctx.boMemOk || !m)
          return { status: text, wait: "conversion: memory not saved (browser storage), no demolition" };
        if (!cfg.convertConfirmed) {
          const key = c.g.id + ":" + n + ":" + k + ":" + s, o = mm.convOffer ?? {}, now = ctx.now ?? Date.now();
          if (ctx.live && (o.key !== key || now - (o.at ?? 0) >= HOUR)) {
            m.set({ convOffer: { key, at: now } });
            try {
              core.toast?.(text + " (Core plan, first conversion)", { kind: "info", action: { label: "Confirm", run: () => cp.importCfg({ convertConfirmed: true }) } });
            } catch (err) {
              console.error(err);
            }
          }
          return { status: text + ": waits for your Confirm", wait: "conversion offer: " + text + " -- Confirm on the toast, or corePlan.importCfg({ convertConfirmed: true })" };
        }
        const g = c.g, c0 = g.count, p0 = v.pool[g.building] ?? 0, conv = { g: g.id, b: g.building, n, p0, camps: k, saws: s, text, at: ctx.now ?? Date.now() };
        return {
          status: text,
          action: {
            id: "bo:convert:" + g.id + ":" + c0,
            text: "conversion: " + text + ": unassign and demolish " + n + " " + v.bld(g.building).name,
            hold: true,
            steps: [
              { msg: { type: "UnassignBuildings", group: g.id, amount: n }, until: (x) => {
                const ok = (groupById(x, g.id)?.count ?? 0) <= c0 - n;
                if (ok) {
                  const h = mf();
                  if (!h.get().conv)
                    h.set({ conv });
                }
                return ok;
              } },
              { msg: { type: "DemolishBuilding", building: g.building, amount: n, region: REGION2 }, until: (x) => {
                const ok = (x.pool[g.building] ?? 0) <= p0;
                if (ok) {
                  const h = mf();
                  h.set({ conv: { ...h.get().conv ?? conv, demolished: true } });
                }
                return ok;
              } }
            ]
          }
        };
      }
      return why.length ? { status: "no conversion: " + why.join("; ") } : null;
    }
    function nextBuildStep(v, ctx, rule, stage) {
      const e = ctx._boEngine ?? engine(v, ctx);
      if (e.missing)
        return { wait: "catalog lacks " + e.missing.join(", ") };
      if (!rule)
        return { wait: "land rule unavailable" };
      const tg = ctx._boTargets ?? targets(v, ctx, rule, e);
      const gap = { camp: tg.camps - e.camps, saw: tg.sawmills - e.saws };
      const nx = nextWorkshopRecipe(e, tg);
      const wsWhy = (r) => "Workshop (" + r.name + ")";
      let pick = null, held = [], planksHolds = 0, planksNeed = 0;
      if (tg.bench > e.benchNow) {
        const label = "Workshop (" + e.R.bench.name + ")", why = benchHeld(v, e, tg);
        if (why) {
          held.push(label + ": " + why);
          if (why.startsWith("planks ")) {
            planksHolds++;
            planksNeed = Math.max(planksNeed, e.planksDemand + e.benchPlanksH);
          }
        } else
          pick = { bn: "Workshop", r: e.R.bench, label };
      }
      if (!pick && nx && e.sum(movableFt(ctx, e)) > tg.ft)
        held.push("Workshop: switch the spare Frame Timber Workshops first");
      else if (!pick && nx && poolTake(v, ctx, e, "Workshop") > 0)
        held.push("Workshop: the " + poolTake(v, ctx, e, "Workshop") + " in the pool go first");
      else if (!pick && nx) {
        const extra = e.wsPlanksH(nx.r);
        const covered = e.planksSupply >= e.planksDemand + extra;
        if (floorMissing(e, nx.r))
          held.push(wsWhy(nx.r) + ": manual: apply the v1 floor for " + nx.r.name);
        else if (!covered) {
          held.push(wsWhy(nx.r) + ": planks " + Math.round(e.planksSupply) + "/h cannot feed " + Math.round(e.planksDemand + extra) + "/h");
          planksHolds++;
          planksNeed = Math.max(planksNeed, e.planksDemand + extra);
        } else
          pick = { bn: "Workshop", r: nx.r, label: wsWhy(nx.r) };
      }
      if (!pick && gap.saw > 0) {
        const woodShort = e.woodSupply < e.woodDemand + e.woodPerSaw;
        if (woodShort && gap.camp > 0)
          pick = { bn: "Lumber Camp", r: e.R.wood, label: "Lumber Camp (Wood " + Math.round(e.woodSupply) + "/h short of Sawmills)" };
        else
          pick = { bn: "Sawmill", r: e.R.planks, label: "Sawmill" };
      }
      if (!pick && gap.camp > 0)
        pick = { bn: "Lumber Camp", r: e.R.wood, label: "Lumber Camp" };
      if (!pick && held.length && planksHolds === held.length) {
        const m = core.coreMath.engineModel(v.C), cap = Math.min(tg.sawmills * m.smPlanksH, tg.camps * m.campWoodH / m.woodPerPlank);
        if (cap < planksNeed)
          return { closed: true, wait: held.join("; ") + " (the targets, " + tg.camps + " Camps / " + tg.sawmills + " Sawmills, make " + Math.round(cap) + "/h: closed)" };
      }
      if (!pick)
        return { wait: held.length ? held.join("; ") : "build-out at target (" + e.camps + " Camps, " + e.saws + " Sawmills, " + e.workshops + " Workshops)", done: !held.length };
      const b = v.idB(pick.bn), bd = v.bld(b);
      const why = "next " + pick.label;
      const acres = stage === "B" ? Math.max(0, bd.acres - Math.max(0, v.freeAcres - cfg.bufferAcres)) : Math.max(0, cfg.bufferAcres + bd.acres - v.freeAcres);
      let landCents = 0;
      if (acres > 0) {
        const acreCap = core.hq?.acreCap?.(v.st, 0, v.catalog) ?? ACRE_CAP2;
        if (stage === "B") {
          const last = cp._acrePriceCents(v.landBought + acres - 1), pb = (last / 100 + BLOCK_SHARE) / blockHourly(ctx, e);
          if (pb > cfg.landPaybackAB)
            return { closed: true, wait: why + ": acre #" + (v.acresOwned + acres) + " " + usd(last) + " + block " + usd(BLOCK_SHARE * 100) + " pays back in " + pb.toFixed(1) + " h > " + cfg.landPaybackAB + " h (Stage A-B rule closed)" };
          if (v.acresOwned + acres > acreCap)
            return { closed: true, wait: why + ": no free acre and Heartland is at its cap (" + acreCap + " acres)" };
        } else {
          if (stage !== "C" && stage !== "D")
            return { wait: why + ": no free acre (stage " + stage + " builds on free land only, " + v.freeAcres + " free, buffer " + cfg.bufferAcres + ")" };
          if (v.acresOwned + acres > Math.min(rule.lastAcre, acreCap))
            return { closed: true, wait: why + ": no free acre and the land rule closes at #" + Math.min(rule.lastAcre, acreCap) };
          const capC = acreCapCents(v), lastC = cp._acrePriceCents(v.landBought + acres - 1);
          if (lastC > capC)
            return { closed: true, wait: why + ": acre #" + (v.acresOwned + acres) + " " + usd(lastC) + " is dearer than a region acre (" + usd(capC) + ", cfg.heartlandLandCap)" };
        }
        for (let i = 0;i < acres; i++)
          landCents += cp._acrePriceCents(v.landBought + i);
      }
      const lack = short(v, e.kitOf(b, pick.r));
      if (lack.length)
        return { wait: why + ": kit short: " + lack.join(", ") };
      if (pick.bn === "Sawmill") {
        const need = (e.saws + 1) * cfg.woodRunsPerSawmill * amt(e.R.planks.inputs, e.woodId);
        if (v.has("Wood") < need)
          return { wait: why + ": wood gate: Wood " + Math.floor(v.has("Wood")) + " < " + need + " (Sawmills x " + cfg.woodRunsPerSawmill + " runs)" };
      }
      const price = core.planner.price(bd.cost, v.ownedAll(pick.bn), 0), cost = price + landCents;
      const mw = bd.draws?.power ?? 0, bill = cp._billNeed(v, mw), floor = ctx.floorCents ?? 0;
      if (ctx._boNoCash)
        return { pick, b, acres, cost, landCents, price, why };
      if (v.money - cost < bill)
        return { saving: pick.label, wait: why + ": bill floor: cash " + usd(v.money) + " - " + usd(cost) + " < " + usd(bill) + " (" + mw + " new MW x $20 + 2 h of bills)" };
      if (v.money - cost < floor + bill)
        return { saving: pick.label, wait: why + ": money floor: needs " + usd(floor + bill + cost - v.money) + " more above the floor " + usd(floor) };
      if (pick.bn === "Workshop" && homeGroup(e, b, pick.r)?.work?.length && mw > 0 && powerFor(v, ctx, mw) < mw)
        return { wait: why + ": waits for " + mw + " MW free power (asked Auto utilities)" };
      return { pick, b, acres, cost, landCents, price, why };
    }
    function buyAction(v, e, s) {
      const { b, pick, acres } = s;
      const g = homeGroup(e, b, pick.r), steps = cp._buySteps(v, b, acres, g, pick.r.name);
      const text = "build-out: buy " + (acres ? acres + " acre(s) #" + (v.acresOwned + 1) + " " + usd(s.landCents) + " + " : "") + pick.label + " " + usd(s.price) + (g ? " into group " + g.id : " (new group)");
      return { id: "bo:buy:" + pick.bn + ":" + v.owned(pick.bn), text, steps, hold: true };
    }
    return {
      track,
      tidy,
      kilnStep,
      ftStep,
      floorStep,
      noteBlocked,
      switchStep,
      rebalanceStep,
      noteRebal,
      stepBackStep,
      waveState,
      waveGate,
      waveStep,
      convertStep,
      nextBuildStep,
      buyAction
    };
  }

  // src/core-plan/directors/buildout/index.js
  function registerBuildoutDirector(cp, core) {
    const { cfg, _usd: usd } = cp;
    const P = createBuildoutPlan(cp, core, cfg);
    P.runsH = (r, rate) => r ? rate * 3600 / (r.ticks / 2) : 0;
    const A = createBuildoutActions(cp, core, cfg, P);
    const { FURN, DEFAULTS, T, conversionStage, allocOf, engine, targets, benchHeld, cottonFarms } = P;
    const {
      tidy,
      kilnStep,
      ftStep,
      floorStep,
      noteBlocked,
      switchStep,
      rebalanceStep,
      noteRebal,
      stepBackStep,
      waveState,
      waveGate,
      waveStep,
      convertStep,
      nextBuildStep,
      buyAction,
      track
    } = A;
    const dir = {
      name: "buildout",
      order: 40,
      defaults: DEFAULTS,
      furnitureSplit: P.furnitureSplit,
      nextBuildStep,
      convertStep: (v, ctx, rule, stage) => {
        const e = engine(v, ctx);
        return convertStep(v, ctx, e, targets(v, ctx, rule, e), rule, stage, true);
      },
      alloc: (v, ctx) => allocOf(v, ctx),
      stepBackStep: (v, ctx) => stepBackStep(v, ctx, engine(v, ctx)),
      targets: (v, ctx, rule) => targets(v, ctx, rule, engine(v, ctx)),
      benchHeld: (v, ctx, rule) => {
        const e = engine(v, ctx);
        return benchHeld(v, e, targets(v, ctx, rule, e));
      },
      rebalanceStep: (v, ctx) => rebalanceStep(v, ctx, engine(v, ctx)),
      waveState: (v, ctx) => waveState(v, ctx, engine(v, ctx)),
      allocate,
      waveStep: (v, ctx, rule, stage) => waveStep(v, ctx, engine(v, ctx), null, rule, stage),
      wfKeep: (v, ctx) => P.wfKeep(v, ctx ?? {}),
      waveGate: (v, ctx, rule, stage, n) => waveGate(v, ctx, engine(v, ctx), rule, stage, n),
      buyAction: (v, ctx, s) => buyAction(v, engine(v, ctx), s),
      pendingInvest(v, ctx, rule, stage) {
        if (!rule || stage !== "B" && stage !== "C" && stage !== "D")
          return [];
        const nb = nextBuildStep(v, ctx, rule, stage);
        return nb.done || nb.closed ? [] : [{ what: "build-out (" + (nb.pick?.label ?? nb.wait) + ")", paybackH: null }];
      },
      context(v, ctx) {
        const cd = ctx.mods?.cdFarm;
        let units = {};
        try {
          units = cd?.farmUnits ?? {};
        } catch {}
        ctx.boFarmUnits = units;
        ctx.boCdBusy = !!(cd && (cd.running || cd.active));
        if (!ctx.mem)
          return;
        const m = ctx.mem("buildout");
        m.set({ chk: ctx.now });
        ctx.boMemOk = ctx.mem("buildout").get().chk === ctx.now;
        const gm = m.get().groupsMine ?? [], gm2 = gm.filter((id) => v.groups.some((g) => g.id === id));
        if (gm2.length !== gm.length)
          m.set({ groupsMine: gm2 });
        const pm = m.get().poolMine ?? {}, pm2 = Object.fromEntries(Object.entries(pm).map(([b, n]) => [b, Math.min(n, v.pool[b] ?? 0)]));
        if (Object.entries(pm).some(([b, n]) => pm2[b] !== n))
          m.set({ poolMine: pm2 });
        const kilnId = v.idB("Kiln");
        const mine = m.get().kilnMine ?? [];
        const resumed = mine.filter((id) => {
          const g = v.groups.find((x) => x.id === id);
          return !g || g.building !== kilnId || !g.paused;
        });
        if (resumed.length)
          m.set({ kilnMine: mine.filter((id) => !resumed.includes(id)), kilnUser: [...new Set([...m.get().kilnUser ?? [], ...resumed])] });
        const ftR = v.idR(T.recipes.ft), ftMine = m.get().ftMine ?? [], ftKeep = [], ftUser = [];
        for (const id of ftMine) {
          const g = v.groups.find((x) => x.id === id);
          if (g && g.count > 0 && g.paused)
            ftKeep.push(id);
          else if (g && g.recipe === ftR)
            ftUser.push(id);
        }
        if (ftKeep.length !== ftMine.length)
          m.set({ ftMine: ftKeep, ...ftUser.length ? { ftUser: [...new Set([...m.get().ftUser ?? [], ...ftUser])] } : {} });
        const e = engine(v, ctx);
        if (e.missing)
          return;
        if (!conversionStage(v))
          return;
        const farms = cottonFarms(v, e);
        if (m.get().base == null) {
          if (farms > 0)
            m.set({ base: farms, wave: 0, at: null });
          return;
        }
        const w = waveState(v, ctx, e);
        let k = w.wave;
        while (k < w.waves && farms <= w.targetAfter(k))
          k++;
        if (k > w.wave)
          m.set({ wave: k, at: ctx.now });
      },
      decide(v, ctx, out) {
        const stage = out.stage;
        if (stage !== "B" && stage !== "C" && stage !== "D")
          return { wait: "waits for stage B (now " + (stage ?? "-") + ")" };
        const e = engine(v, ctx);
        if (e.missing)
          return { wait: "off: catalog lacks " + e.missing.join(", ") };
        const rule = out.rule;
        const tg = rule ? targets(v, ctx, rule, e) : null;
        noteRebal(v, ctx, e);
        const al = allocOf(v, ctx, e);
        const readout = {
          camps: e.camps + "/" + (tg?.camps ?? "?"),
          sawmills: e.saws + "/" + (tg?.sawmills ?? "?"),
          workshops: e.workshops + "/" + (tg?.workshops ?? "?"),
          furniture: tg ? FURN.map(([k, n]) => n + " " + e.furnNow[k] + "/" + tg.furn[k]).join(", ") + ", Frame Timber " + e.ftNow + "/" + tg.ft + " (" + tg.source + ")" : null,
          plan: al ? usd(al.dollarsPerHour * 100) + "/h planned (" + al.detail + ")" + (al.burn ? ", burning Planks stock above " + Math.round(al.reserve) + " at +" + Math.round(al.extra) + "/h" : "") : null,
          planks: Math.round(e.planksSupply) + "/h made, " + Math.round(e.planksDemand) + "/h used"
        };
        const never = ctx.ap?.neverSell;
        if (never && ["Wood", "Planks", "Bookshelf", "Table", "Chair"].some((n) => !never.includes(v.idI(n))))
          readout.selling = "hand-off pending: Autopilot may still sell Wood, Planks or furniture";
        const waits = [];
        const done = (action, extra) => ({ action, readout: { ...readout, ...extra, next: action.text } });
        const t1 = tidy(v, ctx, e, tg);
        if (t1)
          return done(t1);
        const cv0 = convertStep(v, ctx, e, tg, rule, stage, false);
        if (cv0)
          readout.convert = cv0.status;
        if (cv0?.action)
          return done(cv0.action);
        if (cv0?.wait)
          waits.push(cv0.wait);
        const k = kilnStep(v, ctx, e);
        readout.kiln = k.wait ?? k.action?.text;
        if (k.action)
          return done(k.action);
        const fs = ftStep(v, ctx, e);
        readout.frames = fs.wait ?? fs.action?.text;
        if (fs.action)
          return done(fs.action);
        const fl = floorStep(v, ctx, e, tg);
        if (fl?.action)
          return done(fl.action);
        if (fl?.wait)
          waits.push(fl.wait);
        const sb = stepBackStep(v, ctx, e);
        if (sb?.action)
          return done(sb.action);
        if (sb?.wait)
          waits.push(sb.wait);
        const sw = switchStep(v, ctx, e, tg);
        noteBlocked(v, ctx, e, sw);
        if (sw?.action)
          return done(sw.action);
        if (sw?.wait)
          waits.push(sw.wait);
        const rb = rebalanceStep(v, ctx, e);
        if (rb?.action)
          return done(rb.action);
        if (rb?.wait)
          waits.push(rb.wait);
        const cv = cv0 ? null : convertStep(v, ctx, e, tg, rule, stage, true);
        if (cv)
          readout.convert = cv.status;
        if (cv?.action)
          return done(cv.action);
        if (cv?.wait)
          waits.push(cv.wait);
        if (conversionStage(v)) {
          const ws = waveStep(v, ctx, e, tg, rule, stage);
          readout.waves = ws.status;
          if (ws.action)
            return done(ws.action);
          if (ws.wait)
            waits.push(ws.wait);
        } else
          readout.waves = "Stage C: " + cottonFarms(v, e) + " cotton Farms to convert";
        const nb = cv0 ? { wait: "waits for the land conversion" } : nextBuildStep(v, { ...ctx, _boEngine: e, _boTargets: tg ?? undefined }, rule, stage);
        if (nb.pick)
          return done(track(v, ctx, nb.b, buyAction(v, e, nb)));
        waits.push("build-out: " + nb.wait);
        readout.next = waits[waits.length - 1];
        return { wait: waits.join(" | "), readout };
      },
      duties: () => [
        { duty: "Stage C-D land, engine build-out, Farm conversion", owner: "Core plan", done: true },
        { duty: "spare Frame Timber Workshops to furniture, Kiln Glass / Concrete gate, Wooden Frame gate", owner: "Core plan", done: true },
        { duty: "land conversion: confirm the first one (the toast, or corePlan.importCfg({ convertConfirmed: true })); protect groups with cfg.convertProtect", owner: "you", done: !!cfg.convertConfirmed }
      ]
    };
    cp.addDirector(dir);
    cp._buildout = dir;
  }

  // src/core-plan/directors/retail/facts.js
  var REGION3 = 0;
  var TPS = 2;
  var TICKS_H = 3600 * TPS;
  var RATES = { power: 1000, water: 400, bandwidth: 1500 };
  var Q0 = 0.95;
  var usd3 = (c) => "$" + (c / 100).toLocaleString("en-US", { maximumFractionDigits: 0 });
  var pct = (x) => (x * 100).toFixed(0) + "%";
  var num2 = (x) => typeof x === "number" && Number.isFinite(x);
  var sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
  var qOf = (st, id, r = REGION3) => {
    const u = st.stock?.[r]?.[id] ?? 0;
    return u > 0 ? (st.quality_points?.[r]?.[id] ?? 0) / u / 100 : 0;
  };
  var qf = (st, id, r = REGION3) => {
    const q = qOf(st, id, r);
    return Q0 + 0.19 * q / (q + 10);
  };
  function createRetailFacts(cp, core) {
    const PD = core.plans.current().core.directors.retail, T = PD.tables;
    const MAX_SHELVES = core.plans.current().core.maxShelves;
    const RECIPE = T.goods;
    const { store: STORE, groupName: GROUP_NAME } = T, WORKSHOP = "Workshop", { ftRecipe: FT, ftGroup: FT_GROUP } = T;
    const cfg = () => cp.cfg;
    function checkBoard(board, ids, reg = REGION3) {
      if (!board || typeof board !== "object")
        return "no board from engine.retailJson()";
      const rows = board.shelves?.[reg] ?? board.shelves?.[String(reg)];
      if (!board.shelves || typeof board.shelves !== "object")
        return 'board has no "shelves"';
      if (!rows || typeof rows !== "object")
        return "board has no region " + reg + ' under "shelves"';
      for (const [n, id] of Object.entries(ids)) {
        const r = rows[id];
        if (!r)
          return "no shelf row for " + n + " (item " + id + ")";
        const miss = ["appetite", "price"].filter((k) => !num2(r[k]));
        if (miss.length)
          return n + " row lacks " + miss.join(", ");
      }
      return null;
    }
    function shareOf(board, mine, corpId, reg = REGION3) {
      const all = board.ratings;
      if (all == null || typeof all === "object" && !Object.keys(all).length)
        return 1;
      const rows = all[reg] ?? all[String(reg)];
      if (rows == null)
        return Object.values(all).every((x) => x && typeof x === "object") ? 1 : null;
      if (typeof rows !== "object" || !Object.values(rows).every(num2))
        return null;
      const me = 1000 + (mine ?? 0);
      const others = Object.entries(rows).filter(([k]) => String(k) !== String(corpId)).reduce((a, [, r]) => a + 1000 + r, 0);
      return me / (me + others);
    }
    function ratingOf(st, reg = REGION3) {
      const r = st.retail_ratings?.[reg] ?? st.retail_ratings?.[String(reg)];
      if (r == null)
        return 0;
      if (num2(r))
        return r;
      if (r && typeof r === "object") {
        const x = r[st.ssi?.corp_id];
        return num2(x) ? x : null;
      }
      return null;
    }
    function goodsOf(v, board) {
      const reg = v.region ?? REGION3;
      const rows = board?.shelves?.[reg] ?? board?.shelves?.[String(reg)];
      const out = {};
      if (rows && typeof rows === "object")
        for (const id of Object.keys(rows)) {
          const n = v.C.items[id]?.name;
          if (!n || cp.ENGINE_ITEMS.includes(n) && !RECIPE[n])
            continue;
          const rs = Object.values(v.C.recipes).filter((r) => r.outputs?.[0]?.item === +id && v.unlocked(v.bld(r.building).name));
          const r = rs.find((x) => x.name === RECIPE[n]) ?? rs[0];
          if (r)
            out[n] = r.name;
        }
      return Object.keys(out).length ? out : RECIPE;
    }
    function demandEvent(we, tick) {
      if (!we?.raw)
        return null;
      let j = null;
      try {
        j = typeof we.raw === "string" ? JSON.parse(we.raw) : we.raw;
      } catch {
        return /demand/i.test(String(we.raw));
      }
      let hit = false;
      const walk = (o) => {
        if (hit || !o || typeof o !== "object")
          return;
        const end = o.ends_at ?? o.end_tick ?? o.until ?? o.expires_at;
        if (Object.values(o).some((x) => typeof x === "string" && /demand/i.test(x)) && !(typeof end === "number" && tick != null && end <= tick)) {
          hit = true;
          return;
        }
        Object.values(o).forEach(walk);
      };
      walk(j);
      return hit;
    }
    function output(v, recipeId) {
      const rc = v.C.recipes[recipeId];
      if (!rc)
        return { perTick: 0, runsPerB: null };
      const amt = (rc.outputs ?? [])[0]?.amount ?? 1;
      let perTick = 0, runs = 0, blds = 0;
      for (const g of v.groups) {
        if (g.recipe !== recipeId || g.paused || !(g.count > 0))
          continue;
        const w = (g.work ?? []).filter((x) => x.recipe === recipeId || g.process != null && x.recipe === g.process);
        if (w.length)
          for (const x of w) {
            perTick += x.runs * amt * (x.outputs_pct ?? 100) / 100 / rc.ticks;
            runs += x.runs;
            blds += x.buildings ?? g.count;
          }
        else
          perTick += g.count * cfg().retailRunsPerWave * amt / rc.ticks;
      }
      return { perTick, runsPerB: blds ? runs / blds : null, amt, ticks: rc.ticks };
    }
    const perBlockH = (o) => o.ticks ? (o.runsPerB ?? cfg().retailRunsPerWave) * o.amt * TICKS_H / o.ticks : 0;
    const demandH = (g, share, mult = 1) => g.appetite / 240 * (share ?? 0) * mult * TICKS_H;
    function shelfHours(g, share, mult = 1) {
      const drain = demandH(g, share, mult) - g.outTick * TICKS_H;
      return drain > 0 ? g.stock / drain : Infinity;
    }
    const qRank = (a, b) => Number(b.q >= 0.01) - Number(a.q >= 0.01);
    const pickOrder = (gs, qFirst = false, maxShelves = MAX_SHELVES) => [...gs].sort((a, b) => qFirst && qRank(a, b) || b.appetite * b.unit - a.appetite * a.unit).slice(0, maxShelves);
    const rivalOk = (f, g, shelf) => shelf.includes(g.id) ? !(g.stock < 1 && shelfHours(g, f.share, f.demandMult ?? 1) < Infinity) : shelfHours(g, f.share, f.demandMult ?? 1) >= cfg().rivalStockHours;
    function needOf(f, c) {
      f.need = f.chosen.filter((g) => g.made).map((g) => ({ g, need: Math.ceil(Math.min(f.demandH(g), g.outTick * TICKS_H) * c.stockHoursPerShelf) }));
    }
    function shelfPick(f, ctx, m) {
      if (!f.storeGroup || f.badBoard || !f.goods)
        return;
      const c = cfg(), shelf = f.storeGroup.assortment ?? [], now = ctx.now;
      const absent = { ...m.get().absentSince ?? {} };
      let changed = false;
      const keep = f.goods.filter((g) => {
        if (f.eligible(g)) {
          if (absent[g.id] != null) {
            delete absent[g.id];
            changed = true;
          }
          return true;
        }
        if (!shelf.includes(g.id)) {
          if (absent[g.id] != null) {
            delete absent[g.id];
            changed = true;
          }
          return false;
        }
        if (absent[g.id] == null) {
          absent[g.id] = now;
          changed = true;
        }
        return now - absent[g.id] < c.retailShelfDropMin * 60000;
      });
      if (changed)
        m.set({ absentSince: absent });
      f.keep = f.rival ? keep.filter((g) => rivalOk(f, g, shelf)) : keep;
      f.chosen = pickOrder(f.keep, f.rival, f.maxShelves ?? MAX_SHELVES);
      needOf(f, c);
    }
    function facts(v, ctx) {
      const c = cfg(), reg = v.region ?? REGION3;
      const storeB = v.idB(STORE);
      const ids = {}, miss = [], recipeOf = goodsOf(v, ctx.retailBoard);
      for (const [n, rn] of Object.entries(recipeOf)) {
        const i = v.idI(n), r = v.idR(rn);
        if (i == null || r == null)
          miss.push(i == null ? n : rn);
        else
          ids[n] = i;
      }
      if (storeB == null)
        miss.push(STORE);
      if (miss.length)
        return { err: "name not in the catalog: " + miss.join(", ") + " (director off until the names match)" };
      const badBoard = checkBoard(ctx.retailBoard, ids, reg);
      const storeGroup = v.groups.find((g) => g.building === storeB && g.count > 0) ?? null;
      const emptyGroup = storeGroup ? null : v.groups.find((g) => g.building === storeB) ?? null;
      const f = { storeB, ids, names: Object.keys(recipeOf), storeGroup, emptyGroup, pooled: v.pool[storeB] ?? 0, owned: v.owned(STORE), unlocked: v.unlocked(STORE), rating: ratingOf(v.st, reg), badBoard };
      if (badBoard)
        return f;
      const rows = ctx.retailBoard.shelves[reg] ?? ctx.retailBoard.shelves[String(reg)];
      f.share = shareOf(ctx.retailBoard, f.rating, v.st.ssi?.corp_id, reg);
      const plId = v.idI("Planks");
      f.goods = Object.keys(ids).map((n) => {
        const id = ids[n], rid = v.idR(recipeOf[n]), row = rows[id], base = v.C.items[id]?.base_value ?? 0, o = output(v, rid), rc = v.C.recipes[rid];
        return {
          name: n,
          id,
          rid,
          appetite: row.appetite,
          held: row.held,
          boardPrice: row.price,
          base,
          unit: Math.floor(base * row.price / 1e4 * qf(v.st, id, reg)),
          q: qOf(v.st, id, reg),
          stock: v.has(n),
          outTick: o.perTick,
          blockH: perBlockH(o),
          made: o.perTick > 0,
          assigned: v.groups.some((g) => g.recipe === rid && g.count > 0),
          ppu: (rc?.inputs ?? []).filter((x) => x.item === plId).reduce((a, x) => a + x.amount, 0) / (rc?.outputs?.[0]?.amount || 1)
        };
      });
      f.maxShelves = core.hq?.maxShelves?.(v.st, MAX_SHELVES, v.catalog) ?? MAX_SHELVES;
      f.demandMult = core.hq?.retailDemandMult?.(v.st, v.catalog) ?? 1;
      f.eligible = (g) => g.made || g.assigned || g.stock > 0;
      f.demandH = (g) => demandH(g, f.share, f.demandMult);
      f.rival = !!storeGroup && f.share < 1 && c.rivalStockHours > 0;
      const dShare = f.storeGroup ? f.share : shareOf(ctx.retailBoard, Math.max(f.rating ?? 0, c.retailRating ?? 0), v.st.ssi?.corp_id, reg);
      f.demandPlanksH = dShare == null ? null : pickOrder(f.goods.filter((g) => g.ppu > 0), false, f.maxShelves).reduce((a, g) => a + demandH(g, dShare, f.demandMult) * g.ppu, 0);
      f.chosen = pickOrder(f.goods.filter(f.eligible), false, f.maxShelves);
      needOf(f, c);
      return f;
    }
    function billsOf(st) {
      let t = (st.isp ?? 0) * RATES.bandwidth;
      const pm = core?.powerPriceMult?.() ?? 1;
      for (const o of Object.values(st.subscriptions ?? {}))
        for (const [k, l] of Object.entries(o ?? {}))
          t += (l ?? 0) * (RATES[k] ?? 0) * (k === "power" ? pm : 1);
      return t;
    }
    return {
      PD,
      MAX_SHELVES,
      STORE,
      GROUP_NAME,
      WORKSHOP,
      FT,
      FT_GROUP,
      cfg,
      checkBoard,
      shareOf,
      goodsOf,
      demandEvent,
      facts,
      demandH,
      shelfHours,
      qRank,
      rivalOk,
      needOf,
      shelfPick,
      billsOf
    };
  }

  // src/core-plan/directors/retail/board.js
  function createRetailBoard(cp, core, F) {
    const { MAX_SHELVES, STORE, GROUP_NAME, WORKSHOP, FT, FT_GROUP, cfg, demandEvent, facts, qRank, rivalOk, needOf, shelfPick, billsOf } = F;
    const P = core?.planner;
    function salesOver(samples, ids) {
      let sold = 0, model = 0;
      const by = {};
      for (const id of ids)
        by[id] = { sold: 0, model: 0, made: 0, ticks: 0 };
      for (let k = 1;k < samples.length; k++) {
        const a = samples[k - 1], b = samples[k], ticks = (b.t - a.t) / 1000 * TPS;
        for (const id of ids) {
          const ga = a.g[id], gb = b.g[id];
          if (!ga || !gb)
            continue;
          const made = ga.out * ticks;
          const s = Math.max(0, made - (gb.s - ga.s));
          const m = Math.min(ga.a / 240 * (a.share ?? 1) * ticks, made + Math.max(0, ga.s));
          by[id].sold += s;
          by[id].model += m;
          by[id].made += made;
          by[id].ticks += ticks;
          sold += s;
          model += m;
        }
      }
      return { sold, model, by };
    }
    function rowsOf(samples, mem, c, now, e1 = false, base = null, live = null, demandOn = false) {
      const s0 = samples[0], sN = samples[samples.length - 1], ids = Object.keys(s0?.g ?? {});
      const out = [];
      let worst = 0, worstName = "", grew = 0;
      for (const id of ids) {
        const a0 = base?.[id] ?? s0.g[id].a;
        for (const s of samples) {
          const d = a0 && s.g[id] ? 1 - s.g[id].a / a0 : 0;
          if (d > worst) {
            worst = d;
            worstName = s0.g[id].n;
          }
          if (-d > grew)
            grew = -d;
        }
      }
      const held0 = ids.reduce((a, id) => a + (s0.g[id].h ?? 0), 0), heldN = ids.reduce((a, id) => a + (sN.g[id]?.h ?? 0), 0);
      const steady = worst <= c.retailAppetiteTol / 100;
      out.push({ id: "appetite", ok: samples.length < 2 || !steady && demandOn ? null : steady, why: "max fall " + pct(worst) + (worstName ? " (" + worstName + ")" : "") + ", limit " + c.retailAppetiteTol + "%" + (grew > 0 ? ", demand grew " + pct(grew) : "") + (!steady && demandOn ? " (a demand world event runs: unknown)" : "") + "; held " + held0 + " -> " + heldN });
      const sv = salesOver(samples, ids);
      const per = ids.filter((id) => sv.by[id].model > 0).map((id) => ({ n: s0.g[id].n, ...sv.by[id], x: sv.by[id].sold / sv.by[id].model })).sort((a, b) => a.x - b.x);
      const w = per[0];
      out.push({
        id: "sales",
        ok: per.length ? per.every((p) => p.x >= c.retailSamplePassPct / 100) : null,
        why: (w ? "worst " + w.n + " sold " + Math.round(w.sold) + " of model " + Math.round(w.model) + " (" + pct(w.x) + ")" : "no model yet") + ", all goods " + Math.round(sv.sold) + " of " + Math.round(sv.model) + ", pass " + c.retailSamplePassPct + "%"
      });
      let pw = 0, pName = "", bad = false;
      for (const s of samples)
        for (const id of ids) {
          const x = s.g[id], want = live?.[id] ?? sN.g[id]?.p;
          if (!x)
            continue;
          if (!(x.p > 0) || !(want > 0)) {
            bad = true;
            continue;
          }
          const d = Math.abs(x.p / want - 1);
          if (d > pw || !pName) {
            pw = d;
            pName = x.n + " " + (want / 1e4 * Q0).toFixed(2) + "x base";
          }
        }
      out.push({ id: "price", ok: bad || !pName ? null : true, why: bad ? "a shelf row has no board price" : "live board: " + (pName || "-") + (pw > 0 ? ", board moved up to " + pct(pw) + " during the run" : "") });
      const rival = samples.some((s) => num2(s.share) && s.share < 1);
      const rated = samples.filter((s) => num2(s.r));
      const dl = mem.shelvedAt + c.retailRatingMin * 60000;
      const hit = rated.find((s) => s.r >= c.retailRating && s.t <= dl + c.retailSampleMin * 60000);
      const rate = rated.length >= 2 ? (rated[rated.length - 1].r - rated[0].r) / ((rated[rated.length - 1].t - rated[0].t) / 1000 * TPS) : null;
      const okR = !rival ? samples.length ? true : null : !rated.length ? null : e1 ? rated.every((s) => s.r >= c.retailRating) : hit ? true : now > dl + c.retailSampleMin * 60000 ? false : null;
      const ratingTxt = rated.length ? "rating " + rated[rated.length - 1].r + (rate != null ? ", " + rate.toFixed(2) + " per tick" : "") : "no rating in st.retail_ratings";
      out.push({
        id: "rating",
        ok: okR,
        why: !rival ? ratingTxt + "; no rival store on the board, so the rating is not checked (share 100%)" : ratingTxt + ", needs " + c.retailRating + " within " + c.retailRatingMin + " min (a rival store is on the board)" + (hit ? " (reached at " + Math.round((hit.t - mem.shelvedAt) / 60000) + " min)" : "")
      });
      return { rows: out, sales: sv };
    }
    function liveSales(win, ids, mid = Infinity) {
      const by = Object.fromEntries(ids.map((id) => [id, { sold: 0, made: 0, grew: 0, ticks: 0, h: [null, null] }]));
      let n = 0;
      for (let k = 1;k < win.length; k++) {
        const sv = salesOver([win[k - 1], win[k]], ids);
        if (!(sv.sold > 0))
          continue;
        n++;
        for (const id of ids) {
          const a = win[k - 1].g[id], b = win[k].g[id], x = sv.by[id];
          if (!a || !b)
            continue;
          by[id].sold += x.sold;
          by[id].made += x.made;
          by[id].ticks += x.ticks;
          by[id].grew += b.s - a.s;
          const j = win[k].t <= mid ? 0 : 1;
          by[id].h[j] = (by[id].h[j] ?? 0) + b.s - a.s;
        }
      }
      return n ? by : null;
    }
    function capOf(samples, blockH, c = cfg()) {
      const sN = samples[samples.length - 1], ids = Object.keys(sN.g), from = sN.t - c.capStockHours * 3600000;
      const w = samples.filter((s) => s.t >= from);
      if (w.length < 2 || w[0].t > from + c.retailSampleMin * 60000)
        return null;
      const sv = liveSales(w, ids, from + c.capStockHours * 1800000);
      if (!sv)
        return null;
      const rv = liveSales(samples.filter((s) => s.t >= sN.t - 3600000), ids) ?? sv;
      let blocks = 0;
      const by = {}, why = [];
      for (const id of ids) {
        const x = sv[id], grew = x.grew;
        if (!w[0].g[id] || !(x.made > 0))
          continue;
        if (!(grew > 0) || x.h.some((g) => g != null && !(g > 0)) || x.sold >= x.made * c.retailSamplePassPct / 100)
          continue;
        const r = rv[id], soldH = r.ticks ? r.sold / r.ticks * TICKS_H : 0, bh = blockH[id] || 0;
        if (!(soldH > 0) || !(bh > 0))
          continue;
        const b = soldH / bh;
        by[sN.g[id].n] = +b.toFixed(2);
        blocks += b;
        why.push(sN.g[id].n + " stock +" + Math.round(grew) + " in " + c.capStockHours + " h, sold " + Math.round(x.sold) + " of " + Math.round(x.made) + " made");
      }
      return why.length ? { cap: Math.floor(blocks), by, why: why.join(", ") } : null;
    }
    function shapeOf(samples) {
      const tot = (s) => Object.values(s.g).reduce((a, x) => a + x.a, 0);
      const last = samples.slice(-3).map(tot), mean = last.reduce((a, b) => a + b, 0) / last.length;
      return last.every((x) => Math.abs(x / mean - 1) <= 0.05) ? "saturating" : "decaying";
    }
    const appetites = (smp) => Object.fromEntries(Object.entries(smp.g).map(([id, x]) => [id, x.a]));
    const SCHEMA = 2, RESET = { shelvedAt: null, samples: [], decision: null, prevDecision: null, streakStart: null, e1Base: null, e1: false };
    const workshopGroups = (v, wsB) => v.groups.filter((g) => g.building === wsB);
    function failAction(v, f, d) {
      const wsB = v.idB(WORKSHOP), ftR = v.idR(FT);
      if (wsB == null || ftR == null)
        return { wait: "retail fail path: name not in the catalog: " + (wsB == null ? WORKSHOP : FT) };
      const wg = workshopGroups(v, wsB);
      const unnamed = wg.find((g) => g.name === FT_GROUP && g.recipe == null);
      if (unnamed) {
        return {
          action: {
            id: "retail:ft:recipe:" + unnamed.id,
            text: 'retail fail: group "' + FT_GROUP + '" on Frame Timber',
            hold: true,
            steps: [{ msg: { type: "SetRecipe", group: unnamed.id, recipe: ftR }, until: (x) => x.groups.find((g) => g.id === unnamed.id)?.recipe === ftR }]
          }
        };
      }
      const pooled = v.pool[wsB] ?? 0;
      if (pooled > 0) {
        const ft = wg.filter((g) => g.recipe === ftR).sort((a, b) => b.count - a.count)[0];
        if (ft) {
          const c0 = ft.count;
          return {
            action: {
              id: "retail:ft:assign:" + ft.id + ":" + c0,
              text: "retail fail: " + pooled + " idle Workshop(s) to Frame Timber (group " + ft.id + ")",
              hold: true,
              steps: [{ msg: { type: "AssignBuildings", group: ft.id, amount: pooled }, until: (x) => (x.groups.find((g) => g.id === ft.id)?.count ?? 0) >= c0 + pooled }]
            }
          };
        }
        return {
          action: {
            id: "retail:ft:create",
            text: 'retail fail: new group "' + FT_GROUP + '" with ' + pooled + " idle Workshop(s)",
            hold: true,
            steps: [{ msg: { type: "CreateGroup", building: wsB, amount: pooled, name: FT_GROUP, region: REGION3 }, until: (x) => x.groups.some((g) => g.building === wsB && g.name === FT_GROUP) }]
          }
        };
      }
      for (const g of f.goods) {
        if (!(g.name in (d.capBy ?? {})))
          continue;
        const on = wg.filter((x) => x.recipe === g.rid && x.count > 0);
        const blocks = on.reduce((a, x) => a + x.count, 0), keep = Math.ceil(d.capBy[g.name] - 0.000000001), excess = blocks - keep;
        if (excess <= 0)
          continue;
        const whole = on.filter((x) => x.count <= excess).sort((a, b) => b.count - a.count)[0];
        if (whole) {
          return {
            action: {
              id: "retail:ft:switch:" + whole.id,
              text: "retail fail: " + g.name + " group " + whole.id + " (" + whole.count + " Workshops) to Frame Timber, keeping " + keep + " on " + g.name,
              hold: true,
              steps: [{ msg: { type: "SetRecipe", group: whole.id, recipe: ftR }, until: (x) => x.groups.find((y) => y.id === whole.id)?.recipe === ftR }]
            }
          };
        }
        const big = [...on].sort((a, b) => b.count - a.count)[0], c0 = big.count;
        const ft = wg.filter((x) => x.recipe === ftR).sort((a, b) => b.count - a.count)[0], f0 = ft?.count ?? 0;
        const to = ft ? { msg: { type: "AssignBuildings", group: ft.id, amount: excess }, until: (x) => (x.groups.find((y) => y.id === ft.id)?.count ?? 0) >= f0 + excess } : { msg: { type: "CreateGroup", building: wsB, amount: excess, name: FT_GROUP, region: REGION3 }, until: (x) => x.groups.some((y) => y.building === wsB && y.name === FT_GROUP) };
        return {
          action: {
            id: "retail:ft:cut:" + big.id + ":" + c0,
            text: "retail fail: move " + excess + " Workshops off " + g.name + " (group " + big.id + ") to Frame Timber, keeping " + keep,
            hold: true,
            steps: [{ msg: { type: "UnassignBuildings", group: big.id, amount: excess }, until: (x) => (x.groups.find((y) => y.id === big.id)?.count ?? 0) <= c0 - excess }, to]
          }
        };
      }
      return null;
    }
    function sampler(v, ctx, f) {
      const c = cfg(), m = ctx.mem("retail");
      let mem = m.get();
      if (mem.schema !== SCHEMA)
        mem = m.set({ schema: SCHEMA, ...mem.decision?.ok === false || mem.prevDecision ? RESET : {} });
      const stale = (d) => !!d && !d.ok && ctx.now - (d.at ?? 0) >= c.failTtlHours * 3600000;
      if (stale(mem.decision))
        mem = m.set(RESET);
      else if (stale(mem.prevDecision))
        mem = m.set({ prevDecision: null });
      if (!f.storeGroup) {
        if (f.owned > 0) {
          if (mem.goneSince != null)
            mem = m.set({ goneSince: null });
        } else if (v.groups.length && mem.shelvedAt) {
          if (mem.goneSince == null)
            mem = m.set({ goneSince: ctx.now });
          else if (ctx.now - mem.goneSince >= c.retailGoneMin * 60000)
            mem = m.set({ ...RESET, goneSince: null });
        }
        return { mem, n: 0 };
      }
      if (mem.goneSince != null)
        mem = m.set({ goneSince: null });
      const d0 = mem.decision;
      if (d0 && !d0.ok && !f.badBoard && (!d0.measured || !failAction(v, f, d0))) {
        mem = m.set({ prevDecision: d0, decision: null, shelvedAt: ctx.now, samples: [], streakStart: ctx.now, e1Base: null, e1: false });
      }
      const shelf = f.storeGroup.assortment ?? [];
      if (!mem.shelvedAt) {
        if (!shelf.length || f.badBoard)
          return { mem, n: 0 };
        mem = m.set({ shelvedAt: ctx.now, samples: [], decision: null, streakStart: ctx.now, e1Base: null, e1: false });
      }
      const samples = mem.samples ?? [];
      const lastT = samples.length ? samples[samples.length - 1].t : -Infinity;
      if (!f.badBoard && ctx.now - lastT >= c.retailSampleMin * 60000 && shelf.length) {
        const g = {};
        for (const x of f.goods)
          if (shelf.includes(x.id))
            g[x.id] = { n: x.name, a: x.appetite, h: x.held, p: x.boardPrice, s: x.stock, out: x.outTick };
        samples.push({ t: ctx.now, r: f.rating, share: f.share, g });
        const keep = Math.max(60, Math.ceil(c.retailE1Hours * 60 / c.retailSampleMin) + 2);
        while (samples.length > keep)
          samples.shift();
        mem = m.set({ samples, ...mem.e1Base ? {} : { e1Base: appetites(samples[samples.length - 1]) } });
      }
      const res = { mem, n: samples.length };
      if (samples.length < 1)
        return res;
      const live = Object.fromEntries(f.goods.map((x) => [x.id, x.boardPrice]));
      const we = ctx.worldEvents ?? core?.sock?.worldEvents ?? null;
      const ev = rowsOf(mem.decision ? samples.filter((x) => x.t >= (mem.streakStart ?? 0)) : samples, mem, c, ctx.now, !!mem.decision, mem.decision ? mem.e1Base : null, live, !!demandEvent(we, ctx.tick));
      res.rows = ev.rows;
      const blockH = Object.fromEntries(f.goods.map((x) => [x.id, x.blockH]));
      const age = ctx.now - mem.shelvedAt;
      if (!mem.decision && age >= c.retailCheckHours * 3600000) {
        const bad = ev.rows.filter((r) => r.ok === false), open = ev.rows.filter((r) => r.ok === null);
        const un = samples.length >= 2 ? capOf(samples, blockH, c) : null;
        let d = null;
        if (!bad.length && !open.length && !un)
          d = { ok: true, kind: "pass", at: ctx.now };
        else if (bad.length || un || age >= c.retailMaxHours * 3600000) {
          const kind = bad.some((r) => r.id === "appetite") ? shapeOf(samples) : bad.length ? bad.map((r) => r.id).join("+") : un ? "unsold" : "undecided";
          const why = [...(bad.length ? bad : un ? [] : open).map((r) => r.id + ": " + r.why), ...un ? ["unsold: " + un.why] : []].join("; ");
          d = { ok: false, kind, cap: un?.cap ?? 0, capBy: un?.by ?? {}, measured: !!un, at: ctx.now, why };
        }
        if (d)
          mem = m.set({ decision: d });
        res.mem = mem;
      } else if (mem.decision?.ok && samples.length >= 2) {
        const un = capOf(samples, blockH, c);
        if (un)
          mem = m.set({ decision: { ok: false, kind: "unsold", cap: un.cap, capBy: un.by, measured: true, at: ctx.now, why: "after the pass, unsold: " + un.why }, streakStart: ctx.now, e1: false });
        res.mem = mem;
      }
      if (mem.decision) {
        const run = ev.rows.filter((r) => r.id !== "rating" || mem.decision.ok);
        if (run.some((r) => r.ok === false))
          mem = m.set({ streakStart: ctx.now, e1Base: appetites(samples[samples.length - 1]), e1: false });
        else if (ctx.now - (mem.streakStart ?? mem.shelvedAt) >= c.retailE1Hours * 3600000 && mem.decision.ok)
          mem = m.set({ e1: true });
        res.mem = mem;
      }
      return res;
    }
    function context(v, ctx) {
      const f = facts(v, ctx);
      ctx.retail = f;
      if (f.err)
        return;
      shelfPick(f, ctx, ctx.mem("retail"));
      const s = sampler(v, ctx, f);
      f.sampler = s;
      const prev = s.mem.prevDecision ?? null, d = s.mem.decision ?? prev;
      f.decision = d;
      const capD = d && !d.ok && d.measured ? d : null;
      f.capDecision = capD;
      ctx.retailOk = f.storeGroup ? d ? d.ok : null : null;
      ctx.retailCap = capD ? capD.cap : null;
      ctx.retailE1 = !!(f.storeGroup && s.mem.e1);
      ctx.retailDecided = !!d;
      ctx.retailFail = !!(f.storeGroup && capD);
      ctx.retailFailPath = ctx.retailFail;
    }
    function readoutOf(f) {
      if (!f || f.err)
        return { error: f?.err ?? "no facts" };
      const s = f.sampler ?? {}, d = s.mem?.decision, p = s.mem?.prevDecision;
      return {
        board: f.badBoard ? "BAD: " + f.badBoard : "ok",
        share: f.share,
        rating: f.rating,
        rival: f.rival ? "a rival store is on the board: shelves only goods with " + cfg().rivalStockHours + " h of stock at their drain, quality goods first" : null,
        shelf: (f.chosen ?? []).map((g) => g.name + " appetite " + g.appetite + "/2min, " + usd3(g.unit) + ", stock " + Math.floor(g.stock) + (g.made ? ", " + (g.outTick * TICKS_H).toFixed(1) + "/h made" : "")),
        samples: s.n ?? 0,
        shelvedAt: s.mem?.shelvedAt ?? null,
        rows: (s.rows ?? []).map((r) => r.id + " " + (r.ok === null ? "?" : r.ok ? "pass" : "FAIL") + ": " + r.why),
        decision: d ? d.ok ? p?.measured ? "PASS at the capped output: the earlier cap drops (scale to the land rule)" : "PASS (scale to the land rule)" : "FAIL " + d.kind + (d.measured ? ": cap " + d.cap + " furniture blocks " + JSON.stringify(d.capBy) + ", excess Workshops to Frame Timber" : ": no unsold stock, so no cap and no Workshop moves") + ", Farms stay on Cotton (" + d.why + ")" : p ? p.measured ? "re-checkpoint at the capped output: sampling (the earlier FAIL and its cap hold meanwhile)" : "re-checkpoint: sampling (the earlier FAIL had no unsold stock, so no cap; retailOk stays false meanwhile)" : f.storeGroup ? "sampling" : "store not built",
        prevDecision: p ? "FAIL " + p.kind + (p.measured ? ": cap " + p.cap + " furniture blocks" : ": no unsold stock, no cap") + " (" + p.why + ")" : null,
        e1: !!s.mem?.e1,
        plan: f.alloc ? usd3(f.alloc.dollarsPerHour * 100) + "/h planned, with " + (f.alloc.storesNeeded?.[REGION3] ?? 1) + " store(s)" : null,
        binding: f.alloc ? f.alloc.binding + ": " + f.alloc.detail : null,
        alloc: f.alloc ? f.goods.filter((g) => f.alloc.alloc[g.id] > 0).map((g) => g.name + " " + f.alloc.alloc[g.id] + " Workshop(s)").join(", ") || "none" : null
      };
    }
    function allocPick(f, al) {
      const planned = (g) => (al.alloc[g.id] ?? 0) > 0 || al.shelves.includes(g.id);
      const shelf = f.storeGroup?.assortment ?? [];
      const byUnit = (a, b) => f.rival && qRank(a, b) || b.unit - a.unit;
      return [...new Set([...f.goods.filter(planned), ...f.keep ?? f.goods.filter(f.eligible)])].filter((g) => !f.rival || rivalOk(f, g, shelf)).sort((a, b) => f.rival && qRank(a, b) || planned(b) - planned(a) || byUnit(a, b)).slice(0, f.maxShelves ?? MAX_SHELVES).sort(byUnit);
    }
    function storeGate(v, ctx, f, out) {
      const bd = v.bld(f.storeB);
      const cost = P ? P.price(bd.cost, v.ownedAll(STORE), 0) : bd.cost;
      const ifId = v.idI("Iron Frame"), late = out?.stage === "D" || out?.stage === "END";
      const keepOf = (i) => i === ifId && !late ? Math.min(cfg().ifReserve ?? 0, cp._ifNeed(v, STORE)) : 0;
      const res = (i) => {
        const r = ctx.reserveItems?.[i];
        return Number.isFinite(r) ? r : 0;
      };
      const lack = (bd.build_items ?? []).filter((i) => (v.st.stock?.[REGION3]?.[i.item] ?? 0) - i.amount < keepOf(i.item) + res(i.item));
      if (lack.length)
        return { wait: "store needs " + lack.map((i) => i.amount + " " + (v.C.items[i.item]?.name ?? i.item) + (keepOf(i.item) ? " (+" + keepOf(i.item) + " kept for prototypes)" : "") + (res(i.item) ? " (+" + res(i.item) + " other modules keep)" : "")).join(", ") };
      if (v.freeAcres < bd.acres)
        return { wait: "store needs " + bd.acres + " free acres (" + v.freeAcres + " free)" };
      const mw = bd.draws?.power ?? 0, billFloor = mw * 2000 * (core?.powerPriceMult?.() ?? 1) + 12 * billsOf(v.st);
      const need = (ctx.floorCents ?? 0) + cost + billFloor;
      if (v.money < need)
        return { wait: "store " + usd3(cost) + " + bill floor " + usd3(billFloor) + " (" + mw + " MW x $20 + 2 h of bills): need " + usd3(need - v.money) + " more above the floor" };
      return { cost };
    }
    function decideHeartland(v, ctx, out) {
      const f = ctx.retail;
      if (f?.goods && !f.badBoard && f.share != null) {
        try {
          f.alloc = cp._buildout?.alloc?.(v, ctx) ?? null;
        } catch (e) {
          console.error("[corePlan] retail alloc", e);
          f.alloc = null;
        }
        if (f.alloc) {
          f.chosen = allocPick(f, f.alloc);
          needOf(f, cfg());
        }
      }
      const readout = readoutOf(f);
      if (!f || f.err)
        return { wait: f?.err ?? "no facts (context did not run)", readout };
      if (f.badBoard)
        return { wait: "RETAIL BOARD SHAPE CHANGED: " + f.badBoard + "; not building or shelving until it is checked", readout };
      if (f.share == null)
        return { wait: 'RETAIL BOARD: unknown "ratings" shape, share not computed; not acting', readout };
      if (!f.unlocked && !f.storeGroup && !f.pooled && !f.emptyGroup)
        return { wait: "Retail Store not unlocked", readout };
      if (!f.chosen.length && !(f.rival && f.storeGroup))
        return { wait: "no shelf good: the Corporation makes or holds none of " + f.names.join(", "), readout };
      const want = f.chosen.map((g) => g.id);
      const { storeB, pooled: p0 } = f;
      if (!f.storeGroup && f.emptyGroup) {
        const eg = f.emptyGroup;
        if (!p0)
          return { wait: "manual: empty Retail group " + eg.id + " and no store in the pool (assign or delete it)", readout };
        return {
          action: {
            id: "retail:store:assign:" + eg.id,
            text: "put the pooled Retail Store into group " + eg.id,
            hold: true,
            steps: [{ msg: { type: "AssignBuildings", group: eg.id, amount: 1 }, until: (x) => (x.groups.find((g) => g.id === eg.id)?.count ?? 0) >= 1 }]
          },
          readout
        };
      }
      if (!f.storeGroup) {
        const steps = [];
        if (!p0) {
          const short = f.need.filter((x) => x.g.stock < x.need);
          if (short.length)
            return { wait: "pre-store gate: " + short.map((x) => x.g.name + " " + Math.floor(x.g.stock) + " / " + x.need).join(", ") + " (" + cfg().stockHoursPerShelf + " h of sales at min(demand, output))", readout };
          const sg = storeGate(v, ctx, f, out);
          if (sg.wait)
            return { wait: sg.wait, readout };
          steps.push({ msg: { type: "BuyBuilding", building: storeB, amount: 1, region: REGION3 }, until: (x) => (x.pool[storeB] ?? 0) >= 1 || x.groups.some((g) => g.building === storeB && g.count > 0) });
        }
        steps.push({ msg: { type: "CreateGroup", building: storeB, amount: 1, name: GROUP_NAME, region: REGION3 }, until: (x) => x.groups.some((g) => g.building === storeB && g.count > 0) });
        return { action: { id: "retail:store", text: (p0 ? "" : "build 1 Retail Store, then ") + 'group it as "' + GROUP_NAME + '"', steps, hold: true }, readout };
      }
      const g = f.storeGroup, have = g.assortment ?? [];
      if (!sameSet(have, want)) {
        return {
          action: {
            id: "retail:shelf:" + want.join(","),
            text: "shelves: " + (f.chosen.map((x) => x.name).join(", ") || "none") + (f.rival ? " (rival mode: only goods that stay stocked)" : ""),
            steps: [{ msg: { type: "SetAssortment", group: g.id, items: want }, until: (x) => sameSet(x.groups.find((y) => y.id === g.id)?.assortment ?? [], want) }]
          },
          readout
        };
      }
      const d = f.capDecision;
      if (d) {
        const fa = failAction(v, f, d);
        if (fa)
          return { ...fa, readout };
      }
      const nStores = f.alloc?.storesNeeded?.[REGION3] ?? 0, c0 = g.count;
      const into = { msg: { type: "AssignBuildings", group: g.id, amount: 1 }, until: (x) => (x.groups.find((y) => y.id === g.id)?.count ?? 0) >= c0 + 1 };
      if (nStores > c0) {
        const line = "store " + (c0 + 1) + " of " + nStores + " (the planned shelves sell more than " + c0 + " store(s) carry)";
        const au = ctx.mods?.autoUtil, mw = v.bld(storeB).draws?.power ?? 0;
        const free = au?._measure ? Math.max(0, au._measure("power", REGION3, v.st, v.catalog, ctx.tick ?? 0, ctx.contracts ?? []).free ?? 0) : Infinity;
        if (free + 0.000000001 < mw) {
          if (ctx.live)
            au.ask?.("power", REGION3, mw, ctx.tick ?? 0);
          return { wait: line + ": waits for " + mw + " MW free power (asked Auto utilities)", readout };
        }
        if (p0 > 0)
          return { action: { id: "retail:store:pool:" + g.id + ":" + c0, text: "put the pooled Retail Store into group " + g.id + ": " + line, hold: true, steps: [into] }, readout };
        const sg = storeGate(v, ctx, f, out);
        if (sg.wait)
          return { wait: line + ": " + sg.wait, readout };
        return {
          action: {
            id: "retail:store:more:" + c0,
            text: "build " + line,
            hold: true,
            steps: [{ msg: { type: "BuyBuilding", building: storeB, amount: 1, region: REGION3 }, until: (x) => (x.pool[storeB] ?? 0) >= 1 || (x.groups.find((y) => y.id === g.id)?.count ?? 0) > c0 }, into]
          },
          readout
        };
      }
      return { wait: readout.decision, readout };
    }
    function regionShelf(v, ctx) {
      const em = ctx.mem?.("expand")?.get?.() ?? {};
      for (const r of new Set([...Object.keys(em.regions ?? {}).map(Number), em.run?.r])) {
        if (!(r > 0))
          continue;
        const vr = cp._view(v.st, v.catalog, [], r), f = facts(vr, ctx);
        if (f.err || f.badBoard || f.share == null || !f.storeGroup)
          continue;
        shelfPick(f, ctx, ctx.mem("retail:" + r));
        const want = f.chosen.map((g) => g.id), g = f.storeGroup;
        if (!want.length || sameSet(g.assortment ?? [], want))
          continue;
        return {
          id: "retail:shelf:" + r + ":" + want.join(","),
          text: "region " + r + " shelves: " + f.chosen.map((x) => x.name).join(", ") + (f.rival ? " (rival mode)" : ""),
          steps: [{ msg: { type: "SetAssortment", group: g.id, items: want }, until: (x) => sameSet(x.st.groups?.[g.id]?.assortment ?? [], want) }]
        };
      }
      return null;
    }
    function decide(v, ctx, out) {
      const h = decideHeartland(v, ctx, out);
      if (h.action)
        return h;
      let a = null;
      try {
        a = regionShelf(v, ctx);
      } catch (e) {
        console.error("[corePlan] retail regionShelf", e);
      }
      return a ? { action: a, readout: h.readout } : h;
    }
    return { salesOver, rowsOf, capOf, shapeOf, context, decide };
  }

  // src/core-plan/directors/retail/index.js
  function registerRetailDirector(cp, core) {
    const F = createRetailFacts(cp, core);
    const B = createRetailBoard(cp, core, F);
    cp.addDirector({
      name: "retail",
      order: 45,
      defaults: core.plans.copy(F.PD.defaults),
      context: B.context,
      decide: B.decide,
      duties: () => [{ duty: "Retail Store, shelves and the retail checkpoint (wiki 4.7)", owner: "Core plan", done: true }]
    });
    cp._retail = {
      facts: F.facts,
      goodsOf: F.goodsOf,
      demandEvent: F.demandEvent,
      demandH: F.demandH,
      shelfHours: F.shelfHours,
      checkBoard: F.checkBoard,
      shareOf: F.shareOf,
      salesOver: B.salesOver,
      rowsOf: B.rowsOf,
      capOf: B.capOf,
      shapeOf: B.shapeOf
    };
  }

  // src/core-plan/directors/expand/eval.js
  var BASE = [0, 1e8, 300000000, 900000000];
  var MULT = [0, 1, 3, 32];
  var CAP = [360, 60, 150, 360];
  var HOPS = [1, 2, 3, 4];
  var WS = "Workshop";
  var CAMP = "Lumber Camp";
  var SAW = "Sawmill";
  var STORE = "Retail Store";
  var TICKS_H2 = 7200;
  var Q02 = 0.95;
  var RATES2 = { power: 1000, water: 400, bandwidth: 1500 };
  var runsH2 = (r, rate) => rate * 3600 / (r.ticks / 2);
  var amt2 = (list, item) => (list ?? []).filter((x) => x.item === item).reduce((a, x) => a + x.amount, 0);
  var out1 = (r) => r.outputs?.[0]?.amount ?? 1;
  function createExpandEval(cp, core, cfg, { getKeep }) {
    const P = core.planner;
    const PC = core.plans.current().core, MAX_SHELVES = PC.maxShelves;
    const capOf = (st, lv) => core.hq?.acreCap?.(st, lv) ?? CAP[lv];
    const demandMultOf = (st) => core.hq?.retailDemandMult?.(st) ?? 1;
    const maxShelvesOf = (st) => core.hq?.maxShelves?.(st, MAX_SHELVES) ?? MAX_SHELVES;
    const NAMES = core.REGION_NAMES;
    const usd = cp._usd;
    function region(v, r) {
      const st = v.st;
      const groups = Object.entries(st.groups ?? {}).map(([id, g]) => ({ id: +id, ...g })).filter((g) => (g.region ?? 0) === r);
      const pool = st.building_pool?.[r] ?? {};
      const queued = (b) => (st.construction?.builds ?? []).filter((x) => x.building === b && (x.region ?? 0) === r).reduce((a, x) => a + x.count, 0);
      const owned = (b) => groups.filter((g) => g.building === b).reduce((a, g) => a + g.count, 0) + (pool[b] ?? 0) + queued(b);
      return { r, groups, pool, queued, owned, acres: P.regionAcres({ st, catalog: v.catalog, region: r }), level: r === 0 ? 3 : st.charters?.[r] ?? 0, landBought: st.land_bought?.[r] ?? 0, stock: st.stock?.[r] ?? {} };
    }
    function chain(v) {
      const R = (n) => v.C.recipes[v.idR(n)], wood = R("Fell Wood"), saw = R("Saw Planks");
      const b = { ws: v.idB(WS), camps: v.idB(CAMP), saws: v.idB(SAW), store: v.idB(STORE) };
      const woodId = v.idI("Wood"), plId = v.idI("Planks");
      if (!wood || !saw || woodId == null || plId == null || Object.values(b).some((x) => x == null))
        return null;
      const rate = (r) => v.st.layouts?.[r.id]?.fx?.rate ?? 1;
      return {
        b,
        wood,
        saw,
        plId,
        rate,
        acres: (k) => v.bld(b[k]).acres ?? 1,
        draw: (k) => v.bld(b[k]).draws?.power ?? 0,
        planksPerSaw: out1(saw) * runsH2(saw, rate(saw)),
        woodPerSaw: amt2(saw.inputs, woodId) * runsH2(saw, rate(saw)),
        woodPerCamp: out1(wood) * runsH2(wood, rate(wood)),
        kit: (k, r) => [...v.bld(b[k]).build_items ?? [], ...(r && v.st.layouts?.[r.id]?.bom) ?? v.bld(b[k]).default_kit ?? []]
      };
    }
    function shareIn(board, st, r) {
      const rows = board?.ratings?.[r] ?? board?.ratings?.[String(r)];
      if (!rows || typeof rows !== "object" || !Object.keys(rows).length)
        return 1;
      const me = 1000 + (Number(st.retail_ratings?.[r]) || 0);
      return me / (me + Object.entries(rows).filter(([k]) => String(k) !== String(st.ssi?.corp_id)).reduce((a, [, x]) => a + 1000 + (Number(x) || 0), 0));
    }
    function goodsFor(v, ctx, r, ch) {
      const rows = ctx.retailBoard?.shelves?.[r] ?? ctx.retailBoard?.shelves?.[String(r)];
      if (!ctx.retail?.goods || !rows)
        return null;
      const share = shareIn(ctx.retailBoard, v.st, r), mult = demandMultOf(v.st);
      return ctx.retail.goods.flatMap((g) => {
        const rc = v.C.recipes[g.rid], row = rows[g.id];
        if (!rc || !row || rc.building !== ch.b.ws || !(g.ppu > 0) || !(rc.inputs ?? []).every((x) => x.item === ch.plId))
          return [];
        return [{ id: g.id, name: g.name, rid: g.rid, unitCents: Math.floor((g.base ?? 0) * row.price / 1e4 * Q02), planksPerUnit: g.ppu, unitsPerWorkshopHour: out1(rc) * runsH2(rc, ch.rate(rc)), demandPerHour: row.appetite / 240 * share * mult * TICKS_H2, floorOk: true, region: r }];
      });
    }
    const allocFor = (goods, ws, saws, ch, r, st = null) => core.retailAlloc({ goods, supply: { Planks: saws * ch.planksPerSaw }, workshops: { owned: ws, buildable: 0 }, stores: { [r]: 1 }, cfg: { maxShelves: maxShelvesOf(st), moveGainPct: 0 } });
    const priceN = (v, k, ch, n) => {
      let c = 0;
      for (let i = 0;i < n; i++)
        c += P.price(v.bld(ch.b[k]).cost, v.ownedAll(v.bld(ch.b[k]).name), i);
      return c;
    };
    const feeOf = (v, r, ...ships) => {
      const cu = core.courierCU?.(v.st) ?? 1e4;
      return ships.reduce((a, s) => a + Object.entries(s).reduce((b, [i, n]) => b + Math.max(0, n * (v.C.items[i]?.cargo_weight ?? 1) - cu) * 5 * HOPS[r], 0), 0);
    };
    function billsOf(st) {
      let t = (st.isp ?? 0) * RATES2.bandwidth;
      const pm = core.powerPriceMult?.() ?? 1;
      for (const o of Object.values(st.subscriptions ?? {}))
        for (const [k, l] of Object.entries(o ?? {}))
          t += (l ?? 0) * (RATES2[k] ?? 0) * (k === "power" ? pm : 1);
      return t;
    }
    function offerFor(v, ctx, r, level) {
      const ch = chain(v);
      if (!ch)
        return { why: "catalog lacks the chain (Lumber Camp, Sawmill, Workshop, Retail Store, Fell Wood, Saw Planks)" };
      const goods = goodsFor(v, ctx, r, ch);
      if (!goods?.length)
        return { why: NAMES[r] + ": no board row for a Planks good" };
      const rg = region(v, r), capA = capOf(v.st, level);
      const best = goods.filter((g) => g.demandPerHour > 0 && g.unitsPerWorkshopHour > 0).sort((a, b) => b.unitCents * b.unitsPerWorkshopHour - a.unitCents * a.unitsPerWorkshopHour)[0];
      if (!best)
        return { why: NAMES[r] + ": no demand for a Planks good" };
      const plH = best.unitsPerWorkshopHour * best.planksPerUnit;
      const have = { ws: rg.owned(ch.b.ws), saws: rg.owned(ch.b.saws), camps: rg.owned(ch.b.camps), stores: rg.owned(ch.b.store) };
      const other = rg.acres.used - ["ws", "saws", "camps", "stores"].reduce((a, k) => a + have[k] * ch.acres(k === "stores" ? "store" : k), 0);
      const stores = Math.max(1, have.stores);
      let total = null;
      for (let w = Math.max(1, have.ws);w < 1000; w++) {
        const saws = Math.max(have.saws, Math.ceil(w * plH / ch.planksPerSaw - 0.000000001)), camps = Math.max(have.camps, Math.ceil(saws * ch.woodPerSaw / ch.woodPerCamp - 0.000000001));
        if (other + w * ch.acres("ws") + saws * ch.acres("saws") + camps * ch.acres("camps") + stores * ch.acres("store") > capA)
          break;
        total = { ws: w, saws, camps, stores };
      }
      if (!total)
        return { why: NAMES[r] + ": one Workshop chain does not fit " + capA + " acres" };
      const add = { ws: total.ws - have.ws, saws: total.saws - have.saws, camps: total.camps - have.camps, stores: total.stores - have.stores };
      if (!add.ws && !add.saws && !add.camps)
        return { why: NAMES[r] + ": level " + level + " adds nothing" };
      const al = allocFor(goods, total.ws, total.saws, ch, r, v.st), al0 = have.ws ? allocFor(goods, have.ws, have.saws, ch, r, v.st) : null;
      const dph = al.dollarsPerHour - (al0?.dollarsPerHour ?? 0);
      const onR = (rid) => rg.groups.filter((g) => g.building === ch.b.ws && g.recipe === rid).reduce((a, g) => a + g.count, 0);
      const ws = {};
      let left = add.ws;
      for (const g of goods) {
        const n = Math.min(left, Math.max(0, (al.alloc[g.id] ?? 0) - onR(g.rid)));
        if (n > 0) {
          ws[g.rid] = onR(g.rid) + n;
          left -= n;
        }
      }
      if (left > 0)
        ws[best.rid] = (ws[best.rid] ?? onR(best.rid)) + left;
      const ship = {}, put = (list, n) => {
        for (const x of list)
          ship[x.item] = (ship[x.item] ?? 0) + x.amount * n;
      };
      for (const [rid, n] of Object.entries(ws))
        put(ch.kit("ws", v.C.recipes[rid]), n - onR(+rid));
      put(ch.kit("camps", ch.wood), add.camps);
      put(ch.kit("saws", ch.saw), add.saws);
      for (const i of Object.keys(ship))
        ship[i] = Math.ceil(ship[i] * (1 + cfg.expandMarginPct / 100));
      ship[ch.plId] = (ship[ch.plId] ?? 0) + Math.ceil(add.ws * plH * cfg.expandPlanksH);
      const storeShip = {};
      for (const x of v.bld(ch.b.store).build_items ?? [])
        storeShip[x.item] = x.amount * add.stores;
      for (const k of Object.keys(ship))
        if (!(ship[k] > 0))
          delete ship[k];
      const fee = feeOf(v, r, ship, storeShip);
      const charter = rg.level >= level ? 0 : BASE[r] * MULT[level];
      const land = rg.landBought < capA ? P.landCost(P.firstAcre(r), rg.landBought, capA - rg.landBought) : 0;
      const blds = priceN(v, "ws", ch, add.ws) + priceN(v, "camps", ch, add.camps) + priceN(v, "saws", ch, add.saws), store = priceN(v, "store", ch, add.stores);
      const cost = charter + land + fee + blds + store;
      const mw = Math.ceil(total.ws * ch.draw("ws") + total.stores * ch.draw("store")), newMW = Math.max(0, mw - (v.st.subscriptions?.[r]?.power ?? 0));
      const line = NAMES[r] + (rg.level ? " charter " + rg.level + " -> " + level : "") + ": " + [charter && "charter " + usd(charter), land && capA - rg.landBought + " acres " + usd(land), fee && "courier " + usd(fee), "buildings " + usd(blds), store && "store " + usd(store)].filter(Boolean).join(" + ") + " = " + usd(cost) + " for +" + add.ws + " Workshops, +" + add.camps + " Camps, +" + add.saws + " Sawmills" + (add.stores ? ", " + add.stores + " store" : "") + ": +" + usd(dph * 100) + "/h, payback " + (dph > 0 ? (cost / 100 / dph).toFixed(1) + " h" : "never");
      const acres = add.ws * ch.acres("ws") + add.saws * ch.acres("saws") + add.camps * ch.acres("camps") + add.stores * ch.acres("store");
      return { r, level, total, add, ws, ship, storeShip, cost, charter, land, fee, acres, dph, payback: dph > 0 ? cost / 100 / dph : Infinity, mw, newMW, line };
    }
    function shortOf(v, ctx, o) {
      const out = [];
      const need = {}, keep = getKeep();
      out.items = {};
      for (const s of [o.ship, o.storeShip])
        for (const [i, n] of Object.entries(s))
          need[i] = (need[i] ?? 0) + n;
      for (const [i, n] of Object.entries(need)) {
        const res = ctx.reserveItems?.[i], kept = Number.isFinite(res) ? Math.max(0, res - (keep?.[i] ?? 0)) : 0, have = v.st.stock?.[0]?.[i] ?? 0;
        if (have - kept >= n)
          continue;
        out.push(n + " " + (v.C.items[i]?.name ?? "item " + i) + " (have " + Math.floor(have) + (kept ? ", " + kept + " kept by other modules" : "") + ")");
        out.items[i] = n - (have - kept);
      }
      return out;
    }
    function feedPick(v, short, i, fed = []) {
      const R = (g) => v.C.recipes[g.recipe], live = v.groups.filter((g) => !g.paused && g.count > 0 && R(g));
      if (!cfg.expandFeed || !live.some((g) => (R(g).outputs ?? []).some((x) => x.item === i)))
        return null;
      return live.find((g) => (R(g).inputs ?? []).some((x) => x.item === i) && !(R(g).outputs ?? []).some((x) => short[x.item] > 0) && !fed.some((f) => f.group === g.id)) ?? null;
    }
    function regionAcreCents(v) {
      let best = Infinity;
      for (let r = 1;r < NAMES.length; r++) {
        const lv = v.st.charters?.[r] ?? 0, lb = v.st.land_bought?.[r] ?? 0;
        if (lv >= 3)
          continue;
        const add = capOf(v.st, lv + 1) - lb;
        if (add > 0)
          best = Math.min(best, (BASE[r] * MULT[lv + 1] + P.landCost(P.firstAcre(r), lb, add)) / add);
      }
      return best;
    }
    return { PC, NAMES, region, chain, goodsFor, allocFor, priceN, feeOf, billsOf, offerFor, shortOf, feedPick, regionAcreCents };
  }

  // src/core-plan/directors/expand/index.js
  function registerExpandDirector(cp, core) {
    const W = typeof window !== "undefined" ? window : globalThis;
    const { cfg, _usd: usd } = cp, P = core.planner;
    const mem = (ctx) => ctx.mem?.("expand") ?? null;
    let holds = {}, keep = null;
    const E = createExpandEval(cp, core, cfg, { getKeep: () => keep });
    const { PC, NAMES, region, chain, goodsFor, allocFor, priceN, feeOf, billsOf, offerFor, shortOf, feedPick, regionAcreCents } = E;
    const capOf = (st, lv) => core.hq?.acreCap?.(st, lv) ?? CAP[lv];
    function publish(run, st = null) {
      holds = run ? { [run.r]: run.landTo ?? capOf(st, run.level) } : {};
      keep = null;
      if (run && !run.err) {
        for (const [s, f] of [["ship", "shipped"], ["storeShip", "storeShipped"]]) {
          for (const [i, n] of Object.entries(run[s] ?? {})) {
            if (!run[f]?.[i])
              (keep ??= {})[i] = (keep[i] ?? 0) + n;
          }
        }
      }
      core.acreHolds = holds;
    }
    try {
      publish(JSON.parse(W.localStorage?.getItem("corePlan.v1.mem.expand") || "{}")?.run ?? null);
    } catch {}
    core.reserves?.register("coreExpand", {
      reserve: () => keep ? { moneyFloor: 0, items: { ...keep }, nextTech: null, phase: null } : null,
      busy: () => false
    });
    function feedStep(v, ctx, short) {
      if (!cfg.expandFeed || !short)
        return null;
      const fed = mem(ctx).get().fed ?? [], R = (g) => v.C.recipes[g.recipe];
      for (const i of Object.keys(short).map(Number)) {
        const g = short[i] > 0 ? feedPick(v, short, i, fed) : null;
        if (!g)
          continue;
        const until = (x) => {
          const ok = !!x.groups.find((y) => y.id === g.id)?.paused, h = mem(ctx);
          if (ok && !(h.get().fed ?? []).some((f) => f.group === g.id))
            h.set({ fed: [...h.get().fed ?? [], { group: g.id, item: i, at: ctx.now ?? Date.now() }] });
          return ok;
        };
        return {
          action: {
            id: "expand:feed:" + g.id,
            text: "expand: pause group " + g.id + " (" + (g.name || R(g).name) + ") until " + Math.ceil(short[i]) + " more " + (v.C.items[i]?.name ?? "item " + i) + " are in Heartland and shipped",
            steps: [{ msg: { type: "SetPaused", group: g.id, paused: true }, until }]
          }
        };
      }
      return null;
    }
    function feedResume(v, ctx, mm, now) {
      const run = mm.run;
      for (const f of mm.fed ?? []) {
        const g = v.groups.find((x) => x.id === f.group), drop = () => {
          const h = mem(ctx);
          h.set({ fed: (h.get().fed ?? []).filter((x) => x.group !== f.group) });
        };
        if (!g?.paused) {
          drop();
          continue;
        }
        const done = run && (run.shipped?.[f.item] || run.storeShipped?.[f.item] || !((run.ship?.[f.item] ?? 0) + (run.storeShip?.[f.item] ?? 0)));
        if (!(done || cfg.expand === "off" || !run && now - f.at > cfg.expandFeedH * 3600000))
          continue;
        return {
          action: {
            id: "expand:unfeed:" + g.id,
            text: "expand: resume group " + g.id + " (" + (v.C.items[f.item]?.name ?? "item " + f.item) + " shipped or no longer needed)",
            steps: [{ msg: { type: "SetPaused", group: g.id, paused: false }, until: (x) => {
              const ok = !x.groups.find((y) => y.id === g.id)?.paused;
              if (ok)
                drop();
              return ok;
            } }]
          }
        };
      }
      return null;
    }
    function adoptFor(v, ctx, r) {
      const ch = chain(v), rg = region(v, r), goods = ch ? goodsFor(v, ctx, r, ch) : null;
      const made = (goods ?? []).filter((g) => rg.groups.some((x) => x.recipe === g.rid && x.count > 0));
      if (!made.length)
        return null;
      const on = (k, rid) => rg.groups.filter((g) => g.building === ch.b[k] && g.recipe === rid).reduce((a, g) => a + g.count, 0);
      const ws = rg.owned(ch.b.ws), saws = on("saws", ch.saw.id), dph = allocFor(goods, ws, saws, ch, r, v.st).dollarsPerHour;
      if (rg.owned(ch.b.store))
        return { r, level: rg.level, has: true, dph };
      const lack = Math.max(0, ch.acres("store") - rg.acres.free), landTo = rg.landBought + lack;
      if (landTo > capOf(v.st, rg.level))
        return { why: NAMES[r] + ": no " + ch.acres("store") + " free acres for a store under charter " + rg.level };
      const storeShip = {};
      for (const x of v.bld(ch.b.store).build_items ?? [])
        storeShip[x.item] = x.amount;
      const fee = feeOf(v, r, storeShip), land = lack ? P.landCost(P.firstAcre(r), rg.landBought, lack) : 0, store = priceN(v, "store", ch, 1), cost = fee + land + store;
      const mw = Math.ceil(ws * ch.draw("ws") + ch.draw("store")), payback = dph > 0 ? cost / 100 / dph : Infinity;
      const line = NAMES[r] + " (not opened by Core plan): " + ["store " + usd(store), land && lack + " acres " + usd(land), fee && "courier " + usd(fee)].filter(Boolean).join(" + ") + " = " + usd(cost) + " to sell its " + made.map((g) => g.name).join(", ") + ": +" + usd(dph * 100) + "/h, payback " + (dph > 0 ? payback.toFixed(1) + " h" : "never");
      return { r, level: rg.level, adopt: true, landTo, total: { ws, camps: on("camps", ch.wood.id), saws, stores: 1 }, ws: {}, ship: {}, storeShip, cost, dph, payback, mw, newMW: Math.max(0, mw - (v.st.subscriptions?.[r]?.power ?? 0)), line };
    }
    function gate(v, ctx, o, maxPaybackH = cfg.expandPaybackH) {
      if (o.payback > maxPaybackH)
        return { why: o.line + " > " + maxPaybackH + " h", offer: o };
      const all = shortOf(v, ctx, o);
      const short = all.filter((s, k) => !feedPick(v, all.items, +Object.keys(all.items)[k]));
      short.items = all.items;
      if (short.length)
        return { why: o.line + ": Heartland needs " + short.join(", ") + " (Glass / Concrete: the Kiln; Iron Frame: a Workshop on Assemble Iron Frame)", offer: o, short };
      const bills = cfg.expandBillHours * 6 * (billsOf(v.st) + o.newMW * RATES2.power * (core.powerPriceMult?.() ?? 1));
      const need = o.cost + (ctx.floorCents ?? 0) + bills;
      if (v.money < need)
        return { why: o.line + ": need " + usd(need - v.money) + " more (money floor + " + cfg.expandBillHours + " h of bills " + usd(bills) + ")", offer: o };
      return { ok: true, offer: o };
    }
    function trigger(v, ctx, opened = {}, maxPaybackH = cfg.expandPaybackH) {
      for (let r = 1;r < NAMES.length; r++) {
        if (opened[r] || !(v.st.charters?.[r] > 0))
          continue;
        const a = adoptFor(v, ctx, r), g = a?.adopt ? gate(v, ctx, a, maxPaybackH) : null;
        if (g?.ok || g?.short)
          return g;
      }
      let al = null;
      try {
        al = cp._buildout?.alloc?.(v, ctx) ?? null;
      } catch (e) {
        console.error("[corePlan] expand alloc", e);
      }
      const cap0 = capOf(v.st, 0);
      if (v.acresOwned < cap0 && !al)
        return { why: "Heartland has " + v.acresOwned + " of " + cap0 + " acres: buildout grows it first" };
      if (!al)
        return { why: "no retail allocator plan (needs the Heartland store and the board)" };
      const wsAcres = v.bld(v.idB(WS)).acres ?? 2, noLand = v.freeAcres - (cfg.bufferAcres ?? 0) < wsAcres;
      if (!(al.binding === "planks" || noLand && (al.binding === "money" || al.binding === "workshops")))
        return { why: "Heartland is held by " + al.binding + " (" + al.detail + "), not Planks or land" };
      const opts = [];
      for (let r = 1;r < NAMES.length; r++) {
        const lv = v.st.charters?.[r] ?? 0;
        if (!lv || !opened[r])
          continue;
        const here = offerFor(v, ctx, r, lv);
        if (here.r != null)
          opts.push(here);
        else if (lv < 3)
          opts.push(offerFor(v, ctx, r, lv + 1));
      }
      const fresh = [1, 2, 3].find((r) => !(v.st.charters?.[r] > 0));
      if (fresh)
        opts.push(offerFor(v, ctx, fresh, 1));
      const ok = opts.filter((o) => o.r != null && o.dph > 0).sort((a, b) => a.payback - b.payback);
      const o = ok[0];
      if (!o)
        return { why: opts.map((x) => x.why ?? x.line).join("; ") || "no region left to open or upgrade" };
      if (v.acresOwned < capOf(v.st, 0)) {
        const cap0 = capOf(v.st, 0);
        const h = v.acresOwned + o.acres <= cap0 ? P.landCost(P.firstAcre(0), v.landBought, o.acres) : Infinity;
        if (h <= o.charter + o.land + o.fee)
          return { why: "Heartland has " + v.acresOwned + " of " + cap0 + " acres: its next " + o.acres + " cost " + usd(h) + ", less than " + o.line.split(":")[0] + "'s " + usd(o.charter + o.land + o.fee) + " (charter, land, courier): buildout grows it first", offer: o };
      }
      return gate(v, ctx, o, maxPaybackH);
    }
    function act(ctx, run, key, text, msg, cond, o = {}) {
      const t = run.tries?.[key];
      if (t && t.n >= (o.tries ?? 1))
        return { abort: text + ": sent " + t.n + "x, the game state never showed it" };
      let looked = false;
      const until = (x) => {
        const ok = !!cond(x), m = mem(ctx), cur = m?.get?.().run;
        if (cur) {
          const tries = { ...cur.tries };
          if (ok)
            delete tries[key];
          else if (!looked)
            tries[key] = { n: (tries[key]?.n ?? 0) + 1, at: ctx.now ?? Date.now() };
          m.set({ run: { ...cur, tries, ...ok && o.done ? o.done(cur) : {} } });
        }
        looked = true;
        return ok;
      };
      return { action: { id: "expand:" + key, text: "expand " + NAMES[run.r] + ": " + text, hold: !!o.hold, steps: [{ msg, until }] } };
    }
    const shipsTo = (st, r, i) => (st.shipments ?? []).filter((s) => s.region === r && s.item === +i && !s.returning && s.amount > 0);
    function shipStep(v, ctx, run, rg, items, field, keepOwn) {
      const r = run.r, tick = ctx.tick ?? 0, haveFn = (i) => v.st.stock?.[0]?.[i] ?? 0;
      for (const [i, a] of Object.entries(items).sort(([i, a], [j, b]) => haveFn(i) / a - haveFn(j) / b)) {
        if (run[field]?.[i])
          continue;
        if (shipsTo(v.st, r, i).some((s) => s.amount >= a) || (rg.stock[i] ?? 0) >= a) {
          const m = mem(ctx), cur = m.get().run;
          m.set({ run: { ...cur, [field]: { ...cur[field], [i]: a } } });
          continue;
        }
        const cra = v.st.courier_ready_at ?? 0;
        if (cra > tick)
          return { wait: "courier busy for " + (cra - tick) + " ticks" };
        const res = ctx.reserveItems?.[i], kept = Math.max(0, (Number.isFinite(res) ? res : 0) - (keepOwn ? keepOwn[i] ?? 0 : 0)), have = v.st.stock?.[0]?.[i] ?? 0;
        const name = v.C.items[i]?.name ?? "item " + i;
        if (have - a < kept)
          return { short: { [i]: a + kept - have }, wait: "Heartland has " + Math.floor(have) + " " + name + ", " + a + " to ship" + (kept ? " + " + kept + " other modules keep" : "") + (field === "storeShipped" ? " (Glass / Concrete: the Kiln; Iron Frame: a Workshop on Assemble Iron Frame)" : "") };
        return act(ctx, run, "ship:" + field + ":" + i, "ship " + a + " " + name, { type: "TransferStock", from: 0, to: r, item: +i, amount: a, courier: true }, (x) => shipsTo(x.st, r, i).some((s) => s.amount >= a), { tries: 2, done: (cur) => ({ [field]: { ...cur[field], [i]: a } }) });
      }
      const fly = (v.st.shipments ?? []).filter((s) => s.region === r && s.amount > 0 && !s.returning && items[s.item] != null);
      return fly.length ? { wait: fly.length + " shipment(s) to " + NAMES[r] + " in transit, " + Math.max(...fly.map((s) => s.remaining ?? 0)) + " ticks left" } : null;
    }
    function powerStep(v, ctx, run, mw) {
      const r = run.r, have = v.st.subscriptions?.[r]?.power ?? 0, au = ctx.mods?.autoUtil;
      if (!(au?.conf?.power?.on && au._measure)) {
        if (have >= run.mw)
          return null;
        return act(ctx, run, "power:" + run.mw, "grid power " + run.mw + " MW", { type: "SetSubscription", region: r, utility: "power", level: run.mw }, (x) => (x.st.subscriptions?.[r]?.power ?? 0) >= run.mw);
      }
      const free = au._measure("power", r, v.st, v.catalog, ctx.tick ?? 0, ctx.contracts ?? []).free ?? 0;
      if (free + 0.000000001 >= mw)
        return null;
      if (ctx.live)
        au.ask?.("power", r, mw, ctx.tick ?? 0);
      return { wait: "waits for " + mw + " MW free power in " + NAMES[r] + " (asked Auto utilities)" };
    }
    function groupStep(v, ctx, run, rg, k, ch, rid, n, name) {
      const b = ch.b[k], r = run.r, gs = rg.groups.filter((g) => g.building === b);
      const unset = gs.find((g) => g.recipe == null && g.name === name && rid != null);
      if (unset)
        return act(ctx, run, "recipe:" + unset.id, name + " on group " + unset.id, { type: "SetRecipe", group: unset.id, recipe: rid }, (x) => x.st.groups?.[unset.id]?.recipe === rid);
      const on = gs.filter((g) => rid == null || g.recipe === rid), c = on.reduce((a, g) => a + g.count, 0);
      if (c >= n)
        return null;
      const pool = rg.pool[b] ?? 0, bn = v.bld(b).name;
      if (!pool)
        return rg.queued(b) ? { wait: rg.queued(b) + " " + bn + " still building" } : { abort: bn + ": " + (n - c) + " more wanted on " + name + ", none in the " + NAMES[r] + " pool" };
      const k2 = Math.min(pool, n - c), g = on.sort((a, x) => x.count - a.count)[0];
      if (g)
        return act(ctx, run, "assign:" + g.id + ":" + (g.count + k2), k2 + " " + bn + " into " + name + " (group " + g.id + ")", { type: "AssignBuildings", group: g.id, amount: k2 }, (x) => (x.st.groups?.[g.id]?.count ?? 0) >= g.count + k2);
      const ids = new Set(gs.map((x) => x.id));
      return act(ctx, run, "group:" + b + ":" + name, "group " + k2 + " " + bn + ' as "' + name + '"', { type: "CreateGroup", building: b, amount: k2, name, region: r }, (x) => region(x, r).groups.some((y) => !ids.has(y.id) && y.building === b && y.name === name));
    }
    function runStep(v, ctx, run) {
      const r = run.r, rg = region(v, r), ch = chain(v), now = ctx.now ?? Date.now();
      if (!ch)
        return { abort: "the catalog lost a chain building or recipe" };
      const floor = ctx.floorCents ?? 0, cash = (c, what) => v.money - c < floor ? { wait: what + " " + usd(c) + ": need " + usd(floor + c - v.money) + " more above the money floor" } : null;
      if (rg.level < run.level) {
        const c = BASE[r] * MULT[run.level];
        return cash(c, "charter") ?? act(ctx, run, "charter:" + run.level, "charter level " + run.level + " (" + usd(c) + ")", { type: "BuyCharter", region: r }, (x) => (x.st.charters?.[r] ?? 0) >= run.level, { hold: true });
      }
      const capA = run.landTo ?? capOf(v.st, run.level);
      if (rg.landBought < capA) {
        const n = capA - rg.landBought, c = P.landCost(P.firstAcre(r), rg.landBought, n);
        return cash(c, n + " acres") ?? act(ctx, run, "land:" + capA, "buy " + n + " acres (" + usd(c) + ")", { type: "BuyLand", amount: n, region: r }, (x) => (x.st.land_bought?.[r] ?? 0) >= capA, { hold: true });
      }
      const floorSpecs = [
        [ch.wood, "mineX3", "x3 merge floor"],
        [ch.saw, "sawX2", "Saw x2 floor"],
        ...Object.keys(run.ws).map((rid) => [v.C.recipes[+rid], "workshopV1", "Workshop v1 floor (x5)"])
      ];
      for (const [rc, key, label] of floorSpecs) {
        if (!rc || v.st.layouts?.[rc.id])
          continue;
        const obj = cp._floorObj?.(key);
        if (obj && cp._floorAction) {
          const fa = cp._floorAction(ctx, "expand", rc.id, rc, obj, "expand " + NAMES[r] + ": the server did not apply the " + label + " to " + rc.name, { id: "expand:floor:" + rc.id, text: "expand " + NAMES[r] + ": apply " + label + " to " + rc.name });
          if (fa.action)
            return fa;
        }
      }
      const T = run.total;
      if (!["ws", "camps", "saws"].every((k) => rg.owned(ch.b[k]) >= T[k])) {
        const s = shipStep(v, ctx, run, rg, run.ship, "shipped", keep);
        if (s)
          return s;
      }
      for (const k of ["ws", "camps", "saws"]) {
        const b = ch.b[k], n = T[k] - rg.owned(b);
        if (n <= 0)
          continue;
        const lack = (v.bld(b).build_items ?? []).filter((i) => (rg.stock[i.item] ?? 0) < i.amount * n);
        if (lack.length)
          return { abort: "shipped, but " + NAMES[r] + " lacks " + lack.map((i) => i.amount * n - Math.floor(rg.stock[i.item] ?? 0) + " " + (v.C.items[i.item]?.name ?? i.item)).join(", ") + " to build " + n + " " + v.bld(b).name };
        const c = priceN(v, k, ch, n);
        return cash(c, n + " " + v.bld(b).name) ?? act(ctx, run, "buy:" + k + ":" + T[k], "buy " + n + " " + v.bld(b).name + " (" + usd(c) + ")", { type: "BuyBuilding", building: b, amount: n, region: r }, (x) => region(x, r).owned(b) >= T[k], { hold: true });
      }
      const wsOn = (rid) => rg.groups.filter((g) => g.building === ch.b.ws && g.recipe === rid).reduce((a, g) => a + g.count, 0);
      const wsAdd = Object.entries(run.ws).reduce((a, [rid, n]) => a + Math.max(0, n - wsOn(+rid)), 0);
      if (wsAdd > 0) {
        const p = powerStep(v, ctx, run, wsAdd * ch.draw("ws"));
        if (p)
          return p;
      }
      for (const [rid, n] of Object.entries(run.ws)) {
        const s = groupStep(v, ctx, run, rg, "ws", ch, +rid, n, v.C.recipes[rid]?.name ?? "Workshops");
        if (s)
          return s;
      }
      const unequipped = rg.groups.filter((g) => g.building === ch.b.ws && g.count > 0 && (g.equipped ?? g.count) < g.count);
      if (unequipped.length && !run.equipLate) {
        const since = run.equipSince ?? now;
        if (run.equipSince == null) {
          const m = mem(ctx);
          m.set({ run: { ...m.get().run, equipSince: now } });
        }
        if (now - since < cfg.expandEquipMin * 60000)
          return { wait: "Workshop group(s) " + unequipped.map((g) => g.id + " " + (g.equipped ?? 0) + "/" + g.count).join(", ") + " not equipped yet (" + Math.round((now - since) / 60000) + " of " + cfg.expandEquipMin + " min)" };
        const m = mem(ctx);
        m.set({ run: { ...m.get().run, equipLate: "Workshop group(s) " + unequipped.map((g) => g.id + " equipped " + (g.equipped ?? 0) + "/" + g.count).join(", ") + " after " + cfg.expandEquipMin + " min; went on" } });
      }
      for (const [k, rc] of [["camps", ch.wood], ["saws", ch.saw]]) {
        const s = groupStep(v, ctx, run, rg, k, ch, rc.id, T[k], rc.name);
        if (s)
          return s;
      }
      if (T.stores > rg.owned(ch.b.store)) {
        const s = shipStep(v, ctx, run, rg, run.storeShip, "storeShipped", keep);
        if (s)
          return s;
        const n = T.stores - rg.owned(ch.b.store), lack = (v.bld(ch.b.store).build_items ?? []).filter((i) => (rg.stock[i.item] ?? 0) < i.amount * n);
        if (lack.length)
          return { abort: "store materials shipped, but " + NAMES[r] + " lacks " + lack.map((i) => v.C.items[i.item]?.name ?? i.item).join(", ") };
        const c = priceN(v, "store", ch, n);
        return cash(c, "store") ?? act(ctx, run, "buy:store:" + T.stores, "buy " + n + " Retail Store (" + usd(c) + ")", { type: "BuyBuilding", building: ch.b.store, amount: n, region: r }, (x) => region(x, r).owned(ch.b.store) >= T.stores, { hold: true });
      }
      const sp = (rg.pool[ch.b.store] ?? 0) > 0 ? powerStep(v, ctx, run, (rg.pool[ch.b.store] ?? 0) * ch.draw("store")) : null;
      if (sp)
        return sp;
      const gs = groupStep(v, ctx, run, rg, "store", ch, null, T.stores, "Retail");
      if (gs)
        return gs;
      return { done: true };
    }
    const startRun = (o, now) => ({ r: o.r, level: o.level, landTo: o.landTo, adopt: o.adopt, total: o.total, ws: o.ws, ship: o.ship, storeShip: o.storeShip, mw: o.mw, dph: o.dph, cost: o.cost, line: o.line, at: now, shipped: {}, storeShipped: {}, tries: {} });
    function decide(v, ctx, out) {
      const m = mem(ctx);
      if (!m)
        return { wait: "no director memory" };
      const mm = m.get(), now = ctx.now ?? Date.now();
      const autoAfter = cfg.expand === "ask" && out?.finished === true && cfg.expandAfterGate === "auto";
      const mode = autoAfter ? "auto" : cfg.expand;
      const maxPaybackH = out?.finished === true && cfg.expandLategamePaybackH > cfg.expandPaybackH ? cfg.expandLategamePaybackH : cfg.expandPaybackH;
      const readout = { mode: autoAfter ? "auto (after E1-E5)" : mode, regions: Object.entries(mm.regions ?? {}).map(([r, x]) => NAMES[r] + " level " + x.level + (x.cancelled ? " (run cancelled: an offer can finish it)" : ", modelled +" + usd(x.dph * 100) + "/h")) };
      if (mm.fed?.length) {
        readout.fed = mm.fed.map((f) => "group " + f.group + " paused for " + (v.C.items[f.item]?.name ?? f.item));
        const fr = feedResume(v, ctx, mm, now);
        if (fr)
          return { ...fr, readout };
      }
      if (mm.run) {
        readout.run = mm.run.line;
        if (mm.run.equipLate)
          readout.alert = mm.run.equipLate;
        if (mm.run.err)
          return { wait: "STOPPED: " + mm.run.err + " (corePlan._expand.reset() retries from the state, cancel() drops the run)", readout: { ...readout, alert: mm.run.err } };
        if (mode !== "ask" && mode !== "auto")
          return { wait: 'PAUSED (cfg.expand is "' + mode + '"): ' + mm.run.line + " (set ask or auto to go on, corePlan._expand.cancel() drops the run)", readout };
        const s = runStep(v, ctx, mm.run);
        if (s.abort) {
          const cur = mem(ctx).get().run, stopped = { ...cur, err: s.abort, errAt: now };
          mem(ctx).set({ run: stopped });
          publish(stopped);
          if (ctx.live)
            core.notify?.("CP", "Expansion stopped", s.abort);
          return { wait: "STOPPED: " + s.abort, readout: { ...readout, alert: s.abort } };
        }
        const fs = !s.done && s.short ? feedStep(v, ctx, s.short) : null;
        if (fs)
          return { ...fs, readout };
        if (!s.done)
          return { ...s, readout: { ...readout, next: s.action?.text ?? s.wait } };
        const cur = mem(ctx).get().run;
        mem(ctx).set({ run: null, regions: { ...mm.regions, [cur.r]: { level: cur.level, at: now, dph: cur.dph } } });
        publish(null);
        readout.regions.push(NAMES[cur.r] + " level " + cur.level + ": done");
      }
      if (!["off", "ask", "auto"].includes(mode))
        return { wait: 'cfg.expand is "' + mode + '": off (use off, ask or auto)', readout };
      if (mode === "off") {
        if (mm.go)
          m.set({ go: null });
        return { wait: "off (cfg.expand)", readout };
      }
      for (let r = 1;r < NAMES.length; r++) {
        if (mem(ctx).get().regions?.[r] || !(v.st.charters?.[r] > 0))
          continue;
        const a = adoptFor(v, ctx, r);
        if (a?.has) {
          const h = mem(ctx);
          h.set({ regions: { ...h.get().regions, [r]: { level: a.level, at: now, dph: a.dph, adopted: true } } });
          readout.regions.push(NAMES[r] + " level " + a.level + ": adopted");
        }
      }
      const t = trigger(v, ctx, mem(ctx).get().regions ?? {}, maxPaybackH);
      readout.offer = t.offer?.line ?? null;
      const go = mode === "ask" ? mm.go ?? null : null;
      if (!t.ok) {
        if (go)
          m.set({ go: null, goMiss: "Go pressed, but " + t.why });
        return { wait: t.why, readout: { ...readout, ...mm.goMiss ? { goMiss: mm.goMiss } : {} } };
      }
      const shown = { r: t.offer.r, level: t.offer.level, cost: Math.round(t.offer.cost) };
      const goOk = !!go && go.r === shown.r && go.level === shown.level && shown.cost <= go.cost * 1.02;
      if (go && !goOk)
        m.set({ go: null, toastKey: null, goMiss: "the offer changed after Go (" + NAMES[go.r] + " level " + go.level + " " + usd(go.cost) + " -> " + t.offer.line + "): asking again" });
      if (mode === "ask" && !goOk && !(t.offer.adopt && t.offer.cost < 1e8)) {
        const mx = m.get(), old = mx.offer;
        if (!old || old.r !== shown.r || old.level !== shown.level || Math.abs(shown.cost / old.cost - 1) > 0.01)
          m.set({ offer: shown });
        const key = shown.r + ":" + shown.level;
        if (ctx.live && (mx.toastKey !== key || !(now - (mx.toastAt ?? 0) < cfg.expandToastMin * 60000))) {
          m.set({ toastKey: key, toastAt: now });
          core.toast?.("Core plan: open " + t.offer.line, { action: { label: "Go", run: () => mem(ctx)?.set({ go: shown }) } });
        }
        return { wait: "offer: " + t.offer.line + " (Go on the toast, or corePlan._expand.go())", readout: { ...readout, ...mx.goMiss ? { goMiss: mx.goMiss } : {} } };
      }
      if (!ctx.live)
        return { wait: "dry run: would start " + t.offer.line, readout };
      const run = startRun(t.offer, now);
      m.set({ run, go: null, goMiss: null });
      publish(run, v.st);
      const s = runStep(v, ctx, run);
      return { ...s.abort ? { wait: s.abort } : s, readout: { ...readout, run: run.line } };
    }
    cp.addDirector({
      name: "expand",
      order: 47,
      defaults: core.plans.copy(PC.directors.expand.defaults),
      context: (v, ctx) => publish(mem(ctx)?.get?.()?.run ?? null, v.st),
      decide,
      duties: () => [{ duty: "second region: charter, land, shipment, chain, store (plan C1, C2)", owner: "Core plan", done: true }]
    });
    const KEYM = "corePlan.v1.mem.expand";
    const disk = () => {
      try {
        return JSON.parse(W.localStorage?.getItem(KEYM) || "{}") ?? {};
      } catch {
        return {};
      }
    };
    const save = (o) => {
      try {
        W.localStorage?.setItem(KEYM, JSON.stringify(o));
      } catch {}
    };
    cp._expand = {
      offerFor,
      regionAcreCents,
      trigger,
      region,
      chain,
      goodsFor,
      runStep,
      get holds() {
        return holds;
      },
      get keep() {
        return keep;
      },
      go: () => {
        const o = disk();
        if (!o.offer)
          return "no offer shown yet";
        save({ ...o, go: o.offer });
        return "Go noted for " + NAMES[o.offer.r] + " level " + o.offer.level + " " + usd(o.offer.cost) + ": the next Core plan step checks the offer again and starts it if it still holds";
      },
      reset: () => {
        const o = disk();
        if (!o.run)
          return "no run";
        const run = { ...o.run, err: null, errAt: null, tries: {} };
        save({ ...o, run });
        publish(run);
        return "run resumes from the state at the next step";
      },
      cancel: () => {
        const o = disk();
        if (!o.run)
          return "no run";
        save({ ...o, run: null, go: null, regions: { ...o.regions, [o.run.r]: { level: o.run.level, at: Date.now(), dph: o.run.dph, cancelled: true } } });
        publish(null);
        if (cfg.expand === "auto")
          cp.importCfg({ expand: "ask" });
        return "run dropped (bought things stay); " + NAMES[o.run.r] + ' can be finished from a later offer; expand is "' + cfg.expand + '"';
      }
    };
  }

  // src/core-plan/directors/lab.js
  function registerLabDirector(cp, core) {
    const W = typeof window !== "undefined" ? window : globalThis;
    const REGION = 0, ACRE_CAP = 360;
    const PD = core.plans.current().core.directors.lab, T = PD.tables;
    const FURNITURE = T.furniture;
    const PRESET = T.preset;
    const PRESET_BACKOFF = 10 * 60000;
    const LAB = "lab";
    const freeModules = (v) => core.modules.freeModules(v.st);
    const groupLabel = (v, g) => "group " + g.id + " (" + (g.name || v.bld(g.building).name) + ")";
    function presetList(v, ctx = {}, out = null) {
      let al = null;
      try {
        al = ctx.retail?.goods ? cp._buildout?.alloc?.(v, ctx) ?? null : null;
      } catch {
        al = null;
      }
      const ph = (g) => (al?.alloc?.[g.id] ?? 0) * g.unit * g.blockH;
      const top = al ? ctx.retail.goods.filter((g) => ph(g) > 0).sort((a, b) => ph(b) - ph(a)) : [];
      const rich = (v.st.items?.[v.idI("Manufacturing Data")] ?? 0) > cp.cfg.mdRich && (v.st.items?.[v.idI("Research Data")] ?? 0) >= T.tier2Rd;
      let rows = top.length ? [[top[0].name, 2], ["Planks", 0], ...top.slice(1).map((g) => [g.name, 2])] : [...PRESET];
      if (out?.finished === true && Array.isArray(T.lategamePreset)) {
        const qMax = (itemName) => {
          const id = v.idI(itemName);
          if (id == null)
            return 0;
          let m = 0;
          for (const r of Object.values(v.st.recipes ?? {}))
            if (r.outputs?.[0]?.item === id)
              m = Math.max(m, r.quality ?? 0);
          return m;
        };
        const allQ10 = ["Bookshelf", "Table", "Chair"].every((n) => qMax(n) >= 10);
        const seen = new Set(rows.map(([n]) => n));
        const extra = T.lategamePreset.filter(([n]) => !seen.has(n) && v.idI(n) != null);
        rows = allQ10 ? [...extra, ...rows] : [...rows, ...extra];
        const refB = v.idB("Refinery");
        const hasRefProc = refB != null && Object.values(v.st.recipes ?? {}).some((r) => r.building === refB);
        if (refB != null && v.unlocked("Refinery") && !core.achievements?.isUnlocked?.(v.st, 13) && !hasRefProc && v.idI("Fuel") != null) {
          rows = [["Fuel", 0], ...rows.filter(([n]) => n !== "Fuel")];
        }
      }
      const list = rows.map(([n, focus]) => ({ product: v.idI(n), focus, tier: top.length && focus === 2 && rich ? 2 : 1 }));
      return list.some((e) => e.product == null) ? null : Object.assign(list, { label: top.length ? "allocator list" : out?.finished === true && T.lategamePreset ? "Lategame list" : "Tier I list" });
    }
    const listText = (v, list) => list.map((e) => v.C.items[e.product]?.name + (e.focus === 2 ? " quality" : " process") + (e.tier === 2 ? " (Tier II)" : "")).join(", ");
    const sameList = (a, b) => Array.isArray(a) && a.length === b.length && a.every((e, i) => e && e.product === b[i].product && e.focus === b[i].focus && e.tier === b[i].tier);
    const sigOf = (c) => JSON.stringify([c.mode ?? null, c.mode === "list" ? (c.list ?? []).map((e) => [e?.product, e?.focus, e?.tier]) : null]);
    const marks = new WeakMap;
    const mark = (lr, patch) => marks.set(lr, { ...marks.get(lr) ?? {}, ...patch });
    const timing = { pollMs: 100, polls: 100 };
    async function applyPreset(lr, list, ctx) {
      const mem = ctx.mem(LAB);
      const sleep = core?.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
      if (lr.running) {
        mark(lr, { selfStopped: true });
        lr.stop();
      }
      for (let i = 0;i < timing.polls && lr.active; i++)
        await sleep(timing.pollMs);
      if (lr.active || lr.running) {
        mem.set({ presetFailAt: Date.now() });
        return null;
      }
      lr.start(list ? { dryRun: false, mode: "list", list: list.map((e) => ({ ...e })) } : { dryRun: false });
      if (!lr.running) {
        mem.set({ presetFailAt: Date.now() });
        return null;
      }
      mark(lr, { selfStopped: false });
      if (lr.cfg?.dryRun) {
        mark(lr, { refused: true });
        return null;
      }
      if (list && !(lr.cfg?.mode === "list" && sameList(lr.cfg.list, list))) {
        mem.set({ presetFailAt: Date.now() });
        return null;
      }
      mem.set({ presetFailAt: null, presetAt: Date.now(), ...list ? { applied: sigOf(lr.cfg) } : {} });
      return true;
    }
    function presetStep(v, ctx, cfg, out = null) {
      const lr = ctx.mods?.labRunner;
      if (!cfg.labPreset)
        return { note: "preset off (cfg.labPreset)", alert: lr && lr.running && lr.cfg?.dryRun && ctx.live ? "ALERT: the Lab runner is a dry run while Core plan is live, the Lab sends nothing" : null };
      if (!lr)
        return { note: "Lab runner not loaded" };
      if (v.owned("Manufacturing Lab") < 1)
        return { note: "no Manufacturing Lab yet" };
      const list = presetList(v, ctx, out);
      if (!list)
        return { note: "preset off: an item of the Tier I list is missing from the catalog", alert: "ALERT: Lab preset items not found by name" };
      const c = lr.cfg ?? {};
      if (lr.running && !c.dryRun) {
        if (c.mode === "list" && sameList(c.list, list))
          return { note: "Lab runner live on the " + list.label + " (" + listText(v, list) + ")" };
        const ma = ctx.mem?.(LAB)?.get?.() ?? {};
        if (ctx.live && ma.applied != null && sigOf(c) === ma.applied && !(ma.presetFailAt != null && ctx.now - ma.presetFailAt < PRESET_BACKOFF)) {
          return { note: "Lab runner live on an older preset list", action: { id: "lab:preset", text: "Lab runner: restart live on the " + list.label + " (" + listText(v, list) + "): the plan changed", run: () => applyPreset(lr, list, ctx) } };
        }
        return { note: "Lab runner live on your own setting (" + (c.mode ?? "?") + "): left alone" };
      }
      const state = lr.running ? "running as a dry run" : "stopped";
      const alert = lr.running ? "ALERT: the Lab runner is a dry run" + (ctx.live ? " while Core plan is live: the Lab sits idle" : "") : null;
      if (!ctx.live)
        return { note: "Lab runner " + state + "; the preset is applied once Core plan runs live", alert };
      const m0 = marks.get(lr) ?? {};
      if (!lr.running && lr.stopReason && !m0.selfStopped)
        return { note: "Lab runner stopped (" + lr.stopReason + "): not restarting it", alert: "ALERT: the Lab runner is stopped (" + lr.stopReason + "), the Lab sits idle" };
      if (m0.refused && lr.running)
        return { note: "Lab runner refused Live: left as a dry run", alert: "ALERT: the Lab runner refuses Live (see its ledger: game data check); start it live by hand once fixed" };
      const m = ctx.mem?.(LAB)?.get?.() ?? {};
      if (m.presetFailAt != null && ctx.now - m.presetFailAt < PRESET_BACKOFF)
        return { note: "preset failed recently, trying again in " + Math.ceil((PRESET_BACKOFF - (ctx.now - m.presetFailAt)) / 60000) + " min", alert: alert ?? "ALERT: the Lab preset did not take" };
      const own = m.applied != null && sigOf(c) !== m.applied;
      const verb = lr.running ? "restart" : "start";
      const text = own ? "Lab runner: " + verb + " live on your own setting (" + (c.mode ?? "?") + ")" : "Lab runner: " + verb + " live on the " + list.label + " (" + listText(v, list) + ")";
      return { alert, note: "Lab runner " + state, action: { id: "lab:preset", text, run: () => applyPreset(lr, own ? null : list, ctx) } };
    }
    function labBuy(v, ctx, cfg, rule, stage) {
      const lab = v.idB("Manufacturing Lab");
      if (lab == null)
        return { note: "no Manufacturing Lab in the catalog" };
      const owned = v.owned("Manufacturing Lab");
      const wantTarget = stage === "END" && cfg.labTargetLategame > cfg.labTarget ? cfg.labTargetLategame : cfg.labTarget;
      if (owned < 1 || owned >= Math.min(wantTarget, T.maxLabs))
        return { note: owned + " Manufacturing Lab" + (owned === 1 ? "" : "s") + " (target " + wantTarget + ")" };
      const usd = cp._usd, bd = v.bld(lab), floor = ctx.floorCents ?? 0;
      const acreCap = core.hq?.acreCap?.(v.st, 0, v.catalog) ?? ACRE_CAP;
      const free = v.freeAcres - cfg.bufferAcres, acres = Math.max(0, bd.acres - Math.max(0, free)), cap = stage === "END" ? acreCap : Math.min(rule?.lastAcre ?? 0, acreCap);
      if (acres && !["C", "D", "END"].includes(stage))
        return { note: "second Lab: no free acre above the " + cfg.bufferAcres + "-acre buffer (stage " + (stage ?? "-") + " buys no land for it)" };
      if (acres && v.acresOwned + acres > cap)
        return { note: "second Lab: land rule closed (" + Math.max(0, free) + " free acre(s) above the " + cfg.bufferAcres + "-acre buffer, needs " + bd.acres + "; " + (rule ? "acre #" + (v.acresOwned + acres) + " is past #" + cap : "no land rule") + ")" };
      const per = (bd.build_items ?? []).find((i) => i.item === v.idI("Iron Frame"))?.amount ?? 0, keep = cp._ifNeed(v, null), frames = v.has("Iron Frame");
      if (frames < keep + per)
        return { want: true, note: "second Lab waits: Iron Frame " + Math.floor(frames) + " < " + (keep + per) + " (" + keep + " kept for the unlocks + " + per + ")" };
      let land = 0;
      for (let i = 0;i < acres; i++)
        land += cp._acrePriceCents(v.landBought + i);
      const price = core.planner.price(bd.cost, v.ownedAll("Manufacturing Lab"), 0);
      const mw = bd.draws?.power ?? 0, bill = cp._billNeed(v, mw);
      const landTxt = acres ? acres + " acre(s) " + usd(land) + " + " : "";
      if (v.money < floor + land + price + bill)
        return { want: true, note: "second Lab waits: cash " + usd(v.money) + " < " + usd(floor + land + price + bill) + " (money floor + " + landTxt + "Lab " + usd(price) + " + " + mw + " MW bills)" };
      const g = v.groups.find((x) => x.building === lab), steps = cp._buySteps(v, lab, acres, g, "Manufacturing Lab", (v.pool[lab] ?? 0) + 1);
      const text = "second Manufacturing Lab: buy " + landTxt + usd(price) + (g ? " into " + groupLabel(v, g) : " (new group)");
      return { want: true, note: text, action: { id: "lab:buy:" + owned, text, steps, hold: true } };
    }
    function adoptStep(v, ctx = {}) {
      const ws = v.idB("Workshop"), pl = v.idI("Planks"), furn = FURNITURE.map((n) => v.idR(n)).filter((x) => x != null);
      const recOf = (id) => v.st.recipes?.[id] ?? v.C.recipes[id] ?? null;
      const per = (r) => {
        const o = r.outputs?.[0]?.amount || 1, inp = {};
        for (const i of r.inputs ?? [])
          inp[i.item] = (inp[i.item] ?? 0) + i.amount / o;
        return { t: r.ticks / o, inp, q: r.quality ?? 0, pl: inp[pl] ?? 0 };
      };
      const better = (c, cur) => {
        const a = per(c), b = per(cur), eps = 0.000000001;
        if (c.building !== cur.building || c.outputs?.[0]?.item !== cur.outputs?.[0]?.item || a.t > b.t + eps)
          return false;
        if (Object.entries(a.inp).some(([i, x]) => !(i in b.inp) || x > b.inp[i] + eps))
          return false;
        return a.q > b.q && a.pl <= b.pl + eps || a.pl < b.pl - eps && a.q >= b.q;
      };
      const notes = [];
      const baseOf = (r) => Object.values(v.C.recipes).find((x) => x.building === r.building && x.inputs?.length && x.outputs?.[0]?.item === r.outputs?.[0]?.item);
      const allGroups = Object.entries(v.st.groups ?? {}).map(([id, g]) => {
        const pr = g.recipe != null && !v.C.recipes[g.recipe] ? v.st.recipes?.[g.recipe] : null, b = pr ? baseOf(pr) : null;
        return { id: +id, ...g, ...b ? { recipe: b.id, process: g.recipe } : {} };
      });
      for (const g of allGroups.filter((x) => x.building === ws && x.count > 0 && !x.paused && furn.includes(x.recipe)).sort((a, b) => b.count - a.count)) {
        const curId = g.process ?? g.recipe, cur = recOf(curId);
        if (!cur)
          continue;
        const cands = Object.values(v.st.recipes ?? {}).filter((c) => c.id !== curId && better(c, cur)).sort((a, b) => (b.quality ?? 0) - (a.quality ?? 0) || per(a).pl - per(b).pl);
        const c = cands[0];
        if (!c)
          continue;
        const label = c.name + " on " + groupLabel(v, g) + " (quality " + (c.quality ?? 0) + " vs " + (cur.quality ?? 0) + ", Planks " + +per(c).pl.toFixed(2) + " vs " + +per(cur).pl.toFixed(2) + " per unit)";
        const floor = v.st.layouts?.[curId], has = v.st.layouts?.[c.id];
        if (!floor?.cells) {
          notes.push("adopt " + label + ": waits, the group runs no saved floor to copy");
          continue;
        }
        if (!has) {
          const fa = cp._floorAction(ctx, LAB, "adopt:" + c.id, c, floor.cells, "adopt " + label + ": the server did not apply the floor copy", { id: "lab:adopt:floor:" + c.id, text: "adopt Lab result: copy the floor of " + cur.name + " to " + c.name });
          if (fa.action)
            return { note: "adopt " + label + ": copy its floor first", action: fa.action };
          notes.push(fa.wait);
          continue;
        }
        if ((has.fx?.rate ?? 1) < (floor.fx?.rate ?? 1)) {
          notes.push("adopt " + label + ": waits, its floor runs at x" + (has.fx?.rate ?? 1) + " < x" + (floor.fx?.rate ?? 1));
          continue;
        }
        return {
          note: "adopt " + label,
          action: {
            id: "lab:adopt:" + g.id + ":" + c.id,
            text: "adopt Lab result " + label,
            steps: [{ msg: { type: "SetRecipe", group: g.id, recipe: c.id }, until: (x) => x.st.groups?.[g.id]?.recipe === c.id }]
          }
        };
      }
      const refB = v.idB("Refinery");
      if (refB != null && !core.achievements?.isUnlocked?.(v.st, 13) && !allGroups.some((x) => x.building === refB && x.process != null)) {
        for (const g of allGroups.filter((x) => x.building === refB && x.count > 0 && !x.paused && x.recipe != null)) {
          const curId = g.process ?? g.recipe, cur = recOf(curId);
          if (!cur)
            continue;
          const c = Object.values(v.st.recipes ?? {}).find((r) => r.id !== curId && r.building === refB && r.outputs?.[0]?.item === cur.outputs?.[0]?.item);
          if (!c)
            continue;
          const floor = v.st.layouts?.[curId], has = v.st.layouts?.[c.id];
          if (floor?.cells && !has) {
            const fa = cp._floorAction(ctx, LAB, "adopt:" + c.id, c, floor.cells, "adopt " + c.name + ": the server did not apply the floor copy", { id: "lab:adopt:floor:" + c.id, text: "adopt Lab result: copy the floor of " + cur.name + " to " + c.name });
            if (fa.action)
              return { note: "adopt " + c.name + " for Master Refiner: copy floor first", action: fa.action };
            notes.push(fa.wait);
            continue;
          }
          return {
            note: "adopt " + c.name + " on " + groupLabel(v, g) + " (Master Refiner)",
            action: {
              id: "lab:adopt:" + g.id + ":" + c.id,
              text: "adopt Lab result " + c.name + " on " + groupLabel(v, g) + " (Master Refiner)",
              steps: [{ msg: { type: "SetRecipe", group: g.id, recipe: c.id }, until: (x) => x.st.groups?.[g.id]?.recipe === c.id }]
            }
          };
        }
      }
      return { note: notes.join("; ") || "no Lab result beats a furniture recipe" };
    }
    const pendingInvest = (v, ctx, rule, stage) => labBuy(v, ctx, cp.cfg, rule, stage).want ? [{ what: "second Manufacturing Lab", paybackH: null }] : [];
    cp.addDirector({
      name: LAB,
      order: 55,
      defaults: core.plans.copy(PD.defaults),
      pendingInvest,
      context(v, ctx) {
        const lr = ctx.mods?.labRunner;
        if (lr && marks.get(lr)?.refused && !(lr.running && lr.cfg?.dryRun))
          mark(lr, { refused: false });
      },
      decide(v, ctx, out) {
        const cfg = cp.cfg;
        const readout = {}, waits = [], actions = [];
        const lab = v.idB("Manufacturing Lab");
        const buy = labBuy(v, ctx, cfg, out?.rule, out?.stage);
        readout.secondLab = buy.note;
        if (buy.action)
          actions.push(buy.action);
        const labGroup = lab != null && v.groups.find((g) => g.building === lab);
        const inPool = lab != null ? v.pool[lab] ?? 0 : 0;
        if (cfg.labGroup && lab != null && !labGroup && inPool > 0) {
          actions.push({
            id: "lab:group",
            text: "create a group for the " + inPool + " Manufacturing Lab" + (inPool > 1 ? "s" : "") + " in the pool",
            steps: [{ msg: { type: "CreateGroup", building: lab, amount: inPool, name: "Manufacturing Lab", region: REGION }, until: (x) => x.groups.some((g) => g.building === lab) }]
          });
        } else if (cfg.labGroup && labGroup && inPool > 0) {
          const c0 = labGroup.count;
          actions.push({
            id: "lab:assign",
            text: "assign the " + inPool + " Manufacturing Lab" + (inPool > 1 ? "s" : "") + " in the pool to " + groupLabel(v, labGroup),
            steps: [{ msg: { type: "AssignBuildings", group: labGroup.id, amount: inPool }, until: (x) => (x.groups.find((g) => g.id === labGroup.id)?.count ?? 0) >= c0 + inPool }]
          });
        }
        readout.labGroup = labGroup ? groupLabel(v, labGroup) : inPool ? inPool + " Lab in the pool, no group" : "no Manufacturing Lab";
        const p = presetStep(v, ctx, cfg, out);
        readout.preset = p.note;
        if (p.alert) {
          readout.alert = p.alert;
          waits.push(p.alert);
        }
        if (p.action)
          actions.push(p.action);
        readout.modules = [W.autoModules ? "Auto modules " + W.autoModules.status() : "Auto modules not loaded"];
        if (cfg.labAdopt) {
          const ad = adoptStep(v, ctx);
          readout.adopt = ad.note;
          if (ad.action)
            actions.push(ad.action);
        } else
          readout.adopt = "off (cfg.labAdopt)";
        const furn = FURNITURE.map((n) => v.idR(n)).filter((x) => x != null);
        const qg = v.groups.filter((g) => furn.includes(g.recipe)), pg = v.groups.filter((g) => g.recipe != null && g.recipe === v.idR("Saw Planks"));
        const results = (v.st.pending_results ?? []).length;
        readout.manual = [
          "adopt by hand: Quality engineering results that are not strictly better (more Planks or time) on " + (qg.length ? qg.map((g) => groupLabel(v, g)).join(", ") : "the furniture groups, none yet"),
          "adopt by hand: Process study results for Planks on " + (pg.length ? pg.map((g) => groupLabel(v, g)).join(", ") : "the Planks group, none yet") + " if output per acre-second rises >= 3%",
          'Module Exchange: search "overclock" and buy modules for free Fell Wood sockets by hand',
          ...results ? [results + " Lab result" + (results > 1 ? "s" : "") + " waiting to be claimed"] : []
        ];
        if (out)
          out.labAlert = readout.alert ?? null;
        return { action: actions[0], wait: [...actions.slice(1).map((a) => "next: " + a.text), ...waits].join(" | ") || undefined, readout };
      },
      duties: () => [
        { duty: "Lab: Tier I list re-armed live after each reload", owner: "Core plan", done: true },
        { duty: "modules: arranged over the group sockets for the most value", owner: "Auto modules", done: true }
      ]
    });
    cp._lab = { freeModules, presetList, adoptStep, timing, labBuy, pendingInvest };
  }

  // src/core-plan/directors/ladder.js
  function registerLadderDirector(cp, core) {
    const M = core.coreMath;
    const LT = core.plans.current().core.directors.ladder;
    const STORE = LT.tables.bankFor, AFTER = LT.tables.after ?? [];
    const RIG = AFTER[0] ?? "Oil Rig", REFINERY = AFTER[1] ?? "Refinery";
    const NAME = "ladder", WALL_CD = 5000 + cp._refineryCd;
    const fmt = (n) => Math.round(n).toLocaleString("en-US");
    const cfgOf = () => cp.cfg;
    const LOAD = Math.random().toString(36).slice(2, 8);
    let session = 0, liveAt = 0;
    function offWhy(since) {
      let list = [];
      try {
        list = core?.ledger?.list?.() ?? [];
      } catch {}
      for (let i = list.length - 1;i >= 0; i--) {
        const e = list[i];
        if (since && e.t < since)
          break;
        if (e.mod !== "CD")
          continue;
        if (/Auto switched off because you stopped it/.test(e.text))
          return "user";
        if (/Auto switched off \(stop all\)/.test(e.text))
          return "pause";
        if (/Auto switched off after \d+ errors/.test(e.text))
          return "error";
        if (/dry run: plan logged/.test(e.text))
          return "dry";
      }
      return "user";
    }
    const researching = (v, b) => b != null && (v.research?.building === b || (v.st.research_queue ?? []).some((q) => q?.building === b));
    const gone = (v, name) => v.unlocked(name) || researching(v, v.idB(name));
    function needOf(v, name, note = "") {
      const b = v.idB(name), tech = b == null ? null : v.N.techs.find((t) => t.building === b);
      if (!tech)
        return { missing: name };
      return { b, name, cd: tech.cost, prereqsMet: true, note };
    }
    function phaseOf(v, stage, ctx) {
      if (stage === "A")
        return { key: "A", arm: true };
      if (stage === "B") {
        if (gone(v, STORE))
          return { key: "B-done", need: false, why: STORE + " already unlocked or researching" };
        return { key: "B", need: needOf(v, STORE, "banked while the Assembly Plant researches"), arm: true };
      }
      if (stage === "C") {
        if (gone(v, STORE))
          return { key: "C", need: false, pause: true, why: "stage C: no CD cycling until the store passes the checkpoint (11.3)" };
        const n = needOf(v, STORE, "not banked in stage B");
        if (n.missing || v.cd < n.cd)
          return { key: "C-bank", need: n, arm: true, why: "stage C: Retail Store research not started, " + fmt(v.cd) + " / " + fmt(n.cd ?? 0) + " CD" };
        return { key: "C", need: false, pause: true, why: "stage C: Retail Store CD is in hand, no CD cycling (11.3)" };
      }
      if (stage === "D" || stage === "END") {
        if (ctx.retailOk !== true)
          return { key: "D-wait", need: false, pause: true, why: "stage D: the store has not passed the retail checkpoint" + (ctx.retailOk === false ? ctx.retailFail ? " (it failed: a new run measures the capped output)" : " (it failed with no unsold stock, so no cap: a new run checks again)" : " yet") };
        const refIdx = AFTER.indexOf(REFINERY);
        for (let i = 0;i < AFTER.length; i++) {
          if (refIdx >= 0 && i > refIdx && !v.unlocked(REFINERY))
            break;
          const name = AFTER[i];
          if (gone(v, name))
            continue;
          const b = v.idB(name), tech = b == null ? null : v.N.techs.find((t) => t.building === b);
          const reqName = tech?.requires != null ? v.C.buildings[tech.requires]?.name : null;
          if (reqName && !gone(v, reqName))
            continue;
          const note = reqName && !v.unlocked(reqName) ? reqName + " research running" : "";
          return { key: "D", need: needOf(v, name, note), arm: true, ladder: true };
        }
        return { key: "D-done", need: false, why: (v.unlocked(REFINERY) ? "all planned unlocks started" : REFINERY + " research started") + ": no CD need left" };
      }
      return null;
    }
    function context(v, ctx, stage) {
      const ph = phaseOf(v, stage, ctx);
      ctx.ladderNeed = ph?.need && !ph.need.missing ? ph.need : false;
      const gap = 3 * (cfgOf().intervalMs ?? 5000);
      if (ctx.live) {
        if (!liveAt || ctx.now - liveAt > gap)
          session++;
        liveAt = ctx.now;
      } else
        liveAt = 0;
      const cf = ctx.mods?.cdFarm;
      if (!cf)
        return;
      const lad = { rates: null, plan: null, income: null, held: null, session: LOAD + ":" + session };
      try {
        lad.held = cf.farmUnits ?? null;
      } catch {}
      if (cf.cfg?.building === "auto") {
        const mm = ctx.mem(NAME), m = mm.get();
        if (cf.cfg.autoStart) {
          if (m.off || !m.onAt)
            mm.set({ off: null, onAt: ctx.now });
        } else if (!m.off && (m.armed || m.onAt))
          mm.set({ off: { why: offWhy(m.onAt), session: lad.session } });
      }
      try {
        lad.rates = cf.rates?.() ?? null;
      } catch {}
      try {
        const ev = cf.evaluate?.();
        lad.plan = ev?.plan ?? null;
        lad.income = ev?.income ?? null;
        lad.gate = ev?.idle ? ev.gate + ": " + ev.reason : null;
      } catch {}
      ctx.ladder = lad;
    }
    function decide(v, ctx, out) {
      const c = cfgOf(), stage = out.stage;
      const ph = phaseOf(v, stage, ctx);
      if (!ph)
        return { wait: "no stage yet" };
      const waits = [], alerts = [];
      if (ph.need?.missing) {
        out.cdNeed = false;
        return { wait: "off: no tech named " + ph.need.missing + " in the catalog (the game changed?)", readout: { phase: ph.key, alerts: ["no tech named " + ph.need.missing] } };
      }
      const lad = ctx.ladder ?? {};
      const cycles = lad.rates?.cyclesh15 > 0 ? lad.rates.cyclesh15 : ctx.cyclesPerHour ?? c.cyclesPerHour;
      const incomeH = lad.income > 0 ? lad.income / 100 : out.rule?.income ?? null;
      const batch = incomeH > 0 && cycles > 0 ? M.bestBatch(LT.tables.batchType, 0, incomeH, cycles).k : null;
      const spare = c.ladderSpareAcres;
      if (ph.ladder) {
        const cf0 = ctx.mods?.cdFarm, inRun = !!(cf0 && (cf0.running || cf0.active));
        const held = lad.held, farmId0 = v.idB("Farm");
        const heldAll = held ? Object.values(held).reduce((a, n) => a + (n > 0 ? n : 0), 0) : 0;
        const farms = inRun && !held ? 0 : v.owned("Farm") - (held?.[farmId0] ?? 0);
        if (ctx.retailFailPath)
          alerts.push("fail path: CD from Wooden Frames");
        else if (farms > 0)
          waits.push(farms + " Farms owned: the ladder needs 0 (each one raises the next Farm price by $2.05)");
        const want = (batch ?? 1) + spare;
        if (!inRun && v.freeAcres + heldAll < want)
          waits.push("free acres " + (v.freeAcres + heldAll) + " < batch " + (batch ?? "?") + " + spare " + spare);
        if (waits.length) {
          ph.need = false;
          ph.arm = false;
        }
        const units = lad.plan?.units ?? [];
        const farmId = v.idB("Farm");
        if (!ctx.retailFailPath && units.length && (!units.some((u) => u.b === farmId) || units.length > 2)) {
          alerts.push("CD Farm plan is " + units.map((u) => u.n + " " + u.name).join(" + ") + ", not Farm-only (or Farm + 1 type): check Farms owned and the Wooden Frame reserve");
        }
      }
      if (ph.need !== undefined)
        out.cdNeed = ph.need;
      const need = ph.need || (ph.need === undefined ? out.nextUnlock : null);
      const measured = lad.rates ? lad.rates.cdh15 ?? lad.rates.cdhAll ?? null : null;
      const model = out.rule?.cdPerHour ?? null;
      const readout = {
        phase: ph.key,
        need: need ? need.name + " " + fmt(need.cd) + " CD (" + fmt(Math.max(0, need.cd - v.cd)) + " to go)" : "none",
        cdPerHour: { measured: measured == null ? null : Math.round(measured), model: model == null ? null : Math.round(model) },
        tWallHours: { measured: measured > 0 ? +(WALL_CD / measured).toFixed(1) : null, model: model > 0 ? +(WALL_CD / model).toFixed(1) : null },
        batch,
        alerts
      };
      if (ph.why)
        waits.push(ph.why);
      const cf = ctx.mods?.cdFarm;
      if (!cf?.cfg) {
        waits.push("CD Farm is not loaded");
        return { wait: waits.join("; "), readout };
      }
      if (lad.gate)
        readout.auto = lad.gate;
      const m = ctx.mem(NAME).get(), fc = cf.cfg, isAuto = fc.building === "auto";
      if (!isAuto) {
        alerts.push("CD Farm Building is " + fc.building + ", not Auto: Core plan leaves it as you set it");
        return { wait: waits.join("; ") || undefined, readout };
      }
      if (ph.pause && fc.autoStart && m.paused !== ph.key) {
        const key = ph.key;
        return {
          wait: waits.join("; ") || undefined,
          readout,
          action: {
            id: "ladder:pause:" + key,
            text: "CD Farm: pause Auto (" + ph.why + ")",
            run: async () => {
              const ok = cf.pauseAuto();
              ctx.mem(NAME).set({ paused: key, off: { why: "ladder" } });
              return ok ? true : null;
            }
          }
        };
      }
      const want = { land: "off", pace: ph.ladder ? c.ladderPaceD : c.ladderPace, reserveAcres: spare };
      if (batch && !(typeof fc.batch === "number" && Math.abs(batch - fc.batch) < 2))
        want.batch = batch;
      if ((stage === "D" || stage === "END") && !ctx.retailFailPath)
        want.maxTypes = 1;
      const sid = lad.session, off = m.off;
      if (ph.arm && !fc.autoStart) {
        if (!off || off.why === "ladder" && m.paused !== ph.key)
          want.autoStart = true;
        else if (off.why === "user")
          alerts.push("Auto was switched off by you: Core plan does not switch it back on (switch it on in CD Farm)");
        else if (off.session !== sid)
          want.autoStart = true;
        else
          alerts.push("Auto was switched off (" + (off.why === "pause" ? "Alt+Shift+X" : off.why === "error" ? "its own error stop" : off.why === "dry" ? "its dry run" : "the Stage C pause") + "): Core plan switches it on again only after it resumes Live");
      }
      const rej = m.rejected ?? {}, diff = {};
      for (const [k, x] of Object.entries(want)) {
        if (fc[k] === x)
          continue;
        if (Object.prototype.hasOwnProperty.call(rej, k) && rej[k] === x) {
          alerts.push("CD Farm did not take " + k + " " + x + " (read back after importCfg); not retried until the wanted value changes");
          continue;
        }
        diff[k] = x;
      }
      const keys = Object.keys(diff).sort(), sig = keys.map((k) => k + "=" + diff[k]).join(",");
      readout.tune = keys.length ? diff : "in sync";
      const phKey = ph.key;
      if (keys.length) {
        if (cf.running || cf.active)
          waits.push("settings wait for the CD Farm run to end (" + keys.join(", ") + ")");
        else {
          const text = "CD Farm settings: " + keys.map((k) => k + " " + diff[k]).join(", ");
          return {
            wait: waits.join("; ") || undefined,
            readout,
            action: {
              id: "ladder:tune:" + sig,
              text,
              run: async () => {
                if (cf.running || cf.active)
                  return null;
                try {
                  cf.importCfg({ cfg: diff });
                } catch {
                  return null;
                }
                const bad = keys.filter((k) => cf.cfg[k] !== diff[k]);
                const mm = ctx.mem(NAME), r = { ...mm.get().rejected ?? {} };
                for (const k of keys) {
                  if (bad.includes(k))
                    r[k] = diff[k];
                  else
                    delete r[k];
                }
                const patch = { rejected: r };
                if (diff.autoStart && !bad.includes("autoStart"))
                  Object.assign(patch, { armed: phKey, off: null, onAt: ctx.now });
                mm.set(patch);
                return bad.length ? false : true;
              }
            }
          };
        }
      }
      if (ph.arm && !fc.autoStart && need)
        waits.push("Auto is off while " + need.name + " needs CD: switch it on in CD Farm");
      return { wait: waits.join("; ") || undefined, readout };
    }
    cp.addDirector({
      name: NAME,
      order: 60,
      defaults: core.plans.copy(LT.defaults),
      context,
      decide,
      duties: () => [{ duty: "CD farm per stage: need, Auto tuning, Stage C pause, Stage D Farm ladder gates", owner: "Core plan", done: true }]
    });
  }

  // src/core-plan/directors/cadence.js
  function registerCadenceDirectors(cp, core) {
    const W = typeof window !== "undefined" ? window : globalThis;
    const cfg = cp.cfg;
    const REGION = 0, TPH = 7200;
    const HOUR = 3600000, SIX = 6 * HOUR;
    const COURIER_CU = 1e4;
    const usd = (c) => "$" + (c / 100).toLocaleString("en-US", { maximumFractionDigits: 0 });
    const num = core.ui.num;
    const usd2 = (c) => "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const PC = core.plans.current().core, PD = PC.directors;
    const NEVER = PD.cadence.tables.never;
    const LATEGAME_NEVER = PD.cadence.tables.lategameNever ?? [];
    const UNLOCKS = PC.unlocks;
    const TARGETS = PD.cadence.tables.targets;
    const tickOf = (v, ctx) => ctx.tick ?? v.mutTick ?? 0;
    const deals = (ctx) => Array.isArray(ctx.deals) ? ctx.deals : [];
    const unit = (d) => d.price / Math.max(1, d.amount);
    const stockOf = (v, i) => v.st.stock?.[REGION]?.[i] ?? v.st.items?.[i] ?? 0;
    const itemName = (v, i) => v.C.items[i]?.name ?? "item " + i;
    const RARE_NEVER = ["Manifest Seal", "Trade Secret", "Lockwire"];
    const neverIds = (v, out) => new Set([...out?.finished || out?.stage === "END" || v.unlocked("Refinery") ? [...NEVER, ...LATEGAME_NEVER] : NEVER, ...RARE_NEVER].map((n) => v.idI(n)).filter((i) => i != null));
    function activeFills(v, ctx) {
      const t = tickOf(v, ctx), board = deals(ctx);
      return Object.entries(v.st.standing_fills ?? {}).map(([id, f]) => ({ deal: +id, ...f, bid: board.find((d) => d.id === +id) ?? null })).filter((f) => (f.region ?? REGION) === REGION && f.bid && (f.expires_at ?? f.bid.expires_at ?? 0) > t).map((f) => ({ ...f, left: (f.expires_at ?? f.bid.expires_at) - t }));
    }
    function consumption(v) {
      const per = {};
      for (const g of v.groups) {
        if (!g.count || g.recipe == null)
          continue;
        const rc = v.C.recipes[g.recipe];
        if (!rc?.ticks)
          continue;
        const runs = g.work?.find((w) => w.recipe === g.recipe)?.runs ?? g.count;
        for (const i of rc.inputs ?? [])
          per[i.item] = (per[i.item] ?? 0) + runs * i.amount * TPH / rc.ticks;
      }
      return per;
    }
    function nextBuilds(v, rule, n) {
      const need = rule?.need ?? {};
      const out = [];
      for (const [k, name] of [["workshops", "Workshop"], ["sawmills", "Sawmill"], ["camps", "Lumber Camp"]]) {
        for (let i = 0;i < (need[k] ?? 0) && out.length < n; i++)
          out.push(name);
      }
      while (out.length < n)
        out.push("Workshop");
      return out;
    }
    const kitOf = (v, names) => {
      const k = {};
      for (const n of names) {
        const b = v.bld(v.idB(n));
        for (const it of [...b.default_kit ?? [], ...b.build_items ?? []])
          k[it.item] = (k[it.item] ?? 0) + it.amount;
      }
      return k;
    };
    function keepLine(v, rule, item, use = consumption(v), out = null) {
      const kit = kitOf(v, nextBuilds(v, rule, cfg.sellKitBuilds))[item] ?? 0;
      const target = TARGETS.find(([n]) => v.idI(n) === item)?.[1] ?? 0;
      const lgKeep = (out?.finished === true || out?.stage === "END" || v.unlocked("Refinery")) && !core.achievements?.isUnlocked?.(v.st, 20) && (v.catalog?.goods?.all ?? []).includes(item) ? 1 : 0;
      return Math.ceil(Math.max(2 * kit, cfg.sellKeepHours * (use[item] ?? 0), target, lgKeep));
    }
    const storeItems = (v) => [...new Set(v.groups.filter((g) => g.building === v.idB("Retail Store")).flatMap((g) => g.assortment ?? []))];
    const shelfHours = (f, i) => {
      const g = f?.goods?.find((x) => x.id === i);
      return g ? cp._retail.shelfHours(g, f.share) : Infinity;
    };
    function apOwnsSlot(ctx) {
      const eg = ctx.mods?.earlyGame;
      return !!(eg && eg.running && eg.cfg?.autoShipCotton !== false);
    }
    function bidOk(v, ctx, d) {
      return d.side === "Sell" && (d.region ?? REGION) === REGION && d.amount >= cfg.slotLotMin && d.expires_at - tickOf(v, ctx) >= cfg.slotMinMinutes * 120;
    }
    function slotFills(v, ctx) {
      const t = tickOf(v, ctx), board = deals(ctx), armed = ctx.mem("slot").get().armed ?? {};
      return Object.entries(v.st.standing_fills ?? {}).map(([id, f]) => {
        const deal = +id, bid = board.find((d) => d.id === deal) ?? null, exp = f.expires_at ?? bid?.expires_at ?? null;
        const here = (f.region ?? REGION) === REGION;
        return { ...f, deal, bid, here, mine: here ? armed[deal] ?? null : null, left: exp == null ? null : exp - t };
      });
    }
    const setArmed = (m, fn) => {
      const a = { ...m.get().armed ?? {} };
      fn(a);
      m.set({ armed: a });
    };
    function slotDecide(v, ctx, out) {
      const farms = v.owned("Farm");
      if (farms > 0 && apOwnsSlot(ctx))
        return { wait: "Autopilot keeps the Cotton slot", readout: "Autopilot keeps the Cotton slot (autoShipCotton)" };
      if (!deals(ctx).length)
        return { wait: "market board not loaded (open the Market page once)" };
      const m = ctx.mem("slot"), rearm = cfg.slotRearmMinutes * 120, fills = slotFills(v, ctx);
      const cotton = v.idI("Cotton"), never = neverIds(v, out), use = consumption(v);
      const expired = (f) => f.left != null && f.left <= 0;
      const ours = fills.filter((f) => f.mine), oursDone = (f) => !f.bid || expired(f) || f.left <= rearm;
      for (const f of ours.filter((x) => x.mine.mode === "surplus" && !oursDone(x))) {
        const it = f.mine.item, spare = stockOf(v, it) - keepLine(v, out.rule, it, use, out);
        if (spare > 0 && !use[it] && !never.has(it))
          continue;
        const why = never.has(it) || use[it] ? "engine input now" : "at the keep line";
        return {
          action: {
            id: "slot:stop:" + f.deal,
            text: "stop auto-ship slot: " + itemName(v, it) + " (" + why + ")",
            steps: [{ msg: { type: "StopFilling", deal: f.deal }, until: (x) => {
              const ok = !x.st.standing_fills?.[f.deal];
              if (ok)
                setArmed(m, (a) => delete a[f.deal]);
              return ok;
            } }]
          }
        };
      }
      const live = ours.find((f) => !oursDone(f));
      if (live)
        return { readout: "slot: " + itemName(v, live.mine.item) + " bid #" + live.deal + ", " + Math.floor(live.left / 120) + " min left" };
      const user = fills.find((f) => !f.mine && !expired(f));
      if (user) {
        const txt = "slot held by user fill #" + user.deal + (user.bid ? " (" + itemName(v, user.bid.item) + ")" : "") + (user.left != null ? ", " + Math.floor(user.left / 120) + " min left" : "");
        return { wait: txt, readout: txt };
      }
      let pick = null, why = "", mode = "cotton", amount = null;
      if (farms > 0) {
        pick = deals(ctx).filter((d) => d.item === cotton && bidOk(v, ctx, d)).sort((a, z) => unit(z) - unit(a))[0] ?? null;
        why = pick ? "Cotton @ " + usd2(unit(pick)) : "no Cotton bid with a lot >= " + num(cfg.slotLotMin) + " and >= " + cfg.slotMinMinutes + " min left";
      } else {
        if (ctx.retailOk !== true)
          return { wait: "no Farms: slot left empty until retail sells (5.2)" };
        const cands = deals(ctx).filter((d) => !never.has(d.item) && d.item !== cotton && !use[d.item] && bidOk(v, ctx, d)).map((d) => ({ d, spare: Math.floor(stockOf(v, d.item) - keepLine(v, out.rule, d.item, use)) })).filter((c) => c.spare > 0).sort((a, z) => z.spare * unit(z.d) - a.spare * unit(a.d));
        pick = cands[0]?.d ?? null;
        mode = "surplus";
        amount = cands[0] ? Math.max(1, cands[0].spare) : null;
        why = pick ? "surplus " + num(amount) + " " + itemName(v, pick.item) + " @ " + usd2(unit(pick)) : "no surplus item with a bid: slot left empty";
      }
      if (!pick)
        return { wait: why };
      const stale = fills.filter((f) => f.here && f.deal !== pick.id && (f.mine || expired(f))).map((f) => f.deal);
      const steps = stale.map((id) => ({ msg: { type: "StopFilling", deal: id }, until: (x) => {
        const ok = !x.st.standing_fills?.[id];
        if (ok)
          setArmed(m, (a) => delete a[id]);
        return ok;
      } }));
      const item = pick.item;
      steps.push({
        msg: { type: "KeepFilling", deal: pick.id, region: REGION, amount },
        until: (x) => {
          const ok = !!x.st.standing_fills?.[pick.id];
          if (ok)
            setArmed(m, (a) => {
              a[pick.id] = { item, mode };
            });
          return ok;
        }
      });
      return { action: { id: "slot:" + pick.id, text: "auto-ship slot: " + why + (stale.length ? " (re-arm)" : ""), steps } };
    }
    function sellPlan(v, ctx, out) {
      const never = neverIds(v, out), cotton = v.idI("Cotton"), wood = v.idI("Wood");
      const use = consumption(v), rf = ctx.retail, t = tickOf(v, ctx);
      const filled = new Set(Object.keys(v.st.standing_fills ?? {}).map(Number));
      const jobs = ctx.sellJobs ?? [];
      const jobItems = new Set(jobs.map((j) => j.item)), jobDeals = new Set(jobs.map((j) => j.deal));
      const cool = ctx.mem?.("sell").get().cool ?? {}, now = ctx.now ?? 0;
      const kind = (i) => {
        if (never.has(i) || i === cotton || i === wood)
          return null;
        const it = v.C.items[i];
        if (!it)
          return null;
        if (it.category === "Raw")
          return "raw";
        if (/ Sheet$/.test(it.name))
          return "sheet";
        const g = rf?.share != null && storeItems(v).includes(i) ? rf.goods?.find((x) => x.id === i) : null;
        if (g) {
          const dem = cp._retail.demandH(g, rf.share, rf.demandMult ?? 1);
          if (g.outTick * TPH >= dem && g.stock >= cfg.sellSaturatedHours * dem)
            return "saturated shelf";
        }
        return null;
      };
      const best = {};
      for (const d of deals(ctx)) {
        if (d.side !== "Sell" || (d.region ?? REGION) !== REGION || filled.has(d.id) || d.expires_at - t < cfg.slotMinMinutes * 120)
          continue;
        if (!kind(d.item) || jobItems.has(d.item) || jobDeals.has(d.id) || (cool[d.id] ?? 0) > now)
          continue;
        if (!best[d.item] || unit(d) > unit(best[d.item]))
          best[d.item] = d;
      }
      const out2 = [];
      for (const d of Object.values(best)) {
        const keep = keepLine(v, out?.rule, d.item, use, out), load = Math.floor(COURIER_CU / Math.max(1, v.C.items[d.item]?.cargo_weight || 1));
        const spare = stockOf(v, d.item) - keep;
        if (spare < load)
          continue;
        out2.push({ deal: d.id, item: d.item, name: itemName(v, d.item), kind: kind(d.item), keep, spare, unit: unit(d), value: spare * unit(d) });
      }
      return out2.sort((a, z) => z.value - a.value);
    }
    function sellDecide(v, ctx, out) {
      const as = ctx.mods?.autoSell, mem = ctx.mem("sell"), mine = mem.get().mine ?? [];
      const never = neverIds(v, out), use = consumption(v);
      if (as && ctx.live)
        for (const j of (ctx.sellJobs ?? []).filter((x) => mine.includes(x.deal))) {
          if (never.has(j.item)) {
            return {
              action: {
                id: "sell:stop:" + j.deal,
                text: "stop auto ship " + itemName(v, j.item) + " (engine input now)",
                run: async () => {
                  try {
                    as.stop(j.deal);
                    mem.set({ mine: (mem.get().mine ?? []).filter((d) => d !== j.deal) });
                    return true;
                  } catch {
                    return null;
                  }
                }
              }
            };
          }
          const keep = keepLine(v, out?.rule, j.item, use, out), had = j.keep ?? 0;
          if (keep > Math.ceil(had * 1.02)) {
            return {
              action: {
                id: "sell:keep:" + j.deal + ":" + keep,
                text: "auto ship " + itemName(v, j.item) + ": keep " + num(had) + " -> " + num(keep),
                run: async () => {
                  try {
                    as.start({ deal: j.deal, total: j.left ?? null, keep, fullLoads: j.fullLoads ?? true });
                  } catch {
                    return null;
                  }
                  return (as.jobs?.() ?? []).some((x) => x.deal === j.deal && x.keep >= keep) ? true : null;
                }
              }
            };
          }
        }
      const plan = sellPlan(v, ctx, out);
      const readout = plan.map((p) => p.name + " #" + p.deal + " keep " + num(p.keep) + " spare " + num(p.spare) + " (" + p.kind + ")");
      if (!plan.length)
        return { readout: [] };
      if (!as)
        return { wait: "Auto ship (autoSell) is not loaded", readout };
      if (!ctx.live)
        return { wait: "dry run: would auto ship " + plan[0].name + " above " + num(plan[0].keep), readout };
      const p = plan[0];
      return {
        readout,
        action: {
          id: "sell:" + p.deal,
          text: "auto ship " + p.name + " @ " + usd2(p.unit) + ", keep " + num(p.keep) + ", full loads",
          run: async () => {
            try {
              as.start({ deal: p.deal, total: null, keep: p.keep, fullLoads: true });
            } catch {
              return null;
            }
            const ok = (as.jobs?.() ?? []).some((j) => j.deal === p.deal);
            if (ok)
              mem.set({ mine: [...new Set([...mem.get().mine ?? [], p.deal])] });
            return ok ? true : null;
          }
        }
      };
    }
    function tickPeriods(m, now) {
      const o = m.get(), fired = { hourly: false, six: false }, patch = {};
      const specs = [["hourly", "hLast", HOUR, "hFires"], ["six", "sLast", SIX, "sFires"]];
      for (const [k, last, per, cnt] of specs) {
        const l = o[last];
        if (l == null || now - l >= per) {
          fired[k] = true;
          patch[last] = l == null ? now : now - (now - l) % per;
          patch[cnt] = (o[cnt] ?? 0) + 1;
        }
      }
      if (Object.keys(patch).length)
        m.set(patch);
      return fired;
    }
    const chk = (id, ok, why) => ({ id, ok, why });
    function powerLoad(v) {
      let mw = 0;
      for (const g of v.groups)
        if (!g.paused && g.count > 0)
          mw += (v.bld(g.building).draws?.power ?? 0) * g.count;
      return mw;
    }
    function hourlyChecks(v, ctx, out) {
      const c = [];
      const lr = ctx.mods?.labRunner;
      if (v.owned("Manufacturing Lab") > 0)
        c.push(chk("lab", !!(lr?.running && lr.cfg?.dryRun === false), !lr ? "Lab runner not loaded" : !lr.running ? "Lab runner stopped" : lr.cfg?.dryRun !== false ? "Lab runner is a dry run" : "Lab runner live"));
      if (v.owned("Farm") > 0 && !deals(ctx).length)
        c.push(chk("autoship", null, "market board not loaded (open the Market page once)"));
      else if (v.owned("Farm") > 0) {
        const f = activeFills(v, ctx).sort((a, z) => z.left - a.left)[0];
        c.push(chk("autoship", !!f && f.left >= cfg.slotRearmMinutes * 120, !f ? "no auto-ship running" : itemName(v, f.bid.item) + " auto-ship, " + Math.floor(f.left / 120) + " min left"));
      }
      const au = ctx.mods?.autoUtil, sub = v.st.subscriptions?.[REGION]?.power ?? 0;
      const pm = core.powerMeasure("power", REGION, v.st, v.catalog, ctx.tick ?? 0, ctx.contracts ?? [], [], null, au?.conf?.contractLeadMin ?? 30);
      const need = Math.max(0, Math.ceil(pm.need - 0.000000001));
      if (pm.load > 0)
        c.push(chk("power", !!au?.conf?.power?.on && sub >= need, (au?.conf?.power?.on ? "Auto power on" : "Auto power off") + ", " + sub + " MW subscribed" + (pm.imported > 0 ? " + " + pm.imported + " MW bought" : "") + " for " + pm.load + " MW load" + (pm.waiting > 0 ? " + " + pm.waiting + " MW waiting" : "") + ": " + need + " MW needed" + (pm.ending > 0 ? " (" + pm.ending + " MW of contracts end within 30 min)" : "")));
      const floor = sub * 12000 * (core?.powerPriceMult?.() ?? 1);
      c.push(chk("cash", v.money >= floor, "money " + usd(v.money) + (v.money >= floor ? " >= " : " < ") + "bill floor " + usd(floor) + " (2 h of bills)"));
      if (out.stage === "D" || out.stage === "END") {
        const rf = ctx.retail;
        if (!rf?.goods)
          c.push(chk("shelves", null, "retail board unreadable"));
        else if (rf.share == null)
          c.push(chk("shelves", null, "retail share unknown"));
        else {
          const low = storeItems(v).filter((i) => shelfHours(rf, i) < cfg.shelfHours);
          c.push(chk("shelves", !low.length, low.length ? "under " + cfg.shelfHours + " h: " + low.map((i) => itemName(v, i)).join(", ") : "every shelf >= " + cfg.shelfHours + " h"));
        }
      }
      return c;
    }
    function sixHourChecks(v, ctx, out) {
      const r = out.rule, c = [];
      c.push(chk("land", !!r, r ? "land rule: last acre #" + r.lastAcre + ", T_wall " + (+r.tWall).toFixed(1) + " h, " + (r.acresToBuy ?? 0) + " acres to buy" : "land rule unavailable"));
      const fm = cp._lab.freeModules(v);
      c.push(chk("modules", !fm.length, fm.length ? fm.length + " module(s) not installed: " + fm.map((d) => d.name ?? "#" + d.id).join(", ") : "all modules installed"));
      const builds = nextBuilds(v, r, cfg.kitWaveBuilds), kit = kitOf(v, builds);
      const short = Object.entries(kit).filter(([i, n]) => stockOf(v, +i) < n);
      c.push(chk("kit", !short.length, short.length ? "next wave (" + builds.join(", ") + ") short of " + short.map(([i, n]) => num(n - stockOf(v, +i)) + " " + itemName(v, +i)).join(", ") : "kit stock covers the next " + builds.length + " builds"));
      const we = ctx.worldEvents, ago = we ? Math.max(0, (ctx.now ?? Date.now()) - we.at) : 0;
      c.push(chk("world", null, we ? "world events: last WorldEvents message " + (ago < HOUR ? Math.round(ago / 60000) + " min" : (ago / HOUR).toFixed(1) + " h") + " ago: " + String(we.raw).slice(0, 200) : "no WorldEvents message seen"));
      return c;
    }
    function cadenceDecide(v, ctx, out) {
      const o = ctx.mem("cadence").get(), fired = ctx.cadenceFired ?? { hourly: false, six: false };
      const evaluated = { hourly: !!fired.hourly || !o.hourly, six: !!fired.six || !o.six };
      const hourly = evaluated.hourly ? hourlyChecks(v, ctx, out) : o.hourly;
      const six = evaluated.six ? sixHourChecks(v, ctx, out) : o.six;
      const failing = [...hourly, ...six].filter((x) => x.ok === false);
      return { readout: { fired, evaluated, fires: { hourly: o.hFires ?? 0, six: o.sFires ?? 0 }, failing: failing.map((x) => x.id + ": " + x.why), hourly, six, at: o.at ?? null } };
    }
    function cadenceSettle(prev, m, now, notify = (...a) => core?.notify?.(...a)) {
      const rc = prev?.readouts?.cadence;
      if (!rc?.evaluated || !rc.evaluated.hourly && !rc.evaluated.six)
        return null;
      const o = m.get(), patch = { at: now };
      if (rc.evaluated.hourly)
        patch.hourly = rc.hourly;
      if (rc.evaluated.six)
        patch.six = rc.six;
      const failing = [...patch.hourly ?? o.hourly ?? [], ...patch.six ?? o.six ?? []].filter((x) => x.ok === false);
      const ids = failing.map((x) => x.id).sort(), fresh = ids.filter((id) => !(o.notified ?? []).includes(id));
      if (fresh.length)
        try {
          notify("CP", "Core plan check failing", failing.filter((x) => fresh.includes(x.id)).map((x) => x.why).join("; "));
        } catch {}
      m.set({ ...patch, notified: ids });
      return { ids, fresh };
    }
    const canSaveDesign = (st, recipe) => Object.keys(st?.designs?.[recipe] ?? st?.designs?.[String(recipe)] ?? {}).length < (st?.premium ? 10 : 4);
    function offlinePlan(v, hours, opts = {}) {
      const premium = opts.premium ?? !!v.st.premium, cap = premium ? 168 : 24, list = [], sends = [];
      const add = (id, ok, text) => list.push({ id, ok, text });
      add("cap", hours <= cap, hours <= cap ? hours + " h is inside the " + cap + " h offline cap" : hours + " h is over the " + cap + " h offline cap (" + (premium ? "premium" : "free plan") + "): production stops after " + cap + " h");
      const queue = v.st.research_queue ?? [], busyB = v.research?.building ?? null;
      const pending = new Set([busyB, ...queue.map((q) => q.building)].filter((b) => b != null));
      const retailGo = opts.retailOk === true;
      let cd = v.cd;
      const stock = { ...v.st.stock?.[REGION] ?? {} };
      const tech = (b) => v.N.techs.find((t) => t.building === b);
      const affordable = (b) => {
        const t = tech(b);
        if (!t || cd < t.cost)
          return false;
        return (v.bld(b).build_items ?? []).every((i) => (stock[i.item] ?? 0) >= i.amount);
      };
      const take = (b) => {
        cd -= tech(b).cost;
        for (const i of v.bld(b).build_items ?? [])
          stock[i.item] = (stock[i.item] ?? 0) - i.amount;
      };
      const reqOk = (b, allowPending) => {
        const t = tech(b);
        if (!t || t.requires == null)
          return !!t;
        return v.st.unlocked_buildings?.includes(t.requires) || v.C.buildings[t.requires]?.name === "Lumber Camp" || allowPending && pending.has(t.requires);
      };
      const names = [];
      if (premium) {
        let slots = 5 - queue.length - (busyB != null ? 1 : 0), idle = busyB == null;
        for (const n of UNLOCKS) {
          const b = v.idB(n);
          if (b == null || v.unlocked(n) || pending.has(b) || slots <= 0)
            continue;
          if (n === "Oil Rig" && !(idle && retailGo))
            break;
          if (!reqOk(b, true) || !affordable(b))
            break;
          sends.push({ type: idle ? "StartTech" : "QueueTech", building: b, region: REGION });
          take(b);
          pending.add(b);
          names.push(n);
          slots--;
          idle = false;
        }
      } else if (busyB == null) {
        const due = UNLOCKS.filter((n) => n !== "Oil Rig" || retailGo).map((n) => v.idB(n)).filter((b) => b != null && !v.unlocked(v.C.buildings[b].name) && reqOk(b, false) && affordable(b)).sort((a, z) => (tech(z)?.ticks ?? 0) - (tech(a)?.ticks ?? 0));
        if (due.length) {
          sends.push({ type: "StartTech", building: due[0], region: REGION });
          names.push(v.C.buildings[due[0]].name);
        }
      }
      const busyName = busyB != null ? v.C.buildings[busyB]?.name ?? "building " + busyB : null;
      const oilWaits = !retailGo && !v.unlocked("Oil Rig") && UNLOCKS.slice(0, 2).every((n) => v.unlocked(n));
      add("unlock", names.length > 0 || busyB != null || oilWaits || UNLOCKS.every((n) => v.unlocked(n)), names.length ? (premium ? "queue " : "start ") + names.join(" -> ") : busyName ? "research running: " + busyName : UNLOCKS.every((n) => v.unlocked(n)) ? "all three unlocks are in" : oilWaits ? "Oil Rig waits for the retail checkpoint" : "no unlock can start (CD, prototype or prerequisite missing)");
      const mw = v.st.subscriptions?.[REGION]?.power ?? 0, pm = core?.powerPriceMult?.() ?? 1, need = mw * 6000 * pm * hours;
      add("cash", v.money >= need, "cash " + usd(v.money) + (v.money >= need ? " >= " : " < ") + mw + " MW x $" + +(60 * pm).toFixed(2) + " x " + hours + " h = " + usd(need));
      if (v.owned("Retail Store") > 0) {
        const rf = opts.retail?.goods ? opts.retail : null, items = storeItems(v);
        const low = rf ? items.filter((i) => shelfHours(rf, i) < hours) : [];
        if (rf && rf.share == null)
          add("shelves", null, "retail share unknown: stock the shelves for " + hours + " h");
        else
          add("shelves", rf ? !low.length : null, !rf ? "retail board unreadable: stock the shelves for " + hours + " h" : low.length ? "shelves run dry before " + hours + " h: " + low.map((i) => itemName(v, i)).join(", ") : "every shelf holds " + hours + " h");
      } else
        add("shelves", true, "no Retail Store yet");
      add("autoship", true, "auto-ship and distributor sales stop while away");
      return { hours, premium, capHours: cap, ok: list.every((x) => x.ok !== false), checklist: list, sends };
    }
    let memRef = null;
    function offline(hours) {
      const w = core.walk(true);
      if (!w?.st || !w.catalog)
        return { error: "game state not readable" };
      const v = cp._view(w.st, w.catalog, w.deals ?? []);
      let retail = null;
      try {
        const j = w.engine?.retailJson?.();
        retail = cp._retail.facts(v, { retailBoard: typeof j === "string" ? JSON.parse(j) : j });
      } catch {}
      const cm = memRef?.("cadence").get() ?? {};
      return offlinePlan(v, +hours, { retail, retailOk: cm.retailOk ?? null });
    }
    const lastPaused = new Map;
    const drawOf = (v, g) => v.bld(g.building).draws?.power ?? 0;
    const powerHave = (v) => v.st.subscriptions?.[REGION]?.power ?? 0;
    const boughtPower = (v, ctx) => core?.bought ? core.bought("power", REGION, v.st, ctx.contracts) : 0;
    function resumeObserve(v, m, ctx = {}) {
      const before = v.groups.reduce((a, g) => a + (lastPaused.get(g.id) === false ? drawOf(v, g) * g.count : 0), 0), have = powerHave(v), bought = boughtPower(v, ctx);
      const billShort = ctx.mods?.autoUtil?.conf?.power?.on !== true && have + bought < before || v.money < Math.max(have, before - bought) * 1000 * 2;
      const sent = ctx.pauseSent ?? {}, grace = (cfg.resumeGraceMin ?? 2) * 60000;
      const o = m.get(), bill = new Set(o.bill ?? []), user = new Set(o.user ?? []);
      let changed = false;
      for (const g of v.groups) {
        const prev = lastPaused.get(g.id);
        if (g.paused && prev !== true && !bill.has(g.id) && !user.has(g.id)) {
          (prev === false && billShort && drawOf(v, g) > 0 && !(ctx.now - sent[g.id] < grace) ? bill : user).add(g.id);
          changed = true;
        }
        if (!g.paused) {
          const d1 = bill.delete(g.id), d2 = user.delete(g.id);
          if (d1 || d2)
            changed = true;
        }
        lastPaused.set(g.id, !!g.paused);
      }
      if (changed)
        m.set({ bill: [...bill], user: [...user] });
    }
    function keptPaused() {
      try {
        const a = JSON.parse(W.localStorage?.getItem("earlyGame.v2") ?? "null")?.keptPaused;
        return Array.isArray(a) ? a.map(Number) : [];
      } catch {
        return [];
      }
    }
    function resumeDecide(v, ctx) {
      if (!ctx.mem)
        return null;
      const bo = ctx.mem("buildout").get(), em = ctx.mem("endgame").get();
      const mine = new Set([...bo.kilnMine ?? [], ...bo.ftMine ?? [], ...em.egMine ?? [], ...ctx.apKept ?? []]);
      const bill = new Set(ctx.mem("resume").get().bill ?? []);
      const list = v.groups.filter((g) => g.paused && g.count > 0 && bill.has(g.id) && !mine.has(g.id));
      if (!list.length)
        return null;
      const eg = ctx.mods?.earlyGame;
      if (eg?.running && eg.cfg?.resumePaused !== false)
        return { wait: "Autopilot resumes the " + list.length + " bill-paused group(s) while it runs" };
      const have = powerHave(v), bought = boughtPower(v, ctx), load = powerLoad(v), waits = [], autoOn = ctx.mods?.autoUtil?.conf?.power?.on === true;
      for (const g of list) {
        const mw = drawOf(v, g) * g.count, name = '"' + (g.name ?? v.bld(g.building).name) + '"';
        if (!autoOn && have + bought < load + mw) {
          waits.push(name + " is paused (unpaid bill?): power subscription " + have + " MW" + (bought > 0 ? " + " + bought + " MW bought" : "") + " < " + (load + mw) + " MW with it");
          continue;
        }
        const need = Math.max(1e4, (Math.max(have, load - bought) + mw) * 1000 * 6) + mw * 1000;
        if (v.money < need) {
          waits.push(name + " is paused (unpaid bill?): waiting for cash " + usd(v.money) + " / " + usd(need) + " to resume");
          continue;
        }
        return {
          action: {
            id: "resume:" + g.id,
            text: "resume " + name + " (paused by an unpaid bill, bills affordable again)",
            steps: [{ msg: { type: "SetPaused", group: g.id, paused: false }, until: (x) => !x.groups.find((y) => y.id === g.id)?.paused }]
          }
        };
      }
      return { wait: waits.join(" | ") };
    }
    const UTIL_LOAD = Math.random().toString(36).slice(2, 8);
    let utilSession = 0, utilLiveAt = 0;
    function utilOffWhy(util, list) {
      let stopAt = 0;
      for (let i = list.length - 1;i >= 0; i--) {
        const e = list[i];
        if (e.mod === "--" && /^stop all/.test(e.text)) {
          stopAt = e.t;
          continue;
        }
        if (e.mod !== "AU")
          continue;
        if (e.text === "Auto " + util + " on")
          return null;
        if (e.text.startsWith("Auto " + util + " switched off"))
          return "error";
        if (e.text === "Auto " + util + " off")
          return stopAt && stopAt - e.t < 5000 ? "pause" : "user";
      }
      return null;
    }
    function utilContext(v, ctx) {
      const gap = 3 * (cfg.intervalMs ?? 5000);
      let fresh = false;
      if (ctx.live) {
        if (!utilLiveAt || ctx.now - utilLiveAt > gap) {
          utilSession++;
          fresh = true;
        }
        utilLiveAt = ctx.now;
      } else
        utilLiveAt = 0;
      ctx.utilSession = UTIL_LOAD + ":" + utilSession;
      const au = ctx.mods?.autoUtil;
      if (!au?.conf || !ctx.mem)
        return;
      let list = [];
      try {
        list = core?.ledger?.list?.() ?? [];
      } catch {}
      const mm = ctx.mem("utilities");
      for (const u of ["power", "water"]) {
        const off = mm.get().off ?? {};
        if (au.conf[u]?.on) {
          if (off[u])
            mm.set({ off: { ...off, [u]: null } });
          continue;
        }
        if (off[u])
          continue;
        const why = utilOffWhy(u, list) ?? (fresh && mm.get().cpOn?.[u] ? "user" : null);
        if (why)
          mm.set({ off: { ...off, [u]: { why, session: fresh && why !== "user" ? null : ctx.utilSession } } });
      }
    }
    function utilDecide(v, ctx) {
      const au = ctx.mods?.autoUtil;
      if (!au?.conf || !ctx.mem)
        return null;
      const m = ctx.mem("utilities").get(), sid = ctx.utilSession, alerts = [];
      const water = v.groups.some((g) => !g.paused && g.count > 0 && (v.bld(g.building).draws?.water ?? 0) > 0);
      const readout = { power: au.conf.power?.on ? "on" : "off", water: au.conf.water?.on ? "on" : water ? "off" : "off (no running group draws water)", alerts };
      for (const u of ["power", "water"]) {
        if (au.conf[u]?.on || u === "water" && !water)
          continue;
        const off = m.off?.[u];
        if (off?.why === "user") {
          alerts.push("Auto " + u + " was switched off by you: Core plan does not switch it back on");
          continue;
        }
        if (off ? off.session === sid : m.armed?.[u] === sid) {
          alerts.push("Auto " + u + " went off (" + (off?.why === "pause" ? "Alt+Shift+X" : off?.why === "error" ? "the game did not apply its changes" : "not by a switch") + "): switched on again in the next Live session");
          continue;
        }
        return {
          readout,
          action: {
            id: "utilities:" + u,
            text: "Auto utilities: " + u + " on (wiki 8.1" + (u === "water" ? ", a running group draws water" : "") + ")",
            run: async () => {
              au.set(u, true);
              const mm = ctx.mem("utilities"), ok = au.conf[u]?.on === true;
              mm.set({ armed: { ...mm.get().armed ?? {}, [u]: sid }, off: { ...mm.get().off ?? {}, [u]: null }, ...ok ? { cpOn: { ...mm.get().cpOn ?? {}, [u]: true } } : {} });
              return ok;
            }
          }
        };
      }
      return { readout };
    }
    const setTick = (v, ctx) => {
      if (ctx.tick == null) {
        let t = 0;
        try {
          t = core?.nowTick?.() ?? 0;
        } catch {}
        ctx.tick = Math.max(t, v.mutTick ?? 0);
      }
    };
    cp.addDirector({
      name: "resume",
      order: 10,
      always: true,
      defaults: core.plans.copy(PD.resume.defaults),
      context(v, ctx) {
        ctx.apKept = keptPaused();
        if (ctx.mem)
          resumeObserve(v, ctx.mem("resume"), ctx);
      },
      decide: resumeDecide,
      duties: () => [{ duty: "resume groups paused by an unpaid bill (waits while Autopilot runs with resumePaused on)", owner: "Core plan", done: true }]
    });
    cp.addDirector({
      name: "utilities",
      order: 12,
      always: true,
      context: utilContext,
      decide: utilDecide,
      duties: () => [{ duty: "Auto utilities: power on, water on while a group draws water", owner: "Core plan", done: true }]
    });
    cp.addDirector({
      name: "slot",
      order: 70,
      defaults: core.plans.copy(PD.slot.defaults),
      context(v, ctx) {
        setTick(v, ctx);
        const m = ctx.mem("slot"), a = m.get().armed ?? {}, sf = v.st.standing_fills ?? {};
        const gone = Object.keys(a).filter((id) => !sf[id]);
        if (gone.length)
          setArmed(m, (x) => {
            for (const id of gone)
              delete x[id];
          });
      },
      decide: slotDecide,
      duties: () => [{ duty: "native Cotton auto-ship slot (Core plan acts only while Autopilot is stopped or autoShipCotton is off)", owner: "Core plan", done: true }]
    });
    cp.addDirector({
      name: "sell",
      order: 75,
      defaults: core.plans.copy(PD.sell.defaults),
      context(v, ctx) {
        setTick(v, ctx);
        let read = false;
        if (ctx.sellJobs == null) {
          try {
            ctx.sellJobs = ctx.mods?.autoSell?.jobs?.() ?? null;
            read = Array.isArray(ctx.sellJobs);
          } catch {}
          ctx.sellJobs ??= [];
        } else
          read = true;
        if (!read || !ctx.mods?.autoSell)
          return;
        const m = ctx.mem("sell"), o = m.get(), now = ctx.now ?? 0, have = new Set(ctx.sellJobs.map((j) => j.deal));
        const was = o.mine ?? [], mine = was.map((d) => ctx.sellJobs.find((j) => j.from === d)?.deal ?? d), ended = mine.filter((d) => !have.has(d));
        const cool = Object.fromEntries(Object.entries(o.cool ?? {}).filter(([, until]) => until > now));
        for (const d of ended)
          cool[d] = now + cfg.sellCooldownMinutes * 60000;
        if (ended.length || mine.some((d, i) => d !== was[i]) || Object.keys(cool).length !== Object.keys(o.cool ?? {}).length)
          m.set({ mine: mine.filter((d) => have.has(d)), cool });
      },
      decide: sellDecide,
      duties: () => [{ duty: "Auto ship jobs for ore, stone, sheets and saturated shelves (keep line)", owner: "Core plan", done: true }]
    });
    cp.addDirector({
      name: "cadence",
      order: 80,
      defaults: core.plans.copy(PD.cadence.defaults),
      context(v, ctx) {
        setTick(v, ctx);
        memRef = ctx.mem;
        ctx.worldEvents ??= core?.sock?.worldEvents ?? null;
        const m = ctx.mem("cadence");
        if ((m.get().retailOk ?? null) !== (ctx.retailOk ?? null))
          m.set({ retailOk: ctx.retailOk ?? null });
        cadenceSettle(cp.plan?.(), m, ctx.now ?? 0);
        ctx.cadenceFired = tickPeriods(m, ctx.now ?? 0);
      },
      decide: cadenceDecide,
      duties: () => [{ duty: "hourly and 6-hour checks (alerts on a new failure)", owner: "Core plan", done: true }]
    });
    cp.offline = offline;
    cp.canSaveDesign = canSaveDesign;
    cp.worldEvents = () => core?.sock?.worldEvents ?? null;
    cp._cadence = { utilDecide, utilOffWhy, slotDecide, sellPlan, sellDecide, cadenceDecide, cadenceSettle, tickPeriods, hourlyChecks, sixHourChecks, offlinePlan, canSaveDesign, resumeObserve, keptPaused, resumeDecide, keepLine, consumption, activeFills, slotFills, NEVER, TARGETS };
  }

  // src/core-plan/directors/endgame.js
  function registerEndgameDirector(cp, core) {
    const { cfg, _usd: usd } = cp;
    const TARGETS = cp._cadence?.TARGETS;
    if (!TARGETS)
      throw new Error("cp-cadence did not load");
    const REGION = 0, ACRE_CAP = 360;
    const acreCapOf = (v) => core.hq?.acreCap?.(v?.st, 0, v?.catalog) ?? ACRE_CAP;
    const ET = core.plans.current().core.directors.endgame.tables;
    const { minesPerSmelter: MINES_PER_SMELTER, smelters: SMELTERS } = ET;
    const CHAIN = ET.chain;
    const num = core.ui.num;
    const stockOf = (v, i) => v.st.stock?.[REGION]?.[i] ?? v.st.items?.[i] ?? 0;
    const itemName = (v, i) => v.C.items[i]?.name ?? "item " + i;
    const groupsOn = (v, b, r) => v.groups.filter((g) => g.building === b && g.recipe === r && g.count > 0);
    const setRecipe = (v, g, r) => ({
      id: "eg:recipe:" + g.id + ":" + r.id,
      text: "endgame: group " + g.id + " (" + g.count + " " + v.bld(g.building).name + ") to " + r.name,
      steps: [{ msg: { type: "SetRecipe", group: g.id, recipe: r.id }, until: (x) => x.groups.find((y) => y.id === g.id)?.recipe === r.id }]
    });
    function buyStep(v, ctx, bn, r, label) {
      const b = v.idB(bn), bd = v.bld(b);
      const acres = Math.max(0, cfg.bufferAcres + bd.acres - v.freeAcres);
      const cap = acreCapOf(v);
      if (v.acresOwned + acres > cap)
        return { wait: label + ": no free acre and Heartland is at its cap (" + cap + " acres)" };
      let land = 0;
      for (let i = 0;i < acres; i++)
        land += cp._acrePriceCents(v.landBought + i);
      const need = {};
      for (const x of [...bd.build_items ?? [], ...v.st.layouts?.[r.id]?.bom ?? bd.default_kit ?? []])
        need[x.item] = (need[x.item] ?? 0) + x.amount;
      const lack = Object.entries(need).filter(([i, a]) => stockOf(v, +i) < a).map(([i, a]) => Math.ceil(a - stockOf(v, +i)) + " " + itemName(v, +i));
      if (lack.length)
        return { wait: label + ": kit short: " + lack.join(", ") };
      const price = core.planner.price(bd.cost, v.ownedAll(bn), 0), mw = bd.draws?.power ?? 0, bill = cp._billNeed(v, mw), floor = ctx.floorCents ?? 0;
      const want = floor + land + price + bill;
      if (v.money < want)
        return { wait: label + ": cash " + usd(v.money) + " < " + usd(want) + " (money floor + " + (land ? acres + " acre(s) " + usd(land) + " + " : "") + usd(price) + " + " + mw + " MW bills)" };
      const g = groupsOn(v, b, r.id).sort((a, z) => z.count - a.count)[0], steps = cp._buySteps(v, b, acres, g, r.name);
      return { action: { id: "eg:buy:" + bn + ":" + v.owned(bn), text: "endgame: buy " + (acres ? acres + " acre(s) " + usd(land) + " + " : "") + label + " " + usd(price) + (g ? " into group " + g.id : ' (new group "' + r.name + '")'), steps, hold: true } };
    }
    function buildStep(v, ctx, bn, rn, n, floor) {
      const b = v.idB(bn), r = v.C.recipes[v.idR(rn)];
      if (b == null || !r)
        return { wait: "manual: the catalog has no " + (b == null ? bn : rn) };
      const bare = v.groups.find((g) => g.building === b && g.count > 0 && g.recipe == null && g.name === r.name);
      if (bare)
        return { action: setRecipe(v, bare, r) };
      const have = groupsOn(v, b, r.id).reduce((a, g) => a + g.count, 0);
      if (have >= n)
        return null;
      const label = bn + " (" + rn + ") " + (have + 1) + "/" + n;
      if (floor && !v.st.layouts?.[r.id]) {
        const obj = cp._floorObj(floor.key);
        if (!obj)
          return { wait: label + ": no " + floor.label + " design in the core" };
        if (have > 0)
          return { wait: label + ": manual: apply the " + floor.label + " to " + rn + " (" + have + " " + bn + " already run it without)" };
        return cp._floorAction(ctx, "endgame", r.id, r, obj, label + ": the server did not apply the " + floor.label, { id: "eg:floor:" + r.id, text: "endgame: apply the " + floor.label + " to " + rn + " (before its first " + bn + ")" });
      }
      return buyStep(v, ctx, bn, r, label);
    }
    function plantStep(v, ctx) {
      const b = v.idB("Assembly Plant"), r = v.C.recipes[v.idR("Assemble Wired Frame")];
      if (b == null || !r)
        return { wait: "manual: the catalog has no " + (b == null ? "Assembly Plant" : "Assemble Wired Frame") };
      if (groupsOn(v, b, r.id).length)
        return null;
      const idle = v.groups.find((g) => g.building === b && g.count > 0 && g.recipe == null);
      if (idle)
        return { action: setRecipe(v, idle, r) };
      if (v.owned("Assembly Plant") > 0)
        return { wait: "manual: your Assembly Plant runs another recipe or sits in the pool: put one on Assemble Wired Frame" };
      return buyStep(v, ctx, "Assembly Plant", r, "Assembly Plant");
    }
    const confirmed = (a, fn) => {
      const u = a.steps[0].until;
      a.steps[0].until = (x) => {
        const ok = u(x);
        if (ok)
          fn();
        return ok;
      };
      return a;
    };
    function gateStep(v, ctx, mode) {
      const m = ctx.mem?.("endgame");
      if (!m)
        return null;
      const o = m.get(), mine = new Set(o.egMine ?? []), user = new Set(o.egUser ?? []);
      const note = (gid, add) => () => {
        const s = new Set(m.get().egMine ?? []);
        if (add)
          s.add(gid);
        else
          s.delete(gid);
        m.set({ egMine: [...s] });
      };
      const met = (n) => {
        const row = TARGETS.find(([x]) => x === n);
        return row ? v.has(n) >= row[1] : false;
      };
      const act = (g, why, paused) => ({
        id: "eg:pause:" + g.id + ":" + paused,
        text: "endgame stock gate (" + why + "): " + (paused ? "pause" : "resume") + " group " + g.id,
        steps: [{ msg: { type: "SetPaused", group: g.id, paused }, until: (x) => !!x.groups.find((y) => y.id === g.id)?.paused === paused }]
      });
      const resume = (g, why) => {
        const mw = (v.bld(g.building).draws?.power ?? 0) * g.count, need = (ctx.floorCents ?? 0) + cp._billNeed(v, mw);
        if (v.money < need)
          return { wait: "stock gate: resume group " + g.id + " waits: cash " + usd(v.money) + " < " + usd(need) + " (money floor + " + mw + " MW bills)" };
        return { action: confirmed(act(g, why, false), note(g.id, false)) };
      };
      if (mode === "off") {
        const g = v.groups.find((x) => mine.has(x.id) && !user.has(x.id) && x.paused && x.count > 0);
        return g ? resume(g, "endgame off") : null;
      }
      for (const c of CHAIN) {
        const full = c.feeds.every(met), why = c.r + (full ? ": " + c.feeds.join(", ") + " at target" : ": " + c.feeds.filter((n) => !met(n)).join(", ") + " below target");
        for (const g of groupsOn(v, v.idB(c.b), v.idR(c.r))) {
          if (user.has(g.id))
            continue;
          if (!g.paused && full && mode !== "resume")
            return { action: confirmed(act(g, why, true), note(g.id, true)) };
          if (g.paused && !full && mine.has(g.id))
            return resume(g, why);
        }
      }
      return null;
    }
    function techStep(v, name, b, t, cost, preOk) {
      if (b == null)
        return { wait: "manual: no building named " + name };
      if (v.unlocked(name))
        return { wait: name + " unlocked" };
      const proto = v.bld(b).build_items ?? [];
      const lack = proto.filter((i) => stockOf(v, i.item) < i.amount);
      if (v.research?.building === b)
        return { wait: name + ": research running" };
      if ((v.st.research_queue ?? []).some((q) => q?.building === b))
        return { wait: name + ": research queued" };
      if (!preOk)
        return { wait: name + ": needs " + (v.C.buildings[t?.requires]?.name ?? "prereq") + " first" };
      if (v.research)
        return { wait: name + ": research slot busy" };
      if (v.cd < cost)
        return { wait: name + ": " + num(v.cd) + " / " + num(cost) + " CD" };
      if (lack.length)
        return { wait: name + ": need " + lack.map((i) => Math.ceil(i.amount - stockOf(v, i.item)) + " more " + itemName(v, i.item)).join(", ") };
      return {
        action: {
          id: "tech:" + b,
          text: "unlock " + name + " (" + num(cost) + " CD" + (proto.length ? " + " + proto.map((i) => i.amount + " " + itemName(v, i.item)).join(", ") : "") + ")",
          steps: [{ msg: { type: "StartTech", building: b, region: REGION }, until: (x) => x.research?.building === b || x.unlocked(name) }]
        }
      };
    }
    function solveChain(v, targetRate = 1, recipeName = ET.scale?.recipe) {
      const sc = ET.scale;
      if (!recipeName)
        return [];
      const rootId = v.idR(recipeName);
      const rootR = rootId != null ? v.C.recipes[rootId] : null;
      if (!rootR)
        return [];
      const makerOf = {};
      for (const r of Object.values(v.C.recipes)) {
        const out = r.outputs?.[0]?.item;
        if (out != null && makerOf[out] == null)
          makerOf[out] = r;
      }
      const rootItem = rootR.outputs?.[0]?.item;
      if (rootItem != null)
        makerOf[rootItem] = rootR;
      const demand = {};
      const order = [];
      const seen = new Set;
      function visit(itemId, qtyPerHr) {
        demand[itemId] = (demand[itemId] ?? 0) + qtyPerHr;
        const r = makerOf[itemId];
        if (!r)
          return;
        const outAmt = r.outputs.find((o) => o.item === itemId)?.amount || 1;
        const runsPerHr = qtyPerHr / outAmt;
        for (const inp of r.inputs ?? [])
          visit(inp.item, runsPerHr * inp.amount);
        if (!seen.has(r.id)) {
          seen.add(r.id);
          order.push({ r, itemId });
        }
      }
      if (rootItem != null)
        visit(rootItem, targetRate);
      return order.map(({ r, itemId }) => {
        const b = r.building;
        const bd = v.bld(b);
        const bn = bd.name;
        const rn = r.name;
        const qtyPerHr = demand[itemId] ?? 0;
        const outAmt = r.outputs.find((o) => o.item === itemId)?.amount || 1;
        const floorSpec = sc?.floors?.[rn] ?? sc?.floors?.[bn] ?? null;
        const rate = v.st.layouts?.[r.id]?.fx?.rate ?? floorSpec?.rate ?? 1;
        const perBldH = 7200 / r.ticks * outAmt * rate;
        const want = Math.max(1, Math.ceil(qtyPerHr / perBldH - 0.000000001));
        const have = groupsOn(v, b, r.id).reduce((a, g) => a + g.count, 0);
        return {
          b,
          bn,
          r,
          rn,
          item: v.C.items[itemId]?.name ?? "item " + itemId,
          itemId,
          qtyPerHr,
          floorSpec,
          rate,
          perBldH,
          want,
          have,
          acres: want * (bd.acres ?? 1)
        };
      });
    }
    function fixedNonChainAcres(v, chainNodes) {
      const chainKeys = new Set(chainNodes.map((n) => n.b + ":" + n.r.id));
      const reclaimIds = new Set((ET.scale?.reclaimRecipes ?? []).map((rn) => v.idR(rn)).filter((id) => id != null));
      let fixed = 0;
      for (const g of v.groups) {
        if (!(g.count > 0))
          continue;
        if (g.recipe != null && (chainKeys.has(g.building + ":" + g.recipe) || reclaimIds.has(g.recipe)))
          continue;
        fixed += g.count * (v.bld(g.building).acres ?? 1);
      }
      return fixed;
    }
    function maxTier(v) {
      const cap = acreCapOf(v);
      let best = 1;
      for (let t = 1;t <= 50; t++) {
        const nodes = solveChain(v, t);
        if (!nodes.length)
          break;
        const needAcres = nodes.reduce((a, n) => a + n.acres, 0) + fixedNonChainAcres(v, nodes);
        if (needAcres <= cap - cfg.bufferAcres)
          best = t;
        else
          break;
      }
      return best;
    }
    function reclaimStep(v, needAcres, nodes, reclaimRecipes = ET.scale?.reclaimRecipes ?? []) {
      const needPool = new Set(nodes.filter((n) => n.have < n.want).map((n) => n.b));
      for (const [bs, count] of Object.entries(v.pool)) {
        const b = +bs;
        if (!(count > 0) || needPool.has(b))
          continue;
        const p0 = count, bn = v.bld(b).name;
        return {
          action: {
            id: "eg:demolish:" + b + ":" + p0,
            text: "endgame: demolish 1 pool " + bn + " to free " + v.bld(b).acres + " acre(s)",
            steps: [{ msg: { type: "DemolishBuilding", building: b, amount: 1, region: REGION }, until: (x) => (x.pool[b] ?? 0) <= p0 - 1 }]
          }
        };
      }
      for (const rn of reclaimRecipes) {
        const rId = v.idR(rn);
        if (rId == null)
          continue;
        const g = v.groups.find((x) => x.recipe === rId && x.count > 0);
        if (!g)
          continue;
        const c0 = g.count, bn = v.bld(g.building).name;
        return {
          action: {
            id: "eg:unassign:" + g.id + ":" + c0,
            text: "endgame: unassign 1 " + bn + " from " + (g.name || rn) + " to reclaim acres",
            steps: [{ msg: { type: "UnassignBuildings", group: g.id, amount: 1 }, until: (x) => (x.groups.find((y) => y.id === g.id)?.count ?? 0) <= c0 - 1 }]
          }
        };
      }
      for (const n of nodes) {
        if (n.have <= n.want)
          continue;
        const g = groupsOn(v, n.b, n.r.id).sort((a, z) => a.count - z.count)[0];
        if (!g)
          continue;
        const c0 = g.count;
        return {
          action: {
            id: "eg:unassign:" + g.id + ":" + c0,
            text: "endgame: unassign 1 surplus " + n.bn + " from " + n.rn + " to reclaim acres",
            steps: [{ msg: { type: "UnassignBuildings", group: g.id, amount: 1 }, until: (x) => (x.groups.find((y) => y.id === g.id)?.count ?? 0) <= c0 - 1 }]
          }
        };
      }
      return { wait: "Heartland at cap (" + acreCapOf(v) + " acres): need " + needAcres + " acre(s) and no reclaimable buildings left" };
    }
    function ensureNodeStep(v, ctx, node, reclaimRecipes, nodes) {
      const bare = v.groups.find((g) => g.building === node.b && g.count > 0 && g.recipe == null && g.name === node.rn);
      if (bare)
        return { action: setRecipe(v, bare, node.r) };
      if (node.have >= node.want)
        return null;
      const label = node.bn + " (" + node.rn + ") " + (node.have + 1) + "/" + node.want;
      if (node.floorSpec && !v.st.layouts?.[node.r.id] && node.have === 0) {
        const obj = cp._floorObj(node.floorSpec.key);
        if (obj) {
          return cp._floorAction(ctx, "endgame", node.r.id, node.r, obj, label + ": the server did not apply the " + node.floorSpec.label, { id: "eg:floor:" + node.r.id, text: "endgame: apply the " + node.floorSpec.label + " to " + node.rn + " (before its first " + node.bn + ")" });
        }
      }
      if ((v.pool[node.b] ?? 0) > 0) {
        const g = groupsOn(v, node.b, node.r.id).sort((a, z) => z.count - a.count)[0];
        if (g) {
          const c0 = g.count;
          return {
            action: {
              id: "eg:assign:" + node.b + ":" + g.id,
              text: "endgame: assign 1 " + node.bn + " from pool to " + node.rn,
              steps: [{ msg: { type: "AssignBuildings", group: g.id, amount: 1 }, until: (x) => (x.groups.find((y) => y.id === g.id)?.count ?? 0) >= c0 + 1 }]
            }
          };
        }
        const ids = new Set(v.groups.map((x) => x.id));
        return {
          action: {
            id: "eg:group:" + node.b + ":" + node.r.id,
            text: 'endgame: create group "' + node.rn + '" from pool ' + node.bn,
            steps: [{ msg: { type: "CreateGroup", building: node.b, amount: 1, name: node.rn, region: REGION }, until: (x) => x.groups.some((y) => !ids.has(y.id) && y.building === node.b) }]
          }
        };
      }
      const acresShort = Math.max(0, cfg.bufferAcres + v.bld(node.b).acres - v.freeAcres);
      if (v.acresOwned + acresShort > acreCapOf(v))
        return reclaimStep(v, acresShort, nodes, reclaimRecipes);
      return buyStep(v, ctx, node.bn, node.r, label);
    }
    function powerGridPlan(v, ctx = {}) {
      const pg = ET.powerGrid;
      if (!pg)
        return null;
      const plantB = v.idB(pg.plantBuilding), plantR = v.C.recipes[v.idR(pg.plantRecipe)];
      const fuelB = v.idB(pg.fuelBuilding), fuelR = v.C.recipes[v.idR(pg.fuelRecipe)];
      if (plantB == null || !plantR || fuelB == null || !fuelR)
        return null;
      const plantRate = v.st.layouts?.[plantR.id]?.fx?.rate ?? pg.plantFloor?.rate ?? 1;
      const mwPerPlant = (plantR.generates?.power ?? 25) * plantRate;
      const coalId = v.idI("Coal");
      const coalPerRun = plantR.inputs?.find((i) => i.item === coalId)?.amount ?? 30;
      const coalPerPlantH = 7200 / plantR.ticks * coalPerRun * plantRate;
      const fuelRate = v.st.layouts?.[fuelR.id]?.fx?.rate ?? pg.fuelFloor?.rate ?? 1;
      const coalOutAmt = fuelR.outputs?.[0]?.amount ?? 2;
      const coalPerMineH = 7200 / fuelR.ticks * coalOutAmt * fuelRate;
      const havePlants = groupsOn(v, plantB, plantR.id).reduce((a, g) => a + g.count, 0);
      const haveCoalMines = groupsOn(v, fuelB, fuelR.id).reduce((a, g) => a + g.count, 0);
      const needMinesNow = havePlants > 0 ? Math.ceil(havePlants * coalPerPlantH / coalPerMineH - 0.000000001) : 0;
      const needMinesNext = Math.ceil((havePlants + 1) * coalPerPlantH / coalPerMineH - 0.000000001);
      const reclaimIds = new Set((pg.reclaimRecipes ?? []).map((rn) => v.idR(rn)).filter((id) => id != null));
      const fixedKeys = new Set([plantB + ":" + plantR.id, fuelB + ":" + fuelR.id]);
      let fixedAcres = 0;
      for (const g of v.groups) {
        if (!(g.count > 0))
          continue;
        if (g.recipe != null && (fixedKeys.has(g.building + ":" + g.recipe) || reclaimIds.has(g.recipe)))
          continue;
        fixedAcres += g.count * (v.bld(g.building).acres ?? 1);
      }
      for (const s of pg.support ?? []) {
        const sb = v.idB(s.b), sr = v.idR(s.r);
        if (sb == null || sr == null)
          continue;
        const have = groupsOn(v, sb, sr).reduce((a, g) => a + g.count, 0);
        if (have < s.min)
          fixedAcres += (s.min - have) * (v.bld(sb).acres ?? 1);
      }
      const usableAcres = Math.max(0, acreCapOf(v) - cfg.bufferAcres - fixedAcres);
      const plantAcres = v.bld(plantB).acres ?? 3, fuelAcres = v.bld(fuelB).acres ?? 2;
      let maxPlants = 0, maxMines = 0;
      for (let p = 1;p <= 200; p++) {
        const m = Math.ceil(p * coalPerPlantH / coalPerMineH - 0.000000001);
        if (p * plantAcres + m * fuelAcres <= usableAcres) {
          maxPlants = p;
          maxMines = m;
        } else
          break;
      }
      const pm = core.powerMeasure("power", REGION, v.st, v.catalog, ctx.tick ?? 0, ctx.contracts ?? []);
      const genMw = pm.gen > 0 ? pm.gen : havePlants * mwPerPlant;
      const ownLoadMw = pm.load + pm.waiting + pm.unequipped + pm.starved;
      const soldMw = pm.sold;
      const reserveMw = cfg.powerReserveMw ?? pg.offer?.reserveMw ?? 5;
      const safeSellableMw = Math.max(0, Math.floor(genMw - ownLoadMw - reserveMw));
      const coalPerMin = havePlants * coalPerPlantH / 60;
      const coalStock = coalId != null ? stockOf(v, coalId) : 0;
      const coalStockMin = coalPerMin > 0 ? coalStock / coalPerMin : coalStock > 0 ? Infinity : 0;
      return {
        plantB,
        plantR,
        fuelB,
        fuelR,
        plantRate,
        mwPerPlant,
        coalPerPlantH,
        fuelRate,
        coalPerMineH,
        havePlants,
        haveCoalMines,
        needMinesNow,
        needMinesNext,
        maxPlants,
        maxMines,
        usableAcres,
        genMw,
        ownLoadMw,
        soldMw,
        reserveMw,
        safeSellableMw,
        coalStock,
        coalStockMin
      };
    }
    function powerGridDecide(v, ctx, out, checklist) {
      const pg = ET.powerGrid;
      const plan = powerGridPlan(v, ctx);
      if (!plan)
        return { wait: "manual: Power Grid catalog entries missing", readout: { checklist } };
      const m = ctx.mem?.("endgame");
      const mem = m?.get?.() ?? {};
      const prevSold = mem.pgLastSoldMw ?? 0;
      let pendingOfferMw = mem.pgOfferedMw ?? 0;
      if (plan.soldMw > prevSold) {
        pendingOfferMw = Math.max(0, pendingOfferMw - (plan.soldMw - prevSold));
        m?.set({ pgOfferedMw: pendingOfferMw, pgLastSoldMw: plan.soldMw });
      } else if (plan.soldMw < prevSold) {
        m?.set({ pgLastSoldMw: plan.soldMw });
      }
      const unofferedMw = Math.max(0, plan.safeSellableMw - plan.soldMw - pendingOfferMw);
      const readout = {
        checklist,
        powerGrid: {
          havePlants: plan.havePlants,
          maxPlants: plan.maxPlants,
          haveCoalMines: plan.haveCoalMines,
          needMinesNow: plan.needMinesNow,
          maxMines: plan.maxMines,
          genMw: plan.genMw,
          ownLoadMw: plan.ownLoadMw,
          soldMw: plan.soldMw,
          pendingOfferMw,
          safeSellableMw: plan.safeSellableMw,
          unofferedMw,
          coalStockMin: Number.isFinite(plan.coalStockMin) ? Math.round(plan.coalStockMin) : null
        }
      };
      const mineNode = {
        b: plan.fuelB,
        bn: pg.fuelBuilding,
        r: plan.fuelR,
        rn: pg.fuelRecipe,
        have: plan.haveCoalMines,
        want: Math.max(plan.needMinesNow, plan.needMinesNext),
        floorSpec: pg.fuelFloor
      };
      const plantNode = {
        b: plan.plantB,
        bn: pg.plantBuilding,
        r: plan.plantR,
        rn: pg.plantRecipe,
        have: plan.havePlants,
        want: plan.maxPlants,
        floorSpec: pg.plantFloor
      };
      const supportNodes = (pg.support ?? []).map((s) => {
        const b = v.idB(s.b), r = v.C.recipes[v.idR(s.r)];
        const have = b != null && r ? groupsOn(v, b, r.id).reduce((a, g) => a + g.count, 0) : 0;
        return { b, bn: s.b, r, rn: s.r, have, want: s.min, floorSpec: s.floor };
      }).filter((n) => n.b != null && n.r != null);
      const allNodes = [...supportNodes, mineNode, plantNode];
      for (const n of [plantNode, mineNode, ...supportNodes]) {
        const bare = v.groups.find((g) => g.building === n.b && g.count > 0 && g.recipe == null && g.name === n.rn);
        if (bare)
          return { action: setRecipe(v, bare, n.r), readout };
      }
      for (const sNode of supportNodes) {
        if (sNode.have >= sNode.want || !v.unlocked(sNode.bn))
          continue;
        const r = ensureNodeStep(v, ctx, sNode, pg.reclaimRecipes, allNodes);
        if (r)
          return { ...r, readout };
      }
      if (plan.haveCoalMines < plan.needMinesNow) {
        const r = ensureNodeStep(v, ctx, { ...mineNode, want: plan.needMinesNow }, pg.reclaimRecipes, allNodes);
        if (r)
          return { ...r, readout };
      }
      const minChunkMw = cfg.powerMinChunkMw ?? pg.offer?.minChunkMw ?? 25;
      const coalBufferMin = cfg.powerCoalBufferMin ?? pg.offer?.coalBufferMin ?? 30;
      if (cfg.powerSellAuto !== false && plan.havePlants > 0 && plan.haveCoalMines >= plan.needMinesNow && plan.coalStockMin >= coalBufferMin && unofferedMw >= minChunkMw) {
        const rate = cfg.powerOfferRate ?? pg.offer?.rate ?? 850;
        const duration = cfg.powerOfferDuration ?? pg.offer?.duration ?? 172800;
        const graceTicks = cfg.powerOfferGraceTicks ?? pg.offer?.graceTicks ?? 120;
        const t0 = v.mutTick ?? 0;
        const action = {
          id: "eg:powerOffer:" + unofferedMw + ":" + t0,
          text: "power-grid: post power offer for " + unofferedMw + " MW at " + usd(rate) + "/MW/10m",
          steps: [{
            msg: { type: "PostGridOffer", region: REGION, utility: "power", capacity: unofferedMw, rate, duration, grace_ticks: graceTicks },
            until: (x) => (x.mutTick ?? 0) > t0
          }]
        };
        if (m) {
          confirmed(action, () => {
            const cur = m.get();
            m.set({ pgOfferedMw: (cur.pgOfferedMw ?? 0) + unofferedMw, pgLastSoldMw: plan.soldMw });
          });
        }
        return { action, readout };
      }
      if (plan.havePlants < plan.maxPlants) {
        if (plan.haveCoalMines < plan.needMinesNext) {
          const r = ensureNodeStep(v, ctx, { ...mineNode, want: plan.needMinesNext }, pg.reclaimRecipes, allNodes);
          if (r)
            return { ...r, readout };
        }
        const r = ensureNodeStep(v, ctx, { ...plantNode, want: plan.havePlants + 1 }, pg.reclaimRecipes, allNodes);
        if (r)
          return { ...r, readout };
      }
      return {
        wait: "Power Grid at max capacity: " + plan.genMw + " MW (" + plan.havePlants + "/" + plan.maxPlants + " plants, " + plan.haveCoalMines + " coal mines, " + plan.soldMw + " MW sold" + (pendingOfferMw > 0 ? ", " + pendingOfferMw + " MW offered" : "") + ")",
        readout
      };
    }
    function scaleDecide(v, ctx, out, checklist) {
      const sc = ET.scale;
      let unlockWait = null;
      for (const name of sc.unlocks ?? []) {
        if (v.unlocked(name))
          continue;
        const b = v.idB(name), t = b == null ? null : v.N.techs.find((x) => x.building === b);
        const cost = t?.cost ?? (name === "Refinery" ? cp._refineryCd : 0);
        const preOk = !t?.requires || !!v.st.unlocked_buildings?.includes(t.requires);
        if (b != null && v.research?.building !== b && !(v.st.research_queue ?? []).some((q) => q?.building === b) && !out.cdNeed) {
          out.cdNeed = { b, name, cd: cost, prereqsMet: preOk, note: preOk ? "" : "needs " + (v.C.buildings[t?.requires]?.name ?? "prereq") + " first" };
        }
        const r = techStep(v, name, b, t, cost, preOk);
        if (r.action)
          return { ...r, readout: { checklist } };
        if (!unlockWait)
          unlockWait = r;
      }
      if (!v.unlocked("Refinery")) {
        for (const step of [
          () => plantStep(v, ctx),
          () => buildStep(v, ctx, "Mine", "Mine Copper Ore", MINES_PER_SMELTER * SMELTERS, { key: "mineX3", label: "x3 merge floor" }),
          () => buildStep(v, ctx, "Smelter", "Draw Copper Wire", SMELTERS, { key: "smeltX3", label: "Smelt x3 floor" }),
          () => gateStep(v, ctx)
        ]) {
          const r = step();
          if (r)
            return { ...r, readout: { checklist } };
        }
        return { ...unlockWait ?? { wait: "Refinery: waiting" }, readout: { checklist } };
      }
      const resumeGate = gateStep(v, ctx, "off");
      if (resumeGate)
        return { ...resumeGate, readout: { checklist } };
      const maxT = maxTier(v);
      let targetT = 1;
      let nodes = solveChain(v, targetT);
      while (targetT < maxT && nodes.length && nodes.every((n) => n.have >= n.want)) {
        targetT++;
        nodes = solveChain(v, targetT);
      }
      const builtNodes = nodes.filter((n) => n.have >= n.want).length;
      const readout = { checklist, scale: { product: sc.product, targetRate: targetT, maxRate: maxT, built: builtNodes, total: nodes.length } };
      let skippedLocked = false;
      for (const node of nodes) {
        if (!v.unlocked(node.bn)) {
          skippedLocked = true;
          continue;
        }
        const bare = v.groups.find((g) => g.building === node.b && g.count > 0 && g.recipe == null && g.name === node.rn);
        if (bare)
          return { action: setRecipe(v, bare, node.r), readout };
        if (node.have >= node.want)
          continue;
        const label = node.bn + " (" + node.rn + ") " + (node.have + 1) + "/" + node.want;
        if (node.floorSpec && !v.st.layouts?.[node.r.id] && node.have === 0) {
          const obj = cp._floorObj(node.floorSpec.key);
          if (obj) {
            return {
              ...cp._floorAction(ctx, "endgame", node.r.id, node.r, obj, label + ": the server did not apply the " + node.floorSpec.label, { id: "eg:floor:" + node.r.id, text: "endgame: apply the " + node.floorSpec.label + " to " + node.rn + " (before its first " + node.bn + ")" }),
              readout
            };
          }
        }
        if ((v.pool[node.b] ?? 0) > 0) {
          const g = groupsOn(v, node.b, node.r.id).sort((a, z) => z.count - a.count)[0];
          if (g) {
            const c0 = g.count;
            return {
              action: {
                id: "eg:assign:" + node.b + ":" + g.id,
                text: "endgame: assign 1 " + node.bn + " from pool to " + node.rn,
                steps: [{ msg: { type: "AssignBuildings", group: g.id, amount: 1 }, until: (x) => (x.groups.find((y) => y.id === g.id)?.count ?? 0) >= c0 + 1 }]
              },
              readout
            };
          }
          const ids = new Set(v.groups.map((x) => x.id));
          return {
            action: {
              id: "eg:group:" + node.b + ":" + node.r.id,
              text: 'endgame: create group "' + node.rn + '" from pool ' + node.bn,
              steps: [{ msg: { type: "CreateGroup", building: node.b, amount: 1, name: node.rn, region: REGION }, until: (x) => x.groups.some((y) => !ids.has(y.id) && y.building === node.b) }]
            },
            readout
          };
        }
        const acresShort = Math.max(0, cfg.bufferAcres + v.bld(node.b).acres - v.freeAcres);
        if (v.acresOwned + acresShort > acreCapOf(v))
          return { ...reclaimStep(v, acresShort, nodes), readout };
        return { ...buyStep(v, ctx, node.bn, node.r, label), readout };
      }
      if (skippedLocked && unlockWait)
        return { ...unlockWait, readout };
      return { wait: sc.product + " Chain at max capacity: " + maxT + " " + sc.product + "/h (" + nodes.length + "/" + nodes.length + " steps)", readout };
    }
    function draftingInfo(v) {
      const dr = ET.drafting;
      if (!dr || cfg.draftingOn === false)
        return { enabled: false, tier: null, md: 0, minMd: cfg.draftingMinMd ?? 500000 };
      const minMd = cfg.draftingMinMd ?? 500000;
      const mdId = v.idI("Manufacturing Data");
      const md = mdId != null ? v.st.items?.[mdId] ?? 0 : 0;
      const keepFor = (t) => t.frame === "Wired Frame" ? Math.max(t.keep, cfg.draftingWiredKeep ?? 12) : t.keep;
      const tier = md >= minMd ? (dr.tiers ?? []).find((t) => v.idR(t.recipe) != null && v.has(t.frame) > keepFor(t)) ?? null : null;
      return { enabled: true, tier, md, minMd, dr };
    }
    function draftingStep(v, ctx, needCd) {
      const info = draftingInfo(v);
      if (!info.enabled)
        return null;
      const { dr, tier, md, minMd } = info;
      const dbB = v.idB(dr.building);
      if (dbB == null)
        return null;
      const tierRids = new Set((dr.tiers ?? []).map((t) => v.idR(t.recipe)).filter((id) => id != null));
      const groups = v.groups.filter((g) => g.building === dbB && g.count > 0);
      const m = ctx.mem?.("endgame");
      if (!needCd || !tier) {
        const active = groups.find((g) => !g.paused && (g.recipe == null || tierRids.has(g.recipe)));
        if (active) {
          return {
            action: {
              id: "eg:draft:pause:" + active.id,
              text: "endgame: pause Drafting Bureau group " + active.id + (!needCd ? " (unlocks complete)" : md < minMd ? " (MD below reserve)" : " (frames at reserve)"),
              steps: [{ msg: { type: "SetPaused", group: active.id, paused: true }, until: (x) => !!x.groups.find((y) => y.id === active.id)?.paused }]
            }
          };
        }
        return null;
      }
      if (!v.unlocked(dr.building)) {
        const t = v.N.techs.find((x) => x.building === dbB);
        const preOk = !t?.requires || !!v.st.unlocked_buildings?.includes(t.requires);
        const r = techStep(v, dr.building, dbB, t, t?.cost ?? 250, preOk);
        return r.action ? r : null;
      }
      const rId = v.idR(tier.recipe), r = rId != null ? v.C.recipes[rId] : null;
      if (!r)
        return null;
      const bare = groups.find((g) => g.recipe == null);
      if (bare)
        return { action: setRecipe(v, bare, r) };
      const wrong = groups.find((g) => tierRids.has(g.recipe) && g.recipe !== r.id);
      if (wrong)
        return { action: setRecipe(v, wrong, r) };
      const paused = groups.find((g) => g.paused && g.recipe === r.id);
      if (paused) {
        const mw = (v.bld(dbB).draws?.power ?? 1) * paused.count, need = (ctx.floorCents ?? 0) + cp._billNeed(v, mw);
        if (v.money < need)
          return { wait: "Drafting Bureau: cash " + usd(v.money) + " < " + usd(need) + " to resume" };
        return {
          action: {
            id: "eg:draft:resume:" + paused.id,
            text: "endgame: resume Drafting Bureau group " + paused.id + " (" + tier.recipe + ")",
            steps: [{ msg: { type: "SetPaused", group: paused.id, paused: false }, until: (x) => !x.groups.find((y) => y.id === paused.id)?.paused }]
          }
        };
      }
      const maxB = cfg.draftingMaxBureaus ?? 2;
      const have = groups.filter((g) => g.recipe === r.id).reduce((a, g) => a + g.count, 0);
      if (have < maxB) {
        if (m)
          m.set({ egDraft: true });
        const b = buyStep(v, ctx, dr.building, r, dr.building + " (" + tier.recipe + ") " + (have + 1) + "/" + maxB);
        if (b.action)
          return b;
      }
      return null;
    }
    function nextInfraTechStep(v, list, blockWait = false) {
      let firstWait = null;
      for (const name of list ?? []) {
        if (v.unlocked(name))
          continue;
        const b = v.idB(name), t = b == null ? null : v.N.techs.find((x) => x.building === b);
        const cost = t?.cost ?? (name === "Refinery" ? cp._refineryCd : 0);
        const preOk = !t?.requires || !!v.st.unlocked_buildings?.includes(t.requires);
        const r = techStep(v, name, b, t, cost, preOk);
        if (r.action)
          return r;
        if (blockWait && !firstWait)
          firstWait = r;
      }
      return blockWait ? firstWait : null;
    }
    function ownPowerStep(v, ctx) {
      const subMw = Object.values(v.st.subscriptions ?? {}).reduce((a, r) => a + (r?.power ?? 0), 0);
      if (subMw < (cfg.ownPowerMinMw ?? 150) || !v.unlocked("Power Plant"))
        return null;
      const plantB = v.idB("Power Plant"), plantR = v.C.recipes[v.idR("Burn Coal")];
      const mineB = v.idB("Mine"), mineR = v.C.recipes[v.idR("Mine Coal")];
      if (plantB == null || !plantR || mineB == null || !mineR)
        return null;
      const plantRate = v.st.layouts?.[plantR.id]?.fx?.rate ?? 2;
      const mwPerPlant = (plantR.generates?.power ?? 25) * plantRate;
      const havePlants = groupsOn(v, plantB, plantR.id).reduce((a, g) => a + g.count, 0);
      const wantPlants = Math.min(10, Math.floor(subMw / mwPerPlant));
      if (havePlants >= wantPlants)
        return null;
      const coalId = v.idI("Coal");
      const coalPerRun = plantR.inputs?.find((i) => i.item === coalId)?.amount ?? 30;
      const coalPerPlantH = 7200 / plantR.ticks * coalPerRun * plantRate;
      const coalPerMineH = 7200 / mineR.ticks * (mineR.outputs?.[0]?.amount ?? 2) * (v.st.layouts?.[mineR.id]?.fx?.rate ?? 3);
      const needMines = Math.ceil((havePlants + 1) * coalPerPlantH / coalPerMineH - 0.000000001);
      const rMine = buildStep(v, ctx, "Mine", "Mine Coal", needMines, { key: "mineX3", label: "x3 merge floor" });
      if (rMine?.action)
        return rMine;
      const rPlant = buildStep(v, ctx, "Power Plant", "Burn Coal", havePlants + 1, { key: "powerX2", label: "Power x2 floor" });
      return rPlant?.action ? rPlant : null;
    }
    function achDone(v, id) {
      if (core.achievements?.isUnlocked?.(v.st, id))
        return true;
      if (v.st.achievements != null)
        return false;
      if (id === 9)
        return (Number(v.st.courier_levels?.capacity) || 0) >= 8;
      if (id === 12)
        return v.unlocked("Refinery");
      if (id === 16)
        return v.money >= 100000000000;
      if (id === 26) {
        const nodes = solveChain(v, 1, "Assemble Car");
        return nodes.length > 0 && nodes.every((n) => n.have >= n.want);
      }
      return false;
    }
    function masterRefinerStep(v) {
      if (!v.unlocked("Refinery") || achDone(v, 13))
        return null;
      const req = [
        { b: "Oil Rig", r: "Pump Crude Oil", min: 2, floor: { key: "mineX3", label: "x3 merge floor", rate: 3 } },
        { b: "Refinery", r: "Refine Fuel", min: 1 },
        { b: "Refinery", r: "Crack Plastic", min: 1 },
        { b: "Refinery", r: "Refine Rubber", min: 1 }
      ];
      for (const p of req) {
        const b = v.idB(p.b), rId = v.idR(p.r);
        const paused = b != null && rId != null ? v.groups.find((g) => g.building === b && g.recipe === rId && g.count > 0 && g.paused) : null;
        if (paused) {
          return {
            action: {
              id: "eg:ach13:resume:" + paused.id,
              text: "endgame (#13 Master Refiner): resume " + p.b + " (" + p.r + ")",
              steps: [{ msg: { type: "SetPaused", group: paused.id, paused: false }, until: (x) => !x.groups.find((y) => y.id === paused.id)?.paused }]
            }
          };
        }
      }
      return null;
    }
    function qualityControlStep(v, ctx) {
      const m = ctx.mem?.("endgame");
      const pausedStoreId = m?.get?.().qcPausedStore;
      const resumeStore = (why) => {
        if (pausedStoreId == null)
          return null;
        const sg = v.groups.find((g) => g.id === pausedStoreId);
        if (!sg || !sg.paused) {
          m?.set({ qcPausedStore: null });
          return null;
        }
        return {
          action: {
            id: "eg:qc:resume:" + sg.id,
            text: "endgame (#27 Quality Control): resume Retail Store (" + why + ")",
            steps: [{ msg: { type: "SetPaused", group: sg.id, paused: false }, until: (x) => {
              const ok = !x.groups.find((y) => y.id === sg.id)?.paused;
              if (ok)
                m?.set({ qcPausedStore: null });
              return ok;
            } }]
          }
        };
      };
      if (cfg.qualityControlOn === false || achDone(v, 27))
        return resumeStore("done");
      const q10 = v.groups.find((g) => g.count > 0 && !g.paused && (v.st.recipes?.[g.process ?? g.recipe]?.quality ?? 0) >= 10);
      if (!q10)
        return resumeStore("no q10 group");
      const rc = v.st.recipes?.[q10.process ?? q10.recipe] ?? v.C.recipes[q10.recipe];
      const itemId = rc?.outputs?.[0]?.item;
      if (itemId == null)
        return resumeStore("no item");
      if (stockOf(v, itemId) >= 1000)
        return resumeStore("1,000 q10 held");
      const storeB = v.idB("Retail Store");
      const store = storeB != null ? v.groups.find((g) => g.building === storeB && g.count > 0 && !g.paused && (g.assortment ?? []).includes(itemId)) : null;
      if (store) {
        return {
          action: {
            id: "eg:qc:pause:" + store.id,
            text: "endgame (#27 Quality Control): pause Retail Store until 1,000 " + itemName(v, itemId) + " (q10) held",
            steps: [{ msg: { type: "SetPaused", group: store.id, paused: true }, until: (x) => {
              const ok = !!x.groups.find((y) => y.id === store.id)?.paused;
              if (ok)
                m?.set({ qcPausedStore: store.id });
              return ok;
            } }]
          }
        };
      }
      return null;
    }
    function courierAchStep(v) {
      if (achDone(v, 9) || v.owned("Dispatch Office") < 1)
        return null;
      const lv = Number(v.st.courier_levels?.capacity) || 0;
      if (lv >= 8)
        return null;
      const cost = core.courierUpgradeFuelCost?.(lv) ?? 150;
      if (v.has("Fuel") < cost + 50)
        return null;
      return {
        action: {
          id: "eg:ach9:courier:" + lv,
          text: "endgame (#9 Heavy Courier): upgrade courier capacity to lv " + (lv + 1) + " (" + cost + " Fuel)",
          steps: [{ msg: { type: "UpgradeCourier", track: "capacity" }, until: (x) => (Number(x.st.courier_levels?.capacity) || 0) > lv }]
        }
      };
    }
    function allPointsStep(v, ctx) {
      if (achDone(v, 24))
        return null;
      if (![1, 2, 3].every((r) => (v.st.charters?.[r] ?? 0) > 0))
        return null;
      const tick = ctx.tick ?? 0;
      if ((v.st.courier_ready_at ?? 0) > tick)
        return null;
      const active = new Set((v.st.shipments ?? []).filter((s) => !s.returning && s.amount > 0).map((s) => s.region));
      const miss = [1, 2, 3].filter((r) => !active.has(r));
      if (!miss.length || active.size >= 3)
        return null;
      const wood = v.idI("Wood");
      if (wood == null || stockOf(v, wood) < 10)
        return null;
      const to = miss[0];
      return {
        action: {
          id: "eg:ach24:ship:" + to,
          text: "endgame (#24 All Points): send 1 Wood to region " + to,
          steps: [{ msg: { type: "TransferStock", from: 0, to, item: wood, amount: 1, courier: true }, until: (x) => (x.st.shipments ?? []).some((s) => s.region === to && !s.returning && s.amount > 0) }]
        }
      };
    }
    function powerAchStep(v, ctx) {
      if (cfg.powerAchOn === false)
        return null;
      const au = ctx.mods?.autoUtil;
      const tick = ctx.tick ?? 0;
      const dropGrid = (holdTicks, label) => {
        if ((v.st.subscriptions?.[0]?.power ?? 0) <= 0)
          return null;
        const hasBuyer = (ctx.contracts ?? []).some((c) => c.utility === "power" && c.region === 0 && c.state === "Active" && c.buyer === v.st.ssi?.corp_id);
        if (hasBuyer)
          return null;
        au?.holdPower?.(0, tick + holdTicks);
        return {
          action: {
            id: "eg:ach:grid0:" + label,
            text: "endgame (" + label + "): set Heartland grid power to 0 MW",
            steps: [{ msg: { type: "SetSubscription", region: 0, utility: "power", level: 0 }, until: (x) => (x.st.subscriptions?.[0]?.power ?? 0) === 0 }]
          }
        };
      };
      if (!achDone(v, 22) && v.unlocked("Power Plant")) {
        const powered = v.groups.filter((g) => g.count > 0 && !g.paused && (v.bld(g.building).draws?.power ?? 0) > 0).length;
        const pm = core.powerMeasure("power", 0, v.st, v.catalog, tick, ctx.contracts ?? []);
        if (powered >= 10 && pm.gen >= pm.load && pm.load > 0) {
          const d = dropGrid(1200, "#22 Off the Grid");
          if (d)
            return d;
        }
      }
      if (!achDone(v, 23) && v.unlocked("Solar Farm") && v.unlocked("Battery Bank")) {
        const rSolar = buildStep(v, ctx, "Solar Farm", "Harvest Sun", 1);
        if (rSolar?.action)
          return rSolar;
        const bb = v.idB("Battery Bank");
        if (bb != null && v.owned("Battery Bank") < 2) {
          const bd = v.bld(bb), acres = Math.max(0, cfg.bufferAcres + bd.acres - v.freeAcres);
          const lack = (bd.build_items ?? []).filter((i) => stockOf(v, i.item) < i.amount);
          if (!lack.length && v.acresOwned + acres <= acreCapOf(v)) {
            const price = core.planner.price(bd.cost, v.ownedAll("Battery Bank"), 0);
            let land = 0;
            for (let i = 0;i < acres; i++)
              land += cp._acrePriceCents(v.landBought + i);
            if (v.money >= (ctx.floorCents ?? 0) + land + price) {
              const p0 = v.pool[bb] ?? 0, l0 = v.landBought, steps = [];
              if (acres)
                steps.push({ msg: { type: "BuyLand", amount: acres, region: REGION }, until: (x) => x.landBought >= l0 + acres });
              steps.push({ msg: { type: "BuyBuilding", building: bb, amount: 1, region: REGION }, until: (x) => (x.pool[bb] ?? 0) >= p0 + 1 });
              return { action: { id: "eg:buy:Battery Bank:" + v.owned("Battery Bank"), text: "endgame (#23 Night Shift): buy Battery Bank", steps, hold: true } };
            }
          }
        }
        const pm = core.powerMeasure("power", 0, v.st, v.catalog, tick, ctx.contracts ?? []);
        const stored = v.st.stored?.[0]?.power ?? 0;
        if (v.owned("Solar Farm") >= 1 && v.owned("Battery Bank") >= 2 && pm.load > 0 && stored >= pm.load * 7200) {
          const d = dropGrid(8000, "#23 Night Shift");
          if (d)
            return d;
        }
      }
      if (achDone(v, 22) && achDone(v, 23))
        au?.clearHold?.(0);
      return null;
    }
    function collectorStep(v, ctx) {
      if (cfg.collectorOn === false || !v.catalog?.goods || achDone(v, 20))
        return null;
      const ach = core.achievements;
      const missing = ["raw", "consumer", "all"].flatMap((s) => ach.missingGoods(v.st, v.catalog, s));
      const seen = new Set;
      const makerOf = {};
      for (const r of Object.values(v.C.recipes)) {
        const out = r.outputs?.[0]?.item;
        if (out != null && makerOf[out] == null)
          makerOf[out] = r;
      }
      for (const id of missing) {
        if (seen.has(id))
          continue;
        seen.add(id);
        const r = makerOf[id];
        if (!r)
          continue;
        const nodes = solveChain(v, 1, r.name);
        for (const n of nodes) {
          if (!v.unlocked(n.bn)) {
            const t = v.N.techs.find((x) => x.building === n.b);
            const preOk = !t?.requires || !!v.st.unlocked_buildings?.includes(t.requires);
            const tr = techStep(v, n.bn, n.b, t, t?.cost ?? 0, preOk);
            return tr.action ? tr : null;
          }
          const needStock = n.itemId === id ? 1 : 0;
          if (n.have >= 1 && (needStock === 0 || ach.totalStock(v.st, n.itemId) >= 1))
            continue;
          const paused = v.groups.find((g) => g.building === n.b && g.recipe === n.r.id && g.count > 0 && g.paused);
          if (paused) {
            return {
              action: {
                id: "eg:col:resume:" + paused.id,
                text: "endgame (Collector " + itemName(v, id) + "): resume " + n.bn + " (" + n.rn + ")",
                steps: [{ msg: { type: "SetPaused", group: paused.id, paused: false }, until: (x) => !x.groups.find((y) => y.id === paused.id)?.paused }]
              }
            };
          }
          const bare = v.groups.find((g) => g.building === n.b && g.count > 0 && g.recipe == null && g.name === n.rn);
          if (bare)
            return { action: setRecipe(v, bare, n.r) };
          if (n.have >= 1)
            continue;
          if ((v.pool[n.b] ?? 0) > 0)
            return ensureNodeStep(v, ctx, { ...n, want: 1 }, ET.scale?.reclaimRecipes, nodes);
          const acresShort = Math.max(0, cfg.bufferAcres + v.bld(n.b).acres - v.freeAcres);
          if (v.acresOwned + acresShort > acreCapOf(v))
            return reclaimStep(v, acresShort, nodes);
          return buyStep(v, ctx, n.bn, n.r, "Collector: " + n.bn + " (" + n.rn + ")");
        }
      }
      return null;
    }
    function lategameDecide(v, ctx, out, checklist) {
      const goal = cfg.lategameGoal ?? "achievements";
      const drInfo = draftingInfo(v);
      const hasFuel = v.running("Refinery", "Refine Fuel") > 0 && v.has("Fuel") >= 150;
      const courierMod = ctx.mods?.autoCourier;
      const achSum = out.achievements ?? core.achievements?.summary?.(v.st, v.catalog) ?? null;
      const hints = [];
      if (!achDone(v, 14) || !achDone(v, 15))
        hints.push("Module Watch: filter quirks >= 5 / mythic for #14/#15");
      if (!achDone(v, 25) && v.owned("Dispatch Office") >= 1)
        hints.push("Dispatch Office: buy 24 h offline auto-ship before going offline (#25)");
      if (!achDone(v, 8) && v.unlocked("Depot"))
        hints.push("Depot: max fleet speed for #8 Full Throttle");
      const lategame = {
        stage: out.lategameStage ?? (v.unlocked("Refinery") ? "F" : "E"),
        goal,
        drafting: !drInfo.enabled ? "off" : drInfo.tier ? drInfo.tier.recipe : drInfo.md < drInfo.minMd ? "MD below reserve" : "frames at reserve",
        courier: hasFuel ? courierMod?.conf?.on ? "autoCourier on" : "Fuel ready: enable autoCourier" : "waiting for Fuel",
        ...achSum ? { achievements: achSum.unlocked + "/" + achSum.total } : {},
        ...hints.length ? { hints } : {}
      };
      const withLg = (res) => ({ ...res, readout: { ...res.readout ?? {}, checklist, lategame } });
      if (!v.unlocked("Refinery")) {
        const b = v.idB("Refinery"), t = b == null ? null : v.N.techs.find((x) => x.building === b), cost = t?.cost ?? cp._refineryCd;
        const preOk = !t?.requires || !!v.st.unlocked_buildings?.includes(t.requires);
        if (b != null && v.research?.building !== b)
          out.cdNeed = { b, name: "Refinery", cd: cost, prereqsMet: preOk, note: preOk ? "" : "needs Oil Rig first" };
        const ref = techStep(v, "Refinery", b, t, cost, preOk);
        if (ref.action)
          return withLg(ref);
        for (const step of [
          () => plantStep(v, ctx),
          () => buildStep(v, ctx, "Mine", "Mine Copper Ore", MINES_PER_SMELTER * SMELTERS, { key: "mineX3", label: "x3 merge floor" }),
          () => buildStep(v, ctx, "Smelter", "Draw Copper Wire", SMELTERS, { key: "smeltX3", label: "Smelt x3 floor" })
        ]) {
          const r = step();
          if (r)
            return withLg(r);
        }
        const dr = draftingStep(v, ctx, true);
        if (dr)
          return withLg(dr);
        if (!(drInfo.enabled && drInfo.md >= drInfo.minMd && v.unlocked(ET.drafting.building))) {
          const g = gateStep(v, ctx);
          if (g)
            return withLg(g);
        }
        return withLg(ref);
      }
      const resumeGate = gateStep(v, ctx, "off");
      if (resumeGate)
        return withLg(resumeGate);
      const allTechNames = goal === "allTech" || goal === "achievements" && !achDone(v, 20) ? [...ET.infraUnlocks ?? [], ...[...v.N.techs].sort((a, b) => (a.cost ?? 0) - (b.cost ?? 0)).map((t) => v.C.buildings[t.building]?.name).filter(Boolean)] : ET.infraUnlocks ?? [];
      const uniqTechs = [...new Set(allTechNames)];
      const needCd = uniqTechs.some((n) => !v.unlocked(n));
      if (goal === "achievements") {
        const rQc = qualityControlStep(v, ctx);
        if (rQc)
          return withLg(rQc);
        if (!v.unlocked("Chemical Plant")) {
          const rChem = nextInfraTechStep(v, ["Chemical Plant"], true);
          if (rChem?.action)
            return withLg(rChem);
          const rDraft = draftingStep(v, ctx, needCd);
          if (rDraft)
            return withLg(rDraft);
          return withLg(rChem ?? { wait: "Chemical Plant: waiting" });
        }
        const rInfra = nextInfraTechStep(v, uniqTechs, false);
        if (rInfra)
          return withLg(rInfra);
        const rDraft = draftingStep(v, ctx, needCd);
        if (rDraft)
          return withLg(rDraft);
        const rMr = masterRefinerStep(v);
        if (rMr)
          return withLg(rMr);
        const rCour = courierAchStep(v);
        if (rCour)
          return withLg(rCour);
        const rPts = allPointsStep(v, ctx);
        if (rPts)
          return withLg(rPts);
        if (!achDone(v, 26)) {
          return withLg(scaleDecide(v, ctx, out, checklist));
        }
        const rPowAch = powerAchStep(v, ctx);
        if (rPowAch)
          return withLg(rPowAch);
        const rCol = collectorStep(v, ctx);
        if (rCol)
          return withLg(rCol);
        if (!achDone(v, 16)) {
          return withLg({ wait: "Lategame (achievements): banking cash to $1B for #16 Ten Figures" });
        }
        return withLg({ wait: "Lategame (achievements): all automated achievements complete" });
      }
      if (goal === "supplyChain") {
        if (!v.unlocked("Chemical Plant")) {
          const rChem = nextInfraTechStep(v, ["Chemical Plant"], true);
          if (rChem?.action)
            return withLg(rChem);
          const rDraft = draftingStep(v, ctx, needCd);
          if (rDraft)
            return withLg(rDraft);
          return withLg(rChem ?? { wait: "Chemical Plant: waiting" });
        }
        const rInfra = nextInfraTechStep(v, ET.infraUnlocks, false);
        if (rInfra)
          return withLg(rInfra);
        const rDraft = draftingStep(v, ctx, needCd);
        if (rDraft)
          return withLg(rDraft);
        return withLg(scaleDecide(v, ctx, out, checklist));
      }
      const rTech = nextInfraTechStep(v, uniqTechs, false);
      if (rTech)
        return withLg(rTech);
      for (const p of ET.petrochem ?? []) {
        if (!v.unlocked(p.b))
          continue;
        const r = buildStep(v, ctx, p.b, p.r, p.min, p.floor);
        if (r)
          return withLg(r);
      }
      const rDraft = draftingStep(v, ctx, needCd);
      if (rDraft)
        return withLg(rDraft);
      const rPow = ownPowerStep(v, ctx);
      if (rPow)
        return withLg(rPow);
      if (goal === "allTech" && needCd) {
        const waitTech = nextInfraTechStep(v, uniqTechs, true);
        if (waitTech)
          return withLg(waitTech);
      }
      return withLg({ wait: "Lategame (" + goal + ") steady: infrastructure and petrochem online" });
    }
    function endgameDecide(v, ctx, out) {
      const checklist = TARGETS.map(([n, want]) => ({ item: n, have: Math.floor(v.has(n)), want, ok: v.has(n) >= want }));
      const finished = !!out.finished || Array.isArray(out.E) && out.E.length > 0 && out.E.every((c) => c.ok);
      if (!finished) {
        const r = gateStep(v, ctx, "resume");
        return { ...r ?? {}, wait: r?.wait ?? (r?.action ? undefined : "end conditions E1-E5 not all true"), readout: { checklist } };
      }
      if (ET.powerGrid)
        return powerGridDecide(v, ctx, out, checklist);
      if (ET.infraUnlocks)
        return lategameDecide(v, ctx, out, checklist);
      if (ET.scale)
        return scaleDecide(v, ctx, out, checklist);
      const b = v.idB("Refinery"), t = b == null ? null : v.N.techs.find((x) => x.building === b), cost = t?.cost ?? cp._refineryCd;
      const preOk = !t?.requires || !!v.st.unlocked_buildings?.includes(t.requires);
      if (b != null && !v.unlocked("Refinery") && v.research?.building !== b)
        out.cdNeed = { b, name: "Refinery", cd: cost, prereqsMet: preOk, note: preOk ? "" : "needs Oil Rig first" };
      const ref = techStep(v, "Refinery", b, t, cost, preOk);
      if (ref.action)
        return { ...ref, readout: { checklist } };
      for (const step of [
        () => plantStep(v, ctx),
        () => buildStep(v, ctx, "Mine", "Mine Copper Ore", MINES_PER_SMELTER * SMELTERS, { key: "mineX3", label: "x3 merge floor" }),
        () => buildStep(v, ctx, "Smelter", "Draw Copper Wire", SMELTERS, { key: "smeltX3", label: "Smelt x3 floor" }),
        () => gateStep(v, ctx)
      ]) {
        const r = step();
        if (r)
          return { ...r, readout: { checklist } };
      }
      return { ...ref, readout: { checklist } };
    }
    function egContext(v, ctx) {
      if (!ctx.mem)
        return;
      const m = ctx.mem("endgame"), o = m.get(), mine = o.egMine ?? [];
      if (!mine.length)
        return;
      const keep = [], user = [];
      for (const id of mine) {
        const g = v.groups.find((x) => x.id === id);
        if (g && g.count > 0 && g.paused)
          keep.push(id);
        else if (g && g.count > 0)
          user.push(id);
      }
      if (keep.length !== mine.length)
        m.set({ egMine: keep, ...user.length ? { egUser: [...new Set([...o.egUser ?? [], ...user])] } : {} });
    }
    cp.addDirector({
      name: "endgame",
      order: 90,
      always: true,
      defaults: core.plans.copy(core.plans.current().core.directors.endgame.defaults ?? {}),
      context: egContext,
      decide: endgameDecide,
      whenOff: (v, ctx) => gateStep(v, ctx, "off"),
      duties: () => [{ duty: "endgame: Drafting Bureau, Refinery & infrastructure, petrochem, and supply chain scaling", owner: "Core plan", done: cfg.dir_endgame === true }]
    });
    cp._endgame = { endgameDecide, gateStep, egContext, CHAIN, MINES_PER_SMELTER, solveChain, maxTier, reclaimStep, scaleDecide, powerGridPlan, powerGridDecide, draftingStep, ownPowerStep, lategameDecide, masterRefinerStep, qualityControlStep, courierAchStep, allPointsStep, powerAchStep, collectorStep };
  }

  // src/core-plan/directors/index.js
  var DIRECTOR_BOOT = {
    "cp-buildout": registerBuildoutDirector,
    "cp-retail": registerRetailDirector,
    "cp-expand": registerExpandDirector,
    "cp-lab": registerLabDirector,
    "cp-ladder": registerLadderDirector,
    "cp-cadence": registerCadenceDirectors,
    "cp-endgame": registerEndgameDirector
  };

  // src/autopilot/snapshot.js
  var REGION4 = 0;
  var STARTER_ACRES3 = 25;
  var ACRE_CAP3 = 360;
  var FIRST_ACRE3 = 5000;
  var COURIER_CU = 1e4;
  var MAX_POWER = 200;
  var ID_NAMES = {
    building: {
      CAMP: "Lumber Camp",
      MINE: "Mine",
      QUARRY: "Quarry",
      SAWMILL: "Sawmill",
      SMELTER: "Smelter",
      KILN: "Kiln",
      WORKSHOP: "Workshop",
      FARM: "Farm",
      LAB: "Manufacturing Lab",
      FACTORY: "Factory",
      POWER_PLANT: "Power Plant",
      PAPER_MILL: "Paper Mill",
      DISPATCH: "Dispatch Office"
    },
    recipe: {
      FELL_WOOD: "Fell Wood",
      MINE_IRON: "Mine Iron Ore",
      MINE_COAL: "Mine Coal",
      LIMESTONE: "Quarry Limestone",
      SAW_PLANKS: "Saw Planks",
      IRON_SHEET: "Roll Iron Sheet",
      FRAME_TIMBER: "Assemble Wooden Frame",
      RIVET: "Assemble Iron Frame",
      GROW_COTTON: "Grow Cotton",
      MINE_GOLD: "Mine Gold Ore",
      MIX_CONCRETE: "Mix Concrete",
      BURN_COAL: "Burn Coal"
    },
    item: {
      MONEY: "Money",
      CD: "Construction Data",
      LD: "Logistics Data",
      MD: "Manufacturing Data",
      RD: "Research Data",
      WOOD: "Wood",
      COAL: "Coal",
      PLANKS: "Planks",
      CONCRETE: "Concrete",
      COTTON: "Cotton",
      WFRAME: "Wooden Frame",
      IFRAME: "Iron Frame"
    }
  };
  var KEY_OF = Object.fromEntries(Object.entries(ID_NAMES).map(([kind, m]) => [kind, Object.fromEntries(Object.entries(m).map(([k, n]) => [n, k]))]));
  var keyOf = (kind, name) => {
    const k = KEY_OF[kind][name];
    if (!k)
      throw new Error(`plan preset: unknown ${kind} "${name}" (add it to ID_NAMES)`);
    return k;
  };
  function createSnapshot(core, cfg, deps) {
    const W = typeof window !== "undefined" ? window : globalThis;
    const courierCU = () => core.courierCU?.() ?? COURIER_CU;
    let MONEY = 0, CD = 24, LD = 111, MD = 25, RD = 26;
    let WOOD = 1, COAL = 3, PLANKS = 9, CONCRETE = 14, COTTON = 76, WFRAME = 41, IFRAME = 42;
    const B = { CAMP: 0, MINE: 1, QUARRY: 2, SAWMILL: 4, SMELTER: 5, KILN: 6, WORKSHOP: 8, FARM: 10, LAB: 14, FACTORY: 15, POWER_PLANT: 19, PAPER_MILL: 23, DISPATCH: 36 };
    const R = { FELL_WOOD: 0, MINE_IRON: 1, MINE_COAL: 2, LIMESTONE: 5, SAW_PLANKS: 8, IRON_SHEET: 9, FRAME_TIMBER: 37, RIVET: 38, GROW_COTTON: 79, MINE_GOLD: 95, MIX_CONCRETE: 13, BURN_COAL: 72 };
    const FALLBACK = { building: { ...B }, recipe: { ...R }, item: { MONEY, CD, LD, MD, RD, WOOD, COAL, PLANKS, CONCRETE, COTTON, WFRAME, IFRAME } };
    const bId = (n) => B[keyOf("building", n)];
    const rId = (n) => n == null ? null : R[keyOf("recipe", n)];
    const iId = (n) => ({ MONEY, CD, LD, MD, RD, WOOD, COAL, PLANKS, CONCRETE, COTTON, WFRAME, IFRAME })[keyOf("item", n)];
    const idMissing = [];
    let idsOf = null;
    let onTables = null;
    const setTablesCallback = (fn) => {
      onTables = fn;
    };
    function resolveIds(c) {
      if (idsOf === c && deps.getTablesFor() === cfg.plan)
        return;
      idsOf = c;
      idMissing.length = 0;
      const find = (kind, list, key) => {
        const name = ID_NAMES[kind][key];
        const x = Object.values(list ?? {}).find((o) => o?.name === name);
        if (!x)
          idMissing.push(`${kind} "${name}"`);
        return x ? x.id : FALLBACK[kind][key];
      };
      for (const k of Object.keys(B))
        B[k] = find("building", c.buildings, k);
      for (const k of Object.keys(R))
        R[k] = find("recipe", c.recipes, k);
      const it = {};
      for (const k of Object.keys(ID_NAMES.item))
        it[k] = find("item", c.items, k);
      ({ MONEY, CD, LD, MD, RD, WOOD, COAL, PLANKS, CONCRETE, COTTON, WFRAME, IFRAME } = it);
      onTables?.();
    }
    const planOf = (id) => core.plans.get(id);
    const PLAN = () => planOf(cfg.plan).early;
    const normCache = new WeakMap;
    function normalize(raw) {
      if (raw.byId)
        return raw;
      if (normCache.has(raw))
        return normCache.get(raw);
      const key = (arr) => Object.fromEntries((arr ?? []).map((x) => [x.id, x]));
      const pieces = Object.fromEntries([...raw.machines ?? [], ...raw.belts ?? []].map((x) => [x.item, x]));
      const c = { byId: true, items: key(raw.items), buildings: key(raw.buildings), recipes: key(raw.recipes), techs: raw.techs ?? [], pieces };
      normCache.set(raw, c);
      return c;
    }
    function snapshot(st, rawCatalog, tickNow) {
      const catalog = normalize(rawCatalog);
      resolveIds(catalog);
      const bld = (b) => catalog.buildings[b] ?? { name: `building ${b}`, cost: 0, acres: 1, build_items: [] };
      const recipe = (r) => catalog.recipes[r];
      const allGroups = Object.values(st.groups ?? {});
      const groups = Object.entries(st.groups ?? {}).map(([id, g]) => ({ id: +id, ...g })).filter((g) => (g.region ?? REGION4) === REGION4);
      const pool = st.building_pool?.[REGION4] ?? {};
      const stock = st.stock?.[REGION4] ?? {};
      const q = st.construction && core.planner?.queued?.({ st, catalog, region: REGION4 }) || { owned: {}, acres: 0 };
      const queuedHere = {};
      for (const x of st.construction?.builds ?? [])
        if ((x.region ?? REGION4) === REGION4)
          queuedHere[x.building] = (queuedHere[x.building] ?? 0) + x.count;
      const owned = (b) => groups.filter((g) => g.building === b).reduce((a, g) => a + g.count, 0) + (pool[b] ?? 0) + (queuedHere[b] ?? 0);
      const ownedAll = (b) => allGroups.filter((g) => g.building === b).reduce((a, g) => a + g.count, 0) + Object.values(st.building_pool ?? {}).reduce((a, p) => a + (p?.[b] ?? 0), 0) + (q.owned[b] ?? 0);
      const equipped = (b) => groups.filter((g) => g.building === b).reduce((a, g) => a + (g.equipped ?? 0), 0);
      const running = (b, r) => groups.filter((g) => g.building === b && g.recipe === r).reduce((a, g) => a + g.count, 0);
      const runningEquipped = (b, r) => groups.filter((g) => g.building === b && g.recipe === r && !g.paused).reduce((a, g) => a + (g.equipped ?? 0), 0);
      let acresUsed = 0;
      for (const g of groups)
        acresUsed += bld(g.building).acres * g.count;
      for (const [b, n] of Object.entries(pool))
        acresUsed += bld(+b).acres * n;
      acresUsed += q.acres;
      const landBought = st.land_bought?.[REGION4] ?? 0;
      const drawOf = (b) => bld(b).draws?.power ?? 0;
      const powerNeed = Math.max(0, Math.ceil(core.powerMeasure("power", REGION4, st, catalog, tickNow ?? 0, []).need - 0.000000001));
      const powerHave = st.subscriptions?.[REGION4]?.power ?? 0;
      const powerBought = 0;
      const inbound = {};
      for (const s of st.shipments ?? [])
        if (s.amount > 0 && !s.returning && s.inbound !== false && !s.to_exchange)
          inbound[s.item] = (inbound[s.item] ?? 0) + s.amount;
      const exch = st.exchange?.[REGION4] ?? {};
      const atExchange = (item) => exch[item]?.units ?? 0;
      const autoDeliver = (st.auto_deliver ?? []).includes(REGION4);
      const kitFor = (b, r) => st.layouts?.[r]?.bom ?? bld(b).default_kit ?? [];
      const items = st.items ?? {};
      return {
        st,
        catalog,
        bld,
        recipe,
        groups,
        pool,
        stock,
        items,
        inbound,
        atExchange,
        autoDeliver,
        kitFor,
        landBought,
        acresUsed,
        owned,
        ownedAll,
        equipped,
        running,
        runningEquipped,
        drawOf,
        powerNeed,
        powerHave,
        powerBought,
        tickNow
      };
    }
    function enrich(s) {
      const { st, groups, pool, recipe, kitFor, items, stock } = s;
      const kitOwed = {};
      const owe = (list, n) => {
        for (const k of list)
          kitOwed[k.item] = (kitOwed[k.item] ?? 0) + k.amount * n;
      };
      for (const g of groups)
        if (g.count > (g.equipped ?? 0))
          owe(kitFor(g.building, g.recipe), g.count - (g.equipped ?? 0));
      const madeHere = new Set, eatPerMin = {}, makePerMin = {}, starved = [];
      for (const g of groups) {
        if (!(g.equipped > 0) || g.paused || g.recipe == null)
          continue;
        const r = recipe(g.recipe);
        if (!r)
          continue;
        for (const o of r.outputs)
          madeHere.add(o.item);
        const rate = st.layouts?.[g.recipe]?.fx?.rate ?? 1;
        for (const i of r.inputs)
          eatPerMin[i.item] = (eatPerMin[i.item] ?? 0) + i.amount * g.equipped * rate * 120 / r.ticks;
        for (const o of r.outputs)
          makePerMin[o.item] = (makePerMin[o.item] ?? 0) + o.amount * g.equipped * rate * 120 / r.ticks;
        if ((g.work ?? []).some((w) => w.inputs_pct != null && w.inputs_pct < 100))
          starved.push(g);
      }
      Object.assign(s, {
        kitOwed,
        madeHere,
        eatPerMin,
        makePerMin,
        starved,
        money: items[MONEY] ?? 0,
        cd: items[CD] ?? 0,
        has: (item) => stock[item] ?? items[item] ?? 0,
        totalBuildings: groups.reduce((a, g) => a + g.count, 0) + Object.values(pool).reduce((a, n) => a + n, 0),
        unlocked: (b) => b === B.CAMP || b === B.FARM || (st.unlocked_buildings ?? []).includes(b),
        acresOwned: STARTER_ACRES3 + s.landBought,
        acreCap: core.hq?.acreCap?.(st, 0, s.catalog) ?? ACRE_CAP3,
        freeAcres: Math.max(0, STARTER_ACRES3 + s.landBought - s.acresUsed),
        courierReadyAt: st.courier_ready_at ?? 0,
        courierWaitTicks: s.tickNow > 0 ? Math.max(0, (st.courier_ready_at ?? 0) - s.tickNow) : 0,
        courierFree: (s.tickNow === 0 || s.tickNow >= (st.courier_ready_at ?? 0)) && deps.nowMs() >= deps.getCourierHoldUntil(),
        research: st.research,
        queue: st.research_queue ?? [],
        researchIdle: !st.research && !(st.research_queue ?? []).length,
        canQueue: Array.isArray(st.research_queue) && st.research_queue.length < (core.hq?.researchQueueCap?.(st, s.catalog) ?? (st.premium ? 5 : 1)),
        nextGroupId: st.next_group_id ?? 0,
        shipId: st.next_shipment_id ?? 0,
        standing: st.standing_fills ?? {},
        mutTick: st.ssi?.last_user_mutation_tick ?? 0
      });
      for (const [b, n] of Object.entries(pool)) {
        const r = deps.poolRecipe(s, +b);
        if (n && r != null)
          owe(kitFor(+b, r), deps.poolTake(s, +b, n));
      }
      return s;
    }
    function fullSnapshot(st, catalog, deals, orders, tickNow, engine = null) {
      const s = snapshot(st, catalog, tickNow);
      s.engine = engine;
      s.dealsKnown = Array.isArray(deals);
      s.ordersKnown = Array.isArray(orders);
      s.deals = (deals ?? []).filter((d) => d.region === REGION4);
      s.orders = (orders ?? []).filter((o) => o.region === REGION4 && o.poster !== st.ssi?.corp_id);
      s.myOrders = (orders ?? []).filter((o) => o.region === REGION4 && o.poster === st.ssi?.corp_id);
      return enrich(s);
    }
    function read(fresh = false) {
      const { ws, st, catalog, deals, orders, engine, contracts } = core.walk(fresh);
      if (!st || !catalog)
        return null;
      core.seeTick(st.ssi?.last_user_mutation_tick);
      const s = fullSnapshot(st, catalog, deals, orders, core.nowTick(), engine);
      s.ws = ws;
      s.wsOpen = ws?.readyState === 1;
      if (core?.orderBook && s.wsOpen)
        s.ordersKnown = core.orderBook.live(REGION4);
      s.autoPower = W.autoUtil?.conf?.power?.on === true;
      s.powerBought = core.bought("power", REGION4, st, contracts);
      return s;
    }
    const buildCost = (s, b) => Math.round(s.bld(b).cost * (20 + s.ownedAll(b)) / 20);
    function unitValue(s, item, depth = 0) {
      const lots = (s.deals ?? []).filter((d) => d.side === "Sell" && d.item === item).sort((x, y) => y.price / y.amount - x.price / x.amount);
      let v = 0, left = Math.max(0, depth);
      for (const d of lots) {
        if (left < d.amount) {
          v = d.price / d.amount;
          break;
        }
        left -= d.amount;
      }
      return Math.max(v, s.eatPerMin[item] > 0 ? s.catalog.items[item]?.base_value ?? 0 : 0);
    }
    function incomePerMin(s, r) {
      const rc = r != null && s.recipe(r);
      if (!rc)
        return 0;
      const runs = (s.st.layouts?.[r]?.fx?.rate ?? 1) * 120 / rc.ticks;
      let v = 0;
      for (const o of rc.outputs)
        v += o.amount * unitValue(s, o.item, s.has(o.item) + ((s.makePerMin[o.item] ?? 0) + o.amount * runs) * 60);
      for (const i of rc.inputs)
        v -= i.amount * unitValue(s, i.item);
      return Math.max(0, v * runs);
    }
    function acrePrice(n) {
      let p = FIRST_ACRE3;
      for (let i = 0;i < n; i++)
        p = Math.floor(p * 41 / 40);
      return p;
    }
    function landCost(s, n) {
      let c = 0;
      for (let i = 0;i < n; i++)
        c += acrePrice(s.landBought + i);
      return c;
    }
    function moneyFloor(s, extraMW = 0) {
      const mw = Math.max(s.powerHave, s.powerNeed - s.powerBought) + extraMW;
      return mw > 0 ? Math.max(1e4, mw * 1000 * 6 * cfg.billHours) : 0;
    }
    const powerText = (s) => `${s.powerHave} MW${s.powerBought > 0 ? ` + ${s.powerBought} MW bought` : ""} (need ${s.powerNeed})`;
    function whyNoneMade(s, item) {
      if (s.madeHere.has(item))
        return "";
      const makers = s.groups.filter((g) => s.recipe(g.recipe)?.outputs.some((o) => o.item === item));
      if (!makers.length)
        return "";
      const paused = makers.filter((g) => g.paused);
      if (paused.length)
        return ` — nothing is making it: "${paused[0].name}" is paused${deps.userPaused.has(paused[0].id) ? " by you" : ""}`;
      return ` — nothing is making it: "${makers[0].name}" has no floor kit yet`;
    }
    const usd = (c) => {
      if (!Number.isFinite(c))
        return "$" + (c / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
      const cents = Math.round(Math.abs(c)), whole = Math.floor(cents / 100), rem = cents % 100;
      let s = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
      if (rem)
        s += "." + (rem < 10 ? "0" + rem : rem % 10 ? rem : rem / 10);
      return "$" + (c < 0 && cents ? "-" : "") + s;
    };
    const iname = (s, i) => s.catalog.items[i]?.name ?? `item ${i}`;
    const bname = (s, b) => s.bld(b)?.name ?? `building ${b}`;
    return {
      B,
      R,
      courierCU,
      bId,
      rId,
      iId,
      idMissing,
      resolveIds,
      setTablesCallback,
      planOf,
      PLAN,
      normalize,
      snapshot,
      enrich,
      fullSnapshot,
      read,
      buildCost,
      unitValue,
      incomePerMin,
      acrePrice,
      landCost,
      moneyFloor,
      powerText,
      whyNoneMade,
      usd,
      iname,
      bname,
      getIds: () => ({ MONEY, CD, LD, MD, RD, WOOD, PLANKS, COTTON, WFRAME, IFRAME })
    };
  }

  // src/autopilot/decide.js
  function createDecide(core, cfg, S, deps) {
    const { B, R, bId, rId, iId, PLAN, whyNoneMade, usd, iname, bname, moneyFloor, acrePrice, buildCost } = S;
    let TASK = {}, NAMES = {}, HOME_MADE = [], NEVER_SELL = [], NEVER_BUY = [], TECHS = [], TARGETS = [], ASSIGN = {}, SELL = {}, BOOSTER = {}, tablesFor = null;
    const GATES = {
      stockOrMade(s, b, g) {
        const item = iId(g.item), need = cfg[g.need];
        if (s.has(item) >= need)
          return true;
        const proto = (s.bld(b).build_items ?? []).find((i) => i.item === item)?.amount ?? 0;
        const tech = s.catalog.techs.find((t) => t.building === b);
        const net = (s.makePerMin[item] ?? 0) - (s.eatPerMin[item] ?? 0);
        if (tech && proto > 0 && s.has(item) >= proto && s.has(item) - proto + net * tech.ticks / 120 >= need - proto)
          return true;
        return `need ${need} ${g.item} on hand (or ${proto} and enough ${g.maker} output during the research)`;
      }
    };
    function tables() {
      const p = PLAN();
      TASK = {};
      ASSIGN = {};
      for (const a of p.assign) {
        const b = bId(a.b);
        if (a.task) {
          TASK[b] = rId(a.task);
          ASSIGN[b] = { task: TASK[b] };
        } else if (a.pick)
          ASSIGN[b] = { pick: a.pick.map(rId) };
        else
          ASSIGN[b] = { capped: rId(a.capped) };
      }
      NAMES = Object.fromEntries(Object.entries(p.groupNames).map(([r, n]) => [rId(r), n]));
      HOME_MADE = p.homeMade.map(iId);
      NEVER_SELL = p.neverSell.map(iId);
      NEVER_BUY = p.neverBuy.map(iId);
      TECHS = p.unlocks.map((u) => {
        const b = bId(u.b);
        return { b, phase: u.phase, ...u.gate ? { gate: (s) => GATES[u.gate.type](s, b, u.gate) } : {}, ...u.optional ? { optional: true } : {}, ...u.when ? { when: u.when } : {} };
      });
      TARGETS = p.targets.map((t) => ({ ...t, b: bId(t.b), r: rId(t.recipe) }));
      const sl = p.sell;
      SELL = {
        autoShip: { ...sl.autoShip, id: iId(sl.autoShip.item) },
        always: sl.always.map(iId),
        small: sl.smallLoads.items.map(iId),
        smallUntil: sl.smallLoads.until.map(bId),
        reserve: Object.fromEntries(Object.entries(sl.reserve).map(([n, k]) => [iId(n), k]))
      };
      BOOSTER = { b: bId(p.booster.building), after: bId(p.booster.after) };
      tablesFor = cfg.plan;
    }
    function planView(s) {
      const a = {
        unlocked: (n) => s.unlocked(bId(n)),
        owned: (n) => s.owned(bId(n)),
        running: (b, r) => s.running(bId(b), rId(r)),
        runningEquipped: (b, r) => s.runningEquipped(bId(b), rId(r)),
        has: (n) => s.has(iId(n)),
        get acresUsed() {
          return s.acresUsed;
        },
        ref: (n) => n === "requiredUnlocks" ? techPlan().every((t) => t.optional || s.unlocked(t.b)) : core.plans.test(PLAN().refs[n], a),
        targetsMet: (list) => list.every((rn) => {
          const row = rowOf(rId(rn));
          return haveOf(s, row) >= targetOf(s, row);
        })
      };
      return a;
    }
    const planHolds = (s, spec) => core.plans.test(spec, planView(s));
    const techPlan = () => TECHS.filter((t) => !t.when || cfg[t.when]);
    function longestReady(s) {
      if (!s.researchIdle)
        return null;
      let best = null;
      for (const t of techPlan()) {
        const tech = s.catalog.techs.find((x) => x.building === t.b);
        if (!tech || s.unlocked(t.b) || s.cd < tech.cost || tech.requires != null && !s.unlocked(tech.requires))
          continue;
        if ((t.gate ? t.gate(s) : true) !== true || (s.bld(t.b).build_items ?? []).some((i) => s.has(i.item) < i.amount))
          continue;
        if (!best || tech.ticks > best.ticks)
          best = { t, ticks: tech.ticks };
      }
      return best?.t ?? null;
    }
    function nextTech(s) {
      if (deps.coreOwns())
        return null;
      if (deps.nowMs() < deps.getLongUnlockUntil()) {
        const t = longestReady(s);
        if (t)
          return t;
      }
      for (const t of techPlan()) {
        if (s.unlocked(t.b))
          continue;
        if (s.research?.building === t.b || s.queue.some((q) => q.building === t.b))
          return null;
        return t;
      }
      return null;
    }
    function nextQueueable(s) {
      if (deps.coreOwns() || !s.canQueue || s.researchIdle || 5 - s.queue.length - (s.research ? 1 : 0) <= 0)
        return null;
      return techPlan().find((t) => !s.unlocked(t.b) && s.research?.building !== t.b && !s.queue.some((q) => q.building === t.b)) ?? null;
    }
    const pendingTech = (s, b) => s.research?.building === b || s.queue.some((q) => q.building === b);
    const TARGET_FNS = {
      demand(s, row, t) {
        const started = bId(t.startedBy);
        if (!(s.unlocked(started) || s.research?.building === started))
          return s.totalBuildings >= t.early.at ? t.early.n : t.early.else;
        const per = s.st.layouts?.[row.r]?.fx?.rate ?? 1;
        const item = iId(t.item), eat = s.eatPerMin[item] ?? 0;
        const forDemand = s.has(item) >= eat * t.stockMinutes ? 0 : Math.ceil(eat * t.headroom / per);
        return Math.max(cfg[t.cfg], t.per[1] * cfg[t.per[0]], forDemand);
      },
      feed(s, row, t) {
        const min = cfg[t.min], fr = rId(t.feeds);
        const sheet = s.recipe(fr), mine = s.recipe(row.r), out = mine?.outputs?.[0];
        const per = out && sheet?.inputs.find((i) => i.item === out.item)?.amount;
        if (!per)
          return min;
        const rate = (x) => s.st.layouts?.[x]?.fx?.rate ?? 1;
        const smelters = Math.max(cfg[t.count], s.running(bId(t.by), fr));
        const eat = smelters * rate(fr) * per / sheet.ticks, make = rate(row.r) * out.amount / mine.ticks;
        return Math.max(min, Math.ceil(eat / make - 0.000000001));
      },
      gold: (s, row, t) => Number.isFinite(cfg[t.cfg]) ? cfg[t.cfg] : techPlan().some((x) => !x.optional && !s.unlocked(x.b)) ? t.auto : 0
    };
    const rowOf = (r) => TARGETS.find((x) => x.r === r);
    const targetOf = (s, row) => row.target.type ? TARGET_FNS[row.target.type](s, row, row.target) : cfg[row.target.cfg];
    const recipeTarget = (s, r) => targetOf(s, rowOf(r));
    const mineTarget = (s, r) => recipeTarget(s, r);
    const goldTarget = (s) => recipeTarget(s, R.MINE_GOLD);
    function pickRecipe(s, b) {
      for (const r of ASSIGN[b].pick) {
        const row = rowOf(r);
        if ((!row.assignWhen || planHolds(s, row.assignWhen)) && s.running(b, r) < targetOf(s, row))
          return r;
      }
      return null;
    }
    const isPick = (b) => !!ASSIGN[b]?.pick;
    const cappedFree = (s, b) => Math.max(0, recipeTarget(s, ASSIGN[b].capped) - s.running(b, ASSIGN[b].capped));
    const isCapped = (b) => ASSIGN[b]?.capped != null;
    const poolTake = (s, b, n) => isCapped(b) ? Math.min(n, cappedFree(s, b)) : n;
    function poolRecipe(s, b) {
      if (isCapped(b))
        return cappedFree(s, b) > 0 ? ASSIGN[b].capped : null;
      return isPick(b) ? pickRecipe(s, b) : TASK[b];
    }
    const poolFor = (s, b, r) => (s.pool[b] ?? 0) > 0 && pickRecipe(s, b) === r ? s.pool[b] : 0;
    const haveOf = (s, row) => row.have === "owned" ? s.owned(row.b) : row.have === "running" ? s.running(row.b, row.r) : s.running(row.b, row.r) + poolFor(s, row.b, row.r);
    function criticalTargets(s) {
      const out = [];
      for (const row of TARGETS) {
        if (row.when && !planHolds(s, row.when))
          continue;
        const target = targetOf(s, row), have = haveOf(s, row);
        if (s.unlocked(row.b) && have < target)
          out.push({ b: row.b, recipe: row.r, target, have });
      }
      return out;
    }
    const unpackCache = new Map;
    const unpack = (str) => {
      let o = unpackCache.get(str);
      if (!o) {
        o = Object.freeze(Object.fromEntries(str.split(" ").map((t) => {
          const [x, y, item, rot] = t.split(/[,:]/).map(Number);
          return [`${x},${y}`, Object.freeze({ item, rot })];
        })));
        unpackCache.set(str, o);
      }
      return o;
    };
    const X3_MERGE = (eq) => unpack(`0,0:${eq}:0 0,1:${eq}:0 1,0:123:0 1,1:123:0 2,0:127:0 2,1:123:3 3,0:123:0 4,0:123:0 4,1:${eq}:0`);
    const WORKSHOP_V1 = core.floorDesigns.workshopV1;
    const RIVET_X3 = core.floorDesigns.rivetX3;
    const FURNITURE_V1 = new Set(["Make Bookshelf", "Make Table", "Make Chair"]);
    const FURNITURE_RIVET = new Set(["Make Bench", "Make Desk"]);
    const FLOOR_LIBRARY = [
      {
        name: "x3 merge",
        rate: 3,
        fits: (s, r) => {
          const rc = s.recipe(r), b = rc && s.bld(rc.building);
          if (!rc || rc.inputs.length || b.floor_w !== 5 || b.floor_h !== 2)
            return null;
          return b.operations?.includes("Extract") ? unpack(core.floorDesigns.mineX3) : b.operations?.includes("Cultivate") ? X3_MERGE(122) : null;
        }
      },
      { name: "Saw x2", rate: 2, recipes: ["Saw Planks"], cells: core.floorDesigns.sawX2 },
      { name: "Smelt x3", rate: 3, recipes: ["Roll Iron Sheet", "Roll Steel Sheet", "Roll Aluminum Sheet", "Draw Copper Wire"], cells: core.floorDesigns.smeltX3 },
      { name: "Kiln x3", rate: 3, recipes: ["Mix Concrete", "Blow Glass"], cells: core.floorDesigns.kilnX3 },
      { name: "Power x2", rate: 2, recipes: ["Burn Coal"], cells: core.floorDesigns.powerX2 },
      { name: "Frame Timber x5", rate: 5, recipes: ["Assemble Wooden Frame"], cells: WORKSHOP_V1 },
      { name: "Workshop v1 x5", rate: 5, fits: (s, r) => FURNITURE_V1.has(s.recipe(r)?.name) ? unpack(WORKSHOP_V1) : null },
      { name: "Rivet x3", rate: 3, recipes: ["Assemble Iron Frame"], cells: RIVET_X3 },
      { name: "Rivet x3 (two inputs)", rate: 3, fits: (s, r) => FURNITURE_RIVET.has(s.recipe(r)?.name) ? unpack(RIVET_X3) : null }
    ];
    const keyCache = new WeakMap;
    const cellsKey = (cells) => {
      const frozen = cells && Object.isFrozen(cells);
      if (frozen) {
        const k = keyCache.get(cells);
        if (k !== undefined)
          return k;
      }
      const k = JSON.stringify(Object.entries(cells ?? {}).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
      if (frozen)
        keyCache.set(cells, k);
      return k;
    };
    function bomOf(s, cells) {
      const out = {};
      for (const c of Object.values(cells ?? {}))
        for (const m of s.catalog.pieces?.[c.item]?.materials ?? [])
          out[m.item] = (out[m.item] ?? 0) + m.amount;
      return out;
    }
    const listToMap = (list) => Object.fromEntries((list ?? []).map((i) => [i.item, i.amount]));
    const scoreCache = new Map;
    let scorerBroken = false;
    function engineRate(s, r, cells) {
      if (!s.engine || scorerBroken)
        return null;
      const k = `${r}|${cellsKey(cells)}`;
      if (scoreCache.has(k))
        return scoreCache.get(k);
      try {
        const out = s.engine.evaluateLayout(r, JSON.stringify(cells));
        const rate = (typeof out === "string" ? JSON.parse(out) : out)?.fx?.rate ?? null;
        if (scoreCache.size >= 20000)
          scoreCache.clear();
        scoreCache.set(k, rate);
        return rate;
      } catch {
        scorerBroken = true;
        return null;
      }
    }
    function floorPlans(s) {
      if (s._floors)
        return s._floors;
      const tasks = new Map;
      for (const g of s.groups)
        if (g.recipe != null && g.count > 0)
          tasks.set(g.recipe, (tasks.get(g.recipe) ?? 0) + g.count);
      const out = [];
      for (const [r, buildings] of tasks) {
        const rc = s.recipe(r);
        if (!rc)
          continue;
        const lay = s.st.layouts?.[r];
        const curBom = lay?.bom ? listToMap(lay.bom) : listToMap(s.bld(rc.building).default_kit);
        const cur = { name: lay ? "current plan" : "default plan", rate: lay?.fx?.rate ?? (lay ? engineRate(s, r, lay.cells) : null) ?? 1, key: lay ? cellsKey(lay.cells) : null };
        const cands = [];
        for (const e of FLOOR_LIBRARY) {
          const cells = e.fits ? e.fits(s, r) : e.recipes.includes(rc.name) ? unpack(e.cells) : null;
          if (cells)
            cands.push({ name: e.name, cells, known: e.rate });
        }
        for (const [name, d] of Object.entries(s.st.designs?.[r] ?? {}))
          cands.push({ name: `saved "${name}"`, cells: d.cells, known: d.fx?.rate ?? null });
        let best = null;
        for (const c of cands) {
          const scored = engineRate(s, r, c.cells);
          c.rate = scored ?? c.known ?? 0;
          c.scored = scored != null;
          c.bom = bomOf(s, c.cells);
          c.key = cellsKey(c.cells);
          c.value = Object.entries(c.bom).reduce((a, [i, n]) => a + n * (s.catalog.items[i]?.base_value ?? 0), 0);
          if (!best || c.rate > best.rate || c.rate === best.rate && c.value < best.value)
            best = c;
        }
        const upgrade = !!best && best.rate > cur.rate && best.key !== cur.key;
        const delta = {};
        if (upgrade)
          for (const [i, n] of Object.entries(best.bom)) {
            const d = (n - (curBom[i] ?? 0)) * buildings;
            if (d > 0)
              delta[i] = d;
          }
        out.push({ r, task: rc.name, building: rc.building, buildings, cur, best, upgrade, delta });
      }
      s._floors = out;
      return out;
    }
    function floorBlock(s, f) {
      const short = Object.entries(f.delta).filter(([i, n]) => s.has(+i) < n);
      if (!short.length)
        return null;
      return { why: `waiting for parts: ${short.map(([i, n]) => `${Math.floor(s.has(+i))}/${n} ${iname(s, +i)}`).join(", ")}`, short };
    }
    function floorReserve(s, item) {
      if (!cfg.floorUpgrades || !s.madeHere.has(item))
        return 0;
      let r = 0;
      for (const f of floorPlans(s))
        if (f.upgrade && floorBlock(s, f))
          r += f.delta[item] ?? 0;
      return r;
    }
    function floorTable(s) {
      return floorPlans(s).map((f) => {
        const block = f.upgrade ? floorBlock(s, f) : null;
        return {
          task: f.task,
          buildings: f.buildings,
          now: `x${f.cur.rate}`,
          best: `x${f.best?.rate ?? "?"}`,
          plan: f.best?.name ?? "—",
          scored: f.best?.scored ? "live" : "known",
          parts: f.upgrade ? Object.entries(f.delta).map(([i, n]) => `${n} ${iname(s, +i)}`).join(", ") || "—" : "—",
          status: !f.upgrade ? "✓ at best" : block ? block.why : "ready to apply"
        };
      });
    }
    const planDone = (s) => planHolds(s, PLAN().done);
    function phaseOf(s) {
      if (planDone(s))
        return "done";
      const ps = PLAN().phases;
      for (const p of ps)
        if (!planHolds(s, p.until))
          return p.phase;
      return ps[ps.length - 1].phase + 1;
    }
    let A = null;
    const setActions = (actionsMod) => {
      A = actionsMod;
    };
    const STOP = Symbol("stop");
    function* candidates(s) {
      let owns, nt, qt;
      const ctx = {
        owns: () => owns ??= deps.coreOwns(),
        nt: () => nt === undefined ? nt = nextTech(s) : nt,
        qt: () => qt === undefined ? qt = ctx.nt() ? null : nextQueueable(s) : qt
      };
      for (const r of PLAN().rules) {
        if (!r.keep && ctx.owns())
          continue;
        const f = RULES[r.rule];
        if (!f)
          throw new Error("plan preset: unknown rule " + r.rule);
        if ((yield* f(s, ctx, r)) === STOP)
          return;
      }
    }
    const RULES = {
      *resumePaused(s) {
        if (!cfg.resumePaused)
          return;
        for (const g of s.groups) {
          if (!g.paused || !deps.billPaused.has(g.id) || deps.userPaused.has(g.id) || deps.keptPaused.has(g.id))
            continue;
          const mw = s.drawOf(g.building) * g.count;
          if (s.money < moneyFloor(s, mw) + mw * 1000) {
            yield { wait: `"${g.name}" is paused (unpaid bill?): waiting for cash to resume` };
            continue;
          }
          yield A.act(`resume:${g.id}`, `resume "${g.name}" (paused, bills affordable again)`, { msg: { type: "SetPaused", group: g.id, paused: false }, until: (x) => !x.st.groups[g.id]?.paused });
        }
      },
      *power(s) {
        const powerShort = s.powerNeed - s.powerBought;
        if (powerShort > s.powerHave && !s.autoPower) {
          const level = Math.min(MAX_POWER, powerShort);
          if (level > s.powerHave) {
            yield A.act("power", `power: groups draw ${s.powerNeed} MW${s.powerBought > 0 ? `, ${s.powerBought} MW bought` : ""}, subscribed ${s.powerHave}`, { msg: { type: "SetSubscription", region: REGION4, utility: "power", level }, until: (x) => x.powerHave === level });
          }
          if (powerShort > MAX_POWER)
            yield { wait: `power need ${powerShort} MW is above the ${MAX_POWER} MW grid cap` };
        }
      },
      *boosterCleanup(s) {
        for (const [bs, left] of Object.entries(deps.boosterLeft)) {
          const b = +bs, n = Math.min(left, s.pool[b] ?? 0);
          if (!left)
            continue;
          if (!n) {
            deps.boosterLeft[b] = 0;
            continue;
          }
          const p0 = s.pool[b];
          const a = A.act(`booster:cleanup:${b}`, `CD booster cleanup: demolish ${n} leftover ${bname(s, b)}`, { msg: { type: "DemolishBuilding", building: b, amount: n, region: REGION4 }, until: (x) => (x.pool[b] ?? 0) <= p0 - n });
          a.meta = { b, n };
          yield a;
        }
      },
      *assignPool(s) {
        for (const [bs, total] of Object.entries(s.pool)) {
          const b = +bs;
          const n = total - (deps.boosterLeft[b] ?? 0) - deps.farmCamps(s, b);
          if (n <= 0)
            continue;
          const r = poolRecipe(s, b);
          if (r == null)
            continue;
          yield A.assignAction(s, b, r, isPick(b) ? 1 : poolTake(s, b, n));
        }
      },
      *idleGroups(s) {
        for (const g of s.groups) {
          if (g.recipe != null || isCapped(g.building))
            continue;
          const r = poolRecipe(s, g.building);
          if (r == null)
            continue;
          yield A.act(`recipe:${g.id}`, `idle group "${g.name}" → ${NAMES[r]}`, { msg: { type: "SetRecipe", group: g.id, recipe: r }, until: (x) => x.st.groups[g.id]?.recipe === r });
        }
      },
      *buyKits(s) {
        if (!cfg.buyKits)
          return;
        for (const p of A.partsToBuy(s)) {
          yield* A.withdrawActions(s, p.item, p.want, "parts for kits/prototype");
          if (p.need > 0)
            yield* A.buyActions(s, p.item, p.need, "parts for kits/prototype");
        }
      },
      *unlock(s, ctx) {
        const nt = ctx.nt(), qt = ctx.qt(), t6 = nt ?? qt;
        if (!t6)
          return;
        const tech = s.catalog.techs.find((t) => t.building === t6.b);
        const proto = s.bld(t6.b).build_items ?? [];
        const why = `${qt ? "queue" : "unlock"} ${bname(s, t6.b)}`;
        if (!tech)
          yield { wait: `${why}: not in the tech tree` };
        else if (!s.researchIdle && !qt)
          yield { wait: `${why}: research slot busy` };
        else if (tech.requires != null && !s.unlocked(tech.requires) && !(qt && pendingTech(s, tech.requires)))
          yield { wait: `${why}: needs ${bname(s, tech.requires)} first` };
        else if (s.cd < tech.cost)
          yield { wait: `${why}: ${s.cd} / ${tech.cost} CD` };
        else {
          const gate = t6.gate ? t6.gate(s) : true;
          const lack = proto.filter((i) => s.has(i.item) < i.amount);
          if (gate !== true)
            yield { wait: `${why}: ${gate}` };
          else if (lack.length)
            yield { wait: `${why}: need ${lack.map((i) => `${Math.ceil(i.amount - s.has(i.item))} more ${iname(s, i.item)}${whyNoneMade(s, i.item)}`).join(", ")}` };
          else {
            yield A.act(`tech:${t6.b}`, `${why} (${tech.cost} CD${proto.length ? " + " + proto.map((i) => `${i.amount} ${iname(s, i.item)}`).join(", ") : ""})`, { msg: { type: qt ? "QueueTech" : "StartTech", building: t6.b, region: REGION4 }, until: (x) => pendingTech(x, t6.b) || x.unlocked(t6.b) });
          }
        }
      },
      *floors(s) {
        yield* A.floorActions(s);
      },
      *sell(s) {
        yield* A.sellActions(s);
      },
      *planBuildings(s) {
        const targets = criticalTargets(s);
        for (const t of targets) {
          const items = s.bld(t.b).build_items ?? [];
          const short = items.find((i) => s.has(i.item) < i.amount + (HOME_MADE.includes(i.item) ? A.reserveFor(s, i.item, t, targets) : 0));
          const label = `${bname(s, t.b)}${isPick(t.b) ? ` (${NAMES[t.recipe]})` : ""} ${t.have + 1}/${t.target === Infinity ? "∞" : t.target}`;
          if (short) {
            yield { wait: `${label}: waiting for ${iname(s, short.item)}${whyNoneMade(s, short.item)}` };
            continue;
          }
          if (s.owned(t.b) > s.equipped(t.b)) {
            yield { wait: `${label}: a ${bname(s, t.b)} is still waiting for its floor kit` };
            continue;
          }
          const gold = !!TARGETS.find((x) => x.b === t.b && x.r === t.recipe)?.openEnded;
          const wall = gold ? Math.max(cfg.maxAcrePriceCritical, s.money / 100 * cfg.landCashShare) : Infinity;
          const a = A.buildSteps(s, t.b, label, wall, gold ? t.recipe : null, gold);
          if (a.steps) {
            yield a;
            continue;
          }
          if (a.money && cfg.saveForCritical) {
            yield { ...a, final: true };
            return STOP;
          }
          yield a;
        }
      },
      *booster(s, ctx) {
        yield* A.boosterActions(s, ctx.nt());
      },
      *fillers(s, ctx, r) {
        if (deps.farmInfo()?.resumable) {
          yield { wait: "camps/farms wait: CD Farm has an interrupted run (resume or discard it in CD Farm)" };
          return STOP;
        }
        const [fa, fb] = r.of.map(bId);
        const payback = (x) => {
          const inc = S.incomePerMin(s, TASK[x]);
          return inc > 0 ? (buildCost(s, x) + s.bld(x).acres * acrePrice(s.landBought)) / inc : Infinity;
        };
        const pf = payback(fa), pc = payback(fb);
        const b = pf < pc || pf === pc && buildCost(s, fa) < buildCost(s, fb) ? fa : fb;
        const unequipped = s.owned(fb) + s.owned(fa) - s.equipped(fb) - s.equipped(fa);
        if (unequipped >= cfg.maxUnequippedCamps) {
          yield { wait: `${unequipped} camps/farms still waiting for their Wood kit` };
          return STOP;
        }
        const w = bId(r.wallAfter), workshopStarted = s.unlocked(w) || s.research?.building === w;
        yield A.buildSteps(s, b, `${bname(s, b)} #${s.owned(b) + 1}`, workshopStarted ? cfg.maxAcrePrice : cfg.maxAcrePriceEarly, TASK[b], true);
      }
    };
    function decide(s) {
      const waits = [];
      for (const c of candidates(s)) {
        if (c.steps) {
          if (deps.usesCourier(c))
            c.meta = { ...c.meta ?? {}, courierReadyAt: s.courierReadyAt };
          if (deps.cooling(c.key)) {
            waits.push(`backing off "${c.reason}" (${deps.cooldowns.get(c.key).why || "not confirmed"})`);
            continue;
          }
          return c;
        }
        waits.push(c.wait);
        if (c.final)
          break;
      }
      const isNote = (w) => /^no seller|^courier busy|backing off/.test(w);
      const main = waits.find((w) => !isNote(w)) ?? waits[0] ?? "nothing to do";
      const extra = waits.filter((w) => w !== main && /^no seller|backing off/.test(w));
      return { wait: main + (extra.length ? ` | ${extra.slice(0, 2).join(" | ")}` : ""), waits };
    }
    return {
      tables,
      setActions,
      getTablesFor: () => tablesFor,
      getNames: () => NAMES,
      getHomeMade: () => HOME_MADE,
      getNeverSell: () => NEVER_SELL,
      getNeverBuy: () => NEVER_BUY,
      getSell: () => SELL,
      getBooster: () => BOOSTER,
      getScorerBroken: () => scorerBroken,
      techPlan,
      nextTech,
      recipeTarget,
      mineTarget,
      goldTarget,
      criticalTargets,
      poolTake,
      poolRecipe,
      cellsKey,
      bomOf,
      floorPlans,
      floorBlock,
      floorReserve,
      floorTable,
      planDone,
      phaseOf,
      decide
    };
  }

  // src/autopilot/actions.js
  function createActions(core, cfg, S, deps) {
    const { B, courierCU, usd, iname, bname, acrePrice, landCost, buildCost, moneyFloor } = S;
    const act = (key, reason, ...steps) => ({ key, reason, steps });
    const withMeta = (meta, a) => Object.assign(a, { meta });
    const courierBackInMs = (s) => Math.max(s.courierWaitTicks * 500, deps.getCourierHoldUntil() - deps.nowMs(), 0);
    function courierEta(s) {
      const ms = courierBackInMs(s);
      return ms > 0 ? `back in ${Math.ceil(ms / 1000)} s` : "back now";
    }
    function groupFor(s, b, r) {
      return s.groups.filter((g) => g.building === b && g.recipe === r).sort((a, z) => z.count - a.count)[0];
    }
    function assignAction(s, b, r, n) {
      const g = groupFor(s, b, r);
      if (g) {
        const c0 = g.count;
        return act(`assign:${g.id}`, `pool: assign ${n} ${bname(s, b)} → "${g.name}"`, { msg: { type: "AssignBuildings", group: g.id, amount: n }, until: (x) => (x.st.groups[g.id]?.count ?? 0) >= c0 + n });
      }
      const id = s.nextGroupId, NAMES = deps.getNames();
      return act(`create:${b}:${r}`, `pool: create group "${NAMES[r]}" with ${n} ${bname(s, b)}`, {
        msg: { type: "CreateGroup", building: b, amount: n, name: NAMES[r] ?? bname(s, b), region: REGION4 },
        until: (x) => x.st.groups[id]?.building === b && x.st.groups[id]?.recipe == null
      }, { msg: { type: "SetRecipe", group: id, recipe: r }, until: (x) => x.st.groups[id]?.recipe === r });
    }
    function sellersOf(s, item, amount) {
      const it = s.catalog.items[item] ?? {};
      const cap = (it.base_value || 0) * cfg.maxBuyPrice;
      return [
        ...s.deals.filter((d) => d.side === "Buy" && d.item === item && d.amount > 0).map((d) => {
          const n = Math.min(amount, d.amount);
          return { key: `fill:${d.id}`, n, unit: d.price / d.amount, msg: { type: "FillDeal", deal: d.id, amount: n, hire: null, region: REGION4, courier: true } };
        }),
        ...s.orders.filter((o) => o.side === "Sell" && o.item === item && o.amount > 0).map((o) => {
          const n = Math.min(amount, o.amount);
          return { key: `order:${o.id}`, n, unit: o.unit_price * 1.02, msg: { type: "FillOrder", order: o.id, amount: n, hire: null, region: REGION4, courier: false } };
        })
      ].filter((o) => !cap || o.unit <= cap).sort((a, z) => a.unit - z.unit);
    }
    const priceCents = (s, item, mult) => Math.max(1, Math.round((s.catalog.items[item]?.base_value ?? 0) * mult));
    function* postBuyOrder(s, item, amount, unit, why) {
      const mine = s.myOrders.find((o) => o.side === "Buy" && o.item === item);
      if (mine) {
        yield { wait: `${why}: your buy order for ${mine.amount} @ ${usd(mine.unit_price)} is waiting for a player` };
        return;
      }
      const since = deps.nowMs() - (deps.posted[item] ?? -Infinity);
      if (since < cfg.orderHoldHours * 3600000) {
        yield { wait: `${why}: buy order posted ${Math.round(since / 60000)} min ago, waiting for a player` };
        return;
      }
      if (!cfg.postBuyOrders || s.money - unit * amount * 1.02 < moneyFloor(s))
        return;
      const n0 = s.myOrders.length;
      yield withMeta({ item }, act(`post:${item}`, `${why}: post a buy order for ${amount} ${iname(s, item)} @ ${usd(unit)} (escrows ${usd(unit * amount)})`, {
        msg: { type: "PostOrder", side: "Buy", item, amount, unit_price: unit, region: REGION4 },
        until: (x) => x.myOrders.length > n0 || x.myOrders.some((o) => o.side === "Buy" && o.item === item)
      }));
    }
    function* floorPartBuys(s, item, need, why) {
      if (!(cfg.floorBuyMult > 0) || need <= 0)
        return;
      s.bookWanted = true;
      if (!s.ordersKnown) {
        yield { wait: `${why}: player order book not loaded yet` };
        return;
      }
      const it = s.catalog.items[item] ?? {};
      const amount = Math.max(1, Math.min(Math.ceil(need), Math.floor(courierCU() / (it.cargo_weight || 1))));
      const cap = priceCents(s, item, cfg.floorBuyMult);
      const offers = s.orders.filter((o) => o.side === "Sell" && o.item === item && o.unit_price * 1.02 <= cap).sort((a, z) => a.unit_price - z.unit_price);
      for (const o of offers) {
        const n = Math.min(amount, o.amount);
        const cost = Math.ceil(o.unit_price * 1.02 * n);
        if (s.money - cost < moneyFloor(s)) {
          yield { wait: `${why}: need ${usd(cost)} for ${n} ${iname(s, item)}` };
          return;
        }
        const m0 = s.money, u0 = s.atExchange(item);
        yield act(`order:${o.id}`, `${why}: buy ${n} ${iname(s, item)} from a player @ ${usd(o.unit_price)} (lands at the Exchange)`, { msg: { type: "FillOrder", order: o.id, amount: n, hire: null, region: REGION4, courier: false }, until: (x) => x.atExchange(item) > u0 || x.money < m0 - cost / 2 });
      }
      if (!s.madeHere.has(item))
        yield* postBuyOrder(s, item, amount, cap, why);
    }
    function* buyActions(s, item, need, why) {
      const it = s.catalog.items[item] ?? {};
      const amount = Math.max(1, Math.min(Math.ceil(need), Math.floor(courierCU() / (it.cargo_weight || 1))));
      s.bookWanted = true;
      if (!s.dealsKnown) {
        yield { wait: `${why}: market board not loaded (open the Market page once)` };
        return;
      }
      if (!s.ordersKnown) {
        yield { wait: `${why}: player order book not loaded yet` };
        return;
      }
      const offers = sellersOf(s, item, amount);
      if (!offers.length) {
        yield* postBuyOrder(s, item, amount, priceCents(s, item, cfg.buyOrderMult), `no seller for ${iname(s, item)}`);
        yield { wait: `no seller for ${Math.ceil(need)} ${iname(s, item)} under ${cfg.maxBuyPrice}× base (buy it by hand)` };
        return;
      }
      for (const o of offers) {
        const cost = Math.ceil(o.unit * o.n);
        if (s.money - cost < moneyFloor(s)) {
          yield { wait: `${why}: need ${usd(cost)} for ${o.n} ${iname(s, item)}` };
          return;
        }
        if (o.msg.courier && !s.courierFree) {
          yield { wait: `courier busy (${courierEta(s)}): ${why}` };
          return;
        }
        const { shipId: id0, money: m0 } = s, u0 = s.atExchange(item);
        yield act(o.key, `${why}: buy ${o.n} ${iname(s, item)} for ~${usd(cost)}`, { msg: o.msg, until: (x) => x.shipId > id0 || x.atExchange(item) > u0 || x.money < m0 - cost / 2 });
      }
    }
    const transferMsg = (item, amount, toExchange, listCents = null) => ({
      type: "TransferStock",
      from: REGION4,
      to: REGION4,
      item,
      amount,
      courier: true,
      from_exchange: !toExchange,
      to_exchange: toExchange,
      list_price: toExchange ? listCents : null
    });
    function* withdrawActions(s, item, want, why) {
      if (s.autoDeliver)
        return;
      const load = Math.floor(courierCU() / (s.catalog.items[item]?.cargo_weight || 1));
      const n = Math.min(s.atExchange(item), Math.ceil(want - s.has(item) - (s.inbound[item] ?? 0)), load);
      if (!(n > 0))
        return;
      if (!s.courierFree) {
        yield { wait: `courier busy (${courierEta(s)}): ${why}: withdraw ${n} ${iname(s, item)} from the Exchange` };
        return;
      }
      const id0 = s.shipId, u0 = s.atExchange(item);
      yield act(`withdraw:${item}`, `${why}: withdraw ${n} ${iname(s, item)} from the Exchange`, { msg: transferMsg(item, n, false), until: (x) => x.shipId > id0 || x.atExchange(item) < u0 });
    }
    function* floorActions(s) {
      if (!cfg.floorUpgrades)
        return;
      for (const f of deps.floorPlans(s)) {
        if (!f.upgrade)
          continue;
        const label = `floorplan ${f.task}: x${f.cur.rate} → x${f.best.rate} (${f.best.name}${f.best.scored ? ", scored live" : ""}) on ${f.buildings} building(s)`;
        const block = deps.floorBlock(s, f);
        if (block) {
          for (const [i, n] of block.short) {
            yield* withdrawActions(s, +i, n, `parts for ${f.task} floorplan`);
            yield* floorPartBuys(s, +i, n - s.has(+i) - (s.inbound[+i] ?? 0) - s.atExchange(+i), `parts for ${f.task} floorplan`);
          }
          yield { wait: `${label}: ${block.why}` };
          continue;
        }
        const key = f.best.key, cells = f.best.cells, r = f.r;
        const parts = Object.entries(f.delta).map(([i, n]) => `${n} ${iname(s, +i)}`).join(", ") || "no extra parts";
        yield withMeta({ r, rate: f.best.rate }, act(`floor:${r}`, `${label}, uses ${parts}`, { msg: { type: "EditLayout", recipe: r, cells }, until: (x) => deps.cellsKey(x.st.layouts?.[r]?.cells) === key }));
      }
    }
    function reserveFor(s, item, t, targets) {
      const amt = (list) => (list ?? []).find((i) => i.item === item)?.amount ?? 0;
      const nt = deps.nextTech(s);
      let r = nt ? amt(s.bld(nt.b).build_items) : 0;
      for (const u of targets) {
        if (u === t)
          break;
        r += amt(s.bld(u.b).build_items);
      }
      return r;
    }
    function sellReserve(s, item) {
      const SELL = deps.getSell();
      const amt = (list) => (list ?? []).find((i) => i.item === item)?.amount ?? 0;
      let r = (SELL.reserve[item] != null ? cfg[SELL.reserve[item]] : 0) + cfg.sellKeepMinutes * (s.eatPerMin[item] ?? 0) + (s.kitOwed[item] ?? 0) + deps.floorReserve(s, item);
      const nt = deps.nextTech(s);
      if (nt)
        r += amt(s.bld(nt.b).build_items);
      for (const t of deps.criticalTargets(s).slice(0, 2))
        r += amt(s.bld(t.b).build_items) + amt(s.kitFor(t.b, t.recipe));
      return Math.ceil(r);
    }
    function partsToBuy(s) {
      const HOME_MADE = deps.getHomeMade(), NEVER_BUY = deps.getNeverBuy();
      const want = {};
      for (const [item, n] of Object.entries(s.kitOwed))
        if (!s.madeHere.has(+item))
          want[item] = n;
      const nt = deps.nextTech(s);
      if (nt) {
        const tech = s.catalog.techs.find((t) => t.building === nt.b);
        if (tech && s.cd >= tech.cost) {
          for (const i of s.bld(nt.b).build_items ?? []) {
            if (HOME_MADE.includes(i.item) || NEVER_BUY.includes(i.item))
              continue;
            want[i.item] = (want[i.item] ?? 0) + i.amount;
          }
        }
      }
      return Object.entries(want).map(([item, amount]) => ({ item: +item, want: amount, need: amount - s.has(+item) - (s.inbound[+item] ?? 0) - s.atExchange(+item) }));
    }
    function boosterAcresHeld(s) {
      const BOOSTER = deps.getBooster();
      if (!cfg.cdBooster || !s.unlocked(BOOSTER.after))
        return 0;
      if (!(deps.successes.get("land:booster") || deps.successes.get("booster:cdfarm")) || !deps.nextTech(s))
        return 0;
      return Math.min(cfg.boosterAcres, s.freeAcres);
    }
    function buildSteps(s, b, why, maxAcre, r = null, orWall = false) {
      const needAcres = Math.max(0, s.bld(b).acres - (s.freeAcres - boosterAcresHeld(s)));
      const floor = moneyFloor(s, s.drawOf(b));
      if (needAcres > 0) {
        const cap = s.acreCap ?? ACRE_CAP3;
        if (s.acresOwned + needAcres > cap)
          return { wait: `${why}: Heartland is at its ${cap}-acre cap`, wall: true };
        const lc = landCost(s, needAcres);
        const inc = r == null ? 0 : S.incomePerMin(s, r);
        const top = acrePrice(s.landBought + needAcres - 1);
        const h = inc > 0 ? (lc + buildCost(s, b)) / inc / 60 : Infinity;
        if (inc > 0 && !orWall && h > cfg.landPaybackHours)
          return { wait: `${why}: ${needAcres} acre(s) + ${bname(s, b)} would pay back in ${h.toFixed(1)} h (limit ${cfg.landPaybackHours} h)`, wall: true };
        if ((!(inc > 0) || orWall) && h > cfg.landPaybackHours && top > maxAcre * 100)
          return { wait: `${why}: next acre ${usd(top)} is above the ${usd(maxAcre * 100)} land wall`, wall: true };
        if (s.money - lc - buildCost(s, b) < floor)
          return { wait: `${why}: saving for ${needAcres} acre(s) + ${bname(s, b)} (${usd(lc + buildCost(s, b))})`, money: true };
        const l0 = s.landBought;
        return act("land", `${why}: buy ${needAcres} acre(s) for ${usd(lc)}`, { msg: { type: "BuyLand", amount: needAcres, region: REGION4 }, until: (x) => x.landBought >= l0 + needAcres });
      }
      const cost = buildCost(s, b);
      if (s.money - cost < floor)
        return { wait: `${why}: saving ${usd(cost)} for ${bname(s, b)} (have ${usd(s.money)})`, money: true };
      const o0 = s.owned(b);
      return act(`build:${b}`, `${why}: build ${bname(s, b)} for ${usd(cost)}`, { msg: { type: "BuyBuilding", building: b, amount: 1, region: REGION4 }, until: (x) => x.owned(b) >= o0 + 1 });
    }
    function* boosterActions(s, nt) {
      const BOOSTER = deps.getBooster();
      if (!cfg.cdBooster || !nt || !s.unlocked(BOOSTER.after) || !s.researchIdle)
        return;
      const tech = s.catalog.techs.find((t) => t.building === nt.b);
      if (!tech || s.cd >= tech.cost || tech.requires != null && !s.unlocked(tech.requires))
        return;
      const fi = deps.farmInfo();
      if (fi?.resumable) {
        yield { wait: "CD booster waits: CD Farm has an interrupted run (resume or discard it in CD Farm)" };
        return;
      }
      if (typeof fi?.f.start !== "function") {
        yield { wait: "CD booster waits: CD Farm is not loaded" };
        return;
      }
      if (Object.values(deps.boosterLeft).some((n) => n > 0))
        return;
      if (s.money < cfg.boosterMinCash * 100)
        return;
      if (s.freeAcres < 1) {
        const want = Math.max(1, cfg.boosterAcres), acreCap = s.acreCap ?? ACRE_CAP3;
        if (s.acresOwned + want > acreCap)
          return;
        const cap = Math.max(cfg.maxAcrePriceCritical, s.money / 100 * Math.max(cfg.landCashShare, 0.1)) * 100;
        if (acrePrice(s.landBought + want - 1) > cap) {
          yield { wait: `CD booster: next acre ${usd(acrePrice(s.landBought))} above the land wall` };
          return;
        }
        const lc = landCost(s, want), l0 = s.landBought;
        if (s.money - lc < Math.max(moneyFloor(s), cfg.boosterKeepCash * 100))
          return;
        yield act("land:booster", `CD booster: buy ${want} acre(s) to build on (${usd(lc)}, reused)`, { msg: { type: "BuyLand", amount: want, region: REGION4 }, until: (x) => x.landBought >= l0 + want });
        return;
      }
      const keep = Math.max(moneyFloor(s), cfg.boosterKeepCash * 100);
      if (s.money - buildCost(s, BOOSTER.b) < keep)
        return;
      if (deps.nowMs() - deps.getFarmSeenBusyAt() < cfg.boosterFarmGapMs) {
        yield { wait: `CD booster: CD Farm just stopped, waiting ${cfg.boosterFarmGapMs / 1000} s before starting it again` };
        return;
      }
      const opts = {
        targetCd: tech.cost,
        budget: "reserve",
        minMoney: Math.ceil(keep / 100),
        batch: cfg.boosterBatch,
        reserveAcres: 0,
        fullBatch: false,
        existingPool: "keep",
        maxSpendPerMin: Infinity,
        building: BOOSTER.b,
        region: REGION4,
        runOnly: true,
        by: `Autopilot: CD for ${bname(s, nt.b)}`
      };
      const a = act("booster:cdfarm", `CD booster via CD Farm: farm ${tech.cost - s.cd} CD for ${bname(s, nt.b)} (keeps ${usd(keep)})`);
      const W = typeof window !== "undefined" ? window : globalThis;
      a.call = () => {
        fi.f.start(opts);
        return !!W.cdFarm?.running;
      };
      a.callInfo = `cdFarm.start(${JSON.stringify(opts)})`;
      yield a;
    }
    function* sellActions(s) {
      const SELL = deps.getSell(), NEVER_SELL = deps.getNeverSell();
      if (!s.dealsKnown) {
        yield { wait: "selling: market board not loaded (open the Market page once)" };
        return;
      }
      const load = (item) => Math.floor(courierCU() / (s.catalog.items[item]?.cargo_weight || 1));
      const bids = (item) => s.deals.filter((d) => d.side === "Sell" && d.item === item).sort((a, z) => z.price / z.amount - a.price / a.amount);
      const standingIds = Object.keys(s.standing), ship = SELL.autoShip;
      const autoCotton = standingIds.some((id) => s.deals.find((d) => String(d.id) === id)?.item === ship.id);
      if (cfg[ship.cfg] && !autoCotton && standingIds.length === 0 && s.has(ship.id) > 0) {
        const d = bids(ship.id)[0];
        if (d) {
          yield act(`autoship:${d.id}`, `auto-ship ${ship.item} to bid @ ${usd(d.price / d.amount)}`, { msg: { type: "KeepFilling", deal: d.id, region: REGION4, amount: null }, until: (x) => !!x.standing[d.id], optional: true });
        }
      }
      if (!s.courierFree) {
        yield { wait: `courier busy (${courierEta(s)}): selling waits` };
        return;
      }
      const early = SELL.smallUntil.reduce((n, b) => n + s.owned(b), 0) < cfg.smallLoadsUntil;
      const autoItems = new Set(standingIds.map((id) => s.deals.find((d) => String(d.id) === id)?.item).filter((i) => i != null));
      const items = new Set(cfg.sellAll ? Object.keys(s.stock).map(Number) : []);
      for (const i of SELL.always)
        items.add(i);
      const loads = [];
      for (const item of items) {
        if (autoItems.has(item) || NEVER_SELL.includes(item) || cfg.neverSell.includes(item) || s.catalog.items[item]?.intangible)
          continue;
        const spare = Math.floor(s.has(item) - sellReserve(s, item));
        const small = early && SELL.small.includes(item);
        const n = small ? Math.min(load(item), spare) : load(item);
        if (spare < n || n < (small ? cfg.minSmallLoad : 1))
          continue;
        for (const d of bids(item)) {
          if (d.amount < n)
            continue;
          loads.push({ item, n, d, value: d.price / d.amount * n });
          break;
        }
      }
      loads.sort((a, z) => z.value - a.value);
      for (const { item, n, d, value } of loads) {
        const id0 = s.shipId;
        yield act(`fill:${d.id}`, `sell ${n} ${iname(s, item)} @ ${usd(d.price / d.amount)} = ${usd(value)}${n === load(item) ? " (full courier load)" : " (part load)"}`, { msg: { type: "FillDeal", deal: d.id, amount: n, hire: null, region: REGION4, courier: true }, until: (x) => x.shipId > id0 });
      }
    }
    return {
      act,
      withMeta,
      courierBackInMs,
      courierEta,
      assignAction,
      sellersOf,
      priceCents,
      postBuyOrder,
      floorPartBuys,
      buyActions,
      transferMsg,
      withdrawActions,
      reserveFor,
      sellReserve,
      partsToBuy,
      boosterAcresHeld,
      buildSteps,
      floorActions,
      boosterActions,
      sellActions
    };
  }

  // src/autopilot/ui.js
  var UI_KEY = "earlyGame.ui";
  var ICON = '<svg class="nav-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 16h4v-4h4V8h4V4"></path><circle cx="15" cy="4" r="1.6" fill="currentColor" style="stroke:var(--nav-accent)"></circle></svg>';
  var FIELDS = {
    workshops: { kind: "count", label: "Frame Timber Workshops", min: 0, max: 50 },
    sawmills: { kind: "count", label: "Sawmills (at least)", min: 0, max: 200 },
    ironMines: { kind: "count", label: "Iron Mines (at least)", min: 0, max: 100 },
    coalMines: { kind: "count", label: "Coal Mines (at least)", min: 0, max: 100 },
    goldMines: { kind: "count", label: "Gold Mines", min: 0, optional: true, empty: "Auto" },
    ironFrameWorkshops: { kind: "count", label: "Iron Frame Workshops", min: 0, max: 50 },
    landPaybackHours: { kind: "count", label: "Land pays back within", min: 0, max: 1000, unit: "h" },
    maxAcrePriceEarly: { kind: "money", label: "Land wall, early", min: 0 },
    maxAcrePrice: { kind: "money", label: "Land wall, later", min: 0 },
    boosterBatch: { kind: "count", label: "Booster batch", min: 1, max: 100 },
    boosterMinCash: { kind: "money", label: "Booster starts above", min: 0 },
    boosterKeepCash: { kind: "money", label: "Booster keeps", min: 0 },
    quarries: { kind: "count", label: "Limestone Quarries", min: 0, max: 50 },
    smelters: { kind: "count", label: "Smelters", min: 0, max: 50 },
    maxAcrePriceCritical: { kind: "money", label: "Land wall, plan buildings", min: 0 },
    landCashShare: { kind: "pct", label: "Land: share of cash", min: 0, max: 1, unit: "%" },
    boosterAcres: { kind: "count", label: "Booster acres kept free", min: 0, max: 100 },
    woodReserve: { kind: "count", label: "Wood never sold below", min: 0, max: 1e6 },
    sellKeepMinutes: { kind: "count", label: "Keep minutes of use", min: 0, max: 1440, unit: "min" },
    maxBuyPrice: { kind: "mult", label: "Max buy price (× base)", min: 0.1, max: 100, unit: "×" },
    floorBuyMult: { kind: "mult", label: "Floor parts, max × base", min: 0, max: 100, unit: "×" },
    buyOrderMult: { kind: "mult", label: "Buy order price (× base)", min: 0.1, max: 100, unit: "×" },
    orderHoldHours: { kind: "count", label: "Order hold", min: 0, max: 720, unit: "h" },
    maxActionsPerMin: { kind: "count", label: "Max actions per minute", min: 1, max: 60 },
    intervalMs: { kind: "count", label: "Check every", min: 500, max: 60000, unit: "ms" },
    maxIdleMs: { kind: "count", label: "Slowest idle check", min: 500, max: 120000, unit: "ms" },
    stallMinutes: { kind: "count", label: "Stall alert after", min: 0, max: 600, unit: "min" }
  };
  var ADV_FIELDS = ["quarries", "smelters", "maxAcrePriceCritical", "landCashShare", "boosterAcres", "woodReserve", "sellKeepMinutes", "maxBuyPrice", "floorBuyMult", "buyOrderMult", "orderHoldHours", "maxActionsPerMin", "intervalMs", "maxIdleMs", "stallMinutes"];
  var CHECKS = [
    ["sellAll", "Sell spare full courier loads"],
    ["cdBooster", "CD booster (build + demolish)"],
    ["floorUpgrades", "Apply better floorplans"],
    ["buyKits", "Buy kit parts the corp can't make"],
    ["postBuyOrders", "Post buy orders when no one sells"],
    ["dispatchOffice", "Also unlock the Dispatch Office"],
    ["autoResume", "Resume Live after reload"]
  ];
  var ADV_CHECKS = [
    ["liveResume", "Live resume: after a reload in this tab, resume Live automatically"],
    ["autoShipCotton", "Auto-ship Cotton"],
    ["saveForCritical", "Save for a ready plan building before buying camps/farms"],
    ["resumePaused", "Resume groups paused by an unpaid bill"]
  ];
  function createUi(core, cfg, DEFAULTS, state, { W, store, HAS_DOM, S, D, A }) {
    const { planOf, PLAN, read, usd, moneyFloor, powerText, acrePrice } = S;
    const ui = (() => {
      try {
        return { open: true, x: null, y: null, ...JSON.parse(store?.getItem(UI_KEY) || "{}") };
      } catch {
        return { open: true, x: null, y: null };
      }
    })();
    const saveUi = () => {
      try {
        store?.setItem(UI_KEY, JSON.stringify(ui));
      } catch {}
    };
    const { h: mk, ui: K } = core;
    let P = null, chrome = null, uiTimer = null, confirmUntil = 0;
    const refs = {};
    let Rn = null;
    const setRunner = (r) => {
      Rn = r;
    };
    function setCfg(key, v) {
      cfg[key] = v;
      confirmUntil = 0;
      state.save();
      render();
    }
    const shownOf = (key, v) => Number.isFinite(v) ? K.fmt(FIELDS[key]?.kind === "pct" ? v * 100 : v) : "";
    function parseField(key, text) {
      const f = FIELDS[key];
      const str = text.trim();
      if (str === "")
        return f.optional ? { v: Infinity } : { err: "Required." };
      const decimal = f.kind === "usd" || f.kind === "mult" || f.kind === "pct";
      let v;
      if (decimal) {
        v = /^[$]?\d*\.?\d+[%×x]?$/i.test(str.replace(/[,\s_]/g, "")) ? Number(str.replace(/[$,%×x\s_]/gi, "")) : null;
        if (v != null && f.kind === "pct")
          v /= 100;
      } else
        v = K.parseAmount(str);
      if (v == null)
        return { err: decimal ? "Use a number like 1 or 0.5." : f.kind === "money" ? "Use an amount like 500, 20k or 1.5m." : "Use a whole number." };
      const disp = (x) => K.fmt(f.kind === "pct" ? x * 100 : x);
      if (f.min != null && v < f.min)
        return { err: `At least ${disp(f.min)}.` };
      if (f.max != null && v > f.max)
        return { err: `At most ${disp(f.max)}.` };
      return { v };
    }
    const signed = (c) => (c < 0 ? "−" : "+") + usd(Math.abs(c));
    function amountOf(key) {
      const f = FIELDS[key];
      return K.amountField({
        label: f.label,
        prefix: f.kind === "money" || f.kind === "usd" ? "$" : "",
        suffix: f.unit,
        placeholder: f.empty || "",
        parse: (t) => parseField(key, t),
        format: (v) => shownOf(key, v),
        get: () => cfg[key],
        set: (v) => setCfg(key, v),
        def: DEFAULTS[key],
        redraw: render
      });
    }
    function buildPanel() {
      refs.badge = mk("span", { class: "idc-badge" });
      refs.fields = {};
      const amount = (...keys) => keys.map((k) => (refs.fields[k] = amountOf(k)).el);
      refs.toggles = {};
      for (const [key, label] of [...CHECKS, ...ADV_CHECKS])
        refs.toggles[key] = K.toggleField(label, "", { get: () => cfg[key], set: (v) => setCfg(key, v), def: DEFAULTS[key] });
      const tog = (key) => refs.toggles[key].el;
      refs.hero = K.hero(planOf(cfg.plan).label);
      refs.rows = K.rowList();
      refs.state = K.stateLine();
      refs.cdNote = K.banner(() => W.cdFarm?.panel?.(true), "Open CD Farm");
      refs.live = K.banner(() => {
        Rn.clearCountdown();
        W.corePlan?.cancelResume?.();
        render();
      }, "Cancel: resume as a dry run");
      refs.stall = K.banner(() => {
        Rn.snoozeStall();
        render();
      }, "Snooze");
      refs.check = K.rowList();
      refs.log = mk("div", { class: "idc-recent", "aria-live": "polite" });
      const checkSec = K.disclosure("Checklist", [refs.check.el], { open: !!ui.checkOpen, onToggle: (o) => {
        ui.checkOpen = o;
        saveUi();
      } });
      const status = [refs.hero.el, refs.rows.el, refs.state.el, refs.cdNote.el, refs.live.el, refs.stall.el, refs.log, checkSec];
      refs.hours = K.inputBox({ label: "Hours offline", suffix: "h" });
      refs.hours.input.value = "8";
      refs.billNow = mk("div", { class: "idc-desc" });
      const offBtn = mk("button", { type: "button", onclick: () => {
        const hrs = Number(refs.hours.input.value);
        if (hrs > 0) {
          Rn.offline(hrs);
          render();
        }
      } }, "Keep bills");
      refs.dryRunSwitch = K.toggleField("Dry run switch", "Shows the Dry run / Live switch in the footer. Dry run works out every step and sends nothing.", { get: () => !!ui.dryRunSwitch, set: (v) => {
        ui.dryRunSwitch = v;
        saveUi();
        if (!state.running && !state.active)
          cfg.dryRun = v;
        render();
      }, def: false });
      refs.planSel = K.selectField("Plan preset", core.plans.list().map((p) => ({ id: p.id, label: p.label })), { get: () => cfg.plan, set: (id) => setCfg("plan", id), def: DEFAULTS.plan, describe: (id) => planOf(id).desc });
      refs.settings = K.settingsTab({
        lockText: "Stop the live run to change settings.",
        tail: [K.group("Experimental", refs.dryRunSwitch.el)],
        groups: [
          K.group("Plan", refs.planSel.el),
          K.group("Build targets", mk("div", { class: "idc-two" }, ...amount("workshops", "sawmills", "ironMines", "coalMines", "goldMines", "ironFrameWorkshops"))),
          K.group("Land price limits", mk("div", { class: "idc-two" }, ...amount("landPaybackHours", "maxAcrePriceEarly", "maxAcrePrice")), mk("div", { class: "idc-desc" }, "Camps, farms and Gold Mines get land while it and the building pay back from their own income within this time; with no bid for what they make, the walls (most per acre, early on and later) apply.")),
          K.group("CD booster", mk("div", { class: "idc-two" }, ...amount("boosterBatch", "boosterMinCash", "boosterKeepCash")), tog("cdBooster")),
          K.group("Automation", ...["sellAll", "floorUpgrades", "buyKits", "postBuyOrders", "dispatchOffice", "autoResume"].map(tog)),
          K.group("Power bills", K.field("Going offline: keep power bills for", mk("div", { class: "idc-inline" }, refs.hours.box, offBtn), refs.billNow))
        ],
        advanced: K.disclosure("Advanced", [K.group(null, mk("div", { class: "idc-two" }, ...amount(...ADV_FIELDS)), ...ADV_CHECKS.map(([key]) => tog(key)))], { open: !!ui.advOpen, onToggle: (o) => {
          ui.advOpen = o;
          saveUi();
        } }),
        backup: { onExport: () => core.exportFile(), onImport: () => core.importFile(), onReset: () => K.resetSettings("Autopilot", { snapshot: Rn.exportCfg, reset: Rn.resetCfg, restore: Rn.importCfg }) }
      });
      refs.alertBtn = mk("button", { type: "button", title: "Notify me when Autopilot stops, stalls or changes phase while this tab is in the background", onclick: async () => {
        await core.askNotify();
        render();
      } }, "Enable alerts");
      const logt = K.logTab({ extra: [refs.alertBtn] });
      refs.logv = logt.logv;
      refs.mode = K.runModeSeg(() => !!cfg.dryRun, (id) => {
        cfg.dryRun = id;
        confirmUntil = 0;
        render();
      });
      refs.alt = mk("button", { onclick: () => {
        confirmUntil = 0;
        render();
      } }, "Cancel");
      refs.main = mk("button", { class: "primary", onclick: onMain });
      const foot = K.footer({ top: [refs.mode.el], main: refs.main, alt: refs.alt });
      refs.plan = foot.plan;
      P = K.createPanel({
        id: "ap",
        title: "Autopilot",
        cls: "egp-panel",
        state: ui,
        save: saveUi,
        headExtra: [refs.badge],
        foot: foot.el,
        tabs: [{ id: "status", label: "Status", content: status }, { id: "settings", label: "Settings", content: refs.settings.content }, { id: "log", label: "Log", content: logt.content }],
        onClose: () => panel(false),
        onTab: () => render(),
        opener: () => chrome?.opener,
        defaultPlace: () => {
          const side = document.querySelector(".primary-navigation")?.getBoundingClientRect();
          return { left: side && side.right < innerWidth / 2 ? Math.round(side.right + 16) : 20 };
        }
      });
    }
    const viewDry = () => !!cfg.dryRun;
    function cpOf(s) {
      let c = null;
      try {
        c = W.corePlan?.status?.() ?? null;
      } catch {}
      if (!c)
        return null;
      const p = s ? D.phaseOf(s) : null;
      c.handedOff &&= p === "done" || p >= 4;
      return c.running || c.resumeIn > 0 || c.handedOff || p === "done" ? c : null;
    }
    const coreView = (cp) => !!cp && (cp.running || cp.handedOff);
    const stages = () => planOf(cfg.plan).core.stages.map((x) => [x.id, x.name]);
    const lastStage = () => {
      const st = stages();
      return st[st.length - 1][0];
    };
    const endName = (id) => planOf(cfg.plan).core.end.find((e) => e.id === id)?.name;
    const lgStages = () => (planOf(cfg.plan).core.lategame?.stages ?? []).map((x) => [x.id, x.name]);
    const lgName = (id) => planOf(cfg.plan).core.lategame?.conditions?.find((c) => c.id === id)?.name;
    const lgStageName = (id) => lgStages().find(([k]) => k === id)?.[1];
    const phaseCount = () => {
      const ps = PLAN().phases;
      return ps[ps.length - 1].phase + 1;
    };
    function cpProgress(cp) {
      if (cp.stage === "END" && cp.lategameStage) {
        const LG = lgStages(), j = LG.findIndex(([k]) => k === cp.lategameStage);
        if (j >= 0 && LG.length)
          return (j + 1) / LG.length * 100;
      }
      const STAGES = stages(), i = STAGES.findIndex(([k]) => k === cp.stage);
      if (cp.stage === "END")
        return 100;
      if (i < 0)
        return 100 / (STAGES.length + 1);
      const ok = cp.end.filter((e) => / ok:/.test(e)).length;
      return (1 + i + (cp.stage === lastStage() && cp.end.length ? ok / cp.end.length : 0)) / (STAGES.length + 1) * 100;
    }
    function cpChecklist(cp) {
      const STAGES = stages(), i = cp.stage === "END" ? STAGES.length : STAGES.findIndex(([k]) => k === cp.stage);
      const LG = cp.stage === "END" && cp.lategameStage ? lgStages() : [];
      const li = LG.findIndex(([k]) => k === cp.lategameStage);
      return [
        ...STAGES.map(([k, what], j) => ["Stage " + k + " · " + what, j < i ? "✓" : j === i ? "now" : "·"]),
        ...cp.end.map((e) => {
          const m = /^(E\d) (ok|NO):/.exec(e);
          return m ? [m[1] + " · " + (endName(m[1]) ?? ""), m[2] === "ok" ? "✓" : "·"] : [e, ""];
        }),
        ...LG.map(([k, what], j) => ["Stage " + k + " · " + what, j < li ? "✓" : j === li ? "now" : "·"]),
        ...cp.stage === "END" && cp.lategameStage ? (cp.lategame ?? []).map((e) => {
          const m = /^(L\d) (ok|NO):/.exec(e);
          return m ? [m[1] + " · " + (lgName(m[1]) ?? ""), m[2] === "ok" ? "✓" : "·"] : [e, ""];
        }) : [],
        ...cp.stage === "END" && cp.achievements?.total > 0 ? [["Achievements", cp.achievements.unlocked + " / " + cp.achievements.total]] : []
      ];
    }
    const cpMode = (c) => c.resumeIn ? "resuming Live in " + c.resumeIn + " s" : c.running ? c.dryRun ? "dry run" : "live" : "stopped";
    function onMain() {
      const s = read(), cp = cpOf(s);
      if (state.running || cp?.running) {
        if (cp?.running)
          W.corePlan.stop();
        if (state.running)
          Rn.stop();
        else
          render();
        return;
      }
      const go = (dry) => {
        if (cp?.handedOff) {
          W.corePlan.start({ dryRun: dry });
          render();
        } else if (dry)
          Rn.start();
        else
          Rn.start({ dryRun: false });
      };
      if (viewDry())
        return go(true);
      if (Date.now() < confirmUntil) {
        confirmUntil = 0;
        return go(false);
      }
      confirmUntil = Date.now() + 6000;
      render();
      setTimeout(render, 6100);
    }
    function tone(cp) {
      if (state.running && Rn.stalled)
        return "err";
      if (coreView(cp))
        return cp.running ? cp.dryRun ? "wait" : "run" : cp.stopReason ? "err" : "";
      if (state.running)
        return state.heldReason() || cfg.dryRun ? "wait" : "run";
      if (cp?.running)
        return cp.dryRun || cp.holds.length ? "wait" : "run";
      if (cp?.stopReason)
        return "err";
      if (Rn.stopReason && Rn.stopReason !== "stopped by you")
        return "err";
      return "";
    }
    function cdFarmNote(cv) {
      const mine = [...state.holds].filter((w) => w !== "corePlan" && w !== "CD Farm");
      const fi = state.farmInfo();
      if (cv) {
        if (fi?.resumable)
          return { text: "CD Farm has an interrupted run. Resume or discard it in CD Farm so it can farm CD for Core plan again.", btn: true };
        return mine.length ? { text: `Autopilot's selling and bill chores are paused from the console (${mine.join(", ")}). Run earlyGame.release() there to go on.`, btn: false } : null;
      }
      if (fi?.busy)
        return { text: `CD Farm is running${fi.f.stats?.by ? ` (${fi.f.stats.by})` : ""}. Autopilot waits until it stops.`, btn: true };
      if (fi?.resumable)
        return { text: "CD Farm has an interrupted run. Its leftover camps are left alone, and no camps, farms or booster run until you resume or discard it there.", btn: true };
      if (mine.length)
        return { text: `Autopilot is paused from the console (${mine.join(", ")}). Run earlyGame.release() there to go on.`, btn: false };
      return null;
    }
    function renderPanel(s, ph, cp, t) {
      K.setTone(P.dot, t);
      const on = state.running || !!cp?.running, dry = state.running || !cp?.running ? viewDry() : cp.dryRun;
      refs.badge.textContent = dry ? "Dry run" : "Live";
      refs.badge.className = "idc-badge" + (dry ? "" : " live");
      if (!s) {
        refs.hero.set("—", "", 0);
        refs.rows.set([]);
        refs.check.set([]);
        refs.state.set(t, "Waiting for the game to load…");
      } else {
        const cv = coreView(cp);
        const list = Rn.checklist(s);
        const marks = list.filter(([, v]) => /^(✓|·|researching|queued)/.test(v));
        const plan = planOf(cfg.plan).label;
        if (cv)
          refs.hero.set(cp.stage === "END" ? cp.lategameStage ? "Stage " + cp.lategameStage : "Done" : cp.stage ? "Stage " + cp.stage : "Starting", cp.stage === "END" ? cp.lategameStage ? "lategame · " + (lgStageName(cp.lategameStage) ?? "") : "end conditions met" : cp.stage ? "of " + lastStage() + " · core game" : "core game", cpProgress(cp), plan);
        else
          refs.hero.set(ph === "done" ? "Early game done" : `Phase ${ph}`, ph === "done" ? "core game next" : "of " + phaseCount() + " · early game", (ph === "done" ? 100 : marks.length ? marks.filter(([, v]) => v.startsWith("✓")).length / marks.length * 100 : 0) / (stages().length + 1), plan);
        const cr = Rn.cashRate();
        refs.rows.set([
          ...cv ? [["Early game", "✓ done"]] : cp ? [["Core game", (cp.stage ? "stage " + cp.stage + " · " : "") + cpMode(cp)]] : [],
          ...cv && cp.resumeIn ? [["Core game", cpMode(cp)]] : [],
          ...cv && state.running ? [["Autopilot chores", cfg.dryRun ? "dry run, sends nothing" : s.autoPower ? "selling, bill resume" : "until Auto power is on"]] : [],
          ["Money", cv ? usd(s.money) : `${usd(s.money)} · floor ${usd(moneyFloor(s))}`],
          ["CD", K.fmt(s.cd)],
          ["Acres", `${s.acresUsed} / ${s.acresOwned} · next ${usd(acrePrice(s.landBought))}`],
          ...cv ? [] : [["Power", powerText(s)]],
          ["Courier", s.courierFree ? "free" : `busy, ${A.courierEta(s)}`],
          ...cv ? [] : [["Actions", `${Rn.actionsCount} sent this session`]],
          ...cr ? [["Cash change", `${signed(cr.perHour)}/h (last ${cr.mins} min)`]] : [],
          ...Rn.rateScale < 1 ? [["Pace", `${Math.round(Rn.rateScale * 100)}% after an action the server did not apply`]] : []
        ]);
        const skip = new Set(["Phase", "Money", "CD", "Acres", "Power", "Courier"]);
        refs.check.set(cv ? [["Early game · Phases 1-" + phaseCount(), "✓"], ...cpChecklist(cp)] : [...list.filter(([k]) => !skip.has(k)).map(([k, v]) => [k, String(v)]), ...stages().map(([k, what]) => ["Stage " + k + " · " + what, "·"])]);
        const held = state.running && state.heldReason();
        let next;
        try {
          const d = D.decide(s);
          next = d.wait ? "Waiting: " + d.wait : "Next: " + d.reason;
        } catch (e) {
          next = "error: " + e.message;
        }
        const cpLine = cp && (cp.running || cp.resumeIn || !state.running) ? cp.running ? (cp.dryRun ? "Dry run. " : "") + "Core plan " + (cp.next ? "next: " + cp.next : cp.waits[0] ? "waiting: " + cp.waits[0] : "is reading the game…") : cp.resumeIn ? `Core plan resuming Live in ${cp.resumeIn} s.` : "Core plan stopped" + (cp.stopReason ? ": " + cp.stopReason : "") + "." : "";
        refs.state.set(t, cv ? cpLine || "Core plan stopped." : held ? `Paused: ${held}` : cpLine ? cpLine : state.running ? (cfg.dryRun ? "Dry run. " : "") + next : (Rn.stopReason ? `Stopped: ${Rn.stopReason}. ` : "Stopped. ") + next);
      }
      const cv = coreView(cp);
      const n = cdFarmNote(cv);
      refs.cdNote.set(n?.text ?? "", !!n?.btn && !!W.cdFarm?.panel);
      const recent = cv ? core.ledger.list().filter((e) => e.mod === "CP").slice(-6).reverse().map((e) => new Date(e.t).toLocaleTimeString() + " " + e.text) : Rn.log;
      refs.log.replaceChildren(...recent.map((l) => mk("div", {}, l)));
      if (Rn.liveCountdownUntil) {
        const sLeft = Math.max(0, Math.ceil((Rn.liveCountdownUntil - Date.now()) / 1000));
        refs.live.set(`Resuming Live after the reload in ${sLeft} s. ${ui.dryRunSwitch ? "Cancel to resume as a dry run instead." : "Cancel to stay stopped."}`, true, ui.dryRunSwitch ? "Cancel: resume as a dry run" : "Cancel");
      } else if (cp?.resumeIn) {
        const keepDry = cp.running && cp.dryRun;
        refs.live.set(`Core plan resumes Live after the reload in ${cp.resumeIn} s. ${keepDry ? "Cancel to keep it a dry run." : "Cancel to stay stopped."}`, true, keepDry ? "Cancel: keep dry run" : "Cancel");
      } else
        refs.live.set("");
      refs.stall.set(Rn.stalled ? `Looks stalled: ${Rn.stalled}. Autopilot keeps running; check the log below.` : "");
      K.syncLog(P, ui, refs.logv);
      refs.alertBtn.hidden = core.notifyPerm() !== "default";
      refs.settings.sync(state.running && !cfg.dryRun);
      let changed = refs.planSel.sync() ? 1 : 0;
      for (const f of Object.values(refs.fields))
        if (f.sync())
          changed++;
      for (const k of Object.keys(refs.toggles))
        if (refs.toggles[k].sync())
          changed++;
      P.setTabBadge("settings", changed ? changed + " setting" + (changed > 1 ? "s" : "") + " changed from the defaults" : "");
      refs.billNow.textContent = `Now ${cfg.billHours} h${s ? ` = ${usd(moneyFloor(s))} kept` : ""}. Back to 1 h on reload.`;
      refs.mode.el.hidden = !ui.dryRunSwitch;
      refs.dryRunSwitch.input.disabled = state.running || state.active;
      refs.mode.sync();
      refs.mode.btns.forEach((b) => {
        b.disabled = on || state.active;
      });
      const other = Rn.lockOwner() && Rn.lockOwner() !== state.TAB && !state.running;
      const confirming = !on && !viewDry() && Date.now() < confirmUntil;
      refs.plan.set(viewDry() ? "Dry run: works out every step and writes it to the log, but sends nothing." : `Live: sends actions to the game, one confirmed step at a time, and never spends below the power-bill floor${s ? ` (${usd(moneyFloor(s))})` : ""}.${confirming ? " Click Confirm start to go." : ""}`, { hidden: on, hot: confirming });
      refs.main.textContent = on ? "Stop" : other ? "Running in another tab" : state.active ? "Stopping…" : viewDry() ? "Start dry run" : confirming ? "Confirm start" : "Start live";
      refs.main.disabled = !on && (other || state.active || !s);
      refs.alt.hidden = !confirming;
    }
    const onResize = () => P?.place();
    function render() {
      if (!HAS_DOM || state.unloaded)
        return;
      const s = read();
      const cp = cpOf(s);
      const t = tone(cp);
      const ph = s ? cp?.handedOff ? "done" : D.phaseOf(s) : null;
      const dry = state.running || !cp?.running ? viewDry() : cp.dryRun, stage = cp?.running && cp.stage;
      chrome?.setPill(!coreView(cp) && state.heldReason() ? "Held" : dry ? "Dry run" : ph === "done" ? stage ? "Core " + stage : "P" + phaseCount() + " done" : `P${ph ?? "?"}`, t, !(state.running || cp?.running));
      chrome?.setChip(ph == null ? "Autopilot" : ph === "done" ? stage ? "Stage " + stage : "Early game done" : `Phase ${ph}`, t, `Autopilot · ${state.running ? state.heldReason() ? "paused" : cfg.dryRun ? "dry run" : "live" : "stopped"}` + (cp ? " · Core plan · " + cpMode(cp) : ""));
      const open = !!P?.el.isConnected;
      chrome?.setOpen(open);
      if (open)
        renderPanel(s, ph, cp, t);
    }
    function panel(show = true, opts = {}) {
      if (!HAS_DOM || state.unloaded)
        return;
      if (show) {
        if (!P)
          buildPanel();
        P.mount(opts);
      } else
        P?.unmount();
      ui.open = !!show;
      saveUi();
      render();
    }
    function mountUi() {
      chrome = K.createChrome({
        label: "Autopilot",
        navTitle: "Autopilot: " + planOf(cfg.plan).label,
        icon: ICON,
        navClass: "egp-tab",
        chipClass: "egp-chip",
        onToggle: () => K.togglePanel(P, ui, panel),
        navInsert: (nav, el) => nav.insertBefore(el, nav.querySelector(".cdf-tab")),
        chipInsert: (tools, el) => tools.insertBefore(el, tools.querySelector(".cdf-chip") || tools.querySelector(".tip-anchor") || null)
      });
      if (!ui.dryRunSwitch && !state.running && !state.active)
        cfg.dryRun = false;
      chrome.mount();
      uiTimer = setInterval(render, 1000);
      if (ui.open)
        panel(true);
      else
        render();
      addEventListener("resize", onResize);
    }
    function unmountUi() {
      clearInterval(uiTimer);
      uiTimer = null;
      P?.unmount();
      chrome?.unmount();
      P = chrome = null;
      if (typeof removeEventListener === "function")
        removeEventListener("resize", onResize);
    }
    return { FIELDS, ui, render, panel, mountUi, unmountUi, setRunner };
  }

  // src/autopilot/runner.js
  function createRunner2(core, cfg, DEFAULTS, SESSION_ONLY, state, { W, store, sstore, KEY, HAS_DOM, S, D, A, U }) {
    const { B, bId, rId, PLAN, read, usd, iname, bname, moneyFloor, powerText, acrePrice, getIds } = S;
    const { sleep, TAB, LIVE_KEY, LOCK_KEY } = state;

    class ConnError extends Error {
    }
    const jitter = () => sleep(cfg.jitterMinMs + Math.random() * Math.max(0, cfg.jitterMaxMs - cfg.jitterMinMs));
    const waitConfirm = (until, d0) => core.waitConfirm({ read, pred: until, d0, timeoutMs: cfg.timeoutMs, closed: () => {
      throw new ConnError("socket closed while waiting");
    } });
    function lockOwner() {
      try {
        const l = JSON.parse(store?.getItem(LOCK_KEY) || "null");
        return l && Date.now() - l.t < 60000 ? l.id : null;
      } catch {
        return null;
      }
    }
    const takeLock = () => {
      try {
        store?.setItem(LOCK_KEY, JSON.stringify({ id: TAB, t: Date.now() }));
      } catch {}
    };
    const dropLock = () => {
      try {
        if (lockOwner() === TAB)
          store?.removeItem(LOCK_KEY);
      } catch {}
    };
    let lastLine = "", actions = 0, fails = 0, log = [], stopReason = "";
    let sentTimes = [];
    let rateScale = 1, okStreak = 0, waitStreak = 0, stalled = "", lastPhase = null, handedOver = false, lastLiveCheck = 0, liveCountdownUntil = 0;
    const prog = { sig: "", at: 0, money: 0, acts: 0 };
    const cash = [];
    const INCOME_ACTION = /^(fill|autoship):/;
    const LEDGER_NOTE = /^(stopping|error:|not confirmed|skipped|not started|connection back|Live refused|stalled|slowing down|progress again)/;
    const heartbeatLive = () => {
      try {
        sstore?.setItem(LIVE_KEY, JSON.stringify({ t: Date.now() }));
      } catch {}
    };
    const clearLive = () => {
      try {
        sstore?.removeItem(LIVE_KEY);
      } catch {}
    };
    const note = (line) => {
      if (line === lastLine)
        return;
      lastLine = line;
      log = [`${new Date().toLocaleTimeString()} ${line}`, ...log].slice(0, 6);
      console.log("[earlyGame] " + line);
      if (LEDGER_NOTE.test(line))
        core.ledger.add("AP", /^(connection back|progress)/.test(line) ? "info" : "fail", line);
    };
    async function execute(a) {
      state.inStep = true;
      try {
        return await executeSteps(a);
      } finally {
        state.inStep = false;
      }
    }
    async function executeSteps(a) {
      if (a.call) {
        await jitter();
        if (!state.running)
          return true;
        if (state.heldReason())
          return "held";
        const ok = !!a.call();
        state.finish(a, ok, ok ? 1 : 0, read(), ok ? "" : "CD Farm did not start");
        if (ok)
          core.ledger.add("AP", "action", a.reason);
        if (!ok)
          note(`not started: ${a.reason} — backing off (see the CD Farm panel / console)`);
        return ok;
      }
      let done = 0, m0 = null;
      for (const step of a.steps) {
        await jitter();
        if (!state.running) {
          if (done)
            state.finish(a, false, done, read(), "stopped");
          return true;
        }
        if (done === 0 && state.heldReason())
          return "held";
        takeLock();
        const s = read(true);
        if (!s)
          throw new ConnError("game state not found");
        if (!s.wsOpen)
          throw new ConnError("socket not open");
        const d0 = core.markSend(s.mutTick);
        m0 ??= s.money;
        s.ws.send(JSON.stringify(step.msg));
        sentTimes.push(Date.now());
        if (!await waitConfirm(step.until, d0)) {
          const after = read();
          if (state.finish(a, false, done, after, step.optional ? "not available yet" : "server did not apply it") === "courier") {
            note(`courier busy (freight cooldown or auto-ship): "${a.reason}" waits ${Math.ceil((state.getCourierHoldUntil() - state.nowMs()) / 1000)} s`);
            return true;
          }
          note(`${step.optional ? "skipped" : "not confirmed"}: ${a.reason} — backing off`);
          return !!step.optional;
        }
        done++;
      }
      const after = read();
      state.finish(a, true, done, after);
      core.ledger.add("AP", "action", a.reason, { dMoney: m0 != null && after ? Math.round((after.money - m0) / 100) : undefined });
      return true;
    }
    function watchStall(s, acting) {
      const t = state.nowMs(), ph = D.phaseOf(s);
      if (ph !== lastPhase) {
        if (lastPhase != null && state.running && !cfg.dryRun)
          core.notify("AP", ph === "done" ? "Autopilot: plan done" : "Autopilot: phase " + ph, "Money " + usd(s.money) + ", CD " + s.cd);
        lastPhase = ph;
      }
      const sig = [ph, s.cd, s.totalBuildings, (s.st.unlocked_buildings ?? []).length, s.research ? 1 : 0, s.queue.length].join("|");
      if (sig !== prog.sig || s.money > prog.money * 1.1 + 1e4 || ph === "done" || !prog.at) {
        prog.sig = sig;
        prog.at = t;
        prog.money = s.money;
        prog.acts = 0;
        if (stalled) {
          stalled = "";
          core.setBadge("AP", "");
          note("progress again");
        }
        return;
      }
      if (cfg.dryRun)
        return;
      if (acting)
        prog.acts++;
      if (!stalled && cfg.stallMinutes > 0 && prog.acts >= 20 && t - prog.at >= cfg.stallMinutes * 60000) {
        stalled = "no plan progress for " + Math.round((t - prog.at) / 60000) + " min (" + prog.acts + " actions since)";
        note("stalled: " + stalled);
        core.setBadge("AP", "AP stalled");
        core.notify("AP", "Autopilot looks stalled", stalled);
      }
    }
    function handOver(s) {
      if (handedOver || !state.running || !W.corePlan || D.phaseOf(s) !== "done")
        return;
      handedOver = true;
      if (!(W.corePlan.busy || W.corePlan.running && cfg.dryRun)) {
        note("plan done: Core plan takes over" + (cfg.dryRun ? " (dry run)" : ""));
        W.corePlan.start({ dryRun: !!cfg.dryRun });
      }
    }
    function coreOwns() {
      const c = W.corePlan;
      if (!c?.busy)
        return false;
      try {
        return handedOver || !!c.plan()?.stage || !!c.status().handedOff;
      } catch {
        return false;
      }
    }
    function checkGame(s) {
      const { MONEY, WOOD } = getIds();
      const bad = [];
      const miss = core.missingFields(s.st, ["groups", "stock", "ssi", "items"]);
      if (miss.length)
        bad.push("state is missing " + miss.join(", "));
      const c = s.catalog;
      for (const k of ["items", "buildings", "recipes"])
        if (!Object.keys(c[k] ?? {}).length)
          bad.push("catalog." + k + " is empty");
      if (!c.techs?.length)
        bad.push("catalog.techs is empty");
      const camp = c.buildings[B.CAMP];
      if (!camp || typeof camp.cost !== "number" || typeof camp.acres !== "number")
        bad.push("Lumber Camp has no cost / acres");
      const fell = c.recipes[S.R.FELL_WOOD];
      if (!fell || !Array.isArray(fell.inputs) || !Array.isArray(fell.outputs) || typeof fell.ticks !== "number")
        bad.push("Fell Wood recipe changed");
      if (typeof c.items[WOOD]?.base_value !== "number")
        bad.push("Wood has no base_value");
      if (typeof s.st.items?.[MONEY] !== "number")
        bad.push("money is not items[0]");
      if (S.idMissing.length)
        bad.push("not in the catalog: " + S.idMissing.join(", "));
      return bad;
    }
    function liveBlocked(s) {
      if (!HAS_DOM || cfg.dryRun || !s)
        return "";
      const bad = checkGame(s);
      return bad.length ? "the game data no longer looks like what this script expects (" + bad.join("; ") + ")" : "";
    }
    function trackCash(s) {
      const t = state.nowMs();
      if (!cash.length || t - cash[cash.length - 1].t >= 30000)
        cash.push({ t, m: s.money });
      while (cash.length && t - cash[0].t > 3600000)
        cash.shift();
    }
    function cashRate() {
      if (cash.length < 2)
        return null;
      const a = cash[0], b = cash[cash.length - 1], dt = b.t - a.t;
      return dt >= 300000 ? { perHour: (b.m - a.m) / (dt / 3600000), mins: Math.round(dt / 60000) } : null;
    }
    async function loop() {
      state.active = true;
      let lostSince = 0, courierWaiting = false;
      waitStreak = 0;
      while (state.running) {
        let pause = cfg.intervalMs;
        try {
          const s = read();
          if (!s || !s.wsOpen) {
            lostSince ||= Date.now();
            if (lockOwner() === TAB || !lockOwner())
              takeLock();
            note(`waiting for the game connection (${Math.round((Date.now() - lostSince) / 1000)} s)…`);
            await sleep(2000);
            continue;
          }
          if (lostSince) {
            lostSince = 0;
            note("connection back");
            await sleep(2000);
            continue;
          }
          const owner = lockOwner();
          if (owner && owner !== TAB) {
            stopReason = "another tab is running Autopilot";
            note("stopping: " + stopReason);
            break;
          }
          takeLock();
          if (!cfg.dryRun) {
            heartbeatLive();
            if (HAS_DOM && Date.now() - lastLiveCheck > 60000) {
              lastLiveCheck = Date.now();
              const why = liveBlocked(s);
              if (why) {
                cfg.dryRun = true;
                clearLive();
                note("Live refused: " + why);
                core.notify("AP", "Autopilot switched to dry run", why);
                U.render();
                continue;
              }
            }
          }
          state.observe(s);
          trackCash(s);
          handOver(s);
          const held = state.heldReason();
          if (held) {
            note("paused: " + held);
            await sleep(cfg.intervalMs);
            continue;
          }
          sentTimes = sentTimes.filter((t) => Date.now() - t < 60000);
          if (sentTimes.length >= Math.max(2, Math.floor(cfg.maxActionsPerMin * rateScale))) {
            note("rate limit: waiting");
            await sleep(5000);
            continue;
          }
          const a = D.decide(s);
          if (s.bookWanted)
            core.orderBook?.need(0);
          watchStall(s, !a.wait && !INCOME_ACTION.test(a.key ?? ""));
          if (a.wait) {
            note("wait — " + a.wait);
            waitStreak++;
            pause = Math.min(Math.max(cfg.maxIdleMs, cfg.intervalMs), cfg.intervalMs * (1 + Math.floor(waitStreak / 5)));
            if (a.waits.some((w) => /^courier busy/.test(w))) {
              courierWaiting = true;
              const back = A.courierBackInMs(s);
              if (back > 0)
                pause = Math.min(pause, back + 250);
            }
          } else if (cfg.dryRun)
            note("DRY RUN would: " + a.reason + "  " + (a.callInfo ?? a.steps.map((x) => JSON.stringify(x.msg)).join(" ; ")));
          else {
            waitStreak = 0;
            if (courierWaiting && state.usesCourier(a))
              note("courier back: retrying");
            courierWaiting = false;
            note(a.reason);
            const res = await execute(a);
            if (res === "held")
              continue;
            if (res) {
              actions++;
              fails = 0;
              if (++okStreak >= 10 && rateScale < 1) {
                rateScale = Math.min(1, rateScale * 1.25);
                okStreak = 0;
              }
            } else {
              okStreak = 0;
              if (rateScale > 0.25) {
                rateScale = Math.max(0.25, rateScale / 2);
                note("slowing down to " + Math.round(rateScale * 100) + "% pace");
              }
              if (++fails >= 10) {
                stopReason = "10 actions in a row were not confirmed";
                note("stopping: " + stopReason);
                break;
              }
            }
            continue;
          }
          fails = 0;
        } catch (e) {
          if (e instanceof ConnError) {
            note(e.message);
            await sleep(2000);
            continue;
          }
          fails++;
          note(`error: ${e.message}`);
          if (fails >= 10) {
            stopReason = "10 errors in a row";
            note("stopping after " + stopReason);
            break;
          }
        }
        await core.sleepWake(pause);
      }
      state.running = false;
      state.active = false;
      state.save();
      dropLock();
      clearLive();
      core.setBadge("AP", "");
      if (stopReason && stopReason !== "stopped by you")
        core.notify("AP", "Autopilot stopped", stopReason);
      U.render();
    }
    function start(opts = {}) {
      liveCountdownUntil = 0;
      if (state.running)
        return console.warn("[earlyGame] already running");
      if (state.active)
        return console.warn("[earlyGame] the previous run is still finishing its step; try again in a few seconds");
      const owner = lockOwner();
      if (owner && owner !== TAB)
        return console.warn("[earlyGame] already running in another tab of this browser");
      Object.assign(cfg, opts);
      if (!cfg.dryRun && HAS_DOM) {
        const why = liveBlocked(read(true));
        if (why) {
          cfg.dryRun = true;
          console.warn("[earlyGame] Live refused: " + why + ". Starting as a dry run.");
          core.toast("Live refused: the game data changed. Started as a dry run (see the console).");
          core.ledger.add("AP", "fail", "Live refused: " + why);
        }
      }
      takeLock();
      state.running = true;
      fails = 0;
      lastLine = "";
      stopReason = "";
      handedOver = false;
      stalled = "";
      prog.at = 0;
      waitStreak = 0;
      rateScale = 1;
      okStreak = 0;
      lastLiveCheck = Date.now();
      core.setBadge("AP", "");
      if (cfg.dryRun)
        clearLive();
      else
        heartbeatLive();
      state.save();
      console.log(`[earlyGame] start (${cfg.dryRun ? "DRY RUN — start({ dryRun: false }) to send" : "LIVE"})`);
      loop();
      U.render();
    }
    function stop() {
      liveCountdownUntil = 0;
      if (state.running)
        stopReason = "stopped by you";
      state.running = false;
      clearLive();
      state.save();
      dropLock();
      console.log("[earlyGame] stopped");
      U.render();
    }
    const exportCfg = () => ({ cfg: state.persistable() });
    function importCfg(o) {
      if (state.running && !cfg.dryRun)
        throw new Error("stop the live run first");
      return applyCfg(o);
    }
    function tune(patch = {}) {
      const p = { ...patch };
      if (Array.isArray(p.neverSell))
        p.neverSell = [...new Set([...cfg.neverSell, ...p.neverSell])];
      return applyCfg({ cfg: p });
    }
    function applyCfg(o) {
      const applied = [], skipped = [];
      for (const [k, v] of Object.entries(o?.cfg ?? {})) {
        const f = U.FIELDS[k];
        const ok = k in cfg && !SESSION_ONLY.includes(k) && typeof v === typeof cfg[k] && Array.isArray(v) === Array.isArray(cfg[k]) && (typeof v !== "number" || Number.isNaN(v) === false) && (k !== "plan" || core.plans.has(v)) && !(f && (f.min != null && v < f.min || f.max != null && v > f.max));
        if (ok) {
          cfg[k] = v;
          applied.push(k);
        } else
          skipped.push(k);
      }
      state.save();
      U.render();
      return { applied, skipped };
    }
    function resetCfg() {
      if (state.running && !cfg.dryRun)
        throw new Error("stop the live run first");
      for (const k of Object.keys(DEFAULTS))
        if (!SESSION_ONLY.includes(k))
          cfg[k] = Array.isArray(DEFAULTS[k]) ? [...DEFAULTS[k]] : DEFAULTS[k];
      state.save();
      U.render();
    }
    async function liveCountdown() {
      liveCountdownUntil = Date.now() + 60000;
      U.panel(true);
      core.notify("AP", "Autopilot resumes LIVE in 60 s", U.ui.dryRunSwitch ? "Open the Autopilot panel and press Cancel to resume as a dry run instead." : "Open the Autopilot panel and press Cancel to stay stopped.");
      while (liveCountdownUntil && Date.now() < liveCountdownUntil) {
        if (state.unloaded)
          return false;
        U.render();
        await sleep(500);
      }
      const go = liveCountdownUntil !== 0;
      liveCountdownUntil = 0;
      U.render();
      return go;
    }
    function keepPaused(id) {
      state.keptPaused.add(+id);
      state.billPaused.delete(+id);
      state.save();
      console.log(`[earlyGame] group ${id} will never be auto-resumed`);
    }
    function reserve() {
      const s = read();
      if (!s)
        return null;
      const { WOOD } = getIds();
      const items = {};
      const add = (item, n) => {
        if (n > 0)
          items[item] = (items[item] ?? 0) + n;
      };
      for (const [item, n] of Object.entries(s.kitOwed))
        add(item, n);
      for (const [item, perMin] of Object.entries(s.eatPerMin))
        add(item, Math.ceil(perMin * 60));
      let next = null;
      const nt = D.nextTech(s);
      const tech = nt && s.catalog.techs.find((t) => t.building === nt.b);
      if (tech) {
        const proto = s.bld(nt.b).build_items ?? [];
        for (const p of proto)
          add(p.item, p.amount);
        const gate = nt.gate ? nt.gate(s) : true;
        const missing = proto.find((p) => s.has(p.item) < p.amount);
        const noteTxt = gate !== true ? gate : tech.requires != null && !s.unlocked(tech.requires) ? `${bname(s, tech.requires)} to be unlocked` : missing ? `the ${iname(s, missing.item)} prototype` : "";
        next = { b: nt.b, name: bname(s, nt.b), cd: tech.cost, prereqsMet: !noteTxt, note: noteTxt };
      }
      add(WOOD, cfg.woodReserve);
      for (const item of [WOOD, ...Object.keys(s.eatPerMin).map(Number)])
        add(item, D.floorReserve(s, item));
      for (const t of D.criticalTargets(s).slice(0, 2))
        for (const p of s.bld(t.b).build_items ?? [])
          add(p.item, p.amount);
      return { moneyFloor: Math.max(moneyFloor(s), cfg.boosterKeepCash * 100), items, nextTech: next, phase: D.phaseOf(s) };
    }
    async function hold(who = "you") {
      state.holds.add(String(who));
      U.render();
      const t0 = Date.now();
      while (state.inStep && Date.now() - t0 < 60000)
        await sleep(100);
    }
    function release(who = "you") {
      state.holds.delete(String(who));
      U.render();
    }
    function plan() {
      const s = read();
      if (!s)
        return console.error("[earlyGame] game state not found");
      const a = D.decide(s);
      console.log("[earlyGame] next: " + (a.wait ? "wait — " + a.wait : a.reason), a.steps?.map((x) => x.msg) ?? "");
      return a;
    }
    function checklist(s) {
      const { PLANKS, WFRAME, IFRAME } = getIds();
      const mark = (ok) => ok ? "✓" : "·";
      const row = (label, have, target) => [label, `${mark(have >= target)} ${have} / ${target === Infinity ? "∞" : target}`];
      const techState = (b) => s.unlocked(b) ? "✓" : s.research?.building === b ? "researching" : s.queue.some((q) => q.building === b) ? "queued" : "·";
      return [
        ["Phase", String(D.phaseOf(s))],
        ["Money", `${usd(s.money)} (floor ${usd(moneyFloor(s))})`],
        ["CD", s.cd],
        ["Acres", `${s.acresUsed} / ${s.acresOwned} · next ${usd(acrePrice(s.landBought))}`],
        ["Power", powerText(s)],
        ["Lumber Camps / Farms", `${s.owned(B.CAMP)} / ${s.owned(B.FARM)}`],
        ...D.techPlan().map((t) => [`P${t.phase} unlock ${bname(s, t.b)}`, techState(t.b)]),
        ...PLAN().checklist.map((c) => row(c.label, c.have[0] === "owned" ? s.owned(bId(c.have[1])) : s.running(bId(c.have[1]), rId(c.have[2])), D.recipeTarget(s, rId(c.target)))),
        ["Planks / Wooden / Iron Frames", `${Math.floor(s.has(PLANKS))} / ${Math.floor(s.has(WFRAME))} / ${Math.floor(s.has(IFRAME))}`],
        ["Unequipped (no kit)", s.groups.filter((g) => g.count > (g.equipped ?? 0)).map((g) => `${g.name} ${g.count - (g.equipped ?? 0)}`).join(", ") || "—"],
        ["Courier", s.courierFree ? "free" : `busy, ${A.courierEta(s)}${Object.keys(s.standing).length ? " (auto-ship running)" : ""}`],
        ["Floorplans", D.floorPlans(s).map((f) => `${f.task} x${f.cur.rate}${f.upgrade ? `→x${f.best.rate}` : " ✓"}`).join(", ") || "—"],
        ["Starved", s.starved.map((g) => g.name).join(", ") || "—"],
        ["Paused", s.groups.filter((g) => g.paused).map((g) => `${g.name}${state.billPaused.has(g.id) && !state.keptPaused.has(g.id) ? " (unpaid bill: auto-resume)" : " (yours: left alone)"}`).join(", ") || "—"]
      ];
    }
    function status() {
      const s = read();
      if (!s)
        return console.error("[earlyGame] game state not found");
      const d = D.decide(s);
      const rows = [...checklist(s), ["Next", d.wait ? "wait — " + d.wait : d.reason], ["Mode", `${state.running ? "running" : "stopped"}${cfg.dryRun ? " (dry run)" : ""}`]];
      console.table(Object.fromEntries(rows));
      return rows;
    }
    function floors() {
      const s = read();
      if (!s)
        return console.error("[earlyGame] game state not found");
      const rows = D.floorTable(s);
      console.log(`[earlyGame] floorplans — scorer: ${s.engine && !D.getScorerBroken() ? "live (game engine)" : "not found, using known rates"}`);
      console.table(rows);
      return rows;
    }
    function offline(hours = 8) {
      cfg.billHours = Math.max(1, hours);
      state.save();
      state.setLongUnlockUntil(state.nowMs() + 600000);
      const s = read();
      if (!s)
        return console.error("[earlyGame] game state not found");
      const need = moneyFloor(s);
      const nt = D.nextTech(s);
      console.log(`[earlyGame] offline for ${hours} h:` + `
  • power ${s.powerHave} MW → keep ${usd(need)} for bills (have ${usd(s.money)})${s.money < need ? "  ⚠ NOT ENOUGH: powered groups will pause" : " ✓"}` + `
  • the script now never spends below that, until the page reloads (earlyGame.cfg.billHours = 1 to undo)` + `
  • auto-ship and selling stop while you're offline; stock piles up (24 h cap on the free plan)` + `
  • research: ${s.research ? `${bname(s, s.research.building)} running ✓` : nt ? `idle — ${state.running ? `Autopilot starts ${bname(s, nt.b)} (the longest ready unlock)` : `next is ${bname(s, nt.b)} (start a long unlock before leaving)`}` : "idle"}`);
    }
    return {
      lockOwner,
      takeLock,
      dropLock,
      watchStall,
      coreOwns,
      checkGame,
      cashRate,
      start,
      stop,
      exportCfg,
      importCfg,
      tune,
      resetCfg,
      liveCountdown,
      keepPaused,
      reserve,
      hold,
      release,
      plan,
      checklist,
      status,
      floors,
      offline,
      get stalled() {
        return stalled;
      },
      get stopReason() {
        return stopReason;
      },
      get actionsCount() {
        return actions;
      },
      get rateScale() {
        return rateScale;
      },
      get log() {
        return log;
      },
      get liveCountdownUntil() {
        return liveCountdownUntil;
      },
      clearCountdown: () => {
        liveCountdownUntil = 0;
      },
      snoozeStall: () => {
        stalled = "";
        core.setBadge("AP", "");
        prog.at = state.nowMs();
        prog.acts = 0;
      },
      resetWatch: () => {
        stalled = "";
        prog.at = 0;
        lastPhase = null;
      }
    };
  }

  // src/autopilot/index.js
  function createEarlyGame(core = globalThis.idleCore) {
    if (!core)
      throw new Error("the shared core did not load");
    const W = typeof window !== "undefined" ? window : globalThis;
    const KEY = "earlyGame.v2";
    const HAS_DOM = typeof document !== "undefined" && !!document.body;
    const store = (() => {
      try {
        return W.localStorage ?? null;
      } catch {
        return null;
      }
    })();
    const sstore = (() => {
      try {
        return W.sessionStorage ?? null;
      } catch {
        return null;
      }
    })();
    if (W.earlyGame)
      W.earlyGame._unload?.();
    let saved = {};
    try {
      saved = JSON.parse(store?.getItem(KEY) || "{}");
    } catch {}
    const planOf = (id) => core.plans.get(id);
    const planDefaults = planOf(saved.cfg?.plan).early.defaults;
    const cfg = {
      plan: core.plans.list()[0].id,
      dryRun: false,
      autoResume: true,
      ...planDefaults,
      neverSell: [...planDefaults.neverSell],
      billHours: 1,
      maxActionsPerMin: 20,
      intervalMs: 3000,
      maxIdleMs: 9000,
      stallMinutes: 20,
      liveResume: true,
      jitterMinMs: 150,
      jitterMaxMs: 900,
      timeoutMs: 8000
    };
    const DEFAULTS = { ...cfg, neverSell: [...cfg.neverSell] };
    const SESSION_ONLY = ["dryRun", "billHours"];
    const persistable = () => Object.fromEntries(Object.entries(cfg).filter(([k]) => !SESSION_ONLY.includes(k)));
    for (const [k, v] of Object.entries(saved.cfg || {}))
      if (!SESSION_ONLY.includes(k) && k in cfg)
        cfg[k] = v === null ? Infinity : v;
    cfg.plan = planOf(cfg.plan).id;
    const userPaused = new Set(saved.userPaused || []);
    const billPaused = new Set(saved.billPaused || []);
    const keptPaused = new Set(saved.keptPaused || []);
    const posted = { ...saved.posted || {} };
    const boosterLeft = { ...saved.boosterLeft || {} };
    const wasRunning = !!saved.running;
    const postedSeen = new Set;
    let nowMs = () => Date.now();
    const cooldowns = new Map, successes = new Map, failures = new Map;
    let courierHoldUntil = 0, courierMisses = 0, longUnlockUntil = 0, farmSeenBusyAt = -Infinity;
    const holds = new Set;
    const lastPaused = new Map;
    const TAB = Math.random().toString(36).slice(2);
    const LOCK_KEY = KEY + ".lock", LIVE_KEY = KEY + ".live";
    const state = {
      running: false,
      active: false,
      inStep: false,
      unloaded: false,
      sleep: core.sleep,
      TAB,
      LOCK_KEY,
      LIVE_KEY,
      userPaused,
      billPaused,
      keptPaused,
      posted,
      boosterLeft,
      cooldowns,
      successes,
      failures,
      holds,
      persistable,
      nowMs: () => nowMs(),
      setNowMs: (fn) => {
        nowMs = fn;
      },
      getCourierHoldUntil: () => courierHoldUntil,
      getLongUnlockUntil: () => longUnlockUntil,
      setLongUnlockUntil: (t) => {
        longUnlockUntil = t;
      },
      getFarmSeenBusyAt: () => farmSeenBusyAt,
      save: () => {
        try {
          store?.setItem(KEY, JSON.stringify({ cfg: persistable(), userPaused: [...userPaused], billPaused: [...billPaused], keptPaused: [...keptPaused], posted, running: state.running, boosterLeft }));
        } catch {}
      },
      usesCourier: (a) => a.steps.some((st) => st.msg.courier === true || st.msg.type === "KeepFilling"),
      cooling: (key) => (cooldowns.get(key)?.until ?? 0) > nowMs(),
      report(key, ok, why = "") {
        if (!key)
          return;
        if (ok) {
          cooldowns.delete(key);
          successes.set(key, (successes.get(key) ?? 0) + 1);
          return;
        }
        failures.set(key, (failures.get(key) ?? 0) + 1);
        const c = cooldowns.get(key) ?? { n: 0 };
        c.n++;
        c.until = nowMs() + Math.min(600000, 15000 * 2 ** (c.n - 1));
        c.why = why;
        cooldowns.set(key, c);
      },
      observe(s) {
        const needAll = s.groups.reduce((a, g) => a + s.drawOf(g.building) * g.count, 0);
        const billShort = !s.autoPower && s.powerHave + s.powerBought < needAll || s.money < Math.max(s.powerHave, needAll - s.powerBought) * 1000 * 2;
        let changed = false;
        for (const g of s.groups) {
          const prev = lastPaused.get(g.id);
          if (g.paused && prev !== true && !billPaused.has(g.id) && !userPaused.has(g.id)) {
            if (prev === false && billShort && s.drawOf(g.building) > 0)
              billPaused.add(g.id);
            else
              userPaused.add(g.id);
            changed = true;
          }
          if (!g.paused) {
            const d1 = billPaused.delete(g.id), d2 = userPaused.delete(g.id);
            if (d1 || d2)
              changed = true;
          }
          lastPaused.set(g.id, !!g.paused);
        }
        for (const item of s.ordersKnown ? Object.keys(posted) : []) {
          const onBoard = s.myOrders?.some((o) => o.side === "Buy" && o.item === +item);
          if (onBoard && !postedSeen.has(item))
            postedSeen.add(item);
          else if (!onBoard && postedSeen.has(item)) {
            delete posted[item];
            postedSeen.delete(item);
            changed = true;
          }
        }
        if (changed)
          state.save();
      },
      finish(a, ok, stepsDone, s, why = "") {
        if (ok && state.usesCourier(a))
          courierMisses = 0;
        if (!ok && state.usesCourier(a) && a.steps[0].msg.type !== "KeepFilling" && s) {
          const busy = s.courierWaitTicks > 0 || (s.courierReadyAt ?? 0) > (a.meta?.courierReadyAt ?? Infinity);
          if (busy || courierMisses < 2) {
            const knownMs = (s.courierWaitTicks ?? 0) * 500;
            if (knownMs > 0)
              courierHoldUntil = nowMs() + knownMs + 1000;
            else {
              courierMisses++;
              courierHoldUntil = nowMs() + Math.max(1e4, 5000 * 2 ** Math.min(courierMisses, 6));
            }
            return "courier";
          }
        }
        state.report(a.key, ok, why);
        const m = a.meta;
        if (!m)
          return;
        if (a.key.startsWith("post:")) {
          posted[m.item] = nowMs();
          state.save();
          return;
        }
        if (a.key.startsWith("booster:cleanup") && ok)
          boosterLeft[m.b] = Math.max(0, (boosterLeft[m.b] ?? 0) - m.n);
        state.save();
      },
      resetClock(fn) {
        nowMs = fn;
        courierHoldUntil = 0;
        courierMisses = 0;
        cooldowns.clear();
        successes.clear();
        failures.clear();
        for (const k in boosterLeft)
          delete boosterLeft[k];
      }
    };
    let D = null, Rn = null;
    const S = createSnapshot(core, cfg, {
      userPaused,
      nowMs: () => nowMs(),
      getCourierHoldUntil: () => courierHoldUntil,
      getTablesFor: () => D?.getTablesFor() ?? null,
      poolRecipe: (s, b) => D.poolRecipe(s, b),
      poolTake: (s, b, n) => D.poolTake(s, b, n)
    });
    state.farmInfo = () => {
      const f = W.cdFarm;
      if (!f)
        return null;
      return { busy: !!(f.running || f.active), resumable: !!f.resumable, baseline: f.stats?.baselinePool ?? 0, building: f.building ?? S.B.CAMP, units: f.farmUnits ?? null, f };
    };
    state.farmCamps = (s, b = S.B.CAMP) => {
      const fi = state.farmInfo();
      if (!fi || !(fi.busy || fi.resumable))
        return 0;
      if (fi.units)
        return fi.units[b] ?? 0;
      return b === fi.building ? Math.max(0, (s.pool[b] ?? 0) - fi.baseline) : 0;
    };
    state.heldReason = () => {
      if (state.farmInfo()?.busy) {
        farmSeenBusyAt = nowMs();
        return "CD Farm is running (it demolishes unassigned camps)";
      }
      if (holds.size)
        return `held by ${[...holds].join(", ")}`;
      return "";
    };
    D = createDecide(core, cfg, S, {
      userPaused,
      billPaused,
      keptPaused,
      boosterLeft,
      cooldowns,
      coreOwns: () => Rn.coreOwns(),
      nowMs: () => nowMs(),
      getLongUnlockUntil: () => longUnlockUntil,
      farmInfo: state.farmInfo,
      farmCamps: state.farmCamps,
      usesCourier: state.usesCourier,
      cooling: state.cooling
    });
    S.setTablesCallback(D.tables);
    D.tables();
    const A = createActions(core, cfg, S, {
      posted,
      boosterLeft,
      successes,
      nowMs: () => nowMs(),
      getCourierHoldUntil: () => courierHoldUntil,
      getFarmSeenBusyAt: () => farmSeenBusyAt,
      farmInfo: state.farmInfo,
      getNames: D.getNames,
      getHomeMade: D.getHomeMade,
      getNeverBuy: D.getNeverBuy,
      getNeverSell: D.getNeverSell,
      getSell: D.getSell,
      getBooster: D.getBooster,
      floorPlans: D.floorPlans,
      floorBlock: D.floorBlock,
      floorReserve: D.floorReserve,
      cellsKey: D.cellsKey,
      nextTech: D.nextTech,
      criticalTargets: D.criticalTargets
    });
    D.setActions(A);
    const U = createUi(core, cfg, DEFAULTS, state, { W, store, HAS_DOM, S, D, A });
    Rn = createRunner2(core, cfg, DEFAULTS, SESSION_ONLY, state, { W, store, sstore, KEY, HAS_DOM, S, D, A, U });
    U.setRunner(Rn);
    if (typeof addEventListener === "function")
      addEventListener("pagehide", Rn.dropLock);
    const isLive = () => state.running && !cfg.dryRun;
    const api = {
      start: Rn.start,
      stop: Rn.stop,
      plan: Rn.plan,
      status: Rn.status,
      floors: Rn.floors,
      offline: Rn.offline,
      keepPaused: Rn.keepPaused,
      panel: U.panel,
      read: S.read,
      decide: D.decide,
      cfg,
      hold: Rn.hold,
      release: Rn.release,
      reserve: Rn.reserve,
      tune: Rn.tune,
      exportCfg: Rn.exportCfg,
      importCfg: Rn.importCfg,
      resetCfg: Rn.resetCfg,
      get stalled() {
        return Rn.stalled;
      },
      get running() {
        return state.running;
      },
      get active() {
        return state.active;
      },
      get busy() {
        return isLive();
      },
      get held() {
        return state.heldReason();
      },
      _core: {
        checkGame: Rn.checkGame,
        watchStall: Rn.watchStall,
        stalledNow: () => Rn.stalled,
        resetWatch: Rn.resetWatch,
        snapshot: S.fullSnapshot,
        normalize: S.normalize,
        decide: D.decide,
        checklist: Rn.checklist,
        phaseOf: D.phaseOf,
        planDone: D.planDone,
        mineTarget: D.mineTarget,
        goldTarget: D.goldTarget,
        incomePerMin: S.incomePerMin,
        buildCost: S.buildCost,
        buildSteps: A.buildSteps,
        sellersOf: A.sellersOf,
        priceCents: A.priceCents,
        idMissing: S.idMissing,
        finish: state.finish,
        observe: state.observe,
        userPaused,
        billPaused,
        floorTable: D.floorTable,
        bomOf: D.bomOf,
        transferMsg: A.transferMsg,
        setClock: state.resetClock
      },
      _unload: () => {
        state.unloaded = true;
        state.running = false;
        holds.clear();
        Rn.dropLock();
        core.setBadge("AP", "");
        core.reserves?.unregister("earlyGame");
        if (typeof removeEventListener === "function")
          removeEventListener("pagehide", Rn.dropLock);
        if (HAS_DOM)
          U.unmountUi();
      }
    };
    W.earlyGame = api;
    core.reserves?.register("earlyGame", {
      reserve: () => (W.earlyGame?.reserve ?? Rn.reserve)(),
      busy: () => W.earlyGame ? W.earlyGame.busy : isLive(),
      hold: (w) => (W.earlyGame?.hold ?? Rn.hold)(w),
      release: (w) => (W.earlyGame?.release ?? Rn.release)(w)
    });
    if (HAS_DOM)
      (async () => {
        while (!document.querySelector(".primary-navigation") || !S.read()) {
          if (state.unloaded)
            return;
          await core.sleep(500);
        }
        U.mountUi();
        console.log('[earlyGame] ready (live by default). Open "Autopilot" in the sidebar, or earlyGame.status() / earlyGame.plan() / earlyGame.start() (live) / earlyGame.start({ dryRun: true })');
        if (W.cdFarm?.running)
          console.warn("[earlyGame] CD Farm is running; Autopilot waits until it stops.");
        if (wasRunning && cfg.autoResume) {
          while (!S.read()?.wsOpen) {
            if (state.unloaded)
              return;
            await core.sleep(500);
          }
          await core.sleep(2000);
          if (state.unloaded || state.running)
            return;
          for (let w = 0;Rn.lockOwner() && Rn.lockOwner() !== TAB; w++) {
            if (w === 33) {
              core.ledger.add("AP", "fail", "not resumed: another tab is running Autopilot");
              return;
            }
            await core.sleep(2000);
            if (state.unloaded || state.running)
              return;
          }
          cfg.dryRun = false;
          console.log("[earlyGame] resuming the run from before the reload, LIVE");
          Rn.start({ dryRun: false });
        }
      })();
    return api;
  }

  // src/entries/autopilot.js
  var W = typeof window !== "undefined" ? window : globalThis;
  if (!W.cdFarm)
    boot("CD Farm", createCdFarm);
  var cp = boot("Core plan", createCorePlan);
  for (const [name, reg] of Object.entries(DIRECTOR_BOOT))
    boot(name, (core) => cp && reg(cp, core));
  boot("Autopilot", createEarlyGame);
})();
