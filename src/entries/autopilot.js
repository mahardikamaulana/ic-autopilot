// Autopilot + Core plan (+ its directors). It needs CD Farm for CD, so it boots one unless a CD Farm already runs.
import { boot } from './boot.js';
import { createCdFarm } from '../features/cd-farm/index.js';
import { createCorePlan } from '../core-plan/index.js';
import { DIRECTOR_BOOT } from '../core-plan/directors/index.js';
import { createEarlyGame } from '../autopilot/index.js';

const W = typeof window !== 'undefined' ? window : globalThis;
if (!W.cdFarm) boot('CD Farm', createCdFarm);
const cp = boot('Core plan', createCorePlan);
for (const [name, reg] of Object.entries(DIRECTOR_BOOT)) boot(name, (core) => cp && reg(cp, core));
boot('Autopilot', createEarlyGame);
