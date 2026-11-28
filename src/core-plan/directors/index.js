import { registerBuildoutDirector } from './buildout/index.js';
import { registerRetailDirector } from './retail/index.js';
import { registerExpandDirector } from './expand/index.js';
import { registerLabDirector } from './lab.js';
import { registerLadderDirector } from './ladder.js';
import { registerCadenceDirectors } from './cadence.js';
import { registerEndgameDirector } from './endgame.js';

export const DIRECTOR_BOOT = {
  'cp-buildout': registerBuildoutDirector,
  'cp-retail': registerRetailDirector,
  'cp-expand': registerExpandDirector,
  'cp-lab': registerLabDirector,
  'cp-ladder': registerLadderDirector,
  'cp-cadence': registerCadenceDirectors,
  'cp-endgame': registerEndgameDirector,
};

export function registerAllDirectors(cp, core) {
  for (const fn of Object.values(DIRECTOR_BOOT)) fn(cp, core);
}

export {
  registerBuildoutDirector,
  registerRetailDirector,
  registerExpandDirector,
  registerLabDirector,
  registerLadderDirector,
  registerCadenceDirectors,
  registerEndgameDirector,
};
