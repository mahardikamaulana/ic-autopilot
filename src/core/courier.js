// ---- shared courier arbiter & reusable priority rules (core.courier) ----------

export const COURIER_POLICIES = {
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    order: ['autoTransfer', 'autoWithdraw', 'autoSell'],
    maxConsecutive: 3,
  },
  transferFirst: {
    id: 'transferFirst',
    label: 'Transfers first',
    order: ['autoTransfer', 'autoWithdraw', 'autoSell'],
    maxConsecutive: 5,
  },
  sellFirst: {
    id: 'sellFirst',
    label: 'Auto ship first',
    order: ['autoSell', 'autoWithdraw', 'autoTransfer'],
    maxConsecutive: 3,
  },
};

export const PRIORITY_PRESETS = {
  balanced: [
    { type: 'jobPriority' },
    { type: 'deficitRatio' },
    { type: 'roundRobin' },
  ],
  fuelFirst: [
    { type: 'jobPriority' },
    { type: 'tier', label: 'Fuel', match: { items: ['Fuel'] }, tier: 100 },
    { type: 'tier', label: 'Kit parts', match: { items: ['Iron Frame', 'Concrete', 'Glass', 'Wooden Frame'] }, tier: 80 },
    { type: 'deficitRatio' },
    { type: 'roundRobin' },
  ],
  kitFirst: [
    { type: 'jobPriority' },
    { type: 'tier', label: 'Kit parts', match: { items: ['Iron Frame', 'Concrete', 'Glass', 'Wooden Frame'] }, tier: 100 },
    { type: 'tier', label: 'Fuel', match: { items: ['Fuel'] }, tier: 80 },
    { type: 'deficitRatio' },
    { type: 'roundRobin' },
  ],
  starvationFirst: [
    { type: 'deficitRatio' },
    { type: 'roundRobin' },
  ],
};

export function resolvePolicy(spec) {
  if (typeof spec === 'string') {
    const p = COURIER_POLICIES[spec] ?? COURIER_POLICIES.balanced;
    return { id: p.id, label: p.label, order: [...p.order], maxConsecutive: p.maxConsecutive };
  }
  if (spec && Array.isArray(spec.order) && spec.order.length) {
    return {
      id: spec.id ?? 'custom',
      label: spec.label ?? 'Custom',
      order: [...spec.order],
      maxConsecutive: Math.max(1, Math.floor(Number(spec.maxConsecutive) || 3)),
    };
  }
  const d = COURIER_POLICIES.balanced;
  return { id: d.id, label: d.label, order: [...d.order], maxConsecutive: d.maxConsecutive };
}

export function resolveRules(spec) {
  if (typeof spec === 'string') {
    return (PRIORITY_PRESETS[spec] ?? PRIORITY_PRESETS.balanced).map((r) => ({ ...r }));
  }
  if (Array.isArray(spec) && spec.length) {
    return spec.map((r) => ({ ...r }));
  }
  if (spec && typeof spec === 'object') {
    const out = [];
    if (Array.isArray(spec.rules)) out.push(...spec.rules.map((r) => ({ ...r })));
    if (typeof spec.preset === 'string') out.push(...(PRIORITY_PRESETS[spec.preset] ?? []).map((r) => ({ ...r })));
    if (out.length) return out;
  }
  return PRIORITY_PRESETS.balanced.map((r) => ({ ...r }));
}

const catIdxCache = new WeakMap();
function buildCatalogIndex(catalog) {
  if (catalog && catIdxCache.has(catalog)) return catIdxCache.get(catalog);
  const byName = new Map();
  const byId = new Map();
  for (const it of catalog?.items ?? []) {
    if (!it) continue;
    byId.set(it.id, it);
    if (typeof it.name === 'string') byName.set(it.name.toLowerCase(), it.id);
  }
  const res = { byName, byId };
  if (catalog) catIdxCache.set(catalog, res);
  return res;
}

function asEntry(x) {
  if (x && typeof x === 'object' && 'job' in x) return x;
  return { job: x, decision: null, destStock: 0, inFlight: 0, destEff: 0, load: 0 };
}

