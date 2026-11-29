// ---- AUTO SHIP JOBS & DECISION LOGIC ---------------------------------------
export const MAX_FAILS = 5;

export function createAutoSellJobs({ core, store, getRenderAll, onMoveJob }) {
  const { regionName } = core;
  const cfg = { cycleMs: 1000, confirmMs: 10000, jitterMs: 450, backoffMs: 5000, bidWaitMs: 24 * 3600 * 1000, switchFloorPct: 90 };
  const usd = (c) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const num = core.ui.num;
  const profitTxt = (c) => (c < 0 ? '−' : '') + usd(Math.abs(c));
  const toInt = core.toInt;
  const KEY = 'autoSell.v1';
  const TAG = 'AS';
  const sleep = core.sleep;

  let catRef = null, itemMap = null;
  function itemOf(catalog, id) {
    if (catalog !== catRef) { catRef = catalog; itemMap = new Map((catalog?.items ?? []).map((i) => [i.id, i])); }
    return itemMap.get(id);
  }
  const loadOf = (it, st) => Math.floor((core.courierCU?.(st) ?? 10000) / Math.max(1, it?.cargo_weight || 1));
  const runValue = (d, job, r) => (d.price / d.amount) * Math.min(loadOf(itemOf(r.catalog, d.item), r.st), d.amount, job.left ?? Infinity);

  let recRef = null, costMap = null;
  function unitCost(catalog, id) {
    catalog = catalog ?? recRef;
    if (!catalog) return 0;
    if (catalog !== recRef) { recRef = catalog; costMap = new Map(); }
    if (costMap.has(id)) return costMap.get(id);
    const base = (i) => itemOf(catalog, i)?.base_value ?? 0;
    let best = null;
    for (const rc of catalog.recipes ?? []) {
      const out = (rc.outputs ?? []).find((o) => o.item === id);
      if (!out || !(out.amount > 0)) continue;
      const inCost = (rc.inputs ?? []).reduce((s, x) => s + x.amount * base(x.item), 0);
      const outValue = (rc.outputs ?? []).reduce((s, o) => s + o.amount * base(o.item), 0);
      const c = outValue > 0 ? inCost * base(id) / outValue : inCost / out.amount;
      if (best == null || c < best) best = c;
    }
    costMap.set(id, best ?? 0);
    return best ?? 0;
  }

  const jobs = new Map();
  const state = { unloaded: false };
  let loopOn = false, wake = null;
  class ConnError extends Error { }
  const nameOf = (r, id) => itemOf(r?.catalog, id)?.name ?? 'item ' + id;

  function clean(j) {
    if (!j || !Number.isFinite(+j.deal) || !Number.isFinite(+j.item)) return null;
    return {
      deal: +j.deal, item: +j.item, region: toInt(j.region, 0, 99, 0), unit: Math.max(0, Number(j.unit) || 0),
      unit0: Math.max(0, Number(j.unit0 ?? j.unit) || 0),
      left: j.left == null ? null : toInt(j.left, 1, 1e9, null), sold: toInt(j.sold, 0, 1e12, 0), keep: toInt(j.keep, 0, 1e12, 0),
      fullLoads: !!j.fullLoads, expiresAt: Number.isFinite(+j.expiresAt) ? +j.expiresAt : 0,
      revenue: toInt(j.revenue, 0, 1e15, 0), cogs: toInt(j.cogs, 0, 1e15, 0), lot: toInt(j.lot, 0, 1e12, 0),
      from: Number.isFinite(j.from) ? j.from : null, waitSince: toInt(j.waitSince, 0, 1e15, 0),
      fails: 0, retryAt: 0, status: 'Starting', tone: '', last: 0,
    };
  }
  function save() {
    try { store?.setItem(KEY, JSON.stringify({ jobs: [...jobs.values()].map(({ deal, item, region, unit, unit0, left, sold, revenue, cogs, lot, keep, fullLoads, expiresAt, from, waitSince }) => ({ deal, item, region, unit, unit0, left, sold, revenue, cogs, lot, keep, fullLoads, expiresAt, from, waitSince })) })); } catch { }
  }
  function restore() {
    try {
      const o = JSON.parse(store?.getItem(KEY) || 'null');
      for (const j of Array.isArray(o?.jobs) ? o.jobs : []) { const c = clean(j); if (c && jobs.size < 50) jobs.set(c.deal, c); }
    } catch { }
  }

  function read(fresh = false) {
    const { ws, st, catalog, deals } = core.walk(fresh);
    if (!st || !catalog) return null;
    core.seeTick(st.ssi?.last_user_mutation_tick);
    return { st, catalog, deals, ws, wsOpen: ws?.readyState === 1, tick: core.nowTick(), shipId: st.next_shipment_id ?? 0, mutTick: st.ssi?.last_user_mutation_tick ?? 0 };
  }

  const profitOf = (job) => job.revenue - job.cogs;
  function estProfitOf(job, r) {
    const togo = Math.min(job.left ?? Infinity, job.lot || (job.left ?? 0));
    return Math.round(profitOf(job) + (job.unit - unitCost(r?.catalog, job.item)) * togo);
  }

  function decide(job, r) {
    if (job.left != null && job.left < 1) return { kind: 'end', why: 'target reached' };
    const tick = r.tick || 0;
    const floor = Math.max(unitCost(r.catalog, job.item), (job.unit0 ?? job.unit ?? 0) * cfg.switchFloorPct / 100), name = nameOf(r, job.item);
    const noBid = (why) => job.waitSince && r.now != null && r.now - job.waitSince >= cfg.bidWaitMs
      ? { kind: 'end', why: 'no ' + name + ' bid at ≥ ' + usd(floor) + ' for 24 h' }
      : { kind: 'wait', why, tone: 'muted', noBid: true };
    if (!Array.isArray(r.deals)) {
      if (tick && job.expiresAt && tick > job.expiresAt + 4) return noBid('bid expired: open the Market page so it can pick another bid');
      return { kind: 'wait', why: 'Market board not loaded (open the Market page once)' };
    }
    const deal = r.deals.find((d) => d.id === job.deal);
    if (!deal || deal.side !== 'Sell') {
      let best = null;
      for (const d of r.deals) {
        if (d.side !== 'Sell' || d.item !== job.item || d.region !== job.region || r.taken?.has(d.id) || r.st.standing_fills?.[d.id]) continue;
        if (!(d.amount > 0) || (tick && d.expires_at && d.expires_at <= tick) || d.price / d.amount < floor) continue;
        const v = runValue(d, job, r), bv = best && runValue(best, job, r);
        if (!best || v > bv || (v === bv && d.price / d.amount > best.price / best.amount)) best = d;
      }
      return best ? { kind: 'switch', deal: best } : noBid('waiting for a ' + name + ' bid at ≥ ' + usd(floor) + ' in ' + regionName(job.region));
    }
    if (r.st.standing_fills?.[job.deal]) return { kind: 'wait', why: "the game's own auto-ship is running on this bid" };
    const it = itemOf(r.catalog, deal.item);
    const load = loadOf(it, r.st);
    const stock = r.st.stock?.[deal.region]?.[deal.item] ?? 0;
    const keep = Math.max(job.keep, deal.region === 0 ? Number(r.reserved?.[deal.item]) || 0 : 0);
    const spare = Math.floor(stock - keep);
    const want = Math.min(load, job.left ?? Infinity, deal.amount);
    const n = Math.min(want, spare);
    if (n < 1) return { kind: 'wait', why: 'waiting for ' + (it?.name ?? 'stock') + (keep ? ' above ' + num(keep) + (keep > job.keep ? ' (reserved)' : '') : '') + ' in stock', tone: 'muted' };
    if (job.fullLoads && n < want) return { kind: 'wait', why: 'waiting for a full load (' + num(n) + ' of ' + num(want) + ')', tone: 'muted' };
    const ready = r.st.courier_ready_at ?? 0;
    if (tick && tick < ready) return { kind: 'wait', why: 'courier ready in ' + Math.max(1, Math.ceil((ready - tick) / 2)) + ' s', tone: 'good' };
    if (r.now != null && r.now < job.retryAt) return { kind: 'wait', why: 'retrying in ' + Math.ceil((job.retryAt - r.now) / 1000) + ' s', tone: 'warn' };
    return { kind: 'send', n, deal };
  }

  function endJob(job, why, kind = 'info') {
    if (!jobs.delete(job.deal)) return;
    save();
    const name = nameOf(read(), job.item);
    core.ledger.add(TAG, kind, 'auto ship ' + name + ' ended: ' + why + ' (' + num(job.sold) + ' sold)' + (job.sold ? ', profit ' + profitTxt(profitOf(job)) : ''));
    core.toast('Auto ship ' + name + ' ended: ' + why, kind === 'fail' ? 'error' : 'info');
    getRenderAll()();
  }

  function moveJob(job, d, r) {
    const old = job.deal, oldUnit = job.unit, name = nameOf(r, job.item);
    jobs.delete(old);
    Object.assign(job, { from: old, deal: d.id, unit: d.price / d.amount, lot: d.amount, expiresAt: d.expires_at, region: d.region, fails: 0, retryAt: 0, waitSince: 0 });
    jobs.set(d.id, job);
    save();
    core.ledger.add(TAG, 'info', 'auto ship ' + name + ' moved: bid #' + old + ' @ ' + usd(oldUnit) + ' → #' + d.id + ' @ ' + usd(job.unit));
    core.toast('Auto ship ' + name + ': moved to a bid at ' + usd(job.unit), 'info');
    onMoveJob(old, d.id);
    getRenderAll()();
  }

  async function send(job, d, n) {
    const r = read(true);
    if (!r) throw new ConnError('game state not found');
    if (!r.wsOpen) throw new ConnError('socket not open');
    const id0 = r.shipId;
    const d0 = core.markSend(r.mutTick);
    const unit = d.price / d.amount;
    r.ws.send(JSON.stringify({ type: 'FillDeal', deal: d.id, amount: n >= d.amount ? null : n, hire: null, region: d.region, courier: true }));
    const ok = await core.waitConfirm({
      read, d0, timeoutMs: cfg.confirmMs,
      pred: (x) => x.shipId > id0,
      closed: () => { throw new ConnError('socket closed while waiting'); },
    });
    if (!ok) {
      const after = read();
      if (after && after.st.courier_ready_at > after.tick) { job.status = 'courier was taken: waiting'; job.tone = 'muted'; return false; }
      if (core.link().state !== 'open') { job.status = 'waiting for the game connection'; job.tone = 'muted'; return false; }
      job.fails++;
      job.retryAt = Date.now() + Math.min(60000, cfg.backoffMs * 2 ** job.fails);
      core.ledger.add(TAG, 'fail', 'not confirmed: sell ' + num(n) + ' ' + nameOf(r, job.item) + ' (' + job.fails + '/' + MAX_FAILS + ')');
      if (job.fails >= MAX_FAILS) { job.fails = 0; job.retryAt = Date.now() + 600000; core.ledger.add(TAG, 'fail', 'the server did not apply ' + MAX_FAILS + ' sends in a row: this job retries every 10 min'); }
      return false;
    }
    job.fails = 0; job.retryAt = 0; job.last = Date.now();
    job.sold += n;
    if (job.left != null) job.left -= n;
    job.lot = Math.max(0, job.lot - n);
    const cost = unitCost(r.catalog, job.item) * n;
    job.revenue += Math.round(unit * n); job.cogs += Math.round(cost);
    save();
    core.ledger.add(TAG, 'action', 'auto ship ' + num(n) + ' ' + nameOf(r, job.item) + ' @ ' + usd(unit) + ' = ' + usd(unit * n) + (cost ? ', profit ' + profitTxt(unit * n - cost) : ''), { dMoney: Math.round(unit * n / 100) });
    return true;
  }

  function jobOrder(runs) {
    const top = Math.max(0, ...runs.map(([, v]) => v)), band = (v) => top > 0 && v >= top * 0.9;
    return runs.sort((a, z) => Number(band(z[1])) - Number(band(a[1])) || (band(a[1]) ? a[0].last - z[0].last : z[1] - a[1]) || a[0].last - z[0].last).map(([j]) => j);
  }

  async function cycle() {
    const r = read();
    if (!r) { for (const j of jobs.values()) { j.status = 'Waiting for the game'; j.tone = 'muted'; } return; }
    r.now = Date.now();
    r.reserved = core.reserves?.merged?.()?.items ?? {};
    const runOf = (j) => {
      const d = Array.isArray(r.deals) ? r.deals.find((x) => x.id === j.deal) : null;
      return d?.side === 'Sell' && d.amount > 0 ? runValue(d, j, r) : 0;
    };
    const order = jobOrder([...jobs.values()].map((j) => [j, runOf(j)]));
    let sent = false, wantedCourier = false;
    for (const job of order) {
      if (state.unloaded || !jobs.has(job.deal)) continue;
      const live = Array.isArray(r.deals) ? r.deals.find((d) => d.id === job.deal) : null;
      if (live?.side === 'Sell') job.lot = live.amount;
      r.taken = new Set([...jobs.keys()].filter((id) => id !== job.deal));
      const v = decide(job, r);
      const was = job.waitSince;
      job.waitSince = v.noBid ? (job.waitSince || r.now) : 0;
      if (!was !== !job.waitSince) save();
      if (v.kind === 'switch') { moveJob(job, v.deal, r); continue; }
      if (v.kind === 'end') { endJob(job, v.why); continue; }
      if (v.kind === 'wait') { job.status = v.why.charAt(0).toUpperCase() + v.why.slice(1); job.tone = v.tone || 'muted'; continue; }
      wantedCourier = true;
      if (sent) { job.status = 'Waiting for the courier'; job.tone = 'good'; continue; }
      const release = core.courier?.tryAcquire ? core.courier.tryAcquire('autoSell') : () => {};
      if (!release) { job.status = 'Waiting for the courier'; job.tone = 'good'; continue; }
      let ok = false;
      try {
        if (cfg.jitterMs) await sleep(150 + Math.random() * cfg.jitterMs);
        if (state.unloaded || !jobs.has(job.deal)) continue;
        job.status = 'Shipping'; job.tone = 'good';
        getRenderAll()();
        ok = await send(job, v.deal, v.n);
      } finally { release(!!ok); }
      sent = true;
      const x = read(true);
      if (x) { r.st = x.st; r.tick = x.tick; r.deals = x.deals ?? r.deals; }
    }
    if (!wantedCourier) core.courier?.clearWaiting?.('autoSell');
  }

  async function loop() {
    if (loopOn) return;
    loopOn = true;
    try {
      while (!state.unloaded && jobs.size) {
        try { await cycle(); }
        catch (e) {
          if (!(e instanceof ConnError)) console.error('[autoSell]', e);
          for (const j of jobs.values()) { j.status = 'Connection lost: ' + (e.message || e); j.tone = 'warn'; }
          getRenderAll()();
          await sleep(5000);
        }
        getRenderAll()();
        await new Promise((res) => { wake = res; core.sleepWake(cfg.cycleMs).then(res); });
        wake = null;
      }
    } finally { loopOn = false; getRenderAll()(); }
  }

  /** @param {{ deal?: any, total?: number | null, keep?: number, fullLoads?: boolean }} [opts] */
  function start({ deal, total = null, keep = 0, fullLoads = false } = {}) {
    const r = read();
    const d = Array.isArray(r?.deals) ? r.deals.find((x) => x.id === +deal) : null;
    const prev = jobs.get(+deal);
    if (!d && !prev) throw new Error('bid ' + deal + ' not found (open the Market page)');
    const base = prev ?? clean({ deal: d.id, item: d.item, region: d.region, unit: d.price / d.amount, expiresAt: d.expires_at });
    if (!base) throw new Error('bad bid');
    if (d && d.side !== 'Sell') throw new Error('bid ' + deal + ' is an ask: auto ship sells into bids only');
    if (d) base.lot = d.amount;
    base.left = total == null ? null : toInt(total, 1, 1e9, null);
    base.keep = toInt(keep, 0, 1e12, 0);
    base.fullLoads = !!fullLoads;
    base.fails = 0; base.retryAt = 0;
    jobs.set(base.deal, base);
    save();
    core.ledger.add(TAG, 'info', (prev ? 'updated' : 'started') + ' auto ship ' + nameOf(r, base.item) + ' @ ' + usd(base.unit) + (base.left == null ? ', until stopped' : ', ' + num(base.left) + ' to sell') + (base.keep ? ', keeping ' + num(base.keep) : ''));
    loop();
    getRenderAll()();
    return base.deal;
  }
  function stop(deal) {
    const list = deal == null ? [...jobs.values()] : [jobs.get(+deal)].filter(Boolean);
    for (const j of list) endJob(j, 'stopped');
    return list.length;
  }
  const publicJob = (j, r) => ({
    deal: j.deal, from: j.from ?? null, item: j.item, region: j.region, unit: j.unit, unit0: j.unit0, left: j.left, sold: j.sold, keep: j.keep, fullLoads: j.fullLoads, status: j.status,
    revenue: j.revenue, cost: j.cogs, profit: profitOf(j), estProfit: estProfitOf(j, r),
  });
  const listJobs = () => { const r = read(); return [...jobs.values()].map((j) => publicJob(j, r)); };
  const status = () => listJobs().map((j) => nameOf(read(), j.item) + ' #' + j.deal + ': ' + num(j.sold) + ' sold, ' + (j.left == null ? 'until stopped' : num(j.left) + ' left') + ', profit ' + profitTxt(j.profit) + ' (est. ' + profitTxt(j.estProfit) + ') - ' + j.status).join('\n') || 'no jobs';
  const items = () => [...new Set([...jobs.values()].map((j) => j.item))];

  return {
    cfg, jobs, state, usd, num, profitTxt, itemOf, nameOf, loadOf, unitCost, profitOf, estProfitOf,
    read, decide, jobOrder, start, stop, listJobs, status, items, restore, loop,
    wakeUp: () => wake?.(),
  };
}
