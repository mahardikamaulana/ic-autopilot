// Shared by every userscript entry: boot one part against the shared core, logging (not throwing) a failure.
import { getCore } from '../core/index.js';

const V = typeof __IC_VERSION__ === 'string' ? __IC_VERSION__ : null;   // set by build.js

export function boot(label, fn) {
  try {
    const core = getCore();
    core.build ??= V;   // the first script to load stamps the core with its version
    if (V && core.build !== V) console.warn(`[IdleCorp] ${label} ${V} runs on a core from ${core.build}: update all IC scripts`);
    return fn(core);
  } catch (e) {
    console.error(`[IdleCorp] ${label} failed to load:`, e);
    return null;
  }
}
