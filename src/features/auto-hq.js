// ---- AUTO HQ (window.autoHq) -----------------------------------------------
export const HQ_PRESETS = Object.freeze({
  autopilot: {
    id: 'autopilot',
    label: 'Autopilot',
    order: [11, 12, 22, 23, 1, 2, 3, 6, 7, 8, 24, 15],
  },
  manual: {
    id: 'manual',
    label: 'Manual',
    order: [11, 12, 13, 22, 24, 23, 15, 18, 14, 1, 2, 3],
  },
  pureRetail: {
    id: 'pureRetail',
    label: 'Pure Retail',
    order: [11, 12, 13, 22, 24, 23, 1, 2, 3, 14, 15],
  },
});

export function createAutoHq(core) {
  const W = typeof window !== 'undefined' ? window : globalThis;
  if (!core) throw new Error('the shared core did not load');
  if (!core.hq) throw new Error('core.hq did not load');
  const HAS_DOM = typeof document !== 'undefined' && !!document.body;
  const KEY = 'autoHq.v1', TAG = 'HQ';
  if (W.autoHq?._unload) W.autoHq._unload();

  const h = core.h, hq = core.hq;
  const MAX_FAILS = 3;
  const cfg = { cycleMs: 10000, confirmMs: 10000, backoffMs: 5000 };
  const conf = { on: false, preset: 'autopilot', maxLevel: 91, reserveCash: 0 };
  const usd = (c) => (c < 0 ? '−$' : '$') + Math.abs(c / 100).toLocaleString('en-US', { maximumFractionDigits: 0 });

  function resolveTile(st, catalog, order) {
    for (const id of order) {
      if (hq.isTileMaxed(st, catalog, id)) continue;
      let cur = hq.tileById(catalog, id);
      const seen = new Set();
      while (cur && cur.requires != null && !hq.isTileMaxed(st, catalog, cur.requires)) {
        if (seen.has(cur.id)) break;
        seen.add(cur.id);
        cur = hq.tileById(catalog, cur.requires);
      }
      if (cur && !hq.isTileMaxed(st, catalog, cur.id)) return cur;
    }
    return null;
  }

  function plan(st, catalog, opts = {}) {
    if (!st || !catalog) {
      return { action: null, note: 'Waiting for the game', level: 1, bought: 0, pointsFree: 0, pointsSpent: 0, nextTile: null, nextCost: null, levelCost: null };
    }
    const presetId = typeof opts.preset === 'string' && HQ_PRESETS[opts.preset] ? opts.preset : conf.preset;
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
        note: 'HQ ' + preset.label + ' plan complete (' + pointsSpent + '/98 pts)',
        level, bought, pointsFree, pointsSpent, nextTile: null, nextCost: null, levelCost,
      };
    }

    const curNodes = hq.nodeCount(st, nextTile.id);
    const totalNodes = nextTile.costs?.length ?? 0;
    const nodeCost = hq.nextNodeCost(st, catalog, nextTile.id);

    if (nodeCost != null && pointsFree >= nodeCost) {
      return {
        action: {
          kind: 'pick',
          chain: nextTile.id,
          name: nextTile.name,
          nodeCost,
          prevNodes: curNodes,
          msg: { type: 'PickHqNode', chain: nextTile.id },
        },
        note: 'Next: pick ' + nextTile.name + ' (' + (curNodes + 1) + '/' + totalNodes + ', ' + nodeCost + ' pt)',
        level, bought, pointsFree, pointsSpent, nextTile, nextCost: nodeCost, levelCost,
      };
    }

    if (level >= maxLevel || levelCost == null) {
      const msg = level >= 99 ? 'HQ is at max level 99' : 'At max level cap (' + level + '/' + maxLevel + ')';
      return { action: null, note: msg, level, bought, pointsFree, pointsSpent, nextTile, nextCost: nodeCost, levelCost };
    }

    if (reservesBusy) {
      return { action: null, note: 'Waiting: another module holds a reserve lock', level, bought, pointsFree, pointsSpent, nextTile, nextCost: nodeCost, levelCost };
    }

    const money = Number(st.items?.[0]) || 0;
    const floor = Math.max(reserveCash * 100, Number(reserves?.moneyFloor ?? reserves?.money) || 0);
    if (money < floor + levelCost) {
      return {
        action: null,
        note: 'Needs ' + usd(levelCost) + ' for Lv ' + (level + 1) + (floor > 0 ? ' (+ ' + usd(floor) + ' floor)' : '') + '; have ' + usd(money),
        level, bought, pointsFree, pointsSpent, nextTile, nextCost: nodeCost, levelCost,
      };
    }

    return {
      action: {
        kind: 'buy',
        level: level + 1,
        costCents: levelCost,
        prevBought: bought,
        msg: { type: 'BuyHqLevel' },
      },
      note: 'Next: buy HQ Lv ' + (level + 1) + ' (' + usd(levelCost) + ') for ' + nextTile.name,
      level, bought, pointsFree, pointsSpent, nextTile, nextCost: nodeCost, levelCost,
    };
  }

  let unloaded = false, busy = false, loopTimer = null, fails = 0, retryAt = 0, previewAt = 0, previewForce = true, uiRev = 1;
  const info = { note: 'Off', level: 1, pointsFree: 0, pointsSpent: 0, nextTile: null, nextCost: null, levelCost: null };
  const log = [];
  const note = (kind, text) => { core.ledger.add(TAG, kind, text); log.push(new Date().toLocaleTimeString() + ' ' + text); if (log.length > 12) log.shift(); uiRev++; };

  function read(fresh = false) {
    const { ws, st, catalog } = core.walk(fresh);
    if (!st || !catalog) return null;
    return { ws, st, catalog, wsOpen: ws?.readyState === 1, mutTick: st.ssi?.last_user_mutation_tick ?? 0 };
  }

  async function step(now = Date.now()) {
    if (busy || unloaded) return;
    busy = true;
    try {
      const r = read(true);
      if (!r) { info.note = 'Waiting for the game'; return; }
      const p = plan(r.st, r.catalog);
      Object.assign(info, {
        level: p.level, pointsFree: p.pointsFree, pointsSpent: p.pointsSpent,
        nextTile: p.nextTile ? { id: p.nextTile.id, name: p.nextTile.name, have: hq.nodeCount(r.st, p.nextTile.id), total: p.nextTile.costs?.length ?? 0 } : null,
        nextCost: p.nextCost, levelCost: p.levelCost, note: conf.on ? p.note : 'Off',
      });
      if (!conf.on || !p.action) return;
      if (now < retryAt) { info.note = 'Retrying in ' + Math.ceil((retryAt - now) / 1000) + ' s'; return; }
      if (!r.wsOpen) { info.note = 'Waiting for the game connection'; return; }
      const a = p.action;
      const d0 = core.markSend(r.mutTick);
      r.ws.send(JSON.stringify(a.msg));
      const pred = a.kind === 'pick'
        ? (x) => hq.nodeCount(x.st, a.chain) > a.prevNodes
        : (x) => hq.bought(x.st) > a.prevBought;
      let ok = null;
      try { ok = await core.waitConfirm({ read, d0, timeoutMs: cfg.confirmMs, pred, closed: () => { throw new Error('socket closed'); } }); } catch { ok = null; }
      if (ok) {
        fails = 0; retryAt = 0;
        const msg = a.kind === 'pick'
          ? 'picked ' + a.name + ' (' + a.nodeCost + ' pt)'
          : 'bought HQ Lv ' + a.level + ' (' + usd(a.costCents) + ')';
        note('action', msg);
      } else if (core.link().state === 'open') {
        fails++;
        retryAt = now + Math.min(60000, cfg.backoffMs * 2 ** fails);
        note('fail', 'not confirmed: ' + a.msg.type + ' (' + fails + '/' + MAX_FAILS + ')');
        if (fails >= MAX_FAILS) {
          fails = 0; retryAt = now + 600000;
          note('fail', 'the server did not apply ' + MAX_FAILS + ' HQ actions in a row; trying again in 10 min');
        }
      }
    } catch (e) { console.error('[autoHq]', e); }
    finally { busy = false; uiRev++; render(); ensureLoop(); }
  }

  function ensureLoop() {
    const want = conf.on && !unloaded;
    if (want && !loopTimer) loopTimer = core.every(cfg.cycleMs, step);
    else if (!want && loopTimer) { loopTimer(); loopTimer = null; }
  }
  function save() { core.settings(KEY).save(conf); }
  function set(on) {
    on = !!on;
    if (conf.on === on) return on;
    conf.on = on; save(); fails = 0; retryAt = 0; previewForce = true; uiRev++;
    note('info', 'Auto HQ ' + (on ? 'on' : 'off'));
    ensureLoop(); render();
    if (on) step();
    return on;
  }
  function setPreset(id) {
    if (!HQ_PRESETS[id] || conf.preset === id) return conf.preset;
    conf.preset = id; save(); previewForce = true; uiRev++;
    note('info', 'HQ preset: ' + HQ_PRESETS[id].label);
    render();
    return conf.preset;
  }
  function setMaxLevel(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 1) return conf.maxLevel;
    conf.maxLevel = Math.max(1, Math.min(99, Math.floor(n)));
    save(); previewForce = true; uiRev++; render();
    return conf.maxLevel;
  }
  function setReserveCash(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return conf.reserveCash;
    conf.reserveCash = Math.floor(n);
    save(); previewForce = true; uiRev++; render();
    return conf.reserveCash;
  }
  const status = () => (conf.on ? 'on' : 'off') + ': ' + (info.note || 'ready');

  const CSS = '.ahq-box{margin:0 0 12px;padding:10px 12px;border:1px solid var(--border,rgba(255,255,255,.12));border-radius:8px;background:var(--surface-2,rgba(255,255,255,.03));font-size:12px;line-height:1.45}' +
    '.ahq-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.ahq-val{color:var(--ink-2,#b6b6ba);font-variant-numeric:tabular-nums}' +
    '.ahq-sw{display:inline-flex;align-items:center;gap:6px;cursor:pointer;user-select:none;font-weight:600}.ahq-sw input{position:absolute;opacity:0;width:0;height:0}' +
    '.ahq-track{width:26px;height:14px;border-radius:7px;background:var(--surface-3,#27272a);border:1px solid var(--border,rgba(255,255,255,.18));position:relative;transition:background .15s}' +
    '.ahq-track::after{content:"";position:absolute;top:1px;left:1px;width:10px;height:10px;border-radius:50%;background:var(--ink-2,#b6b6ba);transition:transform .15s}' +
    '.ahq-sw input:checked+.ahq-track{background:var(--status-good,#22b573);border-color:transparent}.ahq-sw input:checked+.ahq-track::after{transform:translateX(12px);background:#fff}' +
    '.ahq-sw input:focus-visible+.ahq-track{outline:2px solid var(--accent,#5b8def);outline-offset:2px}' +
    '.ahq-ctl{display:inline-flex;align-items:center;gap:4px;color:var(--ink-2,#b6b6ba)}' +
    '.ahq-ctl select,.ahq-ctl input{padding:2px 5px;border-radius:4px;border:1px solid var(--border,rgba(255,255,255,.18));background:var(--surface-1,#18181b);color:inherit;font:inherit;font-variant-numeric:tabular-nums}' +
    '.ahq-ctl input{width:52px}' +
    '.ahq-list{margin:6px 0 0;padding-left:18px}.ahq-muted{color:var(--muted,#808086)}' +
    '@media (prefers-reduced-motion:reduce){.ahq-track,.ahq-track::after{transition:none}}';

  let styleEl = null, domOff = null, box = null, mounted = false, lastUiRev = -1;
  const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  function hqPanel() {
    return document.querySelector('section.panel > .panel-head.hq-head')?.parentElement ?? null;
  }
  function inject() {
    if (!HAS_DOM || unloaded || !mounted || core.ui.isHidden?.()) return;
    const panel = box?.isConnected ? box.parentElement : hqPanel();
    if (!panel) { box?.remove(); return; }
    const head = panel.querySelector(':scope > .panel-head');
    if (!box) {
      const input = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Auto HQ', onchange: (e) => set(e.target.checked) });
      const presetSel = h('select', { 'aria-label': 'HQ preset', 'data-ahq': 'preset', onchange: (e) => setPreset(e.target.value) },
        ...Object.values(HQ_PRESETS).map((p) => h('option', { value: p.id }, p.label)));
      const maxIn = h('input', { type: 'number', min: 1, max: 99, step: 1, 'aria-label': 'Max HQ level', 'data-ahq': 'maxlv', onchange: (e) => setMaxLevel(e.target.value) });
      box = h('div', { class: 'ahq-box', 'data-ahq': 'box' },
        h('div', { class: 'ahq-head' },
          h('label', { class: 'ahq-sw', title: 'Automatically buy Headquarters levels and allocate points along the selected path (never resets)' }, input, h('span', { class: 'ahq-track' }), h('span', {}, 'Auto HQ')),
          h('label', { class: 'ahq-ctl', title: 'HQ unlock order preset' }, h('span', {}, 'Path'), presetSel),
          h('label', { class: 'ahq-ctl', title: 'Stop buying HQ levels once this level is reached' }, h('span', {}, 'Max Lv'), maxIn),
          h('span', { class: 'ahq-val', 'data-ahq': 'val' })),
        h('div', { class: 'ahq-muted', 'data-ahq': 'note', 'aria-live': 'polite' }),
        h('ul', { class: 'ahq-list ahq-muted', 'data-ahq': 'log' }));
      lastUiRev = -1;
    }
    if (box.previousElementSibling !== head) { head.after(box); previewForce = true; lastUiRev = -1; }
    const now = Date.now();
    if (!conf.on && (previewForce || now - previewAt >= 2000)) {
      const r = read();
      if (r) {
        previewAt = now; previewForce = false;
        const p = plan(r.st, r.catalog);
        Object.assign(info, {
          level: p.level, pointsFree: p.pointsFree, pointsSpent: p.pointsSpent,
          nextTile: p.nextTile ? { id: p.nextTile.id, name: p.nextTile.name, have: hq.nodeCount(r.st, p.nextTile.id), total: p.nextTile.costs?.length ?? 0 } : null,
          nextCost: p.nextCost, levelCost: p.levelCost, note: p.note,
        });
        uiRev++;
      }
    }
    if (uiRev === lastUiRev) return;
    lastUiRev = uiRev;
    const sw = box.querySelector('input[role="switch"]');
    if (sw.checked !== conf.on) sw.checked = conf.on;
    const ps = box.querySelector('[data-ahq="preset"]');
    if (document.activeElement !== ps && ps.value !== conf.preset) ps.value = conf.preset;
    const ml = box.querySelector('[data-ahq="maxlv"]'), mls = String(conf.maxLevel);
    if (document.activeElement !== ml && ml.value !== mls) ml.value = mls;
    setText(box.querySelector('[data-ahq="val"]'), 'Lv ' + info.level + '/99 · ' + info.pointsFree + ' free pt(s)' + (info.nextTile ? ' · Next: ' + info.nextTile.name + ' (' + info.nextTile.have + '/' + info.nextTile.total + ')' : ''));
    const nt = box.querySelector('[data-ahq="note"]'), ntTxt = info.note || '';
    setText(nt, ntTxt); if (nt.hidden !== !ntTxt) nt.hidden = !ntTxt;
    box.querySelector('[data-ahq="log"]').replaceChildren(...log.slice(-6).map((l) => h('li', {}, l)));
  }
  const render = () => { if (mounted && !unloaded) { previewForce = true; inject(); } };
  function mountUi() {
    mounted = true;
    styleEl = h('style', { id: 'ahq-style' }, CSS);
    document.head.append(styleEl);
    domOff = core.ui.onDom(inject);
    inject();
  }

  {
    const o = core.settings(KEY).load();
    if (typeof o?.on === 'boolean') conf.on = o.on;
    if (typeof o?.preset === 'string' && HQ_PRESETS[o.preset]) conf.preset = o.preset;
    if (Number.isFinite(o?.maxLevel)) conf.maxLevel = Math.max(1, Math.min(99, Math.floor(o.maxLevel)));
    if (Number.isFinite(o?.reserveCash)) conf.reserveCash = Math.max(0, Math.floor(o.reserveCash));
  }
  W.autoHq = {
    set, stop: () => set(false), setPreset, setMaxLevel, setReserveCash, status, cfg, conf,
    get running() { return conf.on; },
    plan: (opts) => { const r = read(true); return r ? plan(r.st, r.catalog, opts) : null; },
    exportCfg: () => ({ on: conf.on, preset: conf.preset, maxLevel: conf.maxLevel, reserveCash: conf.reserveCash }),
    importCfg(o) {
      const applied = [], skipped = [];
      if (typeof o?.on === 'boolean') { set(o.on); applied.push('on'); } else skipped.push('on');
      if (typeof o?.preset === 'string' && HQ_PRESETS[o.preset]) { setPreset(o.preset); applied.push('preset'); }
      if (Number.isFinite(o?.maxLevel)) { setMaxLevel(o.maxLevel); applied.push('maxLevel'); }
      if (Number.isFinite(o?.reserveCash)) { setReserveCash(o.reserveCash); applied.push('reserveCash'); }
      return { applied, skipped };
    },
    _plan: plan, _step: step, _info: info,
    _unload() { unloaded = true; loopTimer?.(); loopTimer = null; domOff?.(); styleEl?.remove(); box?.remove(); mounted = false; },
  };
  ensureLoop();
  if (HAS_DOM) (async () => {
    while (!document.querySelector('.primary-navigation')) { if (unloaded) return; await core.sleep(500); }
    if (unloaded) return;
    mountUi();
  })();
  return W.autoHq;
}
