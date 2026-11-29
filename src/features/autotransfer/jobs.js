// ---- AUTO TRANSFER JOBS & DECISION LOGIC -----------------------------------
export const MAX_FAILS = 5;

export function createAutoTransferJobs({ core, getRenderAll }) {
  const { regionName, toInt } = core;
  const num = core.ui.num;
  const sleep = core.sleep;
  const KEY = 'autoTransfer.v1';
  const TAG = 'AT';
  const cfg = { cycleMs: 1000, confirmMs: 10000, jitterMs: 450, backoffMs: 5000 };
  const conf = { priorityMode: 'plan' };
  const state = { unloaded: false };

  let catRef = null, itemMap = null;
  function itemOf(catalog, id) {
    if (catalog !== catRef) { catRef = catalog; itemMap = new Map((catalog?.items ?? []).map((i) => [i.id, i])); }
    return itemMap.get(id);
  }
  const nameOf = (r, id) => itemOf(r?.catalog, id)?.name ?? 'item ' + id;
  const loadOf = (it, st) => Math.floor((core.courierCU?.(st) ?? 10000) / Math.max(1, it?.cargo_weight || 1));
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

  const jobs = new Map();
  let loopOn = false, wake = null;
  class ConnError extends Error { }

  function clean(j) {
    if (!j || !Number.isFinite(+j.item)) return null;
    const from = toInt(j.from, 0, 3, -1);
    const to = toInt(j.to, 0, 3, -1);
    const item = toInt(j.item, 0, 1e9, -1);
    if (from < 0 || to < 0 || item < 0 || from === to) return null;
    const minDest = toInt(j.minDest, 1, 1e12, 1);
    const targetDest = Math.max(minDest, toInt(j.targetDest ?? minDest, 1, 1e12, minDest));
    const reserve = toInt(j.reserve, 0, 1e12, 0);
    const priority = j.priority == null || j.priority === '' ? null : toInt(j.priority, -1e6, 1e6, null);
    const paused = !!j.paused;
    return {
      from, to, item, minDest, targetDest, reserve,
      fullLoads: !!j.fullLoads,
      priority,
      paused,
      moved: toInt(j.moved, 0, 1e15, 0),
      last: toInt(j.last, 0, 1e15, 0),
      fails: 0, retryAt: 0,
      status: paused ? 'Paused' : 'Starting',
      tone: paused ? 'muted' : '',
    };
  }

  const serializable = (j) => ({
    from: j.from, to: j.to, item: j.item, minDest: j.minDest, targetDest: j.targetDest,
    reserve: j.reserve, fullLoads: j.fullLoads, priority: j.priority, paused: j.paused,
    moved: j.moved, last: j.last,
  });

  function save() {
    core.settings(KEY).save({
      priorityMode: conf.priorityMode,
      jobs: [...jobs.values()].map(serializable),
    });
  }

  function validPriorityMode(mode) {
    if (mode === 'plan') return 'plan';
    const presets = core.courier?.PRIORITY_PRESETS ?? {};
    return mode && presets[mode] ? mode : 'plan';
  }

  function restore() {
    const o = core.settings(KEY).load();
    if (!o) return;
    conf.priorityMode = validPriorityMode(o.priorityMode);
    for (const j of Array.isArray(o.jobs) ? o.jobs : []) {
      const c = clean(j);
      if (c && jobs.size < 100) jobs.set(keyOf(c.from, c.to, c.item), c);
    }
  }

  function read(fresh = false) {
    const { ws, st, catalog } = core.walk(fresh);
    if (!st || !catalog) return null;
    core.seeTick(st.ssi?.last_user_mutation_tick);
    return {
      st, catalog, ws,
      wsOpen: ws?.readyState === 1,
      tick: core.nowTick(),
      shipId: st.next_shipment_id ?? 0,
      mutTick: st.ssi?.last_user_mutation_tick ?? 0,
    };
  }

  function activeRules(override) {
    const spec = override !== undefined
      ? override
      : (conf.priorityMode === 'plan' ? core.plans?.current?.()?.transfers?.priority : conf.priorityMode);
    return core.courier?.resolveRules ? core.courier.resolveRules(spec) : [];
  }

  function decide(job, r) {
    if (job.paused) return { kind: 'wait', why: 'paused', tone: 'muted' };
    if (job.from === job.to) return { kind: 'wait', why: 'source and destination are the same region', tone: 'warn' };
    if (!regionOpen(r.st, job.from)) return { kind: 'wait', why: regionName(job.from) + ' charter not unlocked', tone: 'muted' };
    if (!regionOpen(r.st, job.to)) return { kind: 'wait', why: regionName(job.to) + ' charter not unlocked', tone: 'muted' };

    const destStock = stockOf(r.st, job.to, job.item);
    const inFlight = inFlightTo(r.st, job.to, job.item);
    const destEff = destStock + inFlight;
    if (destEff >= job.minDest) {
      return {
        kind: 'wait',
        why: regionName(job.to) + ' at ' + num(destStock) + (inFlight ? ' (+' + num(inFlight) + ' in transit)' : '') + ' ≥ ' + num(job.minDest),
        tone: 'muted', destStock, inFlight, destEff,
      };
    }

    const target = Math.max(job.targetDest || job.minDest, job.minDest);
    const need = Math.max(1, Math.ceil(target - destEff));
    const srcStock = stockOf(r.st, job.from, job.item);
    const resKeep = job.from === 0 ? (Number(r.reserved?.[job.item]) || 0) : 0;
    const keep = Math.max(job.reserve, resKeep);
    const spare = Math.floor(srcStock - keep);
    const it = itemOf(r.catalog, job.item);
    const load = loadOf(it, r.st);
    const want = Math.min(load, need);
    const n = Math.min(want, spare);

    if (n < 1) {
      return {
        kind: 'wait',
        why: 'waiting for ' + nameOf(r, job.item) + ' in ' + regionName(job.from) + (keep ? ' above ' + num(keep) + (keep > job.reserve ? ' (reserved)' : '') : ''),
        tone: 'muted', destStock, inFlight, destEff, load,
      };
    }
    if (job.fullLoads && n < want) {
      return {
        kind: 'wait',
        why: 'waiting for a full load (' + num(n) + ' of ' + num(want) + ')',
        tone: 'muted', destStock, inFlight, destEff, load,
      };
    }
    const ready = r.st.courier_ready_at ?? 0;
    if (r.tick && r.tick < ready) {
      return {
        kind: 'wait',
        why: 'courier ready in ' + Math.max(1, Math.ceil((ready - r.tick) / 2)) + ' s',
        tone: 'good', destStock, inFlight, destEff, load,
      };
    }
    if (r.now != null && r.now < job.retryAt) {
      return {
        kind: 'wait',
        why: 'retrying in ' + Math.ceil((job.retryAt - r.now) / 1000) + ' s',
        tone: 'warn', destStock, inFlight, destEff, load,
      };
    }
    return { kind: 'send', n, destStock, inFlight, destEff, need, load };
  }

  function rankCandidates(entries, catalog, rulesOverride) {
    const rules = activeRules(rulesOverride);
    return core.courier?.rankJobs ? core.courier.rankJobs(entries, rules, { catalog }) : entries;
  }

  async function send(job, n) {
    const r = read(true);
    if (!r) throw new ConnError('game state not found');
    if (!r.wsOpen) throw new ConnError('socket not open');
    const id0 = r.shipId, src0 = stockOf(r.st, job.from, job.item);
    const d0 = core.markSend(r.mutTick);
    r.ws.send(JSON.stringify({ type: 'TransferStock', from: job.from, to: job.to, item: job.item, amount: n, courier: true }));
    const ok = await core.waitConfirm({
      read, d0, timeoutMs: cfg.confirmMs,
      pred: (x) => x.shipId > id0 || stockOf(x.st, job.from, job.item) < src0,
      closed: () => { throw new ConnError('socket closed while waiting'); },
    });
    if (!ok) {
      const after = read();
      if (after && after.st.courier_ready_at > after.tick) { job.status = 'Courier was taken: waiting'; job.tone = 'muted'; return false; }
      if (core.link().state !== 'open') { job.status = 'Waiting for the game connection'; job.tone = 'muted'; return false; }
      job.fails++;
      job.retryAt = Date.now() + Math.min(60000, cfg.backoffMs * 2 ** job.fails);
      core.ledger.add(TAG, 'fail', 'not confirmed: transfer ' + num(n) + ' ' + nameOf(r, job.item) + ' (' + job.fails + '/' + MAX_FAILS + ')');
      if (job.fails >= MAX_FAILS) {
        job.fails = 0; job.retryAt = Date.now() + 600000;
        core.ledger.add(TAG, 'fail', 'the server did not apply ' + MAX_FAILS + ' transfers in a row: this route retries every 10 min');
      }
      return false;
    }
    job.fails = 0; job.retryAt = 0; job.last = Date.now(); job.moved += n;
    save();
    core.ledger.add(TAG, 'action', 'transferred ' + num(n) + ' ' + nameOf(r, job.item) + ': ' + regionName(job.from) + ' → ' + regionName(job.to));
    return true;
  }

  async function cycle() {
    const r = read();
    if (!r) { for (const j of jobs.values()) { j.status = 'Waiting for the game'; j.tone = 'muted'; } return; }
    r.now = Date.now();
    r.reserved = core.reserves?.merged?.()?.items ?? {};
    const ready = [];
    for (const [key, job] of jobs) {
      if (state.unloaded || !jobs.has(key)) continue;
      const v = decide(job, r);
      if (v.kind === 'wait') {
        job.status = v.why.charAt(0).toUpperCase() + v.why.slice(1);
        job.tone = v.tone || 'muted';
      } else {
        ready.push({ key, job, decision: v, destStock: v.destStock, inFlight: v.inFlight, destEff: v.destEff, load: v.load });
      }
    }
    if (!ready.length) {
      core.courier?.clearWaiting?.('autoTransfer');
      return;
    }
    const ordered = rankCandidates(ready, r.catalog);
    let sent = false;
    for (const entry of ordered) {
      const { key, job, decision } = entry;
      if (state.unloaded || !jobs.has(key)) continue;
      if (sent) { job.status = 'Waiting for the courier'; job.tone = 'good'; continue; }
      const release = core.courier?.tryAcquire ? core.courier.tryAcquire('autoTransfer') : () => {};
      if (!release) { job.status = 'Waiting for the courier'; job.tone = 'good'; continue; }
      let ok = false;
      try {
        if (cfg.jitterMs) await sleep(150 + Math.random() * cfg.jitterMs);
        if (state.unloaded || !jobs.has(key)) continue;
        job.status = 'Transferring ' + num(decision.n);
        job.tone = 'good';
        getRenderAll()();
        ok = await send(job, decision.n);
      } finally { release(!!ok); }
      sent = true;
    }
  }

  const activeCount = () => [...jobs.values()].filter((j) => !j.paused).length;

  async function loop() {
    if (loopOn) return;
    loopOn = true;
    try {
      while (!state.unloaded && activeCount() > 0) {
        try { await cycle(); }
        catch (e) {
          if (!(e instanceof ConnError)) console.error('[autoTransfer]', e);
          for (const j of jobs.values()) { if (!j.paused) { j.status = 'Connection lost: ' + (e.message || e); j.tone = 'warn'; } }
          getRenderAll()();
          await sleep(5000);
        }
        getRenderAll()();
        await new Promise((res) => { wake = res; core.sleepWake(cfg.cycleMs).then(res); });
        wake = null;
      }
      if (!activeCount()) core.courier?.clearWaiting?.('autoTransfer');
    } finally { loopOn = false; getRenderAll()(); }
  }

  function start(opts = {}) {
    const c = clean(opts);
    if (!c) throw new Error('invalid transfer route (check from, to, item)');
    const key = keyOf(c.from, c.to, c.item);
    const prev = jobs.get(key);
    if (prev) {
      Object.assign(prev, {
        minDest: c.minDest, targetDest: c.targetDest, reserve: c.reserve,
        fullLoads: c.fullLoads, priority: c.priority, paused: c.paused,
        fails: 0, retryAt: 0, status: c.paused ? 'Paused' : 'Starting', tone: c.paused ? 'muted' : '',
      });
    } else {
      jobs.set(key, c);
    }
    save();
    core.ledger.add(TAG, 'info', (prev ? 'updated' : 'started') + ' transfer ' + nameOf(read(), c.item) + ': ' + regionName(c.from) + ' → ' + regionName(c.to) + ' (min ' + num(c.minDest) + ', target ' + num(c.targetDest) + ')');
    if (activeCount() > 0) loop();
    wake?.();
    getRenderAll()();
    return key;
  }

  function stop(key) {
    const list = key == null ? [...jobs.keys()] : [String(key)].filter((k) => jobs.has(k));
    for (const k of list) {
      const j = jobs.get(k);
      jobs.delete(k);
      core.ledger.add(TAG, 'info', 'transfer ' + nameOf(read(), j.item) + ' (' + regionName(j.from) + ' → ' + regionName(j.to) + ') stopped (' + num(j.moved) + ' transferred)');
    }
    if (list.length) save();
    if (!activeCount()) core.courier?.clearWaiting?.('autoTransfer');
    wake?.();
    getRenderAll()();
    return list.length;
  }

  function pause(key, paused) {
    const j = jobs.get(String(key));
    if (!j) return false;
    j.paused = paused === undefined ? !j.paused : !!paused;
    j.status = j.paused ? 'Paused' : 'Starting';
    j.tone = 'muted';
    save();
    if (!j.paused) loop(); else if (!activeCount()) core.courier?.clearWaiting?.('autoTransfer');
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
    if (!catalog) throw new Error('catalog not loaded');
    const plan = planId ? core.plans?.get?.(planId) : core.plans?.current?.();
    const templates = plan?.transfers?.routes ?? [];
    const byName = new Map((catalog.items ?? []).map((it) => [String(it.name).toLowerCase(), it]));
    let count = 0;
    for (const tpl of templates) {
      const it = typeof tpl.item === 'number' ? itemOf(catalog, tpl.item) : byName.get(String(tpl.item).toLowerCase());
      if (!it) continue;
      const fromList = tpl.from === 'chartered' ? [1, 2, 3].filter((reg) => regionOpen(st, reg)) : [toInt(tpl.from, 0, 3, 0)];
      const toList = tpl.to === 'chartered' ? [1, 2, 3].filter((reg) => regionOpen(st, reg)) : [toInt(tpl.to, 0, 3, 0)];
      for (const from of fromList) {
        for (const to of toList) {
          if (from === to || !regionOpen(st, from) || !regionOpen(st, to)) continue;
          start({
            from, to, item: it.id,
            minDest: tpl.minDest, targetDest: tpl.targetDest,
            reserve: tpl.reserve ?? 0, fullLoads: !!tpl.fullLoads, priority: tpl.priority ?? null,
          });
          count++;
        }
      }
    }
    return { count, planId: plan?.id ?? null };
  }

  const listJobs = () => [...jobs.entries()].map(([key, j]) => ({ key, ...serializable(j), status: j.status, tone: j.tone }));
  const status = () => listJobs().map((j) => nameOf(read(), j.item) + ' (' + regionName(j.from) + ' → ' + regionName(j.to) + '): ' + num(j.moved) + ' transferred, ' + j.status).join('\n') || 'no routes';

  function exportCfg() {
    return { priorityMode: conf.priorityMode, jobs: [...jobs.values()].map(serializable) };
  }

  function importCfg(o) {
    const applied = [], skipped = [];
    if (!o || typeof o !== 'object') return { applied, skipped: ['not an object'] };
    if ('priorityMode' in o) {
      const m = validPriorityMode(o.priorityMode);
      if (o.priorityMode === 'plan' || core.courier?.PRIORITY_PRESETS?.[o.priorityMode]) {
        conf.priorityMode = m; applied.push('priorityMode');
      } else { skipped.push('priorityMode'); }
    }
    if (Array.isArray(o.jobs)) {
      jobs.clear();
      for (const j of o.jobs) {
        const c = clean(j);
        if (c && jobs.size < 100) jobs.set(keyOf(c.from, c.to, c.item), c);
      }
      applied.push('jobs');
    } else if ('jobs' in o) { skipped.push('jobs'); }
    save();
    if (activeCount() > 0) loop();
    wake?.();
    getRenderAll()();
    return { applied, skipped };
  }

  return {
    cfg, conf, jobs, state, num, itemOf, nameOf, loadOf, stockOf, regionOpen, inFlightTo, keyOf,
    read, activeRules, decide, rankCandidates, start, stop, pause, setPriorityPreset, applyPlanRoutes,
    listJobs, status, activeCount, exportCfg, importCfg, restore, loop,
    wakeUp: () => wake?.(),
  };
}
