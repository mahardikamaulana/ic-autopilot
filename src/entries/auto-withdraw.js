import { boot } from './boot.js';
import { createAutoWithdraw } from '../features/autowithdraw.js';

boot('Auto withdraw', createAutoWithdraw);
