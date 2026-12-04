import { boot } from './boot.js';
import { createAutoTransfer } from '../features/autotransfer/index.js';

boot('Auto transfer', createAutoTransfer);
