// Tests for src/cp-endgame.js: the endgame director (wiki 12, plan D6).
//   CP_FROM_SRC=1 bun test/cp-endgame-test.js
const assert = require('assert');
const F = require('./cp-fixtures');
const { t, done } = F;
const CAT = F.stageB.catalog;
const B = (n) => F.B(n, CAT), I = (n) => F.I(n, CAT), Rc = (n) => F.Rc(n, CAT);
const T0 = 20150000;
const view = (cp, st) => cp._view(st, CAT, []);
const plain = () => { const st = F.liveB(); st.standing_fills = {}; return st; };
// A corp at the end: the unlocks in, CD for the Refinery, money, and every kit item the endgame buildings ask for.
function endCorp() {
  const st = plain();
  st.research = null; st.research_queue = [];
  st.unlocked_buildings = [...new Set([...st.unlocked_buildings, B('Assembly Plant'), B('Retail Store'), B('Oil Rig')])];
  st.items[F.MONEY] = 1e12; st.items[F.CD] = 800000;
  for (const n of ['Assembly Plant', 'Mine', 'Smelter']) for (const it of [...(CAT.buildings.find((b) => b.name === n).build_items ?? []), ...(CAT.buildings.find((b) => b.name === n).default_kit ?? [])]) st.stock[0][it.item] = (st.stock[0][it.item] ?? 0) + it.amount * 10;
  for (const g of Object.values(st.groups)) if ([B('Assembly Plant'), B('Mine'), B('Smelter')].includes(g.building)) g.count = 0;   // no endgame building yet
  for (const b of [B('Assembly Plant'), B('Mine'), B('Smelter')]) delete st.building_pool[0][b];
  st.layouts = {};
  st.stock[0][I('Wired Frame')] = 0;   // no Refinery prototype yet: the Refinery start (checked first) waits
  return st;
}
const FIN = () => ({ finished: true, E: [] });

