// ---- LAB RUNNER PURE LOGIC -------------------------------------------------
export const LAB = 14;
export const MD = 25, RD = 26, CATALYST = 63;
export const TIERS = [
  { name: 'I', base: 90, md: 1000, rd: 0, cat: 0 },
  { name: 'II', base: 70, md: 10000, rd: 5, cat: 0 },
  { name: 'III', base: 50, md: 100000, rd: 0, cat: 1 },
];
export const FOCUS = ['Process study', 'Module fabrication', 'Quality engineering'];
export const LIST_MAX = 50;
export const MAX_FAILS = 5;
export const MODE_IDS = ['process', 'modules', 'list'];
export const SESSION_ONLY = ['dryRun'];

export const DEFAULTS = {
  mode: 'process',
  tierMode: 'best',
  mdReserve: 5000,
  autoClaim: true,
  keepLive: true,
  dryRun: false,
  list: [],
  intervalMs: 10000,
  delayMs: 500,
  jitterMinMs: 150,
  jitterMaxMs: 900,
  timeoutMs: 8000,
};

export const clone = (v) => JSON.parse(JSON.stringify(v));
export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const validEntry = (e) => !!e && typeof e === 'object' && Number.isInteger(e.product) && e.product >= 0
  && [0, 1, 2].includes(e.focus) && (e.tier === 'default' || [1, 2, 3].includes(e.tier));

export const VALID = {
  mode: (v) => MODE_IDS.includes(v),
  tierMode: (v) => v === 'best' || v === 1 || v === 2 || v === 3,
  mdReserve: (v) => isNum(v) && v >= 0,
  autoClaim: (v) => typeof v === 'boolean',
  keepLive: (v) => typeof v === 'boolean',
  list: (v) => Array.isArray(v) && v.length <= LIST_MAX && v.every(validEntry),
  intervalMs: (v) => isNum(v) && v >= 500 && v <= 600000,
  delayMs: (v) => isNum(v) && v >= 0 && v <= 60000,
  jitterMinMs: (v) => isNum(v) && v >= 0 && v <= 60000,
  jitterMaxMs: (v) => isNum(v) && v >= 0 && v <= 60000,
  timeoutMs: (v) => isNum(v) && v >= 500 && v <= 120000,
};
export const entryOf = (e) => ({ product: e.product, focus: e.focus, tier: e.tier });
export const take = (k, v) => (k === 'list' ? v.map(entryOf) : clone(v));

const asMap = (x) => (Array.isArray(x) ? new Map(x.map((o) => [o.id, o])) : new Map(Object.entries(x ?? {}).map(([k, o]) => [+k, o])));
const ixCache = new WeakMap();

export function index(catalog) {
  let ix = ixCache.get(catalog);
  if (ix) return ix;
  const items = asMap(catalog.items), recipes = asMap(catalog.recipes), buildings = asMap(catalog.buildings);
  const fromInputs = new Set();
  for (const r of recipes.values()) if (r.inputs?.length > 0) for (const o of r.outputs ?? []) fromInputs.add(o.item);
  const products = new Map();
  for (const [id, it] of items) if (it.base_value > 0 && !it.floor_piece && fromInputs.has(id)) products.set(id, it);
  const minTicks = new Map();
  for (const r of recipes.values()) {
    if (!(r.inputs?.length > 0 && r.ticks > 0)) continue;
    for (const o of r.outputs ?? []) {
      const prev = minTicks.get(o.item);
      if (prev === undefined || r.ticks < prev) minTicks.set(o.item, r.ticks);
    }
  }
  const projectHours = new Map();
  for (const id of products.keys()) {
    const t = minTicks.get(id);
    projectHours.set(id, Math.min(12, Math.max(1, t !== undefined ? 4 * t / 7200 : 1)));
  }
  const byName = [...products.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  ix = { items, recipes, buildings, products, byName, projectHours };
  ixCache.set(catalog, ix);
  return ix;
}

export const pname = (ix, id) => ix.items.get(id)?.name ?? 'item ' + id;
export const focusName = (c) => FOCUS[c] ?? 'focus ' + c;
export const tierLabel = (t) => 'Tier ' + (TIERS[t]?.name ?? t);
export function fmtLeft(ticks) {
  const m = Math.ceil(ticks / 120);
  if (!(m >= 1)) return '<1m';
  return m >= 60 ? Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : '') : m + 'm';
}
export function rewardText(rw) {
  if (rw == null || rw === '') return '';
  let s = '';
  try { s = typeof rw === 'string' ? rw : JSON.stringify(rw); } catch { return ''; }
  return s.length > 80 ? s.slice(0, 79) + '…' : s;
}