function listMatch(val, allowed) {
  if (allowed == null) return true;
  const arr = Array.isArray(allowed) ? allowed : [allowed];
  return arr.includes(val);
}

function matchTier(entry, match, catIdx) {
  if (!match) return true;
  const job = entry.job ?? {};
  if (match.items != null) {
    const arr = Array.isArray(match.items) ? match.items : [match.items];
    const hit = arr.some((x) => {
      if (typeof x === 'number') return x === job.item;
      if (typeof x === 'string') {
        const id = catIdx.byName.get(x.toLowerCase());
        return id != null && id === job.item;
      }
      return false;
    });
    if (!hit) return false;
  }
  if (!listMatch(job.from, match.from)) return false;
  if (!listMatch(job.to, match.to)) return false;
  if (match.regions != null) {
    const regs = Array.isArray(match.regions) ? match.regions : [match.regions];
    if (!regs.includes(job.from) && !regs.includes(job.to)) return false;
  }
  if (match.tags != null) {
    const req = Array.isArray(match.tags) ? match.tags : [match.tags];
    const have = Array.isArray(job.tags) ? job.tags : [];
    if (!req.some((t) => have.includes(t))) return false;
  }
  return true;
}

// Collapse contiguous tier rules into one comparator step so tier numbers always beat lower tier numbers regardless of array order.
function compileSteps(rules) {
  const steps = [];
  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
    if (!r || !r.type) continue;
    if (r.type === 'tier') {
      const tiers = [r];
      while (i + 1 < rules.length && rules[i + 1]?.type === 'tier') tiers.push(rules[++i]);
      steps.push({ type: 'tierGroup', tiers });
    } else {
      steps.push(r);
    }
  }
  return steps;
}

function evalStep(step, entry, catIdx) {
  const job = entry.job ?? {};
  switch (step.type) {
    case 'jobPriority': {
      const p = Number.isFinite(Number(job.priority)) && job.priority !== null && job.priority !== '' ? Number(job.priority) : 0;
      return { dir: -1, val: p, reason: p !== 0 ? 'Priority ' + p : '' };
    }
    case 'tierGroup': {
      let bestTier = 0, label = '';
      for (const t of step.tiers) {
        if (!matchTier(entry, t.match, catIdx)) continue;
        const score = Number(t.tier ?? 50);
        if (score > bestTier) { bestTier = score; label = t.label || 'Tier ' + score; }
      }
      return { dir: -1, val: bestTier, reason: label };
    }
    case 'deficitRatio': {
      const minDest = Math.max(1, Number(job.minDest) || 1);
      const destEff = Number.isFinite(entry.destEff) ? entry.destEff : (Number(entry.destStock) || 0) + (Number(entry.inFlight) || 0);
      const ratio = destEff / minDest;
      return { dir: 1, val: ratio, reason: 'Starved ' + Math.round(ratio * 100) + '%' };
    }
    case 'fullLoad': {
      const load = Number(entry.load) || 0;
      const n = Number(entry.decision?.n) || 0;
      const full = load > 0 && n >= load ? 1 : 0;
      return { dir: -1, val: full, reason: full ? 'Full load' : '' };
    }
    case 'roundRobin': {
      const last = Number(job.last) || 0;
      return { dir: 1, val: last, reason: 'Round-robin' };
    }
    default:
      return { dir: 0, val: 0, reason: '' };
  }
}

export function rankJobs(entries, rulesSpec, ctx = {}) {
  const list = Array.isArray(entries) ? entries.slice() : [];
  if (list.length <= 1) return list;
  const rules = resolveRules(rulesSpec);
  const steps = compileSteps(rules);
  const catIdx = buildCatalogIndex(ctx.catalog);

  const scored = list.map((raw, idx) => {
    const entry = asEntry(raw);
    const vals = steps.map((s) => evalStep(s, entry, catIdx));
    return { raw, idx, vals };
  });

  scored.sort((a, b) => {
    for (let i = 0; i < steps.length; i++) {
      const va = a.vals[i].val, vb = b.vals[i].val;
      if (va === vb) continue;
      const dir = steps[i].type === 'deficitRatio' || steps[i].type === 'roundRobin' ? 1 : -1;
      return (va - vb) * dir;
    }
    return a.idx - b.idx;
  });

  return scored.map((s) => s.raw);
}

