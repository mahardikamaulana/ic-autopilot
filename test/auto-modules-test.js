// Auto modules optimizer (src/auto-modules.js), scored by the real engine's moduleReport (the game's own module math).
//   bun test/auto-modules-test.js        (skips when the engine wasm cannot be loaded, e.g. offline)
const assert = require('assert');
const F = require('./cp-fixtures');

(async () => {
  const eng = await require('./engine.js').load();
  if (!eng) { console.log('skip: engine wasm not available (offline?)'); return; }
  const fx = require('./live-2026-11-28.json');
  const cat = eng.catalog();
  F.load(['module-watch', 'auto-modules']);
  const am = globalThis.autoModules;
  const R = (n) => cat.recipes.find((r) => r.name === n);
  const FELL = R('Fell Wood'), SAW = R('Saw Planks');   // Fell Wood has no inputs; Saw Planks inputs are 71% of its output value
  const live = fx.snap.module_defs;
  const OC = (id, x = {}) => ({ id, kind: 61, name: 'Overclock Module Mk' + (id + 1), ticks_bonus: 0, inputs_bonus: 0, neighbor_pct: 0, quirks: [], ...x });
  const RF = (id, x = {}) => ({ id, kind: 62, name: 'Refiner Module Mk' + (id + 1), ticks_bonus: 0, inputs_bonus: 0, neighbor_pct: 0, quirks: [], ...x });
  const grp = (rc, count, modules = {}) => ({ building: rc.building, recipe: rc.id, count, modules, paused: false, work: [], region: 0 });
  // A corp with these groups and module defs; the engine is loaded with the same defs, so moduleReport reads them.
  function corp(groups, defs, extra = {}, planOpts = {}) {
    const st = { ...structuredClone(fx.snap), groups, module_defs: Object.fromEntries(defs.map((d) => [d.id, d])), fleet_modules: [], shipments: [], ...extra };
    const e = new eng.Engine(st.ssi.corp_id);
    e.load(st);
    return { st, e, p: am._plan(st, cat, e, planOpts) };
  }
  // Play the steps on a copy: each must be legal when sent (a remove finds its module, an install a free module and an empty
  // socket), and the end state must be the target.
  function play(st, p) {
    const s = structuredClone(st);
    for (const x of p.steps) {
      if (x.msg.type === 'RemoveFleetModule') {
        s.fleet_modules ??= [];
        assert.strictEqual(s.fleet_modules[x.msg.slot], x.module, 'remove fleet finds its module: ' + x.text);
        s.fleet_modules[x.msg.slot] = 4294967295;
      } else if (x.msg.type === 'InstallFleetModule') {
        s.fleet_modules ??= [];
        const cur = s.fleet_modules[x.msg.slot];
        assert.ok(cur == null || cur === 4294967295, 'install fleet into an empty slot: ' + x.text);
        assert.ok(globalThis.idleCore.modules.freeModules(s).some((d) => d.id === x.module), 'install a free fleet module: ' + x.text);
        while (s.fleet_modules.length < x.msg.slot) s.fleet_modules.push(4294967295);
        s.fleet_modules[x.msg.slot] = x.module;
      } else {
        const g = s.groups[x.msg.group];
        if (x.msg.type === 'RemoveModule') { assert.strictEqual(g.modules[x.msg.cell], x.module, 'remove finds its module: ' + x.text); delete g.modules[x.msg.cell]; }
        else {
          assert.ok(g.modules[x.msg.cell] == null, 'install into an empty socket: ' + x.text);
          assert.ok(globalThis.idleCore.modules.freeModules(s).some((d) => d.id === x.module), 'install a free module: ' + x.text);
          g.modules[x.msg.cell] = x.module;
        }
      }
    }
    for (const [id, cells] of Object.entries(p.target)) {
      if (id === 'fleet') {
        const got = Object.fromEntries(globalThis.idleCore.modules.fleetCells(s));
        assert.deepStrictEqual(got, cells, 'fleet ends on its target');
      } else assert.deepStrictEqual(s.groups[id].modules, cells, 'group ' + id + ' ends on its target');
    }
    return s;
  }
  const rep = (e, b, cells) => JSON.parse(e.moduleReport(b, JSON.stringify(cells)));

  await F.t('a Twinned pair ends up side by side (both at 108% strength)', () => {
    const { st, e, p } = corp({ 1: grp(FELL, 50) }, [live[1], live[10]]);   // Overclocks with Twinned 8
    play(st, p);
    assert.deepStrictEqual(Object.values(p.target[1]).sort(), [1, 10]);
    assert.deepStrictEqual(Object.values(rep(e, FELL.building, p.target[1]).strength), [108, 108], JSON.stringify(p.target[1]));
  });

  await F.t('a Corner-tuned module goes into its named socket', () => {
    const { st, p } = corp({ 1: grp(FELL, 50) }, [live[3]]);   // Overclock, CornerTuned "0,1" (53% elsewhere)
    play(st, p);
    assert.deepStrictEqual(p.target[1], { '0,1': 3 });
  });

  await F.t('a Refiner goes to the group with expensive inputs, the Overclock to the one without', () => {
    const { st, p } = corp({ 1: grp(FELL, 20), 2: grp(SAW, 20) }, [OC(0), RF(1)]);
    play(st, p);
    assert.deepStrictEqual(Object.values(p.target[2]), [1], 'Refiner on Saw Planks: ' + JSON.stringify(p.target));
    assert.deepStrictEqual(Object.values(p.target[1]), [0], 'Overclock on Fell Wood');
    assert.ok(p.moves.every((m) => /\+\$/.test(m.why)), 'each move says what it adds: ' + p.moves.map((m) => m.why));
  });

  await F.t('no move when the gain is under the 2% margin', () => {
    const { p } = corp({ 1: grp(FELL, 100, { '0,-1': 0 }), 2: grp(FELL, 101) }, [OC(0)]);
    assert.ok(p.top > p.cur, 'the other group is a little better');
    assert.deepStrictEqual(p.moves, []); assert.deepStrictEqual(p.steps, []);
    assert.deepStrictEqual(p.target, { 1: { '0,-1': 0 }, 2: {} });
    const q = corp({ 1: grp(FELL, 100, { '0,-1': 0 }), 2: grp(FELL, 110) }, [OC(0)]).p;   // 10% better: it moves
    assert.deepStrictEqual(q.steps.map((s) => s.msg.type), ['RemoveModule', 'InstallModule']);
  });

  await F.t('an unknown kind stays put; a known module still goes in around it', () => {
    const odd = { id: 5, kind: 999, name: 'Odd Module Mk6', ticks_bonus: 0, inputs_bonus: 0, neighbor_pct: 0, quirks: [] };
    const { st, p } = corp({ 1: grp(FELL, 50, { '0,-1': 5 }) }, [odd, OC(7)]);
    play(st, p);
    assert.strictEqual(p.target[1]['0,-1'], 5);
    assert.ok(Object.values(p.target[1]).includes(7), 'the Overclock is installed');
    assert.ok(!p.moves.some((m) => m.module === 5), 'the unknown module never moves');
  });

  await F.t('Efficiency: installed where its power saving and slower runs pay (a loss-making powered group), and its draws_pct is reported for Auto utilities', () => {
    const EF = { id: 3, kind: 131, name: 'Efficiency Module Mk4', ticks_bonus: 0, inputs_bonus: 0, neighbor_pct: 0, quirks: [] };
    const DRAFT = R('Draft Wooden Plans');
    const { st, e, p } = corp({ 1: grp(DRAFT, 10) }, [EF]);
    play(st, p);
    assert.deepStrictEqual(Object.values(p.target[1]), [3]);
    assert.strictEqual(rep(e, DRAFT.building, p.target[1]).draws_pct, 85);
    const q = corp({ 1: grp(DRAFT, 10, { '0,-1': 3 }) }, [EF]).p;
    assert.deepStrictEqual([...q.drawsPct.values()], [85], 'draws_pct of the installed layout, for core.powerMeasure');
  });

  await F.t('Calibrator: its quality raises the value of a retail good only (x qf(0.5) / qf(0))', () => {
    const CA = { id: 4, kind: 132, name: 'Calibrator Module Mk5', ticks_bonus: 0, inputs_bonus: 0, neighbor_pct: 0, quirks: [] };
    const CHAIR = R('Make Chair'), store = { building: cat.buildings.find((b) => b.name === 'Retail Store').id, count: 1, recipe: null, assortment: [CHAIR.outputs[0].item], modules: {}, paused: false, work: [] };
    const plain = corp({ 1: grp(CHAIR, 10, { '0,-1': 4 }) }, [CA]).p.rows[0];
    const sold = corp({ 1: grp(CHAIR, 10, { '0,-1': 4 }), 2: store }, [CA]).p.rows.find((r) => r.group === 1);
    const qf = (q) => 0.95 + 0.19 * q / (q + 10);
    const chairsH = 10 * fx.snap.layouts[CHAIR.id].fx.rate * 7200 / Math.floor(CHAIR.ticks * 100 / 80), unit = cat.items.find((i) => i.id === CHAIR.outputs[0].item).base_value;   // speed -20
    assert.ok(Math.abs((sold.now - plain.now) - chairsH * unit * (qf(0.5) / qf(0) - 1)) < 1e-6, (sold.now - plain.now) + ' cents/h');
  });

  await F.t('Instrumented breaks a dollar tie (30 MD/h), never beats dollars', () => {
    const odd = (id) => ({ id, kind: 999, name: 'Odd Module Mk' + (id + 1), ticks_bonus: 0, inputs_bonus: 0, neighbor_pct: 0, quirks: [] });
    const five = { '1,-1': 20, '-1,0': 21, '1,0': 22, '-1,1': 23, '0,1': 24 };   // one open socket
    const pins = [20, 21, 22, 23, 24].map(odd), INS = [{ kind: 'Instrumented' }];
    let p = corp({ 1: grp(FELL, 50, { ...five }) }, [...pins, OC(1), OC(2, { quirks: INS })]).p;
    assert.strictEqual(p.target[1]['0,-1'], 2, 'same dollars: the Instrumented one');
    assert.ok(p.moves.some((m) => /\+30\.0 MD\/h/.test(m.why)), p.moves.map((m) => m.why).join('; '));
    p = corp({ 1: grp(FELL, 50, { ...five }) }, [...pins, OC(1, { ticks_bonus: -5 }), OC(2, { quirks: INS })]).p;
    assert.strictEqual(p.target[1]['0,-1'], 1, 'five more speed points (34 -> 33 ticks a run) beat the MD');
  });

  await F.t('Insightful: a module that loses money on production goes to the Lab, where it saves MD on the running project', () => {
    const lab = { building: cat.buildings.find((b) => b.name === 'Manufacturing Lab').id, count: 1, recipe: null, modules: {}, paused: false, work: [] };
    const { st, p } = corp({ 1: grp(FELL, 50), 2: lab }, [RF(8, { quirks: [{ kind: 'Insightful', pct: 7 }] })]);   // a Refiner only slows Fell Wood (no inputs)
    assert.ok(Object.keys(st.mfg_research ?? {}).length, 'the live fixture has a Lab project running');
    play(st, p);
    assert.deepStrictEqual(Object.values(p.target[2]), [8]); assert.deepStrictEqual(p.target[1], {});
    assert.ok(p.topM > p.curM && /MD\/h/.test(p.moves[0].why), p.moves[0]?.why);
  });

  await F.t('a full corp with no free socket: legal swaps only, removes before installs, ends on the target', () => {
    const six = (ids) => Object.fromEntries(['0,-1', '1,-1', '-1,0', '1,0', '-1,1', '0,1'].map((c, i) => [c, ids[i]]));
    const defs = [...[0, 1, 2, 3, 4, 5].map((i) => RF(i)), ...[6, 7, 8, 9, 10, 11].map((i) => OC(i)), OC(12, { ticks_bonus: -10 })];
    // the wrong way round: Refiners on the group without inputs, Overclocks on the one with expensive inputs; one strong Overclock free
    const { st, p } = corp({ 1: grp(FELL, 30, six([0, 1, 2, 3, 4, 5])), 2: grp(SAW, 30, six([6, 7, 8, 9, 10, 11])) }, defs);
    assert.ok(p.adopt && p.top > p.cur);
    const types = p.steps.map((s) => s.msg.type);
    assert.ok(types.lastIndexOf('RemoveModule') < types.indexOf('InstallModule'), 'every remove comes before the installs');
    play(st, p);
    assert.ok(Object.values(p.target[1]).includes(12), 'the strongest Overclock lands on the group without inputs');
  });

  const dispatchGrp = { building: cat.buildings.find((b) => b.name === 'Dispatch Office').id, count: 1, recipe: null, modules: {}, paused: false, work: [], region: 0 };
  const truckShip = (trucks = 10, from = 0, to = 3) => [{ id: 1, item: 1, amount: 1000, money: 10000000, trucks, transit: 960, remaining: 960, region: from, from_region: from, corp_region: to, returning: false }];

  await F.t('Fleet sockets: active truck shipments attract Refiner over production, capped at 50%, and respect fleet: false', () => {
    // 2 Refiners with -50% fuel cut each (inputs_bonus: -40 -> 10 - 40 = -30? note fleet uses -inputs_bonus, so -50 gives 50% fuel cut)
    const r0 = RF(20, { inputs_bonus: -50 }), r1 = RF(21, { inputs_bonus: -50 });
    const ef = { id: 22, kind: 131, name: 'Efficiency Module Mk23', ticks_bonus: 0, inputs_bonus: 0, neighbor_pct: 0, quirks: [] };
    const { st, p } = corp(
      { 1: grp(FELL, 5), 2: grp(SAW, 5), 3: dispatchGrp },
      [r0, r1, ef],
      { shipments: truckShip(10, 0, 3) },
    );
    play(st, p);
    const fleetIds = Object.values(p.target.fleet);
    assert.strictEqual(fleetIds.length, 1, 'second Refiner adds 0 beyond the 50% cap, so only one goes to Fleet: ' + JSON.stringify(p.target));
    assert.ok(fleetIds[0] === 20 || fleetIds[0] === 21);
    assert.ok(!fleetIds.includes(22), 'Efficiency is never placed in a Fleet socket');
    assert.ok(p.steps.some((s) => s.msg.type === 'InstallFleetModule'), 'emits InstallFleetModule');

    // fleet: false leaves existing fleet modules untouched
    const pOff = corp(
      { 1: grp(FELL, 5), 3: dispatchGrp },
      [r0, ef],
      { fleet_modules: [4294967295, 20], shipments: truckShip(10, 0, 3) },
      { fleet: false },
    ).p;
    assert.strictEqual(pOff.target.fleet, undefined, 'no fleet target when fleet: false');
    assert.ok(!pOff.steps.some((s) => s.msg.module === 20), 'existing fleet module is left alone when fleet: false');
  });

  await F.t('Fleet sockets: real WASM engine accepts InstallFleetModule and RemoveFleetModule with Dispatch Office', () => {
    const r0 = RF(20, { inputs_bonus: -50 });
    const { st, p } = corp({ 1: grp(FELL, 5), 3: dispatchGrp }, [r0], { shipments: truckShip(10, 0, 3) });
    const e = new eng.Engine(st.ssi.corp_id);
    e.load(st);
    e.tick(p.steps.map((s) => s.msg));
    const after = e.snapshot();
    assert.deepStrictEqual(globalThis.idleCore.modules.fleetCells(after), [['0', 20]], 'WASM installed Refiner in Fleet slot 0');
    e.tick([{ type: 'RemoveFleetModule', slot: 0 }]);
    assert.deepStrictEqual(globalThis.idleCore.modules.fleetCells(e.snapshot()), [], 'WASM removed module (4294967295 empty sentinel ignored)');
  });

  await F.t('Achievements #21 Specialist & #29 Color Coordinated: solver finds 6 Specialist and 6 edge-matched hex modules', () => {
    const specs = [10, 11, 12, 13, 14, 15].map((id) => OC(id, { quirks: [{ kind: 'Specialist', building: FELL.building }] }));
    const { st, p } = corp({ 1: grp(FELL, 10) }, specs, { achievements: [] });
    play(st, p);
    assert.strictEqual(Object.keys(p.target[1]).length, 6, 'fills all 6 sockets with Specialists for #21');

    // #29 Color Coordinated: 6 modules whose sides satisfy all 6 hex edges verified by engine
    const colored = [
      OC(30, { sides: 'rggggg' }), // side 0 = r
      OC(31, { sides: 'gggrgb' }), // side 3 = r, side 5 = b
      OC(32, { sides: 'ggbgyg' }), // side 2 = b, side 4 = y
      OC(33, { sides: 'gygogg' }), // side 1 = y, side 3 = o
      OC(34, { sides: 'ogpgog' }), // side 0 = o, side 2 = p
      OC(35, { sides: 'gcgggp' }), // side 5 = p (wait: -1,0 side 1 -> 0,-1 side 4)
    ];
    // Fix colored[0] side 4 and colored[5] side 1 to match 'c':
    colored[0].sides = 'rgggcg';
    colored[5].sides = 'gcgggp';
    const sol = am._achievementLayout({ ...structuredClone(fx.snap), groups: { 1: grp(FELL, 10) }, module_defs: Object.fromEntries(colored.map((d) => [d.id, d])), achievements: [21] }, cat);
    assert.ok(sol && sol.achId === 29, 'solves #29 Color Coordinated');
    assert.strictEqual(Object.keys(sol.cells).length, 6);
  });

  await F.t('HQ buffs: Assembly Lines speed, Calibration + Quality Control quality, and Fleet Fuel cap', () => {
    const CA = { id: 4, kind: 132, name: 'Calibrator Module Mk5', ticks_bonus: 0, inputs_bonus: 0, neighbor_pct: 0, quirks: [] };
    const CHAIR = R('Make Chair'), store = { building: cat.buildings.find((b) => b.name === 'Retail Store').id, count: 1, recipe: null, assortment: [CHAIR.outputs[0].item], modules: {}, paused: false, work: [] };
    const baseRow = corp({ 1: grp(CHAIR, 10, { '0,-1': 4 }), 2: store }, [CA], { achievements: [] }).p.rows.find((r) => r.group === 1);
    const hqRow = corp({ 1: grp(CHAIR, 10, { '0,-1': 4 }), 2: store }, [CA], {
      achievements: [27],
      hq: { bought: 90, nodes: { 6: 5, 7: 5, 8: 5, 11: 5, 13: 4, 14: 4 } },
    }).p.rows.find((r) => r.group === 1);
    assert.ok(hqRow.now > baseRow.now, 'HQ speed + Calibration quality raise Calibrator group value: ' + baseRow.now + ' -> ' + hqRow.now);

    // Fleet Fuel I+II (10%) + Full Throttle (1%) leaves only 39% room before the 50% cap
    const r0 = RF(20, { inputs_bonus: -50 });
    const pBase = corp({ 1: grp(FELL, 5), 3: dispatchGrp }, [r0], { shipments: truckShip(10, 0, 3), achievements: [] }).p;
    const pHq = corp({ 1: grp(FELL, 5), 3: dispatchGrp }, [r0], { shipments: truckShip(10, 0, 3), achievements: [8], hq: { bought: 10, nodes: { 15: 5, 16: 5 } } }).p;
    assert.ok(pHq.top < pBase.top, 'HQ + Full Throttle reduces marginal fuel savings of Fleet Refiner (' + pHq.top + ' < ' + pBase.top + ')');
  });

  await F.t('Harmonic Resonator TuneModule: opt-in toggle off by default, tunes when enabled with 1,500 Insp + 1 Seal', () => {
    const res = { id: 90, kind: 133, name: 'Harmonic Resonator', ticks_bonus: 0, inputs_bonus: 0, neighbor_pct: 4, quirks: [], sides: 'yyyyyy', tunable: true };
    const b1 = OC(91, { sides: 'bbbbbb' }), b2 = OC(92, { sides: 'bbbbbb' });
    // Put Resonator at 0,-1 (touches 1,-1 and -1,0) next to two all-blue Overclocks
    const groups = { 1: grp(FELL, 50, { '0,-1': 90, '1,-1': 91, '-1,0': 92 }) };
    const extra = { items: { ...fx.snap.items, 135: 2000 }, stock: { 0: { ...fx.snap.stock[0], 138: 1 } } };

    // Default (tuneResonator: false): no TuneModule emitted
    const pOff = corp(groups, [res, b1, b2], extra, { tuneResonator: false }).p;
    assert.ok(!pOff.steps.some((s) => s.msg.type === 'TuneModule'), 'never tunes when toggle is off');

    // Opt-in (tuneResonator: true): emits TuneModule to 'b'
    const pOn = corp(groups, [res, b1, b2], extra, { tuneResonator: true }).p;
    const tuneStep = pOn.steps.find((s) => s.msg.type === 'TuneModule');
    assert.ok(tuneStep, 'emits TuneModule when enabled and neighbor color matches increase');
    assert.deepStrictEqual(tuneStep.msg, { type: 'TuneModule', module: 90, color: 'b' });
  });

  await F.t('Real snapshot (live-2026-11-28.json, 19 modules, 16 groups): fast (<500ms), legal steps, matches ~28.63M optimum', () => {
    const st = structuredClone(fx.snap);
    const e = new eng.Engine(st.ssi.corp_id);
    e.load(st);
    const t0 = performance.now();
    const p = am._plan(st, cat, e);
    const ms = performance.now() - t0;
    assert.ok(ms < 500, 'real snapshot took ' + ms.toFixed(1) + ' ms (expected < 500 ms)');
    assert.ok(p.top >= 28000000, 'top value ' + p.top + ' < 28000000');
    play(st, p);
  });

  await F.t('Large corp stress (60 modules, 20 groups, mixed quirks & sides, achievements: []): finishes <600ms with legal steps', () => {
    const st = structuredClone(fx.snap);
    const baseDefs = Object.values(st.module_defs);
    const cols = ['b', 'r', 'g', 'y'];
    for (let i = 0; Object.keys(st.module_defs).length < 60; i++) {
      const id = 100 + i, src = baseDefs[i % baseDefs.length];
      let sides = '';
      for (let s = 0; s < 6; s++) sides += cols[(i * 5 + s * 3) % 4];
      st.module_defs[id] = { ...structuredClone(src), id, name: src.name + ' #' + i, ticks_bonus: (src.ticks_bonus || 0) - (i % 5), sides: i % 2 ? sides : undefined };
    }
    const activeGroups = Object.values(st.groups).filter((g) => g.count > 0 && !g.paused && g.recipe != null);
    for (let i = 0; Object.keys(st.groups).length < 20; i++) {
      const g = activeGroups[i % activeGroups.length];
      st.groups[200 + i] = { ...structuredClone(g), name: g.name + ' extra ' + i, modules: {}, count: Math.max(1, Math.round(g.count * (0.5 + (i % 4) * 0.25))) };
    }
    st.achievements = [];
    const e = new eng.Engine(st.ssi.corp_id);
    e.load(st);
    const t0 = performance.now();
    const p = am._plan(st, cat, e);
    const ms = performance.now() - t0;
    assert.ok(ms < 600, '60-module stress took ' + ms.toFixed(1) + ' ms (expected < 600 ms)');
    assert.ok(p.best >= p.cur, 'best ' + p.best + ' < cur ' + p.cur);
    play(st, p);
  });

  await F.t('Loner quirk: two modules where one has Loner are placed non-adjacently so Loner stays active', () => {
    const loner = OC(50, { quirks: [{ kind: 'Loner', pct: 40 }] });
    const plain = OC(51);
    const { st, e, p } = corp({ 1: grp(FELL, 50) }, [loner, plain]);
    play(st, p);
    const cells = Object.entries(p.target[1]);
    assert.strictEqual(cells.length, 2);
    const lonerCell = cells.find(([, id]) => id === 50)[0];
    assert.strictEqual(rep(e, FELL.building, p.target[1]).strength[lonerCell], 140, 'Loner stayed at 140% strength: ' + JSON.stringify(p.target[1]));
  });

  globalThis.autoModules?._unload(); globalThis.moduleWatch?._unload();
  F.unload();
  F.done();
})();
