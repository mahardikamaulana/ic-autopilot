import { boot } from './boot.js';
import { createAutoHq } from '../features/auto-hq.js';

boot('Auto HQ', createAutoHq);
