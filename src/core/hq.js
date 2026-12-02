// ---- HEADQUARTERS & STACKING BUFFS (core.hq) --------------------------------
import { ACH_IDS, isUnlocked } from './achievements.js';

export const HQ_MAX_BOUGHT = 98;
export const HQ_BASE_ACRE_CAP = Object.freeze([360, 60, 150, 360]);

export const HQ_TILES = Object.freeze([
  { id: 1, name: 'Land Rights I', branch: 'Estate', effect: 'LandRights', amount: 1, costs: Array(10).fill(1) },
  { id: 2, name: 'Land Rights II', branch: 'Estate', effect: 'LandRights', amount: 1, costs: Array(10).fill(1), requires: 1 },
  { id: 3, name: 'Land Rights III', branch: 'Estate', effect: 'LandRights', amount: 1, costs: Array(20).fill(1), requires: 2 },
  { id: 4, name: 'Rapid Construction I', branch: 'Estate', effect: 'RapidConstruction', amount: 1, costs: Array(10).fill(1), requires: 1 },
  { id: 5, name: 'Rapid Construction II', branch: 'Estate', effect: 'RapidConstruction', amount: 1, costs: Array(10).fill(2), requires: 4 },
  { id: 6, name: 'Site Office I', branch: 'Operations', effect: 'SiteOffice', amount: 1, costs: Array(5).fill(1) },
  { id: 7, name: 'Site Office II', branch: 'Operations', effect: 'SiteOffice', amount: 1, costs: Array(5).fill(1), requires: 6 },
  { id: 8, name: 'Assembly Lines', branch: 'Operations', effect: 'ProductionSpeed', amount: 1, costs: Array(5).fill(4), requires: 7 },
  { id: 9, name: 'Drafting Room', branch: 'Operations', effect: 'DraftingRoom', amount: 1, costs: Array(3).fill(3), requires: 6 },
  { id: 10, name: 'Power Reserve', branch: 'Operations', effect: 'BankStorage', amount: 1, costs: Array(10).fill(1), requires: 6 },
  { id: 11, name: 'Faster Research I', branch: 'Research', effect: 'FasterResearch', amount: 1, costs: Array(5).fill(1) },
  { id: 12, name: 'Faster Research II', branch: 'Research', effect: 'FasterResearch', amount: 1, costs: Array(5).fill(1), requires: 11 },
  { id: 13, name: 'Research Queue', branch: 'Research', effect: 'ResearchQueue', amount: 1, costs: Array(4).fill(2), requires: 11 },
  { id: 14, name: 'Calibration', branch: 'Research', effect: 'CalibratorQuality', amount: 5, costs: Array(4).fill(2), requires: 13 },
  { id: 15, name: 'Fleet Fuel I', branch: 'Logistics', effect: 'FleetFuel', amount: 1, costs: Array(5).fill(1) },
  { id: 16, name: 'Fleet Fuel II', branch: 'Logistics', effect: 'FleetFuel', amount: 1, costs: Array(5).fill(1), requires: 15 },
  { id: 17, name: 'Fleet Speed', branch: 'Logistics', effect: 'FleetSpeed', amount: 2, costs: Array(5).fill(2), requires: 16 },
  { id: 18, name: 'Dispatch Desk', branch: 'Logistics', effect: 'DispatchDesk', amount: 1, costs: Array(2).fill(5), requires: 15 },
  { id: 19, name: 'Auto-ship Load', branch: 'Logistics', effect: 'AutoShipLoad', amount: 1, costs: Array(10).fill(1), requires: 18 },
  { id: 20, name: 'Courier Capacity', branch: 'Logistics', effect: 'CourierCargo', amount: 500, costs: Array(4).fill(2), requires: 15 },
  { id: 21, name: 'Quick Turnaround', branch: 'Logistics', effect: 'CourierTurnaround', amount: 1, costs: Array(2).fill(4), requires: 20 },
  { id: 22, name: 'Brand Office I', branch: 'Commerce', effect: 'RetailAppetite', amount: 1, costs: Array(5).fill(1) },
  { id: 23, name: 'Brand Office II', branch: 'Commerce', effect: 'RetailAppetite', amount: 1, costs: Array(5).fill(1), requires: 22 },
  { id: 24, name: 'Shelf Space', branch: 'Commerce', effect: 'ShelfSpace', amount: 1, costs: Array(2).fill(5), requires: 22 },
]);

export const HQ_XP = Object.freeze([
  0, 83, 174, 276, 388, 512, 650, 801, 969, 1154,
  1358, 1584, 1833, 2107, 2411, 2746, 3115, 3523, 3973, 4470,
  5018, 5624, 6291, 7028, 7842, 8740, 9730, 10824, 12031, 13363,
  14833, 16456, 18247, 20224, 22406, 24815, 27473, 30408, 33648, 37224,
  41171, 45529, 50339, 55649, 61512, 67983, 75127, 83014, 91721, 101333,
  111945, 123660, 136594, 150872, 166636, 184040, 203254, 224466, 247886, 273742,
  302288, 333804, 368599, 407015, 449428, 496254, 547953, 605032, 668051, 737627,
  814445, 899257, 992895, 1096278, 1210421, 1336443, 1475581, 1629200, 1798808, 1986068,
  2192818, 2421087, 2673114, 2951373, 3258594, 3597792, 3972294, 4385776, 4842295, 5346332,
  5902831, 6517253, 7195629, 7944614, 8771558, 9684577, 10692629, 11805606, 13034431,
]);