export function explainJob(raw, rulesSpec, ctx = {}) {
  const entry = asEntry(raw);
  const rules = resolveRules(rulesSpec);
  const steps = compileSteps(rules);
  const catIdx = buildCatalogIndex(ctx.catalog);
  for (const s of steps) {
    const res = evalStep(s, entry, catIdx);
    if (res.reason && ((s.type === 'jobPriority' && res.val !== 0) || (s.type === 'tierGroup' && res.val > 0) || (s.type === 'fullLoad' && res.val > 0))) {
      return res.reason;
    }
  }
  const def = steps.find((s) => s.type === 'deficitRatio');
  if (def) return evalStep(def, entry, catIdx).reason;
  return 'Default';
}

const LOCK_TTL_MS = 15000;
const WAITER_TTL_MS = 5000;

export function createCourier({ getPlanPolicy, now = () => Date.now() } = {}) {
  let holder = null;
  let heldSince = 0;
  let streakOwner = null;
  let streakCount = 0;
  let policyOverride = null;
  const waiters = new Map();
  const lastUsed = new Map();

  function prune() {
    const t = now();
    if (holder && t - heldSince > LOCK_TTL_MS) { holder = null; heldSince = 0; }
    for (const [k, exp] of waiters) if (t >= exp) waiters.delete(k);
  }

  function effectivePolicy() {
    return resolvePolicy(policyOverride ?? getPlanPolicy?.() ?? COURIER_POLICIES.balanced);
  }

  function setPolicy(spec) {
    policyOverride = spec == null || spec === 'plan' ? null : spec;
    return effectivePolicy();
  }

  function noteWaiting(owner) {
    if (!owner) return;
    waiters.set(owner, now() + WAITER_TTL_MS);
  }

  function clearWaiting(owner) {
    if (!owner) return;
    waiters.delete(owner);
  }

  function busyBy() {
    prune();
    return holder;
  }

  function canGo(owner) {
    prune();
    if (holder && holder !== owner) {
      return { ok: false, why: 'courier busy (' + holder + ')' };
    }
    const pol = effectivePolicy();
    const otherWaiters = [...waiters.keys()].filter((w) => w !== owner);
    if (otherWaiters.length && streakOwner === owner && streakCount >= pol.maxConsecutive) {
      return { ok: false, why: 'yielding courier turn' };
    }
    const myRank = pol.order.indexOf(owner);
    if (myRank !== 0 && otherWaiters.length) {
      const rankOf = (o) => { const idx = pol.order.indexOf(o); return idx < 0 ? pol.order.length : idx; };
      const myR = rankOf(owner);
      const higher = otherWaiters.find((w) => rankOf(w) < myR && !(streakOwner === w && streakCount >= pol.maxConsecutive));
      if (higher) return { ok: false, why: 'yielding courier to ' + higher };
    }
    return { ok: true };
  }

  function tryAcquire(owner) {
    const v = canGo(owner);
    if (!v.ok) {
      noteWaiting(owner);
      return null;
    }
    holder = owner;
    heldSince = now();
    waiters.delete(owner);
    let released = false;
    return function release(sent = false) {
      if (released) return;
      released = true;
      if (holder === owner) { holder = null; heldSince = 0; }
      if (sent) {
        streakCount = streakOwner === owner ? streakCount + 1 : 1;
        streakOwner = owner;
        lastUsed.set(owner, now());
      }
    };
  }

  return {
    COURIER_POLICIES,
    PRIORITY_PRESETS,
    resolvePolicy,
    resolveRules,
    rankJobs,
    explainJob,
    effectivePolicy,
    setPolicy,
    busyBy,
    noteWaiting,
    clearWaiting,
    canGo,
    tryAcquire,
    _state: () => ({ holder, streakOwner, streakCount, waiters: [...waiters.keys()], lastUsed: Object.fromEntries(lastUsed) }),
  };
}
