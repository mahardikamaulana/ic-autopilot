import { boot } from './boot.js';
import { createCdFarm } from '../features/cd-farm/index.js';

boot('CD Farm', createCdFarm);
