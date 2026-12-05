// ---- RETAIL ALLOCATOR (idleCore.retailAlloc) --------------------------------
function simplex(c, A, b) {
  const m = A.length, n = c.length, N = n + m;
  const T = A.map((row, i) => [...row, ...Array.from({ length: m }, (_, k) => +(k === i)), b[i]]);
  const z = [...c.map((v) => -v), ...new Array(m + 1).fill(0)];
  const basis = Array.from({ length: m }, (_, i) => n + i);
  for (let it = 0; it < 1000; it++) {
    const e = z.findIndex((v, j) => j < N && v < -1e-12);
    if (e < 0) break;
    let r = -1, best = Infinity;
    for (let i = 0; i < m; i++) {
      if (T[i][e] <= 1e-12) continue;
      const q = T[i][N] / T[i][e];
      if (q < best - 1e-12 || (q <= best + 1e-12 && basis[i] < basis[r])) { best = q; r = i; }
    }
    if (r < 0) break;
    const p = T[r][e];
    const pr = T[r];
    for (let j = 0; j <= N; j++) pr[j] /= p;
    for (let i = 0; i < m; i++) {
      if (i === r) continue;
      const row = T[i], f = row[e];
      if (f) for (let j = 0; j <= N; j++) row[j] -= f * pr[j];
    }
    const fz = z[e];
    if (fz) for (let j = 0; j <= N; j++) z[j] -= fz * pr[j];
    basis[r] = e;
  }
  const x = new Array(n).fill(0);
  basis.forEach((v, i) => { if (v < n) x[v] = Math.max(0, T[i][N]); });
  return x;
}

