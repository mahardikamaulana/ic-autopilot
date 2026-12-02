// ---- ACHIEVEMENTS (core.achievements) ----------------------------------------
export const ACH_IDS = Object.freeze({
  OPEN_FOR_BUSINESS: 1,
  PRODUCTION_LINE: 2,
  INDUSTRIAL_PARK: 3,
  CONGLOMERATE: 4,
  MEGACORP: 5,
  BRANCH_OFFICE: 6,
  COAST_TO_COAST: 7,
  FULL_THROTTLE: 8,
  HEAVY_COURIER: 9,
  TINKERER: 10,
  LAB_COAT: 11,
  REFINED_TASTE: 12,
  MASTER_REFINER: 13,
  LEGENDARY_ROLL: 14,
  MYTHIC: 15,
  TEN_FIGURES: 16,
  LUCKY_FIND: 17,
  STOCKPILE: 18,
  DEPARTMENT_STORE: 19,
  COLLECTOR: 20,
  SPECIALIST: 21,
  OFF_THE_GRID: 22,
  NIGHT_SHIFT: 23,
  ALL_POINTS: 24,
  AWAY_ON_BUSINESS: 25,
  VERTICAL_INTEGRATION: 26,
  QUALITY_CONTROL: 27,
  FULL_RETAIL: 28,
  COLOR_COORDINATED: 29,
});

export function unlockedSet(st) {
  const out = new Set();
  const raw = st?.achievements;
  if (!raw) return out;
  if (raw instanceof Set) {
    for (const id of raw) { const n = Number(id); if (Number.isFinite(n)) out.add(n); }
    return out;
  }
  if (Array.isArray(raw)) {
    for (const x of raw) {
      const n = Number(typeof x === 'object' && x ? x.id ?? x.achievement : x);
      if (Number.isFinite(n)) out.add(n);
    }
    return out;
  }
  if (typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) {
      if (!v) continue;
      const n = Number(k);
      if (Number.isFinite(n)) out.add(n);
    }
  }
  return out;
}

export const isUnlocked = (st, id) => unlockedSet(st).has(Number(id));

export function totalStock(st, itemId) {
  let n = Number(st?.items?.[itemId]) || 0;
  for (const reg of Object.values(st?.stock ?? {})) n += Number(reg?.[itemId]) || 0;
  return n;
}

export function missingGoods(st, catalog, setName = 'all') {
  const ids = catalog?.goods?.[setName] ?? [];
  return ids.filter((id) => totalStock(st, id) < 1);
}

export function summary(st, catalog) {
  const list = catalog?.achievements ?? [];
  const total = list.length || 29;
  const set = unlockedSet(st);
  const missing = list.length
    ? list.filter((a) => !set.has(a.id)).map((a) => a.id)
    : Array.from({ length: total }, (_, i) => i + 1).filter((id) => !set.has(id));
  const nextId = missing[0] ?? null;
  const nextObj = nextId != null ? list.find((a) => a.id === nextId) : null;
  return {
    unlocked: total - missing.length,
    total,
    missing,
    next: nextObj ? { id: nextObj.id, name: nextObj.name } : nextId != null ? { id: nextId, name: '#' + nextId } : null,
  };
}
