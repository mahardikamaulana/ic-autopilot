// ---- AUTO COURIER (window.autoCourier) --------------------------------------
export function createAutoCourier(core) {
  const W = typeof window !== 'undefined' ? window : globalThis;
  if (!core) throw new Error('the shared core did not load');
  const HAS_DOM = typeof document !== 'undefined' && !!document.body;
  const KEY = 'autoCourier.v1', TAG = 'AC';
  if (W.autoCourier?._unload) W.autoCourier._unload();

  const h = core.h;
  const MAX_LV = core.COURIER_MAX_LEVEL ?? 8;
  const FUEL_ITEM = core.FUEL_ITEM ?? 60;
  const MAX_FAILS = 3;
  const cfg = { cycleMs: 10000, confirmMs: 10000, backoffMs: 5000 };
  const conf = { on: false, maxPaybackHours: 24, reserveFuel: 50 };
  const usd = (c) => (c < 0 ? '−$' : '$') + Math.abs(c / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const fmtPayback = (hrs) => (!Number.isFinite(hrs) ? '—' : hrs < 1 ? Math.round(hrs * 60) + ' min' : hrs.toFixed(1) + ' h');

  let catRef = null, itemMap = null;
  function itemOf(catalog, id) {
    if (catalog !== catRef) { catRef = catalog; itemMap = new Map((catalog?.items ?? []).map((i) => [i.id, i])); }
    return itemMap.get(id);
  }
  function minUnitCost(catalog, id) {
    if (W.autoSell?._unitCost) return W.autoSell._unitCost(catalog, id);
    const base = (i) => itemOf(catalog, i)?.base_value ?? 0;
    let best = null;
    for (const rc of catalog?.recipes ?? []) {
      const out = (rc.outputs ?? []).find((o) => o.item === id);
      if (!out || !(out.amount > 0)) continue;
      const inCost = (rc.inputs ?? []).reduce((s, x) => s + x.amount * base(x.item), 0);
      const outVal = (rc.outputs ?? []).reduce((s, o) => s + o.amount * base(o.item), 0);
      const c = outVal > 0 ? inCost * base(id) / outVal : inCost / out.amount;
      if (best == null || c < best) best = c;
    }
    return best ?? 0;
  }

  function hasDispatch(st, catalog) {
    const id = (catalog?.buildings ?? []).find((b) => b.name === 'Dispatch Office')?.id ?? 36;
    return Object.values(st?.groups ?? {}).some((g) => g.building === id && g.count > 0)
      || Object.values(st?.building_pool ?? {}).some((p) => (p?.[id] ?? 0) > 0);
  }

  function plan(st, catalog, opts = {}) {
    if (!st || !catalog) return { action: null, note: 'Waiting for the game', tracks: [], haveFuel: 0, reserveFuel: 0 };
    if (!hasDispatch(st, catalog)) return { action: null, note: 'Build a Dispatch Office to unlock courier upgrades', tracks: [], haveFuel: 0, reserveFuel: 0 };

    const reserves = opts.reserves !== undefined ? opts.reserves : core.reserves?.merged?.() ?? null;
    const reservesBusy = opts.reservesBusy !== undefined ? opts.reservesBusy : !!core.reserves?.anyBusy?.();
    const maxPayback = Number.isFinite(opts.maxPaybackHours) ? opts.maxPaybackHours : conf.maxPaybackHours;
    const reserveCfg = Number.isFinite(opts.reserveFuel) ? opts.reserveFuel : conf.reserveFuel;
    const reservedFuel = Number(reserves?.items?.[FUEL_ITEM]) || 0;
    const needKeep = Math.max(0, Math.max(reserveCfg, reservedFuel));
    const haveFuel = Number(st.stock?.['0']?.[FUEL_ITEM] ?? st.stock?.[0]?.[FUEL_ITEM] ?? 0);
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
      if (!j || j.item == null || !(j.unit > 0)) continue;
      const it = itemOf(catalog, j.item);
      const w = Math.max(1, it?.cargo_weight || 1);
      const load0 = Math.floor(cu0 / w), load1 = Math.floor(cu1 / w);
      const unitProfit = Math.max(0, j.unit - costOf(j.item));
      if (!(unitProfit > 0) || load0 < 1) continue;
      const reg = j.region ?? 0;
      const stock = Number(st.stock?.[reg]?.[j.item] ?? st.stock?.[String(reg)]?.[j.item] ?? 0);
      const keep = Math.max(Number(j.keep) || 0, reg === 0 ? (Number(reserves?.items?.[j.item]) || 0) : 0);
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

    const tracks = ['capacity', 'turnaround'].map((track) => {
      const level = Math.max(0, Number(st.courier_levels?.[track]) || 0);
      const maxed = level >= MAX_LV || (track === 'capacity' ? cu0 >= 50000 : t0 <= 4);
      const fuelCost = maxed ? 0 : core.courierUpgradeFuelCost(level);
      const costCents = fuelCost * fuelBase;
      const gainCph = maxed ? 0 : track === 'capacity' ? rph0 * avgCapDeltaRun : (rph1 - rph0) * avgProfitRun;
      const paybackHours = maxed ? Infinity : gainCph > 0 ? costCents / gainCph : Infinity;
      return { track, level, maxed, fuelCost, costCents, gainCph, paybackHours };
    });

    if (tracks.every((t) => t.maxed)) {
      return { action: null, note: 'Courier Capacity and Turnaround are maxed', tracks, haveFuel, reserveFuel: needKeep };
    }
    if (!activeProfitJobs) {
      const wNote = withdrawJobs.length ? ' (Auto withdraw jobs have no direct $/run)' : '';
      return { action: null, note: 'No active Auto ship jobs to score payback' + wNote, tracks, haveFuel, reserveFuel: needKeep };
    }

    const eligible = tracks
      .filter((t) => !t.maxed && Number.isFinite(t.paybackHours) && t.paybackHours <= maxPayback)
      .sort((a, b) => a.paybackHours - b.paybackHours || a.fuelCost - b.fuelCost || (a.track === 'capacity' ? -1 : 1));

    if (!eligible.length) {
      const minPb = Math.min(...tracks.filter((t) => !t.maxed).map((t) => t.paybackHours));
      const msg = Number.isFinite(minPb)
        ? 'Best payback ' + fmtPayback(minPb) + ' exceeds ' + maxPayback + ' h cap'
        : 'No profitable courier upgrade right now';
      return { action: null, note: msg, tracks, haveFuel, reserveFuel: needKeep };
    }

    const best = eligible[0];
    if (reservesBusy) {
      return { action: null, note: 'Waiting: another module holds a reserve lock', tracks, haveFuel, reserveFuel: needKeep };
    }
    if (haveFuel < best.fuelCost + needKeep) {
      return {
        action: null,
        note: 'Needs ' + best.fuelCost + ' Fuel (+ ' + needKeep + ' reserve) in Heartland; have ' + haveFuel,
        tracks, haveFuel, reserveFuel: needKeep,
      };
    }

    return {
      action: {
        track: best.track,
        level: best.level,
        fuelCost: best.fuelCost,
        gainCph: best.gainCph,
        paybackHours: best.paybackHours,
        msg: { type: 'UpgradeCourier', track: best.track },
      },
      note: 'Next: ' + best.track + ' lv ' + best.level + ' → ' + (best.level + 1) + ' (' + best.fuelCost + ' Fuel, payback ' + fmtPayback(best.paybackHours) + ')',
      tracks, haveFuel, reserveFuel: needKeep,
    };
  }

  let unloaded = false, busy = false, loopTimer = null, fails = 0, retryAt = 0, previewAt = 0, previewForce = true, uiRev = 1;
  const info = { note: 'Off', tracks: [], haveFuel: 0, reserveFuel: conf.reserveFuel, next: null };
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
      info.tracks = p.tracks;
      info.haveFuel = p.haveFuel;
      info.reserveFuel = p.reserveFuel;
      info.next = p.action;
      if (!conf.on) { info.note = p.note; return; }
      if (!p.action) { info.note = p.note; return; }
      if (now < retryAt) { info.note = 'Retrying in ' + Math.ceil((retryAt - now) / 1000) + ' s'; return; }
      if (!r.wsOpen) { info.note = 'Waiting for the game connection'; return; }

      const a = p.action;
      const d0 = core.markSend(r.mutTick);
      r.ws.send(JSON.stringify(a.msg));
      let ok = null;
      try {
        ok = await core.waitConfirm({
          read, d0, timeoutMs: cfg.confirmMs,
          pred: (x) => (Number(x.st?.courier_levels?.[a.track]) || 0) > a.level,
          closed: () => { throw new Error('socket closed'); },
        });
      } catch { ok = null; }
      if (ok) {
        fails = 0; retryAt = 0;
        const msg = 'upgraded courier ' + a.track + ' to lv ' + (a.level + 1) + ' (' + a.fuelCost + ' Fuel, +' + usd(a.gainCph) + '/h, payback ' + fmtPayback(a.paybackHours) + ')';
        note('action', msg);
        info.note = msg;
      } else if (core.link().state === 'open') {
        fails++;
        retryAt = now + Math.min(60000, cfg.backoffMs * 2 ** fails);
        note('fail', 'not confirmed: upgrade ' + a.track + ' (' + fails + '/' + MAX_FAILS + ')');
        if (fails >= MAX_FAILS) {
          fails = 0; retryAt = now + 600000;
          note('fail', 'the server did not apply ' + MAX_FAILS + ' upgrades in a row; trying again in 10 min');
        }
        info.note = 'Upgrade not confirmed (' + fails + '/' + MAX_FAILS + ')';
      }
    } catch (e) { console.error('[autoCourier]', e); }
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
    conf.on = on; save();
    fails = 0; retryAt = 0; previewForce = true; uiRev++;
    note('info', 'Auto courier ' + (on ? 'on' : 'off'));
    ensureLoop();
    if (on) step(); else render();
    return on;
  }
  function setMaxPayback(hrs) {
    const v = Math.max(1, Math.min(720, Number(hrs) || 24));
    conf.maxPaybackHours = v; save(); previewForce = true; uiRev++; render();
    return v;
  }
  const status = () => (conf.on ? 'on' : 'off') + ': ' + (info.note || 'ready');

  const CSS = '.ac-box{margin:0 0 12px;padding:10px 12px;border:1px solid var(--border,rgba(255,255,255,.12));border-radius:8px;background:var(--surface-2,rgba(255,255,255,.03));font-size:12px;line-height:1.45}' +
    '.ac-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.ac-val{color:var(--ink-2,#b6b6ba);font-variant-numeric:tabular-nums}' +
    '.ac-sw{display:inline-flex;align-items:center;gap:6px;cursor:pointer;user-select:none;font-weight:600}.ac-sw input{position:absolute;opacity:0;width:0;height:0}' +
    '.ac-track{width:26px;height:14px;border-radius:7px;background:var(--surface-3,#27272a);border:1px solid var(--border,rgba(255,255,255,.18));position:relative;transition:background .15s}' +
    '.ac-track::after{content:"";position:absolute;top:1px;left:1px;width:10px;height:10px;border-radius:50%;background:var(--ink-2,#b6b6ba);transition:transform .15s}' +
    '.ac-sw input:checked+.ac-track{background:var(--status-good,#22b573);border-color:transparent}.ac-sw input:checked+.ac-track::after{transform:translateX(12px);background:#fff}' +
    '.ac-sw input:focus-visible+.ac-track{outline:2px solid var(--accent,#5b8def);outline-offset:2px}' +
    '.ac-cap{display:inline-flex;align-items:center;gap:4px;color:var(--ink-2,#b6b6ba)}' +
    '.ac-cap input{width:48px;padding:2px 5px;border-radius:4px;border:1px solid var(--border,rgba(255,255,255,.18));background:var(--surface-1,#18181b);color:inherit;font:inherit;font-variant-numeric:tabular-nums}' +
    '.ac-list{margin:6px 0 0;padding-left:18px}.ac-muted{color:var(--muted,#808086)}' +
    '@media (prefers-reduced-motion:reduce){.ac-track,.ac-track::after{transition:none}}';
  let styleEl = null, domOff = null, box = null, mounted = false, lastUiRev = -1;
  const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  function dispatchPanel() {
    for (const hd of document.querySelectorAll('section.panel > .panel-head')) {
      const title = hd.querySelector(':scope > h2')?.textContent.trim();
      if ((title === 'Upgrades' && hd.parentElement.querySelector('.upgrade-list')) || title === 'Dispatch Office') return hd.parentElement;
    }
    return null;
  }
  function inject() {
    if (!HAS_DOM || unloaded || !mounted || core.ui.isHidden?.()) return;
    const panel = box?.isConnected ? box.parentElement : dispatchPanel();
    if (!panel) { box?.remove(); return; }
    const head = panel.querySelector(':scope > .panel-head');
    if (!box) {
      const input = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Auto courier', onchange: (e) => set(e.target.checked) });
      const maxIn = h('input', { type: 'number', min: 1, max: 720, step: 1, 'aria-label': 'Max payback hours', 'data-ac': 'maxpb', onchange: (e) => setMaxPayback(e.target.value) });
      box = h('div', { class: 'ac-box', 'data-ac': 'box' },
        h('div', { class: 'ac-head' },
          h('label', { class: 'ac-sw', title: 'Automatically upgrade Courier capacity and turnaround when payback beats the threshold' }, input, h('span', { class: 'ac-track' }), h('span', {}, 'Auto courier')),
          h('label', { class: 'ac-cap', title: 'Maximum payback time (hours) before buying a Fuel courier upgrade' }, h('span', {}, 'Max payback'), maxIn, h('span', {}, 'h')),
          h('span', { class: 'ac-val', 'data-ac': 'val' })),
        h('div', { class: 'ac-muted', 'data-ac': 'note', 'aria-live': 'polite' }),
        h('ul', { class: 'ac-list', 'data-ac': 'tracks' }),
        h('ul', { class: 'ac-list am-muted ac-muted', 'data-ac': 'log' }));
      lastUiRev = -1;
    }
    if (box.previousElementSibling !== head) { head.after(box); previewForce = true; lastUiRev = -1; }
    const now = Date.now();
    if (!conf.on && (previewForce || now - previewAt >= 2000)) {
      const r = read();
      if (r) {
        previewAt = now; previewForce = false;
        const p = plan(r.st, r.catalog);
        info.tracks = p.tracks; info.haveFuel = p.haveFuel; info.reserveFuel = p.reserveFuel; info.next = p.action; info.note = p.note;
        uiRev++;
      }
    }
    if (uiRev === lastUiRev) return;
    lastUiRev = uiRev;
    const sw = box.querySelector('input[role="switch"]');
    if (sw.checked !== conf.on) sw.checked = conf.on;
    const pb = box.querySelector('[data-ac="maxpb"]'), pbs = String(conf.maxPaybackHours);
    if (document.activeElement !== pb && pb.value !== pbs) pb.value = pbs;
    setText(box.querySelector('[data-ac="val"]'), 'Fuel ' + info.haveFuel.toLocaleString() + ' (keep ' + info.reserveFuel + ')');
    const nt = box.querySelector('[data-ac="note"]'), ntTxt = info.note || '';
    setText(nt, ntTxt); if (nt.hidden !== !ntTxt) nt.hidden = !ntTxt;
    box.querySelector('[data-ac="tracks"]').replaceChildren(...info.tracks.map((t) => h('li', {},
      t.track + ' lv ' + t.level + '/' + MAX_LV + (t.maxed ? ' (maxed)' : ' · next ' + t.fuelCost + ' Fuel · +' + usd(t.gainCph) + '/h · payback ' + fmtPayback(t.paybackHours)))));
    box.querySelector('[data-ac="log"]').replaceChildren(...log.slice(-6).map((l) => h('li', {}, l)));
  }
  const render = () => { if (mounted && !unloaded) { previewForce = true; inject(); } };
  function mountUi() {
    mounted = true;
    styleEl = h('style', { id: 'ac-style' }, CSS);
    document.head.append(styleEl);
    domOff = core.ui.onDom(inject);
    inject();
  }

  {
    const o = core.settings(KEY).load();
    if (typeof o?.on === 'boolean') conf.on = o.on;
    if (Number.isFinite(o?.maxPaybackHours)) conf.maxPaybackHours = Math.max(1, Math.min(720, o.maxPaybackHours));
    if (Number.isFinite(o?.reserveFuel)) conf.reserveFuel = Math.max(0, o.reserveFuel);
  }
  W.autoCourier = {
    set, stop: () => set(false), setMaxPayback, status, cfg, conf,
    get running() { return conf.on; },
    plan: (opts) => { const r = read(true); return r ? plan(r.st, r.catalog, opts) : null; },
    exportCfg: () => ({ on: conf.on, maxPaybackHours: conf.maxPaybackHours, reserveFuel: conf.reserveFuel }),
    importCfg(o) {
      const applied = [], skipped = [];
      if (typeof o?.on === 'boolean') { set(o.on); applied.push('on'); } else skipped.push('on');
      if (Number.isFinite(o?.maxPaybackHours)) { setMaxPayback(o.maxPaybackHours); applied.push('maxPaybackHours'); }
      if (Number.isFinite(o?.reserveFuel)) { conf.reserveFuel = Math.max(0, o.reserveFuel); save(); applied.push('reserveFuel'); }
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
  return W.autoCourier;
}