export function retailAlloc(input) {
  const cfg = { stockBurnHours: 24, moveGainPct: 3, maxShelves: 4, ...(input.cfg ?? {}) };
  const supply = input.supply ?? {}, stock = input.stock ?? {}, reserve = input.reserve ?? {}, stores = input.stores ?? {};
  const storeCap = input.storeCapPerHour ?? 50 * 7200;
  const owned = input.workshops?.owned ?? 0, buildable = input.workshops?.buildable ?? 0, Wmax = owned + buildable;
  const defRegion = Object.keys(stores)[0] ?? 'default';
  const goods = input.goods.map((g, k) => {
    const uph = g.unitsPerWorkshopHour > 0 ? g.unitsPerWorkshopHour : 0, dem = g.demandPerHour > 0 ? g.demandPerHour : 0;
    return {
      ...g, _k: k, region: g.region ?? defRegion, uph, dem, cents: g.unitCents > 0 ? g.unitCents : 0,
      inputs: g.inputs ?? (g.planksPerUnit ? { Planks: g.planksPerUnit } : {}),
      c: (g.unitCents > 0 ? g.unitCents : 0) * uph,
      cap: uph && dem ? Math.min(dem / uph, Wmax) : 0,
    };
  });
  const items = [...new Set(goods.flatMap((g) => Object.keys(g.inputs)))];
  const budget = Object.fromEntries(items.map((i) => [i, (supply[i] ?? 0) + Math.max(0, (stock[i] ?? 0) - (reserve[i] ?? 0)) / cfg.stockBurnHours]));
  const use = (g, i) => (g.inputs[i] ?? 0) * g.uph;
  const eligible = goods.filter((g) => g.floorOk && g.c > 0);
  const eligibleSet = new Set(eligible);

  const rowsFor = (gs) => [
    { kind: 'workshops', a: gs.map(() => 1), b: Wmax },
    ...items.map((i) => ({ kind: i === 'Planks' ? 'planks' : 'inputs', item: i, a: gs.map((g) => use(g, i)), b: budget[i] })),
    ...gs.map((g, k) => ({ kind: 'demand', good: g, a: gs.map((_, j) => +(j === k)), b: g.cap })),
  ];
  const allRows = rowsFor(goods);
  for (const r of allRows) r.tol = 1e-9 * Math.max(1, Math.abs(r.b));
  const maxC = Math.max(1, ...eligible.map((g) => g.c));
  function solve(gs) {
    if (!gs.length) return { gs, x: [], obj: 0 };
    const rows = rowsFor(gs);
    const sc = rows.map((r) => Math.max(...r.a.map(Math.abs)) || 1);
    const x = simplex(gs.map((g) => g.c / maxC - 1e-7), rows.map((r, k) => r.a.map((v) => v / sc[k])), rows.map((r, k) => Math.max(0, r.b) / sc[k]));
    return { gs, x, obj: gs.reduce((s, g, k) => s + g.c * x[k], 0) };
  }
  let lp = solve(eligible);
  if (lp.x.filter((v) => v > 1e-9).length > cfg.maxShelves) {
    const acc = [];
    const pick = (from, k, start = 0) => {
      if (acc.length === k) { const s = solve(acc); if (s.obj > lp.obj || lp.x.filter((v) => v > 1e-9).length > k) lp = s; return; }
      for (let i = start; i < from.length; i++) { acc.push(from[i]); pick(from, k, i + 1); acc.pop(); }
    };
    pick(eligible, cfg.maxShelves);
  }

  const fits = (x, slack = null) => {
    for (let ri = 0; ri < allRows.length; ri++) {
      const r = allRows[ri], a = r.a;
      let lhs = 0;
      for (let k = 0; k < a.length; k++) lhs += a[k] * x[k];
      if (lhs > r.b + r.tol + ((slack && r.item && slack[r.item]) || 0)) return false;
    }
    return true;
  };
  const plan = new Array(goods.length).fill(0);
  for (let i = 0; i < lp.gs.length; i++) plan[lp.gs[i]._k] = Math.floor(lp.x[i] + 1e-9);
  let used = 0;
  for (let k = 0; k < plan.length; k++) if (plan[k] > 0) used++;
  for (;;) {
    let best = -1;
    for (let k = 0; k < goods.length; k++) {
      const g = goods[k];
      if (!eligibleSet.has(g) || (plan[k] === 0 && used >= cfg.maxShelves) || (best >= 0 && g.c <= goods[best].c)) continue;
      plan[k]++;
      if (fits(plan)) best = k;
      plan[k]--;
    }
    if (best < 0) break;
    if (plan[best] === 0) used++;
    plan[best]++;
  }

  const value = (x) => goods.reduce((s, g, k) => s + g.cents * Math.min(x[k] * g.uph, g.dem), 0);
  const cur = goods.map((g) => g.current ?? 0);
  const curOk = fits(cur, cfg.curSlack) && goods.every((g, k) => !cur[k] || eligibleSet.has(g)) && cur.filter((v) => v > 0).length <= cfg.maxShelves;
  const keep = curOk && value(plan) <= value(cur) * (1 + cfg.moveGainPct / 100);
  const x = keep ? cur : plan;
  const alloc = Object.fromEntries(goods.map((g, k) => [g.id, x[k]]));

  const moves = [];
  if (!keep) {
    const out = [], inn = [];
    goods.forEach((g, k) => { const d = x[k] - cur[k]; if (d < 0) out.push([g.id, -d]); else if (d > 0) inn.push([g.id, d]); });
    for (const t of inn) {
      while (t[1] > 0 && out.length) {
        const n = Math.min(t[1], out[0][1]);
        moves.push({ from: out[0][0], to: t[0], n });
        t[1] -= n; out[0][1] -= n;
        if (!out[0][1]) out.shift();
      }
      if (t[1] > 0) moves.push({ from: 'pool', to: t[0], n: t[1] });
    }
    for (const [id, n] of out) moves.push({ from: id, to: 'pool', n });
  }

  const byPrice = (a, b) => b.cents - a.cents;
  const shelfGoods = [...goods.filter((g, k) => x[k] > 0).sort(byPrice), ...goods.filter((g, k) => !x[k] && g.stock > 0).sort(byPrice)]
    .slice(0, cfg.maxShelves).sort(byPrice);
  const storesNeeded = {};
  for (const g of shelfGoods) {
    const k = goods.indexOf(g);
    storesNeeded[g.region] = (storesNeeded[g.region] ?? 0) + Math.min(x[k] * g.uph, g.dem);
  }
  for (const r in storesNeeded) storesNeeded[r] = Math.max(1, Math.ceil(storesNeeded[r] / storeCap - 1e-9));

  const tight = [];
  for (const r in storesNeeded) if (storesNeeded[r] > (stores[r] ?? 0)) tight.push({ kind: 'stores', text: 'stores: need ' + storesNeeded[r] + ' in ' + r + ', have ' + (stores[r] ?? 0) });
  const lpSet = new Set(lp.gs);
  const lpX = new Array(goods.length).fill(0);
  for (let i = 0; i < lp.gs.length; i++) lpX[lp.gs[i]._k] = lp.x[i];
  for (const r of allRows) {
    const lhs = r.a.reduce((s, a, k) => s + a * lpX[k], 0);
    if (r.kind === 'demand' ? !lpSet.has(r.good) : !eligible.length) continue;
    if (r.kind === 'demand' && r.good.dem / r.good.uph >= Wmax) continue;
    if (lhs < r.b - 1e-7 * Math.max(1, r.b)) continue;
    if (r.kind === 'workshops') tight.push(buildable > 0 ? { kind: 'workshops', text: 'Workshops ' + Wmax + ' (owned ' + owned + ' + buildable ' + buildable + ')' } : { kind: 'money', text: 'Workshops ' + owned + ', buildable=0 (no cash or acres for another)' });
    else if (r.kind === 'demand') tight.push({ kind: 'demand', text: r.good.name + ' demand ' + Math.round(r.good.dem) + '/h' });
    else tight.push({ kind: r.kind, text: r.item + ' ' + Math.round(r.b) + '/h fully used' });
  }
  const order = ['stores', 'money', 'workshops', 'planks', 'inputs', 'demand'];
  tight.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  const spareWorkshops = Math.max(0, owned - x.reduce((s, v) => s + v, 0));

  return {
    alloc, shelves: shelfGoods.map((g) => g.id), storesNeeded,
    binding: tight[0]?.kind ?? 'none', bindings: [...new Set(tight.map((t) => t.kind))],
    detail: tight.length ? tight.map((t) => t.text).join('; ') + (spareWorkshops ? '; ' + spareWorkshops + ' Workshops spare' : '') : eligible.length ? 'nothing binds' : 'no good has a floor',
    dollarsPerHour: value(x) / 100, lpDollarsPerHour: lp.obj / 100, moves, spareWorkshops, budget,
  };
}
