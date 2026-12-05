import { REFINERY_CD, acrePriceCents, usd, createHelpers } from './names.js';
import { createConditions } from './conditions.js';
import { createRunner } from './runner.js';

export function createCorePlan(core = globalThis.idleCore) {
  const W = typeof window !== 'undefined' ? window : globalThis;
  if (!core) throw new Error('the shared core did not load');
  if (!core.planner || !core.coreMath) throw new Error('planner / core-math did not load');
  if (W.corePlan?._unload) W.corePlan._unload();

  const store = (() => { try { return W.localStorage ?? null; } catch { return null; } })();
  const sstore = (() => { try { return W.sessionStorage ?? null; } catch { return null; } })();
  const KEY = 'corePlan.v1', LIVE_KEY = KEY + '.live', LOCK_KEY = KEY + '.lock';
  const TAG = 'CP';
  const TAB = Math.random().toString(36).slice(2, 8);

  const PLAN = core.plans.current().core;
  const DEFAULTS = {
    dryRun: false,
    intervalMs: 5000, confirmMs: 8000, maxFails: 3, cmdsPerMin: 20,
    ...core.plans.copy(PLAN.defaults),
    liveResume: true,
    resumeSeconds: 60,
  };
  const SESSION_ONLY = ['dryRun'];
  const cfg = { ...DEFAULTS };
  const ENGINE_ITEMS = PLAN.engineItems;
  const UNLOCKS = PLAN.unlocks;

  const directors = [];
  const memCache = new Map();
  let memWriteFailed = false;
  const onStorage = (e) => { if (!e?.key) memCache.clear(); else memCache.delete(e.key); };
  if (typeof W.addEventListener === 'function') W.addEventListener('storage', onStorage);
  const memOf = (name) => {
    const k = KEY + '.mem.' + name;
    const readCached = () => {
      const raw = store?.getItem(k) ?? null;
      const hit = memCache.get(k);
      if (hit && hit.raw === raw) return hit.val;
      let o = {};
      try { o = JSON.parse(raw || '{}') ?? {}; } catch {}
      memCache.set(k, { raw, val: o });
      return o;
    };
    return {
      get: readCached,
      set: (patch) => {
        const o = { ...readCached(), ...patch };
        const raw = JSON.stringify(o);
        try {
          store?.setItem(k, raw);
          memWriteFailed = false;
          memCache.set(k, { raw, val: o });
        } catch {
          memWriteFailed = true;
          memCache.delete(k);
        }
        return o;
      },
    };
  };
  memOf._root = memOf;
  memOf._hasWriteError = () => memWriteFailed;

  function apply(o) {
    const applied = [], skipped = [];
    for (const [k, v] of Object.entries(o ?? {})) {
      const ok = k in DEFAULTS && !SESSION_ONLY.includes(k) && typeof v === typeof DEFAULTS[k]
        && !(typeof v === 'number' && !Number.isFinite(v)) && !(typeof v === 'number' && v < 0);
      if (ok) { cfg[k] = v; applied.push(k); } else skipped.push(k);
    }
    return { applied, skipped };
  }
  const save = () => {
    try {
      store?.setItem(KEY, JSON.stringify({ cfg: Object.fromEntries(Object.entries(cfg).filter(([k]) => !SESSION_ONLY.includes(k))) }));
    } catch {}
  };
  function restore() { try { const o = JSON.parse(store?.getItem(KEY) || 'null'); if (o?.cfg) apply(o.cfg); } catch {} }

  const helpers = createHelpers(core, cfg);
  const cond = createConditions(core, cfg, DEFAULTS, PLAN, {
    directors,
    getCorePlan: () => W.corePlan,
    getEarlyGame: () => W.earlyGame,
    restore,
  });
  const runner = createRunner(core, cfg, {
    W, store, sstore, KEY, LIVE_KEY, LOCK_KEY, TAG, TAB, UNLOCKS,
    view: helpers.view,
    decide: cond.decide,
    directors,
    memOf,
  });

  core.reserves.register('corePlan', {
    reserve: () => {
      const last = runner.plan();
      if (!runner.running || !last?.stage) return null;
      const v = last.cdNeed === false ? null : (last.cdNeed ?? last.nextUnlock), ifId = last._ifId;
      const items = {};
      if (PLAN.reserve.stages.includes(last.stage)) {
        if (last._failPath) { if (last._wfId != null) items[last._wfId] = last._wfKeep ?? Infinity; }
        else for (const id of last._keepIds ?? []) if (id != null) items[id] = Infinity;
      } else if (ifId != null) {
        const k = Math.min(cfg.ifReserve, last._ifNeed ?? Infinity);
        if (k > 0) items[ifId] = k;
      }
      return { moneyFloor: 0, items, nextTech: v ? { b: v.b, name: v.name, cd: v.cd, prereqsMet: v.prereqsMet, note: v.note } : null, phase: null };
    },
    busy: () => runner.busy,
    hold: (w) => runner.hold(w),
    release: (w) => runner.release(w),
  });

  const api = {
    cfg, DEFAULTS,
    get running() { return runner.running; },
    get busy() { return runner.busy; },
    get active() { return runner.active; },
    status: runner.status,
    plan: runner.plan,
    start: runner.start,
    stop: runner.stop,
    addDirector: cond.addDirector,
    ENGINE_ITEMS,
    directors: () => directors.map((d) => d.name),
    _usd: usd,
    _acrePriceCents: acrePriceCents,
    _billNeed: helpers.billNeed,
    _refineryCd: REFINERY_CD,
    _buySteps: helpers.buySteps,
    _floorObj: helpers.floorObj,
    _floorAction: helpers.floorAction,
    hold: runner.hold,
    release: runner.release,
    duties: runner.duties,
    cancelResume: runner.cancelResume,
    importCfg(o) { const r = apply(o?.cfg ?? o); save(); return r; },
    exportCfg() { return { cfg: Object.fromEntries(Object.entries(cfg).filter(([k]) => !SESSION_ONLY.includes(k))) }; },
    resetCfg() { Object.assign(cfg, DEFAULTS); save(); },
    _ifNeed: cond.ifNeed,
    _view: helpers.view,
    _decide: cond.decide,
    _step: runner.step,
    _names: helpers.names,
    _startConditions: cond.startConditions,
    _endConditions: cond.endConditions,
    _nextUnlock: cond.nextUnlock,
    _trackCash: runner.trackCash,
    _cashTrend60: runner.cashTrend60,
    _setPacer: runner.setPacer,
    _unload: () => {
      if (typeof W.removeEventListener === 'function') W.removeEventListener('storage', onStorage);
      memCache.clear();
      runner.unload();
    },
  };

  W.corePlan = api;
  restore();
  try {
    const f = JSON.parse(sstore?.getItem(LIVE_KEY) || 'null');
    if (cfg.liveResume && f && Date.now() - f.t < 10 * 60000) {
      runner.start({ dryRun: false });
    }
  } catch {}
  console.log('[corePlan] ready: corePlan.status() reads the stage and conditions; corePlan.start() goes live, corePlan.start({ dryRun: true }) is a dry run');
  return api;
}
