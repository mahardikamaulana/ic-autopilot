import { boot } from './boot.js';
import { createAutoSell } from '../features/autosell/index.js';

boot('Auto ship', createAutoSell);
