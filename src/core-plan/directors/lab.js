export function registerLabDirector(cp, core) {
  const W = typeof window !== 'undefined' ? window : globalThis;
  const REGION = 0, ACRE_CAP = 360;
  const PD = core.plans.current().core.directors.lab, T = PD.tables;
  const FURNITURE = T.furniture;
  const PRESET = T.preset;
  const PRESET_BACKOFF = 10 * 60000;
  const LAB = 'lab';

  const freeModules = (v) => core.modules.freeModules(v.st);
  const groupLabel = (v, g) => 'group ' + g.id + ' (' + (g.name || v.bld(g.building).name) + ')';

  function presetList(v, ctx = {}, out = null) {
    let al = null;
    try { al = ctx.retail?.goods ? cp._buildout?.alloc?.(v, ctx) ?? null : null; } catch { al = null; }
    const ph = (g) => (al?.alloc?.[g.id] ?? 0) * g.unit * g.blockH;
    const top = al ? ctx.retail.goods.filter((g) => ph(g) > 0).sort((a, b) => ph(b) - ph(a)) : [];
    const rich = (v.st.items?.[v.idI('Manufacturing Data')] ?? 0) > cp.cfg.mdRich && (v.st.items?.[v.idI('Research Data')] ?? 0) >= T.tier2Rd;
    let rows = top.length ? [[top[0].name, 2], ['Planks', 0], ...top.slice(1).map((g) => [g.name, 2])] : [...PRESET];
    if (out?.finished === true && Array.isArray(T.lategamePreset)) {
      const qMax = (itemName) => {
        const id = v.idI(itemName);
        if (id == null) return 0;
        let m = 0;
        for (const r of Object.values(v.st.recipes ?? {})) if (r.outputs?.[0]?.item === id) m = Math.max(m, r.quality ?? 0);
        return m;
      };
      const allQ10 = ['Bookshelf', 'Table', 'Chair'].every((n) => qMax(n) >= 10);
      const seen = new Set(rows.map(([n]) => n));
      const extra = T.lategamePreset.filter(([n]) => !seen.has(n) && v.idI(n) != null);
      rows = allQ10 ? [...extra, ...rows] : [...rows, ...extra];
      const refB = v.idB('Refinery');
      const hasRefProc = refB != null && Object.values(v.st.recipes ?? {}).some((r) => r.building === refB);
      if (refB != null && v.unlocked('Refinery') && !core.achievements?.isUnlocked?.(v.st, 13) && !hasRefProc && v.idI('Fuel') != null) {
        rows = [['Fuel', 0], ...rows.filter(([n]) => n !== 'Fuel')];
      }
    }
    const list = rows.map(([n, focus]) => ({ product: v.idI(n), focus, tier: top.length && focus === 2 && rich ? 2 : 1 }));
    return list.some((e) => e.product == null) ? null : Object.assign(list, { label: top.length ? 'allocator list' : out?.finished === true && T.lategamePreset ? 'Lategame list' : 'Tier I list' });
  }
  const listText = (v, list) => list.map((e) => v.C.items[e.product]?.name + (e.focus === 2 ? ' quality' : ' process') + (e.tier === 2 ? ' (Tier II)' : '')).join(', ');
  const sameList = (a, b) => Array.isArray(a) && a.length === b.length && a.every((e, i) => e && e.product === b[i].product && e.focus === b[i].focus && e.tier === b[i].tier);
  const sigOf = (c) => JSON.stringify([c.mode ?? null, c.mode === 'list' ? (c.list ?? []).map((e) => [e?.product, e?.focus, e?.tier]) : null]);

  const marks = new WeakMap();
  const mark = (lr, patch) => marks.set(lr, { ...(marks.get(lr) ?? {}), ...patch });
  const timing = { pollMs: 100, polls: 100 };

  async function applyPreset(lr, list, ctx) {
    const mem = ctx.mem(LAB);
    const sleep = core?.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    if (lr.running) { mark(lr, { selfStopped: true }); lr.stop(); }
    for (let i = 0; i < timing.polls && lr.active; i++) await sleep(timing.pollMs);
    if (lr.active || lr.running) { mem.set({ presetFailAt: Date.now() }); return null; }
    lr.start(list ? { dryRun: false, mode: 'list', list: list.map((e) => ({ ...e })) } : { dryRun: false });
    if (!lr.running) { mem.set({ presetFailAt: Date.now() }); return null; }
    mark(lr, { selfStopped: false });
    if (lr.cfg?.dryRun) { mark(lr, { refused: true }); return null; }
    if (list && !(lr.cfg?.mode === 'list' && sameList(lr.cfg.list, list))) { mem.set({ presetFailAt: Date.now() }); return null; }
    mem.set({ presetFailAt: null, presetAt: Date.now(), ...(list ? { applied: sigOf(lr.cfg) } : {}) });
    return true;
  }

  function presetStep(v, ctx, cfg, out = null) {
    const lr = ctx.mods?.labRunner;
    if (!cfg.labPreset) return { note: 'preset off (cfg.labPreset)', alert: lr && lr.running && lr.cfg?.dryRun && ctx.live ? 'ALERT: the Lab runner is a dry run while Core plan is live, the Lab sends nothing' : null };
    if (!lr) return { note: 'Lab runner not loaded' };
    if (v.owned('Manufacturing Lab') < 1) return { note: 'no Manufacturing Lab yet' };
    const list = presetList(v, ctx, out);
    if (!list) return { note: 'preset off: an item of the Tier I list is missing from the catalog', alert: 'ALERT: Lab preset items not found by name' };
    const c = lr.cfg ?? {};
    if (lr.running && !c.dryRun) {
      if (c.mode === 'list' && sameList(c.list, list)) return { note: 'Lab runner live on the ' + list.label + ' (' + listText(v, list) + ')' };
      const ma = ctx.mem?.(LAB)?.get?.() ?? {};
      if (ctx.live && ma.applied != null && sigOf(c) === ma.applied && !(ma.presetFailAt != null && ctx.now - ma.presetFailAt < PRESET_BACKOFF)) {
        return { note: 'Lab runner live on an older preset list', action: { id: 'lab:preset', text: 'Lab runner: restart live on the ' + list.label + ' (' + listText(v, list) + '): the plan changed', run: () => applyPreset(lr, list, ctx) } };
      }
      return { note: 'Lab runner live on your own setting (' + (c.mode ?? '?') + '): left alone' };
    }
    const state = lr.running ? 'running as a dry run' : 'stopped';
    const alert = lr.running ? 'ALERT: the Lab runner is a dry run' + (ctx.live ? ' while Core plan is live: the Lab sits idle' : '') : null;
    if (!ctx.live) return { note: 'Lab runner ' + state + '; the preset is applied once Core plan runs live', alert };
    const m0 = marks.get(lr) ?? {};
    if (!lr.running && lr.stopReason && !m0.selfStopped) return { note: 'Lab runner stopped (' + lr.stopReason + '): not restarting it', alert: 'ALERT: the Lab runner is stopped (' + lr.stopReason + '), the Lab sits idle' };
    if (m0.refused && lr.running) return { note: 'Lab runner refused Live: left as a dry run', alert: 'ALERT: the Lab runner refuses Live (see its ledger: game data check); start it live by hand once fixed' };
    const m = ctx.mem?.(LAB)?.get?.() ?? {};
    if (m.presetFailAt != null && ctx.now - m.presetFailAt < PRESET_BACKOFF) return { note: 'preset failed recently, trying again in ' + Math.ceil((PRESET_BACKOFF - (ctx.now - m.presetFailAt)) / 60000) + ' min', alert: alert ?? 'ALERT: the Lab preset did not take' };
    const own = m.applied != null && sigOf(c) !== m.applied;
    const verb = lr.running ? 'restart' : 'start';
    const text = own ? 'Lab runner: ' + verb + ' live on your own setting (' + (c.mode ?? '?') + ')' : 'Lab runner: ' + verb + ' live on the ' + list.label + ' (' + listText(v, list) + ')';
    return { alert, note: 'Lab runner ' + state, action: { id: 'lab:preset', text, run: () => applyPreset(lr, own ? null : list, ctx) } };
  }

  function labBuy(v, ctx, cfg, rule, stage) {
    const lab = v.idB('Manufacturing Lab');
    if (lab == null) return { note: 'no Manufacturing Lab in the catalog' };
    const owned = v.owned('Manufacturing Lab');
    const wantTarget = stage === 'END' && cfg.labTargetLategame > cfg.labTarget ? cfg.labTargetLategame : cfg.labTarget;
    if (owned < 1 || owned >= Math.min(wantTarget, T.maxLabs)) return { note: owned + ' Manufacturing Lab' + (owned === 1 ? '' : 's') + ' (target ' + wantTarget + ')' };
    const usd = cp._usd, bd = v.bld(lab), floor = ctx.floorCents ?? 0;
    const acreCap = core.hq?.acreCap?.(v.st, 0, v.catalog) ?? ACRE_CAP;
    const free = v.freeAcres - cfg.bufferAcres, acres = Math.max(0, bd.acres - Math.max(0, free)), cap = stage === 'END' ? acreCap : Math.min(rule?.lastAcre ?? 0, acreCap);
    if (acres && !['C', 'D', 'END'].includes(stage)) return { note: 'second Lab: no free acre above the ' + cfg.bufferAcres + '-acre buffer (stage ' + (stage ?? '-') + ' buys no land for it)' };
    if (acres && v.acresOwned + acres > cap) return { note: 'second Lab: land rule closed (' + Math.max(0, free) + ' free acre(s) above the ' + cfg.bufferAcres + '-acre buffer, needs ' + bd.acres + '; ' + (rule ? 'acre #' + (v.acresOwned + acres) + ' is past #' + cap : 'no land rule') + ')' };
    const per = (bd.build_items ?? []).find((i) => i.item === v.idI('Iron Frame'))?.amount ?? 0, keep = cp._ifNeed(v, null), frames = v.has('Iron Frame');
    if (frames < keep + per) return { want: true, note: 'second Lab waits: Iron Frame ' + Math.floor(frames) + ' < ' + (keep + per) + ' (' + keep + ' kept for the unlocks + ' + per + ')' };
    let land = 0;
    for (let i = 0; i < acres; i++) land += cp._acrePriceCents(v.landBought + i);
    const price = core.planner.price(bd.cost, v.ownedAll('Manufacturing Lab'), 0);
    const mw = bd.draws?.power ?? 0, bill = cp._billNeed(v, mw);
    const landTxt = acres ? acres + ' acre(s) ' + usd(land) + ' + ' : '';
    if (v.money < floor + land + price + bill) return { want: true, note: 'second Lab waits: cash ' + usd(v.money) + ' < ' + usd(floor + land + price + bill) + ' (money floor + ' + landTxt + 'Lab ' + usd(price) + ' + ' + mw + ' MW bills)' };
    const g = v.groups.find((x) => x.building === lab), steps = cp._buySteps(v, lab, acres, g, 'Manufacturing Lab', (v.pool[lab] ?? 0) + 1);
    const text = 'second Manufacturing Lab: buy ' + landTxt + usd(price) + (g ? ' into ' + groupLabel(v, g) : ' (new group)');
    return { want: true, note: text, action: { id: 'lab:buy:' + owned, text, steps, hold: true } };
  }

  function adoptStep(v, ctx = {}) {
    const ws = v.idB('Workshop'), pl = v.idI('Planks'), furn = FURNITURE.map((n) => v.idR(n)).filter((x) => x != null);
    const recOf = (id) => v.st.recipes?.[id] ?? v.C.recipes[id] ?? null;
    const per = (r) => { const o = r.outputs?.[0]?.amount || 1, inp = {}; for (const i of r.inputs ?? []) inp[i.item] = (inp[i.item] ?? 0) + i.amount / o; return { t: r.ticks / o, inp, q: r.quality ?? 0, pl: inp[pl] ?? 0 }; };
    const better = (c, cur) => {
      const a = per(c), b = per(cur), eps = 1e-9;
      if (c.building !== cur.building || c.outputs?.[0]?.item !== cur.outputs?.[0]?.item || a.t > b.t + eps) return false;
      if (Object.entries(a.inp).some(([i, x]) => !(i in b.inp) || x > b.inp[i] + eps)) return false;
      return (a.q > b.q && a.pl <= b.pl + eps) || (a.pl < b.pl - eps && a.q >= b.q);
    };
    const notes = [];
    const baseOf = (r) => Object.values(v.C.recipes).find((x) => x.building === r.building && x.inputs?.length && x.outputs?.[0]?.item === r.outputs?.[0]?.item);
    const allGroups = Object.entries(v.st.groups ?? {}).map(([id, g]) => {
      const pr = g.recipe != null && !v.C.recipes[g.recipe] ? v.st.recipes?.[g.recipe] : null, b = pr ? baseOf(pr) : null;
      return { id: +id, ...g, ...(b ? { recipe: b.id, process: g.recipe } : {}) };
    });
    for (const g of allGroups.filter((x) => x.building === ws && x.count > 0 && !x.paused && furn.includes(x.recipe)).sort((a, b) => b.count - a.count)) {
      const curId = g.process ?? g.recipe, cur = recOf(curId);
      if (!cur) continue;
      const cands = Object.values(v.st.recipes ?? {}).filter((c) => c.id !== curId && better(c, cur)).sort((a, b) => (b.quality ?? 0) - (a.quality ?? 0) || per(a).pl - per(b).pl);
      const c = cands[0];
      if (!c) continue;
      const label = c.name + ' on ' + groupLabel(v, g) + ' (quality ' + (c.quality ?? 0) + ' vs ' + (cur.quality ?? 0) + ', Planks ' + +per(c).pl.toFixed(2) + ' vs ' + +per(cur).pl.toFixed(2) + ' per unit)';
      const floor = v.st.layouts?.[curId], has = v.st.layouts?.[c.id];
      if (!floor?.cells) { notes.push('adopt ' + label + ': waits, the group runs no saved floor to copy'); continue; }
      if (!has) {
        const fa = cp._floorAction(ctx, LAB, 'adopt:' + c.id, c, floor.cells, 'adopt ' + label + ': the server did not apply the floor copy', { id: 'lab:adopt:floor:' + c.id, text: 'adopt Lab result: copy the floor of ' + cur.name + ' to ' + c.name });
        if (fa.action) return { note: 'adopt ' + label + ': copy its floor first', action: fa.action };
        notes.push(fa.wait); continue;
      }
      if ((has.fx?.rate ?? 1) < (floor.fx?.rate ?? 1)) { notes.push('adopt ' + label + ': waits, its floor runs at x' + (has.fx?.rate ?? 1) + ' < x' + (floor.fx?.rate ?? 1)); continue; }
      return {
        note: 'adopt ' + label,
        action: {
          id: 'lab:adopt:' + g.id + ':' + c.id,
          text: 'adopt Lab result ' + label,
          steps: [{ msg: { type: 'SetRecipe', group: g.id, recipe: c.id }, until: (x) => x.st.groups?.[g.id]?.recipe === c.id }],
        },
      };
    }
    const refB = v.idB('Refinery');
    if (refB != null && !core.achievements?.isUnlocked?.(v.st, 13) && !allGroups.some((x) => x.building === refB && x.process != null)) {
      for (const g of allGroups.filter((x) => x.building === refB && x.count > 0 && !x.paused && x.recipe != null)) {
        const curId = g.process ?? g.recipe, cur = recOf(curId);
        if (!cur) continue;
        const c = Object.values(v.st.recipes ?? {}).find((r) => r.id !== curId && r.building === refB && r.outputs?.[0]?.item === cur.outputs?.[0]?.item);
        if (!c) continue;
        const floor = v.st.layouts?.[curId], has = v.st.layouts?.[c.id];
        if (floor?.cells && !has) {
          const fa = cp._floorAction(ctx, LAB, 'adopt:' + c.id, c, floor.cells, 'adopt ' + c.name + ': the server did not apply the floor copy', { id: 'lab:adopt:floor:' + c.id, text: 'adopt Lab result: copy the floor of ' + cur.name + ' to ' + c.name });
          if (fa.action) return { note: 'adopt ' + c.name + ' for Master Refiner: copy floor first', action: fa.action };
          notes.push(fa.wait); continue;
        }
        return {
          note: 'adopt ' + c.name + ' on ' + groupLabel(v, g) + ' (Master Refiner)',
          action: {
            id: 'lab:adopt:' + g.id + ':' + c.id,
            text: 'adopt Lab result ' + c.name + ' on ' + groupLabel(v, g) + ' (Master Refiner)',
            steps: [{ msg: { type: 'SetRecipe', group: g.id, recipe: c.id }, until: (x) => x.st.groups?.[g.id]?.recipe === c.id }],
          },
        };
      }
    }
    return { note: notes.join('; ') || 'no Lab result beats a furniture recipe' };
  }

  const pendingInvest = (v, ctx, rule, stage) => (labBuy(v, ctx, cp.cfg, rule, stage).want ? [{ what: 'second Manufacturing Lab', paybackH: null }] : []);

  cp.addDirector({
    name: LAB, order: 55,
    defaults: core.plans.copy(PD.defaults),
    pendingInvest,
    context(v, ctx) {
      const lr = ctx.mods?.labRunner;
      if (lr && marks.get(lr)?.refused && !(lr.running && lr.cfg?.dryRun)) mark(lr, { refused: false });
    },
    decide(v, ctx, out) {
      const cfg = cp.cfg;
      const readout = {}, waits = [], actions = [];
      const lab = v.idB('Manufacturing Lab');

      const buy = labBuy(v, ctx, cfg, out?.rule, out?.stage);
      readout.secondLab = buy.note;
      if (buy.action) actions.push(buy.action);

      const labGroup = lab != null && v.groups.find((g) => g.building === lab);
      const inPool = lab != null ? v.pool[lab] ?? 0 : 0;
      if (cfg.labGroup && lab != null && !labGroup && inPool > 0) {
        actions.push({
          id: 'lab:group',
          text: 'create a group for the ' + inPool + ' Manufacturing Lab' + (inPool > 1 ? 's' : '') + ' in the pool',
          steps: [{ msg: { type: 'CreateGroup', building: lab, amount: inPool, name: 'Manufacturing Lab', region: REGION }, until: (x) => x.groups.some((g) => g.building === lab) }],
        });
      } else if (cfg.labGroup && labGroup && inPool > 0) {
        const c0 = labGroup.count;
        actions.push({
          id: 'lab:assign',
          text: 'assign the ' + inPool + ' Manufacturing Lab' + (inPool > 1 ? 's' : '') + ' in the pool to ' + groupLabel(v, labGroup),
          steps: [{ msg: { type: 'AssignBuildings', group: labGroup.id, amount: inPool }, until: (x) => (x.groups.find((g) => g.id === labGroup.id)?.count ?? 0) >= c0 + inPool }],
        });
      }
      readout.labGroup = labGroup ? groupLabel(v, labGroup) : inPool ? inPool + ' Lab in the pool, no group' : 'no Manufacturing Lab';

      const p = presetStep(v, ctx, cfg, out);
      readout.preset = p.note;
      if (p.alert) { readout.alert = p.alert; waits.push(p.alert); }
      if (p.action) actions.push(p.action);

      readout.modules = [W.autoModules ? 'Auto modules ' + W.autoModules.status() : 'Auto modules not loaded'];

      if (cfg.labAdopt) {
        const ad = adoptStep(v, ctx);
        readout.adopt = ad.note;
        if (ad.action) actions.push(ad.action);
      } else readout.adopt = 'off (cfg.labAdopt)';

      const furn = FURNITURE.map((n) => v.idR(n)).filter((x) => x != null);
      const qg = v.groups.filter((g) => furn.includes(g.recipe)), pg = v.groups.filter((g) => g.recipe != null && g.recipe === v.idR('Saw Planks'));
      const results = (v.st.pending_results ?? []).length;
      readout.manual = [
        'adopt by hand: Quality engineering results that are not strictly better (more Planks or time) on ' + (qg.length ? qg.map((g) => groupLabel(v, g)).join(', ') : 'the furniture groups, none yet'),
        'adopt by hand: Process study results for Planks on ' + (pg.length ? pg.map((g) => groupLabel(v, g)).join(', ') : 'the Planks group, none yet') + ' if output per acre-second rises >= 3%',
        'Module Exchange: search "overclock" and buy modules for free Fell Wood sockets by hand',
        ...(results ? [results + ' Lab result' + (results > 1 ? 's' : '') + ' waiting to be claimed'] : []),
      ];
      if (out) out.labAlert = readout.alert ?? null;
      return { action: actions[0], wait: [...actions.slice(1).map((a) => 'next: ' + a.text), ...waits].join(' | ') || undefined, readout };
    },
    duties: () => [
      { duty: 'Lab: Tier I list re-armed live after each reload', owner: 'Core plan', done: true },
      { duty: 'modules: arranged over the group sockets for the most value', owner: 'Auto modules', done: true },
    ],
  });

  cp._lab = { freeModules, presetList, adoptStep, timing, labBuy, pendingInvest };
}