export function regionIds(st) {
  const ids = new Set(Object.keys(st.building_pool ?? {}).map(Number));
  for (const g of Object.values(st.groups ?? {})) ids.add(g.region ?? 0);
  return [...ids].filter(Number.isInteger).sort((a, b) => a - b);
}
export function labsIn(st, region) {
  let n = st.building_pool?.[region]?.[LAB] ?? 0;
  for (const g of Object.values(st.groups ?? {})) if (g.building === LAB && (g.region ?? 0) === region) n += g.count ?? 0;
  return n;
}
export function slotOf(st, region) {
  const m = st.mfg_research?.[String(region)];
  if (m != null) return m;
  if (region === 0 && st.research?.product != null) return st.research;
  return (st.research_queue ?? []).find((q) => q?.product != null && q.region === region) ?? null;
}
export function insightful(st) {
  let pct = 0;
  for (const g of Object.values(st.groups ?? {})) {
    if (g.building !== LAB) continue;
    for (const m of Object.values(g.modules ?? {})) {
      const def = st.module_defs?.[m && typeof m === 'object' ? m.id : m];
      for (const q of def?.quirks ?? []) if (q?.kind === 'Insightful') pct += Number(q.pct) || 0;
    }
  }
  return pct;
}
export const successPct = (tier, focus, bonus) => Math.min(95, Math.floor((TIERS[tier].base - 5 * focus) * (100 + bonus) / 100));

export function produced(st, ix) {
  const out = new Map();
  for (const g of Object.values(st.groups ?? {})) {
    if (g.recipe == null || !(g.count > 0) || g.paused) continue;
    const rc = ix.recipes.get(g.recipe);
    for (const o of rc?.outputs ?? []) {
      if (ix.products.has(o.item)) out.set(o.item, (out.get(o.item) ?? 0) + (ix.products.get(o.item).base_value || 0) * (o.amount || 0) * g.count / Math.max(1, rc.ticks || 1));
    }
  }
  return out;
}

function projectHours(ix, id) {
  if (ix.projectHours) return ix.projectHours.get(id) ?? 1;
  let t = Infinity;
  for (const r of ix.recipes.values()) if (r.inputs?.length && (r.outputs ?? []).some((o) => o.item === id) && r.ticks > 0) t = Math.min(t, r.ticks);
  return Math.min(12, Math.max(1, Number.isFinite(t) ? 4 * t / 7200 : 1));
}

export function pick(st, ix, c, counts, next) {
  if (c.mode === 'list') {
    const n = c.list.length;
    if (!n) return { wait: 'the custom list is empty' };
    const from = Number.isInteger(next) && next >= 0 ? next % n : 0;
    for (let k = 0; k < n; k++) {
      const i = (from + k) % n, e = c.list[i];
      if (e && ix.products.has(e.product) && FOCUS[e.focus] && (e.tier === 'default' || TIERS[e.tier - 1])) return { product: e.product, focus: e.focus, tier: e.tier, index: i };
    }
    return { wait: 'no list entry is a qualifying product' };
  }
  const focus = c.mode === 'modules' ? 1 : 0;
  const made = produced(st, ix), pool = [...made.keys()];
  if (!pool.length) {
    const top = focus === 1 ? [...ix.products.values()].sort((a, b) => b.base_value - a.base_value || a.id - b.id)[0] : null;
    return top ? { product: top.id, focus, tier: 'default' } : { wait: 'no produced product qualifies' };
  }
  const scores = new Map();
  for (const id of pool) scores.set(id, (made.get(id) || 0) / projectHours(ix, id) / (1 + (counts[id] ?? 0)));
  pool.sort((a, b) => scores.get(b) - scores.get(a) || a - b);
  return { product: pool[0], focus, tier: 'default' };
}

const RICH = 10;

