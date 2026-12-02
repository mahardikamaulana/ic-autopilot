// Headquarters (core.hq, window.autoHq) and 2026-12-02 WASM engine verification tests.
const assert = require('assert');
const F = require('./cp-fixtures');

(async () => {
  const { core } = F.load(['auto-hq']);
  const hq = core.hq;
  const ahq = globalThis.autoHq;
  const cat = F.board.catalog;

  await F.t('core.hq math: level, XP curve, respec cost, prerequisites, and stacking caps', () => {
    const empty = { items: { 0: 0 }, achievements: [] };
    assert.strictEqual(hq.bought(empty), 0);
    assert.strictEqual(hq.level(empty), 1);
    assert.strictEqual(hq.pointsFree(empty, cat), 0);
    assert.strictEqual(hq.nextLevelCostCents(empty, cat), 830000); // $8,300
    assert.strictEqual(hq.respecCostCents(empty, cat), 0);
    assert.strictEqual(hq.canPick(empty, cat, 11), false);
    assert.strictEqual(hq.acreCap(empty, 0, cat), 360);
    assert.strictEqual(hq.acreCap(empty, 1, cat), 60);
    assert.strictEqual(hq.acreCap(empty, 2, cat), 150);
    assert.strictEqual(hq.maxShelves(empty, 4, cat), 4);
    assert.strictEqual(hq.retailDemandMult(empty, cat), 1);
    assert.strictEqual(hq.researchQueueCap(empty, cat), 1);

    const mid = {
      premium: true,
      achievements: [6, 8, 9, 23, 27, 28],
      hq: {
        bought: 25,
        nodes: { 11: 5, 12: 5, 13: 4, 14: 2, 1: 10, 2: 3, 22: 5, 24: 1, 10: 5, 15: 5, 17: 0, 20: 4, 21: 2 },
      },
    };
    assert.strictEqual(hq.level(mid), 26);
    assert.strictEqual(hq.acreCap(mid, 0, cat), 373);
    assert.strictEqual(hq.acreCap(mid, 1, cat), 73);
    assert.strictEqual(hq.maxShelves(mid, 4, cat), 5);
    // Brand Office I (5%) + Full Retail (5%) = 1.10
    assert.ok(Math.abs(hq.retailDemandMult(mid, cat) - 1.10) < 1e-9);
    // Calibration 2*5=10 + Quality Control 10 = 20 quality points
    assert.strictEqual(hq.calibratorQualityBonus(mid, cat), 20);
    // BankStorage 5% + Night Shift 1% = 1.06
    assert.ok(Math.abs(hq.batteryStorageMult(mid, cat) - 1.06) < 1e-9);
    // ResearchQueue: 5 (premium) + 4 = 9
    assert.strictEqual(hq.researchQueueCap(mid, cat), 9);
    // Courier: 4*500 + Branch Office 1000 = 3000; Turnaround: 2 + Heavy Courier 2 = 4
    assert.strictEqual(hq.courierCargoBonus(mid, cat), 3000);
    assert.strictEqual(hq.courierTurnaroundCut(mid, cat), 4);
    // FleetFuel: 5 + Full Throttle 1 = 6
    assert.strictEqual(hq.fleetFuelBonus(mid, cat), 6);
    // Prerequisite check: tile 3 requires 2 (not maxed), tile 17 requires 16 (not maxed)
    assert.strictEqual(hq.nextNodeCost(mid, cat, 3), null);
    assert.strictEqual(hq.nextNodeCost(mid, cat, 17), null);
    // Tile 99 maxed
    assert.strictEqual(hq.nextLevelCostCents({ hq: { bought: 98 } }, cat), null);
    assert.strictEqual(hq.respecCostCents({ hq: { bought: 98 } }, cat), 13034431000);
  });

  await F.t('autoHq._plan: picks free points first, buys levels under guards, never respecs', () => {
    // 1 free point -> PickHqNode(11) even with $0 cash
    const pPick = ahq._plan({ items: { 0: 0 }, hq: { bought: 1, nodes: {} } }, cat, { preset: 'autopilot' });
    assert.strictEqual(pPick.action?.kind, 'pick');
    assert.deepStrictEqual(pPick.action?.msg, { type: 'PickHqNode', chain: 11 });

    // No free points, enough cash -> BuyHqLevel
    const pBuy = ahq._plan({ items: { 0: 2000000 }, hq: { bought: 0, nodes: {} } }, cat, { preset: 'autopilot', reserveCash: 0 });
    assert.strictEqual(pBuy.action?.kind, 'buy');
    assert.deepStrictEqual(pBuy.action?.msg, { type: 'BuyHqLevel' });

    // Reserve cash / reserves.moneyFloor blocks BuyHqLevel
    const pRes = ahq._plan({ items: { 0: 1000000 }, hq: { bought: 0, nodes: {} } }, cat, { reserveCash: 5000 });
    assert.strictEqual(pRes.action, null);
    assert.match(pRes.note, /floor/);

    const pCoreRes = ahq._plan({ items: { 0: 1000000 }, hq: { bought: 0, nodes: {} } }, cat, { reserves: { moneyFloor: 500000 } });
    assert.strictEqual(pCoreRes.action, null);

    // Busy reserve lock pauses BuyHqLevel
    const pBusy = ahq._plan({ items: { 0: 5000000 }, hq: { bought: 0, nodes: {} } }, cat, { reservesBusy: true });
    assert.strictEqual(pBusy.action, null);
    assert.match(pBusy.note, /reserve lock/);

    // Max level cap stops buying
    const pMax = ahq._plan({ items: { 0: 500000000 }, hq: { bought: 5, nodes: { 11: 5 } } }, cat, { maxLevel: 6 });
    assert.strictEqual(pMax.action, null);
    assert.match(pMax.note, /max level cap/);

    // Preset progression: once Faster Research I & II are maxed, moves to Brand Office I (22)
    const pNext = ahq._plan({ items: { 0: 0 }, hq: { bought: 11, nodes: { 11: 5, 12: 5 } } }, cat, { preset: 'autopilot' });
    assert.deepStrictEqual(pNext.action?.msg, { type: 'PickHqNode', chain: 22 });

    // Manual preset picks Research Queue (13) after Faster Research II (12)
    const pMan = ahq._plan({ items: { 0: 0 }, hq: { bought: 12, nodes: { 11: 5, 12: 5 } } }, cat, { preset: 'manual' });
    assert.deepStrictEqual(pMan.action?.msg, { type: 'PickHqNode', chain: 13 });
  });

  await F.t('WASM engine: BuyHqLevel, PickHqNode, 400-acre cap, 6-shelf store, and Brand Office demand', async () => {
    const eng = await require('./engine.js').load();
    if (!eng) return;
    const wCat = eng.catalog();
    const fx = require('./live-2026-11-28.json');

    // 1. BuyHqLevel + PickHqNode
    const e1 = new eng.Engine(1);
    const s0 = e1.snapshot();
    s0.items[0] = 500000000;
    e1.load(s0);
    e1.tick([{ type: 'BuyHqLevel' }, { type: 'PickHqNode', chain: 11 }]);
    const s1 = e1.snapshot();
    assert.strictEqual(s1.hq.bought, 1);
    assert.strictEqual(s1.hq.nodes['11'], 1);
    assert.strictEqual(s1.items[0], 500000000 - 830000);

    // 2. Land Rights allows buying acres past 360 (up to 400)
    const e2 = new eng.Engine(fx.snap.ssi.corp_id);
    const sLand = structuredClone(fx.snap);
    sLand.items[0] = 1e12;
    sLand.land_bought[0] = 335; // 25 starter + 335 = 360 acres
    sLand.hq = { bought: 40, nodes: { 1: 10, 2: 10, 3: 20 } };
    e2.load(sLand);
    e2.tick([{ type: 'BuyLand', amount: 10, region: 0 }]);
    assert.strictEqual(e2.snapshot().land_bought[0], 345, 'bought 10 HQ acres above 360 cap');

    // 3. Shelf Space allows 6 goods on a Retail Store shelf
    const storeB = wCat.buildings.find((b) => b.name === 'Retail Store').id;
    const sgId = Object.entries(fx.snap.groups).find(([, g]) => g.building === storeB)[0];
    const sixGoods = ['Bookshelf', 'Table', 'Chair', 'Bench', 'Clock', 'Bed'].map((n) => wCat.items.find((i) => i.name === n).id);
    const e3 = new eng.Engine(fx.snap.ssi.corp_id);
    const sShelf = structuredClone(fx.snap);
    sShelf.hq = { bought: 15, nodes: { 22: 5, 24: 2 } };
    e3.load(sShelf);
    e3.tick([{ type: 'SetAssortment', group: Number(sgId), items: sixGoods }]);
    assert.strictEqual(e3.snapshot().groups[sgId].assortment.length, 6, '6 goods shelved with Shelf Space 2/2');

    // 4. Brand Office I+II (+10%) boosts retail units sold
    const chairId = wCat.items.find((i) => i.name === 'Chair').id;
    const runSales = (hqState) => {
      const e = new eng.Engine(fx.snap.ssi.corp_id);
      const st = structuredClone(fx.snap);
      st.groups[sgId].assortment = [chairId];
      st.stock[0][chairId] = 10000;
      for (const g of Object.values(st.groups)) if (g.building !== storeB) g.paused = true;
      st.subscriptions = { 0: { power: 100 } };
      if (hqState) st.hq = hqState;
      const b = structuredClone(fx.retail);
      b.shelves[0][chairId].appetite = 2400;
      b.ratings = {};
      e.load(st);
      e.setRetail(b);
      for (let i = 0; i < 480; i++) e.tick([]);
      return 10000 - e.snapshot().stock[0][chairId];
    };
    const baseSold = runSales(null);
    const brandSold = runSales({ bought: 10, nodes: { 22: 5, 23: 5 } });
    assert.ok(brandSold > baseSold, 'Brand Office raised Chair sales: ' + baseSold + ' -> ' + brandSold);
  });

  F.unload();
  F.done();
})();
