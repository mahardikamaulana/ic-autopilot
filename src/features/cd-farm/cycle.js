// ---- CD FARM CYCLES, AUTO PLANNER & RECONCILE ------------------------------
import { ConnError, fmtRate } from './state.js';

export const PACE = {
  thrifty: { mult: 0, minUnits: 4, maxHours: 24 },
  balanced: { mult: 0.25, minUnits: 1, maxHours: 6 },
  fast: { mult: 1, minUnits: 1, maxHours: 1 },
};

const MIN_FLOOR_C = 10000;
const ERR_COOLDOWN_MS = 300000;
const HIST_MS = 30 * 60 * 1000;
const SAMPLE_MS = 5000;
const BOOT_DELAY_MS = 15000;
const IDLE_COOLDOWN_MS = 60000;
const QUARANTINE_MS = 30 * 60 * 1000;
const BREAKER_WAIT_MS = 5 * 60 * 1000;
const WAIT_MEAN = Math.exp(0.55 * 0.55 / 2);

export const unitsText = (units) => units.map((u) => u.n + ' ' + u.name).join(' + ');

export function createCdFarmCycle({ core, W, ctx }) {
  const { cfg, state, isAuto, farmId, bld, unitRefund, netSpend, perCd, region, save, campCost, read, mustRead, readPool, readAuto, sample, rates, etaText } = ctx;
  const fmt = core.ui.fmt;
  const PL = () => core.planner;
  const sleep = core.sleep;
  const hr = () => globalThis.performance?.now?.() ?? Date.now();

  let pacer = null;
  const getPacer = () => (pacer ||= core.pacer({ cmdsPerMin: cfg.cmdsPerMin }));
  const acc = { wait: 0 };
  async function pause(kind) { const w = await getPacer().wait(kind); acc.wait += w.actual; return w; }
  async function jitter() { await getPacer().beforeCommand(); await pause('before'); }

  function send(msg) {
    const r = mustRead(true);
    if (!r.wsOpen) throw new ConnError('socket not open');
    const d = core.markSend(r.mutTick);
    r.ws.send(JSON.stringify(msg));
    return d;
  }

  async function waitConfirm(pred, d0, rd = read, timeoutMs = cfg.timeoutMs) {
    const r = await core.waitConfirm({ read: rd, pred, d0, timeoutMs, closed: () => { throw new ConnError('socket closed while waiting'); } });
    const rtt = r ? core.lastRtt() : null;
    const p = getPacer();
    p.noteConfirm({ ok: !!r, rtt }); p.noteResult(!!r);
    if (rtt != null) core.measure.get('rtt').add(rtt);
    return r;
  }

  async function demolish(n, { count = true } = {}) {
    await jitter();
    const r0 = mustRead(true);
    state.inFlight = { action: 'demolish', amount: n, at: Date.now() }; save(true);
    const d = send({ type: 'DemolishBuilding', building: farmId(), amount: n, region: region() });
    const r1 = await waitConfirm((r) => r.unassignedCamps <= r0.unassignedCamps - n, d);
    if (!r1) throw new Error(`demolish of ${n} not confirmed`);
    if (count) state.stats.refunded += n * unitRefund();
    state.inFlight = null; save(true);
    return r1.money - r0.money;
  }

  async function waitForSocket() {
    const t0 = Date.now();
    while (state.running && Date.now() - t0 < cfg.reconnectMs) {
      const r = read();
      if (r?.wsOpen) { await sleep(2000); return true; }
      await sleep(1000);
    }
    return false;
  }

  let graceMs = 2000;
  let waitMaxMs = 600000;
  let segStart = 0;
  let regimeKey = null, lastDrop = '', cooldownUntil = 0, bootAt = Date.now() + BOOT_DELAY_MS;
  let strikes = 0, recovering = 0, lastDry = '', lastLandLog = 0, dryCycles = 0, waitSince = 0, errStreak = 0;
  const mismatch = {};

  const holding = (b, d) => { const h = (state.stats.holding ||= {}); h[b] = Math.max(0, (h[b] ?? 0) + d); };
  const owedCap = (b, pending = state.inFlight) => (state.stats.holding?.[b] ?? 0) + (pending?.action === 'build' ? (pending.units?.find((u) => u.b === b)?.n ?? 0) : 0);
  const activeQuarantine = () => Object.fromEntries(Object.entries(state.quarantine).filter(([, t]) => t > Date.now()).map(([b]) => [b, true]));

  async function reconcileAuto(pending) {
    const rp = readPool();
    const c = readAuto();
    if (!rp || !c) return;
    const types = new Set([...(state.stats.types ?? []), ...(pending?.units ?? []).map((u) => u.b)]);
    for (const b of types) {
      if ((state.stats.holding?.[b] ?? 0) > 0 && (rp.pool[b] ?? 0) - (state.stats.baseline?.[b] ?? 0) <= 0 && Date.now() - (state.stats.holdAt?.[b] ?? 0) > 120000) {
        state.stats.holding[b] = 0;
        if (state.stats.late) state.stats.late[b] = 0;
      }
      const extra = Math.min((rp.pool[b] ?? 0) - (state.stats.baseline?.[b] ?? 0), owedCap(b, pending));
      if (extra <= 0) continue;
      const base = c.cat.buildings[b];
      const unaccounted = pending?.action === 'build' ? (pending.units.find((u) => u.b === b)?.n ?? 0) : 0;
      if (unaccounted) {
        const n = Math.min(extra, unaccounted);
        const row = (state.stats.byType[b] ||= { built: 0, spent: 0, refunded: 0 });
        const gross = PL().batchCost(base.cost, (c.owned[b] ?? 0) - n, n);
        row.built += n; row.spent += gross / 100; state.stats.spent += gross / 100; state.stats.built += n * PL().cdOf(c.cat, b); state.hist.cum.net += gross;
      }
      const late = Math.min(extra - unaccounted, state.stats.late?.[b] ?? 0);
      if (late > 0) {
        const row = (state.stats.byType[b] ||= { built: 0, spent: 0, refunded: 0 });
        const gross = PL().batchCost(base.cost, (c.owned[b] ?? 0) - late, late);
        row.built += late; row.spent += gross / 100; state.stats.spent += gross / 100; state.stats.built += late * PL().cdOf(c.cat, b); state.hist.cum.net += gross;
        state.stats.late[b] -= late;
      }
      console.log(`[cdFarm] cleanup: demolishing ${extra} leftover ${base.name}`);
      await jitter();
      const d = send({ type: 'DemolishBuilding', building: b, amount: extra, region: region() });
      const r1 = await waitConfirm((r) => (r.pool[b] ?? 0) <= (rp.pool[b] ?? 0) - extra, d, readPool);
      if (!r1) throw new Error(`cleanup demolish of ${extra} ${base.name} not confirmed`);
      const refund = Math.floor(base.cost / 2) * extra;
      state.stats.refunded += refund / 100; state.hist.cum.net -= refund;
      if (state.stats.byType[b]) state.stats.byType[b].refunded += refund / 100;
      holding(b, -extra);
    }
    save();
  }

  async function reconcile() {
    const pending = state.inFlight;
    state.inFlight = null;
    if (isAuto()) return reconcileAuto(pending);
    const r = read();
    if (!r) return;
    const extra = r.unassignedCamps - state.stats.baselinePool;
    if (extra > 0) {
      if (pending?.action === 'build') {
        const n = Math.min(extra, pending.amount);
        state.stats.built += n;
        state.stats.spent += campCost(r.ownedCamps - n, n);
      }
      console.log(`[cdFarm] cleanup: demolishing ${extra} leftover farm ${bld().plural}`);
      await demolish(extra);
    }
    save();
  }

  const stopWith = (reason) => { state.stopReason = reason; return 'stop'; };

  async function cycle() {
    const r0 = read();
    if (!r0) throw new ConnError('game state not found');
    if (r0.cd >= cfg.targetCd) return stopWith(`reached target CD ${fmt(cfg.targetCd)}`);
    if (netSpend() >= cfg.maxSpend) return stopWith(`reached max spend $${fmt(cfg.maxSpend)}`);
    const short = r0.usableAcres === 0 || (cfg.fullBatch && r0.usableAcres < cfg.batch);
    if (short && r0.acresComing > 0) { state.phase = 'waiting: queued demolitions free acres'; return 'wait'; }
    if (r0.usableAcres === 0) return stopWith(`no free acres above the ${cfg.reserveAcres}-acre reserve (${r0.freeAcres} free)`);
    if (cfg.fullBatch && r0.usableAcres < cfg.batch) return stopWith(`need ${cfg.batch} free acres above the ${cfg.reserveAcres}-acre reserve for a full batch, have ${r0.usableAcres}`);
    if (cfg.fullBatch ? r0.nextBatch < cfg.batch : r0.nextBatch === 0) {
      const want = cfg.fullBatch ? cfg.batch : 1;
      const need = campCost(r0.ownedCamps, want) + r0.moneyFloor - r0.money;
      if (cfg.budget === 'income' || cfg.budget === 'floor') { state.phase = `waiting for income: $${fmt(need)} more`; return 'wait'; }
      return stopWith(`below cash reserve ($${fmt(r0.money)}, floor $${fmt(r0.moneyFloor)})`);
    }
    const now = Date.now();
    const campsToTarget = Number.isFinite(cfg.targetCd) ? Math.max(1, Math.ceil(cfg.targetCd - r0.cd)) : Infinity;
    const n = cfg.fullBatch ? r0.nextBatch : Math.min(r0.nextBatch, campsToTarget);
    const cost = n === r0.nextBatch ? r0.nextBatchCost : campCost(r0.ownedCamps, n);
    const netCost = cost - n * unitRefund();
    state.stats.spends = state.stats.spends.filter((s) => now - s.t < 60000);
    const lastMin = state.stats.spends.reduce((a, s) => a + s.amount, 0);
    if (lastMin > 0 && lastMin + netCost > cfg.maxSpendPerMin) { state.phase = 'waiting: spend limit'; return 'wait'; }

    state.phase = 'building';
    await jitter();
    if (!state.running) return 'stop';
    const rb = mustRead(true);
    if (rb.nextBatch < n) { state.phase = 'waiting: money or land changed'; return 'wait'; }
    state.inFlight = { action: 'build', amount: n, at: Date.now() }; save(true);
    const d = send({ type: 'BuyBuilding', building: farmId(), amount: n, region: region() });
    const r1 = await waitConfirm((r) => r.unassignedCamps >= rb.unassignedCamps + n, d, read, cfg.timeoutMs + Math.ceil((n * rb.buildSec + rb.queue.build) * 1500));
    if (!r1) {
      const r = mustRead();
      const got = r.unassignedCamps - rb.unassignedCamps;
      if (got > 0) await reconcile();
      throw new Error(`build not confirmed: ${got}/${n} built, CD +${r.cd - rb.cd}`);
    }
    if (r1.cd < rb.cd + n) console.warn(`[cdFarm] CD +${r1.cd - rb.cd} after building ${n} (research spending?)`);
    const paid = rb.money - r1.money;
    state.stats.spent += cost;
    state.stats.built += n;
    state.stats.spends.push({ t: Date.now(), amount: netCost });
    state.inFlight = null;
    if (Math.abs(paid - cost) > Math.max(5, cost * 0.05)) console.warn(`[cdFarm] money fell $${fmt(paid)}, expected ~$${fmt(cost)}`);
    save(true);
    await pause('step');

    state.phase = 'demolishing';
    await demolish(n);

    state.stats.cycles++;
    sample();
    const r2 = mustRead();
    const rt = rates(r2);
    state.stats.last = `#${state.stats.cycles} | built ${n} | CD ${fmt(r2.cd)} (+${state.stats.built}) | $${fmt(r2.money)} | pool ${r2.unassignedCamps} | $/CD ${perCd()}`;
    console.log('[cdFarm] ' + state.stats.last + (state.stats.cycles % 10 === 0 ? ` | ${fmtRate(fmt, rt.cdh15 ?? rt.cdhAll)} CD/h | ETA ${etaText(rt)}` : ''));
    save();
    if (state.stats.cycles === 1 || state.stats.cycles % 10 === 0) core.ledger.add('CD', 'action', state.stats.last);
    state.phase = 'running';
    await pause('cycle');
    return 'ok';
  }

  const watchItemsCache = new WeakMap();
  function watchItems(c) {
    const cached = watchItemsCache.get(c.cat);
    if (cached) return cached;
    const out = new Set();
    for (const b of Object.values(c.cat.buildings)) for (const i of b.build_items ?? []) out.add(i.item);
    const list = [...out];
    watchItemsCache.set(c.cat, list);
    return list;
  }
  function sampleHist(c) {
    const t = Date.now();
    if (t - state.hist.at < SAMPLE_MS) return;
    state.hist.at = t;
    const push = (arr, v) => { arr.push({ t, v }); while (arr.length && t - arr[0].t > HIST_MS) arr.shift(); };
    push(state.hist.money, c.money + state.hist.cum.net);
    push(state.hist.cd, c.cd - state.hist.cum.farmCd);
    for (const it of watchItems(c)) {
      push((state.hist.stock[it] ||= []), (c.stock[it] ?? 0) + (state.hist.cum.items[it] ?? 0));
      push((state.hist.use[it] ||= []), state.hist.cum.items[it] ?? 0);
    }
    const s = core.measure.slope;
    state.hist.slopes = { money: s(state.hist.money), cd: s(state.hist.cd) };
    for (const it of Object.keys(state.hist.stock)) { state.hist.slopes['s' + it] = s(state.hist.stock[it]); state.hist.slopes['u' + it] = s(state.hist.use[it]); }
  }
  function expectedCycle() {
    const rtt = core.measure.estimate('rtt', 350).value, over = core.measure.estimate('overhead', 250).value;
    const f = getPacer().factor;
    const pair = 2 * (500 * WAIT_MEAN * f + rtt) + over / 2;
    const fixed = (400 + 600) * WAIT_MEAN * f + over / 2 + (4000 + 8000) / 22;
    return { T: (pair + fixed) / 1000, perType: pair / 1000, rtt, over };
  }
  function detectRegime(c, ap) {
    const sig = PL().signature({ unlocked: c.unlocked, running: c.recipes, retail: c.retail, bids: Object.keys(c.bids), phase: ap?.phase });
    const key = JSON.stringify([[...c.unlocked].sort((a, b) => a - b), c.retail]);
    if (sig === state.lastEval?.sig) return sig;
    if (regimeKey != null && key !== regimeKey) { state.hist.money.length = 0; state.hist.cd.length = 0; state.hist.slopes = {}; }
    regimeKey = key;
    return sig;
  }
  function reportDrops(plan) {
    const drops = plan.candidates.filter((x) => x.dropped && !['locked', 'no-acres'].includes(x.dropped)).map((x) => x.name + ' (' + (x.dropped === 'quarantined' ? 'quarantined' : x.dropped.split(':').slice(2).join('')) + ')').sort().join(', ');
    if (drops === lastDrop) return;
    if (lastDrop !== '' || drops !== '') core.ledger.add('CD', 'info', drops ? 'Auto: not using ' + drops : 'Auto: every unlocked type is usable again');
    lastDrop = drops;
  }
  const lastValues = {};
  function reportValues(c, values) {
    for (const it of watchItems(c)) {
      const v = values[it] ?? 0, was = lastValues[it];
      lastValues[it] = v;
      if (was === undefined || v === was) continue;
      if ((was === 0) !== (v === 0) || v > 2 * was || was > 2 * v) {
        core.ledger.add('CD', 'info', `Auto: ${c.cat.items[it]?.name ?? 'item ' + it} is now worth $${fmt(v / 100)} each (was $${fmt(was / 100)})${c.retail ? ', Retail is open' : ''}`);
      }
    }
  }

  const rsv = () => core.reserves;
  const hasProviders = () => (rsv()?.names().length ?? 0) > 0;
  const othersBusy = () => (hasProviders() ? rsv().anyBusy() : !!W.earlyGame?.busy);
  const canHold = () => hasProviders() || !!W.earlyGame?.hold;
  const holdOthers = async (who) => { if (hasProviders()) await rsv().holdAll(who); else if (W.earlyGame?.hold) await W.earlyGame.hold(who); };
  const releaseOthers = (who) => { if (hasProviders()) rsv().releaseAll(who); else W.earlyGame?.release?.(who); };
  const autopilotInfo = () => { try { return (hasProviders() ? rsv().merged() : W.earlyGame?.reserve?.()) ?? null; } catch { return null; } };

  /** @returns {any} */
  function evaluateAuto(fresh = false) {
    const c = readAuto(fresh);
    if (!c) return { idle: true, gate: 'G0', reason: 'game state or catalog not found' };
    if (!c.wsOpen) return { c, idle: true, gate: 'G0', reason: 'socket not open' };
    sampleHist(c);
    const ap = autopilotInfo();
    const sig = detectRegime(c, ap);
    const pace = PACE[cfg.pace] ?? PACE.balanced;
    const userTarget = Number.isFinite(cfg.targetCd) ? cfg.targetCd : null;
    const live = othersBusy(), solo = userTarget == null && !live && cfg.solo;
    const next = userTarget != null ? null : solo ? c.nextTech : ap?.nextTech;
    const need = userTarget ?? next?.cd ?? null;
    const base = { c, ap, sig, need, next, pace };
    if (userTarget == null && !live && !solo) return { ...base, idle: true, gate: 'G0', reason: 'waiting for Autopilot or Core plan to run live (or set a Target CD, or switch on Run without Autopilot)' };
    if (solo && !next) return { ...base, idle: true, gate: 'G0', reason: 'no tech can start next' };
    const g = PL().gates({ need: need ?? 0, cd: c.cd, prereqsMet: next ? next.prereqsMet !== false : true, prereqNote: next?.note || 'its prerequisites', organicCdPerHour: state.hist.slopes.cd ?? null, maxHours: pace.maxHours });
    if (!g.run) return { ...base, idle: true, gate: g.gate, reason: g.reason };

    const floorC = Math.max(MIN_FLOOR_C, ap?.moneyFloor ?? 0) + Math.round(cfg.autoFloor * 100);
    const income = state.hist.slopes.money ?? null;
    const I = pace.mult * Math.max(0, income ?? 0);
    const t = expectedCycle();
    const netSupply = {}, burn = {};
    for (const it of watchItems(c)) { const s = state.hist.slopes['s' + it]; if (s != null) netSupply[it] = s; burn[it] = Math.max(0, state.hist.slopes['u' + it] ?? 0); }
    const input = {
      catalog: c.cat, unlocked: c.unlocked, owned: c.owned, usableAcres: Math.max(0, c.freeAcres - cfg.reserveAcres), money: c.money, floor: floorC,
      stock: c.stock, reserve: ap?.items ?? {}, netSupply, burn, itemValue: PL().itemValues({ catalog: c.cat, bids: c.bids, runningInputs: [...c.running], stock: c.stock }),
      quarantine: activeQuarantine(), R: need - c.cd, T: t.T, TperType: t.perType, I, queue: c.queue, cdHave: c.cd,
      minUnits: recovering ? 1 : pace.minUnits, maxBatch: recovering ? 1 : cfg.batch, maxTypes: recovering ? 1 : cfg.maxTypes,
    };
    reportValues(c, input.itemValue);
    const plan = PL().plan(input);
    reportDrops(plan);

    let landR = { buy: 0, note: '' };
    if (c.region === 0 && (plan.binding === 'acres' || plan.wait?.reason === 'no free acres above the spare')) {
      const p2 = plan.units.length ? plan : PL().plan({ ...input, usableAcres: 1 });
      const u = p2.units[0];
      if (u) {
        const apWall = W.earlyGame?.cfg?.maxAcrePrice;
        const wallC = cfg.land === 'plan' && apWall != null ? apWall * 100 : Infinity;
        const share = W.earlyGame?.cfg?.landCashShare ?? 0.02;
        const first = PL().firstAcre(c.region);
        landR = PL().land({
          allow: cfg.land === 'plan' || cfg.land === 'off' ? cfg.land : cfg.land * 100, landBought: c.landBought, firstAcre: first, wall: wallC, paybackHours: 20,
          hoursUntilBought: (k) => (income > 0 ? PL().landCost(first, c.landBought, k) / (income * share) : Infinity),
          plan: p2, unitNeed: { cd: u.cd, acres: c.cat.buildings[u.b].acres }, R: need - c.cd, T: t.T, I, money: c.money, floor: floorC,
        });
      }
    }
    if (landR.note && !landR.buy && Date.now() - lastLandLog > 3600000) { lastLandLog = Date.now(); core.ledger.add('CD', 'info', 'Auto: ' + landR.note); }
    return { ...base, plan, land: landR, floorC, I, income, t };
  }

  const shuffle = (a) => { const o = [...a]; for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return o; };

  function recheck(rb, u, ev) {
    const base = rb.cat.buildings[u.b];
    if ((rb.owned[u.b] ?? 0) !== (ev.c.owned[u.b] ?? 0)) return u.name + ' count changed since the plan';
    if (rb.freeAcres - cfg.reserveAcres < base.acres * u.n) return u.name + ' has no free acres left';
    if (rb.money - PL().batchCost(base.cost, rb.owned[u.b] ?? 0, u.n) < ev.floorC) return 'money would fall below the floor';
    for (const { item, amount } of base.build_items ?? []) {
      if (!PL().itemOk({ need: u.n * amount, stock: rb.stock[item] ?? 0, reserve: ev.ap?.items?.[item] ?? 0 }).ok) return (rb.cat.items[item]?.name ?? 'an item') + ' surplus is gone';
    }
    return '';
  }

  function strike(b, name, why) {
    state.quarantine[b] = Date.now() + QUARANTINE_MS;
    strikes++;
    core.ledger.add('CD', 'fail', `Auto: ${name}: ${why}; skipping it for 30 min`);
    if (strikes >= 2) throw new Error('prices or CD did not match the catalog twice (' + why + '): the game may have changed');
  }

  function accountBuild(u, n, owned, base) {
    const gross = PL().batchCost(base.cost, owned, n);
    const row = (state.stats.byType[u.b] ||= { built: 0, spent: 0, refunded: 0 });
    row.built += n; row.spent += gross / 100;
    state.stats.spent += gross / 100; state.stats.built += n * u.cd;
    state.hist.cum.net += gross; state.hist.cum.farmCd += n * u.cd;
    for (const { item, amount } of base.build_items ?? []) state.hist.cum.items[item] = (state.hist.cum.items[item] ?? 0) + n * amount;
    state.stats.spends.push({ t: Date.now(), amount: (gross - n * Math.floor(base.cost / 2)) / 100 });
    return gross;
  }

  async function buyLand(ev) {
    const k = ev.land.buy;
    await jitter();
    if (!state.running) return;
    const rb = readAuto(true);
    if (!rb) throw new ConnError('game state not found');
    if (rb.region !== ev.c.region || rb.landBought !== ev.c.landBought || rb.money - ev.land.priceCents < ev.floorC) return;
    state.inFlight = { action: 'land', amount: k, at: Date.now() }; save();
    const d = send({ type: 'BuyLand', amount: k, region: rb.region });
    const r1 = await waitConfirm((r) => r.landBought >= rb.landBought + k, d, readPool);
    state.inFlight = null;
    if (!r1) throw new Error(`land purchase of ${k} acre(s) not confirmed`);
    state.stats.land += ev.land.priceCents / 100; state.stats.acresBought += k; state.hist.cum.net += ev.land.priceCents;
    core.ledger.add('CD', 'action', `Auto: bought ${k} acre(s) for $${fmt(ev.land.priceCents / 100)} (real cost $${fmt(ev.land.realCostCents / 100)}): ${ev.land.note}`);
    save();
    await pause('cycle');
  }

  async function demolishUnits(b, want, type) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await sleep(Math.max(graceMs, 4 * (core.measure.get('rtt').p90 ?? 0)));
      await jitter();
      const r0 = readPool(true);
      if (!r0) throw new ConnError('game state not found');
      const amt = Math.min(want, (r0.pool[b] ?? 0) - (state.stats.baseline?.[b] ?? 0));
      if (amt <= 0) return { ok: true, rtt: 0 };
      const d = send({ type, building: b, amount: amt, region: region() });
      if (await waitConfirm((r) => (r.pool[b] ?? 0) <= (r0.pool[b] ?? 0) - amt, d, readPool)) return { ok: true, rtt: core.lastRtt() ?? 0 };
    }
    return { ok: false, rtt: 0 };
  }

  async function breakerRecover(br) {
    if (getPacer().tripCount >= 2) { state.stopReason = 'error: commands keep failing (' + br.reason + ')'; return 'stop'; }
    state.phase = 'breaker open, waiting 5 min: ' + br.reason;
    core.ledger.add('CD', 'fail', `Auto: ${br.reason}; cleaning up and pausing 5 min`);
    try { await reconcile(); } catch (e) { console.warn('[cdFarm] cleanup failed:', e.message); }
    for (let t = 0; t < BREAKER_WAIT_MS && state.running; t += 250) await sleep(250);
    getPacer().resetBreaker();
    recovering = 3;
    return state.running ? 'ok' : 'stop';
  }

  async function autoCycle() {
    const pace = getPacer();
    const br = pace.breaker();
    if (br.open) return breakerRecover(br);
    if (Object.values(state.stats.holding ?? {}).some((n) => n > 0)) await reconcileAuto(null);
    const ev = evaluateAuto(true);
    state.lastEval = ev;
    if (ev.idle) return stopWith(ev.reason);
    if (netSpend() >= cfg.maxSpend) return stopWith(`reached max spend $${fmt(cfg.maxSpend)}`);
    if (Date.now() - segStart > PL().runMaxMs({ incomeCentsPerHour: ev.income, held: othersBusy() })) return stopWith('giving Autopilot its turn');
    if (cfg.dryRun) {
      const u = ev.plan.units;
      const line = (ev.land.buy > 0 ? ev.land.buy + ' acre(s), then ' : '') + (u.length ? `${unitsText(u)} (${fmt(ev.plan.cdTotal)} CD, $${fmt(ev.plan.netCents / 100)} net)` : 'nothing yet (' + (ev.plan.wait?.reason ?? 'no plan') + ')');
      if (line !== lastDry) { lastDry = line; console.log('[cdFarm] dry run, would build ' + line); core.ledger.add('CD', 'info', 'dry run: would build ' + line); }
      if (++dryCycles >= 3) { cfg.autoStart = false; save(); return stopWith('dry run: plan logged (Auto is off until you switch it on)'); }
      await pause('cycle'); await pause('poll');
      return 'ok';
    }
    if (ev.land.buy > 0) { waitSince = 0; await buyLand(ev); return 'ok'; }
    const units = ev.plan.units;
    if (ev.plan.wait || !units.length) {
      const why = ev.plan.wait?.reason ?? 'nothing to build right now';
      waitSince ||= Date.now();
      if (Date.now() - waitSince > waitMaxMs) { waitSince = 0; return stopWith(why); }
      state.phase = 'waiting: ' + why;
      await pause('poll');
      return 'ok';
    }
    waitSince = 0;
    const net = ev.plan.netCents / 100;
    const now = Date.now();
    state.stats.spends = state.stats.spends.filter((s) => now - s.t < 60000);
    if (state.stats.spends.reduce((a, s) => a + s.amount, 0) + net > cfg.maxSpendPerMin && state.stats.spends.length) { state.phase = 'waiting: spend limit'; await pause('poll'); return 'ok'; }
    const t0 = hr(); acc.wait = 0; let rttSum = 0, buildWait = 0;
    state.phase = 'building';
    for (const u of units) if (!state.stats.types.includes(u.b)) state.stats.types.push(u.b);
    state.inFlight = { action: 'build', units: [], at: Date.now() }; save(true);
    const built = [];
    let halted = '';
    for (const u of shuffle(units)) {
      if (!state.running) { halted = 'stopped'; break; }
      await jitter();
      const rb = readAuto(true);
      if (!rb) throw new ConnError('game state not found');
      halted = recheck(rb, u, ev);
      if (halted) break;
      const base = rb.cat.buildings[u.b], owned = rb.owned[u.b] ?? 0;
      state.inFlight.units.push({ b: u.b, n: u.n }); save(true);
      const d = send({ type: 'BuyBuilding', building: u.b, amount: u.n, region: region() });
      const bw0 = hr();
      /** @type {any} */
      let rAck = null, step = 0, last = rb.money;
      const rdAck = (f) => {
        const r = readPool(f);
        if (!r) return r;
        if (!rAck && r.mutTick > rb.mutTick) rAck = r;
        step = Math.max(step, last - r.money); last = r.money;
        return r;
      };
      const r1 = await waitConfirm((r) => (r.pool[u.b] ?? 0) >= (rb.pool[u.b] ?? 0) + u.n, d, rdAck, cfg.timeoutMs + Math.ceil((u.n * u.build + rb.queue.build) * 1500));
      buildWait += hr() - bw0;
      if (!r1) {
        const got = Math.max(0, (readPool(true)?.pool[u.b] ?? 0) - (rb.pool[u.b] ?? 0));
        if (got > 0) { accountBuild(u, got, owned, base); built.push({ u, got, base }); }
        holding(u.b, u.n); (state.stats.late ||= {})[u.b] = (state.stats.late[u.b] ?? 0) + (u.n - got);
        (state.stats.holdAt ||= {})[u.b] = Date.now();
        state.inFlight.units = state.inFlight.units.filter((x) => x.b !== u.b); save(true);
        halted = `build of ${u.n} ${u.name} not confirmed (${got} appeared)`;
        break;
      }
      const rtt = core.lastRtt();
      const gross = accountBuild(u, u.n, owned, base);
      built.push({ u, got: u.n, base });
      holding(u.b, u.n);
      state.inFlight.units = state.inFlight.units.filter((x) => x.b !== u.b); save();
      const rEnd = rdAck(true);
      const atAck = rAck ? rb.money - rAck.money : 0, allow = Math.max(500, gross * 0.05, Math.max(0, state.hist.slopes.money ?? 0) * ((rtt ?? 500) + 2000) / 3.6e6);
      const paid = Math.abs(atAck - gross) <= allow ? atAck : step, charged = atAck > 0 || step > 0;
      if (!charged) console.warn(`[cdFarm] ${u.name}: the charge did not show in the cash; price check skipped`);
      const cdGot = Math.max(r1.cd, rEnd?.cd ?? 0) - rb.cd;
      const bad = charged && Math.abs(paid - gross) > allow ? `paid $${fmt(paid / 100)}, catalog says $${fmt(gross / 100)}` : cdGot <= 0 ? 'no Construction Data came with the build' : '';
      if (!bad) mismatch[u.b] = 0;
      else if ((mismatch[u.b] = (mismatch[u.b] ?? 0) + 1) >= 2) { mismatch[u.b] = 0; strike(u.b, u.name, bad); }
      else core.ledger.add('CD', 'info', `Auto: ${u.name}: ${bad}; checking once more`);
    }
    state.inFlight = { action: 'demolish', units: [], at: Date.now() }; save(true);
    if (built.length) { state.phase = 'demolishing'; await pause('step'); }
    for (const x of shuffle(built)) {
      const cdNow = readPool(true)?.cd ?? 0;
      const rushN = Math.min(x.u.rush ?? 0, x.got, Math.floor(cdNow / Math.max(1, x.u.rushEach)));
      const q = x.got > rushN ? await demolishUnits(x.u.b, x.got - rushN, 'DemolishBuilding') : { ok: true, rtt: 0 };
      const r = rushN ? await demolishUnits(x.u.b, rushN, 'DemolishNow') : { ok: true, rtt: 0 };
      if (!q.ok || !r.ok) throw new Error(`demolish of ${x.got} ${x.u.name} not confirmed`);
      rttSum += q.rtt + r.rtt;
      holding(x.u.b, -x.got); save();
      const refund = Math.floor(x.base.cost / 2) * x.got;
      state.stats.refunded += refund / 100; state.stats.byType[x.u.b].refunded += refund / 100; state.hist.cum.net -= refund;
      if (rushN) {
        const spent = rushN * x.u.rushEach;
        state.stats.rushCd = (state.stats.rushCd ?? 0) + spent;
        state.hist.cum.farmCd -= spent;
      }
    }
    state.inFlight = null;
    if (halted && halted !== 'stopped') { state.phase = 'waiting: ' + halted; core.ledger.add('CD', 'info', 'Auto: ' + halted); }
    if (halted) { await pause('poll'); await reconcileAuto(null); }

    if (!built.length) await pause('poll');
    if (built.length) {
      state.stats.cycles++; sample();
      const wall = hr() - t0;
      core.measure.get('cycle').add(wall);
      core.measure.get('overhead').add(Math.max(0, wall - acc.wait - rttSum - buildWait));
      const r2 = readPool();
      state.stats.last = `#${state.stats.cycles} | ${built.map((x) => x.got + ' ' + x.u.name).join(' + ')} | CD ${fmt(r2?.cd ?? 0)} (+${fmt(state.stats.built)}) | $${fmt((r2?.money ?? 0) / 100)} | $/CD ${perCd()}`;
      console.log('[cdFarm] ' + state.stats.last);
      if (state.stats.cycles === 1 || state.stats.cycles % 10 === 0) core.ledger.add('CD', 'action', state.stats.last);
      if (recovering) recovering--;
    }
    save();
    state.phase = 'running';
    await pause('cycle');
    return 'ok';
  }

  async function runLoop() {
    let reconnects = 0;
    while (state.running && state.stats.cycles < cfg.cycles) {
      try {
        const res = isAuto() ? await autoCycle() : await cycle();
        if (res === 'stop') break;
        if (res === 'wait') { save(); await pause('poll'); continue; }
        reconnects = 0;
      } catch (e) {
        if (e instanceof ConnError && reconnects < cfg.maxReconnects) {
          reconnects++;
          state.phase = `reconnecting (${reconnects}/${cfg.maxReconnects})`;
          console.warn(`[cdFarm] ${e.message}; ${state.phase}`);
          save();
          if (await waitForSocket()) {
            try { await reconcile(); } catch (e2) { console.warn('[cdFarm] cleanup failed:', e2.message); }
          }
          continue;
        }
        state.stopReason = 'error: ' + e.message;
        break;
      }
    }
  }

  return {
    getPacer, setPacer: (p) => { pacer = p; },
    pause, demolish, reconcile, reconcileAuto, evaluateAuto, runLoop,
    owedCap, canHold, holdOthers, releaseOthers,
    resetRunVars() { strikes = 0; recovering = 0; dryCycles = 0; waitSince = 0; for (const k of Object.keys(mismatch)) delete mismatch[k]; segStart = Date.now(); },
    finishRun(began, wasAuto) {
      cooldownUntil = Date.now() + IDLE_COOLDOWN_MS;
      if (began && !wasAuto) { state.hist.cum.net += Math.round(netSpend() * 100); state.hist.cum.farmCd += state.stats.built; }
      if (wasAuto) {
        if (/^error/.test(state.stopReason)) {
          errStreak++;
          cooldownUntil = Date.now() + Math.min(1800000, ERR_COOLDOWN_MS * 2 ** (errStreak - 1));
          if (errStreak >= 3) core.ledger.add('CD', 'fail', 'Auto: 3 errors in a row; it retries after the cooldown');
        } else if (state.stats.cycles > 0) errStreak = 0;
      }
    },
    get graceMs() { return graceMs; }, setGraceMs: (ms) => { graceMs = ms; },
    setWaitMaxMs: (ms) => { waitMaxMs = ms; },
    get bootAt() { return bootAt; }, get cooldownUntil() { return cooldownUntil; },
    skipWaits: () => { bootAt = 0; cooldownUntil = 0; },
  };
}
