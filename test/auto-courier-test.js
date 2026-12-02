// Auto courier & shared fleet/courier helper tests.
const assert = require('assert');
const F = require('./cp-fixtures');

(async () => {
  const { core } = F.load(['autosell', 'auto-courier']);
  const ac = globalThis.autoCourier;
  const cat = F.board.catalog;
  const DISPATCH = 36, FUEL = 60, WOOD = 1, CHAIR = 18;
  const baseSt = (over = {}) => ({
    ssi: { corp_id: 10, last_user_mutation_tick: 100 },
    items: { 0: 10000000 },
    stock: { 0: { [FUEL]: 500, [WOOD]: 10000, [CHAIR]: 2000 } },
    groups: { 1: { building: DISPATCH, count: 1, recipe: null, region: 0 } },
    building_pool: { 0: {} },
    courier_levels: {},
    fleet_modules: [],
    module_defs: {},
    ...over,
  });

  await F.t('core fleet & courier helpers: fuel cost, turnaround, fleetCells sentinel, fuel cut, speed', () => {
    assert.strictEqual(core.courierUpgradeFuelCost(0), 150);
    assert.strictEqual(core.courierUpgradeFuelCost(1), 225);
    assert.strictEqual(core.courierUpgradeFuelCost(2), 337);
    assert.strictEqual(core.courierTurnaroundTicks({ courier_levels: {} }), 20);
    assert.strictEqual(core.courierTurnaroundTicks({ courier_levels: { turnaround: 3 } }), 14);
    assert.strictEqual(core.courierTurnaroundTicks({ courier_levels: { turnaround: 8 } }), 4);
    assert.strictEqual(core.courierTurnaroundTicks({ courier_levels: { turnaround: 8 } }, 2), 2);

    const stSentinel = {
      fleet_modules: [4294967295, 5],
      fleet_speed: 2,
      module_defs: {
        5: { id: 5, kind: 62, inputs_bonus: -30, ticks_bonus: 0 },
        6: { id: 6, kind: 61, inputs_bonus: 0, ticks_bonus: -5 },
      },
    };
    assert.deepStrictEqual(core.modules.fleetCells(stSentinel), [['1', 5]]);
    assert.strictEqual(core.fleetFuelCut(stSentinel), 30);
    assert.strictEqual(core.fleetSpeed(stSentinel), 50);
    assert.strictEqual(core.fleetSpeed({ ...stSentinel, fleet_modules: [6, 5] }), 70);

    // HQ + achievement stacking caps
    const hqCourier = {
      courier_levels: { capacity: 7, turnaround: 1 },
      achievements: [6, 8, 9],
      hq: { bought: 30, nodes: { 15: 5, 16: 5, 17: 5, 20: 4, 21: 2 } },
      fleet_speed: 4,
      fleet_modules: [5],
      module_defs: { 5: { id: 5, kind: 62, inputs_bonus: -45 } },
    };
    assert.strictEqual(core.courierCU(hqCourier), 48000, '10k + 35k + 2k HQ + 1k Branch Office = 48k');
    assert.strictEqual(core.courierCU({ ...hqCourier, courier_levels: { capacity: 8 } }), 50000, 'hard-capped at 50k');
    assert.strictEqual(core.courierTurnaroundTicks(hqCourier), 14, '20 - 2 - 2 HQ - 2 Heavy Courier = 14');
    assert.strictEqual(core.fleetFuelCut(hqCourier), 50, '10% HQ + 1% Full Throttle + 45% Refiner capped at 50%');
    assert.strictEqual(core.fleetSpeed(hqCourier), 110, '100 base + 10 HQ Fleet Speed');
  });

  await F.t('autoCourier: requires Dispatch Office and active Auto ship profit jobs', () => {
    const noDispatch = ac._plan(baseSt({ groups: {}, building_pool: { 0: {} } }), cat, { sellJobs: [{ item: CHAIR, region: 0, unit: 5000 }] });
    assert.strictEqual(noDispatch.action, null);
    assert.match(noDispatch.note, /Dispatch Office/);

    const noJobs = ac._plan(baseSt(), cat, { sellJobs: [] });
    assert.strictEqual(noJobs.action, null);
    assert.match(noJobs.note, /No active Auto ship jobs/);
  });

  await F.t('autoCourier: picks highest-ROI track under maxPaybackHours and respects Fuel reserve & busy locks', () => {
    const jobs = [{ item: CHAIR, region: 0, unit: 10000, keep: 0 }];
    const p1 = ac._plan(baseSt(), cat, { sellJobs: jobs, unitCost: () => 2000, maxPaybackHours: 24 });
    assert.ok(p1.action, 'upgrade recommended when payback < 24h: ' + p1.note);
    assert.strictEqual(p1.action.msg.type, 'UpgradeCourier');
    assert.strictEqual(p1.action.fuelCost, 150);

    // Tight payback cutoff blocks it
    const pTight = ac._plan(baseSt(), cat, { sellJobs: jobs, unitCost: () => 2000, maxPaybackHours: 0.001 });
    assert.strictEqual(pTight.action, null);
    assert.match(pTight.note, /exceeds/);

    // Stock-starved job gets 0 gain from capacity, so turnaround wins
    const starvedSt = baseSt({ stock: { 0: { [FUEL]: 500, [CHAIR]: 10 } } });
    const pStarved = ac._plan(starvedSt, cat, { sellJobs: jobs, unitCost: () => 2000, maxPaybackHours: 24 });
    assert.strictEqual(pStarved.action?.track, 'turnaround', 'capacity adds 0 when stock < load, so turnaround wins');

    // Reserve guard blocks when Fuel < cost + reserve
    const lowFuel = ac._plan(baseSt({ stock: { 0: { [FUEL]: 180, [CHAIR]: 2000 } } }), cat, { sellJobs: jobs, unitCost: () => 2000, reserveFuel: 50 });
    assert.strictEqual(lowFuel.action, null);
    assert.match(lowFuel.note, /Needs 150 Fuel/);

    // Core reserves item lock also protects Fuel
    const coreRes = ac._plan(baseSt({ stock: { 0: { [FUEL]: 300, [CHAIR]: 2000 } } }), cat, { sellJobs: jobs, unitCost: () => 2000, reserveFuel: 50, reserves: { items: { [FUEL]: 200 } } });
    assert.strictEqual(coreRes.action, null);
    assert.match(coreRes.note, /200 reserve/);

    // Busy lock pauses upgrades
    const busyRes = ac._plan(baseSt(), cat, { sellJobs: jobs, unitCost: () => 2000, reservesBusy: true });
    assert.strictEqual(busyRes.action, null);
    assert.match(busyRes.note, /reserve lock/);

    // Maxed levels return no action
    const maxed = ac._plan(baseSt({ courier_levels: { capacity: 8, turnaround: 8 } }), cat, { sellJobs: jobs, unitCost: () => 2000 });
    assert.strictEqual(maxed.action, null);
    assert.match(maxed.note, /maxed/);
  });

  await F.t('autoCourier: WASM engine confirms UpgradeCourier capacity and turnaround', async () => {
    const eng = await require('./engine.js').load();
    if (!eng) return;
    const fx = require('./live-2026-11-28.json');
    const st = {
      ...structuredClone(fx.snap),
      groups: { ...fx.snap.groups, 20: { building: DISPATCH, count: 1, recipe: null, paused: false, name: 'Dispatch', work: [], modules: {}, region: 0 } },
      stock: { 0: { ...fx.snap.stock['0'], [FUEL]: 500, [CHAIR]: 2000 } },
    };
    const e = new eng.Engine(st.ssi.corp_id);
    e.load(st);
    const p1 = ac._plan(e.snapshot(), eng.catalog(), { sellJobs: [{ item: CHAIR, region: 0, unit: 10000, keep: 0 }], unitCost: () => 2000 });
    assert.ok(p1.action);
    e.tick([p1.action.msg]);
    const s1 = e.snapshot();
    assert.strictEqual(s1.courier_levels[p1.action.track], 1, 'level incremented to 1 in WASM');
    assert.strictEqual(s1.stock['0'][FUEL], 350, '150 Fuel deducted in Heartland');
  });

  F.unload();
  F.done();
})();
