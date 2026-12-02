// ESM entry point for IC Autopilot (bundled by build.js into an IIFE userscript).
import { createCore } from './core/index.js';
import { createCdFarm } from './features/cd-farm/index.js';
import { createLabRunner } from './features/lab/index.js';
import { createAutoSell } from './features/autosell/index.js';
import { createAutoWithdraw } from './features/autowithdraw.js';
import { createAutoTransfer } from './features/autotransfer/index.js';
import { createAutoUtil } from './features/utilities.js';
import { createKeepOnline } from './features/keep-online.js';
import { createModuleWatch } from './features/module-watch.js';
import { createAutoModules } from './features/auto-modules.js';
import { createAutoCourier } from './features/auto-courier.js';
import { createAutoHq } from './features/auto-hq.js';
import { createCorePlan } from './core-plan/index.js';
import { DIRECTOR_BOOT } from './core-plan/directors/index.js';
import { createEarlyGame } from './autopilot/index.js';

let core = null;
try {
  core = createCore();
} catch (e) {
  console.error('[IdleCorp] shared core failed to load:', e);
}

const boot = (label, fn) => {
  try {
    return fn();
  } catch (e) {
    console.error(`[IdleCorp] ${label} failed to load:`, e);
    return null;
  }
};

boot('CD Farm', () => createCdFarm(core));
boot('Lab runner', () => createLabRunner(core));
boot('Auto ship', () => createAutoSell(core));
boot('Auto withdraw', () => createAutoWithdraw(core));
boot('Auto transfer', () => createAutoTransfer(core));
boot('Auto utilities', () => createAutoUtil(core));
boot('keep-online', () => createKeepOnline(core));
const mw = boot('module watch', () => createModuleWatch(core));
boot('Auto modules', () => createAutoModules(core, mw));
boot('Auto courier', () => createAutoCourier(core));
boot('Auto HQ', () => createAutoHq(core));

const cp = boot('Core plan', () => createCorePlan(core));
for (const [name, reg] of Object.entries(DIRECTOR_BOOT)) {
  boot(name, () => cp && reg(cp, core));
}

boot('Autopilot', () => createEarlyGame(core));