export const tiles = (catalog) => (Array.isArray(catalog?.hq) && catalog.hq.length ? catalog.hq : HQ_TILES);
export const xpCurve = (catalog) => (Array.isArray(catalog?.hq_xp) && catalog.hq_xp.length ? catalog.hq_xp : HQ_XP);
export const tileById = (catalog, id) => tiles(catalog).find((t) => t.id === Number(id)) ?? null;

export function bought(st) {
  return Math.max(0, Math.min(HQ_MAX_BOUGHT, Math.floor(Number(st?.hq?.bought) || 0)));
}

export const level = (st) => bought(st) + 1;

export function nodeCount(st, chainId) {
  const nodes = st?.hq?.nodes;
  if (!nodes) return 0;
  return Math.max(0, Math.floor(Number(nodes[chainId] ?? nodes[String(chainId)]) || 0));
}

export function pointsSpent(st, catalog) {
  let sum = 0;
  for (const t of tiles(catalog)) {
    const n = Math.min(nodeCount(st, t.id), t.costs?.length ?? 0);
    for (let i = 0; i < n; i++) sum += Number(t.costs[i]) || 0;
  }
  return sum;
}

export const pointsFree = (st, catalog) => Math.max(0, bought(st) - pointsSpent(st, catalog));

export function nextLevelCostCents(st, catalog) {
  const b = bought(st), xp = xpCurve(catalog);
  if (b >= HQ_MAX_BOUGHT || b + 1 >= xp.length) return null;
  return Math.max(0, (xp[b + 1] - xp[b]) * 10000);
}

export function cumulativeSpendCents(st, catalog) {
  const b = bought(st), xp = xpCurve(catalog);
  return Math.max(0, (xp[Math.min(b, xp.length - 1)] ?? 0) * 10000);
}

export const respecCostCents = (st, catalog) => Math.floor(cumulativeSpendCents(st, catalog) * 0.1);

export function isTileMaxed(st, catalog, id) {
  const t = tileById(catalog, id);
  return !!t && nodeCount(st, t.id) >= (t.costs?.length ?? 0);
}

export function nextNodeCost(st, catalog, id) {
  const t = tileById(catalog, id);
  if (!t) return null;
  if (t.requires != null && !isTileMaxed(st, catalog, t.requires)) return null;
  const cur = nodeCount(st, t.id);
  return cur < (t.costs?.length ?? 0) ? (Number(t.costs[cur]) || 0) : null;
}

export function canPick(st, catalog, id) {
  const cost = nextNodeCost(st, catalog, id);
  return cost != null && pointsFree(st, catalog) >= cost;
}

export function effectTotal(st, effectName, catalog) {
  let sum = 0;
  for (const t of tiles(catalog)) {
    if (t.effect !== effectName) continue;
    const n = Math.min(nodeCount(st, t.id), t.costs?.length ?? 0);
    sum += n * (Number(t.amount) || 0);
  }
  return sum;
}

// ---- COMBINED HQ + ACHIEVEMENT STACKING HELPERS -----------------------------

export function acreCap(st, charterLevel = 0, catalog) {
  const base = HQ_BASE_ACRE_CAP[charterLevel] ?? HQ_BASE_ACRE_CAP[0];
  return base + effectTotal(st, 'LandRights', catalog);
}

export function maxShelves(st, base = 4, catalog) {
  return base + effectTotal(st, 'ShelfSpace', catalog);
}

export function retailDemandMult(st, catalog) {
  const hqPct = effectTotal(st, 'RetailAppetite', catalog);
  const achPct = isUnlocked(st, ACH_IDS.FULL_RETAIL) ? 5 : 0;
  return 1 + (hqPct + achPct) / 100;
}

export function productionSpeedBonus(st, catalog) {
  return effectTotal(st, 'ProductionSpeed', catalog);
}

// Quality points per Calibrator module (100 = 1.00 quality).
export function calibratorQualityBonus(st, catalog) {
  const hqPts = effectTotal(st, 'CalibratorQuality', catalog);
  const achPts = isUnlocked(st, ACH_IDS.QUALITY_CONTROL) ? 10 : 0;
  return hqPts + achPts;
}

export function batteryStorageMult(st, catalog) {
  const hqPct = effectTotal(st, 'BankStorage', catalog);
  const achPct = isUnlocked(st, ACH_IDS.NIGHT_SHIFT) ? 1 : 0;
  return 1 + (hqPct + achPct) / 100;
}

export function researchQueueCap(st, catalog) {
  const base = st?.premium ? 5 : 1;
  return base + effectTotal(st, 'ResearchQueue', catalog);
}

export function courierCargoBonus(st, catalog) {
  const hq = effectTotal(st, 'CourierCargo', catalog);
  const ach = isUnlocked(st, ACH_IDS.BRANCH_OFFICE) ? 1000 : 0;
  return hq + ach;
}

export function courierTurnaroundCut(st, catalog) {
  const hq = effectTotal(st, 'CourierTurnaround', catalog);
  const ach = isUnlocked(st, ACH_IDS.HEAVY_COURIER) ? 2 : 0;
  return hq + ach;
}

export function fleetFuelBonus(st, catalog) {
  const hq = effectTotal(st, 'FleetFuel', catalog);
  const ach = isUnlocked(st, ACH_IDS.FULL_THROTTLE) ? 1 : 0;
  return hq + ach;
}

export function fleetSpeedBonus(st, catalog) {
  return effectTotal(st, 'FleetSpeed', catalog);
}
