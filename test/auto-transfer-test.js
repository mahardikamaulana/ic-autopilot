// Auto-transfer & reusable courier/priority rule tests.
const assert = require('assert');
const F = require('./cp-fixtures');

(async () => {
  const { core } = F.load(['autosell', 'autowithdraw', 'autotransfer']);
  const at = globalThis.autoTransfer;
  const cat = F.board.catalog;
  const byName = (n) => cat.items.find((i) => i.name === n).id;
  const WOOD = byName('Wood');
  const FUEL = byName('Fuel');
  const IRON_FRAME = byName('Iron Frame');
  const CONCRETE = byName('Concrete');
  const COAL = byName('Coal');

  const baseSt = (over = {}) => ({
    ssi: { corp_id: 10, last_user_mutation_tick: 100 },
    items: { 0: 10000000 },
    charters: { 1: 1, 2: 1 },
    stock: {
      0: { [WOOD]: 5000, [FUEL]: 1000, [IRON_FRAME]: 200, [CONCRETE]: 500, [COAL]: 1000 },
      1: { [WOOD]: 0, [FUEL]: 10, [IRON_FRAME]: 0, [CONCRETE]: 0, [COAL]: 0 },
      2: { [WOOD]: 0, [FUEL]: 5, [IRON_FRAME]: 0, [CONCRETE]: 0, [COAL]: 0 },
    },
    shipments: [],
    courier_ready_at: 0,
    courier_levels: {},
    next_shipment_id: 1,
    ...over,
  });

  await F.t('core.courier: reusable priority presets, custom rules, item-name matching, and explainJob', () => {
    const entries = [
      { job: { from: 0, to: 1, item: WOOD, minDest: 100, priority: null, last: 100 }, destEff: 10, load: 500, decision: { n: 90 } },
      { job: { from: 0, to: 1, item: IRON_FRAME, minDest: 100, priority: null, last: 200 }, destEff: 20, load: 500, decision: { n: 80 } },
      { job: { from: 0, to: 1, item: FUEL, minDest: 100, priority: null, last: 300 }, destEff: 50, load: 500, decision: { n: 50 } },
    ];

    // fuelFirst puts Fuel > Iron Frame (Kit parts) > Wood
    const fuelRanked = core.courier.rankJobs(entries, 'fuelFirst', { catalog: cat });
    assert.deepStrictEqual(fuelRanked.map((e) => e.job.item), [FUEL, IRON_FRAME, WOOD]);
    assert.strictEqual(core.courier.explainJob(fuelRanked[0], 'fuelFirst', { catalog: cat }), 'Fuel');
    assert.strictEqual(core.courier.explainJob(fuelRanked[1], 'fuelFirst', { catalog: cat }), 'Kit parts');

    // kitFirst puts Iron Frame > Fuel > Wood
    const kitRanked = core.courier.rankJobs(entries, 'kitFirst', { catalog: cat });
    assert.deepStrictEqual(kitRanked.map((e) => e.job.item), [IRON_FRAME, FUEL, WOOD]);

    // starvationFirst ignores item tiers and picks lowest destEff / minDest (Wood 10% < Iron Frame 20% < Fuel 50%)
    const starvedRanked = core.courier.rankJobs(entries, 'starvationFirst', { catalog: cat });
    assert.deepStrictEqual(starvedRanked.map((e) => e.job.item), [WOOD, IRON_FRAME, FUEL]);

    // Explicit job.priority overrides tier rules
    const withPrio = entries.map((e) => (e.job.item === WOOD ? { ...e, job: { ...e.job, priority: 50 } } : e));
    const prioRanked = core.courier.rankJobs(withPrio, 'fuelFirst', { catalog: cat });
    assert.strictEqual(prioRanked[0].job.item, WOOD);
    assert.strictEqual(core.courier.explainJob(prioRanked[0], 'fuelFirst', { catalog: cat }), 'Priority 50');

    // Custom rule array (e.g. POWER_GRID style)
    const customRules = core.plans.get('power-grid').transfers.priority;
    const powerEntries = [
      { job: { from: 0, to: 1, item: CONCRETE, minDest: 100, last: 10 }, destEff: 10 },
      { job: { from: 0, to: 1, item: COAL, minDest: 100, last: 20 }, destEff: 80 },
    ];
    const powerRanked = core.courier.rankJobs(powerEntries, customRules, { catalog: cat });
    assert.strictEqual(powerRanked[0].job.item, COAL);
    assert.strictEqual(core.courier.explainJob(powerRanked[0], customRules, { catalog: cat }), 'Power fuel');
  });

  await F.t('core.courier: shared arbiter lock, policy order, anti-starvation, and preset plan policy', () => {
    const { createCourier } = require('../src/core/courier.js');
    let now = 1000;
    let planPolicy = core.plans.get('truck-chain').courier; // 'transferFirst', maxConsecutive: 5
    const arbiter = createCourier({ getPlanPolicy: () => planPolicy, now: () => now });

    assert.strictEqual(arbiter.effectivePolicy().id, 'transferFirst');
    assert.strictEqual(arbiter.effectivePolicy().maxConsecutive, 5);

    // Mutual exclusion while held
    const rel1 = arbiter.tryAcquire('autoTransfer');
    assert.ok(rel1, 'autoTransfer acquires idle courier');
    assert.strictEqual(arbiter.busyBy(), 'autoTransfer');
    assert.strictEqual(arbiter.tryAcquire('autoSell'), null, 'autoSell blocked while held');
    rel1(true);
    assert.strictEqual(arbiter.busyBy(), null);

    // Priority order yields lower-ranked owner when higher-ranked waiter is present
    planPolicy = { order: ['autoTransfer', 'autoWithdraw', 'autoSell'], maxConsecutive: 2 };
    arbiter.noteWaiting('autoTransfer');
    assert.strictEqual(arbiter.tryAcquire('autoSell'), null, 'autoSell yields to waiting autoTransfer');
    assert.strictEqual(arbiter.canGo('autoSell').ok, false);

    // Anti-starvation: rel1(true) was send 1; s1(true) is send 2 (= maxConsecutive 2); next autoTransfer attempt yields to waiting autoSell
    const s1 = arbiter.tryAcquire('autoTransfer');
    assert.ok(s1, 'second consecutive send succeeds');
    s1(true);
    assert.strictEqual(arbiter.tryAcquire('autoTransfer'), null, 'autoTransfer yields after 2 consecutive sends when autoSell is waiting');
    const sellRel = arbiter.tryAcquire('autoSell');
    assert.ok(sellRel, 'starved autoSell gets a turn');
    sellRel(true);

    // Preset plan policy overrides
    assert.strictEqual(core.plans.get('xeraphire').courier, 'balanced');
    assert.strictEqual(core.plans.get('power-grid').courier, 'balanced');
  });

  await F.t('autoTransfer._decide: thresholds, hysteresis, in-flight dedup, reserves, fullLoads, charters, backoff', () => {
    const baseJob = { from: 0, to: 1, item: FUEL, minDest: 100, targetDest: 300, reserve: 100, fullLoads: false, paused: false, retryAt: 0 };

    // Paused
    assert.strictEqual(at._decide({ ...baseJob, paused: true }, { st: baseSt(), catalog: cat, tick: 200 }).kind, 'wait');

    // Unchartered destination
    const lockedSt = baseSt({ charters: {} });
    const locked = at._decide(baseJob, { st: lockedSt, catalog: cat, tick: 200 });
    assert.strictEqual(locked.kind, 'wait');
    assert.match(locked.why, /charter/);

    // Below minDest: ships up to targetDest - destEff (300 - 10 = 290)
    const send1 = at._decide(baseJob, { st: baseSt(), catalog: cat, tick: 200, now: 1000 });
    assert.strictEqual(send1.kind, 'send');
    assert.strictEqual(send1.n, 290);

    // In-flight shipment counts toward destEff and prevents double-shipping
    const flyingSt = baseSt({ shipments: [{ item: FUEL, amount: 120, corp_region: 1, region: 1, returning: false, to_exchange: false }] });
    const waitFly = at._decide(baseJob, { st: flyingSt, catalog: cat, tick: 200 });
    assert.strictEqual(waitFly.kind, 'wait');
    assert.match(waitFly.why, /in transit/);

    // Hysteresis: stock at 100 (>= minDest 100) waits even though targetDest is 300
    const atMinSt = baseSt({ stock: { 0: { [FUEL]: 1000 }, 1: { [FUEL]: 100 } } });
    assert.strictEqual(at._decide(baseJob, { st: atMinSt, catalog: cat, tick: 200 }).kind, 'wait');

    // Reserve + Heartland core.reserves protection
    const lowSrcSt = baseSt({ stock: { 0: { [FUEL]: 150 }, 1: { [FUEL]: 10 } } });
    const partial = at._decide(baseJob, { st: lowSrcSt, catalog: cat, tick: 200, reserved: {} });
    assert.strictEqual(partial.kind, 'send');
    assert.strictEqual(partial.n, 50);

    const coreResWait = at._decide(baseJob, { st: lowSrcSt, catalog: cat, tick: 200, reserved: { [FUEL]: 200 } });
    assert.strictEqual(coreResWait.kind, 'wait');
    assert.match(coreResWait.why, /reserved/);

    // fullLoads waits when spare < want
    const fullWait = at._decide({ ...baseJob, fullLoads: true }, { st: lowSrcSt, catalog: cat, tick: 200 });
    assert.strictEqual(fullWait.kind, 'wait');
    assert.match(fullWait.why, /full load/);

    // Courier cooldown
    const busyCourier = at._decide(baseJob, { st: baseSt({ courier_ready_at: 210 }), catalog: cat, tick: 200 });
    assert.strictEqual(busyCourier.kind, 'wait');
    assert.match(busyCourier.why, /courier ready/);

    // Backoff retryAt
    const backoff = at._decide({ ...baseJob, retryAt: 5000 }, { st: baseSt(), catalog: cat, tick: 200, now: 1000 });
    assert.strictEqual(backoff.kind, 'wait');
    assert.match(backoff.why, /retrying/);
  });

  await F.t('autoTransfer: applyPlanRoutes, exportCfg/importCfg, and core.stopAll', () => {
    at.stop();
    const st = baseSt({ charters: { 1: 1 } }); // only region 1 unlocked
    const res = at.applyPlanRoutes('xeraphire', { st, catalog: cat });
    assert.strictEqual(res.count, 4, 'adds 4 template routes from Xeraphire plan to unlocked region 1');
    assert.strictEqual(at.running, true);

    at.setPriorityPreset('kitFirst');
    const exported = at.exportCfg();
    assert.strictEqual(exported.priorityMode, 'kitFirst');
    assert.strictEqual(exported.jobs.length, 4);

    // Pause a route and verify running/stopAll
    const firstKey = at.jobs()[0].key;
    assert.strictEqual(at.pause(firstKey, true), true);
    assert.strictEqual(at.jobs().filter((j) => !j.paused).length, 3);

    core.stopAll('test');
    assert.strictEqual(at.running, false);
    assert.strictEqual(at.jobs().length, 0);

    const imp = at.importCfg(exported);
    assert.ok(imp.applied.includes('priorityMode') && imp.applied.includes('jobs'));
    assert.strictEqual(at.conf.priorityMode, 'kitFirst');
    assert.strictEqual(at.jobs().length, 4);
    at.stop();
  });

  await F.t('WASM engine: cross-region TransferStock deducts source, advances courier, and inFlightTo prevents double-ship', async () => {
    const eng = await require('./engine.js').load();
    if (!eng) return;
    const fx = require('./live-2026-11-28.json');
    const st0 = structuredClone(fx.snap);
    const e = new eng.Engine(st0.ssi.corp_id);
    e.load(st0);
    e.tickAt(Math.max(1, st0.courier_ready_at ?? 0) + 1);
    e.tick([{ type: 'BuyCharter', region: 1 }]);
    const before = e.snapshot();
    // Ensure charters field is reflected if WASM tracks charters separately or via snapshot
    const woodBefore = before.stock['0'][WOOD] ?? 0;
    const idBefore = before.next_shipment_id;

    // Decide before sending (using charters: { 1: 1 } if snapshot uses land/charters)
    const snapForDecide = { ...before, charters: before.charters ?? { 1: 1 } };
    const job = { from: 0, to: 1, item: WOOD, minDest: 100, targetDest: 200, reserve: 1000, fullLoads: false, paused: false, retryAt: 0 };
    const d1 = at._decide(job, { st: snapForDecide, catalog: eng.catalog(), tick: before.courier_ready_at + 10 });
    assert.strictEqual(d1.kind, 'send');
    assert.strictEqual(d1.n, 200);

    e.tick([{ type: 'TransferStock', from: 0, to: 1, item: WOOD, amount: d1.n, courier: true }]);
    const after = e.snapshot();
    assert.strictEqual(after.next_shipment_id, idBefore + 1);
    assert.strictEqual(after.stock['0'][WOOD], woodBefore - d1.n);
    assert.ok(after.courier_ready_at > before.courier_ready_at);

    // Subsequent decide after courier cools down sees the in-flight shipment and waits
    const snapAfter = { ...after, charters: after.charters ?? { 1: 1 } };
    const d2 = at._decide(job, { st: snapAfter, catalog: eng.catalog(), tick: after.courier_ready_at + 10 });
    assert.strictEqual(d2.kind, 'wait');
    assert.match(d2.why, /in transit/);
  });

  F.unload();
  F.done();
})();