(async () => {
  let { cp } = F.load(['cp-lab', 'cp-cadence', 'cp-endgame']);
  let X = cp._endgame;

  await t('endgame loads after cadence, on by default in Xeraphire; with no E1-E5 it only waits', () => {
    assert.ok(cp.directors().includes('endgame'));
    assert.strictEqual(cp.cfg.dir_endgame, true);
    const d0 = cp._decide(view(cp, plain()), F.ctxOf({ tick: T0 }));
    assert.ok(d0.waits.some((w) => /^endgame: end conditions/.test(w)), d0.waits.join(' | '));
    cp.importCfg({ dir_endgame: false });
    const d = cp._decide(view(cp, plain()), F.ctxOf({ tick: T0 }));
    assert.ok(d.waits.includes('endgame: off'), d.waits.join(' | '));
    assert.ok(!d.actions.some((a) => a.director === 'endgame'));
    const r = X.endgameDecide(view(cp, endCorp()), F.ctxOf(), { finished: false, E: [{ ok: false }] });
    assert.ok(!r.action); assert.match(r.wait, /E1-E5 not all true/);
    assert.deepStrictEqual(r.readout.checklist.map((c) => c.item), ['Iron Frame', 'Wired Frame', 'Copper Wire', 'Copper Ore']);
    cp.importCfg({ dir_endgame: true });
  });

  await t('endgame (D6): Assembly Plant first, its gates (kit, cash, acres above the buffer), and the Refinery CD need from the start', () => {
    const st = endCorp(), out = FIN();
    const r = X.endgameDecide(view(cp, st), F.ctxOf(), out);
    assert.strictEqual(out.cdNeed.name, 'Refinery', 'the CD need is published before the builds');
    const types = r.action.steps.map((s) => s.msg.type);
    assert.deepStrictEqual(types.slice(-2), ['BuyBuilding', 'CreateGroup']);
    assert.strictEqual(r.action.steps.at(-2).msg.building, B('Assembly Plant'));
    assert.strictEqual(r.action.steps.at(-1).msg.name, 'Assemble Wired Frame');
    assert.ok(r.action.hold);
    const v = view(cp, st), short = cp.cfg.bufferAcres + 5 - v.freeAcres;
    if (short > 0) assert.deepStrictEqual(r.action.steps[0].msg, { type: 'BuyLand', amount: short, region: 0 }); else assert.strictEqual(types[0], 'BuyBuilding');
    // E4 at the end: no acre above the CD-farm buffer is free, so the plant's 5 acres are bought in the same held action
    const tight = endCorp(); tight.land_bought[0] += cp.cfg.bufferAcres - view(cp, tight).freeAcres;
    assert.strictEqual(view(cp, tight).freeAcres, cp.cfg.bufferAcres);
    const rl = X.endgameDecide(view(cp, tight), F.ctxOf(), FIN());
    assert.deepStrictEqual(rl.action.steps[0].msg, { type: 'BuyLand', amount: 5, region: 0 });
    assert.deepStrictEqual(rl.action.steps.slice(1).map((s) => s.msg.type), ['BuyBuilding', 'CreateGroup']);
    tight.items[F.MONEY] = globalThis.idleCore.planner.price(CAT.buildings.find((b) => b.name === 'Assembly Plant').cost, 0, 0);   // the plant's price alone, short of land + bills
    assert.match(X.endgameDecide(view(cp, tight), F.ctxOf(), FIN()).wait, /^Assembly Plant: cash .* \+ 5 acre\(s\) \$/);
    // free acres above the buffer: no BuyLand
    const roomy = endCorp(); roomy.land_bought[0] += Math.max(0, short) + 5;
    assert.strictEqual(X.endgameDecide(view(cp, roomy), F.ctxOf(), FIN()).action.steps[0].msg.type, 'BuyBuilding');
    const poor = endCorp(); poor.items[F.MONEY] = 100;
    assert.match(X.endgameDecide(view(cp, poor), F.ctxOf(), FIN()).wait, /^Assembly Plant: cash .* \(money floor \+/);
    const noKit = endCorp(); noKit.stock[0][I('Iron Frame')] = 0;
    assert.match(X.endgameDecide(view(cp, noKit), F.ctxOf(), FIN()).wait, /^Assembly Plant: kit short: \d+ Iron Frame/);
    // an Assembly Plant you own already counts; one on another recipe is left to you
    const own = endCorp(); own.groups[900] = { building: B('Assembly Plant'), region: 0, count: 1, recipe: Rc('Assemble Wired Frame') };
    assert.strictEqual(X.endgameDecide(view(cp, own), F.ctxOf(), FIN()).action.id, 'eg:floor:' + Rc('Mine Copper Ore'));
  });

  await t('endgame (D6): through the fake server, each step waits on the one before it, then the stock gates, then the Refinery', () => {
    const st = endCorp();
    const { cp: c, w } = F.boot(st, { deals: [], catalog: CAT, modules: ['cp-lab', 'cp-cadence', 'cp-endgame'] });
    const ctx = F.ctxOf(), seq = [];
    // targets met: once built, the gates pause every endgame group
    st.stock[0][I('Copper Ore')] = 5000; st.stock[0][I('Copper Wire')] = 500; st.stock[0][I('Wired Frame')] = 20;
    for (let i = 0; i < 30; i++) {
      c._endgame.egContext(c._view(st, CAT, []), ctx);
      const r = c._endgame.endgameDecide(c._view(st, CAT, []), ctx, FIN());
      if (!r.action) { seq.push('wait: ' + r.wait); break; }
      for (const s of r.action.steps) { w.ws.send(JSON.stringify(s.msg)); assert.ok(s.until(c._view(st, CAT, [])), r.action.id + ' applied'); }
      seq.push(r.action.steps.map((s) => s.msg.type + (s.msg.type === 'EditLayout' || s.msg.type === 'SetRecipe' ? ':' + CAT.recipes.find((x) => x.id === s.msg.recipe).name : s.msg.type === 'BuyBuilding' ? ':' + CAT.buildings.find((x) => x.id === s.msg.building).name : s.msg.type === 'SetPaused' ? ':' + s.msg.paused : '')).filter((x) => x !== 'BuyLand').join(' '));
    }
    // C1: CD and the Wired Frames in hand start the Refinery first; the builds and gates follow while it researches
    assert.deepStrictEqual(seq, [
      'StartTech',
      'BuyBuilding:Assembly Plant CreateGroup', 'SetRecipe:Assemble Wired Frame',
      'EditLayout:Mine Copper Ore', 'BuyBuilding:Mine CreateGroup', 'SetRecipe:Mine Copper Ore',
      'BuyBuilding:Mine AssignBuildings', 'BuyBuilding:Mine AssignBuildings', 'BuyBuilding:Mine AssignBuildings', 'BuyBuilding:Mine AssignBuildings',
      'EditLayout:Draw Copper Wire', 'BuyBuilding:Smelter CreateGroup', 'SetRecipe:Draw Copper Wire',
      'SetPaused:true', 'SetPaused:true', 'SetPaused:true', 'wait: Refinery: research running',
    ], seq.join('\n'));
    assert.strictEqual(st.research.building, B('Refinery'));
    const mines = Object.values(st.groups).filter((g) => g.recipe === Rc('Mine Copper Ore'));
    assert.strictEqual(mines.reduce((a, g) => a + g.count, 0), X.MINES_PER_SMELTER);
    assert.strictEqual(ctx.mem('endgame').get().egMine.length, 3);
    F.unload();
    ({ cp } = F.load(['cp-lab', 'cp-cadence', 'cp-endgame'])); X = cp._endgame;   // the pure tests below need a loaded core again
  });

  await t('endgame (D6): a later step never runs before an earlier one: Mines wait for the Wire Frame group, the Smelter for 5 Mines', () => {
    const st = endCorp();
    st.groups[900] = { building: B('Assembly Plant'), region: 0, count: 1, recipe: null, name: 'Assemble Wired Frame' };
    assert.deepStrictEqual(X.endgameDecide(view(cp, st), F.ctxOf(), FIN()).action.steps[0].msg, { type: 'SetRecipe', group: 900, recipe: Rc('Assemble Wired Frame') });
    st.groups[900].recipe = Rc('Assemble Wired Frame');
    st.layouts[Rc('Mine Copper Ore')] = { fx: { rate: 3 } };
    st.groups[901] = { building: B('Mine'), region: 0, count: 4, recipe: Rc('Mine Copper Ore') };
    const r = X.endgameDecide(view(cp, st), F.ctxOf(), FIN());
    assert.strictEqual(r.action.steps.find((s) => s.msg.type === 'BuyBuilding').msg.building, B('Mine'));
    assert.match(r.action.text, /Mine \(Mine Copper Ore\) 5\/5/);
    // Mines already running without the floor: left to you, nothing bought on the wrong floor
    delete st.layouts[Rc('Mine Copper Ore')];
    assert.match(X.endgameDecide(view(cp, st), F.ctxOf(), FIN()).wait, /manual: apply the x3 merge floor to Mine Copper Ore/);
    // C1: with CD and the 6 Wired Frames in hand the Refinery starts first, whatever the build steps wait for
    st.stock[0][I('Wired Frame')] = 6;
    assert.deepStrictEqual(X.endgameDecide(view(cp, st), F.ctxOf(), FIN()).action.steps[0].msg, { type: 'StartTech', building: B('Refinery'), region: 0 });
    st.research = { building: B('Oil Rig') };   // slot busy: the build steps go on
    assert.match(X.endgameDecide(view(cp, st), F.ctxOf(), FIN()).wait, /manual: apply the x3 merge floor/);
  });

  await t('endgame stock gates (D6): copper and wire groups pause only when every target they feed is met, resume below; yours stay yours', () => {
    const st = endCorp();
    st.groups[900] = { building: B('Assembly Plant'), region: 0, count: 1, recipe: Rc('Assemble Wired Frame') };
    st.groups[901] = { building: B('Mine'), region: 0, count: 5, recipe: Rc('Mine Copper Ore') };
    st.groups[902] = { building: B('Smelter'), region: 0, count: 1, recipe: Rc('Draw Copper Wire') };
    const ctx = F.ctxOf(), m = ctx.mem('endgame');
    const gate = () => X.gateStep(view(cp, st), ctx);
    const set = (ore, wire, wf) => { st.stock[0][I('Copper Ore')] = ore; st.stock[0][I('Copper Wire')] = wire; st.stock[0][I('Wired Frame')] = wf; };
    set(5000, 50, 5);                                             // ore met, wire and frames below: every group runs
    assert.strictEqual(gate(), null);
    set(5000, 500, 5);                                            // ore and wire met, frames below: still all run (all feed Wired Frame)
    assert.strictEqual(gate(), null);
    set(100, 50, 12);                                             // frames met: only the Assembly Plant pauses
    let r = gate();
    assert.deepStrictEqual(r.action.steps[0].msg, { type: 'SetPaused', group: 900, paused: true });
    st.groups[900].paused = true; r.action.steps[0].until(view(cp, st));
    assert.deepStrictEqual(m.get().egMine, [900]);
    assert.strictEqual(gate(), null, 'Mines and Smelter keep running: ore and wire are below');
    set(5000, 200, 12);                                           // everything met: Smelter, then Mines
    r = gate(); assert.strictEqual(r.action.steps[0].msg.group, 902);
    st.groups[902].paused = true; r.action.steps[0].until(view(cp, st));
    r = gate(); assert.strictEqual(r.action.steps[0].msg.group, 901);
    st.groups[901].paused = true; r.action.steps[0].until(view(cp, st));
    assert.deepStrictEqual([...m.get().egMine].sort(), [900, 901, 902]);
    set(5000, 199, 12);                                           // wire below: the Smelter and the Mines come back, the Assembly Plant stays
    r = gate(); assert.deepStrictEqual(r.action.steps[0].msg, { type: 'SetPaused', group: 902, paused: false });
    st.groups[902].paused = false; r.action.steps[0].until(view(cp, st));
    r = gate(); assert.deepStrictEqual(r.action.steps[0].msg, { type: 'SetPaused', group: 901, paused: false });
    st.items[F.MONEY] = 0;
    assert.match(gate().wait, /stock gate: resume group 901 waits: cash/);
    st.items[F.MONEY] = 1e12;
    // you resume the Assembly Plant by hand: hands off from then on, even with frames at target
    st.groups[900].paused = false;
    X.egContext(view(cp, st), ctx);
    assert.ok(m.get().egUser.includes(900) && !m.get().egMine.includes(900));
    set(5000, 500, 50);
    assert.ok(![900].includes(gate()?.action?.steps[0].msg.group));
    // a group paused by someone else is not resumed by the gate
    st.groups[903] = { building: B('Smelter'), region: 0, count: 1, recipe: Rc('Draw Copper Wire'), paused: true };
    set(0, 0, 0);
    for (let i = 0; i < 3; i++) { const a = gate()?.action; if (!a) break; assert.notStrictEqual(a.steps[0].msg.group, 903); const g = st.groups[a.steps[0].msg.group]; g.paused = a.steps[0].msg.paused; a.steps[0].until(view(cp, st)); }
  });

  await t('endgame: with steps 1-4 in place and targets unmet, the Refinery start waits for its prototype and 750,000 CD, then StartTech', () => {
    const st = endCorp();
    st.groups[900] = { building: B('Assembly Plant'), region: 0, count: 1, recipe: Rc('Assemble Wired Frame') };
    st.groups[901] = { building: B('Mine'), region: 0, count: 5, recipe: Rc('Mine Copper Ore') };
    st.groups[902] = { building: B('Smelter'), region: 0, count: 1, recipe: Rc('Draw Copper Wire') };
    for (const r of ['Mine Copper Ore', 'Draw Copper Wire']) st.layouts[Rc(r)] = { fx: { rate: 3 } };
    st.stock[0][I('Copper Ore')] = 0; st.stock[0][I('Copper Wire')] = 0;
    st.stock[0][I('Wired Frame')] = 5;
    assert.match(X.endgameDecide(view(cp, st), F.ctxOf(), FIN()).wait, /^Refinery: need 1 more Wired Frame/);
    st.stock[0][I('Wired Frame')] = 6; st.items[F.CD] = 700000;
    const w7 = X.endgameDecide(view(cp, st), F.ctxOf(), FIN());
    assert.ok(!w7.action); assert.match(w7.wait, /^Refinery: 700,000 \/ 750,000 CD/);
    st.items[F.CD] = 800000;
    assert.deepStrictEqual(X.endgameDecide(view(cp, st), F.ctxOf(), FIN()).action.steps[0].msg, { type: 'StartTech', building: B('Refinery'), region: 0 });
  });

  await t('endgame gates: no stranded pause: before E1-E5 hold only the resume half runs; with the endgame off every group it paused comes back', () => {
    const st = endCorp();
    st.groups[900] = { building: B('Assembly Plant'), region: 0, count: 1, recipe: Rc('Assemble Wired Frame'), paused: true };
    st.groups[902] = { building: B('Smelter'), region: 0, count: 1, recipe: Rc('Draw Copper Wire'), paused: true };
    st.groups[903] = { building: B('Smelter'), region: 0, count: 1, recipe: Rc('Draw Copper Wire'), paused: true };   // paused by someone else
    const ctx = F.ctxOf({ tick: T0 });
    ctx.mem('endgame').set({ egMine: [900, 902] });
    const NOT = { finished: false, E: [{ ok: false }] };
    st.stock[0][I('Wired Frame')] = 50; st.stock[0][I('Copper Wire')] = 0;   // frames met (900 stays paused), wire below (902 resumes)
    let r = X.endgameDecide(view(cp, st), ctx, NOT);
    assert.deepStrictEqual(r.action.steps[0].msg, { type: 'SetPaused', group: 902, paused: false });
    st.groups[902].paused = false; r.action.steps[0].until(view(cp, st));
    r = X.endgameDecide(view(cp, st), ctx, NOT);
    assert.ok(!r.action, 'nothing is paused before E1-E5 hold, and 900 stays (its target is met)'); assert.match(r.wait, /E1-E5 not all true/);
    st.groups[902].paused = true; ctx.mem('endgame').set({ egMine: [900, 902] });
    st.stock[0][I('Copper Wire')] = 1e6;
    // with dir_endgame off: through decide, the director resumes the gate's groups even at target, never one it did not pause
    cp.importCfg({ dir_endgame: false });
    assert.strictEqual(cp.cfg.dir_endgame, false);
    const seen = [];
    for (let i = 0; i < 4; i++) {
      const a = cp._decide(view(cp, st), ctx).actions.find((x) => x.director === 'endgame');
      if (!a) break;
      seen.push(a.steps[0].msg.group); st.groups[a.steps[0].msg.group].paused = false; a.steps[0].until(view(cp, st));
    }
    assert.deepStrictEqual(seen.sort(), [900, 902]);
    assert.ok(st.groups[903].paused);
    assert.deepStrictEqual(ctx.mem('endgame').get().egMine, []);
  });

  await t('endgame floors: an EditLayout the server did not apply waits cfg.floorRetryMin before the next try', () => {
    const st = endCorp();
    st.groups[900] = { building: B('Assembly Plant'), region: 0, count: 1, recipe: Rc('Assemble Wired Frame') };
    const mem = F.ctxOf().mem, ctx = (min) => F.ctxOf({ mem, now: Date.now() + min * 60000 });   // until() stamps Date.now(), as buildout's floorStep
    const a = X.endgameDecide(view(cp, st), ctx(0), FIN()).action;
    assert.strictEqual(a.id, 'eg:floor:' + Rc('Mine Copper Ore'));
    assert.strictEqual(a.steps[0].until(view(cp, st)), false);   // not applied
    assert.ok(mem('endgame').get().floorFail[Rc('Mine Copper Ore')] != null);
    assert.strictEqual(cp.cfg.floorRetryMin ?? 10, 10);
    const w = X.endgameDecide(view(cp, st), ctx(4), FIN());
    assert.ok(!w.action); assert.match(w.wait, /did not apply the x3 merge floor: retry in/);
    mem('endgame').set({ floorFail: { [Rc('Mine Copper Ore')]: Date.now() - 10 * 60000 } });
    const b = X.endgameDecide(view(cp, st), ctx(0), FIN()).action;
    assert.strictEqual(b.id, 'eg:floor:' + Rc('Mine Copper Ore'), 'tried again after 10 min');
    st.layouts[Rc('Mine Copper Ore')] = { fx: { rate: 3 } };
    assert.ok(b.steps[0].until(view(cp, st)));
    assert.strictEqual(mem('endgame').get().floorFail[Rc('Mine Copper Ore')], null);
  });

  await t('endgame floors: a failed Mine floor does not block the Smelter floor (the retry wait is per recipe)', () => {
    const st = endCorp();
    st.groups[900] = { building: B('Assembly Plant'), region: 0, count: 1, recipe: Rc('Assemble Wired Frame') };
    const mem = F.ctxOf().mem, ctx = F.ctxOf({ mem, now: Date.now() });
    const mine = X.endgameDecide(view(cp, st), ctx, FIN()).action;
    assert.strictEqual(mine.id, 'eg:floor:' + Rc('Mine Copper Ore'));
    assert.strictEqual(mine.steps[0].until(view(cp, st)), false);   // the Mine floor is not applied: its retry window opens
    st.layouts[Rc('Mine Copper Ore')] = { fx: { rate: 3 } };       // later the 5 Mines run on a floor
    st.groups[901] = { building: B('Mine'), region: 0, count: 5, recipe: Rc('Mine Copper Ore') };
    const smelt = X.endgameDecide(view(cp, st), ctx, FIN());
    assert.strictEqual(smelt.action?.id, 'eg:floor:' + Rc('Draw Copper Wire'), smelt.wait);
  });

  await t('endgame: no pending investment for E5 (the buildings come after the gate)', () => {
    const ctx = F.ctxOf({ tick: T0 });
    cp._decide(view(cp, endCorp()), ctx);
    assert.ok(!(ctx.pendingInvest ?? []).some((p) => /Assembly|Mine|Smelter|endgame/i.test(p.what)), JSON.stringify(ctx.pendingInvest));
  });

  await t('truck-chain: solveChain computes bottom-up topological order and exact counts, maxTier scales to Heartland cap', () => {
    globalThis.localStorage = F.mem({ 'earlyGame.v2': JSON.stringify({ cfg: { plan: 'truck-chain' } }) });
    try {
      const { cp: tc } = F.load(['cp-lab', 'cp-cadence', 'cp-endgame']);
      assert.strictEqual(tc.cfg.dir_endgame, true, 'endgame on by default for truck-chain');
      const st = endCorp();
      st.unlocked_buildings = CAT.buildings.map((b) => b.id);
      const v = view(tc, st);
      const nodes = tc._endgame.solveChain(v, 1);
      assert.strictEqual(nodes.length, 31, 'all 31 Truck chain recipes');
      assert.strictEqual(nodes.at(-1).rn, 'Assemble Truck', 'Assemble Truck is last in topological order');
      const idxOf = Object.fromEntries(nodes.map((n, i) => [n.item, i]));
      for (const n of nodes) {
        for (const inp of n.r.inputs ?? []) {
          const inName = v.C.items[inp.item]?.name;
          assert.ok(idxOf[inName] < idxOf[n.item], inName + ' must precede ' + n.item);
        }
      }
      const byItem = Object.fromEntries(nodes.map((n) => [n.item, n]));
      assert.strictEqual(byItem['Iron Ore'].want, 8, '8 Iron Ore Mines at x3');
      assert.strictEqual(byItem.Coal.want, 5, '5 Coal Mines at x3');
      assert.strictEqual(byItem.Rubber.want, 2, '2 Rubber Refineries at x1');
      assert.strictEqual(byItem.Truck.want, 1, '1 Truck Assembly Plant at x1');
      assert.strictEqual(nodes.reduce((a, n) => a + n.acres, 0), 129, '129 total acres for 1 Truck/h');

      // Empty Heartland (360 cap - 2 buffer = 358 usable) fits 4 Trucks/h (322 acres); fixed Retail/Lab reduces maxTier accordingly
      const empty = plain();
      empty.groups = {}; empty.building_pool = { 0: {} }; empty.layouts = {};
      assert.strictEqual(tc._endgame.maxTier(view(tc, empty)), 4, 'empty 360-acre Heartland fits 4 Trucks/h');
      // Upgrading Refinery & Assembly Plant layouts raises maxTier above 4
      for (const r of CAT.recipes) empty.layouts[r.id] = { fx: { rate: 3 } };
      assert.ok(tc._endgame.maxTier(view(tc, empty)) > 4, 'upgraded Refinery/Assembly layouts raise maxTier');
    } finally { F.unload(); }
  });

  await t('truck-chain: scaleDecide unlocks Refinery, builds bottom-up with floors, and reclaims furniture slots at 360-acre cap', () => {
    globalThis.localStorage = F.mem({ 'earlyGame.v2': JSON.stringify({ cfg: { plan: 'truck-chain' } }) });
    try {
      const st = endCorp();
      st.unlocked_buildings = CAT.buildings.filter((b) => b.name !== 'Refinery').map((b) => b.id);
      st.stock[0][I('Wired Frame')] = 6;
      const { cp: tc, w } = F.boot(st, { deals: [], catalog: CAT, modules: ['cp-lab', 'cp-cadence', 'cp-endgame'] });
      const ctx = F.ctxOf();
      // 1. Starts Refinery research first when CD + prototype ready
      const r1 = tc._endgame.endgameDecide(view(tc, st), ctx, FIN());
      assert.strictEqual(r1.action?.steps[0].msg.type, 'StartTech');
      assert.strictEqual(r1.action?.steps[0].msg.building, B('Refinery'));
      for (const s of r1.action.steps) w.ws.send(JSON.stringify(s.msg));
      st.unlocked_buildings.push(B('Refinery'));
      st.research = null;

      // 2. With Refinery unlocked and Heartland at 360 acres full of Make Bench Workshops + pooled Farms, reclaims before buying
      st.land_bought[0] = 360 - 25;
      st.groups = { 950: { building: B('Workshop'), region: 0, count: 179, recipe: Rc('Make Bench'), name: 'Make Bench' } };
      st.building_pool = { 0: { [B('Farm')]: 1 } };
      // Give plenty of stock/cash for builds & kits
      for (const it of CAT.items) st.stock[0][it.id] = 1e6;
      const rFloor = tc._endgame.endgameDecide(view(tc, st), ctx, FIN());
      assert.strictEqual(rFloor.action?.steps[0].msg.type, 'EditLayout', 'applies floor before first building');
      for (const s of rFloor.action.steps) w.ws.send(JSON.stringify(s.msg));

      const rDemolish = tc._endgame.endgameDecide(view(tc, st), ctx, FIN());
      assert.strictEqual(rDemolish.action?.steps[0].msg.type, 'DemolishBuilding', 'demolishes non-needed pool building first');
      assert.strictEqual(rDemolish.action?.steps[0].msg.building, B('Farm'));
      for (const s of rDemolish.action.steps) w.ws.send(JSON.stringify(s.msg));

      const rUnassign = tc._endgame.endgameDecide(view(tc, st), ctx, FIN());
      assert.strictEqual(rUnassign.action?.steps[0].msg.type, 'UnassignBuildings', 'unassigns Make Bench when pool is empty');
      assert.strictEqual(rUnassign.action?.steps[0].msg.group, 950);
    } finally { F.unload(); }
  });

  await t('power-grid: powerGridPlan enforces 3:2 Coal Mine : Power Plant ratio and scales to Heartland 360-acre cap', () => {
    globalThis.localStorage = F.mem({ 'earlyGame.v2': JSON.stringify({ cfg: { plan: 'power-grid' } }) });
    try {
      const { cp: pg } = F.load(['cp-buildout', 'cp-lab', 'cp-cadence', 'cp-endgame']);
      assert.strictEqual(pg.cfg.dir_endgame, true, 'endgame on by default for power-grid');
      assert.strictEqual(pg.cfg.dir_buildout, false, 'buildout off by default for power-grid');
      const st = plain();
      st.groups = {
        1: { building: B('Lumber Camp'), region: 0, count: 1, recipe: Rc('Fell Wood'), equipped: 1 },
        2: { building: B('Sawmill'), region: 0, count: 1, recipe: Rc('Saw Planks'), equipped: 1 },
        3: { building: B('Workshop'), region: 0, count: 1, recipe: Rc('Assemble Wooden Frame'), equipped: 1 },
        4: { building: B('Mine'), region: 0, count: 1, recipe: Rc('Mine Iron Ore'), equipped: 1 },
        5: { building: B('Quarry'), region: 0, count: 1, recipe: Rc('Quarry Limestone'), equipped: 1 },
        6: { building: B('Smelter'), region: 0, count: 1, recipe: Rc('Roll Iron Sheet'), equipped: 1 },
        7: { building: B('Kiln'), region: 0, count: 1, recipe: Rc('Mix Concrete'), equipped: 1 },
        8: { building: B('Power Plant'), region: 0, count: 2, recipe: Rc('Burn Coal'), equipped: 2 },
        9: { building: B('Mine'), region: 0, count: 3, recipe: Rc('Mine Coal'), equipped: 3 },
      };
      st.building_pool = { 0: {} };
      st.layouts = { [Rc('Burn Coal')]: { fx: { rate: 2 } }, [Rc('Mine Coal')]: { fx: { rate: 3 } } };
      const plan = pg._endgame.powerGridPlan(view(pg, st), F.ctxOf({ tick: T0 }));
      assert.strictEqual(plan.mwPerPlant, 50, 'Power Plant at x2 generates 50 MW');
      assert.strictEqual(plan.coalPerPlantH, 360, 'Power Plant at x2 burns 360 Coal/h');
      assert.strictEqual(plan.coalPerMineH, 240, 'Coal Mine at x3 produces 240 Coal/h');
      assert.strictEqual(plan.needMinesNow, 3, '2 Power Plants require 3 Coal Mines (3:2 ratio)');
      assert.strictEqual(plan.needMinesNext, 5, '3rd Power Plant requires 5 Coal Mines');
      assert.strictEqual(plan.maxPlants, 57, '360-acre Heartland fits 57 Power Plants with support core');
      assert.strictEqual(plan.maxMines, 86, '57 Power Plants pair with 86 Coal Mines');
      assert.ok(plan.safeSellableMw >= 90, '2 x2 plants (100 MW) minus Smelter (1 MW) and reserve (5 MW) leaves >= 94 MW sellable');
    } finally { F.unload(); }
  });

  await t('power-grid: powerGridDecide builds Coal Mines first, gates PostGridOffer on Coal buffer, posts once, and reclaims at 360-acre cap', () => {
    globalThis.localStorage = F.mem({ 'earlyGame.v2': JSON.stringify({ cfg: { plan: 'power-grid' } }) });
    try {
      const st = endCorp();
      st.unlocked_buildings = CAT.buildings.map((b) => b.id);
      for (const it of CAT.items) st.stock[0][it.id] = 1e5;
      st.stock[0][I('Coal')] = 0; // no Coal buffer yet
      st.groups = {
        1: { building: B('Lumber Camp'), region: 0, count: 1, recipe: Rc('Fell Wood'), equipped: 1 },
        2: { building: B('Sawmill'), region: 0, count: 1, recipe: Rc('Saw Planks'), equipped: 1 },
        3: { building: B('Workshop'), region: 0, count: 1, recipe: Rc('Assemble Wooden Frame'), equipped: 1 },
        4: { building: B('Mine'), region: 0, count: 1, recipe: Rc('Mine Iron Ore'), equipped: 1 },
        5: { building: B('Quarry'), region: 0, count: 1, recipe: Rc('Quarry Limestone'), equipped: 1 },
        6: { building: B('Smelter'), region: 0, count: 1, recipe: Rc('Roll Iron Sheet'), equipped: 1 },
        7: { building: B('Kiln'), region: 0, count: 1, recipe: Rc('Mix Concrete'), equipped: 1 },
        8: { building: B('Power Plant'), region: 0, count: 1, recipe: Rc('Burn Coal'), equipped: 1 },
      };
      st.layouts = { [Rc('Burn Coal')]: { fx: { rate: 2 } } };
      const { cp: pg, w } = F.boot(st, { deals: [], catalog: CAT, modules: ['cp-lab', 'cp-cadence', 'cp-endgame'] });
      const ctx = F.ctxOf({ tick: T0, contracts: [] });

      // 1. With 1 Power Plant (needs 2 Coal Mines) and 0 Coal Mines: applies mineX3 floor, then builds 2 Coal Mines
      const rFloor = pg._endgame.endgameDecide(view(pg, st), ctx, FIN());
      assert.strictEqual(rFloor.action?.steps[0].msg.type, 'EditLayout', 'applies mineX3 floor before first Coal Mine');
      assert.strictEqual(rFloor.action?.steps[0].msg.recipe, Rc('Mine Coal'));
      for (const s of rFloor.action.steps) w.ws.send(JSON.stringify(s.msg));
      st.layouts[Rc('Mine Coal')] = { fx: { rate: 3 } };

      const rMine1 = pg._endgame.endgameDecide(view(pg, st), ctx, FIN());
      assert.strictEqual(rMine1.action?.steps.find((s) => s.msg.type === 'BuyBuilding')?.msg.building, B('Mine'), 'builds 1st Coal Mine before selling or adding plants');
      for (const s of rMine1.action.steps) w.ws.send(JSON.stringify(s.msg));
      const rMine1Rec = pg._endgame.endgameDecide(view(pg, st), ctx, FIN());
      if (rMine1Rec.action?.steps[0].msg.type === 'SetRecipe') for (const s of rMine1Rec.action.steps) w.ws.send(JSON.stringify(s.msg));

      const rMine2 = pg._endgame.endgameDecide(view(pg, st), ctx, FIN());
      assert.strictEqual(rMine2.action?.steps.find((s) => s.msg.type === 'BuyBuilding')?.msg.building, B('Mine'), 'builds 2nd Coal Mine to reach 2/2 needed for x2 Power Plant');
      for (const s of rMine2.action.steps) w.ws.send(JSON.stringify(s.msg));

      // 2. Coal Mines now cover 1st Power Plant, but Coal stock is 0 (< 30 min buffer): scales next Coal Mine instead of posting offer
      const rNoBuffer = pg._endgame.endgameDecide(view(pg, st), ctx, FIN());
      assert.notStrictEqual(rNoBuffer.action?.steps[0].msg.type, 'PostGridOffer', 'does not post power offer while Coal buffer < 30 min');

      // 3. Give >= 30 min Coal buffer (180+ Coal): posts PostGridOffer for safe sellable MW, and does not double-post
      st.stock[0][I('Coal')] = 500;
      const rOffer = pg._endgame.endgameDecide(view(pg, st), ctx, FIN());
      assert.strictEqual(rOffer.action?.steps[0].msg.type, 'PostGridOffer', 'posts PostGridOffer once Coal buffer >= 30 min');
      assert.strictEqual(rOffer.action?.steps[0].msg.utility, 'power');
      assert.strictEqual(rOffer.action?.steps[0].msg.rate, 850);
      assert.ok(rOffer.action?.steps[0].msg.capacity >= 25);
      for (const s of rOffer.action.steps) { w.ws.send(JSON.stringify(s.msg)); assert.ok(s.until(view(pg, st))); }

      const rAfterOffer = pg._endgame.endgameDecide(view(pg, st), ctx, FIN());
      assert.notStrictEqual(rAfterOffer.action?.steps[0].msg.type, 'PostGridOffer', 'does not double-post offer on next tick');

      // 4. When contracts show buyers signed the offered MW, pendingOfferMw drops accordingly
      const postedCap = rOffer.action.steps[0].msg.capacity;
      const ctxSigned = F.ctxOf({
        tick: T0, mem: ctx.mem,
        contracts: [{ id: 1, seller: st.ssi.corp_id, buyer: 99, utility: 'power', amount: postedCap, region: 0, state: 'Active' }],
      });
      const rSigned = pg._endgame.endgameDecide(view(pg, st), ctxSigned, FIN());
      assert.strictEqual(rSigned.readout.powerGrid.soldMw, postedCap);
      assert.strictEqual(rSigned.readout.powerGrid.pendingOfferMw, 0);

      // 5. At 360-acre cap (0 free acres) with pooled Farm + Grow Cotton Farms, demolishes pool first then reclaims Cotton Farms
      st.land_bought[0] = 360 - 25;
      st.groups[960] = { building: B('Farm'), region: 0, count: 338, recipe: Rc('Grow Cotton'), name: 'Grow Cotton' };
      st.building_pool = { 0: { [B('Farm')]: 1 } };
      const rDemolish = pg._endgame.endgameDecide(view(pg, st), ctxSigned, FIN());
      assert.strictEqual(rDemolish.action?.steps[0].msg.type, 'DemolishBuilding', 'demolishes non-needed pool building first at 360-acre cap');
      for (const s of rDemolish.action.steps) w.ws.send(JSON.stringify(s.msg));
      const rReclaim = pg._endgame.endgameDecide(view(pg, st), ctxSigned, FIN());
      assert.strictEqual(rReclaim.action?.steps[0].msg.type, 'UnassignBuildings', 'reclaims Grow Cotton at 360-acre cap once pool is empty');
      assert.strictEqual(rReclaim.action?.steps[0].msg.group, 960);
    } finally { F.unload(); }
  });

  await t('xeraphire lategame: Drafting Bureau unlocks & runs with MD + surplus frames, pauses on MD/frame reserve', () => {
    globalThis.localStorage = F.mem();
    try {
      const { cp: xp } = F.load(['cp-lab', 'cp-cadence', 'cp-endgame']);
      const st = endCorp();
      st.groups[900] = { building: B('Assembly Plant'), region: 0, count: 1, recipe: Rc('Assemble Wired Frame') };
      st.groups[901] = { building: B('Mine'), region: 0, count: 5, recipe: Rc('Mine Copper Ore') };
      st.groups[902] = { building: B('Smelter'), region: 0, count: 1, recipe: Rc('Draw Copper Wire') };
      for (const r of ['Mine Copper Ore', 'Draw Copper Wire']) st.layouts[Rc(r)] = { fx: { rate: 3 } };
      st.items[F.CD] = 10000;
      st.items[I('Manufacturing Data')] = 100000; // below 500k reserve
      st.stock[0][I('Copper Wire')] = 10;
      st.stock[0][I('Wired Frame')] = 30;
      const wLowMd = xp._endgame.endgameDecide(view(xp, st), F.ctxOf(), FIN());
      assert.ok(!/StartTech|eg:buy:Drafting/.test(wLowMd.action?.id ?? ''), 'no Drafting Bureau unlock/build below MD reserve');
      assert.strictEqual(wLowMd.readout.lategame.drafting, 'MD below reserve');

      st.items[I('Manufacturing Data')] = 700000;
      const rTech = xp._endgame.endgameDecide(view(xp, st), F.ctxOf(), FIN());
      assert.strictEqual(rTech.action?.steps[0].msg.type, 'StartTech', 'unlocks Drafting Bureau when MD & frames ready');
      assert.strictEqual(rTech.action?.steps[0].msg.building, B('Drafting Bureau'));

      st.unlocked_buildings.push(B('Drafting Bureau'));
      const rBuy = xp._endgame.endgameDecide(view(xp, st), F.ctxOf(), FIN());
      assert.strictEqual(rBuy.action?.steps.find((s) => s.msg.type === 'BuyBuilding')?.msg.building, B('Drafting Bureau'));

      st.groups[910] = { building: B('Drafting Bureau'), region: 0, count: 2, recipe: Rc('Draft Wired Plans') };
      st.stock[0][I('Wired Frame')] = 12; // at reserve keep (12)
      const rPause = xp._endgame.endgameDecide(view(xp, st), F.ctxOf(), FIN());
      assert.strictEqual(rPause.action?.steps[0].msg.type, 'SetPaused');
      assert.strictEqual(rPause.action?.steps[0].msg.paused, true);
    } finally { F.unload(); }
  });

  await t('xeraphire lategame: achievements default drives Car Vertical Integration; supplyChain, maxCash and allTech modes work', () => {
    globalThis.localStorage = F.mem();
    try {
      const { cp: xp } = F.load(['cp-lab', 'cp-cadence', 'cp-endgame']);
      assert.strictEqual(xp.cfg.lategameGoal, 'achievements');
      const st = endCorp();
      st.unlocked_buildings = CAT.buildings.map((b) => b.id);
      for (const it of CAT.items) st.stock[0][it.id] = 1e6;
      const rAch = xp._endgame.endgameDecide(view(xp, st), F.ctxOf(), FIN());
      assert.ok(rAch.readout.scale, 'achievements goal delegates to Car scaleDecide for #26 Vertical Integration');
      assert.strictEqual(rAch.readout.scale.product, 'Car');

      xp.importCfg({ lategameGoal: 'supplyChain' });
      const rScale = xp._endgame.endgameDecide(view(xp, st), F.ctxOf(), FIN());
      assert.ok(rScale.readout.scale, 'supplyChain goal delegates to scaleDecide');
      assert.strictEqual(rScale.readout.scale.product, 'Car');

      xp.importCfg({ lategameGoal: 'maxCash' });
      const rCash = xp._endgame.endgameDecide(view(xp, st), F.ctxOf(), FIN());
      assert.ok(!rCash.readout.scale, 'maxCash does not build Car scale chain');
      assert.strictEqual(rCash.readout.lategame.goal, 'maxCash');
      assert.strictEqual(rCash.action?.steps.find((s) => s.msg.type === 'EditLayout')?.msg.recipe, Rc('Pump Crude Oil'));

      xp.importCfg({ lategameGoal: 'allTech' });
      st.unlocked_buildings = st.unlocked_buildings.filter((id) => id !== B('Well'));
      const rTech = xp._endgame.endgameDecide(view(xp, st), F.ctxOf(), FIN());
      assert.strictEqual(rTech.action?.steps[0].msg.type, 'StartTech');
      assert.strictEqual(rTech.action?.steps[0].msg.building, B('Well'));
    } finally { F.unload(); }
  });

  await t('achievements module & helpers: unlockedSet, missingGoods, courier #9, allPoints #24, masterRefiner #13, qualityControl #27, power #22/#23, collector #18-#20', () => {
    globalThis.localStorage = F.mem();
    try {
      const { core, cp: xp } = F.load(['cp-lab', 'cp-cadence', 'cp-endgame']);
      assert.deepStrictEqual([...core.achievements.unlockedSet({ achievements: [1, { id: 2 }, 5] })], [1, 2, 5]);
      assert.deepStrictEqual([...core.achievements.unlockedSet({ achievements: { 1: true, 3: 17000, 4: false } })], [1, 3]);
      assert.strictEqual(core.achievements.isUnlocked({ achievements: [13] }, 13), true);

      // #9 Heavy Courier: UpgradeCourier capacity when Dispatch Office + Fuel ready
      const st9 = endCorp();
      st9.achievements = [];
      st9.groups[920] = { building: B('Dispatch Office'), region: 0, count: 1, recipe: null };
      st9.courier_levels = { capacity: 2, turnaround: 0 };
      st9.stock[0][I('Fuel')] = 1000;
      const r9 = xp._endgame.courierAchStep(view(xp, st9));
      assert.deepStrictEqual(r9.action.steps[0].msg, { type: 'UpgradeCourier', track: 'capacity' });

      // #24 All Points: TransferStock to each chartered non-home region
      const st24 = endCorp();
      st24.achievements = [];
      st24.charters = { 1: 1, 2: 1, 3: 1 };
      st24.courier_ready_at = 0;
      st24.shipments = [{ region: 1, returning: false, amount: 1 }];
      st24.stock[0][I('Wood')] = 50;
      const r24 = xp._endgame.allPointsStep(view(xp, st24), F.ctxOf({ tick: 100 }));
      assert.deepStrictEqual(r24.action.steps[0].msg, { type: 'TransferStock', from: 0, to: 2, item: I('Wood'), amount: 1, courier: true });

      // #13 Master Refiner: resumes paused Refinery recipe
      const st13 = endCorp();
      st13.achievements = [12];
      st13.unlocked_buildings.push(B('Refinery'));
      st13.groups[925] = { building: B('Refinery'), region: 0, count: 1, recipe: Rc('Refine Fuel'), paused: true };
      const r13 = xp._endgame.masterRefinerStep(view(xp, st13));
      assert.deepStrictEqual(r13.action.steps[0].msg, { type: 'SetPaused', group: 925, paused: false });

      // #27 Quality Control: pauses Retail Store selling q10 item until >= 1000 held, then resumes
      const st27 = endCorp();
      st27.achievements = [];
      const bkId = I('Bookshelf'), bkRec = Rc('Make Bookshelf');
      st27.recipes = { 2147483648: { id: 2147483648, building: B('Workshop'), inputs: [{ item: I('Planks'), amount: 10 }], outputs: [{ item: bkId, amount: 1 }], ticks: 600, quality: 10 } };
      st27.groups[930] = { building: B('Workshop'), region: 0, count: 2, recipe: 2147483648 };
      st27.groups[931] = { building: B('Retail Store'), region: 0, count: 1, recipe: null, assortment: [bkId], paused: false };
      st27.stock[0][bkId] = 200;
      const ctx27 = F.ctxOf();
      const r27Pause = xp._endgame.qualityControlStep(view(xp, st27), ctx27);
      assert.deepStrictEqual(r27Pause.action.steps[0].msg, { type: 'SetPaused', group: 931, paused: true });
      st27.groups[931].paused = true;
      r27Pause.action.steps[0].until(view(xp, st27));
      st27.stock[0][bkId] = 1000;
      const r27Resume = xp._endgame.qualityControlStep(view(xp, st27), ctx27);
      assert.deepStrictEqual(r27Resume.action.steps[0].msg, { type: 'SetPaused', group: 931, paused: false });

      // #22 Off the Grid: holds autoUtil and sets grid power to 0 MW when own gen covers >= 10 powered groups
      const st22 = endCorp();
      st22.achievements = [23];
      st22.unlocked_buildings.push(B('Power Plant'));
      st22.subscriptions = { 0: { power: 50 } };
      for (let k = 0; k < 10; k++) st22.groups[940 + k] = { building: B('Workshop'), region: 0, count: 1, recipe: Rc('Make Bookshelf'), work: [{ recipe: Rc('Make Bookshelf'), runs: 1 }] };
      st22.groups[955] = { building: B('Power Plant'), region: 0, count: 2, recipe: Rc('Burn Coal'), work: [{ recipe: Rc('Burn Coal'), runs: 4 }] };
      const holds = [];
      const r22 = xp._endgame.powerAchStep(view(xp, st22), F.ctxOf({ tick: 500, contracts: [], mods: { autoUtil: { holdPower: (reg, until) => holds.push([reg, until]) } } }));
      assert.deepStrictEqual(holds, [[0, 1700]]);
      assert.deepStrictEqual(r22.action.steps[0].msg, { type: 'SetSubscription', region: 0, utility: 'power', level: 0 });

      // #18-#20 Collector (self-craft only, never buys from Exchange) using catalog-2026-11-30
      const cat30 = require('fs').existsSync(require('path').join(__dirname, '..', '..', 'scripts', 'core-plan', 'catalog-2026-11-30.json'))
        ? JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'scripts', 'core-plan', 'catalog-2026-11-30.json'), 'utf8'))
        : null;
      if (cat30) {
        const stCol = endCorp();
        stCol.achievements = [];
        stCol.unlocked_buildings = cat30.buildings.map((b) => b.id);
        for (const it of cat30.items) stCol.stock[0][it.id] = 1000;
        const grainId = cat30.items.find((i) => i.name === 'Grain').id;
        stCol.stock[0][grainId] = 0;
        const rCol = xp._endgame.collectorStep(xp._view(stCol, cat30, []), F.ctxOf());
        assert.ok(rCol?.action, 'collector crafts missing raw good');
        assert.ok(rCol.action.steps.every((s) => !['FillOrder', 'PostOrder'].includes(s.msg.type)), 'self-craft only: no Exchange order messages');
        assert.strictEqual(rCol.action.steps.find((s) => s.msg.type === 'BuyBuilding')?.msg.building, cat30.buildings.find((b) => b.name === 'Farm').id);
      }
    } finally { F.unload(); }
  });

  done();
})();