export function createLabDecider(core) {
  const { regionName } = core;
  const fmt = core.ui.fmt;

  function shortfall(t, have, region, reserve) {
    const k = TIERS[t];
    if (k.cat && have.cat < k.cat) return `Tier ${k.name} needs a Catalyst in ${regionName(region)}`;
    if (k.rd && have.rd < k.rd) return `Tier ${k.name} needs ${k.rd} Research Data (have ${fmt(have.rd)})`;
    if (have.md - k.md < reserve) return `MD ${fmt(have.md)} < ${fmt(k.md)} + reserve ${fmt(reserve)}`;
    return '';
  }
  const richOk = (t, have, region, reserve) => t === 0 || (!shortfall(t, have, region, reserve) && have.md - TIERS[t].md >= reserve + RICH * TIERS[t].md);

  function decide(st, catalog, cfgIn, memIn) {
    const c = { ...DEFAULTS, ...cfgIn, list: Array.isArray(cfgIn?.list) ? cfgIn.list : [] };
    const ix = index(catalog);
    const ids = regionIds(st);
    const labs = {};
    let owned = 0;
    for (const r of ids) { labs[r] = labsIn(st, r); owned += labs[r]; }
    const insight = insightful(st);
    const bonus = owned + insight;
    const md = st.items?.[MD] ?? 0, rd = st.items?.[RD] ?? 0;
    const left = { md, rd, cat: {} };
    const counts = { ...(memIn?.counts ?? {}) };
    let next = memIn?.next ?? 0;
    const pending = (st.pending_results ?? []).filter((p) => Number.isFinite(p?.tick)).sort((a, b) => a.tick - b.tick);
    const actions = [], regions = [];

    if (c.autoClaim && pending.length) {
      const p = pending[0];
      const label = `${pname(ix, p.product)} · ${focusName(p.context)} · ${tierLabel(p.tier)}`, reward = rewardText(p.reward);
      actions.push({
        kind: 'claim', key: 'claim:' + p.tick, tick: p.tick, label, reward,
        msg: { type: 'ClaimResearch', tick: p.tick }, reason: 'claim ' + label + (reward ? ' (' + reward + ')' : ''),
      });
    }
    for (const r of ids) {
      if (!labs[r]) continue;
      const slot = slotOf(st, r);
      const row = { region: r, name: regionName(r), labs: labs[r], slot, wait: '', start: null, catalyst: st.stock?.[r]?.[CATALYST] ?? 0 };
      regions.push(row);
      if (slot) {
        row.wait = `slot busy: ${pname(ix, slot.product)} ${focusName(slot.context)}, ` + (slot.remaining != null ? fmtLeft(slot.remaining) + ' left' : 'queued');
        continue;
      }
      const p = pick(st, ix, c, counts, next);
      if (p.wait) { row.wait = p.wait; continue; }
      const have = { md: left.md, rd: left.rd, cat: left.cat[r] ?? row.catalyst };
      const setting = p.tier === 'default' ? c.tierMode : p.tier;
      const best = setting === 'best' || !TIERS[setting - 1];
      const ladder = best ? [2, 1, 0] : [setting - 1];
      let tier = ladder.find((t) => !shortfall(t, have, r, c.mdReserve) && (!best || richOk(t, have, r, c.mdReserve)));
      const k0 = TIERS[ladder[0]];
      if (tier === undefined && !best && p.index != null && ladder[0] > 0 && ((k0.rd && have.rd < k0.rd) || (k0.cat && have.cat < k0.cat)) && !shortfall(0, have, r, c.mdReserve)) tier = 0;
      if (tier === undefined) { row.wait = shortfall(ladder[ladder.length - 1], have, r, c.mdReserve); continue; }
      const k = TIERS[tier], pct = successPct(tier, p.focus, bonus);
      const label = `${pname(ix, p.product)} · ${focusName(p.focus)} · Tier ${k.name}`;
      const a = {
        kind: 'start', key: 'start:' + r, region: r, regionName: row.name, product: p.product, focus: p.focus, tier, index: p.index, pct, label,
        msg: { type: 'StartResearch', product: p.product, context: p.focus, tier, region: r },
        reason: `start ${label} in ${row.name} (${pct}% success)`,
      };
      row.start = a;
      actions.push(a);
      left.md -= k.md; left.rd -= k.rd; left.cat[r] = have.cat - k.cat;
      counts[p.product] = (counts[p.product] ?? 0) + 1;
      if (p.index != null) next = (p.index + 1) % c.list.length;
    }
    const info = { actions, regions, pending: pending.length, md, rd, labs: owned, insight, bonus };
    if (actions.length) return { ...actions[0], ...info };
    const wait = regions.length ? regions.map((x) => (regions.length > 1 ? x.name + ': ' : '') + x.wait).join(' | ') : 'no Manufacturing Lab built yet';
    return { wait, ...info };
  }

  function checkGame(st, catalog) {
    const bad = [];
    const miss = core.missingFields(st, ['groups', 'stock', 'ssi', 'items']);
    if (miss.length) bad.push('state is missing ' + miss.join(', '));
    const ix = index(catalog);
    if (!ix.items.size) bad.push('catalog.items is empty');
    if (!ix.recipes.size) bad.push('catalog.recipes is empty');
    if (!/lab/i.test(ix.buildings.get(LAB)?.name ?? '')) bad.push(`building ${LAB} is not the Manufacturing Lab`);
    /** @type {Array<[number, string]>} */
    const checks = [[MD, 'Manufacturing Data'], [RD, 'Research Data'], [CATALYST, 'Catalyst']];
    for (const [id, word] of checks) {
      if (!String(ix.items.get(id)?.name ?? '').includes(word)) bad.push(`item ${id} is not ${word}`);
    }
    if (!ix.products.size) bad.push('no product qualifies for research');
    return bad;
  }

  return { decide, checkGame };
}
