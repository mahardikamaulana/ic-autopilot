// ---- SHARED CORE (window.idleCore) -------------------------------------------
import { createTimers } from './timers.js';
import { createFiberWalk } from './fiber.js';
import { createSocket } from './socket.js';
import { createLedger } from './ledger.js';
import { createAlerts } from './alerts.js';
import { createReserves } from './reserves.js';
import { modId, usedCells, fleetCells, freeModules } from './modules.js';
import { createPowerHelpers, floorDesigns, COURIER_MAX_LEVEL, FUEL_ITEM, FLEET_SLOTS, FLEET_REFINER_CAP } from './power.js';
import { createConfig } from './config.js';
import { createPlans } from './plans.js';
import { createCourier } from './courier.js';
import { createUiShell } from './ui-shell.js';
import { createUiForm, REGION_NAMES, regionName, toInt } from './ui-form.js';
import { createMeasure, createPacerFactory } from './pacer.js';
import { createPlanner } from './planner.js';
import { retailAlloc } from './retail-alloc.js';
import * as coreMath from './math.js';
import * as achievements from './achievements.js';
import * as hq from './hq.js';

export function createCore() {
  const W = typeof window !== 'undefined' ? window : globalThis;
  const HAS_DOM = typeof document !== 'undefined' && !!document.body;
  if (W.idleCore?._unload) W.idleCore._unload();

  const store = (() => { try { return W.localStorage ?? null; } catch { return null; } })();
  const state = { unloaded: false };
  const timers = createTimers();
  const socket = createSocket({ timers, state, W });
  const walk = createFiberWalk({ hasDom: HAS_DOM, onAttach: socket.attach });

  let uiShell = null;
  let alerts = null;
  const ledger = createLedger({ store, getToast: () => alerts.toast });
  uiShell = createUiShell({ hasDom: HAS_DOM, state, ledgerApi: ledger.ledgerApi, realHidden: socket.realHidden });
  alerts = createAlerts({
    hasDom: HAS_DOM,
    state,
    ledgerApi: ledger.ledgerApi,
    realHidden: socket.realHidden,
    getUiShell: () => uiShell,
  });

  const ui = createUiForm({ shell: uiShell, ledgerApi: ledger.ledgerApi, toast: alerts.toast, state });
  const reserves = createReserves();
  const power = createPowerHelpers({ walk, nowTick: socket.nowTick, W });
  const config = createConfig({ store, hasDom: HAS_DOM, W, ledgerApi: ledger.ledgerApi, toast: alerts.toast, h: uiShell.h });
  const plans = createPlans(W);
  const courier = createCourier({ getPlanPolicy: () => plans.current()?.courier ?? plans.current()?.core?.courier ?? null });

  const measure = createMeasure();
  const pacer = createPacerFactory(measure);

  if (typeof addEventListener === 'function') addEventListener('pagehide', ledger.flushLedger);

  const core = {
    version: 1,
    get unloaded() { return state.unloaded; },
    walk,
    sleep: timers.sleep,
    every: timers.every,
    sleepWake: socket.sleepWake,
    waitConfirm: socket.waitConfirm,
    tune: socket.tune,
    markSend: socket.markSend,
    lastRtt: socket.lastRtt,
    nowTick: socket.nowTick,
    seeTick: socket.seeTick,
    sock: socket.sock,
    orderBook: socket.orderBook,
    sendBoardFilter: socket.sendBoardFilter,
    onFrame: socket.onFrame,
    link: socket.link,
    realHidden: socket.realHidden,
    h: uiShell.h,
    makeDraggable: uiShell.makeDraggable,
    toast: alerts.toast,
    ledger: ledger.ledgerApi,
    ui,
    setBadge: alerts.setBadge,
    notify: alerts.notify,
    askNotify: alerts.askNotify,
    notifyPerm: alerts.notifyPerm,
    stopAll: config.stopAll,
    reserves,
    floorDesigns,
    COURIER_MAX_LEVEL,
    FUEL_ITEM,
    FLEET_SLOTS,
    FLEET_REFINER_CAP,
    courierCU: power.courierCU,
    courierTurnaroundTicks: power.courierTurnaroundTicks,
    courierUpgradeFuelCost: power.courierUpgradeFuelCost,
    fleetFuelCut: power.fleetFuelCut,
    fleetSpeed: power.fleetSpeed,
    powerPriceMult: power.powerPriceMult,
    powerEvent: power.powerEvent,
    bought: power.bought,
    powerMeasure: power.powerMeasure,
    exportConfig: config.exportConfig,
    importConfig: config.importConfig,
    exportFile: config.exportFile,
    importFile: config.importFile,
    missingFields: config.missingFields,
    modules: { modId, usedCells, fleetCells, freeModules },
    plans,
    achievements,
    hq,
    courier,
    REGION_NAMES,
    regionName,
    toInt,
    settings: config.settings,
    measure,
    pacer,
    planner: createPlanner(() => core.acreHolds),
    retailAlloc,
    coreMath: {
      TYPES: coreMath.TYPES,
      batchCost: coreMath.batchCost,
      bestBatch: coreMath.bestBatch,
      acrePrice: coreMath.acrePrice,
      engineModel: coreMath.engineModel,
      landRule: coreMath.landRule,
      chainFor: coreMath.chainFor,
    },
    _unload() {
      state.unloaded = true;
      socket.cleanup();
      config.cleanup();
      alerts.cleanup();
      ledger.flushLedger();
      if (typeof removeEventListener === 'function') removeEventListener('pagehide', ledger.flushLedger);
      uiShell.cleanup();
    },
  };

  W.idleCore = core;
  return core;
}

// Split userscripts share one core: reuse a live window.idleCore instead of re-creating it (that would drop every other
// script's socket listener). A failed createCore is remembered so later scripts do not repeat its side effects.
let coreError = null;
export function getCore() {
  const W = typeof window !== 'undefined' ? window : globalThis;
  if (W.idleCore && !W.idleCore.unloaded) return W.idleCore;
  if (coreError) throw coreError;
  try { return createCore(); } catch (e) { coreError = e; throw e; }
}
